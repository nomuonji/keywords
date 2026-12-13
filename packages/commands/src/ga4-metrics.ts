import { randomUUID } from 'node:crypto';
import { getDatabase, schema } from '@keywords/db';
import type { CommandContext } from '@keywords/domain';
import { ga4Configured, ga4RunAffiliateClickReport, ga4RunBloomOwnedCampaignReport, ga4RunLandingPageReport, ga4RunReport, normalizeGa4PropertyId } from '@keywords/research/ga4';
import { assertOperationAllowed, fingerprint, reserveOperationBudget, settleOperationBudget } from './guard.js';
import { recordMeasurementImport } from './measurement.js';
import { remoteSitesStatus, siteRegistryResolve } from './remote-site-operations.js';
import type { SiteRecord } from '../../db/src/site-operations-schema.js';

const { db } = getDatabase();
const now = () => new Date().toISOString();

function origin(value: string | null | undefined) {
  if (!value) return null;
  try { return new URL(value).origin; } catch { return null; }
}

function landingPageLimit() {
  const configured = Number(process.env.KEYWORDS_GA4_LANDING_PAGE_LIMIT ?? 25_000);
  return Number.isFinite(configured) ? Math.max(1, Math.min(Math.floor(configured), 250_000)) : 25_000;
}

export function normalizeGa4Metrics(input: Awaited<ReturnType<typeof ga4RunReport>>['metrics']) {
  return {
    sessions: input.sessions,
    activeUsers: input.activeUsers,
    engagement: input.engagementRate,
    views: input.screenPageViews
  };
}

