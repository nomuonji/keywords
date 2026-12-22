import assert from 'node:assert/strict';
import {prepareDirectReceipt as make} from './seo-direct-receipt-plan.mjs';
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
