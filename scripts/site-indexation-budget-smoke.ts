import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectionSlice, isProactiveInspectionCandidate, proactiveInspectionPriority } from './site-indexation-policy.js';
import { isTemporaryGoogleInspectionFailure, isGoogleInspectionAuthorizationFailure, classifyGoogleInspectionFailures } from './site-indexation-transient.js';
import { addInspectionObservation, addInspectionResult, emptyInspectionObservationSummary, emptySiteObservationRollup } from '../packages/commands/src/site-indexation-observation-summary.js';

const workflow = readFileSync('.github/workflows/site-indexation.yml', 'utf8');
const scheduler = readFileSync('scripts/site-indexation-sweep.ts', 'utf8');

function envNumber(key: string) {
  const match = workflow.match(new RegExp(`^\\s+${key}: '(\\d+)'$`, 'm'));
  assert.ok(match, `GitHub Actions must define ${key}`);
  return Number(match[1]);
}

const cron = workflow.match(/- cron: '17 ([0-9,]+) \* \* \*'/);
assert.ok(cron, 'inspection schedule must specify UTC hour slots');
const hours = cron[1].split(',').map(Number).sort((a, b) => a - b);
assert.deepEqual(hours, [1, 9, 13, 19], 'four scheduled sweeps, with the second after Pacific midnight quota reset');
assert.match(scheduler, /const RUN_INTERVAL_HOURS = 6;/);
assert.deepEqual(hours.map(hour => Math.floor(hour / 6)), [0, 1, 2, 3], 'each existing rotation slot must remain represented');

// Preserve separation from the actual nominal daily measurement schedule.
const measurement = readFileSync('.github/workflows/site-measurement.yml', 'utf8').match(/- cron: '(\d+) (\d+) \* \* \*'/);
assert.ok(measurement, 'daily measurement cron must be known');
assert.deepEqual([Number(measurement[1]), Number(measurement[2])], [23, 8]);
const measurementMinutes = Number(measurement[2]) * 60 + Number(measurement[1]);
const indexationGaps = hours.map(hour => {
  const gap = Math.abs(hour * 60 + 17 - measurementMinutes);
  return Math.min(gap, 1440 - gap);
});
assert.equal(Math.min(...indexationGaps), 54, 'nominal measurement precedes the 09:17 UTC sweep by 54 minutes');

// Only an inspection policy change on main requests immediate reconciliation.
// Scheduler implementation/diagnostic fixes wait for the next normal run.
const pushBlock = workflow.match(/^  push:\n([\s\S]*?)(?=^  [a-z_]+:)/m);
assert.ok(pushBlock, 'existing push reconciliation must remain configured');
assert.match(pushBlock[1], /^    branches: \[main\]$/m);
const pushPaths = [...pushBlock[1].matchAll(/^      - '([^']+)'$/gm)].map(match => match[1]);
assert.deepEqual(pushPaths, ['scripts/site-indexation-policy.ts'],
  'only the existing policy change triggers immediate reconciliation');
for (const path of ['.github/workflows/site-indexation.yml', 'scripts/site-indexation-sweep.ts', 'scripts/site-indexation-transient.ts', 'scripts/site-indexation-budget-smoke.ts']) {
  assert.ok(!pushPaths.includes(path), `${path} must not trigger an extra sweep`);
}
assert.match(workflow, /^  workflow_dispatch:$/m);

const perRun = envNumber('SITE_INDEXATION_PROPERTY_RUN_BUDGET');
const global = envNumber('SITE_INDEXATION_GLOBAL_RUN_BUDGET');
const guard = envNumber('SITES_INDEXATION_DAILY_BUDGET');
const chunk = envNumber('SITE_INDEXATION_SITE_CHUNK');
const proactiveMinAge = envNumber('SITE_INDEXATION_PROACTIVE_MIN_AGE_HOURS');
const scheduledDaily = perRun * hours.length;