/** Capture one explicit GA4 property/period into the shared measurement-import contract. */
export async function captureGa4Period(ctx: CommandContext, input: { projectId: string; propertyId: string; targetOrigin?: string | null; startDate: string; endDate: string; captureAffiliateClicks?: boolean; captureBloomCampaign?: boolean }) {
  assertOperationAllowed(ctx, { projectId: input.projectId, command: 'metrics.capture_ga4', capability: 'measurement.capture' });
  const propertyId = normalizeGa4PropertyId(input.propertyId);
  const property = `properties/${propertyId}`;
  const capturedAt = now();
  const siteReservation = reserveOperationBudget(ctx, input.projectId, 'external_request', `ga4:site:${property}:${input.startDate}:${input.endDate}`);
  let siteRequestSucceeded = false;
  try {
    const report = await ga4RunReport({ propertyId, startDate: input.startDate, endDate: input.endDate });
    settleOperationBudget(siteReservation?.id, 'succeeded');
    siteRequestSucceeded = true;
    const metrics = normalizeGa4Metrics(report.metrics);

    // Keep the existing all-channel series intact and capture Organic Search
    // separately so historical `sessions` values are never relabeled.
    let organicMetrics: ReturnType<typeof normalizeGa4Metrics> | null = null;
    let organicStatus: 'complete' | 'failed' = 'failed';
    let organicError: string | null = null;
    let organicReservation: ReturnType<typeof reserveOperationBudget> | null = null;
    try {
      organicReservation = reserveOperationBudget(ctx, input.projectId, 'external_request', `ga4:organic:${property}:${input.startDate}:${input.endDate}`);
      const organicReport = await ga4RunReport({ propertyId, startDate: input.startDate, endDate: input.endDate, channel: 'Organic Search' });
      settleOperationBudget(organicReservation?.id, 'succeeded');
      organicMetrics = normalizeGa4Metrics(organicReport.metrics);
      organicStatus = 'complete';
    } catch (error) {
      settleOperationBudget(organicReservation?.id, 'failed', error);
      organicError = (error instanceof Error ? error.message : String(error)).replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 200);
    }

    type LandingSet = {
      status: 'complete' | 'partial' | 'failed';
      rowCount: number;
      rows: Array<{ landingPage: string; metrics: ReturnType<typeof normalizeGa4Metrics> }>;
      error?: string;
    };
    const captureLanding = async (key: string, channel?: 'Organic Search'): Promise<LandingSet> => {
      let reservation: ReturnType<typeof reserveOperationBudget> | null = null;
      try {
        reservation = reserveOperationBudget(ctx, input.projectId, 'external_request', `ga4:landing:${key}:${property}:${input.startDate}:${input.endDate}`);
        const report = await ga4RunLandingPageReport({ propertyId, startDate: input.startDate, endDate: input.endDate, maxRows: landingPageLimit(), channel });
        settleOperationBudget(reservation?.id, 'succeeded');
        return {
          status: report.complete ? 'complete' : 'partial',
          rowCount: report.rowCount,
          rows: report.rows.map(row => ({ landingPage: row.landingPage, metrics: normalizeGa4Metrics(row.metrics) }))
        };
      } catch (error) {
        settleOperationBudget(reservation?.id, 'failed', error);
        return { status: 'failed', rowCount: 0, rows: [], error: `ga4_${key}_landing_page_collection_failed` };
      }
    };
    const landingPages = await captureLanding('all');
    const organicLandingPages = await captureLanding('organic', 'Organic Search');

    // One extra bounded read for Free Consult's existing current28 measurement only.
    let affiliateClicks: Awaited<ReturnType<typeof ga4RunAffiliateClickReport>> | {status:'failed';eventCount:null;reason:string} | null = null;
    if (input.captureAffiliateClicks && input.targetOrigin === 'https://consult.antonbase.com') {
      let reservation: ReturnType<typeof reserveOperationBudget> | null = null;
      try {
        reservation = reserveOperationBudget(ctx,input.projectId,'external_request',`ga4:affiliate_clicks:${property}:${input.startDate}:${input.endDate}`);
        affiliateClicks = await ga4RunAffiliateClickReport({propertyId,startDate:input.startDate,endDate:input.endDate});
        settleOperationBudget(reservation?.id,'succeeded');
      } catch (error) {
        settleOperationBudget(reservation?.id,'failed',error);
        affiliateClicks = {status:'failed',eventCount:null,reason:'ga4_affiliate_click_collection_failed'};
      }
    }
    // Existing daily batch, one extra bounded request for Bloom current28 only.
    let bloomOwnedCampaign: Awaited<ReturnType<typeof ga4RunBloomOwnedCampaignReport>> | {status:'failed';reason:string;startDate:string;endDate:string;tokens:[]} | null = null;
    if (input.captureBloomCampaign && input.targetOrigin === 'https://bloom.antonbase.com') {
      let reservation: ReturnType<typeof reserveOperationBudget> | null = null;
      try {
        reservation = reserveOperationBudget(ctx,input.projectId,'external_request',`ga4:bloom_owned_campaign:${property}:${input.startDate}:${input.endDate}`);
        bloomOwnedCampaign = await ga4RunBloomOwnedCampaignReport({propertyId,startDate:input.startDate,endDate:input.endDate});
        settleOperationBudget(reservation?.id,'succeeded');
      } catch (error) {
        settleOperationBudget(reservation?.id,'failed',error);
        bloomOwnedCampaign = {status:'failed',reason:'ga4_bloom_campaign_collection_failed',startDate:input.startDate,endDate:input.endDate,tokens:[]};
      }
    }
    const metricScopes = { sessions: 'all channels', organicMetrics: 'Organic Search', landingPages: 'all channels', organicLandingPages: 'Organic Search' };
    const filters = [{ groupType: 'and', filters: [{ dimension: 'sessionDefaultChannelGroup', operator: 'equals', expression: 'Organic Search' }] }];
    const sourceVersion = fingerprint({ provider: 'ga4', property, startDate: input.startDate, endDate: input.endDate, metrics, organicMetrics, organicStatus, organicError, metricScopes, landingPages, organicLandingPages, affiliateClicks, bloomOwnedCampaign });
    const observation = recordMeasurementImport({
      projectId: input.projectId,
      provider: 'ga4',
      property,
      targetOrigin: input.targetOrigin ?? null,
      filters,
      startDate: input.startDate,
      endDate: input.endDate,
      timezone: 'UTC',
      searchType: null,
      dimensions: ['sessionDefaultChannelGroup', ...(landingPages.status === 'complete' || organicLandingPages.status === 'complete' ? ['landingPage'] : [])],
      status: 'succeeded',
      completeness: 'complete',
      sourceLabel: `GA4 all-channel + Organic Search snapshot: ${input.startDate} → ${input.endDate}`,
      sourceVersion,
      capturedAt,
      payload: { metrics, organicMetrics, organicStatus, organicError, metricScopes, landingPages, organicLandingPages, affiliateClicks, bloomOwnedCampaign, api: 'analyticsdata.googleapis.com/v1beta', rowCount: report.rowCount }
    });
    const source = {
      id: randomUUID(), projectId: input.projectId, type: 'ga4_snapshot',
      label: `GA4 snapshot: ${input.startDate} → ${input.endDate}`,
      url: input.targetOrigin ?? null,
      metadataJson: JSON.stringify({
        measurementImportId: observation.id, sourceVersion, property, metrics, organicMetrics, organicStatus, organicError, metricScopes,
        landingPages: { status: landingPages.status, rowCount: landingPages.rowCount, storedRows: landingPages.rows.length },
        organicLandingPages: { status: organicLandingPages.status, rowCount: organicLandingPages.rowCount, storedRows: organicLandingPages.rows.length },
        api: 'analyticsdata.googleapis.com/v1beta'
      }),
      createdAt: capturedAt
    };
    if (!observation.reused) await db.insert(schema.sources).values(source);
    return {
      status: 'captured' as const,
      measurementImportId: observation.id,
      reused: observation.reused,
      sourceId: observation.reused ? null : source.id,
      property,
      targetOrigin: input.targetOrigin ?? null,
      period: { startDate: input.startDate, endDate: input.endDate },
      metrics,
      organicMetrics,
      organicStatus,
      organicError,
      metricScopes,
      landingPages: { status: landingPages.status, rowCount: landingPages.rowCount, storedRows: landingPages.rows.length },
      organicLandingPages: { status: organicLandingPages.status, rowCount: organicLandingPages.rowCount, storedRows: organicLandingPages.rows.length },
      capturedAt
    };
  } catch (error) {
    if (!siteRequestSucceeded) settleOperationBudget(siteReservation?.id, 'failed', error);
    const message = error instanceof Error ? error.message : String(error);
    const failedVersion = fingerprint({ provider: 'ga4', property, startDate: input.startDate, endDate: input.endDate, capturedAt, error: message });
    recordMeasurementImport({
      projectId: input.projectId, provider: 'ga4', property, targetOrigin: input.targetOrigin ?? null, filters: [],
      startDate: input.startDate, endDate: input.endDate, timezone: 'UTC', searchType: null, dimensions: [],
      status: 'failed', completeness: 'failed', sourceLabel: `GA4 failed: ${input.startDate} → ${input.endDate}`,
      sourceVersion: failedVersion, capturedAt, payload: { error: 'ga4_collection_failed' }
    });
    throw new Error(`GA4 collection failed for ${input.startDate} → ${input.endDate}: ${message}`);
  }
}

