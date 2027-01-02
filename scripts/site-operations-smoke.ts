import {prepareDirectReceipt,prepareDirectDraftRevision,prepareDirectDraftRevisionCompletion} from './seo-direct-receipt-plan.mjs';
import assert from 'node:assert/strict';
import { createHash, createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { directDraftRevisionPrNumber,directDraftRevisionSample,validateDirectDraftCompletion,DIRECT_DRAFT_REVISION_EVENT,validateDirectDraftRetirement,witnessedDirectDraftRetirement,DIRECT_DRAFT_RETIREMENT_EVENT } from '../packages/commands/src/seo-direct-draft-revision.js';
import { finalDraftSample,canonicalKey,type EditorialTriage } from '../packages/commands/src/editorial-public-triage.js';
import { siteEditorialWorklist } from '../packages/commands/src/editorial-site-worklist.js';
import { CLEF_REPAIR_RUBRIC } from '../packages/commands/src/editorial-repair-queue.js';
import { CLEF_SAMPLE_POLICY_V3 as DRAFT_V3 } from '../packages/commands/src/editorial-sample-policy.js';
import { PUBLIC_CLEF_RECEIPT_VERSION,PUBLIC_CLEF_RECEIPT_ISSUER,PUBLIC_CLEF_MODEL,PUBLIC_CLEF_RUBRIC,PUBLIC_CLEF_KEYS_ENV,signedPublicCanonicalJson,signedPublicSha,signedProviderPayload,signedOrdinaryRequest } from '../packages/commands/src/editorial-signed-public-observation.js';
import { field } from '../packages/db/src/firestore.js';
import {
  metricSnapshotSave,
  optimizationContext,
  optimizationEventCreate,
  optimizationEventList,
  optimizationEventUpdate,
  siteArticleSave,
  siteRegistryGet,
  siteRegistryResolve,
  siteRegistrySave,
  siteDirectionCreate,
  siteDirectionGet,
  siteDirectionList,
  siteDirectionUpdate,
  seoRecoveryStatus,
  seoRecoveryPortfolioUpdate,
  seoRecoverySiteUpdate,
  seoPortfolioPolicyGet, seoPortfolioPolicyUpdate, seoPortfolioAllocationStatus,
  seoTaskClaim, reclaimVerifiedExpiredDraft,
  seoTaskCreate,
  seoTaskGet,
  seoTaskHeartbeat,
  seoTaskList, seoTaskStashSnapshotRead,
  seoTaskUpdate
} from '../packages/commands/src/remote-site-operations.js';

// Deterministic Firestore double. Never loads .env or touches production data.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'test@example.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), project_id: 'test' });
process.env.FIREBASE_PROJECT_ID = 'test';
process.env.KEYWORDS_REMOTE_MCP_TOKEN = 'test-only-token';
const root = 'projects/test/databases/(default)/documents/';
const docs = new Map<string, any>();
let sequence = 0;
let seoTaskCollectionScans = 0;
let seoTaskDocumentsRead = 0;
let seoTaskSnapshotQueries=0;
let seoTaskSnapshotResponseOverride:unknown=undefined;
let optimizationEventDocumentsRead = 0;
let optimizationEventQueryCount = 0;
let rejectOptimizationEventQuery = false;
let optimizationEventResponseOverride: unknown = undefined;
let articleRegistryQueries = 0;
const seoTaskStatusQueries: string[] = [];
const firestorePointReads: string[] = [];
const originalFetch = globalThis.fetch;
const decodeField = (value: any): any => value?.stringValue ?? value?.integerValue ?? value?.doubleValue ?? value?.booleanValue ?? null;

docs.set(`${root}siteStructures/concept-a`, { name: `${root}siteStructures/concept-a`, fields: { title: field('Concept A'), revision: field(1) }, updateTime: 'seed-1' });

globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'test-access-token', expires_in: 3600 });
  assert.ok(url.startsWith('https://firestore.googleapis.com/'), `Unexpected network: ${url}`);
  const parsed = new URL(url);
  const path = parsed.pathname.replace('/v1/', '');
  if ((init?.method ?? 'GET') === 'GET') firestorePointReads.push(path);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (path.endsWith('/seoTasks') && (init?.method ?? 'GET') === 'GET') seoTaskCollectionScans++;
  if (url.endsWith(':runQuery') && body?.structuredQuery?.from?.[0]?.collectionId === 'seoTasks') {
    const filters = body.structuredQuery.where.compositeFilter?.filters ?? [body.structuredQuery.where];
    for (const { fieldFilter: filter } of filters) {
      if (['status', 'deploymentVerification.status'].includes(filter.field.fieldPath))
        seoTaskStatusQueries.push(String(decodeField(filter.value)));
    }
  }

  if (url.endsWith(':commit')) {
    for (const write of body.writes) {
      const previous = docs.get(write.update.name);
      if (write.currentDocument?.exists === false && previous) return Response.json({}, { status: 409 });
      if (write.currentDocument?.updateTime && previous?.updateTime !== write.currentDocument.updateTime) return Response.json({}, { status: 409 });
    }
    for (const write of body.writes) docs.set(write.update.name, { ...write.update, updateTime: `revision-${++sequence}` });
    return Response.json({});
  }

  if (url.endsWith(':runQuery')) {
    const query = body.structuredQuery;
    const collection = query.from[0].collectionId;
    if(collection==='optimizationEvents'){
      optimizationEventQueryCount++;
      if(rejectOptimizationEventQuery)return Response.json({error:{message:'daily quota exceeded'}},{status:429});
      if(optimizationEventResponseOverride!==undefined)return Response.json(optimizationEventResponseOverride);
    }
    if (collection === 'articles') articleRegistryQueries++;
    const snapshotQuery=collection==='seoTasks'&&query.limit===700;
    if(snapshotQuery){
      seoTaskSnapshotQueries++;
      assert.deepEqual(query,{from:[{collectionId:'seoTasks'}],where:{fieldFilter:{field:{fieldPath:'siteId'},op:'EQUAL',value:field('site-a')}},limit:700});
      if(seoTaskSnapshotResponseOverride!==undefined)return Response.json(seoTaskSnapshotResponseOverride);
    }
    const filters = query.where.compositeFilter?.filters ?? [query.where];
    const queryField = (fields: any, fieldPath: string) => fieldPath.split('.').reduce((node, key) => node?.mapValue?.fields?.[key] ?? node?.[key], fields);
    const rows = [...docs.values()]
      .filter(doc => doc.name.startsWith(`${root}${collection}/`) && filters.every(({ fieldFilter: filter }: any) =>
        decodeField(queryField(doc.fields, filter.field.fieldPath)) === decodeField(filter.value)))
      .slice(0, Number(query.limit ?? 500))
      .map(document => ({ document }));
    if (collection === 'seoTasks') seoTaskDocumentsRead += rows.length;
    if (collection === 'optimizationEvents') optimizationEventDocumentsRead += rows.length;
    if(collection==='optimizationEvents'||snapshotQuery||(collection==='seoTasks'&&filters.some(({fieldFilter}:any)=>fieldFilter.field.fieldPath==='repo'))){
      const readTime='2026-12-30T04:45:00.000Z';
      return Response.json(rows.length ? rows.map(row=>({...row,readTime})) : [{readTime}]);
    }
    return Response.json(rows);
  }

  if (/\/(sites|articles|metricSnapshots|optimizationEvents|siteDirections|seoTasks|seoRecoveryControls|seoRecoverySites)$/.test(path)) {
    const collection = path.split('/').at(-1)!;
    const all = [...docs.values()].filter(doc => doc.name.startsWith(`${root}${collection}/`));
    if (parsed.searchParams.get('orderBy') === 'updatedAt desc')
      all.sort((a, b) => String(decodeField(b.fields.updatedAt)).localeCompare(String(decodeField(a.fields.updatedAt))));
    const documents = all.slice(0, Number(parsed.searchParams.get('pageSize') ?? 50));
    if (collection === 'seoTasks') seoTaskDocumentsRead += documents.length;
    return Response.json({ documents });
  }

  return docs.has(path) ? Response.json(docs.get(path)) : Response.json({}, { status: 404 });
};

