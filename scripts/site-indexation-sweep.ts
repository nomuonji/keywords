import { createHash } from 'node:crypto';
import { inspectionSlice, isProactiveInspectionCandidate, proactiveInspectionPriority } from './site-indexation-policy.js';
import { classifyGoogleInspectionFailures, isGoogleInspectionAuthorizationFailure, isTemporaryGoogleInspectionFailure } from './site-indexation-transient.js';
import { siteRegistryList } from '../packages/commands/src/remote-site-operations.js';
import { siteIndexationInspectWithObservationSummary, readSiteIndexationInventoryForBatch, siteIndexationSnapshotSave, type IndexationUrlRecord } from '../packages/commands/src/site-indexation.js';
import { addInspectionResult, emptySiteObservationRollup, type SiteObservationRollup } from '../packages/commands/src/site-indexation-observation-summary.js';
import type { SiteRecord } from '../packages/db/src/site-operations-schema.js';

const RUN_INTERVAL_HOURS = 6;
const globalRunBudget = Math.max(1, Math.min(Number(process.env.SITE_INDEXATION_GLOBAL_RUN_BUDGET ?? 3600) || 3600, 10000));
const propertyRunBudget = Math.max(1, Math.min(Number(process.env.SITE_INDEXATION_PROPERTY_RUN_BUDGET ?? 450) || 450, 1000));
const siteChunk = Math.max(1, Math.min(Number(process.env.SITE_INDEXATION_SITE_CHUNK ?? 50) || 50, 50));
const proactiveMinAgeHours = Math.max(24, Math.min(Number(process.env.SITE_INDEXATION_PROACTIVE_MIN_AGE_HOURS ?? 48) || 48, 168));

function stableNumber(value: string) {
  return Number.parseInt(createHash('sha256').update(value).digest('hex').slice(0, 8), 16);
}

function rotate<T>(items: T[], offset: number) {
  if (!items.length) return items;
  const shift = ((offset % items.length) + items.length) % items.length;
  return [...items.slice(shift), ...items.slice(0, shift)];
}

function runSlot(at = new Date()) {
  return Math.floor(at.getTime() / (RUN_INTERVAL_HOURS * 60 * 60 * 1000));
}

function shouldSaveWeeklySnapshot(siteId: string, at = new Date()) {
  // Distribute weekly snapshots across sites and weekdays.
  // Four sweeps per day (UTC 01/07/13/19): save only at 19 UTC on the selected day.
  return at.getUTCDay() === stableNumber(siteId) % 7 && at.getUTCHours() >= 18;
}

async function activeSites() {
  const items: SiteRecord[] = [];
  let pageToken: string | undefined;
  do {
    const result = await siteRegistryList({ status: 'active', limit: 100, ...(pageToken ? { pageToken } : {}) }) as { items: SiteRecord[]; nextPageToken: string | null };
    items.push(...result.items);
    pageToken = result.nextPageToken ?? undefined;
  } while (pageToken);
  return items.filter(site => Boolean(site.searchConsoleProperty));
}

async function allIndexationRows(siteId: string): Promise<IndexationUrlRecord[]> {
  return readSiteIndexationInventoryForBatch(siteId);
}

