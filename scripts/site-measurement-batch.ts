import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { getDatabase } from '../packages/db/src/index.js';
import { commands } from '../packages/commands/src/index.js';
import { operationCommands } from '../packages/commands/src/operation.js';
import { siteCommands } from '../packages/commands/src/site.js';
import { blogCommands } from '../packages/commands/src/blog.js';
import { metricsCommands } from '../packages/commands/src/metrics.js';
import { captureProjectGa4Metrics } from '../packages/commands/src/ga4-metrics.js';
import { createBingDnsProofPublisher } from '../packages/commands/src/bing-dns-proof.js';
import { createBingWebmasterCollector } from '../packages/commands/src/bing-webmaster.js';
import { siteBingSitemapSubmit, bingWebmasterApiKey } from '../packages/commands/src/bing-sitemap-submission.js';
import { refreshSeoPlanningDigest } from '../packages/commands/src/seo-planning-digest-refresh.js';
import { recoveryContext, recoveryDate, dateOffset } from '../packages/commands/src/recovery-context.js';
import { siteRegistryResolve } from '../packages/commands/src/remote-site-operations.js';
import { discoverMeasurementJobs, type MeasurementJob } from './site-measurement-registry.js';
import { sitemapInventoryFingerprint, sitemapLastmodPatch } from './site-indexation-inventory.js';
import { siteIndexationInventorySave, siteIndexationInventorySyncGet, siteIndexationInventorySyncSave, siteIndexationList } from '../packages/commands/src/site-indexation.js';

/**
 * On-demand site measurement batch. Runs anywhere the workspace code and
 * credentials are available: the local PC, an agent session, or a
 * (github-hosted or self-hosted) Actions runner. No resident daemon.
 *
 * Automatically loads active GSC-connected sites from Sites Operator registry.
 * SITE_JOBS_JSON is an optional explicit override for manual debugging.
 *   projectId is the stable local identity linked from the Sites registry.
 *   name/domain are used only when the project row does not exist yet
 *   (ephemeral runners start from an empty database).
 *   snapshotFile: fresh Blog site-context snapshot to refresh the binding
 *   (needs the Blog workspace; omitted on github-hosted runners, where the
 *   planning still works from sitemap/GSC URL inventory).
 *   sitemapUrl: explicit sitemap; omitted lets sitemap discovery run.
 *   gscProperty: explicit Search Console property for this site.
 * The sequence runs per site: ensure project, optional binding refresh,
 * sitemap inventory, 7d/28d/90d GSC+GA4 capture, then ONE compact Firestore
 * planning digest overwrite. Raw rows remain ephemeral and are not mirrored
 * as one Firestore record per page/period.
 */
const manualJobs = process.env.SITE_JOBS_JSON ? JSON.parse(process.env.SITE_JOBS_JSON) as Array<MeasurementJob & { name?: string; domain?: string; gscProperty?: string }> : null;
const ctx = { actor: 'system' as const, actorId: process.env.KEYWORDS_AGENT_ID ?? 'site-measurement-batch' };
const { sqlite } = getDatabase();
const collectBing = createBingWebmasterCollector(undefined, fetch, {enrollAntonbase: process.env.BING_ENROLL_ANTONBASE === 'true' && !manualJobs, publishDnsProof: createBingDnsProofPublisher()});

function capturedGscRowCounts(projectId: string, siteUrl: string, periods: Array<{ startDate: string; endDate: string }>) {
  const periodFilter = periods.map(() => '(start_date=? AND end_date=?)').join(' OR ');
  const periodParams = periods.flatMap(period => [period.startDate, period.endDate]);
  const query = sqlite.prepare(`SELECT COUNT(*) AS count FROM keyword_metric_snapshots
    WHERE project_id=? AND site_url=? AND (${periodFilter})`);
  const page = sqlite.prepare(`SELECT COUNT(*) AS count FROM page_metric_snapshots
    WHERE project_id=? AND site_url=? AND (${periodFilter})`);
  const queryPage = sqlite.prepare(`SELECT COUNT(*) AS count FROM query_page_metric_snapshots
    WHERE project_id=? AND site_url=? AND (${periodFilter})`);
  return {
    queries: Number((query.get(projectId, siteUrl, ...periodParams) as { count: number }).count),
    pages: Number((page.get(projectId, siteUrl, ...periodParams) as { count: number }).count),
    queryPages: Number((queryPage.get(projectId, siteUrl, ...periodParams) as { count: number }).count)
  };
}

