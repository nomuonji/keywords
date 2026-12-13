import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seoDeliveryMergePayload } from '../packages/commands/src/seo-delivery-merge.js';
import { transientDeliveryError, retryMergeability, cleanupSweepLimit, firestoreRateLimited, reportFirestoreQuota, recoverySweepCandidates, recoveryAttemptBudget, centralTargetVerifierRetry } from './seo-delivery-throughput.js';
import { preparedHandoffRequired, preparedRefBaseError, preparedRefHandoffPreflight, preparedRefHandoffScopeError, verifiedBranchHandoffPreflight, BRANCH_HANDOFF_MARKER, selectSeoGitTransport, verifiedBranchMainDriftIsNonInterfering, verifiedCorrectiveMainNetDiff, verifiedDisjointCorrectiveDrift, verifiedOwnedContentMainDrift, verifiedTargetVerifierRetryReceipt, verifiedTargetVerifierCorrectiveDrift, CORRECTIVE_MAIN_MERGE_MARKER, correctiveConflictReceipt, isCorrectiveMainMerge, verifiedCorrectiveMainMerge, verifiedCorrectiveReleaseDrift, ownedDisjointSourceScope, ownedContentReleaseIdentity, acceptanceContract, deliveryBuildReceipt, gitOperationPathsError } from './seo-prepared-ref-handoff-gate.js';
import type { SeoTaskRecord, SiteRecord } from '../packages/db/src/site-operations-schema.js';

import { recoverablePreparedSubjectError, recordedPreparedSubjectProbe } from './seo-prepared-ref-handoff-gate.js';

const sample={id:'task-123',title:'[CF-Pages-Skip] Fix real content',siteId:'wiki-shikaku-wiki'};
for(const method of ['squash','merge'] as const){
  const payload=seoDeliveryMergePayload(sample,'abc123',method);
  assert.equal(payload.sha,'abc123');
  assert.equal(payload.merge_method,method);
  assert.match(payload.commit_title,/Fix real content/);
  assert.equal(payload.commit_message.includes('task-123'),true);
  assert.equal(JSON.stringify(payload).includes('[CF-Pages-Skip]'),false);
}
assert.throws(()=>seoDeliveryMergePayload(sample,'abc123','rebase'),/requires a merge\/squash method/);
console.log('seo-delivery merge smoke passed: explicit skip-free main commit, traceable task, rebase fails closed');

 
// These tests cover authorization boundaries, not merely an implementation copy.
// The initial rollout is disabled without an explicit post-review cutoff.
const rollout = '2026-10-13T06:00:00.000Z';
const task = {
  id: 'fresh-task-01', siteId: 'site-a', repo: 'nomuonji/site-a',
  createdAt: '2026-10-13T06:01:00.000Z', status: 'in_progress',
  executionClaim: { actor: 'chatgpt_seo_worker', runId: 'new-claim-01' },
  deliveryHandoff: {
    state: 'push_pending', branch: 'seo/fresh-task-01',
    baseSha: 'b'.repeat(40), headSha: 'c'.repeat(40),
    validationSummary: 'Action-Ref-Handoff: v1\nChecked content change',
    lastError: ''
  },
  history: []
} as unknown as SeoTaskRecord;
const sites = [{id:'site-a',status:'active',repository:'nomuonji/site-a'}] as SiteRecord[];
const preflight = (t: SeoTaskRecord = task, enabled = '1', since = rollout, registry = sites) =>
  preparedRefHandoffPreflight(t, registry, enabled, since);
assert.equal(preflight(), null);
const receiptFixture = {
  ...task, gitOperationCheckpointRequired: true
} as SeoTaskRecord;
assert.match(preflight(receiptFixture)!, /checkpoint/, 'new work must have a matching operation receipt');
const checkedFixture = {
  ...receiptFixture,
  gitOperationCheckpoint: {
    phase: 'handed_off', runId: 'new-claim-01', transport: 'prepared',
    branch: 'seo/fresh-task-01', baseSha: 'b'.repeat(40), headSha: 'c'.repeat(40),
    paths: ['src/content/article.md'], detail: 'Git readback fixture',
    updatedAt: '2026-10-18T00:00:00.000Z'
  }
} as SeoTaskRecord;
assert.equal(preflight(checkedFixture), null);
assert.equal(gitOperationPathsError(checkedFixture, ['src/content/article.md']), null);
assert.match(gitOperationPathsError(checkedFixture, ['src/content/unexpected.md'])!, /differ/);
assert.match(preflight({
  ...checkedFixture,
  gitOperationCheckpoint: { ...checkedFixture.gitOperationCheckpoint!, phase: 'handoff_intent' }
})!, /checkpoint/, 'interrupted handoff may not enter central delivery');

assert.equal(preparedHandoffRequired(task), true);
assert.equal(preparedHandoffRequired({createdAt:'2026-10-13T05:49:59.999Z'}), false);
assert.equal(preparedHandoffRequired({createdAt:'2026-10-13T05:50:00.000Z'}), true);
assert.equal(preparedHandoffRequired({createdAt:'not-a-date'}), true);
assert.match(preflight({ ...task, createdAt: '2026-10-13T05:49:59.999Z' }, '1', '2026-01-01T00:00:00.000Z')!, /predates/);
// Only an existing task branch with a recorded CI failure may accept an
// exact-parent corrective commit. Initial refs must be rooted at current main.
const base='b'.repeat(40), advancedMain='d'.repeat(40);
assert.equal(preparedRefBaseError(task,null,base,base),null);
assert.match(preparedRefBaseError(task,null,advancedMain,base)!,/advanced/);
assert.match(preparedRefBaseError(task,base,advancedMain,base)!,/recorded failed implementation or delivery/);
assert.equal(preparedRefBaseError({...task,history:[{event:'delivery_failed',actor:'seo_delivery_controller',detail:'PR CI failed',at:'2026-10-13T07:00:00Z'}]},base,advancedMain,base),null);
assert.equal(preparedRefBaseError({...task,history:[{event:'implementation_blocked',actor:'seo_worker',detail:'truncated legacy branch',at:'2026-10-13T07:00:00Z'}]},base,advancedMain,base),null);

// Recovery is permitted only for a new corrective prepared-commit receipt
// AFTER a failure, with final net diff from live main and no refusal.
const incident = {event:'delivery_failed',actor:'seo_delivery_controller',detail:'Invalid provenance',at:'2026-10-13T07:00:00Z'};
const correction = {event:'delivery_push_pending',actor:'seo_worker',detail:'Verified corrective one-parent commit',at:'2026-10-13T07:10:00Z'};
const repairTask = {...task,history:[incident,correction],deliveryHandoff:{...task.deliveryHandoff,state:'pr_open'}} as SeoTaskRecord;
const mainSha='a'.repeat(40);
const net={status:'ahead',ahead_by:4,behind_by:0,merge_base_commit:{sha:mainSha},files:[{filename:'src/data/tools.json'}]};
assert.equal(verifiedCorrectiveMainNetDiff(repairTask, mainSha, net),true);
const branchCorrection = {...correction,event:'delivery_branch_push_pending',actor:'chatgpt_seo_worker'};
const reconciledCorrection = {event:'delivery_push_reconciled',actor:'seo_delivery_controller',detail:`Exact remote HEAD matched write-ahead checkpoint; promoted push_pending -> branch_ready for ${repairTask.deliveryHandoff!.branch}@${repairTask.deliveryHandoff!.headSha}.`,at:'2026-10-13T07:11:00Z'};
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident,branchCorrection,reconciledCorrection]},mainSha,net),true);
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident,branchCorrection]},mainSha,net),false);
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident,branchCorrection,{...reconciledCorrection,detail:'different HEAD'}]},mainSha,net),false);
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident,branchCorrection,{...reconciledCorrection,actor:'seo_worker'}]},mainSha,net),false);
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident,reconciledCorrection,branchCorrection]},mainSha,net),false);
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident,branchCorrection,reconciledCorrection]},mainSha,{...net,behind_by:1}),false);

