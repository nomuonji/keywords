import assert from 'node:assert/strict';
import { miaiRecoveryFixture, observeMiaiMergedRecovery, settledMiaiRecoveryRecord, witnessedMiaiRecoveredCompletion, exactMiaiRecoveryCandidate, MIAI_MERGED_RECOVERY_EVENT, witnessedMiaiRecoveredReleaseAt, miaiRecoveryIntroduction, miaiRecoveryIntroductionCommit } from '../packages/commands/src/seo-miai-merged-recovery.js';
import { field, firestoreEditorialCohortReadOnce, EDITORIAL_SCOPE_TASK_PROJECTION, EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION } from '../packages/db/src/firestore.js';
import { siteEditorialWorklist, editorialMixedTaskEvidence, editorialCohortQuery, readEditorialCohort, createEditorialCohortReadBudget } from '../packages/commands/src/editorial-site-worklist.js';
import { canonicalKey,type EditorialTriage } from '../packages/commands/src/editorial-public-triage.js';
import { CLEF_REPAIR_RUBRIC } from '../packages/commands/src/editorial-repair-queue.js';

const old={...miaiRecoveryFixture(),executionSummary:'Historical advisory misses .3801 .3937 .3042 .2115 .6437; not a pass'};
const cp=old.gitOperationCheckpoint!, repo=old.repo, base=cp.baseSha, head=cp.headSha!, branch=cp.branch, path=cp.paths[0]!;
const merge='814477b80f97507adc951f8165e32b35a46a34a5', tree='415f5337d0240dc011932110c01c09504cf17a5f',
 blob='800b534a0154ec3885f247a57e0c34fb3a9282e4', oldBlob='3f295fe39e9d073fa9fc140baf75b4f8f40b680c';
const main='979e725714a5179a6b6068b6f2f28ddfac103a0e', site={id:old.siteId,repository:repo,status:'active',productionUrl:'https://miai.antonbase.com/',deploymentProvider:'cloudflare_pages'};
const now=Date.now()-500,at=new Date(now-1000).toISOString();
const ref=(r:string,s:string)=>({ref:r,object:{type:'commit',sha:s}});
const pr={number:52,html_url:'https://github.com/'+repo+'/pull/52',state:'closed',merged:true,merged_at:'2026-12-15T23:35:34Z',
 merge_commit_sha:merge,draft:false,changed_files:1,body:'Sites Operator implementation task: '+old.id+'\n\nEvidence',
 head:{sha:head,ref:branch,repo:{full_name:repo}},base:{sha:base,ref:'main',repo:{full_name:repo}}};