assert.equal(perRun, 450);
assert.equal(scheduledDaily, 1800, 'use most of the 2,000/day Google per-property cap');
assert.ok(scheduledDaily <= guard && guard <= 1900, 'guard must reserve room for manual checks and third-party calls');
assert.ok(2000 - scheduledDaily >= 200, 'at least 200 daily Google requests reserved as headroom');
assert.ok(global >= perRun && global <= 10000, 'global guard must not strangle one property');
assert.ok(chunk > 0 && chunk <= 50, 'per-site chunk must respect inspect command schema');
assert.equal(proactiveMinAge, 48, 'spare quota rechecks unresolved URLs no more than once per 48-hour window');
assert.match(scheduler, /return readSiteIndexationInventoryForBatch\(siteId\);/);
assert.doesNotMatch(scheduler, /siteIndexationList/);
const measurementBatch = readFileSync('scripts/site-measurement-batch.ts', 'utf8');
assert.match(measurementBatch, /return readSiteIndexationInventoryForBatch\(siteId\);/);
assert.doesNotMatch(measurementBatch, /siteIndexationList/);
assert.match(scheduler, /proactiveCandidatesRemaining/);

const nowMs = Date.parse('2026-10-28T00:00:00.000Z');
const oldCrawledNotIndexed = {
  inventoryState: 'current',
  indexable: true,
  lastInspectedAt: '2026-10-26T00:00:00.000Z',
  consecutiveSameResults: 1,
  observedIndexState: 'not_indexed',
  coverageState: 'Crawled - currently not indexed',
  indexingState: 'INDEXING_ALLOWED',
  robotsTxtState: 'ALLOWED',
  pageFetchState: 'SUCCESSFUL',
  googleCanonical: 'https://example.com/page/',
  userCanonical: 'https://example.com/page'
};
assert.equal(isProactiveInspectionCandidate(oldCrawledNotIndexed, nowMs, proactiveMinAge), true,
  'old, successfully crawled but unindexed URLs must qualify for spare-quota rechecks');
assert.equal(isProactiveInspectionCandidate({ ...oldCrawledNotIndexed, lastInspectedAt: '2026-10-26T01:00:00.000Z' }, nowMs, proactiveMinAge), false,
  'recent observations must not be rechecked before the cooldown');
assert.equal(isProactiveInspectionCandidate({ ...oldCrawledNotIndexed, observedIndexState: 'indexed' }, nowMs, proactiveMinAge), false,
  'indexed URLs stay on their ordinary cadence');
assert.equal(isProactiveInspectionCandidate({ ...oldCrawledNotIndexed, indexingState: 'BLOCKED_BY_META_TAG' }, nowMs, proactiveMinAge), false,
  'explicit noindex/technical blockers must not be repeatedly inspected');
assert.equal(isProactiveInspectionCandidate({ ...oldCrawledNotIndexed, googleCanonical: 'https://example.com/other' }, nowMs, proactiveMinAge), false,
  'canonical conflicts require a technical fix, not repeated inspections');
assert.equal(isProactiveInspectionCandidate({
  ...oldCrawledNotIndexed,
  coverageState: 'URL is unknown to Google',
  indexingState: 'INDEXING_STATE_UNSPECIFIED',
  robotsTxtState: 'ROBOTS_TXT_STATE_UNSPECIFIED',
  pageFetchState: 'PAGE_FETCH_STATE_UNSPECIFIED',
  googleCanonical: null,
  userCanonical: null
}, nowMs, proactiveMinAge), true,
  'old URLs unknown to Google are eligible for proactive discovery-state checks');
assert.equal(isProactiveInspectionCandidate({ ...oldCrawledNotIndexed, inventoryState: 'removed' }, nowMs, proactiveMinAge), false,
  'removed URLs must never enter proactive inspection');