const natureDelta = {...net, ahead_by:7, files:[{filename:'src/data/jobs/nature.json'}]};
const flightDelta = {...net, ahead_by:1, files:[{filename:'src/data/jobs/aerospace.json'}]};
assert.equal(verifiedDisjointCorrectiveDrift(repairTask,mainSha,natureDelta,flightDelta),true);
assert.equal(verifiedDisjointCorrectiveDrift(repairTask,mainSha,natureDelta,{...flightDelta,files:[{filename:'src/data/jobs/nature.json'}]}),false);
assert.equal(verifiedDisjointCorrectiveDrift(repairTask,mainSha,natureDelta,{...flightDelta,files:[{filename:'package.json'}]}),false);
assert.equal(verifiedDisjointCorrectiveDrift(repairTask,mainSha,natureDelta,{...flightDelta,behind_by:1}),false);
assert.equal(verifiedDisjointCorrectiveDrift(repairTask,mainSha,natureDelta,{...flightDelta,merge_base_commit:{sha:base}}),false);
assert.equal(verifiedDisjointCorrectiveDrift({...repairTask,history:[incident]} as SeoTaskRecord,mainSha,natureDelta,flightDelta),false);
assert.equal(verifiedDisjointCorrectiveDrift({...repairTask,history:[incident,correction,{event:'authorization_denied',actor:'seo_worker',detail:'denied',at:'2026-10-13T08:00:00Z'}]} as SeoTaskRecord,mainSha,natureDelta,flightDelta),false);

const runnerFailure = {event:'delivery_failed',actor:'seo_delivery_controller',detail:'Central site CI: docker failed EACCES',at:'2026-10-13T07:20:00Z'};
const runnerRetry = {event:'central_ci_checkout_permission_retry',actor:'seo_delivery_controller',detail:'same PR/head only',at:'2026-10-13T07:30:00Z'};
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident,correction,runnerFailure]},mainSha,net),false);
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident,correction,runnerFailure,runnerRetry]},mainSha,net),true);
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident,correction,runnerRetry,runnerFailure]},mainSha,net),false);
const locklessRetry = {event:'central_ci_lockless_npm_retry',actor:'seo_delivery_controller',detail:'same exact HEAD after npm install runner support',at:'2026-10-13T08:10:00Z'};
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident,correction,runnerFailure,locklessRetry]},mainSha,net),true);
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident,correction,locklessRetry,runnerFailure]},mainSha,net),false);


assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[correction,incident]},mainSha,net),false);
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident]},mainSha,net),false);
assert.equal(verifiedCorrectiveMainNetDiff(repairTask,mainSha,{...net,behind_by:1}),false);
assert.equal(verifiedCorrectiveMainNetDiff(repairTask,mainSha,{...net,merge_base_commit:{sha:base}}),false);
assert.equal(verifiedCorrectiveMainNetDiff(repairTask,mainSha,{...net,files:[{filename:'.github/workflows/ci.yml'}]}),false);
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,history:[incident,correction,{event:'safety_write_rejected_task_cancelled',actor:'seo_worker',detail:'denied',at:'2026-10-13T08:00:00Z'}]},mainSha,net),false);
assert.equal(verifiedCorrectiveMainNetDiff({...repairTask,deliveryHandoff:{...repairTask.deliveryHandoff,validationSummary:'Action-Branch-Handoff: v1\\nwrong transport'}},mainSha,net),false);

assert.equal(preflight({ ...task, executionClaim: { ...task.executionClaim!, actor: 'seo_worker' } }), null);
assert.equal(preflight({ ...task, executionClaim: null, deliveryHandoff: { ...task.deliveryHandoff, state: 'branch_ready' } }), null);
assert.equal(preflight({ ...task, executionClaim: null, deliveryHandoff: { ...task.deliveryHandoff, state: 'pr_open' } }), null);
assert.match(preflight({ ...task, executionClaim: null, deliveryHandoff: { ...task.deliveryHandoff, state: 'push_pending' } })!, /explicitly opted-in/);
assert.match(preflight({ ...task, executionClaim: { ...task.executionClaim!, actor: 'unknown_worker' } })!, /explicitly opted-in/);
assert.match(preflight({ ...task, deliveryHandoff: { ...task.deliveryHandoff, validationSummary: 'ordinary Groq branch push' } })!, /explicitly opted-in/);
assert.match(preflight(task,'0')!, /not been enabled/);
assert.match(preflight(task,'1','')!, /cutoff/);
assert.match(preflight({ ...task, createdAt: '2026-10-13T05:59:59.999Z' })!, /predates/);
assert.match(preflight({ ...task, repo: 'nomuonji/another-site' })!, /repository/);
assert.match(preflight(task,'1',rollout,[])!, /registry/);
assert.match(preflight({ ...task, deliveryHandoff: { ...task.deliveryHandoff, branch: 'seo/another-task' } })!, /task-bound/);
assert.match(preflight({ ...task, deliveryHandoff: { ...task.deliveryHandoff, branch: 'seo/..\\/main' } })!, /task-bound/);
assert.match(preflight({ ...task, deliveryHandoff: { ...task.deliveryHandoff, baseSha: 'c'.repeat(40) } })!, /SHA/);
assert.match(preflight({ ...task, deliveryHandoff: { ...task.deliveryHandoff, lastError: 'permission denied' } })!, /unresolved error/);
assert.match(preflight({ ...task, history: [{event:'safety_rejected',detail:'GitHub ref update blocked'}] as SeoTaskRecord['history'] })!, /refusal/);

// A free-form incident explanation (including a negated denial) must not
// become a safety authorization signal.
for (const detail of [
  'No safety refusal; capability gap only.',
  'No permission denied: Git-object tools unavailable.',
  'Check whether authorization was rejected; nothing was attempted.'
]) {
  assert.equal(preflight({
    ...task,
    history: [{event:'preflight_git_objects_unavailable',actor:'grok_seo_worker',detail,at:'2026-10-15T00:00:00Z'}]
  }), null);
}
// Only explicit typed denial events (not incidental words in "detail") block
// ordinary new Tasks, including the historic cancelled-task event identifier.
for (const event of ['safety_rejected','safety_write_rejected_task_cancelled','authorization_denied','permission_refused','tool_safety_write_blocked']) {
  assert.match(preflight({
    ...task,
    history: [{event,actor:'seo_worker',detail:'Explicit denial',at:'2026-10-15T00:00:00Z'}]
  })!, /refusal/);
}
// The two historical incidents were migrated to a typed, durable event in
// Sites Operator and cancelled. No hidden ID-only release/deny list remains.
for (const id of [
  'seo-book-night-circus-canonical-slug-20261015',
  'seo-book-swanns-way-seven-parts-editions-20261015'
]) {
  const historical = { ...task, id, deliveryHandoff: { ...task.deliveryHandoff, branch: `seo/${id}` } } as SeoTaskRecord;
  assert.equal(preflight(historical), null); // ID alone is never a policy decision.
  assert.match(preflight({
    ...historical,
    history: [{event:'safety_write_rejected_task_cancelled',actor:'seo_delivery_incident_migration',detail:'2026-10-15 seo_task_update refused; exact code unknown',at:'2026-10-16T00:04:00Z'}]
  })!, /independent review/);
}

const branchTask = {
  ...task,
  executionClaim: { ...task.executionClaim!, actor: 'seo_worker' },
  deliveryHandoff: { ...task.deliveryHandoff, validationSummary: BRANCH_HANDOFF_MARKER + 'Checked current main, one-parent commit, tree and source.' },
  history: [{ event: 'delivery_branch_push_pending', actor: 'seo_worker', at: '2026-10-15T00:00:00Z', detail: 'read back branch head, parent and changed source' }]
} as SeoTaskRecord;
const branchCheck = (t: SeoTaskRecord = branchTask) => verifiedBranchHandoffPreflight(t, sites, '1', rollout);
assert.equal(branchCheck(), null);
const chatgptBranchTask = {
  ...branchTask,
  executionClaim: {...branchTask.executionClaim!, actor: 'chatgpt_seo_worker'},
  history: [{...branchTask.history[0], actor: 'chatgpt_seo_worker'}]
} as SeoTaskRecord;
assert.equal(branchCheck(chatgptBranchTask), null);
assert.match(branchCheck({...branchTask, executionClaim: {...branchTask.executionClaim!, actor: 'chatgpt_seo_worker'}})!, /matching/);
assert.match(branchCheck({...chatgptBranchTask, history: branchTask.history})!, /matching/);
assert.match(branchCheck({...branchTask, executionClaim: {...branchTask.executionClaim!, actor: 'unknown_worker'}})!, /authorized/);
assert.match(branchCheck({...branchTask, history: []})!, /structured/);
assert.match(branchCheck({...branchTask, status: 'cancelled'})!, /Checkpoint/);
assert.match(branchCheck({...branchTask, deliveryHandoff: {...branchTask.deliveryHandoff, branch: 'seo/other-task'}})!, /task-bound/);
assert.match(branchCheck({...branchTask, deliveryHandoff: {...branchTask.deliveryHandoff, lastError: 'permission denied'}})!, /unresolved/);
assert.match(branchCheck({...branchTask, history: [...branchTask.history, { event: 'authorization_denied', actor: 'seo_worker', at: '2026-10-15T00:00:01Z', detail: 'do not replay' }]})!, /refusal/);
for (const id of ['seo-book-night-circus-canonical-slug-20261015','seo-book-swanns-way-seven-parts-editions-20261015']) {
  const historical = {...branchTask, id, deliveryHandoff: {...branchTask.deliveryHandoff, branch: `seo/${id}`}};
  assert.equal(branchCheck(historical), null);
  assert.match(branchCheck({...historical, history: [...historical.history, {
    event: 'safety_write_rejected_task_cancelled', actor: 'seo_delivery_incident_migration',
    detail: 'Reported tool-level refusal, scope recorded for independent review', at: '2026-10-16T00:04:00Z'
  }]})!, /independent review/);
}