const files=[{filename:path,status:'modified',sha:blob}];
const compare=(ancestor:string,ahead_by:number,f:any=undefined)=>({status:'ahead',ahead_by,behind_by:0,merge_base_commit:{sha:ancestor},files:f});
const urls={
 '':{full_name:repo,default_branch:'main',archived:false},
 '/git/ref/heads/main':ref('refs/heads/main',main),
 ['/git/matching-refs/heads/'+branch]:[ref('refs/heads/'+branch,head)],
 ['/pulls?state=all&head='+encodeURIComponent('nomuonji:'+branch)+'&base=main&per_page=100']:[{number:52}],
 '/pulls/52':pr,
 ['/git/commits/'+head]:{sha:head,tree:{sha:tree},parents:[{sha:base}]},
 ['/git/commits/'+merge]:{sha:merge,tree:{sha:tree},parents:[{sha:base}]},
 ['/compare/'+base+'...'+head]:compare(base,1,files),
 '/pulls/52/files?per_page=100':files,
 ['/compare/'+merge+'...'+main]:compare(merge,42),
 ['/contents/'+path+'?ref='+base]:{type:'file',path,sha:oldBlob},
 ['/contents/'+path+'?ref='+head]:{type:'file',path,sha:blob},
 ['/contents/'+path+'?ref='+merge]:{type:'file',path,sha:blob},
 ['/contents/'+path+'?ref='+main]:{type:'file',path,sha:blob},
 '/pulls/52/reviews?per_page=100':[]
};
const deploy={sha:main,at:'2026-12-28T12:28:29.532664Z',pagesDeploymentId:'68863dc5-6064-4d77-a27b-d73a516ba1bc',pagesCompletedAt:'2026-12-28T12:28:29.532664Z'};
const detail='public HTTP/body/canonical passed for 5 HTML target(s); 0 sitemap XML target(s) checked; explicit text/link acceptance checked';
let requests:string[]=[],prodCalls=0,publicCalls=0;
const defaultRead=async(p:string)=>{requests.push(p);assert.ok(Object.hasOwn(urls,p),p);return structuredClone((urls as Record<string,unknown>)[p]);};
const production=async(...args:any[])=>{prodCalls++;assert.equal(args[0].resultCommitSha,merge);assert.equal(args[1].repository,repo);return structuredClone(deploy);};
const publicAccept=async(task:any,origin:string)=>{publicCalls++;assert.deepEqual(task.acceptanceChecks,old.acceptanceChecks);assert.deepEqual(task.targetUrls,old.targetUrls);assert.equal(origin,site.productionUrl);return detail;};
const observe=(task=old,s=site,read=defaultRead,p:any=production,accept:any=publicAccept)=>observeMiaiMergedRecovery(task,s,read,p,accept,now);
assert.equal(exactMiaiRecoveryCandidate(old,now),true);
const introBefore='1'.repeat(40),introSha='2'.repeat(40);
const intro={ref:'refs/heads/main',repository:{full_name:'nomuonji/keywords'},before:introBefore,after:introSha,head_commit:{id:introSha,message:'Settle one proven Miai historical merge without replaying expired ownership (#507)\n\nBody'}};
const wake=miaiRecoveryIntroduction(intro)!;
assert.deepEqual(wake,{sha:introSha,before:introBefore});
assert.equal(miaiRecoveryIntroduction({...intro,ref:'refs/heads/other'}),null);
assert.equal(miaiRecoveryIntroduction({...intro,head_commit:{...intro.head_commit,message:'other'}}),null);
assert.equal(miaiRecoveryIntroduction({...intro,head_commit:{...intro.head_commit,id:'3'.repeat(40)}}),null);
assert.equal(miaiRecoveryIntroduction({...intro,repository:{full_name:'other/keywords'}}),null);
const introFiles=['packages/commands/src/seo-miai-merged-recovery.ts','scripts/seo-miai-merged-recovery-smoke.ts','packages/commands/src/remote-site-operations.ts','packages/commands/src/editorial-site-worklist.ts','scripts/seo-delivery-controller.ts','scripts/seo-publication-verifier.ts','scripts/seo-publication-evidence.ts','scripts/editorial-public-triage-batch.ts','packages/db/src/firestore.ts','scripts/editorial-release-lookup-smoke.ts','package.json'].map((filename,i)=>({filename,status:i<2?'added':'modified',sha:'a'.repeat(40)}));
const introCommit={sha:introSha,parents:[{sha:introBefore}],files:introFiles};
assert.equal(miaiRecoveryIntroductionCommit(wake,introCommit),true);
assert.equal(miaiRecoveryIntroductionCommit(wake,{...introCommit,files:undefined}),false);
assert.equal(miaiRecoveryIntroductionCommit(wake,{...introCommit,sha:'3'.repeat(40)}),false);
assert.equal(miaiRecoveryIntroductionCommit(wake,{...introCommit,parents:[{sha:'3'.repeat(40)}]}),false);
assert.equal(miaiRecoveryIntroductionCommit(wake,{...introCommit,files:[...introFiles,{filename:'extra',status:'added',sha:'a'.repeat(40)}]}),false);
assert.equal(miaiRecoveryIntroductionCommit(wake,{...introCommit,files:[{...introFiles[0],status:'modified'},...introFiles.slice(1)]}),false);
assert.equal(miaiRecoveryIntroductionCommit(wake,{...introCommit,files:[introFiles[0],introFiles[0],...introFiles.slice(2)]}),false);
const proof=await observe();
assert.ok(proof);assert.equal(proof.mainSha,main);assert.equal(prodCalls,2);assert.equal(publicCalls,1);
const record=settledMiaiRecoveryRecord(old,proof,at)!;
assert.ok(record);assert.equal(record.status,'completed');assert.equal(record.revision,5);assert.equal(record.resultCommitSha,merge);
assert.equal(record.executionClaim,null);assert.equal(record.gitOperationCheckpoint?.phase,'handed_off');assert.equal(record.gitOperationCheckpoint?.runId,cp.runId);
assert.equal(record.gitOperationCheckpoint?.detail,cp.detail);assert.equal(record.deliveryHandoff.state,'merged');
assert.equal(record.deploymentVerification.status,'verified');assert.equal(record.deploymentVerification.deployedCommitSha,main);
assert.equal(record.executionSummary,old.executionSummary);assert.deepEqual(record.history.slice(0,4),old.history);
assert.equal(record.history[4]?.event,MIAI_MERGED_RECOVERY_EVENT);assert.ok(witnessedMiaiRecoveredCompletion(record));
assert.equal(record.deploymentVerification.checkedAt,at);
assert.equal(witnessedMiaiRecoveredReleaseAt(record),Date.parse(deploy.at)+1);
assert.notEqual(witnessedMiaiRecoveredReleaseAt(record),Date.parse(at));
for(const changed of [{...proof,deployedAt:'invalid'},{...proof,deployedAt:at},{...proof,deployedAt:undefined}]){
  const r={...record,history:[...record.history.slice(0,4),{...record.history[4]!,detail:JSON.stringify(changed)}]};
  assert.equal(witnessedMiaiRecoveredReleaseAt(r),null);
}
assert.equal(settledMiaiRecoveryRecord(record,proof,at),null);
assert.equal(settledMiaiRecoveryRecord(old,{...proof,blob:'f'.repeat(40)},at),null);
assert.equal(settledMiaiRecoveryRecord(old,{...proof,mainSha:'a'.repeat(40)},at),null);
assert.equal(witnessedMiaiRecoveredCompletion({...record,deploymentVerification:{...record.deploymentVerification,deployedCommitSha:'a'.repeat(40)}}),false);
assert.equal(witnessedMiaiRecoveredCompletion({...record,history:[...record.history,{actor:'worker',at,event:'git_operation_started',detail:'later write'}]}),false);
assert.equal(witnessedMiaiRecoveredCompletion({...record,id:'other'}),false);
assert.equal(witnessedMiaiRecoveredCompletion({...record,gitOperationCheckpoint:{...record.gitOperationCheckpoint!,detail:'rewritten prior intent'}}),false);
const before=requests.length;
for(const task of [{...old,revision:5},{...old,id:'unrelated'},{...old,repo:'other/repo'},
 {...old,executionClaim:{...old.executionClaim!,expiresAt:new Date(now+60000).toISOString()}},
 {...old,deliveryHandoff:{...old.deliveryHandoff,state:'pr_open' as const}},
 {...old,history:[...old.history,{at,actor:'worker',event:'safety_write_rejected',detail:'refused'}]},
 {...old,history:[...old.history,{at,actor:'worker',event:'unknown',detail:'unknown'}]},
 {...old,gitOperationCheckpoint:{...cp,paths:['src/data/other.json']}},
 {...old,acceptanceChecks:[]}
 ])assert.equal(await observe(task),null);