for (const count of [0,1,2,3]) assert.equal(isProactiveInspectionCandidate({...oldCrawledNotIndexed, consecutiveSameResults:count}, nowMs, proactiveMinAge), true);
for (const coverageState of ['Crawled - currently not indexed','Discovered - currently not indexed','URL is unknown to Google']) {
  for (const count of [4,21,22]) assert.equal(isProactiveInspectionCandidate({...oldCrawledNotIndexed, coverageState, consecutiveSameResults:count}, nowMs, proactiveMinAge), false);
}
for (const count of [-1,NaN,1.5]) assert.equal(isProactiveInspectionCandidate({...oldCrawledNotIndexed, consecutiveSameResults:count}, nowMs, proactiveMinAge), false);
assert.equal(isProactiveInspectionCandidate({...oldCrawledNotIndexed, consecutiveSameResults:0,lastInspectedAt:'2026-10-27T00:00:00.000Z'},nowMs,proactiveMinAge),false);
assert.equal(proactiveInspectionPriority('Crawled - currently not indexed'), 0);
assert.equal(proactiveInspectionPriority('Discovered - currently not indexed'), 1);
assert.equal(proactiveInspectionPriority('URL is unknown to Google'), 2);
assert.match(scheduler, /at.getUTCHours\(\) >= 18/, 'weekly snapshot must occur only on the 19 UTC run');

// Shared-domain fairness: 14 antonbase.com sites must all get a first slice,
// rather than the first 9 consuming all 450 URLs in 50-URL chunks.
let remaining = perRun;
const portions: number[] = [];
for (let unvisited = 14; unvisited > 0; unvisited--) {
  const share = inspectionSlice(remaining, unvisited, chunk);
  portions.push(share);
  remaining -= share;
}
assert.equal(remaining, 0, 'all quota should be distributed when all sites have due URLs');
assert.equal(portions.length, 14);
assert.ok(Math.max(...portions) - Math.min(...portions) <= 1,
  'each site must receive a nearly equal first-pass share');
assert.ok(portions.every(n => n > 0), 'no site may starve behind large domains');
assert.equal(inspectionSlice(450, 2, 50), 50, 'large per-site backlogs still respect 50-URL API batch cap');

// Google URL Inspection failures remain visible in run JSON but must not
// invalidate correctly saved observations from other URLs/properties.
const internal = 'HTTP 500 from https://searchconsole.googleapis.com/v1/urlInspection/index:inspect: { "error": { "code": 500, "message": "Internal error encountered." }}';
const timeout = 'The operation was aborted due to timeout';
assert.equal(isTemporaryGoogleInspectionFailure(internal), true);
assert.equal(isTemporaryGoogleInspectionFailure(timeout), true);
assert.equal(isTemporaryGoogleInspectionFailure('HTTP 503 from https://searchconsole.googleapis.com/v1/urlInspection/index:inspect'), true);
assert.equal(isTemporaryGoogleInspectionFailure('HTTP 403 from https://searchconsole.googleapis.com/v1/urlInspection/index:inspect'), false);
assert.equal(isTemporaryGoogleInspectionFailure('Firestore 429 RESOURCE_EXHAUSTED'), false);
assert.equal(isTemporaryGoogleInspectionFailure('The operation was aborted due to timeout', 'site-operation'), false, 'ambiguous site/storage timeouts remain operational failures');
assert.equal(isTemporaryGoogleInspectionFailure('schema is invalid'), false);
const temporaryOnly = classifyGoogleInspectionFailures(2, [{error:internal},{error:timeout}]);
assert.deepEqual(temporaryOnly,{transient:2,other:0,unreported:0});
assert.deepEqual(classifyGoogleInspectionFailures(3,[{error:internal},{error:'HTTP 403 from https://searchconsole.googleapis.com/v1/urlInspection/index:inspect'},{error:timeout}]), {transient:2,other:1,unreported:0});
assert.deepEqual(classifyGoogleInspectionFailures(3,[{error:internal}]), {transient:1,other:2,unreported:2}, 'truncated error details must not be assumed transient');
// The job's exit code depends on nontransient (blocking) failures only.
assert.equal(temporaryOnly.other,0);

