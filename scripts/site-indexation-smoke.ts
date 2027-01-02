import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { field, value } from '../packages/db/src/firestore.js';
import { isProactiveInspectionCandidate } from './site-indexation-policy.js';
import {
  siteIndexationInspect,
  siteIndexationInspectWithObservationSummary,
  siteIndexationInventorySave,
  siteIndexationList,
  readSiteIndexationInventoryForBatch,
  siteIndexationSnapshotSave,
  siteIndexationSummary
} from '../packages/commands/src/site-indexation.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
  client_email: 'test@example.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  project_id: 'test'
});
process.env.FIREBASE_PROJECT_ID = 'test';
process.env.GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN = 'test-gsc-token';
process.env.KEYWORDS_ALLOW_PRIVATE_FETCH = '1';
process.env.SITES_INDEXATION_DAILY_BUDGET = '2';

const root = 'projects/test/databases/(default)/documents/';
const docs = new Map<string, any>();
let revision = 0;
const inspectedUrls: string[] = [];
const requestTrace: string[] = [];
let overrideVerdict: string | undefined;
let replacePriorOnBundleConflict = false;
let simulatedBundleConflicts = 0;
let batchQuotaBlockedPath: string | undefined;
const originalFetch = globalThis.fetch;

docs.set(`${root}sites/site-i`, {
  name: `${root}sites/site-i`,
  fields: {
    id: field('site-i'),
    localProjectId: field(null),
    siteShape: field('database'),
    name: field('Indexation Test'),
    repository: field('nomuonji/site-i'),
    productionUrl: field('https://shikaku.antonbase.com/'),
    deploymentProvider: field('other'),
    ga4PropertyId: field(null),
    searchConsoleProperty: field('sc-domain:antonbase.com'),
    status: field('active'),
    revision: field(1),
    createdAt: field('2026-10-01T00:00:00.000Z'),
    updatedAt: field('2026-10-01T00:00:00.000Z')
  },
  updateTime: 'seed-site'
});

function relativePath(url: string) {
  const parsed = new URL(url);
  const marker = '/documents/';
  const index = parsed.pathname.indexOf(marker);
  if (index < 0) return '';
  return decodeURIComponent(parsed.pathname.slice(index + marker.length));
}

function listCollection(path: string) {
  const prefix = `${root}${path}/`;
  return [...docs.values()].filter(doc => {
    if (!String(doc.name).startsWith(prefix)) return false;
    return String(doc.name).slice(prefix.length).split('/').length === 1;
  });
}

