import assert from 'node:assert/strict';
import {prepareDirectReceipt as make,preflightFreshDelivery,planFreshIntakeGroups,planFreshIntakeGroupsFromCli,prepareCurioGalleryRepairReceipt} from './seo-direct-receipt-plan.mjs';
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
// A caller cannot grant the special historical repair with an observation
// or an optional top-level value on the ordinary receipt path.
assert.throws(()=>make({task:waiting,claimRunId,stage:'handed_off',now,
  verifiedCurioBase:sha('d'),observed:{...common,...verified,verifiedBaseBeforeMerge:sha('d'),
    verifiedCurioBase:sha('d'),combinedCiPassed:true}}),/verified original base/);
await assert.rejects(()=>prepareCurioGalleryRepairReceipt({task:waiting,claimRunId,now,
  evidence:{github:[],preview:{verified:true},publicArtifact:{verified:true}},note:'fixture'}),/unique exact GitHub request/);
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


// Fresh advisory grouping only. No production Task, receipt or score is an
// input. A historical failure shape is a counterfactual waiting-time test,
// NOT a prediction or permission to move the already claimed receipts.
{
 const origin='https://fixture.antonbase.com',u=s=>origin+'/'+s+'/',row=(id,planning='ordinary',paths=[id+'.md'],patch={})=>({
  url:u(id),paths,boundary:id,compatibility:'independent-md',planning,freshNoPriorDenial:true,scopeConfirmed:true,...patch});
 const observed={siteId:'fixture',repository:'fixture/site',origin,baseSha:sha('a'),ownershipScopeInspected:true,currentInventoryObserved:true,knownOwnedPaths:[],knownOwnedUrls:[],candidates:[]};
 const g=(candidates,patch={})=>planFreshIntakeGroups({observed:{...observed,candidates,...patch}});
 const kaeri=[row('reply'),row('consent','isolated'),row('planning'),row('abstract-conversation','isolated')];
 const a=g(kaeri);assert.equal(a.status,'proposal_only');
 const valid={...observed,candidates:kaeri};
 assert.deepEqual(planFreshIntakeGroupsFromCli({stage:'plan_groups',observed:valid}),a);
 for(const bad of [null,undefined,false,[],{},'invalid',{observed:null},{observed:valid,stage:'plan_groups'},{observed:valid,task:{status:'in_progress'}},{observed:valid,claimRunId:'old-run'},{observed:valid,score:.1},{observed:valid,now:null},{observed:valid,extra:undefined},{observed:valid,[Symbol('extra')]:1},Object.assign(Object.create({task:{status:'in_progress'}}),{observed:valid})])
   assert.equal(planFreshIntakeGroups(bad).status,'blocked');
 for(const bad of [null,undefined,[],{},'invalid',{observed:valid},{stage:'preflight',observed:valid},{stage:'plan_groups',observed:valid,task:{status:'in_progress'},claimRunId:'old-run'},{stage:'plan_groups',observed:valid,receipt:{}},{stage:'plan_groups',observed:valid,score:.1},{stage:'plan_groups',observed:valid,now:null},{stage:'plan_groups',observed:valid,extra:undefined}])
   assert.equal(planFreshIntakeGroupsFromCli(bad).status,'blocked');
 assert.deepEqual(a.groups.map(x=>x.targetUrls),[[u('reply'),u('planning')],[u('consent')],[u('abstract-conversation')]]);
 // Outcome of the previously observed 2/4 pass pattern, considered only
 // after grouping. The helper never accepts nor processes formal scores.
 const pass=new Set([u('reply'),u('planning')]);
 const releasable=groups=>groups.filter(xs=>xs.every(x=>pass.has(x))).flat().length;
 assert.equal(releasable([kaeri.map(x=>x.url)]),0);
 assert.equal(releasable(a.groups.map(x=>x.targetUrls)),2);
 const four=[row('A'),row('B'),row('C'),row('hard-comparison','isolated')];
 const f=g(four);assert.deepEqual(f.groups.map(x=>x.targetUrls),[[u('A'),u('B'),u('C')],[u('hard-comparison')]]);
 const three=new Set([u('A'),u('B'),u('C')]);
 const ready=groups=>groups.filter(xs=>xs.every(x=>three.has(x))).flat().length;
 assert.equal(ready([four.map(x=>x.url)]),0);assert.equal(ready(f.groups.map(x=>x.targetUrls)),3);
 // Existing fixed task cannot be re-scoped, regardless of pass history.
 const held=g(kaeri.map(x=>({...x,freshNoPriorDenial:false})));assert.equal(held.groups.length,0);assert.equal(held.held.length,4);
 const ten=Array.from({length:10},(_,i)=>row('item-'+i,i<8?'ordinary':'isolated'));
 assert.deepEqual(g(ten).groups.map(x=>x.targetUrls.length),[4,4,1,1]);
 const shared=[row('A','ordinary',['shared.json']),row('B','ordinary',['shared.json','bridge.md']),row('C','isolated',['bridge.md']),row('D','ordinary',['extra.md'],{boundary:'A'})];
 const joined=g(shared);assert.equal(joined.groups.length,1);assert.equal(joined.groups[0].planning,'isolated');assert.equal(joined.groups[0].targetUrls.length,4);
 assert.equal(g(shared,{knownOwnedPaths:['bridge.md']}).groups.length,0);assert.equal(g(shared,{knownOwnedPaths:['bridge.md']}).held[0].reason,'owned_scope');
 assert.equal(g(shared,{knownOwnedUrls:[u('C').replace(/\/$/,'')]}).groups.length,0);
 assert.equal(g([...shared.slice(0,3),{...shared[3],planning:'defer'}]).held[0].reason,'editorial_preparation_incomplete');
 const coherent=Array.from({length:5},(_,i)=>row('shared-'+i,'ordinary',['same.json']));assert.equal(g(coherent).groups[0].targetUrls.length,5);
 assert.equal(g(coherent).groups.length,1);
 const different=g([row('plain'),row('complex-other','ordinary',['other.md'],{compatibility:'other-renderer'})]);assert.equal(different.groups.length,2);
 const interleaved=g([row('plain'),row('other','ordinary',['other.md'],{compatibility:'other-renderer'}),row('plain-2')]);assert.deepEqual(interleaved.groups.map(x=>x.targetUrls),[[u('plain'),u('plain-2')],[u('other')]]);
 // Existing owners may own either side of a path-prefix collision.
 assert.equal(g([row('A','ordinary',['src/folder/file.md'])],{knownOwnedPaths:['src/folder']}).held[0].reason,'owned_scope');
 assert.equal(g([row('A','ordinary',['src/folder'])],{knownOwnedPaths:['src/folder/file.md']}).held[0].reason,'owned_scope');
 assert.equal(g([row('A','ordinary',['src/folder/file.md'])],{knownOwnedPaths:['src/folderish']}).groups.length,1);
 assert.equal(g([row('A','ordinary',['src/folder']),row('B','isolated',['src/folder/file.md'])]).status,'blocked');
 assert.equal(g([row('A','ordinary',['src/folder/file.md','src/folder'])]).status,'blocked');
 // Encoded unreserved characters and hex case only normalize the conflict key.
 const encodedA={...row('encoded-A'),url:origin+'/%41/'};
 assert.equal(g([row('A'),encodedA]).status,'blocked');
 assert.equal(g([encodedA],{knownOwnedUrls:[u('A')]}).held[0].reason,'owned_scope');
 assert.equal(g([row('A')],{knownOwnedUrls:[encodedA.url]}).held[0].reason,'owned_scope');
 assert.deepEqual(g([encodedA]).groups[0].targetUrls,[encodedA.url]);
 const jpUpper={...row('jp-upper'),url:origin+'/%E3%81%82/'},jpLower={...row('jp-lower'),url:origin+'/%e3%81%82/'};
 assert.equal(g([jpUpper,jpLower]).status,'blocked');
 assert.equal(g([jpLower],{knownOwnedUrls:[jpUpper.url]}).held[0].reason,'owned_scope');
 for(const path of ['/a%2Fb/','/a%2fb/','/a%5Cb/','/a%5cb/','/a%252Fb/','/a%25b/','/a%ZZ/','/a%/']){
   assert.equal(g([{...row('invalid-url'),url:origin+path}]).status,'blocked');
   assert.equal(g([row('A')],{knownOwnedUrls:[origin+path]}).status,'blocked');
 }
 assert.equal(g([row('A')],{knownOwnedPaths:Array(1)}).status,'blocked');
 assert.equal(g([row('A')],{knownOwnedUrls:Array(1)}).status,'blocked');
 const oversized=Array.from({length:2},(_,i)=>row('over-'+i,'ordinary',['bridge.json',...Array.from({length:26},(_,j)=>i+'-'+j+'.md')]));assert.equal(g(oversized).held[0].reason,'scope_exceeds_existing_contract');
 for(const bad of [
   [],[row('A'),{...row('B'),url:u('A').replace(/\/$/,'')}],
   [row('A','ordinary',['../bad'])],[{...row('A'),url:'https://other.antonbase.com/A/'}],
   [{...row('A'),url:u('A')+'?x=1'}],[{...row('A'),scopeConfirmed:false}],[{...row('A'),freshNoPriorDenial:undefined}],
   [{...row('A'),boundary:' unknown '}],[{...row('A'),compatibility:''}],[{...row('A'),taskId:'claimed-task'}],[{...row('A'),score:.1}]
 ])assert.equal(g(bad).status,'blocked');
 for(const patch of [{ownershipScopeInspected:false},{currentInventoryObserved:false},{baseSha:'bad'},{knownOwnedPaths:['../bad']},{knownOwnedUrls:['https://old.pages.dev/a/']},{siteId:1}])assert.equal(g(kaeri,patch).status,'blocked');
 assert.doesNotMatch(JSON.stringify(a),/"(?:claimRunId|expectedRevision|gitOperationCheckpoint|deliveryHandoff|resultCommitSha|status=completed)"/);
 console.log('offline fresh intake grouping: 2/4 + 3/4 waiting-pattern fixtures, 10 candidate cost-bound groups, shared/deferred/owned/unknown/old-task guards; proposal only');
}

// Exact separate same-task technical proof, never a fresh intake.
await import('./seo-unstarted-technical-reclaim-smoke.mjs');