const denied = 'HTTP 403 from https://searchconsole.googleapis.com/v1/urlInspection/index:inspect: PERMISSION_DENIED';
assert.equal(isGoogleInspectionAuthorizationFailure(denied), true);
assert.equal(isGoogleInspectionAuthorizationFailure('HTTP 401 from https://searchconsole.googleapis.com/v1/urlInspection/index:inspect'), true);
assert.equal(isGoogleInspectionAuthorizationFailure('invalid_grant'), true);
for (const message of [internal, timeout, 'HTTP 503 from https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', 'Firestore 429 RESOURCE_EXHAUSTED', 'HTTP 200 OK', 'schema is invalid']) {
  assert.equal(isGoogleInspectionAuthorizationFailure(message), false);
}
assert.deepEqual(classifyGoogleInspectionFailures(1,[{error:denied}]), {transient:0,other:1,unreported:0}, 'authorization failure remains blocking');
// The due result or thrown authorization error must set the same property-local
// flag before the proactive inventory read. No additional API or DB lookup.
const due = scheduler.slice(scheduler.indexOf('async function sweepProperty'), scheduler.indexOf('// If the normal due queue is sparse'));
assert.match(due, /let proactiveAuthorizationBlocked = false/);
assert.match(due, /callFailures\.some\([\s\S]*?isGoogleInspectionAuthorizationFailure\(item\.error\)\)\) proactiveAuthorizationBlocked = true/);
assert.match(due, /if \(isGoogleInspectionAuthorizationFailure\(message\)\) proactiveAuthorizationBlocked = true/);
assert.match(due, /emptyProactiveInventories\.delete\(site\.id\);[\s\S]*?siteIndexationInspectWithObservationSummary\([\s\S]*?if \(result\.proactiveInventoryEmpty === true\) emptyProactiveInventories\.add\(site\.id\)/,
  'only the last actual due call may certify the inventory; errors and unknowns discard prior proof');
assert.match(scheduler, /if \(remaining > 0 && !firestoreQuotaExhausted && !proactiveAuthorizationBlocked\) \{\s*for \(const site of ordered\) \{[\s\S]*?if \(emptyProactiveInventories\.has\(site\.id\)\) continue;\s*try \{\s*const rows = await allIndexationRows\(site\.id\)/);
assert.match(scheduler, /isProactiveInspectionCandidate\(row, Number\.MAX_SAFE_INTEGER, proactiveMinAgeHours\)/,
  'recent otherwise eligible URLs remain on the fresh-read path, without time-boundary error');


console.log(JSON.stringify({
  scheduledRunsPerDay: hours.length,
  scheduledMaxPerPropertyPerDay: scheduledDaily,
  dailySharedGuardPerProperty: guard,
  GoogleQPDHeadroom: 2000 - scheduledDaily,
  allPropertiesRunGuard: global
}));

// Count only committed, comparable observation events (not unique URL inventory).
const oldAt = '2026-12-25T10:00:00.000Z';
const newAt = '2026-12-26T10:00:00.000Z';
const baseObservation = {
  id: 'one', siteId: 'site-a', url: 'https://fixture.example/one', inspectionUrl: 'https://fixture.example/one/',
  siteUrl: 'sc-domain:fixture.example', inventoryState: 'current', indexable: true, lastInspectedAt: oldAt,
  observedIndexState: 'not_indexed', verdict: 'FAIL'
};
const indexedObservation = { ...baseObservation, lastInspectedAt: newAt, observedIndexState: 'indexed', verdict: 'PASS' };
const observations = emptyInspectionObservationSummary();
addInspectionObservation(observations, baseObservation, indexedObservation);
addInspectionObservation(observations, { ...indexedObservation, lastInspectedAt: oldAt }, { ...baseObservation, lastInspectedAt: newAt });
addInspectionObservation(observations, { ...baseObservation, verdict: 'NEUTRAL' }, { ...baseObservation, lastInspectedAt: newAt });
addInspectionObservation(observations, undefined, indexedObservation);
addInspectionObservation(observations, { ...baseObservation, lastInspectedAt: null }, indexedObservation);
addInspectionObservation(observations, { ...baseObservation, observedIndexState: 'unknown', verdict: 'PARTIAL' }, indexedObservation);
addInspectionObservation(observations, { ...baseObservation, verdict: null }, indexedObservation);
addInspectionObservation(observations, baseObservation, { ...indexedObservation, observedIndexState: 'unknown', verdict: 'PARTIAL' });
const identityMismatches = [
  { ...baseObservation, id: 'other' },
  { ...baseObservation, siteId: 'site-b' },
  { ...baseObservation, siteUrl: 'https://fixture.example/' },
  { ...baseObservation, inspectionUrl: 'https://fixture.example/one' },
  { ...baseObservation, url: 'https://fixture.example/other' },
  { ...baseObservation, inventoryState: 'removed' },
  { ...baseObservation, indexable: false },
  { ...baseObservation, lastInspectedAt: newAt },
  { ...baseObservation, lastInspectedAt: 'not-a-date' },
  { ...baseObservation, lastInspectedAt: '2026-12-27T10:00:00Z' }
];
for (const previous of identityMismatches) addInspectionObservation(observations, previous, indexedObservation);
assert.equal(observations.inspected, 18);
assert.equal(observations.indexedObserved, 15);
assert.equal(observations.notIndexedObserved, 2);
assert.equal(observations.unknownObserved, 1);
assert.equal(observations.comparedKnown, 3);
assert.equal(observations.gainedIndexedObserved, 1);
assert.equal(observations.lostIndexedObserved, 1);
assert.equal(observations.unchangedKnown, 1);
assert.equal(observations.notComparable, 15);
assert.equal(observations.priorMissing, 2);
assert.equal(observations.priorUnknown, 2);
assert.equal(observations.identityOrTimeMismatch, 10);
assert.equal(observations.currentUnknown, 1);
const siteA = emptySiteObservationRollup('site-a');
const siteB = emptySiteObservationRollup('site-b');
addInspectionResult(siteA, observations.inspected, 2, observations);
addInspectionResult(siteA, observations.inspected, 0, observations); // e.g. due + proactive
addInspectionResult(siteB, 1, 0, undefined); // details missing, not a Google unknown verdict
addInspectionResult(siteB, 1, 0, { ...emptyInspectionObservationSummary(), inspected: 1, secret: 'must-not-leak' });
// Arithmetic alone is insufficient: a gained index must be indexed now, and a
// lost index must be known not-indexed now.
addInspectionResult(siteB, 1, 0, {
  ...emptyInspectionObservationSummary(), inspected: 1, notIndexedObserved: 1, comparedKnown: 1, gainedIndexedObserved: 1
});
addInspectionResult(siteB, 1, 0, {
  ...emptyInspectionObservationSummary(), inspected: 1, indexedObserved: 1, comparedKnown: 1, lostIndexedObserved: 1
});
addInspectionResult(siteB, 1, 0, {
  ...emptyInspectionObservationSummary(), inspected: 1, unknownObserved: 1, comparedKnown: 1, unchangedKnown: 1
});
addInspectionResult(siteB, 0, 0, emptyInspectionObservationSummary());
assert.equal(siteA.observations.inspected, 36);
assert.equal(siteA.observations.gainedIndexedObserved, 2);
assert.equal(siteA.failed, 2);
assert.equal(siteB.returnedInspectionCalls, 6);
assert.equal(siteB.inspected, 5);
assert.equal(siteB.observationDetailsUnavailable, 5);
assert.equal(siteB.observations.inspected, 0);
assert.equal(siteB.observations.gainedIndexedObserved, 0);
assert.equal(siteB.observations.lostIndexedObserved, 0);
assert.equal(siteB.observations.unknownObserved, 0);
assert.ok(!/https?:|must-not-leak/.test(JSON.stringify([siteA, siteB])));