assert.equal(await observe(old,{...site,productionUrl:'https://wrong.example/'}),null);
assert.equal(requests.length,before,'ineligible records perform zero remote reads');
const negative=async(p:string,replacement:any)=>assert.equal(await observe(old,site,async x=>x===p?replacement:defaultRead(x)),null,p);
await negative('/pulls/52',{...pr,merged:false,state:'open'});
await negative('/pulls/52',{...pr,head:{...pr.head,sha:'a'.repeat(40)}});
await negative('/pulls/52',{...pr,base:{...pr.base,repo:{full_name:'other/repo'}}});
await negative('/pulls/52',{...pr,merge_commit_sha:'a'.repeat(40)});
await negative('/pulls/52/files?per_page=100',[...files,{filename:'another',status:'added',sha:blob}]);
await negative('/pulls/52/reviews?per_page=100',[{state:'CHANGES_REQUESTED'}]);
await negative('/pulls?state=all&head='+encodeURIComponent('nomuonji:'+branch)+'&base=main&per_page=100',[{number:52},{number:53}]);
await negative('/git/commits/'+merge,{sha:merge,tree:{sha:'a'.repeat(40)},parents:[{sha:base}]});
await negative('/compare/'+merge+'...'+main,{status:'diverged',behind_by:1,ahead_by:42,merge_base_commit:{sha:base}});
await negative('/contents/'+path+'?ref='+main,{type:'file',path,sha:'a'.repeat(40)});
await negative('/contents/'+path+'?ref='+merge,{type:'file',path,sha:'a'.repeat(40)});
await negative('/git/matching-refs/heads/'+branch,[ref('refs/heads/'+branch,'a'.repeat(40))]);
assert.equal(await observe(old,site,defaultRead,async()=>({...deploy,sha:'a'.repeat(40)})),null);
assert.equal(await observe(old,site,defaultRead,async()=>({...deploy,pagesDeploymentId:undefined})),null);
assert.equal(await observe(old,site,defaultRead,async()=>({...deploy,pagesCompletedAt:undefined})),null);
assert.equal(await observe(old,site,defaultRead,async()=>({...deploy,at:'2026-02-31T00:00:00Z',pagesCompletedAt:'2026-02-31T00:00:00Z'})),null);
assert.equal(await observe(old,site,defaultRead,async()=>({...deploy,pagesCompletedAt:'2026-12-28T12:28:03.932593Z'})),null);
assert.equal(await observe(old,site,defaultRead,production,async()=> 'public_acceptance_text_missing'),null);
let prov=0;
assert.equal(await observe(old,site,defaultRead,async()=>++prov===1?deploy:{...deploy,pagesDeploymentId:'11111111-1111-1111-1111-111111111111'}),null);
let mainReads=0;
assert.equal(await observe(old,site,async p=>p==='/git/ref/heads/main'&&++mainReads===2?ref('refs/heads/main','a'.repeat(40)):defaultRead(p)),null);
await assert.rejects(observe(old,site,async()=>{throw Error('GitHub HTTP 429')}),/429/);

