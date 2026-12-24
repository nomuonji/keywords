import assert from 'node:assert/strict';
import {prepareDirectReceipt as make,preflightFreshDelivery} from './seo-direct-receipt-plan.mjs';
const now='2026-01-01T01:00:00Z',claimRunId='test-fresh-run',sha=c=>c.repeat(40);
const t={id:'fixture',repo:'fixture/site',revision:2,status:'in_progress',deliveryHandoff:{state:'none'},
  executionClaim:{actor:'seo_worker',runId:claimRunId,expiresAt:'2026-01-01T02:00:00Z'},gitOperationCheckpoint:null,gitOperationCheckpointRequired:true,history:[]};
const common={authorizedFreshDirectTask:true,noPriorDenialOrUncertainWrite:true,note:'Fixture evidence.'};
const p=(task,stage,observed)=>make({task,claimRunId,stage,observed:{...common,...observed},now});
const start=p(t,'started',{baseSha:sha('a'),paths:['z.md','a.md'],transport:'prepared'});
const started={...t,revision:3,gitOperationCheckpoint:start.gitOperationCheckpoint};
const readback={verifiedHeadSha:sha('b'),verifiedParentSha:sha('a'),verifiedChangedPaths:['a.md','z.md'],verifiedCompleteTreeAndBlobs:true};
const intent=p(started,'handoff_intent',readback);
const waiting={...started,revision:4,gitOperationCheckpoint:intent.gitOperationCheckpoint};
for(const k of ['baseSha','runId','transport','branch','paths'])assert.deepEqual(intent.gitOperationCheckpoint[k],start.gitOperationCheckpoint[k]);
assert.deepEqual(intent.gitOperationCheckpoint.paths,['z.md','a.md']);
assert.equal(intent.expectedRevision,3);
assert.equal('deliveryHandoff' in intent,false);
const pr={number:1,merged:true,state:'closed',merged_at:now,html_url:'https://github.com/fixture/site/pull/1',
  merge_commit_sha:sha('c'),head:{sha:sha('b'),ref:'seo/fixture',repo:{full_name:'fixture/site'}},base:{ref:'main',repo:{full_name:'fixture/site'}}};
const verified={pr,verifiedDefaultBranch:'main',verifiedBaseBeforeMerge:sha('a'),verifiedMainContainsMergeSha:sha('c'),verifiedMergedFileBytes:true,verifiedRequiredChecksAndReleaseConditions:true};
const done=p(waiting,'handed_off',verified);
assert.equal(done.status,'completed');assert.equal(done.expectedRevision,4);assert.equal(done.resultCommitSha,sha('c'));
assert.equal(done.appendHistory.event,'direct_repository_batch_merged');assert.equal(done.gitOperationCheckpoint.phase,'handed_off');
assert.equal(done.deliveryHandoff.state,'merged');assert.equal(done.deliveryHandoff.prUrl,pr.html_url);
assert.equal(done.deliveryHandoff.headSha,sha('b'));assert.equal(done.deliveryHandoff.baseSha,sha('a'));
assert.ok(done.deliveryHandoff.validationSummary.startsWith('Direct-Repo-Batch: v1\n'));
assert.ok(done.gitOperationCheckpoint.detail.startsWith('Direct-Repo-Batch: v1\n'));assert.equal('deploymentVerification' in done,false);
for(const changed of [{transport:'verified_branch'},{paths:['a.md','z.md']},{verifiedParentSha:sha('d')},{verifiedChangedPaths:['a.md']},{noPriorDenialOrUncertainWrite:false}]){
  assert.throws(()=>p(started,'handoff_intent',{...readback,...changed}),/Do not submit/);
}
for(const changed of [{pr:{...pr,merged:false}},{pr:{...pr,head:{...pr.head,sha:sha('d')}}},{appendHistory:{event:'merged_ci_pass'}},
  {gitOperationCheckpoint:null},{verifiedMergedFileBytes:false},{verifiedBaseBeforeMerge:sha('d')},{verifiedMainContainsMergeSha:sha('a')}]) {
  assert.throws(()=>p(waiting,'handed_off',{...verified,...changed}),/Do not submit/);
}
for(const changed of [{gitOperationCheckpoint:{...waiting.gitOperationCheckpoint,detail:'Direct-Repo-Batch: v1\nold untouched task'}},
  {gitOperationCheckpoint:{...waiting.gitOperationCheckpoint,runId:'other-run'}},{executionClaim:{...t.executionClaim,expiresAt:now}},
  {recoveryRequired:true},{deliveryHandoff:{state:'push_pending'}},{history:[{event:'authorization_denied'}]},{repo:'nomuonji/moteru-lab'}]){
  assert.throws(()=>p({...waiting,...changed},'handed_off',verified),/Do not submit/);
}
assert.throws(()=>p(started,'handed_off',verified),/saved intent/);
console.log('offline fresh direct receipt plan: positive sequence, immutable identity, exact terminal envelope and fail-closed cases passed');

const fresh={...t,status:'ready',revision:1,executionClaim:null,gitOperationCheckpoint:null,gitOperationCheckpointRequired:false};
const pre={authorizedRunnerObserved:true,noPriorDenialOrUncertainWrite:true,lane:'direct',
  transport:'prepared',actualActor:'fixture-dot-normal',baseSha:sha('a'),paths:['article.md'],
  ownershipScopeInspected:true,knownOwnedPaths:[],selectedLaneCapabilitiesObserved:true,requiredValidationPlanObserved:true};