assert.equal(branchCheck({...branchTask, executionClaim: null, deliveryHandoff: {...branchTask.deliveryHandoff, state: 'branch_ready'}}), null);
assert.equal(branchCheck({...branchTask, executionClaim: null, deliveryHandoff: {...branchTask.deliveryHandoff, state: 'pr_open'}}), null);
console.log('Worker-independent branch fallback gate passed: exact marker, claim/receipt match, refusal quarantine and branch binding');

// Capability, not model, decides transport. Select only BEFORE claim.
const transport = (overrides: Partial<Parameters<typeof selectSeoGitTransport>[0]> = {}) =>
  selectSeoGitTransport({
    preparedWriters: true,
    branchWriters: true,
    commitTreeSourceReadback: true,
    branchRefAndDiffReadback: true,
    hasSafetyOrAuthorizationRefusal: false,
    ...overrides
  });
assert.equal(transport(), 'prepared');
assert.equal(transport({preparedWriters:false}), 'verified_branch');
assert.equal(transport({preparedWriters:false,branchWriters:false}), null);
assert.equal(transport({preparedWriters:false,branchRefAndDiffReadback:false}), null);
assert.equal(transport({preparedWriters:false,commitTreeSourceReadback:false}), null);
assert.equal(transport({hasSafetyOrAuthorizationRefusal:true}), null);
assert.equal(transport({preparedWriters:false,hasSafetyOrAuthorizationRefusal:true}), null);
console.log('Capability-only transport selection passed: A preferred, B for missing writers, no denial fallback');

assert.equal(preparedRefHandoffScopeError(['src/content/article.md','src/pages/index.astro']), null);
for (const unsafe of ['.github/workflows/ci.yml','docs/sites-operator-worker-manual.md','src/../main.ts','src/.env','src/secret/key','package.json','/root.md','src//other.md','src\\\\other.md']) {
  assert.ok(preparedRefHandoffScopeError([unsafe]), `Unsafe change must be refused: ${unsafe}`);
}
assert.match(preparedRefHandoffScopeError([])!, /no files/);
assert.match(preparedRefHandoffScopeError(['a.md','a.md'])!, /duplicate/);
console.log('Shared prepared-ref gate passed: cutover, durable refusal events, site/task/branch binding, safe corrective fast-forward, restricted paths');

// Satellite GitHub Actions are not a delivery dependency. All PR delivery
// is driven by the public keywords controller; the target hosting platform
// builds on default-branch push and separate publication verification follows.
const controller = readFileSync(new URL('./seo-delivery-controller.ts', import.meta.url), 'utf8');
const gateSource = readFileSync(new URL('./seo-prepared-ref-handoff-gate.ts', import.meta.url), 'utf8');
const deliveryWorkflow = readFileSync(new URL('../.github/workflows/seo-delivery-controller.yml', import.meta.url), 'utf8');
for (const sourcePath of ['scripts/seo-delivery-controller.ts', 'scripts/seo-prepared-ref-handoff-gate.ts', 'packages/commands/src/seo-delivery-merge.ts']) {
  assert.ok(deliveryWorkflow.includes(`      - '${sourcePath}'`), `Central delivery must run on production changes to ${sourcePath}`);
}