globalThis.fetch = async (input, init) => {
  const url = String(input);
  const method = String(init?.method ?? 'GET').toUpperCase();
  requestTrace.push(`${method} ${url}`);

  if (url === 'https://oauth2.googleapis.com/token') {
    return Response.json({ access_token: 'firestore-test-token', expires_in: 3600 });
  }

  if (url === 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect') {
    const body = JSON.parse(String(init?.body ?? '{}'));
    inspectedUrls.push(body.inspectionUrl);
    if (body.inspectionUrl.endsWith('/fail-request/')) {
      return Response.json({ error: { message: 'forbidden' } }, { status: 403 });
    }
    const verdict = overrideVerdict ?? (body.inspectionUrl.endsWith('/not-indexed/') ? 'FAIL' : 'PASS');
    return Response.json({
      inspectionResult: {
        indexStatusResult: {
          verdict,
          coverageState: verdict === 'FAIL' ? 'Crawled - currently not indexed' : 'Submitted and indexed',
          robotsTxtState: 'ALLOWED',
          indexingState: 'INDEXING_ALLOWED',
          pageFetchState: 'SUCCESSFUL',
          lastCrawlTime: '2026-10-06T00:00:00Z',
          googleCanonical: body.inspectionUrl,
          userCanonical: body.inspectionUrl
        }
      }
    });
  }

  assert.ok(url.startsWith('https://firestore.googleapis.com/'), `Unexpected network request: ${url}`);
  const body = init?.body ? JSON.parse(String(init.body)) : null;

  if (url.endsWith(':commit') && method === 'POST') {
    // Inject one concurrent update of the prior observation. The failed CAS must not
    // leak its stale comparison into the summary returned by the successful retry.
    const conflictPath = `${root}sites/site-observation/indexationBundle/current`;
    if (replacePriorOnBundleConflict && (body.writes ?? []).some((write: any) => write.update.name === conflictPath)) {
      replacePriorOnBundleConflict = false;
      simulatedBundleConflicts++;
      const previous = docs.get(conflictPath);
      const rows = JSON.parse(gunzipSync(Buffer.from(String(value(previous.fields.data)), 'base64')).toString('utf8'));
      const row = rows.find((item: any) => item.inspectionUrl.endsWith('/verdict/'));
      row.verdict = 'PASS';
      row.observedIndexState = 'indexed';
      row.coverageState = 'Submitted and indexed';
      row.lastInspectedAt = new Date(Date.parse(row.lastInspectedAt) + 1).toISOString();
      revision++;
      docs.set(conflictPath, {
        ...previous, fields: {
          ...previous.fields, data: field(gzipSync(Buffer.from(JSON.stringify(rows)), { level: 6 }).toString('base64'))
        }, updateTime: `revision-${revision}`
      });
      return Response.json({ error: { message: 'precondition mismatch' } }, { status: 412 });
    }
    // Simulate Firestore's atomic compare-and-set preconditions for bundle writes.
    for (const write of body.writes ?? []) {
      const previous = docs.get(write.update.name);
      if ((write.currentDocument?.exists === false && previous) ||
          (write.currentDocument?.updateTime && previous?.updateTime !== write.currentDocument.updateTime)) {
        return Response.json({ error: { message: 'precondition mismatch' } }, { status: 412 });
      }
    }
    for (const write of body.writes ?? []) {
      revision++;
      docs.set(write.update.name, { ...write.update, updateTime: `revision-${revision}` });
    }
    return Response.json({});
  }

  const path = relativePath(url);

  if (method === 'POST' && path.endsWith(':runQuery')) {
    const query = body.structuredQuery;
    const collectionPath = path.replace(/:runQuery$/, '') + '/' + query.from[0].collectionId;
    let candidates = listCollection(collectionPath);
    const filter = query.where;
    if (filter?.unaryFilter) {
      assert.equal(filter.unaryFilter.op, 'IS_NULL');
      const key = filter.unaryFilter.field.fieldPath;
      candidates = candidates.filter(doc => !doc.fields[key] || doc.fields[key].nullValue === null);
    } else if (filter?.fieldFilter) {
      const key = filter.fieldFilter.field.fieldPath;
      const max = filter.fieldFilter.value.stringValue;
      candidates = candidates.filter(doc => doc.fields[key]?.stringValue && doc.fields[key].stringValue <= max);
    }
    return Response.json(candidates.slice(0, query.limit).map(document => ({ document })));
  }

  if (method === 'PATCH') {
    revision++;
    const name = `${root}${path}`;
    docs.set(name, { name, fields: body.fields, updateTime: `revision-${revision}` });
    return Response.json(docs.get(name));
  }

  if (method === 'GET') {
    if (path === batchQuotaBlockedPath) return Response.json({ error: { message: 'daily quota exceeded' } }, { status: 429 });
    const segments = path.split('/').filter(Boolean);
    if (segments.length % 2 === 1) {
      return Response.json({ documents: listCollection(path) });
    }
    const doc = docs.get(`${root}${path}`);
    return doc ? Response.json(doc) : Response.json({}, { status: 404 });
  }

  throw new Error(`Unhandled Firestore request: ${method} ${url}`);
};