async function sweepProperty(property: string, sites: SiteRecord[], slot: number, budget: number) {
  const ordered = rotate([...sites].sort((a, b) => a.id.localeCompare(b.id)), slot + stableNumber(property));
  const active = new Set(ordered.map(site => site.id));
  let remaining = budget;
  let reserved = 0;
  let inspected = 0;
  let failed = 0;
  let transientFailed = 0;
  let blockingFailed = 0;
  let unreportedFailures = 0;
  let skipped = 0;
  let calls = 0;
  let firestoreQuotaExhausted = false;
  let proactiveAuthorizationBlocked = false;
  const failures: Array<{ siteId: string; error: string }> = [];
  const siteObservations = new Map<string, SiteObservationRollup>();
  const emptyProactiveInventories = new Set<string>();
  // Consider every otherwise eligible row regardless of age. A recent row may
  // reach its refill cooldown later this sweep, so it must retain the fresh read.
  const mayNeedProactiveInspection = (row: IndexationUrlRecord) =>
    isProactiveInspectionCandidate(row, Number.MAX_SAFE_INTEGER, proactiveMinAgeHours);
  const recordSiteObservation = (siteId: string, result: {
    inspected?: number; failed?: number; observationSummary?: unknown
  }) => {
    const row = siteObservations.get(siteId) ?? emptySiteObservationRollup(siteId);
    addInspectionResult(row, Number(result.inspected ?? 0), Number(result.failed ?? 0), result.observationSummary);
    siteObservations.set(siteId, row);
  };

  while (remaining > 0 && active.size > 0) {
    let madeProgress = false;
    let sitesRemainingInRound = active.size;
    for (const site of ordered) {
      if (remaining <= 0 || !active.has(site.id)) continue;
      // Split the property quota among *all* registered sites before giving
      // a second slice to one site. Without this, 50-URL chunks starve the
      // later sites of a shared domain property such as antonbase.com.
      const take = inspectionSlice(remaining, sitesRemainingInRound, siteChunk);
      sitesRemainingInRound--;
      // Only the final successful due read or first-attempt CAS may prove empty.
      emptyProactiveInventories.delete(site.id);
      try {
        const result = await siteIndexationInspectWithObservationSummary(
          { siteId: site.id, limit: take, accelerateUninspected: true }, mayNeedProactiveInspection
        ) as any;
        if (result.proactiveInventoryEmpty === true) emptyProactiveInventories.add(site.id);
        calls++;
        recordSiteObservation(site.id, result);
        const thisReserved = Number(result.quota?.reserved ?? 0);
        reserved += thisReserved;
        remaining -= thisReserved;
        inspected += Number(result.inspected ?? 0);
        const failedInCall = Number(result.failed ?? 0);
        failed += failedInCall;
        const callFailures = (result.failures ?? []).map((item: any) => ({ siteId: site.id, error: String(item.error ?? 'inspection_failed') }));
        const classification = classifyGoogleInspectionFailures(failedInCall, callFailures);
        if (callFailures.some((item: { error: string }) => isGoogleInspectionAuthorizationFailure(item.error))) proactiveAuthorizationBlocked = true;
        transientFailed += classification.transient;
        blockingFailed += classification.other;
        unreportedFailures += classification.unreported;
        skipped += Number(result.skipped ?? 0);
        if (thisReserved > 0) madeProgress = true;

        if (result.reason === 'no_due_urls' || Number(result.requested ?? 0) < take || Number(result.failed ?? 0) > 0) {
          active.delete(site.id);
        }
        if (thisReserved < take && Number(result.requested ?? 0) >= take) {
          remaining = 0;
          break;
        }
        if (Number(result.failed ?? 0) > 0) {
          failures.push(...callFailures);
        }
      } catch (error) {
        active.delete(site.id);
        failed++;
        const message = error instanceof Error ? error.message : String(error);
        failures.push({ siteId: site.id, error: message });
        if (isTemporaryGoogleInspectionFailure(message, 'site-operation')) transientFailed++;
        else blockingFailed++;
        if (isGoogleInspectionAuthorizationFailure(message)) proactiveAuthorizationBlocked = true;
        // Stop the whole sweep when Firestore is exhausted. Continuing to
        // probe other sites only burns retry attempts and harms SEO operations.
        if (/firestore/i.test(message) && /429|RESOURCE_EXHAUSTED/i.test(message)) {
          firestoreQuotaExhausted = true;
          break;
        }
      }
    }
    if (firestoreQuotaExhausted || !madeProgress) break;
  }

  // If the normal due queue is sparse, spend remaining quota on older unresolved
  // URLs. Only the three indexable discovery/indexing states below are eligible,
  // and a URL must be at least proactiveMinAgeHours old since its last inspection.
  // Refill only while fewer than four consecutive results are unchanged.
  // Stable URLs return to the ordinary due cadence, even with idle quota.
  let proactiveCandidatesSeen = 0;
  let proactiveInspected = 0;
  let proactiveReserved = 0;
  let proactiveFailed = 0;
  const proactiveQueues = new Map<string, { rows: IndexationUrlRecord[]; cursor: number }>();

  // A due inspection already received an authorization failure for this
  // property: do not read its inventory again or reserve/send proactive calls.
  if (remaining > 0 && !firestoreQuotaExhausted && !proactiveAuthorizationBlocked) {
    for (const site of ordered) {
      // No extra read for a same-run complete inventory with no possible
      // candidate. Positive/unknown/conflicted cases still read current rows.
      if (emptyProactiveInventories.has(site.id)) continue;
      try {
        const rows = await allIndexationRows(site.id);
        const eligible = rows.filter(row => isProactiveInspectionCandidate(row, Date.now(), proactiveMinAgeHours));
        eligible.sort((a, b) => {
          const priority = proactiveInspectionPriority(a.coverageState) - proactiveInspectionPriority(b.coverageState);
          if (priority !== 0) return priority;
          const age = Date.parse(a.lastInspectedAt ?? '') - Date.parse(b.lastInspectedAt ?? '');
          if (age !== 0) return age;
          return stableNumber(`${a.url}:${slot}`) - stableNumber(`${b.url}:${slot}`);
        });
        proactiveCandidatesSeen += eligible.length;
        proactiveQueues.set(site.id, { rows: eligible, cursor: 0 });
      } catch (error) {
        failed++;
        const message = error instanceof Error ? error.message : String(error);
        failures.push({ siteId: site.id, error: message });
        if (isTemporaryGoogleInspectionFailure(message, 'site-operation')) transientFailed++;
        else blockingFailed++;
        if (/firestore/i.test(message) && /429|RESOURCE_EXHAUSTED/i.test(message)) {
          firestoreQuotaExhausted = true;
          break;
        }
      }
    }

    while (remaining > 0 && !firestoreQuotaExhausted && !proactiveAuthorizationBlocked) {
      const availableSites = ordered.filter(site => {
        const queue = proactiveQueues.get(site.id);
        return queue && queue.cursor < queue.rows.length;
      });
      if (!availableSites.length) break;

      let madeProactiveProgress = false;
      let sitesRemainingInRound = availableSites.length;
      for (const site of availableSites) {
        if (remaining <= 0 || firestoreQuotaExhausted || proactiveAuthorizationBlocked) break;
        const take = inspectionSlice(remaining, sitesRemainingInRound, siteChunk);
        sitesRemainingInRound--;
        const queue = proactiveQueues.get(site.id)!;
        const batch = queue.rows.slice(queue.cursor, queue.cursor + take);
        queue.cursor += batch.length;
        if (!batch.length) continue;

        try {
          const result = await siteIndexationInspectWithObservationSummary({
            siteId: site.id,
            urls: batch.map(row => row.inspectionUrl || row.url),
            limit: batch.length
          }) as any;
          calls++;
          recordSiteObservation(site.id, result);
          const thisReserved = Number(result.quota?.reserved ?? 0);
          const requested = Number(result.requested ?? batch.length);
          reserved += thisReserved;
          proactiveReserved += thisReserved;
          remaining = Math.max(0, remaining - thisReserved);
          inspected += Number(result.inspected ?? 0);
          proactiveInspected += Number(result.inspected ?? 0);
          const failedInCall = Number(result.failed ?? 0);
          failed += failedInCall;
          proactiveFailed += failedInCall;
          const classification = classifyGoogleInspectionFailures(
            failedInCall, (result.failures ?? []).map((item: any) => ({ error: String(item.error ?? 'inspection_failed') }))
          );
          transientFailed += classification.transient;
          blockingFailed += classification.other;
          unreportedFailures += classification.unreported;
          skipped += Number(result.skipped ?? 0);
          if (thisReserved > 0 || Number(result.inspected ?? 0) > 0) madeProactiveProgress = true;

          const callFailures = (result.failures ?? []).map((item: any) => ({
            siteId: site.id, error: String(item.error ?? 'inspection_failed')
          }));
          failures.push(...callFailures);
          if (callFailures.some((item: { error: string }) => isGoogleInspectionAuthorizationFailure(item.error))) {
            proactiveAuthorizationBlocked = true;
            break;
          }
          // If the shared Search Console daily quota has less room than requested,
          // do not keep probing it with more site batches in this run.
          if (thisReserved < requested && requested > 0) {
            remaining = 0;
            break;
          }
        } catch (error) {
          failed++;
          const message = error instanceof Error ? error.message : String(error);
          failures.push({ siteId: site.id, error: message });
          if (isTemporaryGoogleInspectionFailure(message, 'site-operation')) transientFailed++;
          else blockingFailed++;
          if (/firestore/i.test(message) && /429|RESOURCE_EXHAUSTED/i.test(message)) {
            firestoreQuotaExhausted = true;
            break;
          }
          if (isGoogleInspectionAuthorizationFailure(message)) {
            proactiveAuthorizationBlocked = true;
            break;
          }
        }
      }
      if (!madeProactiveProgress) break;
    }
  }

  const proactiveCandidatesRemaining = [...proactiveQueues.values()]
    .reduce((total, queue) => total + Math.max(0, queue.rows.length - queue.cursor), 0);

  return {
    property,
    siteCount: sites.length,
    runBudget: budget,
    chunk: siteChunk,
    calls,
    firestoreQuotaExhausted,
    proactiveMinAgeHours,
    proactiveCandidatesSeen,
    proactiveCandidatesRemaining,
    proactiveReserved,
    proactiveInspected,
    proactiveFailed,
    proactiveAuthorizationBlocked,
    reserved,
    inspected,
    failed,
    transientFailed,
    blockingFailed,
    unreportedFailures,
    skipped,
    unusedRunBudget: remaining,
    // Only returned calls are represented. Counts are inspection events, not distinct URLs or
    // current inventory totals. Gains/losses are observed comparable changes, not causal effects.
    siteObservations: [...siteObservations.values()].sort((a, b) => a.siteId.localeCompare(b.siteId)),
    failures: failures.slice(0, 20)
  };
}