try {
  const site = await siteRegistrySave({
    id: 'site-a', expectedRevision: 0, siteConceptId: 'concept-a', localProjectId: 'local-project-a', name: 'Site A', repository: 'nomuonji/site-a',
    productionUrl: 'https://example.com', deploymentProvider: 'vercel', siteShape: 'database', ga4PropertyId: 'properties/123',
    searchConsoleProperty: 'sc-domain:example.com', status: 'active'
  });
  assert.equal(site.revision, 1);
  assert.equal(site.productionUrl, 'https://example.com/');
  assert.equal((await siteRegistryGet({ id: 'site-a' })).siteConceptId, 'concept-a');
  assert.equal((await siteRegistryGet({ id: 'site-a' })).siteShape, 'database');
  assert.equal((await siteRegistryResolve({ localProjectId: 'local-project-a' })).site?.id, 'site-a');
  assert.equal((await siteRegistryResolve({ productionUrl: 'https://EXAMPLE.com:443/?utm_source=smoke#fragment' })).site?.id, 'site-a');
  assert.equal((await siteRegistryResolve({ localProjectId: 'missing-project' })).site, null);
  await assert.rejects(siteRegistrySave({ id: 'site-a', expectedRevision: 0, status: 'paused' }), /Revision conflict/);
  await assert.rejects(siteRegistrySave({ id: 'site-b', expectedRevision: 0, siteConceptId: 'missing', name: 'x', repository: 'nomuonji/x', productionUrl: 'https://x.example' }), /Unknown siteConceptId/);
  await assert.rejects(siteRegistrySave({ id: 'site-b', expectedRevision: 0, localProjectId: 'local-project-a', name: 'x', repository: 'nomuonji/x', productionUrl: 'https://x.example' }), /already linked/);
  await assert.rejects(siteRegistrySave({
    id: 'site-c', expectedRevision: 0, localProjectId: 'local-project-c', name: 'Duplicate Site', repository: 'nomuonji/site-c',
    productionUrl: 'https://example.com/?utm_source=duplicate#fragment'
  }), /productionUrl is already linked/);

  // Record-only planner handoff must persist without GitHub Issues, support
  // deduplication and transition to execution, and keep the versioned contract explicit.
  const readyTask = await seoTaskCreate({
    id: 'seo-ready-a', siteId: 'site-a', targetUrls: ['https://example.com/article-a'],
    repo: 'nomuonji/site-a', taskType: 'revise', title: 'Correct sourced article claim',
    rationale: 'Complete site digest and verified current repo HEAD show a specific outdated claim.',
    evidence: ['Complete 90-day site digest and verified current default-branch article gap.'],
    evaluation: {
      evaluatorId: 'content_incremental_value',
      evaluatorVersion: '1.0.0',
      decision: 'proceed',
      confidence: 'medium_to_high',
      evidenceSourceIds: ['google_scaled_content_policy', 'google_ai_content_guidance'],
      inference: 'The change adds a sourced correction with concrete user value rather than expanding content for volume.'
    },
    dedupeKey: 'site-a:revise:article-a:claim-correction', createdBy: 'site-operations-smoke'
  });
  assert.equal(readyTask.status, 'ready');
  assert.equal(readyTask.allocationBucket, null, 'valid unallocated task remains permitted by policy');
  assert.equal(readyTask.estimatedEffortUnits, null);
  assert.equal(readyTask.issueUrl, null);
  assert.equal(readyTask.issueNumber, null);
  assert.equal(readyTask.evaluation?.evaluatorId, 'content_incremental_value');
  assert.equal(readyTask.evaluation?.evaluatorVersion, '1.0.0');
  assert.deepEqual(readyTask.evaluation?.evidenceSourceIds, ['google_scaled_content_policy', 'google_ai_content_guidance']);
  assert.equal(readyTask.deploymentVerification.status, 'pending');
  assert.equal(readyTask.deploymentVerification.productionUrl, 'https://example.com/article-a');
  assert.equal(readyTask.executionClaim, null);
  assert.equal(readyTask.deliveryHandoff.state, 'none');
  assert.equal(readyTask.history[0].event, 'ready');
  assert.equal((await seoTaskGet({ id: readyTask.id })).status, 'ready');
  assert.equal((await seoTaskList({ siteId: 'site-a', status: 'ready' })).items.length, 1);
  const scansBeforeReady = seoTaskCollectionScans;
  const readyFromStatusQuery = await seoTaskList({ status: 'ready', limit: 20 });
  assert.ok(readyFromStatusQuery.items.some(item => item.id === readyTask.id));
  assert.equal(seoTaskCollectionScans, scansBeforeReady, 'scheduler ready lookup must not list 500 unrelated task documents');
  assert.ok(seoTaskStatusQueries.includes('ready'));
  const scansBeforeProposed = seoTaskCollectionScans;
  await seoTaskList({ status: 'proposed', limit: 20 });
  assert.equal(seoTaskCollectionScans, scansBeforeProposed, 'proposed/cooldown review must use an indexed status query');
  assert.ok(seoTaskStatusQueries.includes('proposed'));
  const emptyProgress = await seoTaskList({ status: 'in_progress', limit: 20 });
  assert.equal(emptyProgress.items.length, 0);
  assert.ok(seoTaskStatusQueries.includes('in_progress'));
  // Existing recovery snapshot used seven exact status queries and seven
  // site point reads. The new CLI-only reader does one of each and retains
  // the same rows (including a legacy refusal/alias with optional fields).
  const snapStatuses=['proposed','ready','issued','in_progress','completed','cancelled','superseded'] as const;
  const seed=docs.get(root+'seoTasks/'+readyTask.id);
  const tempIds=snapStatuses.map(status=>'snapshot-fixture-'+status);
  for(const [i,status] of snapStatuses.entries()){
    const id=tempIds[i];
    const fields={...seed.fields,id:field(id),status:field(status),updatedAt:field('2026-12-30T00:00:00.000Z')};
    if(status==='cancelled'){
      fields.history=field([{event:'git_operation_refused'}]);
      fields.targetUrls=field(['https://old.pages.dev/article/']);
      delete fields.executionClaim;delete fields.gitOperationCheckpoint;
    }
    docs.set(root+'seoTasks/'+id,{name:root+'seoTasks/'+id,fields,updateTime:'snap'});
  }
  const pointBefore=firestorePointReads.length,readsBefore=seoTaskDocumentsRead,queriesBefore=seoTaskSnapshotQueries;
  const fresh=await seoTaskStashSnapshotRead({siteId:'site-a',repo:'nomuonji/site-a'});
  assert.equal(seoTaskSnapshotQueries-queriesBefore,1);
  assert.deepEqual(firestorePointReads.slice(pointBefore),[root+'sites/site-a']);
  assert.equal(seoTaskDocumentsRead-readsBefore,8);
  await assert.rejects(seoTaskStashSnapshotRead({siteId:'site-a',repo:'wrong/site'}),/identity/);
  assert.equal(seoTaskSnapshotQueries-queriesBefore,1);
  const pointOld=firestorePointReads.length,readOld=seoTaskDocumentsRead;
  const old=[];
  for(const status of snapStatuses)old.push(...(await seoTaskList({siteId:'site-a',status,limit:100})).items);
  assert.equal(firestorePointReads.length-pointOld,7);
  assert.equal(seoTaskDocumentsRead-readOld,8);
  assert.deepEqual(snapStatuses.flatMap(status=>fresh.items.filter(t=>t.status===status)),old);
  const at='2026-12-30T04:45:00.000Z',fullRow={document:seed,readTime:at};
  for(const bad of [
    [],
    [fullRow,{readTime:at,done:false}],
    [fullRow,fullRow],
    [{...fullRow,document:{...seed,name:root+'wrongCollection/'+readyTask.id}}],
    [{...fullRow,document:{...seed,fields:{...seed.fields,status:field('unknown')}}}],
    [{...fullRow,document:{...seed,fields:{...seed.fields,id:field('wrong')}}}],
    Array.from({length:700},()=>fullRow),
  ]){
    seoTaskSnapshotResponseOverride=bad;
    await assert.rejects(seoTaskStashSnapshotRead({siteId:'site-a',repo:'nomuonji/site-a'}));
  }
  seoTaskSnapshotResponseOverride=[{readTime:at}];
  assert.deepEqual(await seoTaskStashSnapshotRead({siteId:'site-a',repo:'nomuonji/site-a'}),{items:[]});
  seoTaskSnapshotResponseOverride=undefined;
  for(const id of tempIds)docs.delete(root+'seoTasks/'+id);
  await assert.rejects(seoTaskCreate({
    siteId: 'site-a', targetUrls: ['https://example.com/article-a'], repo: 'nomuonji/site-a',
    taskType: 'revise', title: 'Duplicate wording', rationale: 'Same underlying change.',
    evidence: ['Same existing action.'], dedupeKey: 'site-a:revise:article-a:claim-correction'
  }), /Open SEO task already exists/);
  // A safety refusal is not an ordinary cancelled draft. Verify that the
  // scheduler cannot reissue the same dedupeKey or revive the Task status.
  const rejectedFixture = {
    siteId: 'site-a', targetUrls: ['https://example.com/safety-refusal'],
    repo: 'nomuonji/site-a', taskType: 'revise' as const,
    title: 'Verify task safety refusal replay boundary',
    rationale: 'Test that a safety-denied change cannot be recycled into a new active task.',
    evidence: ['Synthetic in-memory regression fixture only.'],
    dedupeKey: 'site-a:revise:safety-denied-001', createdBy: 'site-operations-smoke'
  };
  const safetyReady = await seoTaskCreate(rejectedFixture);
  const safetyCancelled = await seoTaskUpdate({
    id: safetyReady.id, expectedRevision: safetyReady.revision, status: 'cancelled',
    appendHistory: {
      actor: 'site-operations-smoke', event: 'safety_write_rejected_task_cancelled',
      detail: 'Synthetic tool safety refusal; no source write, branch or handoff.'
    }
  });
  assert.equal(safetyCancelled.status, 'cancelled');
  assert.equal(safetyCancelled.executionClaim, null);
  await assert.rejects(seoTaskCreate(rejectedFixture), /Safety-rejected SEO task/);
  // Historical Worker refusal used a different stable event than the older
  // safety-cancelled event. Preserve the same quarantine on all entry points.
  const workerRefusedFixture = {...rejectedFixture, dedupeKey:'site-a:revise:worker-operation-refused'};
  const workerRefusedReady = await seoTaskCreate(workerRefusedFixture);
  const workerRefusedCancelled = await seoTaskUpdate({
    id:workerRefusedReady.id,expectedRevision:workerRefusedReady.revision,status:'cancelled',
    appendHistory:{actor:'site-operations-smoke',event:'worker_operation_refused',detail:'Synthetic explicit checkpoint write refusal; no retry.'}
  });
  await assert.rejects(seoTaskCreate(workerRefusedFixture), /Safety-rejected SEO task/);
  await assert.rejects(seoTaskUpdate({id:workerRefusedCancelled.id,expectedRevision:workerRefusedCancelled.revision,status:'ready'}),/Safety-rejected SEO task cannot be restarted/);
  await assert.rejects(seoTaskClaim({id:workerRefusedCancelled.id,expectedRevision:workerRefusedCancelled.revision,runId:'smoke-worker-refusal-run-001'}),/Safety-rejected SEO task cannot be reclaimed/);
  const {hasRecordedSeoTaskRefusal}=await import('../packages/commands/src/seo-task-refusal.js');
  const {preparedHandoffHasRecordedRefusal}=await import('./seo-prepared-ref-handoff-gate.js');
  assert.equal(preparedHandoffHasRecordedRefusal(workerRefusedCancelled),true);
  assert.equal(hasRecordedSeoTaskRefusal({history:[{event:'confirmed_refused_execution_cancelled'}]}),true);
  assert.equal(hasRecordedSeoTaskRefusal({gitOperationCheckpoint:{phase:'refused'}}),true);
  assert.equal(hasRecordedSeoTaskRefusal({history:[{event:'worker_reclaimed_checkpoint_review_required'},{event:'merge_transport_error'}],gitOperationCheckpoint:{phase:'handoff_intent'}}),false);
  await assert.rejects(seoTaskUpdate({
    id: safetyCancelled.id, expectedRevision: safetyCancelled.revision, status: 'ready'
  }), /Safety-rejected SEO task cannot be restarted/);
  await assert.rejects(seoTaskClaim({
    id: safetyCancelled.id, expectedRevision: safetyCancelled.revision,
    runId: 'smoke-safety-run-001'
  }), /Safety-rejected SEO task cannot be reclaimed/);
  await assert.rejects(seoTaskCreate({
    siteId: 'site-a', targetUrls: ['https://example.com/article-b'], repo: 'nomuonji/site-a',
    taskType: 'new_article', title: 'Invalid evaluator provenance', rationale: 'Exercise source validation.',
    evidence: ['Target-specific evidence.'],
    evaluation: {
      evaluatorId: 'content_incremental_value',
      evaluatorVersion: '1.0.0',
      decision: 'proceed',
      confidence: 'medium',
      evidenceSourceIds: ['sej_safe_2026'],
      inference: 'This source is intentionally not registered for the evaluator.'
    },
    dedupeKey: 'site-a:new-article:invalid-evaluator'
  }), /not registered/);
  await assert.rejects(seoTaskUpdate({
    id: readyTask.id, expectedRevision: readyTask.revision, status: 'in_progress'
  }), /seo_task_claim/);
  const startedTask = await seoTaskClaim({
    id: readyTask.id,
    expectedRevision: readyTask.revision,
    runId: 'smoke-run-0001',
    actor: 'seo_worker',
    leaseMinutes: 75
  });
  assert.equal(startedTask.status, 'in_progress');
  assert.equal(startedTask.issueUrl, null);
  assert.equal(startedTask.executionClaim?.runId, 'smoke-run-0001');
  assert.ok(Date.parse(startedTask.executionClaim!.expiresAt) > Date.parse(startedTask.executionClaim!.heartbeatAt));
  await assert.rejects(seoTaskClaim({
    id: readyTask.id,
    expectedRevision: startedTask.revision,
    runId: 'smoke-run-0002',
    actor: 'other-run',
    leaseMinutes: 75
  }), /active execution claim/);
  const heartbeatTask = await seoTaskHeartbeat({
    id: readyTask.id,
    expectedRevision: startedTask.revision,
    runId: 'smoke-run-0001',
    leaseMinutes: 75
  });
  assert.equal(heartbeatTask.executionClaim?.runId, 'smoke-run-0001');
  await assert.rejects(seoTaskUpdate({
    id: readyTask.id, expectedRevision: heartbeatTask.revision,
    executionSummary: 'Checkpoint-free updates still require the explicit active run id.'
  }), /active execution claim/);
  await assert.rejects(seoTaskUpdate({
    id: readyTask.id, expectedRevision: readyTask.revision, status: 'completed'
  }), /Revision conflict/);

  await assert.rejects(seoTaskUpdate({
    id: readyTask.id, expectedRevision: heartbeatTask.revision, status: 'completed', claimRunId: 'smoke-run-0001'
  }), /completed SEO task requires resultCommitSha/);

  const checkpointFixture = async (
    task: { id: string; revision: number }, runId: string, branch: string, omitClaimRunId = false
  ) => {
    const common = {
      runId, transport: 'prepared' as const, branch, baseSha: 'b'.repeat(40),
      paths: ['src/content/article.md'], detail: 'Synthetic validated Git change',
      updatedAt: '2026-10-18T00:00:00.000Z'
    };
    const claimInput = omitClaimRunId ? {} : { claimRunId: runId };
    const articleQueriesBeforeReceipts = articleRegistryQueries;
    await assert.rejects(seoTaskUpdate({
      id: task.id, expectedRevision: task.revision, claimRunId: 'explicitly-different-run',
      gitOperationCheckpoint: { ...common, phase: 'started', headSha: null }
    }), /claimRunId must match gitOperationCheckpoint\.runId/);
    await assert.rejects(seoTaskUpdate({
      id: task.id, expectedRevision: task.revision,
      gitOperationCheckpoint: { ...common, runId: 'foreign-checkpoint-run', phase: 'started', headSha: null }
    }), /Git checkpoint requires the active Worker claim/);
    assert.equal((await seoTaskGet({id:task.id})).revision, task.revision, 'Mismatched run IDs must not persist a checkpoint');
    for (const paths of [['package.json'], ['src/content/../package.json'], ['src/content/article.md','src/content/article.md']]) {
      await assert.rejects(seoTaskUpdate({
        id: task.id, expectedRevision: task.revision, ...claimInput,
        gitOperationCheckpoint: { ...common, paths, phase: 'started', headSha: null }
      }), /independent authorized review|Unsafe or duplicate/);
    }
    await assert.rejects(seoTaskUpdate({
      id: task.id, expectedRevision: task.revision, ...claimInput,
      gitOperationCheckpoint: { ...common, baseSha: 'abcdef1', phase: 'started', headSha: null }
    }), /full lowercase/);
    assert.equal((await seoTaskGet({id:task.id})).revision, task.revision, 'Invalid scope must not leave a started checkpoint');

    const { transport: inheritedTransport, ...identity } = common;
    // Reproduce the actual Edutoy defect: a prepared started checkpoint,
    // followed by an incorrectly restated verified_branch intent.
    for (const phase of ['started','handoff_intent'] as const) {
      await assert.rejects(seoTaskUpdate({
        id: task.id, expectedRevision: task.revision, ...claimInput,
        gitOperationCheckpoint: { ...identity, phase, headSha: phase === 'started' ? null : 'c'.repeat(40) }
      }), /transport can be omitted only/);
    }
    const started = await seoTaskUpdate({
      id: task.id, expectedRevision: task.revision, ...claimInput,
      gitOperationCheckpoint: { ...common, phase: 'started', headSha: null }
    });
    await assert.rejects(seoTaskUpdate({
      id: task.id, expectedRevision: started.revision, ...claimInput,
      gitOperationCheckpoint: { ...common, phase: 'handoff_intent', headSha: common.baseSha }
    }), /distinct full lowercase/);
    await assert.rejects(seoTaskUpdate({
      id: task.id, expectedRevision: started.revision, ...claimInput,
      gitOperationCheckpoint: { ...common, transport: 'verified_branch', phase: 'handoff_intent', headSha: 'c'.repeat(40) }
    }), /same-run started checkpoint/);
    for (const mismatch of [{branch:'seo/other-task'},{baseSha:'a'.repeat(40)},{paths:['src/content/other.md']},{runId:'other-worker-run'}]) {
      await assert.rejects(seoTaskUpdate({
        id: task.id, expectedRevision: started.revision, ...claimInput,
        gitOperationCheckpoint: { ...identity, ...mismatch, phase:'handoff_intent', headSha:'c'.repeat(40) }
      }), /exact task-bound branch|same-run started checkpoint|transport can be omitted only|active Worker claim|claimRunId must match/);
    }
    assert.equal((await seoTaskGet({id:task.id})).revision, started.revision, 'Mismatch did not mutate the started checkpoint');
    const intent = await seoTaskUpdate({
      id: task.id, expectedRevision: started.revision, ...claimInput,
      gitOperationCheckpoint: { ...identity, phase: 'handoff_intent', headSha: 'c'.repeat(40) }
    });
    assert.equal(intent.gitOperationCheckpoint?.transport, inheritedTransport);
    await assert.rejects(seoTaskUpdate({
      id: task.id, expectedRevision: intent.revision, ...claimInput,
      gitOperationCheckpoint: { ...identity, phase: 'handed_off', headSha: 'c'.repeat(40) }
    }), /transport can be omitted only/);
    assert.equal(articleRegistryQueries, articleQueriesBeforeReceipts, 'Receipt-only started/intent must not query article registry');
    return { intent, common };
  };
  const testCheckpoint = await checkpointFixture(
    heartbeatTask, 'smoke-run-0001', `seo/${readyTask.id}`, true
  );
  const articleQueriesBeforeHandoff = articleRegistryQueries;
  for (const validationSummary of ['targeted checks passed','Action-Branch-Handoff: v1\nWrong transport']) {
    await assert.rejects(seoTaskUpdate({
      id: readyTask.id, expectedRevision: testCheckpoint.intent.revision, claimRunId: 'smoke-run-0001',
      gitOperationCheckpoint: { ...testCheckpoint.common, phase:'handed_off', headSha:'c'.repeat(40) },
      deliveryHandoff: {state:'push_pending',branch:testCheckpoint.common.branch,headSha:'c'.repeat(40),baseSha:testCheckpoint.common.baseSha,
        validationSummary, handedOffAt:null, prNumber:null,prUrl:null,lastError:'',updatedAt:null}
    }), /exact transport marker/);
  }
  assert.equal((await seoTaskGet({id:readyTask.id})).revision,testCheckpoint.intent.revision, 'Bad marker must not persist or dispatch');

  const pushPendingTask = await seoTaskUpdate({
    id: readyTask.id,
    expectedRevision: testCheckpoint.intent.revision,
    claimRunId: 'smoke-run-0001',
    gitOperationCheckpoint: { ...testCheckpoint.common, phase: 'handed_off', headSha: 'c'.repeat(40) },
    executionSummary: 'Local implementation commit prepared; write-ahead checkpoint recorded before remote push.',
    deliveryHandoff: {
      state: 'push_pending',
      branch: `seo/${readyTask.id}`,
      headSha: 'c'.repeat(40),
      baseSha: 'b'.repeat(40),
      validationSummary: 'Action-Ref-Handoff: v1\n' + 'targeted checks passed',
      handedOffAt: null,
      prNumber: null,
      prUrl: null,
      lastError: '',
      updatedAt: '2026-10-01T00:00:00.000Z'
    },
    appendHistory: { actor: 'site-operations-smoke', event: 'delivery_push_pending', detail: 'Write-ahead checkpoint before remote push.' }
  });
  assert.equal(articleRegistryQueries, articleQueriesBeforeHandoff + 1, 'Final handoff still resolves late article registry matches');
  assert.equal(pushPendingTask.status, 'in_progress');
  assert.equal(pushPendingTask.deliveryHandoff.state, 'push_pending');
  assert.equal(pushPendingTask.executionClaim?.runId, 'smoke-run-0001');
  assert.ok(pushPendingTask.executionClaim);
  assert.ok(
    Date.parse(pushPendingTask.executionClaim!.expiresAt) - Date.parse(pushPendingTask.executionClaim!.heartbeatAt) <= 15 * 60_000,
    'push_pending must shorten the execution lease to at most 15 minutes'
  );

  // A prepared-commit central-delivery checkpoint is reserved for Actions
  // regardless of Worker runtime. Ordinary direct-push Groq handoffs still
  // follow their original reclaim path, tested above.
  const chatgptReady = await seoTaskCreate({
    id: 'seo-chatgpt-handoff-test',
    siteId: 'site-a',
    targetUrls: ['https://example.com/chatgpt-claim-probe'],
    repo: 'nomuonji/site-a',
    taskType: 'revise',
    title: 'Verify isolated ChatGPT Actions ownership',
    rationale: 'Test central-delivery claim isolation only.',
    evidence: ['Isolated workflow test fixture.'],
    dedupeKey: 'site-a:chatgpt-handoff-probe'
  });
  const chatgptClaimed = await seoTaskClaim({
    id: chatgptReady.id, expectedRevision: chatgptReady.revision,
    actor: 'chatgpt_seo_worker', runId: 'chatgpt-e2e-run-01'
  });
  const chatgptCheckpoint = await checkpointFixture(chatgptClaimed, 'chatgpt-e2e-run-01', `seo/${chatgptReady.id}`);
  const chatgptPending = await seoTaskUpdate({
    id: chatgptReady.id, expectedRevision: chatgptCheckpoint.intent.revision,
    claimRunId: 'chatgpt-e2e-run-01',
    gitOperationCheckpoint: { ...chatgptCheckpoint.common, phase: 'handed_off', headSha: 'c'.repeat(40) },
    deliveryHandoff: {
      state: 'push_pending',
      branch: `seo/${chatgptReady.id}`,
      headSha: 'c'.repeat(40),
      baseSha: 'b'.repeat(40),
      validationSummary: 'Action-Ref-Handoff: v1\nVerified test-only implementation.',
      handedOffAt: null, prNumber: null, prUrl: null,
      lastError: '', updatedAt: '2026-10-13T00:00:00.000Z'
    }
  });
  const probeDocPath = `${root}seoTasks/${chatgptReady.id}`;
  const probeDoc = docs.get(probeDocPath);
  assert.ok(probeDoc, 'ChatGPT opt-in test task must have a Firestore fixture');
  docs.set(probeDocPath, {
    ...probeDoc,
    fields: {
      ...probeDoc.fields,
      executionClaim: field({
        ...chatgptPending.executionClaim,
        expiresAt: '2000-01-01T00:00:00.000Z'
      })
    }
  });
  const expiredChatgpt = await seoTaskGet({ id: chatgptReady.id });
  await assert.rejects(seoTaskClaim({
    id: chatgptReady.id, expectedRevision: expiredChatgpt.revision,
    runId: 'groq-attempt-001', actor: 'seo_worker'
  }), /Pending centralized Actions handoff cannot be reclaimed/);
  await assert.rejects(seoTaskClaim({
    id: chatgptReady.id, expectedRevision: expiredChatgpt.revision,
    runId: 'chatgpt-e2e-run-02', actor: 'chatgpt_seo_worker'
  }), /Pending centralized Actions handoff cannot be reclaimed/);
  // A runId is readable from the Task record, not an authentication secret.
  await assert.rejects(seoTaskClaim({
    id: chatgptReady.id, expectedRevision: expiredChatgpt.revision,
    runId: 'chatgpt-e2e-run-01', actor: 'chatgpt_seo_worker'
  }), /Pending centralized Actions handoff cannot be reclaimed/);
  const stillPending = await seoTaskGet({ id: chatgptReady.id });
  assert.equal(stillPending.revision, expiredChatgpt.revision);
  assert.equal(stillPending.deliveryHandoff.state, 'push_pending');

  // The exact same lock applies if the prepared-commit transport is used
  // by an ordinary seo_worker actor (not just a chatgpt_seo_worker).
  const preparedGroqReady = await seoTaskCreate({
    id: 'seo-groq-prepared-handoff-test',
    siteId: 'site-a',
    targetUrls: ['https://example.com/groq-prepared-claim-probe'],
    repo: 'nomuonji/site-a',
    taskType: 'revise',
    title: 'Verify shared Actions prepared-ref ownership',
    rationale: 'Test shared transport rather than runtime identity.',
    evidence: ['Isolated workflow test fixture.'],
    dedupeKey: 'site-a:groq-prepared-handoff-probe'
  });
  const preparedGroqClaimed = await seoTaskClaim({
    id: preparedGroqReady.id, expectedRevision: preparedGroqReady.revision,
    actor: 'seo_worker', runId: 'groq-prepared-run-01'
  });
  const groqCheckpoint = await checkpointFixture(preparedGroqClaimed, 'groq-prepared-run-01', `seo/${preparedGroqReady.id}`);
  const preparedGroqPending = await seoTaskUpdate({
    id: preparedGroqReady.id, expectedRevision: groqCheckpoint.intent.revision,
    claimRunId: 'groq-prepared-run-01',
    gitOperationCheckpoint: { ...groqCheckpoint.common, phase: 'handed_off', headSha: 'c'.repeat(40) },
    deliveryHandoff: {
      state: 'push_pending',
      branch: `seo/${preparedGroqReady.id}`,
      headSha: 'c'.repeat(40),
      baseSha: 'b'.repeat(40),
      validationSummary: 'Action-Ref-Handoff: v1\nVerified transport-only fixture.',
      handedOffAt: null, prNumber: null, prUrl: null, lastError: '',
      updatedAt: '2026-10-13T00:00:00.000Z'
    }
  });
  const preparedGroqDocPath = `${root}seoTasks/${preparedGroqReady.id}`;
  const preparedGroqDoc = docs.get(preparedGroqDocPath);
  assert.ok(preparedGroqDoc);
  docs.set(preparedGroqDocPath, {
    ...preparedGroqDoc,
    fields: {
      ...preparedGroqDoc.fields,
      executionClaim: field({ ...preparedGroqPending.executionClaim, expiresAt: '2000-01-01T00:00:00.000Z' })
    }
  });
  const expiredPreparedGroq = await seoTaskGet({ id: preparedGroqReady.id });
  await assert.rejects(seoTaskClaim({
    id: preparedGroqReady.id, expectedRevision: expiredPreparedGroq.revision,
    actor: 'seo_worker', runId: 'groq-prepared-run-02'
  }), /Pending centralized Actions handoff cannot be reclaimed/);

  // Interruption: the expired Claim can be recovered, but the uncertain Git
  // write may not be silently repeated by the new Worker.
  const batchReady = await seoTaskCreate({
    id:'seo-direct-batch-test',siteId:'site-a',repo:'nomuonji/site-a',taskType:'revise',
    title:'Two existing pages',rationale:'Synthetic repository batch.',
    evidence:['In-memory test only.'],dedupeKey:'site-a:direct-batch-test',
    targetUrls:['https://example.com/a','https://example.com/b']
  });
  const batchClaim=await seoTaskClaim({id:batchReady.id,expectedRevision:batchReady.revision,runId:'batch-run-0001',actor:'seo_worker'});
  // Test the actual worker-side builder against the production update validator through
  // the existing in-memory Firestore double; no services or real Task are contacted.
  const builderCommon={authorizedFreshDirectTask:true,noPriorDenialOrUncertainWrite:true,note:'Synthetic readback of the exact scoped content.'};
  const batchCommon={runId:'batch-run-0001',transport:'prepared',baseSha:'b'.repeat(40),paths:['src/content/a.md','src/content/b.md']};
  const build=(task:any,stage:string,observed:Record<string,unknown>)=>prepareDirectReceipt({task,claimRunId:batchCommon.runId,stage,observed:{...builderCommon,...observed}});
  const batchStarted=await seoTaskUpdate(build(batchClaim,'started',{transport:batchCommon.transport,baseSha:batchCommon.baseSha,paths:batchCommon.paths}));
  const batchIntent=await seoTaskUpdate(build(batchStarted,'handoff_intent',{verifiedParentSha:batchCommon.baseSha,verifiedHeadSha:'c'.repeat(40),
    verifiedChangedPaths:[...batchCommon.paths].reverse(),verifiedCompleteTreeAndBlobs:true}));
  const batchFinal=build(batchIntent,'handed_off',{pr:{number:12,merged:true,state:'closed',merged_at:new Date().toISOString(),
    html_url:'https://github.com/nomuonji/site-a/pull/12',merge_commit_sha:'d'.repeat(40),
    head:{sha:'c'.repeat(40),ref:`seo/${batchReady.id}`,repo:{full_name:batchReady.repo}},base:{ref:'main',repo:{full_name:batchReady.repo}}},
    verifiedDefaultBranch:'main',verifiedBaseBeforeMerge:batchCommon.baseSha,
    verifiedMainContainsMergeSha:'d'.repeat(40),verifiedMergedFileBytes:true,verifiedRequiredChecksAndReleaseConditions:true});
  await assert.rejects(seoTaskUpdate({id:batchReady.id,expectedRevision:batchIntent.revision,claimRunId:batchCommon.runId,status:'completed',resultCommitSha:'d'.repeat(40)}),/Direct repository batch/);
  await assert.rejects(seoTaskUpdate({...batchFinal,deliveryHandoff:{...batchFinal.deliveryHandoff,prUrl:'https://github.com/other/repo/pull/12'}}),/Direct repository batch/);
  await assert.rejects(seoTaskUpdate({...batchFinal,deliveryHandoff:{...batchFinal.deliveryHandoff,state:'push_pending'}}),/Direct repository batch/);
  await assert.rejects(seoTaskUpdate({...batchFinal,deliveryHandoff:{...batchFinal.deliveryHandoff,headSha:'e'.repeat(40)}}),/matching saved exact-SHA intent/);
  const batchCompleted=await seoTaskUpdate(batchFinal);
  assert.equal(batchCompleted.status,'completed');
  assert.equal(batchCompleted.resultCommitSha,'d'.repeat(40));
  assert.equal(batchCompleted.deliveryHandoff.state,'merged');
  assert.equal(batchCompleted.gitOperationCheckpoint?.phase,'handed_off');
  assert.equal(batchCompleted.executionClaim,null);
  assert.equal(batchCompleted.deploymentVerification.status,'pending');
  // Isolate this synthetic completed Task from the subsequent query-volume fixture.
  docs.delete(`${root}seoTasks/${batchReady.id}`);


  // Existing controller's exact recovery hands authority back to the active
  // Worker that selected the new run ID, never to a random unowned lease.
  {
    const id='seo-direct-reclaim-worker-fixture',repo='nomuonji/draft-fixture',siteId='draft-fixture',
      articleId='draft-fixture-article',target='https://draft-fixture.example.com/blog/article/',
      path='src/content/blog/article.mdx',branch='seo/'+id,base='a'.repeat(40),head='b'.repeat(40),blob='c'.repeat(40),
      oldRun='old-draft-run-001',workerRun='active-worker-run-002',prNumber=96,actor='seo_worker';
    const claimedAt=new Date(Date.now()-3*3600000).toISOString(),checkpointAt=new Date(Date.now()-2*3600000).toISOString(),
      expiredAt=new Date(Date.now()-3600000).toISOString();
    const seed=(collection:string,id:string,value:Record<string,unknown>)=> {
      const name=root+collection+'/'+id;
      docs.set(name,{name,fields:Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).map(([k,v])=>[k,field(v)])),updateTime:'draft-fixture-1'});
    };
    seed('sites',siteId,{...site,id:siteId,siteConceptId:null,localProjectId:null,repository:repo,productionUrl:'https://draft-fixture.example.com/',status:'active',revision:1});
    seed('articles',articleId,{id:articleId,siteId,repo,repoPath:path,canonicalUrl:target,slug:'article',title:'Fixture',status:'draft',revision:1});
    const cp={phase:'handoff_intent',runId:oldRun,transport:'prepared',branch,baseSha:base,headSha:head,paths:[path],detail:'Direct-Repo-Batch: v1\nAlready-built draft fixture',updatedAt:checkpointAt};
    seed('seoTasks',id,{...batchReady,id,repo,siteId,articleIds:[articleId],targetUrls:[target],taskType:'revise',status:'in_progress',revision:9,
      resultCommitSha:null,completedAt:null,gitOperationCheckpointRequired:true,gitOperationCheckpoint:cp,
      executionClaim:{actor,runId:oldRun,claimedAt,heartbeatAt:checkpointAt,expiresAt:expiredAt},
      history:[{at:claimedAt,actor,event:'worker_claimed',detail:'Claimed execution with ephemeral run '+oldRun+'; lease expires soon.'},
        {at:checkpointAt,actor,event:'draft_pr_ci_verified',detail:'Fixture draft only; no native submission.'}]});
    const pr={number:prNumber,state:'open',draft:true,merged:false,merged_at:null,user:{login:'nomuonji'},
      head:{ref:branch,sha:head,repo:{full_name:repo}},base:{ref:'main',sha:base,repo:{full_name:repo}}};
    const file={filename:path,status:'modified',sha:blob};
    const prefix='https://api.github.com/repos/'+repo;
    const responses:Record<string,unknown>={
      '':{full_name:repo,archived:false,default_branch:'main'},'/git/ref/heads/main':{ref:'refs/heads/main',object:{sha:base}},
      ['/git/ref/heads/'+branch]:{ref:'refs/heads/'+branch,object:{sha:head}},
      ['/pulls?state=all&head='+encodeURIComponent('nomuonji:'+branch)+'&per_page=100']:[pr],
      '/pulls/96':pr,'/pulls/96/files?per_page=100':[file],'/pulls/96/reviews?per_page=100':[],
      '/pulls?state=open&per_page=100':[pr],
      ['/git/commits/'+head]:{sha:head,parents:[{sha:base}]},
      ['/compare/'+base+'...'+head]:{status:'ahead',ahead_by:1,behind_by:0,total_commits:1,merge_base_commit:{sha:base},files:[file]}};
    const prevFetch=globalThis.fetch;
    const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'nomuonji/keywords',GITHUB_WORKFLOW:'seo-delivery-controller',
      GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_RUN_ATTEMPT:'1',
      SEO_DIRECT_DRAFT_RECLAIM_MODE:'true',SEO_DELIVERY_GITHUB_TOKEN:'fixture-only'};
    const savedEnv=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
    globalThis.fetch=async(input,init)=>{
      const url=String(input);
      if(!url.startsWith(prefix))return prevFetch(input,init);
      assert.equal(init?.method,'GET','reclaim never writes GitHub');
      const suffix=url.slice(prefix.length); assert(suffix in responses,'Unexpected GitHub read '+suffix); return Response.json(responses[suffix]);
    };
    try {
      Object.assign(process.env,env);
      const before=await seoTaskGet({id});
      await assert.rejects(reclaimVerifiedExpiredDraft(id,before.revision,prNumber,oldRun),/not eligible/);
      assert.equal((await seoTaskGet({id})).revision,before.revision);
      const recovered=await reclaimVerifiedExpiredDraft(id,before.revision,prNumber,workerRun);
      assert.equal(recovered.recoveryRequired,false);
      assert.equal(recovered.executionClaim?.runId,workerRun);
      // This is the normal API readback by the same Worker, not controller logs.
      const handed=await seoTaskGet({id});
      assert.equal(handed.revision,before.revision+1);
      assert.equal(handed.executionClaim?.runId,workerRun);
      assert.equal(handed.executionClaim?.actor,actor);
      assert.equal(handed.gitOperationCheckpoint?.runId,workerRun);
      assert.equal(handed.gitOperationCheckpoint?.headSha,head);
      assert.equal(handed.gitOperationCheckpoint?.baseSha,base);
      assert.deepEqual(handed.gitOperationCheckpoint?.paths,[path]);
      assert.equal(handed.history.at(-1)?.event,'direct_draft_reclaimed');
      assert.equal(handed.deliveryHandoff.state,'none');
      assert.equal(handed.resultCommitSha,null);
      await assert.rejects(reclaimVerifiedExpiredDraft(id,before.revision,prNumber,workerRun),/changed/);
      await assert.rejects(seoTaskClaim({id,expectedRevision:handed.revision,actor,runId:'unassigned-run-003'}),/active execution claim/);
      await assert.rejects(seoTaskClaim({id,expectedRevision:handed.revision,actor:'chatgpt_seo_worker',runId:workerRun}),/original claim actor/);
      const continuing=await seoTaskClaim({id,expectedRevision:handed.revision,actor,runId:workerRun});
      assert.equal(continuing.recoveryRequired,false,'active assigned Worker can use existing claim refresh');
      const worked=await seoTaskUpdate({id,expectedRevision:continuing.revision,claimRunId:workerRun,
        appendHistory:{actor,event:'draft_reclaim_worker_started',detail:'Synthetic assigned Worker resumed exact draft; no score or publication.'}});
      assert.equal(worked.executionClaim?.runId,workerRun);
      assert.equal((await seoTaskGet({id})).history.at(-1)?.event,'draft_reclaim_worker_started');
      console.log('Expired draft reclaim passes the existing Task GET, same-actor claim refresh and Worker CAS with a caller-selected run; no Git mutation, competing run or stale dispatch.');
    } finally {
      globalThis.fetch=prevFetch;
      for(const [key,value] of Object.entries(savedEnv))if(value===undefined)delete process.env[key];else process.env[key]=value;
      docs.delete(root+'seoTasks/'+id);docs.delete(root+'articles/'+articleId);docs.delete(root+'sites/'+siteId);
    }
  }

  // Synthetic same-run unpublished draft revision. Existing public HTML
  // fixture is local test material; no actual GitHub, Cloudflare or Clef call.
  {
    const siteId='wiki-whisky-media-en',repo='nomuonji/whisky-media-en',origin='https://whisky-en.antonbase.com',url=origin+'/whisky/nikka-miyagikyo/';
    const id='direct-draft-revision-smoke',runId='draft-revision-smoke-01',actor='draft-smoke',path='src/content/whiskies/nikka-miyagikyo.json';
    const base='a'.repeat(40),oldHead='b'.repeat(40),newHead='c'.repeat(40),branch='seo/'+id,prNumber=42;
    await siteRegistrySave({id:siteId,expectedRevision:0,name:'Synthetic Whisky EN',repository:repo,productionUrl:origin,deploymentProvider:'cloudflare_pages',status:'active'});
    const ready=await seoTaskCreate({id,siteId,repo,taskType:'revise',targetUrls:[url],title:'Synthetic bottle note',rationale:'Synthetic isolated scope.',evidence:['Test only.'],dedupeKey:id});
    const claimed=await seoTaskClaim({id,expectedRevision:ready.revision,runId,actor});
    const checkpoint={runId,transport:'prepared' as const,branch,baseSha:base,paths:[path],detail:'Direct-Repo-Batch: v1\nSynthetic exact source scope',updatedAt:new Date().toISOString()};
    const started=await seoTaskUpdate({id,expectedRevision:claimed.revision,claimRunId:runId,gitOperationCheckpoint:{...checkpoint,phase:'started',headSha:null}});
    const intent=await seoTaskUpdate({id,expectedRevision:started.revision,claimRunId:runId,gitOperationCheckpoint:{...checkpoint,phase:'handoff_intent',headSha:oldHead,updatedAt:new Date().toISOString()}});
    const oldNote='Synthetic product note. It does not yet explain the relevant label distinction.';
    const nextNote='Synthetic improved label guide: compare the declared distillation method and bottle identity before comparing equivalent records.';
    const original=readFileSync(new URL('./fixtures/whisky-en-miyagikyo-main.html',import.meta.url),'utf8');
    const html=original.replace(/(<h2>Product note<\/h2>\s*<p class="prose">)[\s\S]*?(<\/p>)/,'$1'+oldNote+'$2');
    assert.notEqual(original,html);
    const sample=finalDraftSample(url,origin,html,DRAFT_V3)!;assert.ok(sample&&sample.excerpt.includes(oldNote));
    const scope={siteId,repository:repo,canonicalUrl:url,bodyExtractorVersion:'whisky-en-detail-v1'};
    const rawRequest=signedOrdinaryRequest(scope,sample,DRAFT_V3)!;
    const inputTokens=200,estimatedNeurons=inputTokens*3455/1_000_000,valueRisk=.4,claimRisk=.1,scoredAt=new Date().toISOString();
    const standard={mode:'advisory',model:PUBLIC_CLEF_MODEL,advisoryOnly:true,cached:false,inputTokens,estimatedNeurons,check:'editorial_quality_check',rubricVersion:PUBLIC_CLEF_RUBRIC,primaryRisk:'valueRisk',samplePolicyVersion:DRAFT_V3,results:[{valueRisk,claimRisk}]};
    const standardRequest={nonSensitive:true,excerpts:[sample.excerpt],samplePolicyVersion:DRAFT_V3};
    const key=generateKeyPairSync('ed25519'),keyBytes=key.publicKey.export({type:'spki',format:'der'}),keyId=signedPublicSha(keyBytes);
    const oldKeyring=process.env[PUBLIC_CLEF_KEYS_ENV];
    process.env[PUBLIC_CLEF_KEYS_ENV]=JSON.stringify({[keyId]:keyBytes.toString('base64')});
    const identity={version:PUBLIC_CLEF_RECEIPT_VERSION,issuer:PUBLIC_CLEF_RECEIPT_ISSUER,model:PUBLIC_CLEF_MODEL,rubricVersion:PUBLIC_CLEF_RUBRIC,samplePolicyVersion:DRAFT_V3,...scope,fullSha:sample.fullSha,excerptSha:sample.excerptSha};
    const payload={...identity,receiptId:signedPublicSha(signedPublicCanonicalJson(identity)),scoredAt,cached:false,inputTokens,estimatedNeurons,valueRisk,claimRisk,standardRequestSha:signedPublicSha(JSON.stringify(standardRequest)),standardResponseSha:signedPublicSha(JSON.stringify(standard)),providerRequestSha:signedPublicSha(JSON.stringify(signedProviderPayload([sample.excerpt]))),providerResponseJsonSha:signedPublicSha('synthetic response'),portalArgumentsSha:signedPublicSha(JSON.stringify(rawRequest))};
    const rawResponse={...standard,publicReceipt:{payload,keyId,signature:sign(null,Buffer.from(signedPublicCanonicalJson(payload)),key.privateKey).toString('base64url')}};
    const source=(note:string,ref:string)=>{const content=JSON.stringify({name:'Synthetic bottle',notes:note});return {path,ref,content,sha:createHash('sha1').update('blob '+Buffer.byteLength(content)+'\0').update(content).digest('hex')};};
    const pr={number:prNumber,state:'open',draft:true,merged:false,merged_at:null,html_url:'https://github.com/'+repo+'/pull/'+prNumber,changed_files:1,head:{sha:oldHead,ref:branch,repo:{full_name:repo}},base:{sha:base,ref:'main',repo:{full_name:repo}}};
    const compare=(from:string,n:number)=>({repository_full_name:repo,base:from,head:newHead,status:'ahead',ahead_by:n,behind_by:0,total_commits:n,base_commit:{sha:from},merge_base_commit:{sha:from},too_large:false,files:[{filename:path,status:'modified',previous_filename:null,changes:2}]});
    const zipDigest='e'.repeat(64);
    const proof={observedAt:new Date().toISOString(),repository:{full_name:repo,private:true,visibility:'private',archived:false,default_branch:'main'},pr,allPrs:[pr],reviews:[],reviewThreads:[],
      branchRef:{ref:'refs/heads/'+branch,object:{type:'commit',sha:oldHead}},mainRef:{ref:'refs/heads/main',object:{type:'commit',sha:base}},
      preview:{site:{id:siteId,repository:repo,registryDeploymentProvider:'cloudflare_pages'},cloudflare:{project:{name:'whisky-media-en',productionBranch:'main',domains:['whisky-en.antonbase.com'],source:{type:'github',owner:'nomuonji',repoName:'whisky-media-en',previewDeploymentSetting:'custom',previewBranchExcludes:['seo/*']}},deployments:[{environment:'preview',skipped:true,skipReason:'branch_config',aliases:[],stages:[{status:'idle'}],trigger:{branch,commitHash:oldHead}}]}},
      run:{id:1,repository:{id:2,full_name:repo},head_repository:{full_name:repo},path:'.github/workflows/editorial-check.yml',name:'Editorial checks',event:'pull_request',head_sha:oldHead,head_branch:branch,status:'completed',conclusion:'success',updated_at:scoredAt,run_attempt:1,pull_requests:[]},
      jobs:{jobs:[{run_id:1,head_sha:oldHead,run_attempt:1,status:'completed',conclusion:'success',steps:['Run existing content audit','Build static site','Select exact changed public pages','Retain only the changed public editorial pages'].map(name=>({name,conclusion:'success'}))}]},
      artifact:{id:3,name:'editorial-pages-'+('d'.repeat(40)),expired:false,digest:'sha256:'+zipDigest,workflow_run:{id:1,repository_id:2,head_repository_id:2,head_branch:branch,head_sha:oldHead},created_at:scoredAt},buildMergeCommit:{sha:'d'.repeat(40),parents:[{sha:base},{sha:oldHead}]},zipDigest,artifactEntries:['index.html'],html,htmlSha:signedPublicSha(html),
      rawRequest,rawResponse,stashBlob:'f'.repeat(40),oldSource:source(oldNote,oldHead),newSource:source(nextNote,newHead),newCommit:{sha:newHead,tree:{sha:'e'.repeat(40)},parents:[{sha:oldHead}]},
      incrementalCompare:compare(oldHead,1),cumulativeCompare:compare(base,2),rationale:'Synthetic genuine source note distinction without changing any other field.'};
    try {
      const args=prepareDirectDraftRevision({task:intent,claimRunId:runId,newHead,proof});
      await assert.rejects(seoTaskUpdate({id,expectedRevision:intent.revision,claimRunId:runId,appendHistory:{actor,event:DIRECT_DRAFT_REVISION_EVENT,detail:'caller forged history'}}),/reserved/);
      await assert.rejects(seoTaskUpdate({...args,directDraftRevision:undefined}),/same-run started/);
      await assert.rejects(seoTaskUpdate({...args,status:'completed',resultCommitSha:newHead}),/isolated/);
      for(const mutate of [
        (p:any)=>{p.pr.state='closed';},(p:any)=>{p.pr.merged=true;},(p:any)=>{p.branchRef.object.sha=newHead;},(p:any)=>{p.mainRef.object.sha='d'.repeat(40);},
        (p:any)=>{p.reviewThreads=[{resolved:false}];},(p:any)=>{p.preview.cloudflare.project.source.previewBranchExcludes=[];},
        (p:any)=>{p.rawResponse.publicReceipt.payload.valueRisk=.01;},(p:any)=>{p.rawResponse.cached=true;},
        (p:any)=>{p.artifact.workflow_run.head_sha='d'.repeat(40);},(p:any)=>{p.jobs.jobs[0].run_id=99;},(p:any)=>{p.jobs.jobs[0].head_sha='d'.repeat(40);},(p:any)=>{p.jobs.jobs[0].run_attempt=2;},
        (p:any)=>{p.buildMergeCommit.parents[0].sha='d'.repeat(40);},(p:any)=>{p.run.pull_requests=[{number:99}];},(p:any)=>{p.newCommit.parents.push({sha:'d'.repeat(40)});},
        (p:any)=>{p.cumulativeCompare.files.push({filename:'wrong.json',status:'modified',changes:1});},(p:any)=>{p.newSource={...p.oldSource,ref:newHead};},(p:any)=>{p.newSource.content+=' ';p.newSource.sha=createHash('sha1').update('blob '+Buffer.byteLength(p.newSource.content)+'\0').update(p.newSource.content).digest('hex');}
      ]) {
        const bad=structuredClone(proof);mutate(bad);
        await assert.rejects(seoTaskUpdate({...args,directDraftRevision:bad}),/HOLD|Array must contain|Too big|expected array/);
      }
      assert.equal((await seoTaskGet({id})).revision,intent.revision);
      const revised=await seoTaskUpdate(args);
      assert.equal(revised.revision,intent.revision+1);assert.equal(revised.gitOperationCheckpoint?.headSha,newHead);
      assert.equal(revised.status,'in_progress');assert.equal(revised.deliveryHandoff.state,'none');assert.equal(revised.executionClaim?.runId,runId);
      const event=revised.history.at(-1)!;assert.equal(event.event,DIRECT_DRAFT_REVISION_EVENT);
      assert.deepEqual(JSON.parse(event.detail).previous,intent.gitOperationCheckpoint);
      assert.equal(JSON.parse(event.detail).receiptId,payload.receiptId);assert.ok(!JSON.stringify(revised).includes(oldNote));
      assert.equal(directDraftRevisionSample(revised,html,{fullShas:[sample.fullSha],providerRequestShas:[]}),null);
      assert.ok(directDraftRevisionSample(revised,html.replace(oldNote,nextNote),{fullShas:[sample.fullSha],providerRequestShas:[]}));
      // The next genuine miss remains the same Task/PR and appends the
      // preceding intent, rather than replacing prior raw assessment evidence.
      const secondHtml=html.replace(oldNote,nextNote),secondSample=finalDraftSample(url,origin,secondHtml,DRAFT_V3)!;
      const secondReq=signedOrdinaryRequest(scope,secondSample,DRAFT_V3)!;
      const secondStandard={...standard,results:[{valueRisk:.3,claimRisk}]};
      const secondIdentity={...identity,fullSha:secondSample.fullSha,excerptSha:secondSample.excerptSha};
      const secondAt=new Date().toISOString(),secondPayload={...payload,...secondIdentity,receiptId:signedPublicSha(signedPublicCanonicalJson(secondIdentity)),scoredAt:secondAt,valueRisk:.3,standardRequestSha:signedPublicSha(JSON.stringify({nonSensitive:true,excerpts:[secondSample.excerpt],samplePolicyVersion:DRAFT_V3})),standardResponseSha:signedPublicSha(JSON.stringify(secondStandard)),providerRequestSha:signedPublicSha(JSON.stringify(signedProviderPayload([secondSample.excerpt]))),portalArgumentsSha:signedPublicSha(JSON.stringify(secondReq))};
      const secondRaw={...secondStandard,publicReceipt:{payload:secondPayload,keyId,signature:sign(null,Buffer.from(signedPublicCanonicalJson(secondPayload)),key.privateKey).toString('base64url')}};
      const thirdHead='9'.repeat(40),thirdNote='Synthetic next substantive explanation: the distinct labels identify a production method and origin; use the stated bottle facts for comparisons.';
      const secondPr={...pr,head:{...pr.head,sha:newHead}};
      const secondProof={...proof,observedAt:new Date().toISOString(),pr:secondPr,allPrs:[secondPr],branchRef:{...proof.branchRef,object:{type:'commit',sha:newHead}},
        preview:{...proof.preview,cloudflare:{...proof.preview.cloudflare,deployments:[{...proof.preview.cloudflare.deployments[0],trigger:{branch,commitHash:newHead}}]}},
        run:{...proof.run,id:4,head_sha:newHead,updated_at:secondAt,pull_requests:[{number:prNumber,head:{ref:branch,sha:newHead,repo:{id:2,url:'https://api.github.com/repos/'+repo}},base:{ref:'main',sha:base,repo:{id:2,url:'https://api.github.com/repos/'+repo}}}]},
        jobs:{jobs:[{...proof.jobs.jobs[0],run_id:4,head_sha:newHead}]},
        artifact:{...proof.artifact,id:5,name:'editorial-pages-'+('6'.repeat(40)),digest:'sha256:'+('1'.repeat(64)),created_at:secondAt,workflow_run:{...proof.artifact.workflow_run,id:4,head_sha:newHead}},
        buildMergeCommit:{sha:'6'.repeat(40),parents:[{sha:base},{sha:newHead}]},zipDigest:'1'.repeat(64),
        html:secondHtml,htmlSha:signedPublicSha(secondHtml),rawRequest:secondReq,rawResponse:secondRaw,stashBlob:'8'.repeat(40),
        oldSource:proof.newSource,newSource:source(thirdNote,thirdHead),newCommit:{sha:thirdHead,tree:{sha:'7'.repeat(40)},parents:[{sha:newHead}]},
        incrementalCompare:{...compare(newHead,1),head:thirdHead},cumulativeCompare:{...compare(base,3),head:thirdHead}};
      const args2=prepareDirectDraftRevision({task:revised,claimRunId:runId,newHead:thirdHead,proof:secondProof});
      await assert.rejects(seoTaskUpdate({...args2,directDraftRevision:{...secondProof,rawRequest,rawResponse}}),/HOLD/);
      for(const mutate of [
        (p:any)=>{p.zipDigest=zipDigest;p.artifact.digest='sha256:'+zipDigest;},
        (p:any)=>{p.artifact.id=proof.artifact.id;},(p:any)=>{p.run.id=proof.run.id;p.jobs.jobs[0].run_id=proof.run.id;p.artifact.workflow_run.id=proof.run.id;},
        (p:any)=>{p.oldSource=source('Synthetic substituted unrelated note.',newHead);},
        (p:any)=>{p.newSource=source(oldNote,thirdHead);},(p:any)=>{p.run.pull_requests[0].base.sha='d'.repeat(40);},
      ]){const bad=structuredClone(secondProof);mutate(bad);await assert.rejects(seoTaskUpdate({...args2,directDraftRevision:bad}),/HOLD/);}
      const revised2=await seoTaskUpdate(args2);assert.equal(revised2.gitOperationCheckpoint?.headSha,thirdHead);
      assert.equal(revised2.history.filter(e=>e.event===DIRECT_DRAFT_REVISION_EVENT).length,2);
      assert.deepEqual(JSON.parse(revised2.history.at(-1)!.detail).previous,revised.gitOperationCheckpoint);
      assert.equal(directDraftRevisionSample(revised2,html,{fullShas:[sample.fullSha],providerRequestShas:[]}),null);
      assert.equal(directDraftRevisionSample(revised2,secondHtml,{fullShas:[sample.fullSha],providerRequestShas:[]}),null);
      assert.ok(directDraftRevisionSample(revised2,html.replace(oldNote,thirdNote),{fullShas:[sample.fullSha],providerRequestShas:[]}));
      const mergedSha='e'.repeat(40),observed={note:'Synthetic exact head and release checks.',verifiedDefaultBranch:'main',verifiedBaseBeforeMerge:base,verifiedMainContainsMergeSha:mergedSha,verifiedMergedFileBytes:true,verifiedRequiredChecksAndReleaseConditions:true,pr:{...pr,state:'closed',merged:true,merged_at:new Date().toISOString(),merge_commit_sha:mergedSha,head:{...pr.head,sha:thirdHead}}};
      const thirdHtml=html.replace(oldNote,thirdNote),thirdSample=finalDraftSample(url,origin,thirdHtml,DRAFT_V3)!,thirdReq=signedOrdinaryRequest(scope,thirdSample,DRAFT_V3)!;
      const thirdIdentity={...identity,fullSha:thirdSample.fullSha,excerptSha:thirdSample.excerptSha},thirdAt=new Date().toISOString(),thirdStandard={...standard,results:[{valueRisk:.1,claimRisk}]};
      const thirdPayload={...payload,...thirdIdentity,receiptId:signedPublicSha(signedPublicCanonicalJson(thirdIdentity)),scoredAt:thirdAt,valueRisk:.1,standardRequestSha:signedPublicSha(JSON.stringify({nonSensitive:true,excerpts:[thirdSample.excerpt],samplePolicyVersion:DRAFT_V3})),standardResponseSha:signedPublicSha(JSON.stringify(thirdStandard)),providerRequestSha:signedPublicSha(JSON.stringify(signedProviderPayload([thirdSample.excerpt]))),portalArgumentsSha:signedPublicSha(JSON.stringify(thirdReq))};
      const thirdRaw={...thirdStandard,publicReceipt:{payload:thirdPayload,keyId,signature:sign(null,Buffer.from(signedPublicCanonicalJson(thirdPayload)),key.privateKey).toString('base64url')}};
      const finalProof={observedAt:new Date().toISOString(),pr:{...pr,head:{...pr.head,sha:thirdHead}},
        run:{...secondProof.run,id:7,head_sha:thirdHead,updated_at:thirdAt,pull_requests:[]},jobs:{jobs:[{...proof.jobs.jobs[0],run_id:7,head_sha:thirdHead}]},
        artifact:{...secondProof.artifact,id:8,name:'editorial-pages-'+('7'.repeat(40)),digest:'sha256:'+('2'.repeat(64)),created_at:thirdAt,workflow_run:{...proof.artifact.workflow_run,id:7,head_sha:thirdHead}},
        buildMergeCommit:{sha:'7'.repeat(40),parents:[{sha:base},{sha:thirdHead}]},zipDigest:'2'.repeat(64),artifactEntries:['index.html'],html:thirdHtml,htmlSha:signedPublicSha(thirdHtml),
        rawRequest:thirdReq,rawResponse:thirdRaw,stashBlob:'9'.repeat(40),source:source(thirdNote,thirdHead)};
      assert.equal(validateDirectDraftCompletion(revised2,finalProof),true);
      observed.pr.merged_at=new Date().toISOString();
      const completionProof={...finalProof,pr:observed.pr,observedAt:new Date().toISOString()};
      const final:any=prepareDirectDraftRevisionCompletion({task:revised2,claimRunId:runId,stage:'handed_off',observed,proof:completionProof});
      await assert.rejects(seoTaskUpdate({...final,directDraftCompletion:undefined}),/Direct repository batch/);
      await assert.rejects(seoTaskUpdate({...final,directDraftCompletion:{...completionProof,rawRequest:secondReq,rawResponse:secondRaw}}),/Direct repository batch/);
      await assert.rejects(seoTaskUpdate({...final,directDraftCompletion:{...completionProof,source:proof.newSource}}),/Direct repository batch/);
      assert.throws(()=>prepareDirectDraftRevisionCompletion({task:revised2,claimRunId:runId,stage:'handed_off',observed}),/exact latest/);
      await assert.rejects(seoTaskUpdate({...final,deliveryHandoff:{...final.deliveryHandoff,prNumber:99,prUrl:'https://github.com/'+repo+'/pull/99'}}),/Direct repository batch/);
      const beforeCompletionFixture=structuredClone(docs.get(root+'seoTasks/'+id)!);
      const done=await seoTaskUpdate(final);assert.equal(done.status,'completed');assert.equal(directDraftRevisionPrNumber(done,true),prNumber);
      // Settled ownership projection omits taskType but must preserve exact scope.
      const projected={...done,taskType:undefined};assert.equal(directDraftRevisionPrNumber(projected as any,true),prNumber);
      for(const foreign of [
        {...projected,siteId:'another-site'}, {...projected,repo:'nomuonji/another-repo'},
        {...projected,targetUrls:['https://whisky-en.antonbase.com/whisky/another-product/']},
        {...projected,gitOperationCheckpoint:{...projected.gitOperationCheckpoint,paths:['src/content/whiskies/another-product.json']}}
      ])assert.equal(directDraftRevisionPrNumber(foreign as any,true),null);
      // Test the actual completed Task via the normal scoped queue reader.
      const worklistNow=Date.now(),observedOld=new Date(worklistNow-86400000).toISOString(),capturedAt=new Date(worklistNow).toISOString();
      const oldQueue:EditorialTriage={status:'sampled',capturedAt,cursor:null,inventoryCount:1,attempted:0,scored:0,
        queue:[{url,observedAt:observedOld,excerptSha:'a'.repeat(64),valueRisk:.4,claimRisk:.1}],
        visits:[{key:canonicalKey(url),at:observedOld,scoredAt:observedOld,fullSha:'b'.repeat(64),excerptSha:'a'.repeat(64),valueRisk:.4,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC,routingObservation:{inventorySeenAt:capturedAt}}],
        queueRouting:{policyVersion:'clef-repair-v2',rubricVersion:CLEF_REPAIR_RUBRIC,capturedAt,inventoryComplete:true,heldLookupComplete:false,releaseLookupComplete:false,unscoredInInventory:0,heldInScope:0,heldScoreKeys:[],manualHoldKeys:[]}};
      const settled={...done,deploymentVerification:{status:'verified',productionUrl:url,deployedCommitSha:mergedSha,checkedAt:capturedAt,detail:'Synthetic verified publication'},history:done.history.flatMap((ev:any)=>{
        if(ev.event!==DIRECT_DRAFT_REVISION_EVENT)return [ev];
        return [{event:ev===done.history.find(h=>h.event===DIRECT_DRAFT_REVISION_EVENT)?'editorial_review_unmet':'editorial_review_below_quality_target',at:ev.at,actor,detail:'Synthetic known prior miss'},ev];
      })};
      const ownershipParent='projects/fixture/databases/(default)/documents/seoTasks/';
      const readScoped=(task:any,extraFields:Record<string,any>={})=>siteEditorialWorklist(siteId,origin,oldQueue,async q=>{
        const key=q.structuredQuery.select.fields.map((f:any)=>f.fieldPath);
        return [{document:{name:ownershipParent+id,fields:{...Object.fromEntries(key.filter(k=>Object.hasOwn(task,k)).map(k=>[k,field(task[k])])),...extraFields}},readTime:new Date().toISOString()}];
      },worklistNow,repo,async()=>null,names=>names.length===1&&names[0]===ownershipParent+id);
      const scoped=await readScoped(settled);
      const completedRow=(scoped as any).taskOwnershipSnapshot?.rows[0];
      assert.equal(completedRow?.priorOperationUnresolved,false);
      assert.equal(completedRow?.protectedScope,false);
      assert.equal((scoped as any).scopedRepairQueue?.counts?.held,0);
      assert.equal((scoped as any).activeReviewQueue?.length,0);
      const invalid=structuredClone(settled);
      const invalidEvent=invalid.history.find(h=>h.event===DIRECT_DRAFT_REVISION_EVENT)!;
      invalidEvent.detail=JSON.stringify({...JSON.parse(invalidEvent.detail),newHead:'d'.repeat(40)});
      const rejected=(await readScoped(invalid) as any).taskOwnershipSnapshot?.rows[0];
      assert.ok(!rejected||rejected.priorOperationUnresolved&&rejected.protectedScope);
      for(const event of ['authorization_denied','unknown_write_event']){
        const disallowed={...settled,history:settled.history.map(ev=>ev.event==='editorial_review_unmet'?{...ev,event}:ev)};
        const row=(await readScoped(disallowed) as any).taskOwnershipSnapshot?.rows[0];
        assert.ok(!row||row.priorOperationUnresolved&&row.protectedScope);
      }
      // Independent alternative in the in-memory fixture: the exact latest
      // head genuinely misses instead of passing. Release only the claim,
      // then retire the actually closed-unmerged own draft without rewriting CP.
      docs.set(root+'seoTasks/'+id,beforeCompletionFixture);
      const failedStandard={...thirdStandard,results:[{valueRisk:.3,claimRisk}]};
      const failedPayload={...thirdPayload,valueRisk:.3,standardResponseSha:signedPublicSha(JSON.stringify(failedStandard))};
      const failedRaw={...failedStandard,publicReceipt:{payload:failedPayload,keyId,signature:sign(null,Buffer.from(signedPublicCanonicalJson(failedPayload)),key.privateKey).toString('base64url')}};
      const held=await seoTaskUpdate({id,expectedRevision:revised2.revision,claimRunId:runId,status:'proposed',appendHistory:{actor,event:'editorial_review_unmet',detail:'Synthetic authenticated distinct latest miss; no more genuine notes-only improvements.'}});
      assert.equal(held.status,'proposed');assert.equal(held.executionClaim,null);assert.deepEqual(held.gitOperationCheckpoint,revised2.gitOperationCheckpoint);
      const openPr={...finalProof.pr,closed_at:null};
      const openRetirement={...finalProof,observedAt:new Date().toISOString(),pr:openPr,rawResponse:failedRaw,
        repository:proof.repository,allPrs:[openPr],reviews:[],reviewThreads:[],branchRef:{...proof.branchRef,object:{type:'commit',sha:thirdHead}},mainRef:proof.mainRef,
        preview:{...proof.preview,cloudflare:{...proof.preview.cloudflare,deployments:[{...proof.preview.cloudflare.deployments[0],trigger:{branch,commitHash:thirdHead}}]}},
        cumulativeCompare:{...compare(base,3),head:thirdHead}};
      assert.ok(validateDirectDraftRetirement(held,openRetirement,Date.now(),true));
      const withPriorMisses={...held,history:held.history.flatMap(ev=>ev.event===DIRECT_DRAFT_REVISION_EVENT?[{event:'editorial_review_below_quality_target',actor,at:ev.at,detail:'Synthetic prior miss'},ev]:[ev])};
      assert.ok(validateDirectDraftRetirement(withPriorMisses,openRetirement,Date.now(),true));
      const dangling={...held,history:[...held.history.slice(0,-1),{...held.history.at(-1)!,event:'editorial_review_unmet'},held.history.at(-1)!]};
      assert.equal(validateDirectDraftRetirement(dangling,openRetirement,Date.now(),true),null);
      assert.equal(validateDirectDraftRetirement(held,openRetirement),null);
      const closedPr={...openPr,state:'closed',merged:false,merged_at:null,closed_at:new Date().toISOString(),merge_commit_sha:finalProof.buildMergeCommit.sha};
      const closedRetirement={...openRetirement,observedAt:new Date().toISOString(),pr:closedPr,allPrs:[closedPr]};
      const retirementArgs={id,expectedRevision:held.revision,status:'superseded',directDraftRetirement:closedRetirement};
      await assert.rejects(seoTaskUpdate({id,expectedRevision:held.revision,appendHistory:{actor,event:DIRECT_DRAFT_RETIREMENT_EVENT,detail:'forged retirement'}}),/reserved/);
      await assert.rejects(seoTaskUpdate({...retirementArgs,status:'ready'}),/isolated/);
      for(const mutate of [
        (p:any)=>{p.pr.state='open';},(p:any)=>{p.pr.merged=true;},(p:any)=>{p.pr.merged_at=p.pr.closed_at;},
        (p:any)=>{p.pr.closed_at=null;},(p:any)=>{p.pr.number=99;},(p:any)=>{p.mainRef.object.sha='d'.repeat(40);},
        (p:any)=>{p.source=proof.newSource;},(p:any)=>{p.rawResponse=thirdRaw;},(p:any)=>{p.rawRequest=secondReq;p.rawResponse=secondRaw;},
        (p:any)=>{p.zipDigest=zipDigest;p.artifact.digest='sha256:'+zipDigest;},(p:any)=>{p.reviews=[{state:'CHANGES_REQUESTED'}];},
        (p:any)=>{p.observedAt=new Date(Date.now()-6*60_000).toISOString();}
      ]){const bad=structuredClone(closedRetirement);mutate(bad);await assert.rejects(seoTaskUpdate({...retirementArgs,directDraftRetirement:bad}),/HOLD|Too big|Array must contain/);}
      for(const bad of [
        {...held,executionClaim:revised2.executionClaim},{...held,repo:'nomuonji/another-repo'},
        {...held,deliveryHandoff:{...held.deliveryHandoff,state:'pr_open'}},
        {...held,history:[...held.history.slice(0,-1),{...held.history.at(-1),event:'authorization_denied'}]},
        {...held,history:[...held.history.slice(0,-1),{...held.history.at(-1),actor:'other-owner'}]}
      ])assert.equal(validateDirectDraftRetirement(bad as any,closedRetirement),null);
      // Verify the actual decoded Firestore record is required; ordinary
      // normalization must never turn missing/null delivery or claim data
      // into positive terminal ownership evidence. Physical alias also fails.
      const heldDoc=structuredClone(docs.get(root+'seoTasks/'+id)!);
      for(const mutate of [
        (d:any)=>{delete d.fields.executionClaim;},(d:any)=>{d.fields.executionClaim={unknownValue:true};},(d:any)=>{d.fields.executionClaim={nullValue:'not-null'};},(d:any)=>{delete d.fields.deliveryHandoff;},(d:any)=>{d.fields.deliveryHandoff=field(null);},
        (d:any)=>{delete d.fields.deploymentVerification;},(d:any)=>{d.fields.deploymentVerification=field(null);},
        (d:any)=>{d.fields.deliveryHandoff=field({...held.deliveryHandoff,unexpected:true});},
        (d:any)=>{d.fields.deploymentVerification=field({...held.deploymentVerification,detail:null});},
        (d:any)=>{delete d.fields.gitOperationCheckpoint;},(d:any)=>{d.fields.gitOperationCheckpoint=field(null);},
        (d:any)=>{d.fields.gitOperationCheckpoint=field({...held.gitOperationCheckpoint,unexpected:true});},
        (d:any)=>{delete d.fields.articleIds;},(d:any)=>{d.fields.articleIds=field(['duplicate','duplicate']);},
        (d:any)=>{delete d.fields.id;},(d:any)=>{d.fields.id=field('foreign-id');},
        (d:any)=>{d.name=root+'seoTasks/foreign-id';},(d:any)=>{delete d.updateTime;},(d:any)=>{d.updateTime='';}
      ]){
        const bad=structuredClone(heldDoc);mutate(bad);docs.set(root+'seoTasks/'+id,bad);
        await assert.rejects(seoTaskUpdate(retirementArgs),/HOLD/);
        assert.deepEqual(docs.get(root+'seoTasks/'+id),bad);
      }
      docs.set(root+'seoTasks/'+id,heldDoc);
      const retired=await seoTaskUpdate(retirementArgs);assert.equal(retired.status,'superseded');assert.equal(retired.executionClaim,null);
      assert.deepEqual(retired.gitOperationCheckpoint,held.gitOperationCheckpoint);assert.deepEqual(retired.deliveryHandoff,held.deliveryHandoff);
      assert.deepEqual(retired.articleIds,held.articleIds);assert.equal(retired.completedAt,null);assert.equal(retired.resultCommitSha,null);
      assert.deepEqual(retired.history.slice(0,-1),held.history);assert.equal(retired.history.at(-1)?.event,DIRECT_DRAFT_RETIREMENT_EVENT);
      assert.ok(!JSON.stringify(retired).includes(thirdNote));assert.equal(witnessedDirectDraftRetirement(retired),true);
      await assert.rejects(seoTaskUpdate({id,expectedRevision:retired.revision,status:'ready'}),/immutable/);
      const retiredScoped=await readScoped(retired);const retiredRow=(retiredScoped as any).taskOwnershipSnapshot?.rows[0];
      assert.equal(retiredRow?.priorOperationUnresolved,false);assert.equal(retiredRow?.protectedScope,false);
      assert.equal((retiredScoped as any).scopedRepairQueue?.counts?.clefPassCurrent,0);
      for(const extra of [{id:field(id)},{id:field('foreign-id')},{unexpected:field(true)}]){
        const row=(await readScoped(retired,extra) as any).taskOwnershipSnapshot?.rows[0];
        assert.ok(!row||row.protectedScope&&row.priorOperationUnresolved);
      }
      for(const bad of [
        {...retired,history:retired.history.slice(0,-1)}, {...retired,status:'cancelled'},
        {...retired,history:[...retired.history.slice(0,-1),{...retired.history.at(-1),detail:'{}'}]}
      ]){const row=(await readScoped(bad) as any).taskOwnershipSnapshot?.rows[0];assert.ok(!row||row.protectedScope&&row.priorOperationUnresolved);}
      console.log('Direct draft retirement: actual same-run miss proof, closed-unmerged exact own draft, no claim/checkpoint rewrite, scoped ownership released but no pass; unknown/refused/other owner/stale/merged/old raw rejected.');
      console.log('Direct draft revision CAS: authenticated synthetic old miss, same PR/ref/path, prior immutable intent, no raw persistence, no same-body review and no alternate PR; negative controls passed.');
    } finally {
      if(oldKeyring===undefined)delete process.env[PUBLIC_CLEF_KEYS_ENV];else process.env[PUBLIC_CLEF_KEYS_ENV]=oldKeyring;
      docs.delete(`${root}seoTasks/${id}`);docs.delete(`${root}sites/${siteId}`);
    }
  }

  const interruptedReady = await seoTaskCreate({
    id: 'seo-unresolved-write-test', siteId: 'site-a',
    targetUrls: ['https://example.com/unresolved'],
    repo: 'nomuonji/site-a', taskType: 'technical',
    title: 'Durable checkpoint test',
    rationale: 'Synthetic lease recovery test.',
    evidence: ['In-memory test only.'],
    dedupeKey: 'site-a:unresolved-git-write'
  });
  const interruptedClaimed = await seoTaskClaim({
    id: interruptedReady.id, expectedRevision: interruptedReady.revision,
    actor: 'seo_worker', runId: 'interrupted-worker-001'
  });
  assert.equal(interruptedClaimed.gitOperationCheckpointRequired, true);
  const interruptedStart = await seoTaskUpdate({
    id: interruptedReady.id, expectedRevision: interruptedClaimed.revision,
    claimRunId: 'interrupted-worker-001',
    gitOperationCheckpoint: {
      phase: 'started', runId: 'interrupted-worker-001', transport: 'prepared',
      branch: `seo/${interruptedReady.id}`, baseSha: 'b'.repeat(40),
      headSha: null, paths: ['src/content/article.md'],
      detail: 'Before Git object creation', updatedAt: '2026-10-18T00:00:00.000Z'
    }
  });
  await assert.rejects(seoTaskUpdate({
    id: interruptedReady.id, expectedRevision: interruptedStart.revision,
    claimRunId: 'interrupted-worker-001',
    deliveryHandoff: {
      state: 'push_pending', branch: `seo/${interruptedReady.id}`,
      baseSha: 'b'.repeat(40), headSha: 'c'.repeat(40),
      validationSummary: 'Action-Ref-Handoff: v1\nNot verified',
      handedOffAt: null, prNumber: null, prUrl: null, lastError: '', updatedAt: null
    }
  }), /require durable started, handoff_intent/);
  const interruptedPath = `${root}seoTasks/${interruptedReady.id}`;
  const interruptedDoc = docs.get(interruptedPath);
  docs.set(interruptedPath, {
    ...interruptedDoc,
    fields: { ...interruptedDoc.fields,
      executionClaim: field({ ...interruptedStart.executionClaim, expiresAt: '2000-01-01T00:00:00.000Z' })
    }
  });
  await assert.rejects(seoTaskClaim({
    id: interruptedReady.id, expectedRevision: interruptedStart.revision,
    actor: 'seo_worker', runId: 'interrupted-worker-001'
  }), /fresh read-only recovery run/);
  await assert.rejects(seoTaskHeartbeat({
    id: interruptedReady.id, expectedRevision: interruptedStart.revision,
    runId: 'interrupted-worker-001'
  }), /expired interrupted run cannot be renewed by heartbeat/);
  await assert.rejects(seoTaskUpdate({
    id: interruptedReady.id, expectedRevision: interruptedStart.revision,
    claimRunId: 'interrupted-worker-001', executionSummary: 'Attempted late lease renewal'
  }), /expired interrupted run cannot be renewed by update/);
  await assert.rejects(seoTaskUpdate({
    id: interruptedReady.id, expectedRevision: interruptedStart.revision,
    gitOperationCheckpoint: {
      ...interruptedStart.gitOperationCheckpoint!, phase: 'handoff_intent',
      headSha: 'c'.repeat(40), updatedAt: '2026-10-18T00:01:00.000Z'
    }
  }), /expired interrupted run cannot be renewed by update/);
  await assert.rejects(seoTaskUpdate({
    id: interruptedReady.id, expectedRevision: interruptedStart.revision,
    claimRunId: 'interrupted-worker-001',
    gitOperationCheckpoint: {
      ...interruptedStart.gitOperationCheckpoint!, phase: 'handoff_intent',
      headSha: 'c'.repeat(40), updatedAt: '2026-10-18T00:01:00.000Z'
    }
  }), /expired interrupted run cannot be renewed by update/);
  assert.equal((await seoTaskGet({id: interruptedReady.id})).revision, interruptedStart.revision);
  const reclaimed = await seoTaskClaim({
    id: interruptedReady.id, expectedRevision: interruptedStart.revision,
    actor: 'seo_worker', runId: 'replacement-worker-002'
  });
  assert.equal(reclaimed.recoveryRequired, true);
  assert.equal(reclaimed.gitOperationCheckpoint?.phase, 'started');
  const refreshedRecovery = await seoTaskClaim({
    id: interruptedReady.id, expectedRevision: reclaimed.revision,
    actor: 'seo_worker', runId: 'replacement-worker-002'
  });
  assert.equal(refreshedRecovery.recoveryRequired, true, 'same-run refresh must preserve read-only recovery');
  assert.deepEqual(refreshedRecovery.gitOperationCheckpoint, reclaimed.gitOperationCheckpoint);
  await assert.rejects(seoTaskUpdate({
    id: interruptedReady.id, expectedRevision: refreshedRecovery.revision,
    claimRunId: 'replacement-worker-002',
    gitOperationCheckpoint: {
      ...reclaimed.gitOperationCheckpoint!,
      runId: 'replacement-worker-002', phase: 'started',
      updatedAt: '2026-10-18T00:01:00.000Z'
    }
  }), /Unresolved Git checkpoint/);
  const handedOffTask = await seoTaskUpdate({
    id: readyTask.id,
    expectedRevision: pushPendingTask.revision,
    claimRunId: 'smoke-run-0001',
    executionSummary: 'Remote seo/smoke-delivery HEAD verified at expected commit and handed off.',
    deliveryHandoff: {
      ...pushPendingTask.deliveryHandoff,
      state: 'branch_ready',
      handedOffAt: '2026-10-01T00:01:00.000Z',
      updatedAt: '2026-10-01T00:01:00.000Z'
    },
    appendHistory: { actor: 'site-operations-smoke', event: 'delivery_handoff_ready', detail: 'Exact remote HEAD verified; structured branch handoff recorded.' }
  });
  assert.equal(handedOffTask.status, 'in_progress');
  assert.equal(handedOffTask.deliveryHandoff.state, 'branch_ready');
  assert.equal(handedOffTask.executionClaim, null, 'branch_ready must release Worker lease');
  await assert.rejects(seoTaskClaim({
    id: readyTask.id, expectedRevision: handedOffTask.revision,
    actor: 'seo_worker', runId: 'central-branch-race-001'
  }), /Pending centralized Actions handoff/);

  const prOpenTask = await seoTaskUpdate({
    id: readyTask.id,
    expectedRevision: handedOffTask.revision,
    deliveryHandoff: {
      ...handedOffTask.deliveryHandoff,
      state: 'pr_open',
      prNumber: 123,
      prUrl: 'https://github.com/nomuonji/site-a/pull/123',
      updatedAt: '2026-10-01T00:10:00.000Z'
    },
    appendHistory: { actor: 'seo_delivery_controller', event: 'delivery_pr_opened', detail: 'PR #123 opened; waiting for CI.' }
  });
  assert.equal(prOpenTask.status, 'in_progress');
  assert.equal(prOpenTask.deliveryHandoff.prNumber, 123);
  assert.equal(prOpenTask.executionClaim, null);
  await assert.rejects(seoTaskClaim({
    id: readyTask.id, expectedRevision: prOpenTask.revision,
    actor: 'seo_worker', runId: 'central-pr-race-001'
  }), /Pending centralized Actions handoff/);

  const completedTask = await seoTaskUpdate({
    id: readyTask.id,
    expectedRevision: prOpenTask.revision,
    status: 'completed',
    resultCommitSha: 'd'.repeat(40),
    deliveryHandoff: {
      ...prOpenTask.deliveryHandoff,
      state: 'merged',
      updatedAt: '2026-10-01T00:20:00.000Z'
    },
    executionSummary: 'Central delivery merged PR #123 to main; production verification is intentionally separate.',
    deploymentVerification: {
      status: 'pending',
      productionUrl: 'https://example.com/article-a',
      detail: 'Implementation complete on main; production not checked yet.'
    },
    appendHistory: { actor: 'seo_delivery_controller', event: 'delivery_merged', detail: 'PR #123 merged to main.' }
  });
  assert.equal(completedTask.status, 'completed');
  assert.equal(completedTask.resultCommitSha, 'd'.repeat(40));
  assert.equal(completedTask.deliveryHandoff.state, 'merged');
  assert.equal(completedTask.deploymentVerification.status, 'pending');
  assert.equal(completedTask.executionClaim, null);
  assert.ok(completedTask.completedAt);
  const scansBeforeCompleted = seoTaskCollectionScans;
  // More unrelated pending records than the query ceiling used to make a
  // completed+pending lookup fail or consume 1000 reads for one eligible task.
  for (let i = 0; i < 1100; i++) {
    const id = `quota-fixture-${i}`;
    docs.set(`${root}seoTasks/${id}`, { name: `${root}seoTasks/${id}`, fields: {
      ...docs.get(`${root}seoTasks/${readyTask.id}`).fields,
      id: field(id), status: field('cancelled'), siteId: field('other-site'),
      updatedAt: field('2000-01-01T00:00:00.000Z')
    } });
  }
  const readsBeforeCompleted = seoTaskDocumentsRead;
  assert.equal((await seoTaskList({ status: 'completed', deploymentVerificationStatus: 'pending' })).items.length, 1);
  assert.equal(seoTaskDocumentsRead - readsBeforeCompleted, 1, 'compound publication filter reads only the eligible task');
  assert.equal(seoTaskCollectionScans, scansBeforeCompleted, 'completed+pending publication audit must not scan unrelated Tasks');
  const readsBeforeFeed = seoTaskDocumentsRead;
  assert.equal((await seoTaskList({ limit: 3 })).items.length, 3);
  assert.equal(seoTaskDocumentsRead - readsBeforeFeed, 3, 'unfiltered feed must not read five times the requested count');
  for (let i = 0; i < 1100; i++) docs.delete(`${root}seoTasks/quota-fixture-${i}`);
  assert.ok(seoTaskStatusQueries.includes('pending'));
  // Generic Task input must not be able to stamp an internal alias receipt.
  await assert.rejects(seoTaskUpdate({id:readyTask.id,expectedRevision:completedTask.revision,
    deploymentVerification:{status:'verified',legacyPagesAliasBinding:{version:1}}}), /legacyPagesAliasBinding/);
  const verifiedTask = await seoTaskUpdate({
    id: readyTask.id,
    expectedRevision: completedTask.revision,
    deploymentVerification: {
      status: 'verified',
      checkedAt: '2026-10-01T00:00:00.000Z',
      productionUrl: 'https://example.com/article-a',
      deployedCommitSha: 'd'.repeat(40),
      detail: 'Production route contains the merged change.'
    },
    appendHistory: { actor: 'site-operations-smoke', event: 'production_verified', detail: 'Live route verified.' }
  });
  assert.equal(verifiedTask.status, 'completed');
  assert.equal(verifiedTask.deploymentVerification.status, 'verified');
  assert.equal((await seoTaskList({ status: 'completed', deploymentVerificationStatus: 'verified' })).items.length, 1);

  const openDirection = await siteDirectionCreate({
    id: 'direction-a',
    siteId: 'site-a',
    topic: 'content_scope',
    title: 'Decide whether comparison pages belong in the site',
    observation: 'The proposed comparison family changes the site from a pure database into a broader decision product.',
    evidence: ['Current siteShape is database and no comparison page family exists yet.'],
    uncertainty: 'Search demand and long-term scope are not yet settled.',
    proposedOptions: ['Keep database-only scope', 'Add bounded comparison pages'],
    decisionQuestion: 'Should the site add a bounded comparison page family?',
    constraints: ['Do not create thin filter permutations'],
    dedupeKey: 'site-a:direction:comparison-scope',
    openedBy: 'site-operations-smoke'
  });
  assert.equal(openDirection.status, 'open');
  assert.equal((await siteDirectionGet({ id: 'direction-a' })).siteId, 'site-a');
  assert.equal((await siteDirectionList({ siteId: 'site-a', status: 'open' })).items.length, 1);

  await assert.rejects(seoTaskCreate({
    id: 'seo-direction-too-early',
    siteId: 'site-a',
    targetUrls: ['https://example.com/compare'],
    repo: 'nomuonji/site-a',
    taskType: 'site_expansion',
    title: 'Premature direction implementation',
    rationale: 'Should not be allowed until human decision.',
    evidence: ['Direction is still open.'],
    directionId: openDirection.id,
    dedupeKey: 'site-a:premature-direction'
  }), /must reference a decided site direction/);

  const decidedDirection = await siteDirectionUpdate({
    id: openDirection.id,
    expectedRevision: openDirection.revision,
    status: 'decided',
    decision: 'Add a bounded comparison page family.',
    decisionRationale: 'It improves decision support without changing the canonical database source of truth.',
    constraints: ['Only source-backed comparisons', 'No arbitrary filter permutations'],
    appendHistory: { actor: 'human-smoke', event: 'human_decision', detail: 'Approved bounded comparison family.' }
  });
  assert.equal(decidedDirection.status, 'decided');
  assert.ok(decidedDirection.decidedAt);
  assert.match(decidedDirection.history.map((x:any)=>x.event).join(','), /human_decision/);
  assert.equal((await siteDirectionList({ siteId: 'site-a', status: 'decided' })).items.length, 1);
  await assert.rejects(siteDirectionUpdate({
    id: decidedDirection.id,
    expectedRevision: decidedDirection.revision,
    decision: 'Rewrite the decision in place.'
  }), /immutable/);

  const siteExpansionTask = await seoTaskCreate({
    id: 'seo-expand-site', siteId: 'site-a', targetUrls: ['https://example.com/compare'],
    repo: 'nomuonji/site-a', taskType: 'site_expansion', title: 'Add decision comparison experience',
    rationale: 'Observed user need is better served by a bounded comparison experience than another article.',
    evidence: ['Current repository has no comparison route; task defines one bounded useful experience.'],
    directionId: decidedDirection.id,
    dedupeKey: 'site-a:site-expansion:comparison', createdBy: 'site-operations-smoke'
  });
  const dataExpansionTask = await seoTaskCreate({
    id: 'seo-expand-data', siteId: 'site-a',
    repo: 'nomuonji/site-a', taskType: 'data_expansion', title: 'Promote verified database records',
    rationale: 'Database coverage has a verified gap represented by source-backed candidates.',
    evidence: ['Authoritative-source verification and repository validation are required before public promotion.'],
    dedupeKey: 'site-a:data-expansion:verified-records', createdBy: 'site-operations-smoke'
  });
  const schemaExpansionTask = await seoTaskCreate({
    id: 'seo-expand-schema', siteId: 'site-a',
    repo: 'nomuonji/site-a', taskType: 'schema_expansion', title: 'Represent recurring eligibility requirements',
    rationale: 'A recurring demonstrated user need cannot be represented by the current structured model.',
    evidence: ['Task is bounded to schema, validation and generated output required for the demonstrated field.'],
    dedupeKey: 'site-a:schema-expansion:eligibility', createdBy: 'site-operations-smoke'
  });
  assert.equal(siteExpansionTask.taskType, 'site_expansion');
  assert.equal(siteExpansionTask.directionId, decidedDirection.id);
  assert.equal(dataExpansionTask.taskType, 'data_expansion');
  assert.equal(schemaExpansionTask.taskType, 'schema_expansion');
  assert.equal((await seoTaskList({ siteId: 'site-a', taskType: 'site_expansion' })).items.length, 1);
  assert.equal((await seoTaskList({ siteId: 'site-a', taskType: 'data_expansion' })).items.length, 1);
  assert.equal((await seoTaskList({ siteId: 'site-a', taskType: 'schema_expansion' })).items.length, 1);

  // An already claimed growth task is not retroactively suspended by a
  // moderate SEO incident; only NEW claims and NEW creation are gated.
  const preIncidentGrowth = await seoTaskCreate({
    id: 'seo-inflight-growth',
    siteId: 'site-a',
    targetUrls: ['https://example.com/inflight'],
    repo: 'nomuonji/site-a',
    taskType: 'new_article',
    title: 'Existing in-flight work',
    rationale: 'Accepted before incident governance changed.',
    evidence: ['Pre-incident approved implementation.'],
    dedupeKey: 'site-a:inflight-growth'
  });
  const claimedBeforeIncident = await seoTaskClaim({
    id: preIncidentGrowth.id, expectedRevision: preIncidentGrowth.revision,
    runId: 'pre-incident-claim', actor: 'site-operations-smoke', leaseMinutes: 75
  });

  // Search-visibility recovery permits high-upside SEO investment; other incidents retain containment.
  const recovery = await seoRecoveryPortfolioUpdate({
    expectedRevision: 0,
    mode: 'recovery',
    incidentId: 'spam-recovery-2026-10',
    incidentCategory: 'search_visibility',
    title: 'Cross-site organic visibility and indexation recovery',
    reason: 'Multiple managed sites show broad URL Inspection exclusion and sharp Search visibility deterioration.',
    evidence: [
      'Direct URL Inspection observations across multiple managed sites show broad exclusion.',
      'Google scaled-content policy is a primary risk-control source; causality of a specific update is not asserted.'
    ]
  });
  assert.equal(recovery.mode, 'recovery');
  assert.equal(recovery.incidentCategory, 'search_visibility');
  const activeRecovery = await seoRecoveryStatus({});
  assert.equal(activeRecovery.effectivePolicy.growthFrozenByDefault, false);
  assert.equal(activeRecovery.effectivePolicy.scope, 'policy_permitted_recovery_intake');
  assert.deepEqual(activeRecovery.effectivePolicy.investmentAllocation.buckets.map((b: any) => b.targetPercent), [40,40,20]);
  assert.equal(activeRecovery.effectivePolicy.inFlightPolicy, 'continue_existing_claims_and_delivery_handoffs');
  // Claim refresh for the same already-running task must not be blocked by the
  // recovery intake gate; lease/collision safety remains in effect.
  const refreshedInFlight = await seoTaskClaim({
    id: claimedBeforeIncident.id, expectedRevision: claimedBeforeIncident.revision,
    runId: 'pre-incident-claim', actor: 'site-operations-smoke', leaseMinutes: 75
  });
  const continuedInFlight = await seoTaskUpdate({
    id: refreshedInFlight.id, expectedRevision: refreshedInFlight.revision,
    claimRunId: 'pre-incident-claim',
    executionSummary: 'Implementation continues because it was claimed before the incident.'
  });
  assert.equal(continuedInFlight.status, 'in_progress');

  const confirmed = await seoRecoverySiteUpdate({
    siteId: 'site-a',
    expectedRevision: 0,
    state: 'confirmed',
    strategy: 'consolidate',
    reason: 'Test site is treated as affected for the active recovery incident.',
    evidence: ['Synthetic smoke evidence for broad indexation/visibility decline.'],
    releaseCriteria: ['Fresh recovery observations support explicit clearance.', 'No unresolved technical/indexation blocker remains.']
  });
  assert.equal(confirmed.incidentId, 'spam-recovery-2026-10');

  const visibilityGrowth = await seoTaskCreate({
    id: 'seo-recovery-investment-new', siteId: 'site-a',
    targetUrls: ['https://example.com/new-search-surface'], repo: 'nomuonji/site-a',
    taskType: 'new_article', title: 'Search growth during visibility recovery',
    rationale: 'An independently sourced, useful Search answer with asymmetric upside.',
    evidence: ['Bounded real user answer; not a mass SEO doorway page.'],
    dedupeKey: 'site-a:recovery:invest-new'
  });
  assert.equal(visibilityGrowth.status, 'ready');
  const claimedGrowth = await seoTaskClaim({
    id: siteExpansionTask.id, expectedRevision: siteExpansionTask.revision,
    runId: 'recovery-investment-claim', actor: 'site-operations-smoke', leaseMinutes: 75
  });
  assert.equal(claimedGrowth.status, 'in_progress');

  const recoveryRepair = await seoTaskCreate({
    id: 'seo-recovery-repair',
    siteId: 'site-a',
    targetUrls: ['https://example.com/article-a'],
    repo: 'nomuonji/site-a',
    taskType: 'technical',
    title: 'Verify recovery indexing contract',
    rationale: 'Recovery mode still allows bounded repair work.',
    evidence: ['Repair is bounded and does not add a new Search surface.'],
    dedupeKey: 'site-a:recovery:technical-repair'
  });
  assert.equal(recoveryRepair.status, 'ready');

  const cleared = await seoRecoverySiteUpdate({
    siteId: 'site-a',
    expectedRevision: confirmed.revision,
    state: 'cleared',
    strategy: 'protect',
    reason: 'Smoke test clearance after fresh evidence.',
    evidence: ['Fresh observations satisfy the synthetic release criteria.'],
    releaseCriteria: ['Satisfied in smoke test.']
  });
  assert.equal(cleared.state, 'cleared');

  const clearedGrowth = await seoTaskCreate({
    id: 'seo-recovery-cleared-growth',
    siteId: 'site-a',
    targetUrls: ['https://example.com/cleared-growth'],
    repo: 'nomuonji/site-a',
    taskType: 'site_expansion',
    title: 'Growth allowed after incident-specific clearance',
    rationale: 'The site is explicitly cleared for the active incident.',
    evidence: ['Incident-specific site state is cleared.'],
    dedupeKey: 'site-a:recovery:cleared-growth'
  });
  assert.equal(clearedGrowth.status, 'ready');

  await assert.rejects(
    seoRecoveryPortfolioUpdate({ expectedRevision: recovery.revision, mode: 'normal' }),
    /Returning to normal mode requires fresh resolutionEvidence/
  );
  const normal = await seoRecoveryPortfolioUpdate({
    expectedRevision: recovery.revision, mode: 'normal',
    resolutionEvidence: ['Manually approved normalization after reviewing current portfolio evidence and outstanding tasks.']
  });
  assert.equal(normal.mode, 'normal');
  assert.equal(normal.resolutionEvidence.length, 1);
  assert.equal((await seoRecoveryStatus({})).effectivePolicy.growthFrozenByDefault, false);

  // A subsequent incident can be about technical integrity rather than spam;
  // old site clearances do not authorize new growth in another incident.
  await assert.rejects(seoRecoveryPortfolioUpdate({
    expectedRevision: normal.revision, mode: 'recovery',
    incidentId: 'spam-recovery-2026-10',
    reason: 'Unsafe reuse of an old resolved incident.',
    evidence: ['Old incident would inherit stale site clearance.']
  }), /new, distinct incidentId/);
  const technicalIncident = await seoRecoveryPortfolioUpdate({
    expectedRevision: normal.revision, mode: 'recovery',
    incidentId: 'technical-integrity-incident',
    incidentCategory: 'technical_integrity',
    title: 'Technical search integrity incident',
    reason: 'A representative publishing/indexability technical regression is under review.',
    evidence: ['Synthetic technical integrity regression.']
  });
  assert.equal(technicalIncident.incidentCategory, 'technical_integrity');
  const containment = await seoRecoveryStatus({});
  assert.equal(containment.effectivePolicy.growthFrozenByDefault, true);
  assert.equal(containment.effectivePolicy.blockedTaskTypesUntilSiteClearance.length, 4);
  await assert.rejects(seoTaskCreate({
    id: 'seo-technical-growth-block', siteId: 'site-a',
    targetUrls: ['https://example.com/technical-growth'], repo: 'nomuonji/site-a',
    taskType: 'data_expansion', title: 'Technical incident blocks growth',
    rationale: 'Active technical incident requires containment.',
    evidence: ['Synthetic technical incident.'], dedupeKey: 'site-a:technical-growth'
  }), /SEO recovery mode blocks taskType=data_expansion/);
  await assert.rejects(seoTaskClaim({
    id: clearedGrowth.id, expectedRevision: clearedGrowth.revision,
    runId: 'stale-clearance-blocked', actor: 'site-operations-smoke', leaseMinutes: 75
  }), /SEO recovery mode blocks taskType=site_expansion/);

  const article = await siteArticleSave({
    id: 'article-a', expectedRevision: 0, siteId: 'site-a', localPageId: 'local-page-a', canonicalUrl: 'https://example.com/article-a',
    repo: 'nomuonji/site-a', repoPath: 'content/posts/article-a.mdx', currentCommitSha: 'a'.repeat(40), slug: 'article-a', title: 'Article A',
    primaryKeywordId: 'b'.repeat(32), status: 'published', publishedAt: '2026-08-01T00:00:00.000Z', lastUpdatedAt: '2026-09-01T00:00:00.000Z'
  });
  assert.equal(article.repoPath, 'content/posts/article-a.mdx');
  assert.equal(article.localPageId, 'local-page-a');
  await assert.rejects(siteArticleSave({ id: 'bad-path', expectedRevision: 0, siteId: 'site-a', repo: 'nomuonji/site-a', repoPath: '../secret', slug: 'bad', title: 'bad' }));
  await assert.rejects(siteArticleSave({ id: 'article-b', expectedRevision: 0, siteId: 'site-a', localPageId: 'local-page-a', repo: 'nomuonji/site-a', repoPath: 'content/posts/b.mdx', slug: 'b', title: 'B' }), /already linked/);
  const normalizedArticle = await siteArticleSave({
    id: 'article-a', expectedRevision: article.revision, siteId: 'site-a', canonicalUrl: 'https://EXAMPLE.com:443/article-a/?utm_source=smoke#fragment'
  });
  assert.equal(normalizedArticle.canonicalUrl, 'https://example.com/article-a');
  await assert.rejects(siteArticleSave({
    id: 'article-c', expectedRevision: 0, siteId: 'site-a', canonicalUrl: 'https://example.com/article-a/',
    repo: 'nomuonji/site-a', repoPath: 'content/posts/c.mdx', slug: 'c', title: 'C'
  }), /canonicalUrl is already linked/);

  const repairedTask = await seoTaskUpdate({ id: verifiedTask.id, expectedRevision: verifiedTask.revision, appendHistory: { actor: 'smoke', event: 'registry_reconciled', detail: 'Registry arrived after the task.' } });
  assert.deepEqual(repairedTask.articleIds, ['article-a'], 'legacy URL-only task must attach its later registry entry');
  assert.equal(repairedTask.status, 'completed');
  const urlTask = await seoTaskCreate({ siteId: 'site-a', targetUrls: ['https://example.com/article-a/?utm_source=test'], repo: 'nomuonji/site-a', taskType: 'revise', title: 'Follow-up', rationale: 'Separate intervention.', evidence: ['Observed separate gap.'], dedupeKey: 'site-a:follow-up' });
  assert.deepEqual(urlTask.articleIds, ['article-a'], 'new URL-only task must use canonical identity');
  assert.ok((await seoTaskList({ siteId: 'site-a', articleId: 'article-a' })).items.some(task => task.id === urlTask.id));
  const unrelatedTask = await seoTaskCreate({ siteId: 'site-a', targetUrls: ['https://example.com/article-a'], repo: 'nomuonji/other', taskType: 'technical', title: 'Other repo', rationale: 'No matching registry.', evidence: ['Separate repository.'], dedupeKey: 'site-a:other-repo' });
  assert.deepEqual(unrelatedTask.articleIds, [], 'URL match must not attach a different repository');

  const gscInput = {
    siteId: 'site-a', articleId: 'article-a', provider: 'gsc' as const, periodStart: '2026-09-01', periodEnd: '2026-09-07',
    metrics: { clicks: 12, impressions: 400, ctr: 0.03, averagePosition: 8.4 },
    queries: [{ query: 'example query', clicks: 8, impressions: 200, ctr: 0.04, averagePosition: 7.1 }],
    completeness: 'complete' as const, sourceVersion: 'gsc:2026-09-01:2026-09-07:v1', capturedAt: '2026-09-10T00:00:00.000Z'
  };
  const gsc = await metricSnapshotSave(gscInput);
  assert.equal(gsc.reused, false);
  assert.equal((await metricSnapshotSave(gscInput)).reused, true);
  await metricSnapshotSave({
    siteId: 'site-a', articleId: 'article-a', provider: 'ga4', periodStart: '2026-09-01', periodEnd: '2026-09-07',
    metrics: { sessions: 30, users: 26, engagedSessions: 22, engagementRate: 0.73, keyEvents: 2 },
    sourceVersion: 'ga4:2026-09-01:2026-09-07:v1', capturedAt: '2026-09-10T00:01:00.000Z'
  });

  const active = await optimizationEventCreate({
    id: 'opt-a', siteId: 'site-a', articleId: 'article-a', observation: 'Impressions exist but CTR is low.', diagnosis: 'Snippet does not match query intent.',
    hypothesis: 'A more specific title will improve CTR without changing the page intent.', actionType: 'title_snippet', baselinePeriod: { start: '2026-08-18', end: '2026-08-31' },
    beforeCommit: 'a'.repeat(40), afterCommit: 'c'.repeat(40), phase: 'implemented', notes: 'One change only.'
  });
  assert.equal(active.result, 'pending');
  assert.ok(active.evaluateAfter && Date.parse(active.evaluateAfter) > Date.parse(active.changedAt!));
  const context = await optimizationContext({ siteId: 'site-a', articleId: 'article-a' });
  assert.equal(context.changeAllowed, false);
  const exactUrl = await optimizationContext({ siteId:'site-a',targetUrl:'https://EXAMPLE.com:443/article-a/?utm_source=test#x' });
  assert.equal(exactUrl.articleId,'article-a');
  assert.equal(exactUrl.scope,'article');
  assert.equal(exactUrl.changeAllowed,false);
  assert.equal(exactUrl.activeOptimization?.id,'opt-a');
  assert.equal((await optimizationContext({siteId:'site-a'})).changeAllowed,false,'Site summary still shows pending aggregate');
  const beforeUnmappedPolicy = { articles: articleRegistryQueries, events: optimizationEventQueryCount, docs: docs.size };
  const otherUrl = await optimizationContext({siteId:'site-a',targetUrl:'https://example.com/independent-fact-repair/'});
  assert.equal(otherUrl.scope,'unregistered_url');
  assert.equal(otherUrl.articleId,null);
  assert.equal(otherUrl.changeAllowed,true,'Unrelated URL must not inherit the known article cooldown');
  assert.deepEqual(otherUrl.latestMetrics,{gsc:null,ga4:null},'Unmapped article must not borrow site metrics');
  assert.equal(otherUrl.articleTrackingAvailable,false);
  assert.equal(articleRegistryQueries,beforeUnmappedPolicy.articles+1);
  assert.equal(optimizationEventQueryCount,beforeUnmappedPolicy.events+1);
  assert.equal(docs.size,beforeUnmappedPolicy.docs,'Unmapped URL eligibility must not register an article or experiment');
  assert.match(otherUrl.policy.note,/not edit authority.*reader-value content revision.*already published URL.*exact current public canonical.*current default-branch source path.*complete current Task\/PR ownership scope.*no competing owner, active claim by another run, unresolved delivery, refusal, cooldown, stale, ambiguous or conflicting evidence/);
  assert.match(otherUrl.policy.note,/not authority for a new URL, strategy change, metadata registration, fabricated metrics, analytics experiment or refusal bypass.*formal Clef.*unknown scope or orphan pending optimization stays blocked/);
  await assert.rejects(optimizationContext({siteId:'site-a',targetUrl:'https://other.example/article-a'}),/registered site origin/);
  await assert.rejects(optimizationContext({siteId:'site-a',articleId:'article-a',targetUrl:'https://example.com/article-a'}),/not both/);
  // Existing pending event without a resolvable URL must keep unmapped work blocked.
  const fixturePath=`${root}optimizationEvents/opt-orphan-url`;
  const activeFixture=docs.get(`${root}optimizationEvents/opt-a`);
  docs.set(fixturePath,{...activeFixture,name:fixturePath,fields:{...activeFixture.fields,id:field('opt-orphan-url'),articleId:field('missing-article')}});
  const unresolvedUrl=await optimizationContext({siteId:'site-a',targetUrl:'https://example.com/independent-fact-repair/'});
  assert.equal(unresolvedUrl.changeAllowed,false);
  assert.equal(unresolvedUrl.activeOptimization?.id,'opt-orphan-url');
  docs.delete(fixturePath);
  // A newer proposed event must not hide the older pending event when eventLimit=1.
  const proposedFixturePath=`${root}optimizationEvents/opt-newer-proposed`;
  docs.set(proposedFixturePath,{...activeFixture,name:proposedFixturePath,fields:{...activeFixture.fields,id:field('opt-newer-proposed'),phase:field('proposed'),updatedAt:field('2099-01-01T00:00:00.000Z')}});
  const limited=await optimizationContext({siteId:'site-a',articleId:'article-a',eventLimit:1});
  assert.equal(limited.optimizationEvents[0].id,'opt-newer-proposed');
  assert.equal(limited.changeAllowed,false);
  assert.equal(limited.activeOptimization?.id,'opt-a');
  docs.delete(proposedFixturePath);
  assert.equal((context.latestMetrics.gsc as any)?.provider, 'gsc');
  assert.equal((context.latestMetrics.ga4 as any)?.provider, 'ga4');
  await assert.rejects(optimizationEventCreate({
    id: 'opt-b', siteId: 'site-a', articleId: 'article-a', observation: 'Another signal', diagnosis: 'Another diagnosis', hypothesis: 'Another hypothesis',
    actionType: 'content_expand', baselinePeriod: { start: '2026-08-18', end: '2026-08-31' }, phase: 'implemented'
  }), /unevaluated optimization/);
  await assert.rejects(optimizationEventUpdate({ id: 'opt-a', expectedRevision: 1, result: 'improved', evaluationMetrics: { ctrDelta: 0.01 } }), /has not matured/);
  const cancelled = await optimizationEventUpdate({ id: 'opt-a', expectedRevision: 1, phase: 'cancelled', notes: 'Cancelled before evaluation.' });
  assert.equal(cancelled.result, 'inconclusive');

  const oldChangedAt = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const oldEvaluateAfter = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const mature = await optimizationEventCreate({
    id: 'opt-mature', siteId: 'site-a', articleId: 'article-a', observation: 'Position was 11.', diagnosis: 'Coverage gap.',
    hypothesis: 'Adding one missing comparison section will improve ranking.', actionType: 'content_expand', baselinePeriod: { start: '2026-07-01', end: '2026-07-14' },
    changedAt: oldChangedAt, evaluateAfter: oldEvaluateAfter, phase: 'implemented'
  });
  const evaluated = await optimizationEventUpdate({ id: 'opt-mature', expectedRevision: mature.revision, result: 'improved', evaluationMetrics: { positionDelta: -2.4 } });
  assert.equal(evaluated.phase, 'evaluated');

  // A future macro strategy can be changed as DATA, without changing the
  // scheduled SEO Manager, Worker, or generic incident admission implementation.
  const currentMacro = await seoPortfolioPolicyGet({});
  assert.equal(currentMacro.persisted, false);
  assert.equal(currentMacro.policy.revision, 0);
  const revisedDefinition = structuredClone({
    objective: currentMacro.policy.objective,
    allocation: currentMacro.policy.allocation,
    risk: currentMacro.policy.risk,
    constraints: currentMacro.policy.constraints,
    evaluation: currentMacro.policy.evaluation
  });
  revisedDefinition.allocation.buckets[0].targetPercent = 20;
  revisedDefinition.allocation.buckets[1].targetPercent = 60;
  revisedDefinition.constraints.incidentGrowthIntake.technical_integrity = 'allow';
  const changedMacro = await seoPortfolioPolicyUpdate({
    expectedRevision: 0, policy: revisedDefinition,
    decisionReason: 'Smoke: rebalance portfolio and permit a different incident category without changing code',
    updatedBy: 'site-operations-smoke'
  });
  assert.equal(changedMacro.revision, 1);
  assert.equal((await seoPortfolioPolicyGet({})).policy.allocation.buckets[1].targetPercent, 60);
  assert.equal((await seoRecoveryStatus({})).effectivePolicy.growthFrozenByDefault, false);
  await assert.rejects(seoPortfolioPolicyUpdate({
    expectedRevision: 0, policy: revisedDefinition, decisionReason: 'Stale update must fail',
    updatedBy: 'site-operations-smoke'
  }), /revision conflict/);
  // The published metadata below documents the same existing rejection;
  // a missing or null allocation bucket must not silently accept an estimate.
  const invalidAllocation = {
    id: 'policy-estimate-without-bucket', siteId: 'site-a',
    targetUrls: ['https://example.com/unallocated-estimate'], repo: 'nomuonji/site-a',
    taskType: 'revise', title: 'Unallocated effort fixture',
    rationale: 'Synthetic fixture for the existing allocation validation.',
    evidence: ['Synthetic policy validation'], dedupeKey: 'site-a:policy-estimate-without-bucket',
    estimatedEffortUnits: 3
  };
  const beforeInvalidAllocation = sequence;
  await assert.rejects(seoTaskCreate(invalidAllocation), /Estimated effort requires an explicit allocationBucket/);
  await assert.rejects(seoTaskCreate({...invalidAllocation, allocationBucket: null}), /Estimated effort requires an explicit allocationBucket/);
  assert.equal(sequence, beforeInvalidAllocation, 'invalid effort without bucket must not write a Task');
  assert.equal(docs.has(`${root}seoTasks/${invalidAllocation.id}`), false);
  const changingScope = await seoTaskCreate({
    id: 'policy-dynamic-technical-task', siteId: 'site-a',
    targetUrls: ['https://example.com/rebalanced'], repo: 'nomuonji/site-a',
    taskType: 'site_expansion', title: 'Strategy changes without a Worker migration',
    rationale: 'Use a new high-upside policy bucket and preserve provenance.',
    evidence: ['Synthetic test of policy-driven admission'], dedupeKey: 'site-a:policy-dynamic-technical-task',
    allocationBucket: 'structural', estimatedEffortUnits: 3
  });
  assert.equal(changingScope.policyRevisionAtCreation, 1);
  assert.equal(changingScope.allocationBucket, 'structural');
  assert.equal(changingScope.estimatedEffortUnits, 3);
  const scansBeforeAllocation = seoTaskCollectionScans;
  const activeAllocation = await seoPortfolioAllocationStatus({});
  assert.equal(activeAllocation.taskCountScope, 'active_only');
  assert.equal(seoTaskCollectionScans, scansBeforeAllocation, 'allocation must not scan completed or cancelled task history');
  assert.ok(['ready','issued','in_progress'].every(status => seoTaskStatusQueries.includes(status)));
  assert.equal(activeAllocation.allocation.buckets[1].assignedTasks >= 1, true);
  assert.equal((await seoPortfolioAllocationStatus({})).allocation.buckets[1].estimatedEffortUnits, 3);
  const rebucketed = await seoTaskUpdate({
    id: changingScope.id, expectedRevision: changingScope.revision,
    allocationBucket: 'speculative', estimatedEffortUnits: 2,
    appendHistory: { actor: 'site-operations-smoke', event: 'reallocation',
      detail: 'Generic policy bucket transfer before worker claim' }
  });
  assert.equal(rebucketed.policyRevisionAtCreation, 1, 'origin policy must not change');
  assert.equal(rebucketed.allocationPolicyRevision, 1);
  assert.equal((await seoPortfolioAllocationStatus({})).allocation.buckets[2].estimatedEffortUnits, 2);
  await assert.rejects(seoTaskUpdate({
    id: rebucketed.id, expectedRevision: rebucketed.revision,
    allocationBucket: 'not_an_active_bucket'
  }), /allocationBucket is not in active policy/);
    const { siteArticleCreateMany } = await import('../packages/commands/src/remote-site-operations.js');
  let commitCalls = 0;
  const countingFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    if (String(input).endsWith(':commit')) commitCalls++;
    return countingFetch(input, init);
  }) as typeof fetch;
  try {
    const batched = await siteArticleCreateMany({
      siteId: 'site-a',
      records: [
        { id: 'article-batch-1', localPageId: 'local-batch-1', canonicalUrl: 'https://example.com/batch-1', repo: 'nomuonji/site-a', repoPath: 'content/b1.mdx', slug: 'batch-1', title: 'Batch 1' },
        { id: 'article-batch-2', localPageId: 'local-batch-2', canonicalUrl: 'https://example.com/batch-2', repo: 'nomuonji/site-a', repoPath: 'content/b2.mdx', slug: 'batch-2', title: 'Batch 2' },
        { id: 'article-batch-3', localPageId: 'local-batch-3', canonicalUrl: 'https://example.com/batch-3', repo: 'nomuonji/site-a', repoPath: 'content/b3.mdx', slug: 'batch-3', title: 'Batch 3' }
      ]
    });
    assert.equal(batched.created.length, 3);
    assert.ok(batched.created.every(article => article.revision === 1 && article.status === 'draft'));
    assert.equal(commitCalls, 1);
    await assert.rejects(siteArticleCreateMany({
      siteId: 'site-a',
      records: [
        { id: 'article-batch-4', localPageId: 'local-batch-4', canonicalUrl: 'https://example.com/batch-4', repo: 'nomuonji/site-a', repoPath: 'content/b4.mdx', slug: 'batch-4', title: 'Batch 4' },
        { id: 'article-batch-5', localPageId: 'local-batch-5', canonicalUrl: 'https://example.com/batch-4', repo: 'nomuonji/site-a', repoPath: 'content/b5.mdx', slug: 'batch-5', title: 'Batch 5' }
      ]
    }), /already linked/);
    await assert.rejects(siteArticleCreateMany({
      siteId: 'site-a',
      records: [{ id: 'article-batch-6', localPageId: 'local-page-a', canonicalUrl: 'https://example.com/batch-6', repo: 'nomuonji/site-a', repoPath: 'content/b6.mdx', slug: 'batch-6', title: 'Batch 6' }]
    }), /already linked/);
    await assert.rejects(siteArticleCreateMany({
      siteId: 'site-a',
      records: [{ id: 'x'.repeat(101), localPageId: 'local-batch-7', canonicalUrl: 'https://example.com/batch-7', repo: 'nomuonji/site-a', repoPath: 'content/b7.mdx', slug: 'batch-7', title: 'Batch 7' }]
    }));
  } finally {
    globalThis.fetch = countingFetch;
  }

  const { default: mcp } = await import('../api/sites-mcp.js');
  assert.equal((await mcp.request('/sites-mcp', { method: 'POST' })).status, 401);
  assert.equal((await mcp.request('/sites-mcp/health')).status, 200);
  const call = async (method: string, params: object, bearer = 'test-only-token') => {
    const response = await mcp.request('/sites-mcp', { method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    assert.equal(response.status, 200);
    return (await response.json() as any).result;
  };
  const listing = await call('tools/list', {});
  assert.equal(listing.tools.length, 59);
  assert.ok(!listing.tools.some((tool: any) => tool.name === 'seo_editorial_candidate_review'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_agent_context'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_portfolio_policy_get'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_portfolio_policy_update'));
  const portfolioTool = listing.tools.find((tool: any) => tool.name === 'seo_portfolio_policy_update');
  assert.ok(portfolioTool?.inputSchema?.properties?.policy?.properties?.objective,
    'MCP must advertise the entire nested macro-policy shape');
  const portfolioSchema = portfolioTool.inputSchema.properties.policy;
  const incidentSchema = portfolioSchema.properties.constraints.properties.incidentGrowthIntake;
  assert.equal(incidentSchema.type, 'object');
  assert.equal(incidentSchema.propertyNames, undefined,
    'ChatGPT tool introspection should not require propertyNames JSON Schema');
  assert.deepEqual(Object.keys(incidentSchema.properties).sort(), [
    'content_quality','measurement_integrity','other','search_visibility','technical_integrity'
  ]);
  assert.equal(Array.isArray(portfolioSchema.properties.evaluation.properties.pilotWindowDays.items), false,
    'Do not emit draft-07 tuple items array in ChatGPT tool schema');
  assert.equal(Array.isArray(portfolioSchema.properties.evaluation.properties.reallocationWindowDays.items), false);

  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_portfolio_allocation_status'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_evaluator_list'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_evaluator_get'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'site_registry_resolve'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'cloudflare_worker_set_subdomain'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'cloudflare_worker_secret_recovery'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'cloudflare_worker_inherit_secrets'));


  assert.ok(listing.tools.some((tool: any) => tool.name === 'site_direction_get'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'site_direction_create'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'site_direction_list'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'site_direction_update'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_recovery_status'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_recovery_portfolio_update'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_recovery_site_update'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'cloudflare_pages_site_status'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'cloudflare_pages_set_preview_branch_exclusions'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'cloudflare_pages_deployment_logs'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'optimization_context'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'optimization_evaluation_context'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'site_query_opportunities'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_planning_digest_get'));
   assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_editorial_portfolio_receipt_get'));
   assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_editorial_recheck_hints_save'));
   assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_editorial_signed_public_observations_save'));
  assert.ok(!listing.tools.some((tool: any) => tool.name === 'site_metric_snapshot_save'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'site_metric_snapshot_list'));
  const createTaskTool = listing.tools.find((tool: any) => tool.name === 'seo_task_create');
  assert.ok(createTaskTool);
  assert.match(createTaskTool.description, /Non-null estimatedEffortUnits requires an explicit active allocationBucket/);
  assert.match(createTaskTool.description, /only if the active policy allows unallocated tasks/);
  assert.match(JSON.stringify(createTaskTool.inputSchema.properties.allocationBucket), /Required when estimatedEffortUnits is non-null/);
  assert.match(JSON.stringify(createTaskTool.inputSchema.properties.estimatedEffortUnits), /requires an explicit active allocationBucket/);
  assert.ok(!createTaskTool.inputSchema.required?.includes('allocationBucket'));
  assert.ok(!createTaskTool.inputSchema.required?.includes('estimatedEffortUnits'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_task_claim'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_task_heartbeat'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'seo_task_update'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'site_indexation_inventory_save'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'site_indexation_inspect'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'site_indexation_list'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'site_indexation_summary'));
  assert.ok(listing.tools.some((tool: any) => tool.name === 'site_indexation_snapshot_save'));
  firestorePointReads.length = 0;
  const agentPolicy = await call('tools/call', { name: 'seo_agent_context', arguments: { role: 'planner' } });
  assert.equal(firestorePointReads.length, 2, 'planner bootstrap must use exactly two point reads, no recovery-site scan or duplicated policy fetch');
  assert.ok(firestorePointReads.some(p => p.includes('seoRecoveryControls/')));
  assert.ok(firestorePointReads.some(p => p.includes('seoPortfolioPolicies/')));
  assert.equal(agentPolicy.structuredContent.recovery.sitesOmitted, true);
  assert.equal(agentPolicy.structuredContent.recovery.macroPolicyRevision, 1);
  assert.equal(agentPolicy.structuredContent.policyVersion, '1.34.6');
  assert.ok(agentPolicy.structuredContent.instructions.some((s:string)=>s.startsWith('For URL-specific work')&&s.includes(otherUrl.policy.note)));
  assert.ok(agentPolicy.structuredContent.instructions.some((s: string) => s.startsWith('CONTINUOUS IMPROVEMENT LOOP:')));
  assert.match(agentPolicy.structuredContent.acquisitionReview.requiredDiagnosis, /previous 28d/);
  assert.match(agentPolicy.structuredContent.acquisitionReview.scopeBoundary, /cannot own social/);
  assert.match(agentPolicy.structuredContent.runContract.acquisitionReview.launchGate, /Deployment verification/);
  assert.equal(agentPolicy.structuredContent.role, 'planner');
  assert.equal(agentPolicy.structuredContent.recovery.portfolio.incidentCategory, 'technical_integrity');
  assert.equal(agentPolicy.structuredContent.recovery.effectivePolicy.scope, 'policy_permitted_recovery_intake');
  const allowedBootstrap = agentPolicy.structuredContent;
  // The actual authenticated response has the same current versioned fields
  // as the canonical getters. Read the latter only here in the offline test,
  // proving the redundant initial requests can be omitted, not that an agent
  // can treat these as fresh for later decisions.
  assert.deepEqual(allowedBootstrap.macroPolicy.policy, (await seoPortfolioPolicyGet({})).policy);
  const allowedCanonical = await seoRecoveryStatus({});
  assert.deepEqual(allowedBootstrap.recovery.portfolio, allowedCanonical.portfolio);
  assert.deepEqual(allowedBootstrap.recovery.effectivePolicy, allowedCanonical.effectivePolicy);
  assert.equal(allowedBootstrap.recovery.effectivePolicy.growthFrozenByDefault, false);
  assert.deepEqual(allowedBootstrap.recovery.effectivePolicy.blockedTaskTypesUntilSiteClearance, []);
  assert.equal(allowedBootstrap.recovery.sites.length, 0);
  assert.match(allowedBootstrap.recovery.effectivePolicy.queueRule, /same-run seo_agent_context.macroPolicy.policy.*policy_get when required.*missing, inconsistent, changed or stale/);
  const allocationNow = await seoPortfolioAllocationStatus({});
  assert.equal(allocationNow.policyRevision, allowedBootstrap.macroPolicy.policy.revision);
  assert.equal(allocationNow.policyRevision, allowedBootstrap.recovery.macroPolicyRevision);
  assert.ok(!allowedBootstrap.runContract.start.includes('site_registry_list(status=active)'));
  assert.ok(!allowedBootstrap.runContract.start.includes('seo_planning_digest_list'));
  assert.match(allowedBootstrap.runContract.startupReadDiscipline.siteScope, /exact registered site.*site_registry_get.*seo_planning_digest_get.*portfolio selection/);

  // Temporarily vary only the in-memory Firestore double. Normal and
  // clearance-required bootstrap remain two reads each; the latter cannot
  // prove any selected site's current incident clearance from sites:[].
  const recoveryPath = root + 'seoRecoveryControls/organic-search';
  const policyPath = root + 'seoPortfolioPolicies/organic-search';
  const savedRecoveryDoc = docs.get(recoveryPath)!;
  const savedPolicyDoc = docs.get(policyPath)!;
  try {
    docs.set(recoveryPath, { ...savedRecoveryDoc, fields: { ...savedRecoveryDoc.fields, mode: field('normal') } });
    firestorePointReads.length = 0;
    const normalBoot = (await call('tools/call', { name: 'seo_agent_context', arguments: { role: 'planner' } })).structuredContent;
    assert.equal(firestorePointReads.length, 2);
    assert.equal(normalBoot.recovery.portfolio.mode, 'normal');
    assert.equal(normalBoot.recovery.effectivePolicy.scope, 'normal_task_acquisition');
    assert.deepEqual(normalBoot.recovery.effectivePolicy.blockedTaskTypesUntilSiteClearance, []);
    assert.equal(normalBoot.recovery.sitesOmitted, true);
    assert.equal(normalBoot.recovery.macroPolicyRevision, normalBoot.macroPolicy.policy.revision);
    assert.match(normalBoot.runContract.startupReadDiscipline.normalMode, /Do not scan all recovery sites/);
    docs.set(recoveryPath, savedRecoveryDoc);
    const clearancePolicy = structuredClone(savedPolicyDoc);
    clearancePolicy.fields.constraints.mapValue.fields.incidentGrowthIntake.mapValue.fields.technical_integrity = field('clearance_required');
    docs.set(policyPath, clearancePolicy);
    firestorePointReads.length = 0;
    const gatedBoot = (await call('tools/call', { name: 'seo_agent_context', arguments: { role: 'planner' } })).structuredContent;
    assert.equal(firestorePointReads.length, 2);
    assert.equal(gatedBoot.recovery.effectivePolicy.scope, 'policy_requires_clearance_for_growth_intake');
    assert.equal(gatedBoot.recovery.effectivePolicy.growthFrozenByDefault, true);
    assert.ok(gatedBoot.recovery.effectivePolicy.blockedTaskTypesUntilSiteClearance.length > 0);
    assert.equal(gatedBoot.recovery.sitesOmitted, true);
    assert.deepEqual(gatedBoot.recovery.sites, []);
    assert.match(gatedBoot.runContract.startupReadDiscipline.readRecoveryAgain, /active recovery clearance.*seo_recovery_status\(siteId\)/);
    firestorePointReads.length = 0;
    const siteGate = (await call('tools/call', { name: 'seo_recovery_status', arguments: { siteId: 'site-a' } })).structuredContent;
    assert.equal(firestorePointReads.length, 4, 'site clearance requires exact live site and recovery record plus current portfolio and policy');
    assert.ok(firestorePointReads.includes(root + 'sites/site-a'));
    assert.ok(firestorePointReads.includes(root + 'seoRecoverySites/site-a'));
    assert.ok(!firestorePointReads.includes(root.slice(0, -1) + '/seoRecoverySites'));
    assert.equal(siteGate.sites.length, 1);
    assert.notEqual(siteGate.sites[0].incidentId, siteGate.portfolio.incidentId, 'old clearance must not satisfy current incident');
  } finally {
    docs.set(recoveryPath, savedRecoveryDoc);
    docs.set(policyPath, savedPolicyDoc);
  }
  assert.ok(JSON.stringify(agentPolicy.structuredContent).includes('Never fetch GSC/GA4 directly'));
  assert.match(JSON.stringify(agentPolicy.structuredContent), /site-monitor/);
  assert.match(JSON.stringify(agentPolicy.structuredContent), /CURRENT GitHub default-branch HEAD/);
  assert.equal(agentPolicy.structuredContent.actor.canonicalRole, 'seo_manager');
  assert.equal(agentPolicy.structuredContent.actor.independentPlannerAgent, false);
  assert.equal(agentPolicy.structuredContent.macroPolicy.policy.revision, 1);
  assert.match(agentPolicy.structuredContent.runContract.successCondition, /active policy objective/);
  assert.match(agentPolicy.structuredContent.runContract.manual, /sites-operator-planner-manual.md$/);
  assert.equal(agentPolicy.structuredContent.runContract.defaultLegacyReadyInventoryTarget, 8);
  assert.equal(agentPolicy.structuredContent.macroPolicy.policy.risk.maxNewTasksPerRun, 5);
  assert.equal(agentPolicy.structuredContent.macroPolicy.policy.risk.maxNewTasksPerRepository, 3);
  assert.equal(agentPolicy.structuredContent.runContract.macroPolicy.source, 'seo_portfolio_policy_get');
  assert.deepEqual(agentPolicy.structuredContent.macroPolicy.policy.allocation.buckets.map((b: any) => b.targetPercent), [20,60,20]);
    assert.match(JSON.stringify(agentPolicy.structuredContent.recoveryGovernance), /recovery/i);
  assert.equal(agentPolicy.structuredContent.runContract.directionReview.mode, 'persistent_human_gate');
  assert.match(agentPolicy.structuredContent.runContract.directionReview.majorChangeGate, /No Worker task/);
  assert.match(JSON.stringify(agentPolicy.structuredContent.instructions), /discussion_required/);
  assert.match(JSON.stringify(agentPolicy.structuredContent.instructions), /do not deepen/i);
  assert.match(JSON.stringify(agentPolicy.structuredContent.instructions), /site_direction_create/);
  assert.match(JSON.stringify(agentPolicy.structuredContent.instructions), /directionId/);
  assert.match(JSON.stringify(agentPolicy.structuredContent.instructions), /6 distinct active managed sites/);
  assert.match(JSON.stringify(agentPolicy.structuredContent.instructions), /allocation.buckets/);
  assert.doesNotMatch(agentPolicy.structuredContent.runContract.successCondition, /GitHub create_issue/);
  assert.ok(JSON.stringify(agentPolicy.structuredContent).includes('relevant PRs/commits'));
  assert.match(JSON.stringify(agentPolicy.structuredContent), /cooldown/);
  assert.match(JSON.stringify(agentPolicy.structuredContent), /superseded/);
  assert.equal(agentPolicy.structuredContent.evaluationRegistry.registryVersion, '1.3.0');
  assert.match(agentPolicy.structuredContent.evaluationRegistry.scoring, /No composite SEO score/);
  const evaluatorList = await call('tools/call', { name: 'seo_evaluator_list', arguments: {} });
  assert.equal(evaluatorList.structuredContent.registryVersion, '1.3.0');
  assert.ok(evaluatorList.structuredContent.items.some((item: any) => item.id === 'content_incremental_value' && item.status === 'active'));
  assert.ok(evaluatorList.structuredContent.items.some((item: any) => item.id === 'scaled_content_operation_risk' && item.status === 'active' && item.version === '1.1.0'));
  assert.ok(evaluatorList.structuredContent.items.some((item: any) => item.id === 'database_indexation_quality' && item.status === 'active'));
  assert.ok(evaluatorList.structuredContent.items.some((item: any) => item.id === 'indexation_content_quality' && item.version === '1.0.0'));
  const contentAudit = await call('tools/call', { name: 'seo_evaluator_get', arguments: { id: 'indexation_content_quality' } });
  assert.match(contentAudit.structuredContent.evaluator.decisionRule, /crawled-but-not-indexed/);
  assert.match(JSON.stringify(contentAudit.structuredContent.evaluator.hardGates), /generic_rewrite_without_user_value/);
  assert.ok(contentAudit.structuredContent.evidence.some((source: any) => source.id === 'google_helpful_reliable_people_first'));
  assert.match(agentPolicy.structuredContent.contentQualityAudit.priority, /Macro Policy/);
  assert.ok(agentPolicy.structuredContent.instructions.some((instruction: string) => instruction.includes('CONTENT QUALITY AUDIT TASK')));
  const databaseIndexation = await call('tools/call', { name: 'seo_evaluator_get', arguments: { id: 'database_indexation_quality' } });
  assert.equal(databaseIndexation.structuredContent.evaluator.version, '1.0.0');
  assert.equal(databaseIndexation.structuredContent.evaluator.inference.confidence, 'high');
  assert.ok(databaseIndexation.structuredContent.evidence.some((source: any) => source.id === 'google_faceted_navigation_guidance'));
  assert.match(JSON.stringify(databaseIndexation.structuredContent), /indexable URL surface/i);
  const scaledRisk = await call('tools/call', { name: 'seo_evaluator_get', arguments: { id: 'scaled_content_operation_risk' } });
  assert.equal(scaledRisk.structuredContent.evaluator.version, '1.1.0');
  assert.equal(scaledRisk.structuredContent.evaluator.inference.confidence, 'medium_to_high');
  assert.ok(scaledRisk.structuredContent.evidence.some((source: any) => source.id === 'google_scaled_content_policy'));
  assert.match(JSON.stringify(scaledRisk.structuredContent), /does not assert which Google system caused/i);
  firestorePointReads.length = 0;
  const executorPolicy = await call('tools/call', { name: 'seo_agent_context', arguments: { role: 'executor' } });
  assert.equal(firestorePointReads.length, 2, 'worker bootstrap must use exactly two point reads, no recovery-site scan');
  assert.match(executorPolicy.structuredContent.runContract.manual, /sites-operator-worker-manual.md$/);
  assert.equal(executorPolicy.structuredContent.actor.canonicalRole, 'seo_worker');
  assert.equal(executorPolicy.structuredContent.executionGate.mode, 'recovery');
  assert.equal(executorPolicy.structuredContent.executionGate.inFlightPolicy, 'continue_existing_claims_and_delivery_handoffs');
  assert.equal('macroPolicy' in executorPolicy.structuredContent, false);
  assert.equal('recoveryGovernance' in executorPolicy.structuredContent, false);
  assert.equal('contentQualityAudit' in executorPolicy.structuredContent, false);
  assert.match(executorPolicy.structuredContent.contentQualityExecution.gate, /rewrite and recheck/);

  assert.match(executorPolicy.structuredContent.runContract.deliveryDefault, /\[CF-Pages-Skip\]/);
  assert.match(executorPolicy.structuredContent.runContract.deliveryDefault, /repository batch/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /Direct-Repo-Batch: v1/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /editorial_quality_check/);
  assert.equal(executorPolicy.structuredContent.policyVersion, '1.34.6');
  assert.ok(executorPolicy.structuredContent.instructions.some((s:string)=>s.startsWith('For already planned unregistered URL work')&&s.includes(otherUrl.policy.note)));
  assert.ok(executorPolicy.structuredContent.instructions.some((s: string) => s.startsWith('FINAL ARTIFACT CLEF COVERAGE:') && s.includes('unavailable is not passed')));
  assert.match(executorPolicy.structuredContent.runContract.deliveryDefault, /Central Keywords GitHub Actions/);
  assert.match(executorPolicy.structuredContent.runContract.deliveryDefault, /branch cleanup/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /state=push_pending/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /unreferenced GitHub Git commit/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /branch_ready/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /Transport selection depends only on callable capabilities/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /No other branch\/ref writes are allowed/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /Action-Branch-Handoff/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /delivery_branch_push_pending/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /Never switch paths after a specifically refused write/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /Central Actions validates/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /ci_failed/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /Task stays in_progress across push_pending, branch_ready and pr_open/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /ephemeral run/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /seo_task_claim/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /claimRunId/);
  assert.match(executorPolicy.structuredContent.runContract.claimModel, /temporary run lease/);
  const executorText = JSON.stringify(executorPolicy.structuredContent.instructions);
  assert.match(executorText, /SEO Worker MUST NEVER call site_article_save/);
  assert.match(executorText, /READ-ONLY article metadata/);
  assert.match(executorText, /PREFLIGHT BEFORE CLAIM/);
  assert.match(executorText, /create_blob\/create_tree\/create_commit/);
  assert.match(executorText, /safety-rejected tool action/);
  assert.match(executorText, /do not replay the same content through GitHub or any other API/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.runContract.start), /never site_article_save/);
  const workerManual = readFileSync(new URL('../docs/sites-operator-worker-manual.md', import.meta.url), 'utf8');
  assert.match(workerManual, /An SEO Worker must not call them/);
  assert.match(workerManual, /Do not call `site_article_save`/);
  assert.match(workerManual, /must not claim/);
  assert.doesNotMatch(workerManual, /then register only that target with `site_article_save`/);
  assert.match(JSON.stringify(executorPolicy.structuredContent.instructions), /expectedRevision/);
  const status = await call('tools/call', { name: 'remote_sites_status', arguments: {} });
  assert.equal(status.structuredContent.sourceOfTruth.articleBody, 'git_repository');
  const mapped = await call('tools/call', { name: 'site_registry_resolve', arguments: { localProjectId: 'local-project-a' } });
  assert.equal(mapped.structuredContent.site.id, 'site-a');

  // Verify compatibility with access tokens signed by the existing Keywords OAuth server.
  const body = Buffer.from(JSON.stringify({ kind: 'access', exp: Math.floor(Date.now() / 1000) + 300, clientId: 'smoke' })).toString('base64url');
  const signedAccess = `${body}.${createHmac('sha256', 'test-only-token').update(body).digest('base64url')}`;
  // The new receipt endpoint must be callable and perform exactly one Firestore read.
  firestorePointReads.length = 0;
  const portfolioReceipt = await call('tools/call', { name: 'seo_editorial_portfolio_receipt_get', arguments: {} }, signedAccess);
  assert.equal(firestorePointReads.length, 1, 'portfolio receipt endpoint must read only its single compact document');
  assert.equal(portfolioReceipt.structuredContent.status, 'unavailable');
  assert.equal(portfolioReceipt.structuredContent.reason, 'receipt_not_found');

  const oauthStatus = await call('tools/call', { name: 'remote_sites_status', arguments: {} }, signedAccess);
  assert.equal(oauthStatus.structuredContent.serverVersion, '0.28.0');
  assert.equal(oauthStatus.structuredContent.evaluationRegistry.version, '1.3.0');

  // Neither common credential identifies a Manager. Keep the writer absent
  // even when a completed but unrelated Task targets the same public URL.
  const currentUrl = 'https://example.com/editorial-guard';
  const observedAt = new Date().toISOString();
  const digestKey = `${root}seoPlanningDigests/site-a`;
  const completedTaskKey = `${root}seoTasks/unrelated-completed-editorial-guard`;
  const completedFixture = { name: completedTaskKey, fields: {
    siteId: field('site-a'), repo: field('nomuonji/site-a'), targetUrls: field([currentUrl]),
    status: field('completed'), taskType: field('schema_expansion')
  }};
  docs.set(completedTaskKey, completedFixture);
  const candidate = { url: currentUrl, observedAt, excerptSha: 'c'.repeat(64), valueRisk: .8, claimRisk: .3 };
  const digestFixture = { name: digestKey, updateTime: 'editorial-guard', fields: {
    siteId: field('site-a'), repository: field('nomuonji/site-a'), productionUrl: field('https://example.com'),
    siteMetrics: field({ current7: { clicks: 11 } }),
    editorialTriage: field({ status: 'sampled', capturedAt: observedAt, queue: [candidate] }),
    editorialReviewFeedback: field([{ reason: 'synthetic private marker', sourcePath: 'synthetic/private.md' }])
  }};
  docs.set(digestKey, digestFixture);
  const requestReview = async (bearer: string) => mcp.request('/sites-mcp', {
    method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: {
      name: 'seo_editorial_candidate_review', arguments: {
        siteId: 'site-a', url: currentUrl, outcome: 'task_created', taskId: 'unrelated-completed-editorial-guard',
        fullSha: 'd'.repeat(64), excerptSha: candidate.excerptSha, sourceSha: 'e'.repeat(40),
        sourcePath: 'fixture.md', reason: 'Synthetic unrelated task, not evidence of this exact observation.'
      }
    }})
  });
  const beforeReviewReads = firestorePointReads.length;
  for (const bearer of ['test-only-token', signedAccess]) {
    const rejected = await requestReview(bearer);
    assert.equal(rejected.status, 200);
    const rejection: any = await rejected.json();
    assert.ok(rejection.error || rejection.result?.isError, 'the review writer must not be reachable with a shared credential');
  }
  assert.equal((await requestReview('invalid-test-token')).status, 401);
  assert.equal(firestorePointReads.length, beforeReviewReads, 'a rejected review must not look up a digest or a Task');
  assert.deepEqual(docs.get(digestKey), digestFixture);
  assert.deepEqual(docs.get(completedTaskKey), completedFixture);
  const digestRead = await call('tools/call', { name: 'seo_planning_digest_get', arguments: { siteId: 'site-a' } }, signedAccess);
  assert.equal(digestRead.structuredContent.editorialReviewFeedback, undefined);
  assert.equal(JSON.stringify(digestRead).includes('synthetic private marker'), false);
  assert.deepEqual(digestRead.structuredContent.editorialTriage.queue, [candidate], 'an unrelated Task does not dispose of the candidate');
  assert.equal(digestRead.structuredContent.siteMetrics.current7.clicks, 11);
  docs.delete(digestKey);
  docs.delete(completedTaskKey);

  // An incapable Grok Git connector must not produce an hourly stream of
  // identical preflight history writes that churns Task revisions.
  const preflightTask = await seoTaskCreate({
    id: 'seo-preflight-dedupe-01',
    siteId: 'site-a',
    repo: 'nomuonji/site-a',
    targetUrls: ['https://example.com/git-preflight'],
    taskType: 'technical',
    title: 'Test Git preflight idempotence',
    rationale: 'Synthetic in-memory fixture for duplicate capability logs.',
    evidence: ['No production source changes are performed.'],
    dedupeKey: 'site-a:technical:git-preflight-dedupe',
    createdBy: 'site-operations-smoke'
  });
  const firstPreflight = await seoTaskUpdate({
    id: preflightTask.id, expectedRevision: preflightTask.revision,
    appendHistory: {
      actor: 'grok_seo_worker', event: 'preflight_git_objects_unavailable',
      detail: 'Grok Git object create_blob/create_tree/create_commit unavailable.'
    }
  });
  const secondPreflight = await seoTaskUpdate({
    id: preflightTask.id, expectedRevision: firstPreflight.revision,
    appendHistory: {
      actor: 'grok_seo_worker', event: 'preflight_git_objects_unavailable',
      detail: 'Same missing tools observed on another run; no new evidence.'
    }
  });
  assert.equal(secondPreflight.revision, firstPreflight.revision,
    'Repeated capability-only report must not change Task revision');
  assert.equal(secondPreflight.history.length, firstPreflight.history.length,
    'Repeated capability-only report must not append history');
  assert.equal(secondPreflight.status, 'ready');
  const changedPreflight = await seoTaskUpdate({
    id: preflightTask.id, expectedRevision: secondPreflight.revision,
    status: 'proposed',
    appendHistory: {
      actor: 'grok_seo_worker', event: 'preflight_git_objects_unavailable',
      detail: 'Capability gap plus legitimate queue deferral change.'
    }
  });
  assert.equal(changedPreflight.status, 'proposed');
  assert.equal(changedPreflight.revision, firstPreflight.revision + 1,
    'Real state transition must not be suppressed by duplicate-history guard');


  // Repeated genuine failed-publication probes may renew the identical
  // receipt after 48h without rereading all late article registry candidates.
  // Every genuine state/detail/ordinary metadata change still reconciles.
  const oldChecked=new Date(Date.now()-49*60*60*1000).toISOString();
  const oldCompleted=new Date(Date.now()-72*60*60*1000).toISOString();
  const releaseAt=new Date(Date.now()-60*60*60*1000).toISOString().replace(/Z$/,'000000Z');
  const failedUrl='https://example.com/article-a';
  const failedOrigin='https://example.com/';
  const acceptance=[{url:failedUrl,containsText:'Original literal',internalLinks:[]}];
  const {runId:_unused,...failedSeed}=verifiedTask;
  function seedLiteralFailure(id:string,changed:Record<string,unknown>={}){
    const t={...failedSeed,id,revision:1,status:'completed',completedAt:oldCompleted,executionClaim:null,
      articleIds:[],targetUrls:[failedUrl],acceptanceChecks:acceptance,history:[],...changed};
    const scope=createHash('sha256').update(JSON.stringify([t.id,t.siteId,t.repo,t.resultCommitSha,t.completedAt,failedOrigin,failedUrl,
      acceptance.map(c=>[c.url,c.containsText,c.internalLinks])])).digest('hex');
    const verification={status:'failed',checkedAt:oldChecked,productionUrl:failedOrigin,deployedCommitSha:t.resultCommitSha,
      detail:'public_acceptance_text_missing; pagesDeployment=11111111-1111-4111-8111-111111111111; deployedAt='+releaseAt+'; scope='+scope,
      ...((changed.deploymentVerification??{}) as Record<string,unknown>)};
    const stored={...t,deploymentVerification:verification};
    docs.set(root+'seoTasks/'+id,{name:root+'seoTasks/'+id,fields:Object.fromEntries(Object.entries(stored).map(([k,v])=>[k,field(v)])),updateTime:'seed-renewal-'+id});
    return stored;
  }
  const bound=seedLiteralFailure('seo-literal-refresh-valid');
  const updateAt=new Date().toISOString();
  const updateReceipt={...bound.deploymentVerification,checkedAt:updateAt};
  let articleReadBefore=articleRegistryQueries;
  const refreshed=await seoTaskUpdate({id:bound.id,expectedRevision:bound.revision,deploymentVerification:updateReceipt});
  assert.equal(articleRegistryQueries,articleReadBefore,'identical completed failed timestamp-only renewal has no article registry query');
  assert.equal(refreshed.revision,2);
  assert.equal(refreshed.deploymentVerification.status,'failed');
  assert.equal(refreshed.deploymentVerification.checkedAt,updateAt);
  assert.equal(refreshed.deploymentVerification.detail,bound.deploymentVerification.detail);
  assert.deepEqual(refreshed.articleIds,[]);
  assert.deepEqual(refreshed.acceptanceChecks,bound.acceptanceChecks);
  assert.deepEqual(refreshed.targetUrls,bound.targetUrls);
  assert.deepEqual(refreshed.gitOperationCheckpoint,bound.gitOperationCheckpoint);
  assert.deepEqual(refreshed.deliveryHandoff,bound.deliveryHandoff);
  assert.equal(refreshed.executionClaim,null);
  await assert.rejects(seoTaskUpdate({id:bound.id,expectedRevision:1,deploymentVerification:updateReceipt}),/Revision conflict/);
  assert.equal(articleRegistryQueries,articleReadBefore);
  // Registry gained the target already; an actual success must still link it.
  const recovered=await seoTaskUpdate({id:bound.id,expectedRevision:refreshed.revision,deploymentVerification:{status:'verified',
    checkedAt:new Date().toISOString(),productionUrl:failedOrigin,deployedCommitSha:bound.resultCommitSha,detail:'public page passed; deployment='+bound.resultCommitSha}});
  assert.equal(articleRegistryQueries,articleReadBefore+1);
  assert.deepEqual(recovered.articleIds,['article-a']);
  assert.equal(recovered.deploymentVerification.status,'verified');
  for(const [name,overrides,mutate,extra] of [
    ['unbound',{deploymentVerification:{detail:'public_acceptance_text_missing'}},(v:any)=>v,{}],
    ['new-detail',{},(v:any)=>({...v,detail:'different actual failure'}),{}],
    ['early',{},(v:any)=>({...v,checkedAt:new Date(Date.parse(oldChecked)+60*60*1000).toISOString()}),{}],
    ['metadata',{},(v:any)=>v,{executionSummary:'ordinary real metadata'}],
    ['scope-change',{acceptanceChecks:[{...acceptance[0],containsText:'Changed literal'}]},(v:any)=>v,{}],
  ] as const) {
    const prior=seedLiteralFailure('seo-literal-refresh-'+name,overrides);
    articleReadBefore=articleRegistryQueries;
    const ordinary=await seoTaskUpdate({id:prior.id,expectedRevision:prior.revision,
      deploymentVerification:mutate({...prior.deploymentVerification,checkedAt:new Date().toISOString()}),...extra});
    assert.equal(articleRegistryQueries,articleReadBefore+1,name+' retains ordinary article registry reconciliation');
    assert.equal(ordinary.revision,2);
    assert.deepEqual(ordinary.articleIds,['article-a']);
  }
  console.log('Publication failed receipt heartbeat: same immutable scope and >=48h only, exact revision and audit path; 0 registry query vs 1 ordinary, real recovery links late article.');
  // The implemented-change guard must not scan the site's historical events,
  // or miss an exact pending blocker hidden beyond the old site-wide cap.
  const guardSite='event-guard-fixture';
  const guardArticle='event-guard-article';
  const guardSitePath=root+'sites/'+guardSite;
  const guardArticlePath=root+'articles/'+guardArticle;
  const guardSiteSource=docs.get(root+'sites/site-a');
  const guardArticleSource=docs.get(root+'articles/article-a');
  docs.set(guardSitePath,{...guardSiteSource,name:guardSitePath,fields:{...guardSiteSource.fields,id:field(guardSite)}});
  docs.set(guardArticlePath,{...guardArticleSource,name:guardArticlePath,fields:{...guardArticleSource.fields,id:field(guardArticle),siteId:field(guardSite)}});
  const guardRow=(id:string,overrides:Record<string,unknown>={})=>{
    const name=root+'optimizationEvents/'+id;
    const data:Record<string,unknown>={id,siteId:guardSite,articleId:guardArticle,phase:'implemented',result:'pending',...overrides};
    for(const key of Object.keys(data))if(data[key]===undefined)delete data[key];
    docs.set(name,{name,fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,field(v)])),updateTime:'guard-seed-'+id});
  };
  const guardDelete=(id:string)=>docs.delete(root+'optimizationEvents/'+id);
  const guardInput={siteId:guardSite,articleId:guardArticle,observation:'Guard fixture.',diagnosis:'Guard fixture.',hypothesis:'Guard fixture.',
    actionType:'title_snippet' as const,baselinePeriod:{start:'2026-08-18',end:'2026-08-31'}};
  for(let i=0;i<500;i++)guardRow('guard-unrelated-history-'+i,{articleId:'other-article'});
  for(const [id,overrides] of Object.entries({
    missingArticle:{articleId:undefined},nullArticle:{articleId:null},aliasArticle:{articleId:'EVENT-GUARD-ARTICLE'},
    missingPhase:{phase:undefined},nullPhase:{phase:null},aliasPhase:{phase:'IMPLEMENTED'},nonStringPhase:{phase:1},
    missingResult:{result:undefined},nullResult:{result:null},aliasResult:{result:'PENDING'},evaluated:{phase:'evaluated'},foreignSite:{siteId:'foreign-site'}
  }))guardRow('guard-legacy-'+id,overrides);
  let guardReadBefore=optimizationEventDocumentsRead;
  await optimizationEventCreate({...guardInput,id:'guard-first',phase:'implemented'});
  assert.equal(optimizationEventDocumentsRead-guardReadBefore,0,'guard reads no unrelated history or nonmatching legacy fields');
  guardReadBefore=optimizationEventDocumentsRead;
  await assert.rejects(optimizationEventCreate({...guardInput,id:'guard-second',phase:'implemented'}),/unevaluated optimization \(guard-first\)/);
  assert.equal(optimizationEventDocumentsRead-guardReadBefore,1,'guard finds the pending event beyond the old 500-row site cap');
  await optimizationEventCreate({...guardInput,id:'guard-proposed',phase:'proposed'});
  guardReadBefore=optimizationEventDocumentsRead;
  await assert.rejects(optimizationEventUpdate({id:'guard-proposed',expectedRevision:1,phase:'implemented'}),/unevaluated optimization \(guard-first\)/);
  assert.equal(optimizationEventDocumentsRead-guardReadBefore,1,'update shares the same exact guard');
  guardDelete('guard-first');
  // A missing legacy payload id falls back to the physical document name.
  guardRow('guard-missing-id',{id:undefined});
  await assert.rejects(optimizationEventUpdate({id:'guard-proposed',expectedRevision:1,phase:'implemented'}),/unevaluated optimization \(guard-missing-id\)/);
  guardDelete('guard-missing-id');
  // A null or conflicting stored ID must never authorize another change.
  for(const [id,storedId] of [['guard-null-id',null],['guard-conflicting-id','guard-proposed']] as const){
    guardRow(id,{id:storedId});
    await assert.rejects(optimizationEventUpdate({id:'guard-proposed',expectedRevision:1,phase:'implemented'}),/stored ID does not match/);
    guardDelete(id);
  }
  const proposedDoc=docs.get(root+'optimizationEvents/guard-proposed');
  docs.set(proposedDoc.name,{...proposedDoc,fields:{...proposedDoc.fields,id:field('different-physical-identity')}});
  await assert.rejects(optimizationEventUpdate({id:'guard-proposed',expectedRevision:1,phase:'implemented'}),/stored ID does not match/);
  docs.set(proposedDoc.name,proposedDoc);
  const guardUpdated=await optimizationEventUpdate({id:'guard-proposed',expectedRevision:1,phase:'implemented'});
  assert.equal(guardUpdated.phase,'implemented');
  guardDelete('guard-proposed');
  await optimizationEventCreate({...guardInput,id:'guard-cap-target',phase:'proposed'});
  for(let i=0;i<500;i++)guardRow('guard-cap-conflict-'+i);
  guardReadBefore=optimizationEventDocumentsRead;
  await assert.rejects(optimizationEventUpdate({id:'guard-cap-target',expectedRevision:1,phase:'implemented'}),/unevaluated optimization/);
  assert.equal(optimizationEventDocumentsRead-guardReadBefore,500,'saturated matching result remains blocked');
  for(let i=0;i<500;i++)guardDelete('guard-cap-conflict-'+i);
  // Verify malformed, truncated, wrong-scope and duplicate physical responses
  // cannot be interpreted as zero matches by the generic query helper.
  guardRow('guard-response-row');
  const responseDoc=docs.get(root+'optimizationEvents/guard-response-row');
  guardDelete('guard-response-row');
  const readTime='2026-12-30T04:45:00.000Z';
  const goodRow={document:responseDoc,readTime};
  for(const [index,wire] of [
    [{readTime}],
    [{readTime,skippedResults:0}],
    [{readTime,done:true}],
    [{readTime},{done:true}],
    [{readTime,skippedResults:0},{readTime,done:true,skippedResults:0}]
  ].entries()){
    optimizationEventResponseOverride=wire;
    const id='guard-empty-response-'+index;
    assert.equal((await optimizationEventCreate({...guardInput,id,phase:'implemented'})).phase,'implemented');
    guardDelete(id);
  }
  for(const wire of [
    [goodRow,{done:true}],
    [goodRow,{readTime}],
    [goodRow,{readTime,done:true,skippedResults:0}],
    [{readTime},goodRow,{done:true}]
  ]){
    optimizationEventResponseOverride=wire;
    await assert.rejects(optimizationEventUpdate({id:'guard-cap-target',expectedRevision:1,phase:'implemented'}),/unevaluated optimization \(guard-response-row\)/);
  }
  for(const [wire,reason] of [
    [{},/Invalid pending optimization query response/],
    [[],/Invalid pending optimization query response/],
    [[{readTime:'invalid'}],/Invalid pending optimization query response/],
    [[{readTime,done:false}],/Invalid pending optimization query response/],
    [[{document:null,readTime}],/Invalid pending optimization query response/],
    [[{document:responseDoc,readTime,done:false}],/Invalid pending optimization query response/],
    [[{done:true}],/Invalid pending optimization query response/],
    [[{readTime,done:true},goodRow],/Invalid pending optimization query response/],
    [[goodRow,{done:true},{readTime}],/Invalid pending optimization query response/],
    [[{readTime,skippedResults:1}],/Invalid pending optimization query response/],
    [[goodRow,{done:true,skippedResults:1}],/Invalid pending optimization query response/],
    [[goodRow,{readTime,explainMetrics:{}}],/Invalid pending optimization query response/],
    [[{document:{...responseDoc,name:root+'wrongCollection/guard-response-row'},readTime}],/Invalid optimization event document identity/],
    [[{document:{...responseDoc,fields:{...responseDoc.fields,articleId:field('not-target')}},readTime}],/Invalid pending optimization query match/],
    [[goodRow,goodRow],/Duplicate optimization event document identity/]
  ] as const){
    optimizationEventResponseOverride=wire;
    await assert.rejects(optimizationEventUpdate({id:'guard-cap-target',expectedRevision:1,phase:'implemented'}),reason);
  }
  optimizationEventResponseOverride=undefined;

  // Exact server-side event filters must retain legacy strict matching and presentation order.
  const eventSite='event-list-fixture';
  const eventSitePath=root+'sites/'+eventSite;
  const originalSite=docs.get(root+'sites/site-a');
  docs.set(eventSitePath,{...originalSite,name:eventSitePath,fields:{...originalSite.fields,id:field(eventSite)}});
  const seedEvent=(id:string,fields:Record<string,unknown>)=>{
    const name=root+'optimizationEvents/'+id;
    docs.set(name,{ name, fields:Object.fromEntries(Object.entries({id,siteId:eventSite,...fields}).map(([k,v])=>[k,field(v)])),updateTime:'seed-'+id });
  };
  const validEvent={articleId:'article-exact',phase:'proposed',result:'pending',updatedAt:'2099-01-01T00:00:00.000Z'};
  for(let i=0;i<988;i++) seedEvent('event-unrelated-'+i,{...validEvent,...(i%3===0?{articleId:'other-article'}:i%3===1?{phase:'implemented'}:{result:'inconclusive'}),updatedAt:'2026-01-01T00:00:00.000Z'});
  seedEvent('event-tie-a',validEvent);
  seedEvent('event-tie-b',validEvent);
  seedEvent('event-old',{...validEvent,updatedAt:'2027-01-01T00:00:00.000Z'});
  for(const [id,invalid] of Object.entries({missingArticle:{articleId:undefined},nullArticle:{articleId:null},emptyArticle:{articleId:''},aliasPhase:{phase:'PROPOSED'},missingPhase:{phase:undefined},missingResult:{result:undefined},nullResult:{result:null},aliasResult:{result:'PENDING'}})){
    const legacy:Record<string,unknown>={...validEvent,...invalid,updatedAt:'2028-01-01T00:00:00.000Z'};
    for(const key of Object.keys(legacy))if(legacy[key]===undefined)delete legacy[key];
    seedEvent('event-legacy-'+id,legacy);
  }
  const eventArgs={siteId:eventSite,articleId:'article-exact',phase:'proposed',result:'pending',limit:2} as const;
  let readBefore=optimizationEventDocumentsRead;
  const exactEvents=await optimizationEventList(eventArgs);
  assert.deepEqual(exactEvents.items.map(x=>x.id),['event-tie-a','event-tie-b']);
  assert.equal(optimizationEventDocumentsRead-readBefore,3,'read only equalities-matching rows (not site 999); retain local latest order/limit');
  const noResult=await optimizationEventList({siteId:eventSite,articleId:'article-exact',phase:'proposed',limit:100});
  assert.ok(noResult.items.some(x=>x.id==='event-legacy-missingResult'));
  assert.ok(noResult.items.some(x=>x.id==='event-legacy-nullResult'));
  readBefore=optimizationEventDocumentsRead;
  const noFilter=await optimizationEventList({siteId:eventSite,limit:3});
  assert.deepEqual(noFilter.items.map(x=>x.id),['event-tie-a','event-tie-b','event-legacy-missingArticle']);
  assert.equal(optimizationEventDocumentsRead-readBefore,999,'no-filter site feed unchanged');
  seedEvent('event-1000th-unrelated',{...validEvent,articleId:'other-article'});
  seedEvent('event-hidden-exact',{...validEvent,updatedAt:'2100-01-01T00:00:00.000Z'});
  readBefore=optimizationEventDocumentsRead;
  assert.deepEqual((await optimizationEventList(eventArgs)).items.map(x=>x.id),['event-hidden-exact','event-tie-a']);
  assert.equal(optimizationEventDocumentsRead-readBefore,4,'find legitimate matching row beyond prior site cap without broadening filters');
  for(let i=0;i<996;i++)seedEvent('event-exact-cap-'+i,validEvent);
  readBefore=optimizationEventDocumentsRead;
  await assert.rejects(optimizationEventList(eventArgs),/filtered query exceeds 999 matches/);
  assert.equal(optimizationEventDocumentsRead-readBefore,1000,'exact cap fails closed');
  rejectOptimizationEventQuery=true;
  const guardQueryBefore=optimizationEventQueryCount;
  await assert.rejects(optimizationEventUpdate({id:'guard-cap-target',expectedRevision:1,phase:'implemented'}),/Firestore request failed \(429\)/);
  assert.equal(optimizationEventQueryCount-guardQueryBefore,1,'guard propagates daily quota without retry or write');
  assert.equal(decodeField(docs.get(root+'optimizationEvents/guard-cap-target').fields.phase),'proposed');
  assert.equal(Number(decodeField(docs.get(root+'optimizationEvents/guard-cap-target').fields.revision)),1);
  for(const name of [...docs.keys()])if(name.startsWith(root+'optimizationEvents/guard-'))docs.delete(name);
  docs.delete(guardSitePath);docs.delete(guardArticlePath);
  console.log('Optimization guard: exact conflict, legacy IDs and strict fields, cap and quota fail-closed.');
  const eventCallsBefore=optimizationEventQueryCount;
  await assert.rejects(optimizationEventList(eventArgs),/Firestore request failed \(429\)/);
  assert.equal(optimizationEventQueryCount-eventCallsBefore,0,'existing quota circuit stops the subsequent list without another query');
  console.log('Optimization Event list: exact server filters, legacy compatibility, cap and quota behavior verified.');
  console.log('site operations smoke passed: evaluator provenance, run leases, structured centralized delivery handoff, controller-owned completion, separate deployment verification, dedupe, normalized site/article identities, optimization cooldown and updated MCP contract');
} finally {
  globalThis.fetch = originalFetch;
}