/** Resolve the registered real site and capture bounded periods. Failure is additive to GSC. */
export async function captureProjectGa4Metrics(ctx: CommandContext, input: { projectId: string; periods: Array<{ key: string; startDate: string; endDate: string }> }) {
  if (!ga4Configured()) return { status: 'skipped' as const, reason: 'ga4_credentials_not_configured', captures: [] };
  const runtime = remoteSitesStatus();
  if (!runtime.firestoreConfigured || !runtime.projectConfigured) return { status: 'skipped' as const, reason: 'firestore_not_configured', captures: [] };
  let site: SiteRecord | null = null;
  try { site = (await siteRegistryResolve({ localProjectId: input.projectId })).site as SiteRecord | null; }
  catch { return { status: 'skipped' as const, reason: 'site_registry_unavailable', captures: [] }; }
  if (!site) return { status: 'skipped' as const, reason: 'site_not_linked', captures: [] };
  if (!site.ga4PropertyId) return { status: 'skipped' as const, reason: 'ga4_property_not_registered', siteId: site.id, captures: [] };
  const targetOrigin = origin(site.productionUrl);
  if (!targetOrigin) return { status: 'skipped' as const, reason: 'site_production_url_invalid', siteId: site.id, captures: [] };
  const captures: Array<Record<string, unknown>> = [];
  for (const period of input.periods.slice(0, 6)) {
    try {
      captures.push({ key: period.key, ...(await captureGa4Period(ctx, { projectId: input.projectId, propertyId: site.ga4PropertyId, targetOrigin, startDate: period.startDate, endDate: period.endDate, captureAffiliateClicks: site.id === 'free-consult' && period.key === 'current28', captureBloomCampaign: site.id === 'bloom-life' && period.key === 'current28' })) });
    } catch (error) {
      captures.push({ key: period.key, status: 'failed', error: error instanceof Error ? error.message : String(error), period: { startDate: period.startDate, endDate: period.endDate } });
    }
  }
  const failed = captures.filter(item => item.status === 'failed').length;
  return { status: failed === 0 ? 'captured' as const : failed === captures.length ? 'failed' as const : 'partial' as const, siteId: site.id, property: `properties/${normalizeGa4PropertyId(site.ga4PropertyId)}`, captures };
}
