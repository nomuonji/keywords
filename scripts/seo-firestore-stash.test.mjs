import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture, readStash, validateRecords, collectSnapshot, plan } from './seo-firestore-stash.mjs';

const sha = n => n.repeat(40);
const full = n => n.repeat(64);
const url = 'https://example.org/article/';
const record = (overrides = {}) => ({
  schema: 'my46-reconciliation-v1', repository: 'owner/site', pr: 7,
  head: sha('1'), mergeCommit: sha('2'), newBlob: sha('3'), path: 'content/article.md',
  url, fullSha: full('4'), valueRisk: 0.12, claimRisk: 0.2, ledger: 'pending', ...overrides
});
const now = new Date('2026-12-30T11:00:00Z');
const snapshot = (tasks = []) => ({ checkedAt: now.toISOString(), sites: [{ siteId: 'site', repo: 'owner/site', complete: true }], tasks });
const proof = (overrides = {}) => ({
  repository: 'owner/site', pr: 7, url, siteId: 'site', prMerged: true, mainContainsMerge: true,
  productionCommit: sha('5'), productionStatus: 'success', canonical: url, indexable: true,
  sourceMatches: true, sourceBlob: sha('3'), originalSourceBlob: sha('3'), fullSha: full('4'),
  scoreFullSha: full('4'), valueRisk: 0.12, claimRisk: 0.2,
  contractAllowsPostPublicationVerification: true, ...overrides
});
const task = (overrides = {}) => ({
  id: 'task-1', repo: 'owner/site', siteId: 'site', revision: 3, status: 'completed',
  taskType: 'technical', targetUrls: [url], resultCommitSha: sha('5'), executionClaim: null,
  deploymentVerification: { status: 'verified', deployedCommitSha: sha('5'), checkedAt: now.toISOString() }, ...overrides
});

