/**
 * Counters for one successful inspection event, not a unique-URL inventory.
 * Keep this pure: no I/O, URLs in the returned data, or changes to scheduling.
 */
export function emptyInspectionObservationSummary() {
  return {
    inspected: 0, indexedObserved: 0, notIndexedObserved: 0, unknownObserved: 0,
    comparedKnown: 0, gainedIndexedObserved: 0, lostIndexedObserved: 0, unchangedKnown: 0,
    notComparable: 0, priorMissing: 0, priorUnknown: 0, identityOrTimeMismatch: 0, currentUnknown: 0
  };
}

export type InspectionObservationSummary = ReturnType<typeof emptyInspectionObservationSummary>;
type Observation = {
  id?: string; siteId?: string; url?: string; inspectionUrl?: string; siteUrl?: string | null;
  inventoryState?: string; indexable?: boolean; lastInspectedAt?: string | null;
  observedIndexState?: string; verdict?: string | null;
};

// A legacy/missing/inconsistent verdict cannot support a known-state comparison.
function observationState(row: Observation) {
  if (row.observedIndexState === 'indexed' && row.verdict === 'PASS') return 'indexed';
  if (row.observedIndexState === 'not_indexed' &&
      (row.verdict === 'FAIL' || row.verdict === 'NEUTRAL')) return 'not_indexed';
  return 'unknown';
}

function sameObservationTarget(a: Observation, b: Observation) {
  return Boolean(a.id && a.siteId && a.url && a.inspectionUrl && a.siteUrl &&
    a.id === b.id && a.siteId === b.siteId && a.url === b.url &&
    a.inspectionUrl === b.inspectionUrl && a.siteUrl === b.siteUrl &&
    a.inventoryState === 'current' && b.inventoryState === 'current' &&
    a.indexable === true && b.indexable === true);
}

export function addInspectionObservation(
  total: InspectionObservationSummary, previous: Observation | undefined, next: Observation
) {
  total.inspected++;
  const currentState = observationState(next);
  if (currentState === 'indexed') total.indexedObserved++;
  else if (currentState === 'not_indexed') total.notIndexedObserved++;
  else total.unknownObserved++;

  if (currentState === 'unknown') {
    total.notComparable++; total.currentUnknown++; return;
  }
  if (!previous?.lastInspectedAt) {
    total.notComparable++; total.priorMissing++; return;
  }
  const previousAt = Date.parse(previous.lastInspectedAt);
  const nextAt = Date.parse(next.lastInspectedAt ?? '');
  if (!sameObservationTarget(previous, next) ||
      !Number.isFinite(previousAt) || !Number.isFinite(nextAt) || previousAt >= nextAt) {
    total.notComparable++; total.identityOrTimeMismatch++; return;
  }
  const previousState = observationState(previous);
  if (previousState === 'unknown') {
    total.notComparable++; total.priorUnknown++; return;
  }
  total.comparedKnown++;
  if (currentState === previousState) total.unchangedKnown++;
  else if (currentState === 'indexed') total.gainedIndexedObserved++;
  else total.lostIndexedObserved++;
}

export function emptySiteObservationRollup(siteId: string) {
  return {
    siteId, returnedInspectionCalls: 0, inspected: 0, failed: 0, observationDetailsUnavailable: 0,
    observations: emptyInspectionObservationSummary()
  };
}

export type SiteObservationRollup = ReturnType<typeof emptySiteObservationRollup>;
const counterKeys = Object.keys(emptyInspectionObservationSummary()) as Array<keyof InspectionObservationSummary>;

function validSummary(value: unknown, inspected: number): value is InspectionObservationSummary {
  if (!value || typeof value !== 'object') return false;
  const row = value as InspectionObservationSummary;
  if (!counterKeys.every(key => Number.isSafeInteger(row[key]) && row[key] >= 0)) return false;
  return row.inspected === inspected &&
    row.indexedObserved + row.notIndexedObserved + row.unknownObserved === inspected &&
    row.comparedKnown + row.notComparable === inspected &&
    row.comparedKnown <= row.indexedObserved + row.notIndexedObserved &&
    row.gainedIndexedObserved <= row.indexedObserved &&
    row.lostIndexedObserved <= row.notIndexedObserved &&
    row.gainedIndexedObserved + row.lostIndexedObserved + row.unchangedKnown === row.comparedKnown &&
    row.priorMissing + row.priorUnknown + row.identityOrTimeMismatch + row.currentUnknown === row.notComparable &&
    row.currentUnknown === row.unknownObserved;
}

// Only fixed numeric fields are emitted; never log URLs, Google raw results, or credentials.
// If details are unexpectedly absent/inconsistent, do not manufacture an unknown verdict.
export function addInspectionResult(rollup: SiteObservationRollup, inspected: number, failed: number, summary: unknown) {
  rollup.returnedInspectionCalls++;
  rollup.inspected += inspected;
  rollup.failed += failed;
  if (!validSummary(summary, inspected)) {
    rollup.observationDetailsUnavailable += inspected;
    return;
  }
  for (const key of counterKeys) rollup.observations[key] += summary[key];
}