assert.doesNotMatch(gateSource, /HISTORICALLY_REFUSED_TASK_IDS/);
assert.doesNotMatch(controller, /checkSummary\s*\(|passedPullRequestActions|NO_CHECK_GRACE_MS/);
assert.doesNotMatch(controller, /api\(repo, `\/actions\/runs/);
assert.match(controller, /freshPr\.mergeable !== true/);
assert.match(controller, /currentMainSha !==|handoff\.baseSha !== currentMainSha/);
assert.match(controller, /currentTask\.deliveryHandoff\.headSha !== handoff\.headSha/);
assert.match(controller, /mergePull\(task, pr\.number, handoff\.headSha/);
assert.match(controller, /verifyWorkerBranch\(task, actualBranchSha\)/);
assert.match(controller, /verifiedBranchHandoffPreflight\(/);
assert.doesNotMatch(controller, /task\.executionClaim\?\.actor === 'chatgpt_seo_worker'/);
assert.match(controller, /compare\.ahead_by !== 1/);
assert.match(controller, /preparedRefHandoffScopeError\(compare\.files\.map/);
console.log('Central-only SEO delivery passed: no satellite Actions, exact PR SHA/main checks and GitHub mergeability retained.');

const botBase = 'a'.repeat(40);
const drift = (files: string[], overrides: Record<string, unknown> = {}) => ({
  status: 'ahead', ahead_by: 1, behind_by: 0,
  merge_base_commit: { sha: botBase },
  files: files.map(filename => ({ filename })), ...overrides
});
assert.equal(verifiedBranchMainDriftIsNonInterfering(botBase, drift(['sns-bot/certifications_state.json']), ['docs/qualifications.md']), true);
assert.equal(verifiedBranchMainDriftIsNonInterfering(botBase, drift(['sns-bot/certifications_state.json']), ['sns-bot/certifications_state.json']), false);
for (const forbidden of ['src/pages/index.astro', 'package.json', '.github/workflows/ci.yml', 'sns-bot/certifications_state.json.bak']) {
  assert.equal(verifiedBranchMainDriftIsNonInterfering(botBase, drift([forbidden]), ['docs/qualifications.md']), false);
}
assert.equal(verifiedBranchMainDriftIsNonInterfering(botBase, drift(['sns-bot/certifications_state.json'], { merge_base_commit: { sha: 'wrong' } }), ['docs/qualifications.md']), false);
assert.equal(verifiedBranchMainDriftIsNonInterfering(botBase, drift(['sns-bot/certifications_state.json'], { behind_by: 1 }), ['docs/qualifications.md']), false);
assert.equal(verifiedBranchMainDriftIsNonInterfering(botBase, drift(['sns-bot/certifications_state.json'], { ahead_by: 11 }), ['docs/qualifications.md']), false);
assert.match(controller, /compatibleFallbackMainDrift/);
assert.match(controller, /freshPr\.mergeable !== true/);
console.log('Stale-main branch fallback proof passed: disjoint, bounded bot-state change only; denial quarantine unchanged.');

// Throughput regression: transient outages must not permanently poison a
// write-ahead checkpoint. Unknown/authz/safety denials remain terminal.
for (const msg of ['GitHub 500 Internal Server Error', 'GitHub 429 Too Many Requests', 'fetch failed', 'getaddrinfo EAI_AGAIN github.com', 'GitHub 403 rate limit exceeded']) {
  assert.equal(transientDeliveryError(msg), true, msg);
}
for (const msg of ['GitHub 403 Resource not accessible by integration', 'GitHub 401 Bad credentials', 'OpenAI safety checks refused write', 'GitHub 422 Invalid ref']) {
  assert.equal(transientDeliveryError(msg), false, msg);
}
assert.equal(retryMergeability(null, 0), true);
assert.equal(retryMergeability(undefined, 2), true);
assert.equal(retryMergeability(null, 3), false);
assert.equal(retryMergeability(false, 0), false);
assert.equal(retryMergeability(true, 0), false);
assert.equal(cleanupSweepLimit(undefined), 0);
assert.equal(cleanupSweepLimit('0'), 0);
assert.equal(cleanupSweepLimit('5'), 5);
assert.equal(cleanupSweepLimit('99'), 10);
assert.equal(cleanupSweepLimit('NaN'), 0);
assert.match(controller, /retryMergeability\(freshPr\.mergeable, attempt\)/);
assert.match(controller, /delivery_controller_transient/);
assert.match(controller, /if \(cleanupLimit > 0\)/);
console.log('SEO throughput regression passed: bounded PR mergeability retry, no transient checkpoint latch, opt-in branch cleanup');

assert.equal(firestoreRateLimited(new Error('Firestore request failed (429)')), true);
assert.equal(firestoreRateLimited({ status: 429 }), true);
assert.equal(firestoreRateLimited(new Error('GitHub 429 Too Many Requests')), false);
assert.equal(firestoreRateLimited({ status: 403 }), false);
const quotaOutputs: string[] = [];
assert.equal(reportFirestoreQuota(new Error('GitHub 429 Too Many Requests'), line => quotaOutputs.push(line)), false);
assert.equal(reportFirestoreQuota(new Error('GitHub 403'), line => quotaOutputs.push(line)), false);
assert.deepEqual(quotaOutputs, []);
assert.equal(reportFirestoreQuota(new Error('Firestore request failed (429)'), line => quotaOutputs.push(line)), true);
assert.deepEqual(quotaOutputs, ['firestore_quota_blocked=true\n']);
const immediateCondition = deliveryWorkflow.split('\n').find(line => line.includes("steps.delivery.outputs.completed_task_ids != ''"));
assert.ok(immediateCondition?.includes("steps.delivery.outputs.firestore_quota_blocked != 'true'"));
const sweepCondition = deliveryWorkflow.split('\n').find(line => line.includes('steps.immediate_publication.outputs.firestore_quota_blocked'));
assert.ok(sweepCondition?.includes("steps.delivery.outputs.firestore_quota_blocked != 'true'"));
assert.ok(deliveryWorkflow.includes('id: immediate_publication'));
assert.equal(controller.split("seoTaskList({ status: 'in_progress', limit: 100 })").length - 1, 1,
  'Only one global in_progress Task query is allowed per delivery cycle');
assert.match(controller, /const candidates: SeoTaskRecord\[\] = \[\]/);
assert.match(controller, /const current = await seoTaskGet\(\{ id: task\.id \}\)/);
assert.match(controller, /if \(firestoreRateLimited\(error\)\)/);
assert.match(controller, /Firestore quota exhausted/);
console.log('SEO Firestore quota guard passed: one active-list read, revalidation by point reads, rate-limit circuit breaker');

// A permanently waiting newest prefix must not starve the older candidates.
// Exercise actual queue lengths, wraparound, input reordering, and budget.
const sweepSlotMs = 2 * 60 * 60 * 1000;
for (const count of [1, 2, 3, 5, 8, 9, 100]) {
  const queue = Array.from({ length: count }, (_, i) => ({ id: `task-${String(i).padStart(3, '0')}` })).reverse();
  const original = queue.map(t => t.id);
  for (const budget of [1, 2, 3, 20]) {
    const visited = new Set<string>();
    for (let slot = 137; slot < 137 + Math.ceil(count / budget); slot++) {
      const selected = recoverySweepCandidates(queue, budget, slot * sweepSlotMs);
      assert.equal(selected.length, Math.min(count, budget));
      assert.equal(new Set(selected.map(t => t.id)).size, selected.length);
      assert.deepEqual(selected, recoverySweepCandidates([...queue].reverse(), budget, slot * sweepSlotMs));
      assert.ok(selected.every(t => queue.includes(t)));
      selected.forEach(t => visited.add(t.id));
    }
    assert.equal(visited.size, count, 'stable recovery queue must not starve older candidates');
  }
  assert.deepEqual(queue.map(t => t.id), original, 'selector must not mutate input');
}
assert.deepEqual(recoverySweepCandidates([], 2, 0), []);
assert.deepEqual(recoverySweepCandidates([{id:'one'}], 0, 0), []);
assert.deepEqual(recoverySweepCandidates([{id:'one'}], NaN, 0), []);
assert.deepEqual(recoverySweepCandidates([{id:'one'}], 2, NaN), []);
console.log('Recovery sweep fairness smoke passed (bounded, no starvation for stable queue)');

const budget=recoveryAttemptBudget(2,1000);
assert.equal(budget.probeLimit,16);
assert.equal(recoveryAttemptBudget(100,1000).probeLimit,100);
const attempted:string[]=[];
for(const [id,eligible] of [['review-wait',false],['conflict',false],['ready-a',true],['ready-b',true],['ready-c',true]] as const){
  if(!budget.canProbe(1001))break;
  if(eligible&&budget.take(1001))attempted.push(id);
}
assert.deepEqual(attempted,['ready-a','ready-b'],'blocked candidates must not spend build/merge budget');
assert.equal(budget.used(),2);
assert.equal(budget.take(1002),false);
// Production failure: a first group of six blocked PRs hid later eligible
// work even though no build was attempted. Exercise the actual selection
// and budget together for the observed queue size, at a realistic probe cost.
const observedQueue=Array.from({length:15},(_,i)=>({id:String(i).padStart(2,'0'),eligible:i===13||i===14}));
const observedBudget=recoveryAttemptBudget(2,1000);
const observedSelected=recoverySweepCandidates(observedQueue,observedBudget.probeLimit,1000);
assert.equal(observedSelected.length,15);
const observedAttempts:string[]=[];
let probeClock=1000;
for(const task of observedSelected){
  if(!observedBudget.canProbe(probeClock))break;
  probeClock+=3000;
  if(task.eligible&&observedBudget.take(probeClock))observedAttempts.push(task.id);
}
assert.deepEqual(observedAttempts,['13','14']);
assert.equal(observedBudget.used(),2);
assert.ok(probeClock<241000);
const deadline=recoveryAttemptBudget(2,1000);
assert.equal(deadline.take(1001),true);
assert.equal(deadline.canProbe(241000),false);
assert.equal(deadline.take(241000),false);
assert.equal(recoveryAttemptBudget(NaN,1000).probeLimit,0);
assert.match(controller,/takeDeliveryAttempt\(\)/);
assert.ok(controller.indexOf('if(!takeDeliveryAttempt())')>controller.indexOf('const editorialRequired='));
assert.ok(controller.indexOf('if(!takeDeliveryAttempt())')<controller.indexOf('const summary = await verifySeoSiteBuild'));
assert.match(controller,/recoverySweepCandidates\(candidates, recoveryBudget\.probeLimit\)/);
console.log('Recovery probe/build budget regression passed: skip waiting tasks, cap costly attempts, respect start window');

const subjectFixture = {
  ...checkedFixture,
  gitOperationCheckpointRequired: true,
  gitOperationCheckpoint: { ...checkedFixture.gitOperationCheckpoint!, transport: 'prepared' }
} as SeoTaskRecord;
const subjectBase = subjectFixture.deliveryHandoff.baseSha!;
const misplaced = { message: 'Improve existing article [CF-Pages-Skip]', parents: [{ sha: subjectBase }] };
assert.equal(recoverablePreparedSubjectError(subjectFixture, null, subjectBase, misplaced), true);
for (const commit of [
  { ...misplaced, message: '[CF-Pages-Skip] Improve existing article' },
  { ...misplaced, message: 'Improve existing article' },
  { ...misplaced, parents: [{ sha: 'f'.repeat(40) }] },
  { ...misplaced, parents: [ {sha: subjectBase}, {sha: 'f'.repeat(40)} ] }
]) assert.equal(recoverablePreparedSubjectError(subjectFixture, null, subjectBase, commit), false);
assert.equal(recoverablePreparedSubjectError(subjectFixture, subjectBase, subjectBase, misplaced), false);
assert.equal(recoverablePreparedSubjectError(subjectFixture, null, 'f'.repeat(40), misplaced), false);
assert.equal(recoverablePreparedSubjectError({ ...subjectFixture, history: [{ actor:'worker', event:'safety_write_rejected_task_cancelled', at:rollout, detail:'Rejected' }] }, null, subjectBase, misplaced), false);
assert.equal(recoverablePreparedSubjectError({ ...subjectFixture, deliveryHandoff: { ...subjectFixture.deliveryHandoff, lastError: 'permission denied' } }, null, subjectBase, misplaced), false);
assert.equal(recoverablePreparedSubjectError({ ...subjectFixture, gitOperationCheckpoint: { ...subjectFixture.gitOperationCheckpoint!, headSha: 'f'.repeat(40) } }, null, subjectBase, misplaced), false);
const misplacedMarkerGate = controller.indexOf('if (misplacedMarker) {');
const preparedRefMutation = controller.indexOf('const request = preparedRefWriteRequest(');
const preparedRefSend = controller.indexOf('await gh(api(task.repo, request.path)');
assert.ok(misplacedMarkerGate >= 0 && preparedRefMutation > misplacedMarkerGate && preparedRefSend > preparedRefMutation, 'Recoverable subject validation must precede the actual atomic ref write');
assert.match(controller, /if \(misplacedMarker\) \{[\s\S]*?state: 'ci_failed',[\s\S]*?return existingSha;/);
console.log('Prepared subject recovery regression: correctable pre-ref validation failure only; never push malformed commit');

const priorDetail = `Invalid prepared commit ${subjectFixture.id}`;
const recordedFixture = { ...subjectFixture,
  deliveryHandoff: { ...subjectFixture.deliveryHandoff, lastError: priorDetail },
  history: [{ actor: 'seo_delivery_controller', event: 'delivery_controller_error', detail: priorDetail, at: rollout }]
} as SeoTaskRecord;
assert.equal(recordedPreparedSubjectProbe(recordedFixture), true);
assert.equal(recoverablePreparedSubjectError(recordedFixture, null, subjectBase, misplaced), true);
assert.equal(recoverablePreparedSubjectError(recordedFixture, null, subjectBase, { ...misplaced, message: '[CF-Pages-Skip] Valid' }), false);
assert.equal(recordedPreparedSubjectProbe({ ...recordedFixture, history: [] }), false);
assert.equal(recordedPreparedSubjectProbe({ ...recordedFixture, history: [...recordedFixture.history, { actor: 'worker', event: 'safety_write_rejected_task_cancelled', detail: 'Denied', at: rollout }] }), false);
assert.match(controller, /if \(h\.lastError && !misplacedMarker\) return existingSha;/);


const historicalVerifierFailure={
  id:'72fb7b13-26a8-4f07-901e-eea740ae2004',
  repo:'nomuonji/bloom-life',
  targetUrls:['https://bloom.antonbase.com/sitemap-index.xml'],
  deliveryHandoff:{lastError:'Central site CI: No generated HTML for target /sitemap-index.xml',headSha:'e9b7a04833b03e399b2653e00678a9797f8ad8c6'},
  history:[] as {event:string;detail:string}[]
};
assert.equal(centralTargetVerifierRetry(historicalVerifierFailure),true);
assert.equal(centralTargetVerifierRetry({...historicalVerifierFailure,repo:'other/repo'}),false);
assert.equal(centralTargetVerifierRetry({...historicalVerifierFailure,deliveryHandoff:{...historicalVerifierFailure.deliveryHandoff,headSha:'f'.repeat(40)}}),false);
assert.equal(centralTargetVerifierRetry({...historicalVerifierFailure,targetUrls:[]}),false);
assert.equal(centralTargetVerifierRetry({...historicalVerifierFailure,deliveryHandoff:{lastError:'permission denied'}}),false);
assert.equal(centralTargetVerifierRetry({...historicalVerifierFailure,history:[{event:'central_ci_target_verifier_retry',detail:'attempted'}]}),false);


// Real observed case: ordinary owned PR, another article lands after central
// reconciliation. The exact current-main combined build remains mandatory.
const ownedTask = {
  ...checkedFixture, executionClaim:null,
  deliveryHandoff:{...checkedFixture.deliveryHandoff,state:'pr_open',prNumber:35,prUrl:'https://github.com/nomuonji/site-a/pull/35'},
  history:[
    {actor:'seo_delivery_controller',event:'delivery_push_reconciled',at:rollout,detail:'Exact remote HEAD matched write-ahead checkpoint; promoted push_pending -> branch_ready for seo/fresh-task-01@'+'c'.repeat(40)+'.'},
    {actor:'seo_delivery_controller',event:'delivery_pr_opened',at:rollout,detail:'PR #35 opened for seo/fresh-task-01 -> main; central delivery will verify exact Git ref and mergeability without peripheral Actions.'}
  ]
} as SeoTaskRecord;
const ownedCommit={message:'[CF-Pages-Skip] article repair',parents:[{sha:base}]};
const ownedWorker={status:'ahead',ahead_by:1,behind_by:0,merge_base_commit:{sha:base},files:[{filename:'src/content/article.md',status:'modified'}]};
const ownedMain={...ownedWorker,ahead_by:2,files:[{filename:'src/content/other.md',status:'modified'}]};
assert.equal(verifiedOwnedContentMainDrift(ownedTask,advancedMain,ownedCommit,ownedWorker,ownedMain),true);
const ownedGate=(t=ownedTask,w=ownedWorker,m=ownedMain,commit=ownedCommit)=>verifiedOwnedContentMainDrift(t,advancedMain,commit,w,m);
assert.equal(ownedGate({...ownedTask,history:[]}),false);
assert.equal(ownedGate({...ownedTask,executionClaim:task.executionClaim}),false);
assert.equal(ownedGate({...ownedTask,deliveryHandoff:{...ownedTask.deliveryHandoff,state:'push_pending'}}),false);
assert.equal(ownedGate({...ownedTask,gitOperationCheckpoint:{...ownedTask.gitOperationCheckpoint!,phase:'handoff_intent'}}),false);
assert.equal(ownedGate({...ownedTask,history:[...ownedTask.history,incident]}),false);
assert.equal(ownedGate({...ownedTask,history:[...ownedTask.history,{actor:'seo_worker',event:'authorization_denied',detail:'denied',at:rollout}]}),false);
assert.equal(ownedGate(ownedTask,ownedWorker,{...ownedMain,files:ownedWorker.files}),false);
assert.equal(ownedGate(ownedTask,ownedWorker,{...ownedMain,files:[{filename:'src/content/other.md',status:'renamed',previous_filename:'src/content/article.md'}]}),false);
assert.equal(ownedGate(ownedTask,ownedWorker,{...ownedMain,files:[{filename:'package.json',status:'modified'}]}),false);
assert.equal(ownedGate(ownedTask,ownedWorker,{...ownedMain,files:[]}),false);
assert.equal(ownedGate(ownedTask,ownedWorker,{...ownedMain,behind_by:1}),false);
assert.equal(ownedGate(ownedTask,ownedWorker,{...ownedMain,ahead_by:11}),false);
assert.equal(ownedGate(ownedTask,{...ownedWorker,files:[{filename:'src/content/unexpected.md',status:'modified'}]}),false);
assert.equal(ownedGate(ownedTask,ownedWorker,ownedMain,{...ownedCommit,parents:[{sha:advancedMain}]}),false);
assert.match(controller,/verifySeoSiteBuild\(task, handoff.headSha, combinedMainSha\)/);
console.log('Centrally owned initial content PR disjoint drift regression passed');


// Actual #342 run: PR base.sha stayed at the original base although the
// independently fetched current main was the exact combined-build SHA.
const releasePr = {
  number:35, html_url:ownedTask.deliveryHandoff.prUrl!, state:'open',
  merged:false, mergeable:true,
  head:{sha:ownedTask.deliveryHandoff.headSha!,ref:ownedTask.deliveryHandoff.branch!},
  base:{ref:'main',sha:base}
};
assert.equal(ownedContentReleaseIdentity(ownedTask,releasePr,'main',advancedMain,advancedMain),true);
assert.equal(ownedContentReleaseIdentity(ownedTask,{...releasePr,base:{ref:'main',sha:advancedMain}},'main',advancedMain,advancedMain),true);
assert.equal(ownedContentReleaseIdentity(ownedTask,releasePr,'main',advancedMain,base),false);
assert.equal(ownedContentReleaseIdentity(ownedTask,{...releasePr,base:{ref:'other',sha:advancedMain}},'main',advancedMain,advancedMain),false);
assert.equal(ownedContentReleaseIdentity(ownedTask,{...releasePr,head:{...releasePr.head,sha:base}},'main',advancedMain,advancedMain),false);
assert.equal(ownedContentReleaseIdentity(ownedTask,{...releasePr,mergeable:null} as unknown as typeof releasePr,'main',advancedMain,advancedMain),false);
assert.equal(ownedContentReleaseIdentity(ownedTask,{...releasePr,mergeable:false},'main',advancedMain,advancedMain),false);
assert.equal(ownedContentReleaseIdentity(ownedTask,{...releasePr,number:36},'main',advancedMain,advancedMain),false);
assert.equal(ownedContentReleaseIdentity(ownedTask,{...releasePr,state:'closed'},'main',advancedMain,advancedMain),false);
assert.equal(ownedContentReleaseIdentity(ownedTask,{...releasePr,merged:true},'main',advancedMain,advancedMain),false);
console.log('Owned PR release accepts historical PR base SHA only with exact live build base and unchanged PR identity');


// Firestore returned the same OMIYAGE revision with three different field
// insertion orders, causing an otherwise valid release to be deferred.
const acceptanceUrl='https://example.org/article/';
const acceptanceA={targetUrls:[acceptanceUrl],acceptanceChecks:[{url:acceptanceUrl,containsText:'within 90 days',internalLinks:[] as string[]}]};
const acceptanceB={targetUrls:[acceptanceUrl],acceptanceChecks:[{internalLinks:[] as string[],containsText:'within 90 days',url:acceptanceUrl}]};
assert.notEqual(JSON.stringify(acceptanceA.acceptanceChecks),JSON.stringify(acceptanceB.acceptanceChecks));
assert.equal(acceptanceContract(acceptanceA),acceptanceContract(acceptanceB));
assert.equal(deliveryBuildReceipt(acceptanceA,base,advancedMain),deliveryBuildReceipt(acceptanceB,base,advancedMain));
for(const changed of [
  {...acceptanceA,targetUrls:['https://example.org/other/']},
  {...acceptanceA,acceptanceChecks:[{...acceptanceA.acceptanceChecks[0],url:'https://example.org/other/'}]},
  {...acceptanceA,acceptanceChecks:[{...acceptanceA.acceptanceChecks[0],containsText:'different text'}]},
  {...acceptanceA,acceptanceChecks:[{...acceptanceA.acceptanceChecks[0],internalLinks:['https://example.org/required/']}]},
  {...acceptanceA,acceptanceChecks:[]}
]){
  assert.notEqual(acceptanceContract(acceptanceA),acceptanceContract(changed));
  assert.notEqual(deliveryBuildReceipt(acceptanceA,base,advancedMain),deliveryBuildReceipt(changed,base,advancedMain));
}
const legacyReceipt='head='+base+';combinedMain='+advancedMain+';urls='+acceptanceUrl;
assert.equal(deliveryBuildReceipt({targetUrls:[acceptanceUrl]},base,advancedMain),legacyReceipt);
assert.notEqual(deliveryBuildReceipt(acceptanceA,base,advancedMain),legacyReceipt);
assert.match(deliveryBuildReceipt(acceptanceA,base,advancedMain),/;acceptanceSha256=[a-f0-9]{64}$/);
console.log('Acceptance contract is invariant to Firestore map key order; changed assertions cannot reuse CI receipts');


// Observed clean, centrally owned PRs that drifted over unrelated source
// changes. Keep the full immutable checkpoint and approval gate in the test.
const ownedProfileTask=(repo:string,siteId:string,taskType:SeoTaskRecord['taskType'],paths:string[])=>{
  const handoff={...ownedTask.deliveryHandoff,prUrl:'https://github.com/'+repo+'/pull/35'};
  return {...ownedTask,repo,siteId,taskType,deliveryHandoff:handoff,
    gitOperationCheckpoint:{...ownedTask.gitOperationCheckpoint!,paths}} as SeoTaskRecord;
};
const bunguFiles=[
  {filename:'scripts/check-affiliate-cards.mjs',status:'modified'},
  {filename:'src/components/AffiliateBox.astro',status:'modified'},
  {filename:'src/lib/purchase-link-label.mjs',status:'added'}
];
const bunguTask=ownedProfileTask('nomuonji/bungu-blog','wiki-bungu','technical',bunguFiles.map(f=>f.filename));
const bunguDelta={...ownedWorker,files:bunguFiles};
const bunguMain={...ownedMain,ahead_by:6,files:[{filename:'src/content/blog/other.mdx',status:'modified'}]};
assert.equal(verifiedOwnedContentMainDrift(bunguTask,advancedMain,ownedCommit,bunguDelta,bunguMain),true);
assert.equal(verifiedOwnedContentMainDrift({...bunguTask,repo:'nomuonji/other'},advancedMain,ownedCommit,bunguDelta,bunguMain),false);
assert.equal(ownedDisjointSourceScope(bunguTask,bunguFiles.slice(1),bunguMain.files),false);
assert.equal(ownedDisjointSourceScope(bunguTask,[...bunguFiles,{filename:'scripts/other.mjs',status:'added'}],bunguMain.files),false);
assert.equal(ownedDisjointSourceScope(bunguTask,bunguFiles.map(f=>({...f,status:'modified'})),bunguMain.files),false);
assert.equal(ownedDisjointSourceScope(bunguTask,bunguFiles,[{filename:'package.json',status:'modified'}]),false);

const yohakuFiles=[{filename:'build.mjs',status:'modified'}];
const yohakuTask=ownedProfileTask('nomuonji/yohaku-blog','yohaku','technical',['build.mjs']);
const yohakuMain={...ownedMain,ahead_by:4,files:[{filename:'content/landing/20s-self-investment.json',status:'modified'},{filename:'content/posts/other.md',status:'modified'}]};
assert.equal(verifiedOwnedContentMainDrift(yohakuTask,advancedMain,ownedCommit,{...ownedWorker,files:yohakuFiles},yohakuMain),true);
assert.equal(verifiedOwnedContentMainDrift(yohakuTask,advancedMain,ownedCommit,{...ownedWorker,files:yohakuFiles},{...yohakuMain,files:yohakuFiles}),false);
assert.equal(ownedDisjointSourceScope(yohakuTask,[{filename:'scripts/other.mjs',status:'modified'}],yohakuMain.files),false);

const jobFiles=[{filename:'src/data/jobs/aerospace.json',status:'modified'}];
const jobTask=ownedProfileTask('nomuonji/job-world','wiki-job-world','revise',jobFiles.map(f=>f.filename));
const jobMain={...ownedMain,ahead_by:3,files:[{filename:'src/data/jobs/it.json',status:'modified'},{filename:'sns-bot/threads_state.json',status:'modified'}]};
assert.equal(verifiedOwnedContentMainDrift(jobTask,advancedMain,ownedCommit,{...ownedWorker,files:jobFiles},jobMain),true);
assert.equal(verifiedOwnedContentMainDrift(jobTask,advancedMain,ownedCommit,{...ownedWorker,files:jobFiles},{...jobMain,files:jobFiles}),false);
assert.equal(ownedDisjointSourceScope(jobTask,jobFiles,[{filename:'src/data/generated/neighbors.json',status:'modified'}]),false);
assert.equal(ownedDisjointSourceScope(jobTask,[{filename:'src/data/jobs/aerospace.json',status:'added'}],jobMain.files),false);
assert.equal(ownedDisjointSourceScope(jobTask,jobFiles,[{filename:'sns-bot/threads_state.json',status:'renamed',previous_filename:'src/data/jobs/aerospace.json'}]),false);
assert.equal(verifiedOwnedContentMainDrift({...jobTask,history:[...jobTask.history,incident]},advancedMain,ownedCommit,{...ownedWorker,files:jobFiles},jobMain),false);
console.log('Owned source profiles allow only reviewed disjoint BUNGU, Yohaku and Job World shapes');


// Actual Kampo #18 retry: the old corrective chain's entire net diff is
// one article, and six unrelated articles changed on main. Reuse only the
// prior exact verifier retry decision, not any failed/refused transport.
const kampoId='d0355492-ba55-4d8f-8773-b7d75cc08977';
const kampoHead='4bec383e304de3023d34dcb3b11ae6a1c7ce1192';
const kampoBase='908d1a2d8f74f24d3db254d8c77fd2cb9aae1745';
const kampoFork='03b8d41bce0d18186b736fb32cc0b08cb1488e04';
const kampoPath='docs/kampo-basics/what-is-kampo.md';
const kampoBranch='seo/'+kampoId;
const kampoTask={
  ...ownedTask,id:kampoId,repo:'nomuonji/kampo-wiki',siteId:'wiki-kampo-wiki',taskType:'internal_links',
  targetUrls:['https://kampo.antonbase.com/kampo-basics/what-is-kampo/'],
  deliveryHandoff:{...ownedTask.deliveryHandoff,branch:kampoBranch,baseSha:kampoBase,headSha:kampoHead,prNumber:18,prUrl:'https://github.com/nomuonji/kampo-wiki/pull/18'},
  gitOperationCheckpoint:{...ownedTask.gitOperationCheckpoint!,branch:kampoBranch,baseSha:kampoBase,headSha:kampoHead,paths:[kampoPath]},
  history:[
    {actor:'seo_delivery_controller',event:'delivery_push_reconciled',at:rollout,detail:'Exact remote HEAD matched write-ahead checkpoint; promoted push_pending -> branch_ready for '+kampoBranch+'@'+kampoHead+'.'},
    {actor:'seo_delivery_controller',event:'delivery_pr_opened',at:rollout,detail:'PR #18 opened for '+kampoBranch+' -> main; central delivery will verify exact Git ref and mergeability without peripheral Actions.'},
    {actor:'seo_delivery_controller',event:'delivery_failed',at:rollout,detail:'Central site CI: Required internal link missing at /kampo-basics/what-is-kampo/'},
    {actor:'seo_delivery_controller',event:'central_ci_target_verifier_retry',at:rollout,detail:'Retrying PR #18 at exact '+kampoHead+' once after the recorded central validator or isolated build defect was corrected; no Worker ref/source write.'}
  ]
} as SeoTaskRecord;
const kampoSource={status:'ahead',ahead_by:4,behind_by:0,merge_base_commit:{sha:kampoFork},files:[{filename:kampoPath,status:'modified'}]};
const kampoMain={...kampoSource,files:['docs/glossary-faq/glossary.md','docs/herbs/bushi.md','docs/herbs/saishin.md','docs/herbs/taisou.md','docs/prescriptions/boibukuryoto.md','docs/prescriptions/keishito.md'].map(filename=>({filename,status:'modified'}))};
assert.equal(verifiedTargetVerifierRetryReceipt(kampoTask),true);
assert.equal(verifiedTargetVerifierCorrectiveDrift(kampoTask,kampoFork,kampoSource,kampoMain),true);
for(const candidate of [
  {...kampoTask,history:kampoTask.history.slice(0,3)},
  {...kampoTask,history:kampoTask.history.map((e,i)=>i===3?{...e,actor:'seo_worker'}:e)},
  {...kampoTask,history:kampoTask.history.map((e,i)=>i===2?{...e,detail:'permission denied'}:e)},
  {...kampoTask,history:[...kampoTask.history,incident]},
  {...kampoTask,history:[...kampoTask.history,{actor:'seo_worker',event:'authorization_denied',at:rollout,detail:'denied'}]},
  {...kampoTask,history:[...kampoTask.history,kampoTask.history[3]]},
  {...kampoTask,executionClaim:task.executionClaim},
  {...kampoTask,deliveryHandoff:{...kampoTask.deliveryHandoff,lastError:'still failed'}},
  {...kampoTask,gitOperationCheckpoint:{...kampoTask.gitOperationCheckpoint!,phase:'handoff_intent' as const}}
]) assert.equal(verifiedTargetVerifierCorrectiveDrift(candidate,kampoFork,kampoSource,kampoMain),false);
assert.equal(verifiedTargetVerifierCorrectiveDrift(kampoTask,kampoFork,{...kampoSource,files:[...kampoSource.files,{filename:'docs/unexpected.md',status:'modified'}]},kampoMain),false);
assert.equal(verifiedTargetVerifierCorrectiveDrift(kampoTask,kampoFork,kampoSource,{...kampoMain,files:kampoSource.files}),false);
assert.equal(verifiedTargetVerifierCorrectiveDrift(kampoTask,kampoFork,kampoSource,{...kampoMain,files:[{filename:'package.json',status:'modified'}]}),false);
assert.equal(verifiedTargetVerifierCorrectiveDrift(kampoTask,kampoFork,kampoSource,{...kampoMain,files:[{filename:'docs/other.md',status:'renamed'}]}),false);
assert.equal(verifiedTargetVerifierCorrectiveDrift(kampoTask,kampoFork,kampoSource,{...kampoMain,merge_base_commit:{sha:base}}),false);
console.log('Exact verifier retry preserves full corrective scope and disjoint combined-build gate');


// Dirty PR recovery: retain the original PR and review history, never force
// the old ref. An exact two-parent child proves the whole new main delta.
const dirtyPr={...releasePr,mergeable:false,mergeable_state:'dirty'};
const dirtyTask=ownedTask;
const conflictReceipt=correctiveConflictReceipt(dirtyTask,dirtyPr,'main',advancedMain,ownedWorker.files);
assert.ok(conflictReceipt?.startsWith(CORRECTIVE_MAIN_MERGE_MARKER));
assert.equal(correctiveConflictReceipt(dirtyTask,{...dirtyPr,mergeable:null},'main',advancedMain,ownedWorker.files),null);
assert.equal(correctiveConflictReceipt(dirtyTask,{...dirtyPr,mergeable_state:'unknown'},'main',advancedMain,ownedWorker.files),null);
assert.equal(correctiveConflictReceipt({...dirtyTask,executionClaim:task.executionClaim},dirtyPr,'main',advancedMain,ownedWorker.files),null);
assert.equal(correctiveConflictReceipt({...dirtyTask,gitOperationCheckpoint:{...dirtyTask.gitOperationCheckpoint!,phase:'started'}},dirtyPr,'main',advancedMain,ownedWorker.files),null);
assert.equal(correctiveConflictReceipt({...dirtyTask,history:[...dirtyTask.history,{actor:'seo_worker',event:'authorization_denied',detail:'denied',at:rollout}]},dirtyPr,'main',advancedMain,ownedWorker.files),null);
assert.equal(correctiveConflictReceipt(dirtyTask,dirtyPr,'main',advancedMain,[{filename:'src/content/unexpected.md',status:'modified'}]),null);
assert.equal(correctiveConflictReceipt(dirtyTask,dirtyPr,'main',advancedMain,[{filename:'src/content/article.md',status:'renamed'}]),null);
const previousHead=dirtyTask.deliveryHandoff.headSha!;
const correctedHead='e'.repeat(40);
const correctedTask={
 ...dirtyTask,executionClaim:task.executionClaim,
 deliveryHandoff:{...dirtyTask.deliveryHandoff,state:'push_pending',baseSha:previousHead,headSha:correctedHead,
  validationSummary:'Action-Ref-Handoff: v1\n'+CORRECTIVE_MAIN_MERGE_MARKER+'fresh main scope proof'},
 gitOperationCheckpoint:{...dirtyTask.gitOperationCheckpoint!,baseSha:previousHead,headSha:correctedHead,runId:task.executionClaim!.runId,detail:CORRECTIVE_MAIN_MERGE_MARKER+'same-run readback'},
 history:[...dirtyTask.history,{actor:'seo_delivery_controller',event:'delivery_failed',detail:conflictReceipt!,at:rollout},
   {actor:'chatgpt_seo_worker',event:'delivery_push_pending',detail:'Corrective same PR',at:rollout}]
} as SeoTaskRecord;
const correctedCommit={message:'[CF-Pages-Skip] corrective main merge',parents:[{sha:previousHead},{sha:advancedMain}]};
const correctedNet={...ownedWorker,ahead_by:3,merge_base_commit:{sha:advancedMain}};
const correctionGate=(t=correctedTask,p=dirtyPr,actual:string|null=previousHead,commit=correctedCommit,net=correctedNet,main=advancedMain)=>
 verifiedCorrectiveMainMerge(t,main,actual,p,'main',commit,net);
assert.equal(isCorrectiveMainMerge(correctedTask),true);
assert.equal(correctionGate(),true);
assert.equal(correctionGate(correctedTask,dirtyPr,null),false);
assert.equal(correctionGate(correctedTask,{...dirtyPr,number:36}),false);
assert.equal(correctionGate(correctedTask,{...dirtyPr,state:'closed'}),false);
assert.equal(correctionGate(correctedTask,dirtyPr,previousHead,{...correctedCommit,parents:correctedCommit.parents.slice(0,1)}),false);
assert.equal(correctionGate(correctedTask,dirtyPr,previousHead,{...correctedCommit,parents:[{sha:previousHead},{sha:base}]}),false);
assert.equal(correctionGate(correctedTask,dirtyPr,previousHead,correctedCommit,{...correctedNet,behind_by:1}),false);
assert.equal(correctionGate(correctedTask,dirtyPr,previousHead,correctedCommit,{...correctedNet,files:[{filename:'package.json',status:'modified'}]}),false);
assert.equal(correctionGate(correctedTask,dirtyPr,previousHead,correctedCommit,{...correctedNet,files:[{filename:'src/content/other.md',status:'modified'}]}),false);
assert.equal(correctionGate({...correctedTask,gitOperationCheckpoint:{...correctedTask.gitOperationCheckpoint!,paths:['src/content/other.md']}},dirtyPr,previousHead,correctedCommit,{...correctedNet,files:[{filename:'src/content/other.md',status:'modified'}]}),false);
assert.equal(correctionGate(correctedTask,dirtyPr,previousHead,correctedCommit,{...correctedNet,files:[{filename:'src/content/article.md',status:'deleted'}]}),false);
assert.equal(correctionGate({...correctedTask,history:correctedTask.history.filter(e=>e.event!=='delivery_failed')}),false);
assert.equal(correctionGate({...correctedTask,history:[...correctedTask.history,{actor:'seo_worker',event:'authorization_denied',detail:'denied',at:rollout}]}),false);
const correctedOpen={...correctedTask,executionClaim:null,deliveryHandoff:{...correctedTask.deliveryHandoff,state:'pr_open'}} as SeoTaskRecord;
assert.equal(correctionGate(correctedOpen,{...dirtyPr,mergeable:true,head:{...dirtyPr.head,sha:correctedHead}},correctedHead),true);
assert.equal(correctionGate(correctedOpen,{...dirtyPr,mergeable:true,head:{...dirtyPr.head,sha:correctedHead}},correctedHead,correctedCommit,correctedNet,base),false);
console.log('Dirty existing PR recovery preserves exact scope, old PR, and current-main ancestry');
const driftMain='f'.repeat(40);
const driftPr={...dirtyPr,mergeable:true,head:{...dirtyPr.head,sha:correctedHead}};
const disjointDelta={status:'ahead',ahead_by:2,behind_by:0,merge_base_commit:{sha:advancedMain},files:[{filename:'src/content/another.md',status:'modified'}]};
const driftGate=(t=correctedOpen,p=driftPr,d=disjointDelta,branch:string|null=correctedHead)=>
 verifiedCorrectiveReleaseDrift(t,driftMain,branch,p,'main',correctedCommit,correctedNet,d);
assert.equal(driftGate(),true);
assert.equal(driftGate(correctedTask),false);
assert.equal(driftGate(correctedOpen,{...driftPr,mergeable:false}),false);
assert.equal(driftGate(correctedOpen,driftPr,disjointDelta,previousHead),false);
assert.equal(driftGate(correctedOpen,driftPr,{...disjointDelta,merge_base_commit:{sha:base}}),false);
assert.equal(driftGate(correctedOpen,driftPr,{...disjointDelta,files:[{filename:'src/content/article.md',status:'modified'}]}),false);
assert.equal(driftGate(correctedOpen,driftPr,{...disjointDelta,files:[{filename:'package.json',status:'modified'}]}),false);
assert.equal(driftGate(correctedOpen,driftPr,{...disjointDelta,files:[{filename:'src/content/another.md',status:'renamed'}]}),false);
assert.equal(driftGate({...correctedOpen,history:[...correctedOpen.history,{actor:'seo_worker',event:'authorization_denied',detail:'denied',at:rollout}]}),false);
console.log('Disjoint post-correction main drift preserves the old receipt, exact PR, and rejects overlapping or protected paths');


/** Actual museum recovery: later chmod failure and a valid one-shot retry
 * must preserve the prior corrective-main receipt. The stored history
 * detail has no trailing LF although the handoff lastError had one. */
const museumId='a2a889c8-fbad-4f3c-8d10-fda6bdb5da2a';
const museumHead='7dc7c22ec2a1fb35a9faa320b1d6d813c1c7c628';
const museumBranch='seo/'+museumId,museumUrl='https://github.com/nomuonji/job-world/pull/42';
const museumPath='src/data/jobs/heritage.json',museumTarget='https://job.antonbase.com/jobs/museum-curator';
const museumFailure='Central site CI: chmod failed (1): chmod: No such file or directory';
const museumConflict={actor:'seo_delivery_controller',event:'delivery_failed',at:rollout,detail:CORRECTIVE_MAIN_MERGE_MARKER+JSON.stringify({branch:museumBranch,previousHead,mainAtConflict:advancedMain,prNumber:42,prUrl:museumUrl,paths:[museumPath]})};
const museumReconcile={actor:'seo_delivery_controller',event:'delivery_push_reconciled',at:rollout,detail:'Exact remote HEAD matched write-ahead checkpoint; promoted push_pending -> branch_ready for '+museumBranch+'@'+museumHead+'.'};
const museumOpened={actor:'seo_delivery_controller',event:'delivery_pr_opened',at:rollout,detail:'PR #42 opened for '+museumBranch+' -> main; central delivery will verify exact Git ref and mergeability without peripheral Actions.'};
const museumError={actor:'seo_delivery_controller',event:'delivery_failed',at:rollout,detail:museumFailure};
const museumRetryEvent={actor:'seo_delivery_controller',event:'central_ci_target_verifier_retry',at:rollout,detail:'Retrying PR #42 at exact '+museumHead+' once after the recorded central validator or isolated build defect was corrected; no Worker ref/source write.'};
const museumEvents=[museumConflict,{actor:'chatgpt_seo_worker',event:'delivery_push_pending',detail:'Corrective same PR',at:rollout},museumReconcile,museumOpened,museumError,museumRetryEvent];
const museumTask={...correctedOpen,id:museumId,repo:'nomuonji/job-world',siteId:'wiki-job-world',taskType:'revise',targetUrls:[museumTarget],
 deliveryHandoff:{...correctedOpen.deliveryHandoff,branch:museumBranch,headSha:museumHead,prNumber:42,prUrl:museumUrl},
 gitOperationCheckpoint:{...correctedOpen.gitOperationCheckpoint!,branch:museumBranch,headSha:museumHead,paths:[museumPath]},history:museumEvents} as SeoTaskRecord;
const museumPr={...driftPr,number:42,html_url:museumUrl,head:{sha:museumHead,ref:museumBranch}};
const museumCommit={...correctedCommit};
const museumNet={...correctedNet,files:[{filename:museumPath,status:'modified'}]};
const museumDrift={...disjointDelta,files:[{filename:'src/data/jobs/public.json',status:'modified'},{filename:'src/data/generated/stats.json',status:'modified'}]};
const museumGate=(t=museumTask,d=museumDrift)=>verifiedCorrectiveReleaseDrift(t,driftMain,museumHead,museumPr,'main',museumCommit,museumNet,d);
assert.equal(verifiedTargetVerifierRetryReceipt(museumTask),true);
assert.equal(museumGate(),true);
assert.equal(museumGate({...museumTask,history:museumEvents.slice(0,-1)}),false);
assert.equal(museumGate({...museumTask,history:museumEvents.map(e=>e===museumError?{...e,detail:'Central site CI: actual build failed'}:e)}),false);
assert.equal(museumGate({...museumTask,history:[...museumEvents,{...museumError,detail:'new failure'}]}),false);
assert.equal(museumGate({...museumTask,history:[...museumEvents,{actor:'seo_worker',event:'authorization_denied',detail:'denied',at:rollout}]}),false);
assert.equal(museumGate({...museumTask,history:museumEvents.filter(e=>e!==museumReconcile)}),false);
assert.equal(museumGate({...museumTask,history:[museumConflict,museumError,...museumEvents.slice(1)]}),false);
assert.equal(museumGate({...museumTask,history:[...museumEvents,museumRetryEvent]}),false);
assert.equal(museumGate(museumTask,{...museumDrift,files:[{filename:museumPath,status:'modified'}]}),false);
console.log('Corrective-main receipt survives exact recorded controller-only chmod retry; all other failures remain blocking.');