async function ensureProject(job: { projectId: string; name?: string; domain?: string }) {
  const projects = (await commands.project.list(ctx)) as Array<{ id: string }>;
  if (projects.some(project => project.id === job.projectId)) return { reused: true };
  if (!job.name) throw new Error(`Project ${job.projectId} does not exist and no name/domain was supplied to create it`);
  await commands.project.create(ctx, { id: job.projectId, name: job.name, domain: job.domain, environment: 'production' });
  return { reused: false };
}

function normalizeInventoryUrl(input: string) {
  const url = new URL(input);
  url.hash = '';
  if ((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80')) url.port = '';
  if (url.pathname !== '/') url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  return url.toString();
}
function preserveSitemapUrl(input: string) {
  const url = new URL(input);
  url.hash = '';
  return url.toString();
}

function pageFamilyFor(input: string) {
  const url = new URL(input);
  const parts = url.pathname.split('/').filter(Boolean);
  if (!parts.length) return '/';
  if (parts.length === 1) return '/(root-level)/*';
  return `/${parts[0]}/*`;
}

function sitemapUrlsObservedAt(projectId: string, syncedAt: string) {
  const rows = sqlite.prepare('SELECT url FROM pages WHERE project_id=? AND url IS NOT NULL AND last_seen_at=?').all(projectId, syncedAt) as Array<{ url: string }>;
  // Dedupe by stable identity, but retain the EXACT sitemap URL for Inspection.
  // Stripping trailing slashes here caused Google to inspect redirect variants
  // instead of the URLs that appear in Search.
  const byIdentity = new Map<string, string>();
  for (const row of rows) byIdentity.set(normalizeInventoryUrl(row.url), preserveSitemapUrl(row.url));
  return [...byIdentity.values()].sort();
}

async function cachedIndexationInventory(siteId: string) {
  const items: any[] = [];
  let pageToken: string | undefined;
  do {
    const result = await siteIndexationList({ siteId, limit: 500, ...(pageToken ? { pageToken } : {}) }) as any;
    items.push(...result.items);
    pageToken = result.nextPageToken ?? undefined;
  } while (pageToken);
  return items;
}

// Read one small manifest per site daily; reconcile immediately on changes.
// Since the URL cache now lives in one compressed Firestore bundle per site,
// first-time imports and periodic reconciliation no longer need a 4-day
// distribution to protect per-URL Firestore reads. Keep emergency env guards.
const inventoryShards = Math.max(1, Math.min(32, Number(process.env.SITE_INDEXATION_INVENTORY_SHARDS ?? 1) || 4));
const inventoryFullCheckDays = Math.max(7, Math.min(90, Number(process.env.SITE_INDEXATION_FULL_CHECK_DAYS ?? 14) || 30));
const maxFullReconcilesPerRun = Math.max(1, Math.min(100, Number(process.env.SITE_INDEXATION_MAX_FULL_RECONCILES_PER_RUN ?? 24) || 24));
let fullReconcilesAttempted = 0;
const dayNumber = () => Math.floor(Date.now() / 86_400_000);
function siteShard(siteId: string) {
  return Number.parseInt(createHash('sha256').update(siteId).digest('hex').slice(0, 8), 16) % inventoryShards;
}
async function reconcileIndexationInventory(projectId: string, sitemapUrls: string[], complete: boolean, lastmods: Record<string, string>) {
  const resolved = await siteRegistryResolve({ localProjectId: projectId }) as any;
  const site = resolved.site;
  if (!site) return { status: 'skipped', reason: 'site_not_registered', currentUrls: sitemapUrls.length };

  // This defer only affects the inventory cache. Analytics/GSC measurement and
  // the independent due-URL Inspection sweep continue on their own schedules.
  const fingerprint = sitemapInventoryFingerprint(sitemapUrls, lastmods);
  const sync = await siteIndexationInventorySyncGet(site.id);
  const ageMs = sync?.lastReconciledAt ? Date.now() - Date.parse(sync.lastReconciledAt) : Infinity;
  const force = process.env.SITE_INDEXATION_FORCE_INVENTORY === '1';
  if (!force && complete && sync?.fingerprint === fingerprint &&
      Number.isFinite(ageMs) && ageMs >= 0 && ageMs < inventoryFullCheckDays * 86_400_000) {
    return { status: 'unchanged', reason: 'sitemap_fingerprint_match', siteId: site.id, currentUrls: sitemapUrls.length };
  }

  const changedAfterSync = complete && Boolean(sync?.fingerprint) && sync!.fingerprint !== fingerprint;
  const onScheduledShard = dayNumber() % inventoryShards === siteShard(site.id);
  if (!force && !changedAfterSync && !onScheduledShard) {
    return { status: 'deferred', reason: 'inventory_shard', siteId: site.id, currentUrls: sitemapUrls.length, inventoryShards };
  }
  // Emergency circuit breaker; default capacity covers the whole managed
  // portfolio because each site is now read as one compressed bundle.
  if (!force && fullReconcilesAttempted >= maxFullReconcilesPerRun) {
    return { status: 'deferred', reason: 'daily_full_scan_budget', siteId: site.id, currentUrls: sitemapUrls.length, maxFullReconcilesPerRun };
  }
  fullReconcilesAttempted++;
  const cached = await cachedIndexationInventory(site.id);
  const cachedByUrl = new Map(cached.map((row: any) => [normalizeInventoryUrl(row.url), row]));
  const current = new Map(sitemapUrls.map(url => [normalizeInventoryUrl(url), preserveSitemapUrl(url)]));
  const changes: any[] = [];

  for (const [identity, inspectionUrl] of current) {
    const previous: any = cachedByUrl.get(identity);
    const pageFamily = pageFamilyFor(identity);
    const patch = sitemapLastmodPatch(previous, lastmods[inspectionUrl], complete);
    if (!previous || previous.inventoryState !== 'current' || previous.indexable !== true ||
        previous.pageFamily !== pageFamily || previous.inspectionUrl !== inspectionUrl || patch.lastChangedAt) {
      changes.push({ url: inspectionUrl, pageFamily, indexable: true, inventoryState: 'current', ...patch });
    }
  }

  const currentCachedCount = cached.filter((row: any) => row.inventoryState === 'current').length;
  const emptyCompleteSitemapGuard = complete && current.size === 0 && currentCachedCount > 0;
  const allowRemovals = complete && !emptyCompleteSitemapGuard;
  if (allowRemovals) {
    for (const [url, previous] of cachedByUrl) {
      const row: any = previous;
      if (!current.has(url) && row.inventoryState === 'current') {
        changes.push({ url, pageFamily: row.pageFamily ?? pageFamilyFor(url), indexable: false, inventoryState: 'removed' });
      }
    }
  }

  let created = 0, updated = 0, unchanged = 0, failed = 0;
  for (let offset = 0; offset < changes.length; offset += 200) {
    const result = await siteIndexationInventorySave({ siteId: site.id, records: changes.slice(offset, offset + 200) }) as any;
    created += Number(result.created ?? 0);
    updated += Number(result.updated ?? 0);
    unchanged += Number(result.unchanged ?? 0);
    failed += Number(result.failed ?? 0);
  }

  // Never advance the manifest after an incomplete sitemap, a suppressed
  // removal pass or a partial Firestore write; the next daily run retries.
  const fullyReconciled = complete && !emptyCompleteSitemapGuard && failed === 0;
  if (fullyReconciled) {
    await siteIndexationInventorySyncSave(site.id, fingerprint, current.size);
  }
  return {
    status: failed ? 'partial' : 'synced',
    manifestSaved: fullyReconciled,
    siteId: site.id,
    sitemapComplete: complete,
    currentUrls: current.size,
    cachedUrls: cached.length,
    changes: changes.length,
    created,
    updated,
    unchanged,
    failed,
    removalsSuppressed: !allowRemovals,
    removalSuppressionReason: !complete ? 'sitemap_incomplete' : emptyCompleteSitemapGuard ? 'complete_sitemap_returned_zero_urls' : null
  };
}

async function main() {
  const discovery = manualJobs
    ? { jobs: manualJobs, linked: [] as string[], skipped: [] as Array<{siteId: string;reason: string}>, errors: [] as Array<{siteId: string;error: string}> }
    : await discoverMeasurementJobs();
  const jobs = discovery.jobs;
  console.log(JSON.stringify({
    event: 'site_measurement_selection',
    eligible: jobs.length,
    linked: discovery.linked,
    skipped: discovery.skipped,
    errors: discovery.errors
  }));
  const summary: Array<Record<string, unknown>> = [];
  for (const job of jobs) {
    const label = job.projectId;
    try {
      const ensured = await ensureProject(job);
      const started = await operationCommands.start(ctx, {
        requestText: `On-demand site measurement: ${label}.`,
        projectIds: [job.projectId],
        scope: 'single',
        objective: `External SEO planning measurement for ${label}: sitemap + 7d/28d/90d GSC/GA4 + one compact planning digest overwrite.`,
        completionCriteria: ['Sitemap inventory synced', '7d/28d/90d GSC windows captured', 'GA4 organic landing-page data attempted', 'Exactly one compact latest planning digest written for the site'],
        budget: { maxActions: 40, maxExternalRequests: 60, maxCandidateWrites: 0, maxProjects: 1, maxRuntimeMinutes: 30 },
      });
      const child = (started as { children?: Array<{ workSessionId?: string | null }> }).children?.[0];
      let workSessionId = child?.workSessionId ?? null;
      if (!workSessionId) {
        const existing = await operationCommands.context(ctx, { operationId: (started as any).operation.id });
        workSessionId = (existing as any).projects?.[0]?.workSessionId ?? null;
      }
      if (!workSessionId) throw new Error('Operation has no work session for this project');
      const sctx = { ...ctx, workSessionId };
      let imported: unknown = null;
      if (job.snapshotFile) {
        const snapshot = JSON.parse(readFileSync(job.snapshotFile, 'utf8'));
        imported = await blogCommands.importContext(sctx, { projectId: job.projectId, snapshot });
      }
      let sync: Awaited<ReturnType<typeof siteCommands.syncSitemap>> | null = null;
      let sitemapError: string | null = null;
      try {
        sync = await siteCommands.syncSitemap(sctx, { projectId: job.projectId, sitemapUrl: job.sitemapUrl, includeLastmods: true });
      } catch (error) {
        const primaryError = error instanceof Error ? error.message : String(error);
        if (!job.sitemapUrl) {
          // Some valid sites publish /sitemap-index.xml while the generic
          // /sitemap.xml route returns a site-shell HTML with HTTP 200.
          try {
            sync = await siteCommands.syncSitemap(sctx, {
              projectId: job.projectId,
              sitemapUrl: new URL('/sitemap-index.xml', job.productionUrl).toString(), includeLastmods: true
            });
          } catch (fallbackError) {
            sitemapError = `${primaryError}; sitemap-index fallback: ${fallbackError instanceof Error ? fallbackError.message : String(fallbackError)}`;
          }
        } else {
          sitemapError = primaryError;
        }
      }
      if (sync && sync.discovered === 0) sitemapError = 'Sitemap returned no URL entries';
      const sitemapInventoryUrls = sync ? sitemapUrlsObservedAt(job.projectId, sync.syncedAt) : [];
      const endDate = recoveryDate();
      const context = recoveryContext(job.projectId);
      const siteUrl = job.gscProperty ?? context.latest?.property;
      const periods = [
        { key: 'current7', startDate: dateOffset(endDate, -6), endDate },
        { key: 'previous7', startDate: dateOffset(endDate, -13), endDate: dateOffset(endDate, -7) },
        { key: 'current28', startDate: dateOffset(endDate, -27), endDate },
        { key: 'previous28', startDate: dateOffset(endDate, -55), endDate: dateOffset(endDate, -28) },
        { key: 'trailing90', startDate: dateOffset(endDate, -89), endDate }
      ];
      const gscCaptures: Array<Record<string, unknown>> = [];
      for (const period of periods) {
        const capture = await metricsCommands.capture(sctx, {
          projectId: job.projectId,
          siteUrl,
          targetOrigin: job.productionUrl,
          startDate: period.startDate,
          endDate: period.endDate,
          timezone: 'America/Los_Angeles'
        });
        gscCaptures.push({ key: period.key, ...capture });
      }
      let ga4: unknown;
      try {
        ga4 = await captureProjectGa4Metrics(sctx, { projectId: job.projectId, periods });
      } catch {
        ga4 = { status: 'failed', reason: 'ga4_collection_failed' };
      }
      const capturedRows = capturedGscRowCounts(job.projectId, String(siteUrl ?? ''), periods);
      const bing = await collectBing(job.productionUrl, Object.fromEntries(periods.map(p => [p.key, { start: p.startDate, end: p.endDate }])));
      const digest = await refreshSeoPlanningDigest(job.projectId, endDate, bing, !manualJobs);
      let bingSitemap: unknown = null;
      if ('enrollment' in bing && bing.enrollment === 'verified_now' && 'property' in bing && typeof bing.property === 'string') {
        try {
          const key=bingWebmasterApiKey();
          const resolved=await siteRegistryResolve({localProjectId:job.projectId}) as any;
          if (key && resolved.site?.status==='active') bingSitemap=await siteBingSitemapSubmit(resolved.site,{apiKey:key,userSites:[{url:bing.property,verified:true}]});
        } catch { bingSitemap={status:'failed',reason:'bing_sitemap_submission_failed'}; }
      }
      console.log(JSON.stringify({event:'bing_site_observation',siteId:job.siteId,status:bing.status,enrollment:'enrollment' in bing?bing.enrollment:null,reason:'reason' in bing?bing.reason:null,dnsProof:'dnsProof' in bing?bing.dnsProof:null,sitemap:bingSitemap}));
      let indexationInventory: any = { status: 'skipped', reason: 'sitemap_unavailable' };
      if (sync) {
        try {
          indexationInventory = await reconcileIndexationInventory(job.projectId, sitemapInventoryUrls, sync.complete, sync.lastmods ?? {});
        } catch (error) {
          indexationInventory = { status: 'failed', error: error instanceof Error ? error.message : String(error) };
        }
      }
      const indexationOk = !sitemapError && !['failed', 'partial'].includes(String(indexationInventory.status));
      await operationCommands.complete({ ...sctx, workSessionId: undefined }, {
        operationId: started.operation.id,
        summary: `SEO planning measurement for ${label}: import=${JSON.stringify(imported)?.slice(0, 160)}; sitemap=${sync?.discovered ?? 'failed'}; sitemapError=${sitemapError ?? 'none'}; windows=7d/28d/90d; GSC captures=${gscCaptures.length}; GA4=${(ga4 as any)?.status}; compact digest selected=${digest.selectedCount}/inventory=${digest.inventoryCount}; local rows queries=${capturedRows.queries}, pages=${capturedRows.pages}, queryPages=${capturedRows.queryPages}; indexation inventory=${indexationInventory.status}, changes=${indexationInventory.changes ?? 'n/a'}. Firestore analytics remain one overwrite-only digest per site; URL indexation state is reconciled on sitemap URL/lastmod changes or the periodic full check.`,
      });
      summary.push({
        siteId: job.siteId ?? null, projectId: label, ok: indexationOk,
        operationId: started.operation.id, projectReused: ensured.reused,
        sitemapUrls: sync?.discovered ?? null, sitemapError,
        ga4: (ga4 as any)?.status, bing: bing.status, digest, localRows: capturedRows, indexationInventory
      });
    } catch (error) {
      summary.push({ siteId: job.siteId ?? null, projectId: label, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
  const ok = !discovery.errors.length && summary.every(item => item.ok);
  console.log(JSON.stringify({ ok, discovery: {
    selected: jobs.length, linked: discovery.linked, skipped: discovery.skipped, errors: discovery.errors
  }, sites: summary }, null, 2));
  if (!ok) process.exit(1);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