try {
  const inventory = await siteIndexationInventorySave({
    siteId: 'site-i',
    records: [
      {
        url: 'https://shikaku.antonbase.com/licenses/a/',
        pageFamily: 'qualification',
        indexable: true,
        sourceFingerprint: 'sha-a',
        lastPublishedAt: '2026-10-01T00:00:00.000Z',
        lastChangedAt: '2026-10-01T00:00:00.000Z'
      },
      {
        url: 'https://shikaku.antonbase.com/licenses/b/',
        pageFamily: 'qualification',
        indexable: true,
        sourceFingerprint: 'sha-b',
        lastPublishedAt: '2026-10-01T00:00:00.000Z',
        lastChangedAt: '2026-10-01T00:00:00.000Z'
      }
    ]
  });
  assert.equal(inventory.received, 2);
  assert.equal(inventory.created, 2);
  assert.equal(inventory.failed, 0);

  assert.equal(listCollection('sites/site-i/indexationBundle').length, 1,
    'a two-URL site must occupy exactly one Firestore bundle document');
  assert.equal(listCollection('sites/site-i/indexationUrls').length, 0,
    'new inspections must never create legacy per-URL documents');
  const revisionAfterCreate = revision;
  const repeatedInventory = await siteIndexationInventorySave({
    siteId: 'site-i',
    records: [
      {
        url: 'https://shikaku.antonbase.com/licenses/a/',
        pageFamily: 'qualification',
        indexable: true,
        sourceFingerprint: 'sha-a',
        lastPublishedAt: '2026-10-01T00:00:00.000Z',
        lastChangedAt: '2026-10-01T00:00:00.000Z'
      },
      {
        url: 'https://shikaku.antonbase.com/licenses/b/',
        pageFamily: 'qualification',
        indexable: true,
        sourceFingerprint: 'sha-b',
        lastPublishedAt: '2026-10-01T00:00:00.000Z',
        lastChangedAt: '2026-10-01T00:00:00.000Z'
      }
    ]
  });
  assert.equal(repeatedInventory.updated, 0);
  assert.equal(repeatedInventory.unchanged, 2);
  assert.equal(revision, revisionAfterCreate, 'unchanged daily inventory reconciliation must not write Firestore documents');

  // Identity stays one URL record, while actual Inspection target keeps the
  // sitemap slash. A target change must invalidate the previous observation.
  const changedTarget = await siteIndexationInventorySave({
    siteId: 'site-i', records: [{ url: 'https://shikaku.antonbase.com/licenses/a', pageFamily: 'qualification', indexable: true }]
  });
  assert.equal(changedTarget.created, 0);
  assert.equal(changedTarget.updated, 1);
  const repairedTarget = await siteIndexationInventorySave({
    siteId: 'site-i', records: [{ url: 'https://shikaku.antonbase.com/licenses/a/', pageFamily: 'qualification', indexable: true }]
  });
  assert.equal(repairedTarget.created, 0);
  assert.equal(repairedTarget.updated, 1);

  const listedBefore = await siteIndexationList({ siteId: 'site-i', limit: 100 });
  assert.equal(listedBefore.items.length, 2);
  assert.ok(listedBefore.items.every(item => item.nextInspectionAt));
  assert.ok(listedBefore.items.every(item => item.inspectionUrl.endsWith('/')));
  assert.ok(listedBefore.items.some(item => item.url.endsWith('/licenses/a')), 'identity URL omits trailing slash');

  // Credential-less ChatGPT/MCP calls must not consume the shared property quota.
  const authKeys = [
    'GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN',
    'GOOGLE_OAUTH_ACCESS_TOKEN',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN',
    'GOOGLE_OAUTH_REFRESH_TOKEN'
  ] as const;
  const savedAuth = authKeys.map(key => process.env[key]);
  try {
    for (const key of authKeys) delete process.env[key];
    await assert.rejects(
      siteIndexationInspect({ siteId: 'site-i', urls: ['https://shikaku.antonbase.com/licenses/a/'] }),
      /credentials are not configured; URL Inspection quota was not reserved/
    );
    assert.equal(listCollection('indexationQuotaDays').length, 0,
      'missing OAuth must fail before writing the shared quota ledger');
    assert.equal(inspectedUrls.length, 0, 'no Google URL Inspection call should run without credentials');
  } finally {
    authKeys.forEach((key, i) => {
      if (savedAuth[i] === undefined) delete process.env[key];
      else process.env[key] = savedAuth[i];
    });
  }

  const first = await siteIndexationInspect({
    siteId: 'site-i',
    urls: ['https://shikaku.antonbase.com/licenses/a/']
  });
  assert.equal(first.inspected, 1);
  assert.equal(first.failed, 0);
  assert.equal(first.results[0].observedIndexState, 'indexed');
  assert.equal(first.results[0].inspectionUrl, 'https://shikaku.antonbase.com/licenses/a/');
  assert.deepEqual(inspectedUrls, ['https://shikaku.antonbase.com/licenses/a/'],
    'URL Inspection MUST receive exact sitemap/canonical path, not slashless identity');
  assert.equal(first.quota.used, 1);
  assert.equal(first.quota.remaining, 1);
  const firstNextDays = (Date.parse(first.results[0].nextInspectionAt!) - Date.now()) / 86_400_000;
  assert.ok(firstNextDays > 20.9 && firstNextDays < 21.1, 'newly indexed URLs are rechecked after 21 days');

  const summary = await siteIndexationSummary({ siteId: 'site-i' });
  assert.equal(summary.indexableCount, 2);
  assert.equal(summary.inspectedCount, 1);
  assert.equal(summary.indexedObservedCount, 1);
  assert.equal(summary.inspectionCoverage, 0.5);
  assert.equal(summary.observedIndexationRate, 1);
  assert.equal(summary.byPageFamily.qualification.indexableCount, 2);
  assert.equal(summary.quota?.used, 1);

  const second = await siteIndexationInspect({
    siteId: 'site-i',
    urls: ['https://shikaku.antonbase.com/licenses/b/']
  });
  assert.equal(second.inspected, 1);
  assert.equal(second.quota.used, 2);
  assert.equal(second.quota.remaining, 0);

  const blocked = await siteIndexationInspect({
    siteId: 'site-i',
    urls: ['https://shikaku.antonbase.com/licenses/a/']
  });
  assert.equal(blocked.inspected, 0);
  assert.equal(blocked.skipped, 1);
  assert.equal(blocked.quota.reserved, 0);

  const listedAfter = await siteIndexationList({ siteId: 'site-i', limit: 100 });
  assert.equal(listedAfter.items.length, 2, 're-inspection must overwrite the URL cache rather than append URL-level history');

  const snapshot = await siteIndexationSnapshotSave({ siteId: 'site-i' });
  assert.equal(snapshot.siteId, 'site-i');
  assert.equal(snapshot.summary.indexedObservedCount, 2);
  assert.equal(listCollection('indexationSnapshots').length, 1);

  const removed = await siteIndexationInventorySave({
    siteId: 'site-i',
    records: [{ url: 'https://shikaku.antonbase.com/licenses/b/', pageFamily: 'qualification', indexable: false, inventoryState: 'removed' }]
  });
  assert.equal(removed.updated, 1);
  const afterRemoval = await siteIndexationList({ siteId: 'site-i', limit: 100 });
  const removedRow = afterRemoval.items.find(item => item.url.includes('/licenses/b'));
  assert.equal(removedRow?.nextInspectionAt, null);

  const restored = await siteIndexationInventorySave({
    siteId: 'site-i',
    records: [{ url: 'https://shikaku.antonbase.com/licenses/b/', pageFamily: 'qualification', indexable: true, inventoryState: 'current' }]
  });
  assert.equal(restored.updated, 1);
  const afterRestore = await siteIndexationList({ siteId: 'site-i', limit: 100 });
  const restoredRow = afterRestore.items.find(item => item.url.includes('/licenses/b'));
  assert.ok(restoredRow?.nextInspectionAt, 'reactivated URLs must return to the due queue');

  // An inventory with a legacy +48h hold must not stay idle while property
  // quota is available. A truly fresh published page still gets a 6h buffer.
  const sourceSite = docs.get(`${root}sites/site-i`);
  docs.set(`${root}sites/site-j`, {
    ...sourceSite, name: `${root}sites/site-j`,
    fields: { ...sourceSite.fields,
      id: field('site-j'),
      productionUrl: field('https://new.antonbase.com/'),
      searchConsoleProperty: field('sc-domain:new.antonbase.com')
    }
  });
  const freshAt = new Date().toISOString();
  await siteIndexationInventorySave({
    siteId: 'site-j', records: [
      { url: 'https://new.antonbase.com/old/', pageFamily: 'guide', indexable: true,
        lastPublishedAt: '2026-09-01T00:00:00.000Z' },
      { url: 'https://new.antonbase.com/fresh/', pageFamily: 'guide', indexable: true,
        lastPublishedAt: freshAt }
    ]
  });
  const newRows = (await siteIndexationList({ siteId: 'site-j' })).items;
  const oldRow = newRows.find(row => row.inspectionUrl.endsWith('/old/'))!;
  const freshRow = newRows.find(row => row.inspectionUrl.endsWith('/fresh/'))!;
  assert.ok(Date.parse(oldRow.nextInspectionAt!) <= Date.now(),
    'old pages must be inspectable on the next quota-available sweep');
  assert.ok(Date.parse(freshRow.nextInspectionAt!) > Date.now(),
    'truly new pages get a short crawl grace period');
  const bundle = docs.get(`${root}sites/site-j/indexationBundle/current`);
  const bundleRows = JSON.parse(gunzipSync(Buffer.from(value(bundle.fields.data) as string, 'base64')).toString('utf8'));
  bundleRows.find((row: any) => row.id === oldRow.id).nextInspectionAt = new Date(Date.parse(freshAt) + 48 * 60 * 60 * 1000).toISOString();
  bundle.fields.data = field(gzipSync(Buffer.from(JSON.stringify(bundleRows))).toString('base64'));
  const ordinary = await siteIndexationInspect({ siteId: 'site-j', limit: 2 });
  assert.equal(ordinary.inspected, 0, 'legacy hold produces no normal due URLs');
  const accelerated = await siteIndexationInspect({ siteId: 'site-j', limit: 2, accelerateUninspected: true });
  assert.equal(accelerated.inspected, 1, 'spare property quota should cover old held URL');
  assert.equal(accelerated.results[0].inspectionUrl, 'https://new.antonbase.com/old/');
  assert.equal(accelerated.quota.used, 1);
  assert.ok(!inspectedUrls.includes('https://new.antonbase.com/fresh/'),
    'fresh pages must not consume quota during initial crawl buffer');
  assert.equal((await siteIndexationInspect({ siteId: 'site-j', limit: 2, accelerateUninspected: true })).inspected, 0,
    'already inspected and fresh pages are not repeatedly polled');
  const finalRows = (await siteIndexationList({ siteId: 'site-j' })).items;
  assert.equal(finalRows.filter(row => row.lastInspectedAt).length, 1);
  assert.equal(finalRows.filter(row => !row.lastInspectedAt).length, 1);
  assert.equal((await siteIndexationSummary({ siteId: 'site-j' })).inspectedCount, 1);

  // Existing per-URL records must migrate losslessly, without deleting rollback data.
  docs.set(`${root}sites/site-k`, {
    ...sourceSite, name: `${root}sites/site-k`,
    fields: { ...sourceSite.fields,
      id: field('site-k'),
      productionUrl: field('https://new.antonbase.com/'),
      searchConsoleProperty: field('sc-domain:new.antonbase.com')
    }
  });
  const migratedRow = { ...finalRows[0], siteId: 'site-k' };
  const oldPath = `${root}sites/site-k/indexationUrls/${migratedRow.id}`;
  docs.set(oldPath, {
    name: oldPath, fields: Object.fromEntries(Object.entries(migratedRow).map(([key, item]) => [key, field(item)])),
    updateTime: 'legacy-seed'
  });
  const imported = await siteIndexationList({ siteId: 'site-k' });
  assert.equal(imported.items.length, 1);
  assert.equal(imported.items[0].lastInspectedAt, migratedRow.lastInspectedAt);
  assert.equal(listCollection('sites/site-k/indexationBundle').length, 1);
  assert.ok(docs.has(oldPath), 'legacy source must be retained until migration is verified');

  // The API budget is per Search Console property, not per URL/site.
  // With a second property, failures retry quickly then progressively back off.
  process.env.SITES_INDEXATION_DAILY_BUDGET = '5';
  // Three identical PASS observations should extend the interval to 60 days.
  const secondStablePass = await siteIndexationInspect({
    siteId: 'site-j', urls: ['https://new.antonbase.com/old/']
  });
  const thirdStablePass = await siteIndexationInspect({
    siteId: 'site-j', urls: ['https://new.antonbase.com/old/']
  });
  assert.equal(secondStablePass.inspected, 1);
  assert.equal(thirdStablePass.inspected, 1);
  const stablePassDays = (Date.parse(thirdStablePass.results[0].nextInspectionAt!) - Date.now()) / 86_400_000;
  assert.ok(Math.abs(stablePassDays - 60) < 0.1,
    'three identical PASS observations must schedule 60-day reinspection');

  docs.set(`${root}sites/site-negative`, {
    ...sourceSite, name: `${root}sites/site-negative`,
    fields: {
      ...sourceSite.fields,
      id: field('site-negative'),
      productionUrl: field('https://negative.antonbase.com/'),
      searchConsoleProperty: field('sc-domain:negative.antonbase.com')
    }
  });
  await siteIndexationInventorySave({
    siteId: 'site-negative',
    records: [{ url: 'https://negative.antonbase.com/not-indexed/', pageFamily: 'guide', indexable: true }]
  });
  for (const [round, expectedDays] of [3, 7, 7, 14].entries()) {
    const inspected = await siteIndexationInspect({
      siteId: 'site-negative', urls: ['https://negative.antonbase.com/not-indexed/']
    });
    assert.equal(inspected.inspected, 1);
    assert.equal(inspected.results[0].observedIndexState, 'not_indexed');
    const days = (Date.parse(inspected.results[0].nextInspectionAt!) - Date.now()) / 86_400_000;
    assert.ok(Math.abs(days - expectedDays) < 0.1,
      `negative check ${round + 1} must schedule ${expectedDays}-day retry; got ${days}`);
  }

  const afterNegativeRechecks = (await siteIndexationList({ siteId: 'site-negative' })).items[0];
  assert.equal(afterNegativeRechecks.consecutiveSameResults, 4);
  await siteIndexationInventorySave({
    siteId: 'site-negative',
    records: [{
      url: 'https://negative.antonbase.com/not-indexed/',
      pageFamily: 'guide',
      indexable: true,
      sourceFingerprint: 'updated-content-sha'
    }]
  });
  const changedContent = (await siteIndexationList({ siteId: 'site-negative' })).items[0];
  assert.equal(changedContent.consecutiveSameResults, 0,
    'source changes must discard stale stability streaks');
  const changedHours = (Date.parse(changedContent.nextInspectionAt!) - Date.now()) / 3_600_000;
  assert.ok(changedHours > 5.9 && changedHours < 6.1,
    'changed source content must be eligible for reinspection after 6h');

  // Exercise the actual opt-in scheduler entrypoint, including successful and failed CAS.
  process.env.SITES_INDEXATION_DAILY_BUDGET = '20';
  docs.set(`${root}sites/site-observation`, {
    ...sourceSite, name: `${root}sites/site-observation`,
    fields: { ...sourceSite.fields,
      id: field('site-observation'),
      productionUrl: field('https://observations.antonbase.com/'),
      searchConsoleProperty: field('sc-domain:observations.antonbase.com')
    }
  });
  const target = 'https://observations.antonbase.com/verdict/';
  const newTarget = 'https://observations.antonbase.com/new/';
  const failedTarget = 'https://observations.antonbase.com/fail-request/';
  await siteIndexationInventorySave({
    siteId: 'site-observation', records: [target, newTarget, failedTarget].map(url => ({ url }))
  });
  const input = { siteId: 'site-observation', urls: [target] };
  const pause = () => new Promise(resolve => setTimeout(resolve, 10));
  overrideVerdict = 'FAIL';
  const baseline = await siteIndexationInspect(input);
  assert.equal(baseline.inspected, 1);
  assert.ok(!Object.hasOwn(baseline, 'observationSummary'), 'ordinary command response stays unchanged');
  await assert.rejects(siteIndexationInspect({ ...input, reportObservations: true }), /unrecognized/i);

  await pause();
  overrideVerdict = 'PASS';
  let beforeTrace = requestTrace.length;
  const gain = await siteIndexationInspectWithObservationSummary(input);
  const withReportingTrace = requestTrace.slice(beforeTrace);
  assert.equal(gain.inspected, 1);
  assert.equal(gain.observationSummary?.indexedObserved, 1);
  assert.equal(gain.observationSummary?.comparedKnown, 1);
  assert.equal(gain.observationSummary?.gainedIndexedObserved, 1);
  assert.equal(gain.observationSummary?.notComparable, 0);

  await pause();
  beforeTrace = requestTrace.length;
  const ordinaryWithoutReporting = await siteIndexationInspect(input);
  assert.ok(!Object.hasOwn(ordinaryWithoutReporting, 'observationSummary'));
  assert.deepEqual(requestTrace.slice(beforeTrace), withReportingTrace,
    'aggregate reporting must not change Google or Firestore request sequences');

  await pause();
  overrideVerdict = 'FAIL';
  const loss = await siteIndexationInspectWithObservationSummary(input);
  assert.equal(loss.observationSummary?.notIndexedObserved, 1);
  assert.equal(loss.observationSummary?.lostIndexedObserved, 1);
  await pause();
  overrideVerdict = 'PARTIAL';
  const unknown = await siteIndexationInspectWithObservationSummary(input);
  assert.equal(unknown.inspected, 1);
  assert.equal(unknown.observationSummary?.unknownObserved, 1);
  assert.equal(unknown.observationSummary?.currentUnknown, 1);
  assert.equal(unknown.observationSummary?.lostIndexedObserved, 0);
  await pause();
  overrideVerdict = 'PASS';
  const fromUnknown = await siteIndexationInspectWithObservationSummary(input);
  assert.equal(fromUnknown.observationSummary?.priorUnknown, 1);
  assert.equal(fromUnknown.observationSummary?.comparedKnown, 0);
  assert.equal(fromUnknown.observationSummary?.gainedIndexedObserved, 0);

  await pause();
  overrideVerdict = 'FAIL';
  await siteIndexationInspect(input);
  await pause();
  overrideVerdict = 'PASS';
  replacePriorOnBundleConflict = true;
  const googleBeforeConflict = inspectedUrls.length;
  const conflict = await siteIndexationInspectWithObservationSummary(input);
  assert.equal(simulatedBundleConflicts, 1);
  assert.equal(inspectedUrls.length - googleBeforeConflict, 1, 'CAS retry must not repeat Google inspection');
  assert.equal(conflict.inspected, 1);
  assert.equal(conflict.observationSummary?.inspected, 1);
  assert.equal(conflict.observationSummary?.unchangedKnown, 1, 'compare against final CAS snapshot, not stale earlier attempt');
  assert.equal(conflict.observationSummary?.gainedIndexedObserved, 0);

  const partial = await siteIndexationInspectWithObservationSummary({ siteId: 'site-observation', urls: [newTarget, failedTarget] });
  assert.equal(partial.inspected, 1);
  assert.equal(partial.failed, 1);
  assert.equal(partial.observationSummary?.inspected, 1);
  assert.equal(partial.observationSummary?.priorMissing, 1);
  assert.equal(partial.observationSummary?.indexedObserved, 1);
  assert.equal(partial.observationSummary?.unknownObserved, 0, 'failed request is not an unknown Google verdict');
  // Avoid ordinary due selection of the failed URL; this fixture checks an empty due queue explicitly.
  await siteIndexationInventorySave({
    siteId: 'site-observation', records: [{ url: failedTarget, inventoryState: 'removed', indexable: false }]
  });
  const noDueInput = {siteId:'site-observation',limit:1,accelerateUninspected:true};
  const noDueGoogleBefore=inspectedUrls.length;
  beforeTrace=requestTrace.length;
  const noneDue=await siteIndexationInspectWithObservationSummary(noDueInput);
  const noDueInternalTrace=requestTrace.slice(beforeTrace);
  assert.equal(noneDue.reason,'no_due_urls');
  assert.equal(noneDue.inspected,0);
  assert.equal(noneDue.observationSummary?.inspected,0);
  assert.ok(!Object.hasOwn(noneDue,'quota'));
  assert.equal(noDueInternalTrace.filter(row=>row.includes('/indexationQuotaDays/')).length,0);
  assert.ok(!noDueInternalTrace.some(row=>row.includes(':commit')));
  beforeTrace=requestTrace.length;
  const noneDuePublic=await siteIndexationInspect(noDueInput);
  const noDuePublicTrace=requestTrace.slice(beforeTrace);
  assert.equal(noneDuePublic.reason,'no_due_urls');
  assert.equal(noneDuePublic.inspected,0);
  assert.ok(!Object.hasOwn(noneDuePublic,'observationSummary'));
  assert.ok(noneDuePublic.quota);
  assert.equal(noneDuePublic.quota.siteUrl,'sc-domain:observations.antonbase.com');
  assert.equal(noneDuePublic.quota.limit,20);
  assert.equal(noneDuePublic.quota.remaining,20-noneDuePublic.quota.used);
  assert.equal(noDuePublicTrace.filter(row=>row.includes('/indexationQuotaDays/')).length,1);
  assert.deepEqual(noDuePublicTrace.filter(row=>!row.includes('/indexationQuotaDays/')),noDueInternalTrace);
  assert.equal(inspectedUrls.length,noDueGoogleBefore);

  // Reuse a definitive negative proof from the due read without exposing rows,
  // changing the public command, or adding any Firestore/Google request.
  const mayNeedProactive = (row: Parameters<typeof isProactiveInspectionCandidate>[0]) =>
    isProactiveInspectionCandidate(row, Number.MAX_SAFE_INTEGER, 48);
  assert.ok(!Object.hasOwn(noneDue, 'proactiveInventoryEmpty'), 'missing predicate is unknown');
  beforeTrace=requestTrace.length;
  const provedEmpty=await siteIndexationInspectWithObservationSummary(noDueInput, mayNeedProactive);
  assert.equal(provedEmpty.proactiveInventoryEmpty, true);
  assert.equal(provedEmpty.inspected, 0);
  assert.deepEqual(requestTrace.slice(beforeTrace), noDueInternalTrace);
  beforeTrace=requestTrace.length;
  await readSiteIndexationInventoryForBatch('site-observation');
  const avoidedReads = requestTrace.slice(beforeTrace);
  assert.equal(avoidedReads.filter(row=>row.startsWith('GET ') && row.includes('/documents/sites/site-observation')).length, 2,
    'negative proof avoids the redundant site and compressed bundle GETs');

  // A recently observed unresolved URL can mature during the sweep: keep the
  // fresh-read path even when it is not old enough right now.
  overrideVerdict='FAIL';
  await siteIndexationInspect(input);
  const hasPotential=await siteIndexationInspectWithObservationSummary(noDueInput, mayNeedProactive);
  assert.ok(!Object.hasOwn(hasPotential,'proactiveInventoryEmpty'));
  assert.equal(hasPotential.inspected,0);
  const actualPotential=(await readSiteIndexationInventoryForBatch('site-observation')).find(row=>row.inspectionUrl===target)!;
  assert.equal(isProactiveInspectionCandidate(actualPotential, Date.now(), 48),false);
  assert.equal(mayNeedProactive(actualPotential),true);

  function makeTargetDue() {
    const path=root+'sites/site-observation/indexationBundle/current';
    const doc=docs.get(path);
    const rows=JSON.parse(gunzipSync(Buffer.from(String(value(doc.fields.data)),'base64')).toString('utf8'));
    rows.find((item:any)=>item.inspectionUrl===target).nextInspectionAt='2026-01-01T00:00:00.000Z';
    docs.set(path,{...doc,fields:{...doc.fields,data:field(gzipSync(Buffer.from(JSON.stringify(rows)), {level:6}).toString('base64'))},updateTime:'due-'+(++revision)});
  }
  // The successful CAS inventory, not the pre-inspection FAIL, can prove empty.
  makeTargetDue();
  overrideVerdict='PASS';
  const firstCas=await siteIndexationInspectWithObservationSummary(noDueInput, mayNeedProactive);
  assert.equal(firstCas.inspected,1);
  assert.equal(firstCas.observationSummary?.inspected,1);
  assert.equal(firstCas.proactiveInventoryEmpty,true);
  // Known competing writes cause uncertainty even if the final rows are empty.
  makeTargetDue();
  replacePriorOnBundleConflict=true;
  const conflictBefore=inspectedUrls.length;
  const conflictedProof=await siteIndexationInspectWithObservationSummary(noDueInput, mayNeedProactive);
  assert.equal(simulatedBundleConflicts,2);
  assert.equal(inspectedUrls.length-conflictBefore,1);
  assert.equal(conflictedProof.inspected,1);
  assert.equal(conflictedProof.observationSummary?.inspected,1);
  assert.ok(!Object.hasOwn(conflictedProof,'proactiveInventoryEmpty'));
  assert.ok(!Object.hasOwn(await siteIndexationInspectWithObservationSummary(input, mayNeedProactive),'proactiveInventoryEmpty'),'explicit selection cannot produce a skip proof');
  assert.ok(!Object.hasOwn(await siteIndexationInspect(noDueInput),'proactiveInventoryEmpty'),'ordinary public response is unchanged');
  overrideVerdict = undefined;


  // Both whole-inventory batch callers should use one existing storage read,
  // rather than refetching the complete bundle for each presentation page.
  const seedBatchSite=(id:string)=>{
    const name=root+'sites/'+id, seed=docs.get(root+'sites/site-i');
    docs.set(name,{...seed,name,fields:{...seed.fields,id:field(id),productionUrl:field('https://batch.example.com/')}});
  };
  const makeBatchRows=(siteId:string)=>Array.from({length:1001},(_,i)=>{
    const url='https://batch.example.com/item-'+i;
    return {...finalRows[0], siteId, id:createHash('sha256').update(url).digest('hex').slice(0,40),
      url, inspectionUrl:url, updatedAt:new Date(Date.UTC(2026,11,1+i%3)).toISOString()};
  });
  const seedBatchBundle=(siteId:string,records:any[],count=0)=>{
    const path=root+'sites/'+siteId+'/indexationBundle/';
    const zip=(rows:any[])=>field(gzipSync(Buffer.from(JSON.stringify(rows)),{level:6}).toString('base64'));
    const fields=count?{format:field('sharded'),encoding:field('gzip-base64'),shardCount:field(count)}:
      {format:field('single'),encoding:field('gzip-base64'),data:zip(records)};
    docs.set(path+'current',{name:path+'current',fields,updateTime:'seed-current'});
    if(count){
      const groups:any[][]=Array.from({length:count},()=>[]);
      for(const row of records) groups[createHash('sha256').update(row.id).digest().readUInt32BE(0)%count].push(row);
      for(let i=0;i<count;i++)docs.set(path+'shard-'+i,{name:path+'shard-'+i,fields:{data:zip(groups[i])},updateTime:'seed-shard-'+i});
    }
  };
  const readWholeViaOldPages=async(siteId:string)=>{
    let token:string|undefined;
    const rows=[];
    do{
      const page=await siteIndexationList({siteId,limit:500,...(token?{pageToken:token}:{})});
      rows.push(...page.items);
      token=page.nextPageToken??undefined;
    }while(token);
    return rows;
  };
  const readsForSite=(start:number,siteId:string)=>requestTrace.slice(start).filter(line=>line.startsWith('GET ')&&line.includes('/documents/sites/'+siteId)).length;
  for(const [siteId,shards] of [['site-batch-single',0],['site-batch-sharded',4]] as const){
    seedBatchSite(siteId);
    seedBatchBundle(siteId,makeBatchRows(siteId),shards);
    let traceBefore=requestTrace.length;
    const pages=await readWholeViaOldPages(siteId);
    assert.equal(pages.length,1001);
    assert.equal(readsForSite(traceBefore,siteId),3*(2+shards),'each old page rereads site, root, and every shard');
    assert.ok(!requestTrace.slice(traceBefore).some(line=>line.startsWith('POST ')&&line.endsWith(':commit')),'ordinary read must not rewrite existing bundle');
    traceBefore=requestTrace.length;
    const snapshot=await readSiteIndexationInventoryForBatch(siteId);
    assert.deepEqual(snapshot,pages,'complete sorted rows, ties and page boundaries identical');
    assert.equal(new Set(snapshot.map(row=>row.id)).size,1001);
    assert.equal(readsForSite(traceBefore,siteId),2+shards,'one whole batch read, including all shards');
    assert.ok(!requestTrace.slice(traceBefore).some(line=>line.startsWith('POST ')&&line.endsWith(':commit')));
    if(!shards){
      const target=snapshot[0];
      await siteIndexationInventorySave({siteId,records:[{url:target.inspectionUrl,inventoryState:'removed',indexable:false}]});
      traceBefore=requestTrace.length;
      const fresh=await readSiteIndexationInventoryForBatch(siteId);
      assert.equal(fresh.find(row=>row.id===target.id)?.inventoryState,'removed','new call must see actual intervening update');
      assert.equal(readsForSite(traceBefore,siteId),2,'no cache across actual writes or separate batch reads');
    }else{
      docs.delete(root+'sites/'+siteId+'/indexationBundle/shard-2');
      await assert.rejects(readSiteIndexationInventoryForBatch(siteId),/Indexation shard missing/);
    }
  }
  // Existing legacy storage migrates through the same non-destructive CAS path.
  const batchLegacySite='site-batch-legacy';
  seedBatchSite(batchLegacySite);
  const batchLegacyRow=makeBatchRows(batchLegacySite)[0];
  const batchLegacyPath=root+'sites/'+batchLegacySite+'/indexationUrls/'+batchLegacyRow.id;
  docs.set(batchLegacyPath,{name:batchLegacyPath,fields:Object.fromEntries(Object.entries(batchLegacyRow).map(([k,v])=>[k,field(v)])),updateTime:'seed-legacy-batch'});
  const batchLegacy=await readSiteIndexationInventoryForBatch(batchLegacySite);
  assert.equal(batchLegacy.length,1);
  assert.equal(batchLegacy[0].id,batchLegacyRow.id);
  assert.equal(batchLegacy[0].lastInspectedAt,batchLegacyRow.lastInspectedAt);
  assert.ok(docs.has(batchLegacyPath),'legacy source retained');
  assert.ok(docs.has(root+'sites/'+batchLegacySite+'/indexationBundle/current'),'migration committed through existing path');
  const missingSiteTrace=requestTrace.length;
  await assert.rejects(readSiteIndexationInventoryForBatch('site-batch-absent'),/Site not found/);
  assert.equal(readsForSite(missingSiteTrace,'site-batch-absent'),1,'do not read a bundle without the existing site');
  // Quota rejection must never turn into an empty or partial snapshot.
  // Daily quota circuit is process-local; this fixture is deliberately last.
  batchQuotaBlockedPath='sites/site-batch-single/indexationBundle/current';
  const quotaTrace=requestTrace.length;
  await assert.rejects(readSiteIndexationInventoryForBatch('site-batch-single'),/Firestore request failed \(429\)/);
  assert.equal(readsForSite(quotaTrace,'site-batch-single'),2,'site and one bundle attempt, no retry on daily quota');
  console.log('Indexation batch inventory passed: 1001 rows, 6→2 single or 18→6 sharded reads, stable ties, migration, fresh reads, missing site/shard and quota rejection.');
  console.log('site indexation smoke passed: initial coverage priority, legacy backlog, 6h fresh grace, idempotent inventory, quota, snapshot, and committed observation summaries');
} finally {
  globalThis.fetch = originalFetch;
}