test('capture is content addressed, idempotent and detects corruption', () => {
  const dir = mkdtempSync(join(tmpdir(), 'seo-stash-'));
  try {
    const path = capture([record()], dir);
    assert.equal(capture([record()], dir), path);
    assert.deepEqual(readStash(path).records, [record()]);
    const data = JSON.parse(readFileSync(path, 'utf8'));
    data.records[0].valueRisk = 0.3;
    writeFileSync(path, JSON.stringify(data));
    assert.throws(() => readStash(path), /digest/);
    assert.throws(() => capture([record()], dir));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('invalid or sensitive evidence never enters the stash', () => {
  assert.throws(() => validateRecords([record({ fullSha: 'abc' })]));
  assert.throws(() => validateRecords([record({ url: 'https://example.org/?token=abc' })]));
  assert.throws(() => validateRecords([record({ apiKey: 'anything' })]), /Sensitive/);
  assert.throws(() => validateRecords([record({ ledger: 'verified' })]));
});
test('a quota failure stops the one site scan without retry or next-site read', async () => {
  const calls = [];
  await assert.rejects(collectSnapshot(async q => {
    calls.push(q);
    throw Error('429');
  }, [{ siteId: 'site', repo: 'owner/site' },{siteId:'other',repo:'owner/other'}], () => now), /429/);
  assert.deepEqual(calls, [{siteId:'site',repo:'owner/site'}]);
});
test('all-status snapshot preserves the old complete ordering, refusal and alias rows',async()=>{
  const statuses=['proposed','ready','issued','in_progress','completed','cancelled','superseded'];
  const a=statuses.flatMap((status,i)=>[task({id:status+'-old',status,updatedAt:'2026-12-29T00:00:00Z'}),task({id:status+'-new',status,updatedAt:'2026-12-30T00:00:00Z',...(i===5?{history:[{event:'git_operation_refused'}],targetUrls:['https://old.pages.dev/article/'],gitOperationCheckpoint:{phase:'refused'}}:{})})]);
  const oldResult=statuses.flatMap(status=>a.filter(t=>t.status===status).sort((x,y)=>y.updatedAt.localeCompare(x.updatedAt)));
  const calls=[];
  const got=await collectSnapshot(async q=>{calls.push(q);return {items:[...a].sort((x,y)=>y.updatedAt.localeCompare(x.updatedAt))};},[{siteId:'site',repo:'owner/site'}],()=>now);
  assert.deepEqual(calls,[{siteId:'site',repo:'owner/site'}]);
  assert.deepEqual(got,snapshot(oldResult));
});
test('truncated, unknown or changing task lists cannot establish absence', async () => {
  const site=[{ siteId: 'site', repo: 'owner/site' }];
  const rows=(count,status)=>Array.from({length:count},(_,i)=>task({id:'task-'+i,status}));
  await assert.rejects(collectSnapshot(async () => ({ items: rows(100,'ready') }),site), /Incomplete/);
  await assert.rejects(collectSnapshot(async () => ({ items: rows(700,'ready') }),site), /Incomplete/);
  await assert.rejects(collectSnapshot(async () => ({ items: [task({status:'unknown'})] }),site), /identity/);
  await assert.rejects(collectSnapshot(async () => ({ items: [task({status:undefined})] }),site), /identity/);
  await assert.rejects(collectSnapshot(async () => ({ items: [task({repo:'other/site'})] }),site), /identity/);
  await assert.rejects(collectSnapshot(async () => ({ items: [task(),task({revision:4})] }),site), /changed/);
  await assert.rejects(collectSnapshot(async () => ({ items: [task(),task()] }),site), /changed/);
});
test('creation is only a review suggestion after complete search and proof', () => {
  assert.equal(plan([record()], snapshot(), [proof()], now)[0].action, 'review_create');
  assert.equal(plan([record()], snapshot(), [proof({ contractAllowsPostPublicationVerification: false })], now)[0].action, 'hold');
  assert.equal(plan([record()], { ...snapshot(), sites: [] }, [proof()], now)[0].action, 'hold');
  assert.equal(plan([record()], snapshot(), [proof({ scoreFullSha: full('6') })], now)[0].action, 'hold');
  assert.equal(plan([record()], snapshot(), [proof({ fullSha: full('6') })], now)[0].action, 'hold');
  assert.throws(() => plan([record()], snapshot(), [proof()], new Date(now.getTime() + 900001)), /Refresh/);
});
test('same PR and task are grouped and competing or refused work is held', () => {
  const second = 'https://example.org/other/';
  const records = [record({ taskId: 'task-1' }), record({ pr: 8, taskId: 'task-1', url: second })];
  const proofs = [proof(), proof({ pr: 8, url: second })];
  const t = task({ targetUrls: [url, second], history: [{ event: 'git_operation_refused' }] });
  const result = plan(records, snapshot([t]), proofs, now);
  assert.equal(result.length, 1);
  assert.equal(result[0].action, 'hold');
  assert.equal(plan([record()], snapshot([task({ status: 'in_progress', executionClaim: { runId: 'other' } })]), [proof()], now)[0].action, 'hold');
  assert.equal(plan([record({ taskId: 'missing' })], snapshot([task()]), [proof()], now)[0].action, 'hold');
});
test('verified receipt requires matching task binding and exact production commit', () => {
  const p = proof({ verifiedTaskId: 'task-1', verifiedTaskRevision: 3 });
  const result = plan([record()], snapshot([task()]), [p], now)[0];
  assert.equal(result.action, 'already_verified');
  assert.equal(result.receipt.revision, 3);
  assert.equal(plan([record()], snapshot([task()]), [proof()], now)[0].action, 'hold');
  assert.equal(plan([record()], snapshot([task({ deploymentVerification: { status: 'verified', deployedCommitSha: sha('6') } })]), [p], now)[0].action, 'hold');
});
test('technical work is one group and requires each table and source witness', () => {
  const second = 'https://example.org/other/';
  const r = { schema: 'my46-technical-verification-v1', repository: 'owner/site', pr: 7,
    head: sha('1'), mergeCommit: sha('2'), ledger: 'pending', files: [{ path: 'build.mjs', newBlob: sha('3') }],
    affected: [{ url, sourceBlob: sha('3'), fullSha: full('4'), browserTableVisible: true },
      { url: second, sourceBlob: sha('3'), fullSha: full('4') }] };
  const p = [proof({ technicalFilesVerified: true, tableVerified: true }), proof({ url: second, canonical: second, technicalFilesVerified: true })];
  assert.equal(plan([r], snapshot(), p, now)[0].action, 'review_create');
  p[0].tableVerified = false;
  assert.equal(plan([r], snapshot(), p, now)[0].action, 'hold');
});