// Exercise the actual bounded 13-field ownership projection, without any
// new query field or any Clef score rewrite. This is the actual old five URL
// scope plus one unrelated actionable URL with a fresh failure.
const other=site.productionUrl+'deai-wa-saiaku/independent/';
const capturedAt=new Date(now-3000).toISOString(),observedAt=new Date(now-86400000).toISOString();
const all=[...old.targetUrls,other],risks=[.3801,.3937,.3042,.2115,.6437,.291];
const dates=all.map((_,i)=>i===0?'2026-12-27T00:00:00.000Z':observedAt);
const raw:EditorialTriage={status:'sampled',capturedAt,cursor:null,inventoryCount:all.length,attempted:0,scored:0,
 queue:all.map((url,i)=>({url,observedAt:dates[i]!,excerptSha:'a'.repeat(64),valueRisk:risks[i]!,claimRisk:.1})),
 visits:all.map((url,i)=>({key:canonicalKey(url),at:dates[i]!,scoredAt:dates[i]!,fullSha:'b'.repeat(64),
  excerptSha:'a'.repeat(64),valueRisk:risks[i]!,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC,routingObservation:{inventorySeenAt:capturedAt}})),
 queueRouting:{policyVersion:'clef-repair-v2',rubricVersion:CLEF_REPAIR_RUBRIC,capturedAt,inventoryComplete:true,heldLookupComplete:false,
  releaseLookupComplete:false,unscoredInInventory:0,heldInScope:0,heldScoreKeys:[],manualHoldKeys:[]}};