const diag=(task=fresh,changes={})=>preflightFreshDelivery({task,observed:{...pre,...changes}});
const ok=(result)=>{assert.equal(result.status,'shape_preflight_ok');assert.equal('id' in result,false);assert.equal('gitOperationCheckpoint' in result,false);assert.equal('actor' in result,false);};
const blocked=(result,reason)=>{assert.equal(result.status,'blocked');assert.match(result.reason,reason);assert.equal('gitOperationCheckpoint' in result,false);assert.equal('actor' in result,false);};
const before=JSON.stringify({fresh,pre});ok(diag());assert.equal(JSON.stringify({fresh,pre}),before);
ok(diag(fresh,{transport:'verified_branch'}));
ok(diag({...fresh,status:'issued'}));
blocked(diag(fresh,{lane:'central'}),/Central fallback requires a canonical SEO Worker claim/);
ok(diag(fresh,{lane:'central',actualActor:'seo_worker'})); // synthetic fixture ONLY; no authorization implied
ok(diag(fresh,{lane:'central',actualActor:'chatgpt_seo_worker',transport:'verified_branch'}));
blocked(diag(fresh,{lane:'central',actualActor:'seo_worker',authorizedRunnerObserved:false}),/authorized runner/);
blocked(diag(fresh,{lane:'central',actualActor:'seo_worker',paths:['.github/workflows/ci.yml']}),/independent authorized review/);
blocked(diag(fresh,{lane:'central',actualActor:'seo_worker',paths:['foo/../bar.md']}),/Unsafe/);
blocked(diag(fresh,{paths:['src/data/worstEncounters.json'],knownOwnedPaths:['src/data/worstEncounters.json']}),/conflicting source path/);
ok(diag(fresh,{paths:['src/data/another.json'],knownOwnedPaths:['src/data/worstEncounters.json']}));
blocked(diag(fresh,{ownershipScopeInspected:false}),/scope inspection/);
blocked(diag(fresh,{knownOwnedPaths:undefined}),/scope inspection/);
blocked(diag(fresh,{selectedLaneCapabilitiesObserved:false}),/capabilities/);
blocked(diag(fresh,{requiredValidationPlanObserved:false}),/validation plan/);
blocked(diag(fresh,{noPriorDenialOrUncertainWrite:false}),/denial/);
blocked(diag({...fresh,status:'cancelled',history:[{event:'safety_write_rejected_task_cancelled'}]}),/not fresh intake/);
blocked(diag({...fresh,deliveryHandoff:{state:'push_pending'}}),/not fresh intake/);
blocked(diag({...fresh,gitOperationCheckpoint:{phase:'handoff_intent',transport:'verified_branch'}}),/not fresh intake/);
blocked(diag({...fresh,executionClaim:t.executionClaim}),/not fresh intake/);
blocked(diag({...fresh,history:[{event:'authorization_denied'}]}),/not fresh intake/);
blocked(diag({...fresh,repo:'nomuonji/moteru-lab'}),/site-specific/);
blocked(diag(fresh,{baseSha:'a'}),/exact paths/);
blocked(diag(fresh,{paths:['article.md','article.md']}),/exact paths/);
blocked(diag(fresh,{lane:undefined}),/selected lane/);
blocked(diag({...fresh,revision:0}),/identity\/revision/);
blocked(diag(fresh,{actualActor:' fixture-dot-normal'}),/actual actor/);
blocked(diag(fresh,{actualActor:'a'.repeat(121)}),/actual actor/);
blocked(diag({...fresh,executionClaim:undefined}),/not fresh intake/);
blocked(diag({...fresh,history:[null]}),/not fresh intake/);
console.log('offline fresh delivery diagnosis: 30 fixtures (lane, actual actor, existing handoff/refusal, scope, unknown and capability), no mutation or authorization args');

// New-intake diagnosis must not lose historical ownership when current fields
// appear blank, nor apply central-only protected file rules to direct paths.
for (const event of ['worker_claimed','git_operation_started','git_checkpoint_started','git_checkpoint_handoff_intent','delivery_branch_push_pending','direct_repository_batch_merged'])
  blocked(diag({...fresh,history:[{event}]}),/not fresh intake/);
for (const path of ['../bad','/absolute','foo/./a','foo//a','foo/','foo\\a','foo\0a'])
  blocked(diag(fresh,{paths:[path]}),/Unsafe/);
ok(diag({...fresh,history:[{event:'planner_note'},{event:'preflight_git_objects_unavailable'}]}));
ok(diag(fresh,{paths:['.github/workflows/ci.yml']}));
blocked(diag(fresh,{knownOwnedPaths:['../bad']}),/scope inspection/);
console.log('offline fresh delivery diagnosis: additional 16 explicit history/path boundary cases passed');

// Exact historical aliases, independently observed in retained task receipts.
for (const event of ['git_started','git_handoff_intent','git_operation_handoff_intent'])
  blocked(diag({...fresh,history:[{event}]}),/not fresh intake/);
console.log('offline fresh delivery diagnosis: 3 historical literal aliases passed');