async function main() {
  const at = new Date();
  const sites = await activeSites();
  const byProperty = new Map<string, SiteRecord[]>();
  for (const site of sites) {
    const property = site.searchConsoleProperty!;
    const group = byProperty.get(property) ?? [];
    group.push(site);
    byProperty.set(property, group);
  }

  const slot = runSlot(at);
  const properties = [];
  let totalFailures = 0;
  let transientFailures = 0;
  let globalRemaining = globalRunBudget;
  let firestoreQuotaExhausted = false;
  // Rotate property priority each run: a global budget must not consistently
  // starve later properties when multiple sites share one Firebase project.
  const orderedProperties = rotate([...byProperty.entries()].sort(([a], [b]) => a.localeCompare(b)), slot);
  for (const [property, group] of orderedProperties) {
    if (globalRemaining <= 0) break;
    const result = await sweepProperty(property, group, slot, Math.min(propertyRunBudget, globalRemaining));
    properties.push(result);
    totalFailures += result.blockingFailed;
    transientFailures += result.transientFailed;
    globalRemaining -= result.reserved;
    if (result.firestoreQuotaExhausted) {
      firestoreQuotaExhausted = true;
      break;
    }
  }

  const snapshots: Array<{ siteId: string; ok: boolean; error?: string }> = [];
  if (!firestoreQuotaExhausted) {
    for (const site of sites) {
      if (!shouldSaveWeeklySnapshot(site.id, at) && process.env.SITE_INDEXATION_FORCE_SNAPSHOT !== '1') continue;
      try {
        await siteIndexationSnapshotSave({ siteId: site.id });
        snapshots.push({ siteId: site.id, ok: true });
      } catch (error) {
        totalFailures++;
        snapshots.push({ siteId: site.id, ok: false, error: error instanceof Error ? error.message : String(error) });
      }
    }
  }

  console.log(JSON.stringify({
    ok: totalFailures === 0,
    // Temporary Google API failures stay eligible for the next scheduled
    // inspection; existing code persists all successful URL observations.
    transientFailures,
    blockingFailures: totalFailures,
    firestoreQuotaExhausted,
    generatedAt: at.toISOString(),
    policy: {
      scheduledRunsPerDay: 24 / RUN_INTERVAL_HOURS,
      globalRunBudget,
      globalUnusedRunBudget: globalRemaining,
      propertyRunBudget,
      scheduledDailyMaximumAllProperties: globalRunBudget * (24 / RUN_INTERVAL_HOURS),
      scheduledDailyMaximumPerProperty: propertyRunBudget * (24 / RUN_INTERVAL_HOURS),
      siteChunk,
      apiDailyGuardPerProperty: Number(process.env.SITES_INDEXATION_DAILY_BUDGET ?? 1900),
      officialUrlInspectionQuotaNote: 'Google documents 2,000 QPD and 600 QPM per Search Console property (shared across all sites in that property); schedule 1,800 QPD/property and keep 200 for other calls/headroom.'
    },
    activeSites: sites.length,
    properties,
    weeklySnapshots: snapshots
  }, null, 2));

  if (totalFailures > 0) process.exitCode = 1;
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