// The actual daily 12-field cohort and its compatibility primary adapter
// both retain the observed production end, not the newer audit timestamp.
// No additional scope read or articleIds projection is used.
const parent='projects/fixture/databases/(default)/documents/seoTasks';
const doc=(task:any,keys:readonly string[])=>({name:parent+'/'+task.id,fields:Object.fromEntries(keys.filter(k=>Object.hasOwn(task,k)).map(k=>[k,field(task[k])]))});
const query=editorialCohortQuery([site.id]);
assert.deepEqual(query.structuredQuery.select.fields.map(f=>f.fieldPath),EDITORIAL_SCOPE_TASK_PROJECTION);
const aborted=AbortSignal.abort();
await assert.rejects(firestoreEditorialCohortReadOnce(query,aborted),(e:any)=>e?.name==='AbortError');
const badProjection=structuredClone(query);badProjection.structuredQuery.select.fields=badProjection.structuredQuery.select.fields.slice(0,10);
await assert.rejects(firestoreEditorialCohortReadOnce(badProjection,aborted),/not_editorial_cohort_read/);
const badCap=structuredClone(query);badCap.structuredQuery.limit=201;
await assert.rejects(firestoreEditorialCohortReadOnce(badCap,aborted),/not_editorial_cohort_read/);
const rows=(task:any,keys:readonly string[]=EDITORIAL_SCOPE_TASK_PROJECTION)=>[{document:doc(task,keys),readTime:new Date(now).toISOString()}];
const releaseTime=Date.parse(deploy.at)+1;
const daily=readEditorialCohort(rows(record),[site],now,now,query,parent,true);
assert.equal(daily.status,'sampled');assert.equal(daily.bySite.get(site.id)?.releases?.get(canonicalKey(all[1]!)),releaseTime);
const budget=createEditorialCohortReadBudget(async()=>({response:rows(record),expectedParent:parent}),()=>now);
assert.equal((await budget.read([site]))?.evidence.bySite.get(site.id)?.releases?.get(canonicalKey(all[1]!)),releaseTime);
const malformedRows=rows(record).map(r=>({...r,done:false}));
const badBudget=createEditorialCohortReadBudget(async()=>({response:malformedRows,expectedParent:parent}),()=>now);
const malformed=await badBudget.read([site]);
assert.equal(malformed?.evidence.bySite.get(site.id)?.releases.size??0,0);
assert.ok(!malformed?.evidence.completeSiteIds.includes(site.id));
assert.equal(readEditorialCohort(malformedRows,[site],now,now,query,parent,true).status,'unavailable');
assert.equal(readEditorialCohort(rows(record).map(r=>({...r,nextPageToken:'partial'})),[site],now,now,query,parent,true).status,'unavailable');
const capped=readEditorialCohort(rows(record),[site],now,now,editorialCohortQuery([site.id],undefined,1),parent,true);
assert.equal(capped.bySite.get(site.id)?.releases.size??0,0);
const missing=readEditorialCohort(rows(record,EDITORIAL_SCOPE_TASK_PROJECTION.slice(0,10)),[site],now,now,query,parent,true);
assert.equal(missing.bySite.get(site.id)?.releases.size,0);assert.equal(missing.bySite.get(site.id)?.blocked.size,5);
const wrongParent=readEditorialCohort(rows(record),[site],now,now,query,'projects/foreign/databases/(default)/documents/seoTasks',true);
assert.equal(wrongParent.status,'unavailable');
assert.equal(editorialMixedTaskEvidence(record,site,now,doc(record,EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION),parent)?.releases?.get(canonicalKey(all[1]!)),releaseTime);
assert.equal(editorialMixedTaskEvidence(record,site,now)?.releases.size,0);
assert.equal(editorialMixedTaskEvidence(record,site,now)?.blocked.size,5);
assert.equal(editorialMixedTaskEvidence(record,site,now,doc(record,EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION),parent+'/foreign')?.releases.size,0);
// Simulate the exact numeric max that the existing daily renderer persists.
const observedReleases=daily.bySite.get(site.id)!.releases;
raw.visits=raw.visits!.map(v=>{const n=observedReleases.get(v.key);return n?{...v,routingObservation:{...v.routingObservation!,lastKnownReleaseAt:n}}:v;});
const snapshotBefore=JSON.stringify(raw);
const loadScope=(task:any)=>siteEditorialWorklist(site.id,site.productionUrl,raw,async body=>{
 assert.deepEqual(body.structuredQuery.select.fields.map((f:any)=>f.fieldPath),EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION);
 return [{document:{name:'projects/fixture/databases/(default)/documents/seoTasks/'+task.id,
   fields:Object.fromEntries(EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.filter(k=>Object.hasOwn(task,k)).map(k=>[k,field(task[k])]))},
  readTime:new Date(now).toISOString()}];
},now,repo,async()=>null,names=>names.length===1);
const beforeScope:any=await loadScope(old);
assert.equal(beforeScope.taskOwnershipSnapshot?.rows[0]?.protectedScope,true);
const afterScope:any=await loadScope(record);
assert.equal(afterScope.taskOwnershipSnapshot?.rows[0]?.priorOperationUnresolved,false);
assert.equal(afterScope.taskOwnershipSnapshot?.rows[0]?.protectedScope,false);
assert.equal(afterScope.scopedRepairQueue?.counts?.clefPassCurrent,0);
assert.equal(afterScope.scopedRepairQueue?.counts?.held,0);
assert.equal(afterScope.scopedRepairQueue?.counts?.recheck,1);
assert.equal(afterScope.scopedRepairQueue?.counts?.actionable,5);
assert.deepEqual(new Set(afterScope.activeReviewQueue.map((x:any)=>x.url)),new Set(all.slice(1)));
assert.equal(JSON.stringify(raw),snapshotBefore);
const tampered:any=await loadScope({...record,deploymentVerification:{...record.deploymentVerification,detail:'unproved descendant receipt'}});
assert.equal(tampered.taskOwnershipSnapshot?.rows[0]?.protectedScope,true);
const forgedSame:any=await loadScope({...record,deploymentVerification:{...record.deploymentVerification,deployedCommitSha:merge,detail:'forged reserved receipt'}});
assert.equal(forgedSame.taskOwnershipSnapshot?.rows[0]?.protectedScope,true);
const {seoTaskUpdate,reconcileExactMiaiMergedRecovery}=await import('../packages/commands/src/remote-site-operations.js');
await assert.rejects(seoTaskUpdate({id:old.id,expectedRevision:4,appendHistory:{actor:'worker',event:MIAI_MERGED_RECOVERY_EVENT,detail:'forged'}}),/reserved for the internal verified controller/);
assert.equal(await reconcileExactMiaiMergedRecovery('other',4),null);
assert.equal(await reconcileExactMiaiMergedRecovery(old.id,5),null);
console.log('Exact Miai already-merged recovery fixture: actual typed receipt, 13-field ownership release, no Clef score change, 30+ fail-closed cases.');
