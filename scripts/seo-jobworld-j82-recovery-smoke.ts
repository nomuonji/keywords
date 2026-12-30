import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { jobWorldJ82RecoveryFixture, observeJobWorldJ82MergedRecovery, settledJobWorldJ82RecoveryRecord, witnessedJobWorldJ82RecoveredCompletion, exactJobWorldJ82RecoveryCandidate, JOBWORLD_J82_RECOVERY_EVENT, witnessedJobWorldJ82RecoveredReleaseAt, j82RecoveryIntroduction, j82RecoveryIntroductionCommit } from '../packages/commands/src/seo-miai-merged-recovery.js';
import { field, firestoreEditorialCohortReadOnce, EDITORIAL_SCOPE_TASK_PROJECTION, EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION } from '../packages/db/src/firestore.js';
import { siteEditorialWorklist, editorialMixedTaskEvidence, editorialCohortQuery, readEditorialCohort, createEditorialCohortReadBudget } from '../packages/commands/src/editorial-site-worklist.js';
import { canonicalKey,type EditorialTriage } from '../packages/commands/src/editorial-public-triage.js';
import { CLEF_REPAIR_RUBRIC } from '../packages/commands/src/editorial-repair-queue.js';

const old=jobWorldJ82RecoveryFixture();
const cp=old.gitOperationCheckpoint!, repo=old.repo, base=cp.baseSha, head=cp.headSha!, branch=cp.branch, path=cp.paths[0]!;
const merge='ecffb654a7dd8f733e536dc539174ba23908ab1e', tree='136f0671c579dde00a6ce47519e1c56387007c63',
 blob='e521dd325c55018aa3c9c5115d2bfeac1b2e48bb', oldBlob='45b540e5475ddd08167bbdbc86ac5470fd90f4cb';
const main='9515b7afbf87cb4abc020d8999ad2352bd6e564a', site={id:old.siteId,repository:repo,status:'active',productionUrl:'https://job.antonbase.com/',deploymentProvider:'cloudflare_pages'};
const now=Date.parse('2026-12-30T09:00:00.000Z'),at=new Date(now-1000).toISOString();
const ref=(r:string,s:string)=>({ref:r,object:{type:'commit',sha:s}});
const pr={number:82,html_url:'https://github.com/'+repo+'/pull/82',state:'closed',merged:true,merged_at:'2026-12-29T16:57:09Z',
 merge_commit_sha:merge,draft:false,changed_files:1,body:"## 内容\nロープ高所作業の法令上の範囲と例外、下水道管路調査の方法と資格認定を公的資料に沿って修正しました。\n\n## 検証\n- infrastructure.json の対象2レコード以外は変更なし\n- build-data / validate: ERROR 0、既存 WARN 15\n- 全文 Clef v3 valueRisk 0.1073 / 0.0830\n- 本文と原典リンクを照合済み",
 head:{sha:head,ref:branch,repo:{full_name:repo}},base:{sha:base,ref:'main',repo:{full_name:repo}}};
const files=[{filename:path,status:'modified',sha:blob}];
const compare=(ancestor:string,ahead_by:number,f:any=undefined)=>({status:'ahead',ahead_by,behind_by:0,merge_base_commit:{sha:ancestor},files:f});
const currentBlob='512f5696a6261ea69390273bf3f96d4786467ede';
const source=JSON.parse(readFileSync(new URL('./fixtures/jobworld-j82-recovery-source.json',import.meta.url),'utf8')) as {base:string;head:string;current:string};
const content=(text:string,sha:string)=>{const b=Buffer.from(text,'utf8');return {type:'file',path,sha,size:b.length,encoding:'base64',content:b.toString('base64')};};
for(const [key,wanted] of [['base',oldBlob],['head',blob],['current',currentBlob]] as const){
 const b=Buffer.from(source[key],'utf8');assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),wanted);
}
const urls={
 '':{full_name:repo,default_branch:'main',archived:false},
 '/git/ref/heads/main':ref('refs/heads/main',main),
 ['/git/matching-refs/heads/'+branch]:[ref('refs/heads/'+branch,head)],
 ['/pulls?state=all&head='+encodeURIComponent('nomuonji:'+branch)+'&base=main&per_page=100']:[{number:82}],
 '/pulls/82':pr,
 ['/git/commits/'+head]:{sha:head,tree:{sha:tree},parents:[{sha:base}]},
 ['/git/commits/'+merge]:{sha:merge,tree:{sha:tree},parents:[{sha:base}]},
 ['/compare/'+base+'...'+head]:compare(base,1,files),
 '/pulls/82/files?per_page=100':files,
 ['/compare/'+merge+'...'+main]:compare(merge,42),
 ['/contents/'+path+'?ref='+base]:content(source.base,oldBlob),
 ['/contents/'+path+'?ref='+head]:content(source.head,blob),
 ['/contents/'+path+'?ref='+merge]:content(source.head,blob),
 ['/contents/'+path+'?ref='+main]:content(source.current,currentBlob),
 '/pulls/82/reviews?per_page=100':[],
 '/issues/82/comments?per_page=100':[],
 ['/commits/'+head+'/check-runs?per_page=100']:{total_count:1,check_runs:[{name:'build-and-check',head_sha:head,status:'completed',conclusion:'success'}]}
};
const deploy={sha:main,at:'2026-12-30T08:56:22.786102Z',pagesDeploymentId:'693615cb-ca32-4551-9c57-33c200261997',pagesCompletedAt:'2026-12-30T08:56:22.786102Z'};
const detail='public HTTP/body/canonical passed for 2 HTML target(s); 0 sitemap XML target(s) checked; explicit text/link acceptance checked';
const bodyHashes={"https://job.antonbase.com/jobs/rope-access-technician":"30766ad0c88c6dcbfd517da017dc9d55e1ed16f70a4ab3bbc51910f765d1c6f4","https://job.antonbase.com/jobs/sewer-pipe-inspector":"bea06fc07f77a4fde08def9c7523e21e736a433698737b2d2144caf2f68e9a08"};
const publicResult={detail,bodyHashes,bodyExtractorVersion:'job-world-profile-v1' as const};
let requests:string[]=[],prodCalls=0,publicCalls=0;
const defaultRead=async(p:string)=>{requests.push(p);assert.ok(Object.hasOwn(urls,p),p);return structuredClone((urls as Record<string,unknown>)[p]);};
const production=async(...args:any[])=>{prodCalls++;assert.equal(args[0].resultCommitSha,merge);assert.equal(args[1].repository,repo);return structuredClone(deploy);};
const publicAccept=async(task:any,origin:string)=>{publicCalls++;assert.deepEqual(task.acceptanceChecks,old.acceptanceChecks);assert.deepEqual(task.targetUrls,old.targetUrls);assert.equal(origin,site.productionUrl);return structuredClone(publicResult);};
const observe=(task=old,s=site,read=defaultRead,p:any=production,accept:any=publicAccept)=>observeJobWorldJ82MergedRecovery(task,s,read,p,accept,now);
assert.equal(exactJobWorldJ82RecoveryCandidate(old,now),true);
const introBefore='1'.repeat(40),introSha='2'.repeat(40);
const intro={ref:'refs/heads/main',repository:{full_name:'nomuonji/keywords'},before:introBefore,after:introSha,head_commit:{id:introSha,message:'Settle one proven Job World historical merge using exact sibling and public text proof\n\nBody'}};
const wake=j82RecoveryIntroduction(intro)!;
assert.deepEqual(wake,{sha:introSha,before:introBefore});
assert.equal(j82RecoveryIntroduction({...intro,ref:'refs/heads/other'}),null);
assert.equal(j82RecoveryIntroduction({...intro,head_commit:{...intro.head_commit,message:'other'}}),null);
assert.equal(j82RecoveryIntroduction({...intro,head_commit:{...intro.head_commit,id:'3'.repeat(40)}}),null);
assert.equal(j82RecoveryIntroduction({...intro,repository:{full_name:'other/keywords'}}),null);
const introFiles=["packages/commands/src/seo-miai-merged-recovery.ts","packages/commands/src/remote-site-operations.ts","packages/commands/src/editorial-site-worklist.ts","scripts/seo-delivery-controller.ts","scripts/seo-publication-verifier.ts","scripts/seo-jobworld-j82-recovery-smoke.ts","scripts/fixtures/jobworld-j82-recovery-source.json","package.json"].map((filename,i)=>({filename,status:i===5||i===6?'added':'modified',sha:'a'.repeat(40)}));
const introCommit={sha:introSha,parents:[{sha:introBefore}],files:introFiles};
assert.equal(j82RecoveryIntroductionCommit(wake,introCommit),true);
assert.equal(j82RecoveryIntroductionCommit(wake,{...introCommit,files:undefined}),false);
assert.equal(j82RecoveryIntroductionCommit(wake,{...introCommit,sha:'3'.repeat(40)}),false);
assert.equal(j82RecoveryIntroductionCommit(wake,{...introCommit,parents:[{sha:'3'.repeat(40)}]}),false);
assert.equal(j82RecoveryIntroductionCommit(wake,{...introCommit,files:[...introFiles,{filename:'extra',status:'added',sha:'a'.repeat(40)}]}),false);
assert.equal(j82RecoveryIntroductionCommit(wake,{...introCommit,files:[{...introFiles[0],status:'added'},...introFiles.slice(1)]}),false);
assert.equal(j82RecoveryIntroductionCommit(wake,{...introCommit,files:[introFiles[0],introFiles[0],...introFiles.slice(2)]}),false);
const proof=await observe();
assert.ok(proof);assert.equal(proof.mainSha,main);assert.equal(prodCalls,2);assert.equal(publicCalls,1);
assert.equal(requests.filter(p=>p.startsWith('/contents/')).length,4);
const record=settledJobWorldJ82RecoveryRecord(old,proof,at)!;
assert.ok(record);assert.equal(record.status,'completed');assert.equal(record.revision,5);assert.equal(record.resultCommitSha,merge);
assert.equal(record.executionClaim,null);assert.equal(record.gitOperationCheckpoint?.phase,'handed_off');assert.equal(record.gitOperationCheckpoint?.runId,cp.runId);
assert.equal(record.gitOperationCheckpoint?.detail,cp.detail);assert.equal(record.deliveryHandoff.state,'merged');
assert.equal(record.deploymentVerification.status,'verified');assert.equal(record.deploymentVerification.deployedCommitSha,main);
assert.equal(record.executionSummary,old.executionSummary);assert.deepEqual(record.history.slice(0,4),old.history);
assert.equal(record.history[4]?.event,JOBWORLD_J82_RECOVERY_EVENT);assert.ok(witnessedJobWorldJ82RecoveredCompletion(record));
assert.equal(record.deploymentVerification.checkedAt,at);
assert.equal(witnessedJobWorldJ82RecoveredReleaseAt(record),Date.parse(deploy.at)+1);
assert.notEqual(witnessedJobWorldJ82RecoveredReleaseAt(record),Date.parse(at));
for(const changed of [{...proof,deployedAt:'invalid'},{...proof,deployedAt:at},{...proof,deployedAt:undefined}]){
  const r={...record,history:[...record.history.slice(0,4),{...record.history[4]!,detail:JSON.stringify(changed)}]};
  assert.equal(witnessedJobWorldJ82RecoveredReleaseAt(r),null);
}
assert.equal(settledJobWorldJ82RecoveryRecord(record,proof,at),null);
assert.equal(settledJobWorldJ82RecoveryRecord(old,{...proof,blob:'f'.repeat(40)},at),null);
assert.equal(settledJobWorldJ82RecoveryRecord(old,{...proof,mainSha:'a'.repeat(40)},at),null);
assert.equal(witnessedJobWorldJ82RecoveredCompletion({...record,deploymentVerification:{...record.deploymentVerification,deployedCommitSha:'a'.repeat(40)}}),false);
assert.equal(witnessedJobWorldJ82RecoveredCompletion({...record,history:[...record.history,{actor:'worker',at,event:'git_operation_started',detail:'later write'}]}),false);
assert.equal(witnessedJobWorldJ82RecoveredCompletion({...record,id:'other'}),false);
assert.equal(witnessedJobWorldJ82RecoveredCompletion({...record,gitOperationCheckpoint:{...record.gitOperationCheckpoint!,detail:'rewritten prior intent'}}),false);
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
await negative('/pulls/82',{...pr,merged:false,state:'open'});
await negative('/pulls/82',{...pr,head:{...pr.head,sha:'a'.repeat(40)}});
await negative('/pulls/82',{...pr,base:{...pr.base,repo:{full_name:'other/repo'}}});
await negative('/pulls/82',{...pr,merge_commit_sha:'a'.repeat(40)});
await negative('/pulls/82/files?per_page=100',[...files,{filename:'another',status:'added',sha:blob}]);
await negative('/pulls/82/reviews?per_page=100',[{state:'CHANGES_REQUESTED'}]);
await negative('/pulls?state=all&head='+encodeURIComponent('nomuonji:'+branch)+'&base=main&per_page=100',[{number:82},{number:53}]);
await negative('/git/commits/'+merge,{sha:merge,tree:{sha:'a'.repeat(40)},parents:[{sha:base}]});
await negative('/compare/'+merge+'...'+main,{status:'diverged',behind_by:1,ahead_by:42,merge_base_commit:{sha:base}});
await negative('/contents/'+path+'?ref='+main,{type:'file',path,sha:'a'.repeat(40)});
await negative('/contents/'+path+'?ref='+merge,{type:'file',path,sha:'a'.repeat(40)});
await negative('/git/matching-refs/heads/'+branch,[ref('refs/heads/'+branch,'a'.repeat(40))]);
assert.equal(await observe(old,site,defaultRead,async()=>({...deploy,sha:'a'.repeat(40)})),null);
assert.equal(await observe(old,site,defaultRead,async()=>({...deploy,pagesDeploymentId:undefined})),null);
assert.equal(await observe(old,site,defaultRead,async()=>({...deploy,pagesCompletedAt:undefined})),null);
assert.equal(await observe(old,site,defaultRead,async()=>({...deploy,at:'2026-02-31T00:00:00Z',pagesCompletedAt:'2026-02-31T00:00:00Z'})),null);
assert.equal(await observe(old,site,defaultRead,async()=>({...deploy,pagesCompletedAt:'2026-12-30T08:56:03.932593Z'})),null);
assert.equal(await observe(old,site,defaultRead,production,async()=> ({...publicResult,detail:'public_acceptance_text_missing'})),null);
let prov=0;
assert.equal(await observe(old,site,defaultRead,async()=>++prov===1?deploy:{...deploy,pagesDeploymentId:'11111111-1111-1111-1111-111111111111'}),null);
let mainReads=0;
assert.equal(await observe(old,site,async p=>p==='/git/ref/heads/main'&&++mainReads===2?ref('refs/heads/main','a'.repeat(40)):defaultRead(p)),null);
await assert.rejects(observe(old,site,async()=>{throw Error('GitHub HTTP 429')}),/429/);

// Exercise the actual bounded 13-field ownership projection, without any
// new query field or any Clef score rewrite. This is the actual old two URL
// scope plus one unrelated actionable URL with a fresh failure.
const other=site.productionUrl+'jobs/independent';
const capturedAt=new Date(now-3000).toISOString(),observedAt=new Date(now-86400000).toISOString();
const all=[...old.targetUrls,other],risks=[.3801,.3937,.291];
const dates=all.map((_,i)=>i===0?'2026-12-29T00:00:00.000Z':observedAt);
const raw:EditorialTriage={status:'sampled',capturedAt,cursor:null,inventoryCount:all.length,attempted:0,scored:0,
 queue:all.map((url,i)=>({url,observedAt:dates[i]!,excerptSha:'a'.repeat(64),valueRisk:risks[i]!,claimRisk:.1,bodyExtractorVersion:'job-world-profile-v1'})),
 visits:all.map((url,i)=>({key:canonicalKey(url),at:dates[i]!,scoredAt:dates[i]!,fullSha:'b'.repeat(64),
  excerptSha:'a'.repeat(64),valueRisk:risks[i]!,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC,bodyExtractorVersion:'job-world-profile-v1',routingObservation:{inventorySeenAt:capturedAt}})),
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
assert.equal(missing.bySite.get(site.id)?.releases.size,0);assert.equal(missing.bySite.get(site.id)?.blocked.size,2);
const wrongParent=readEditorialCohort(rows(record),[site],now,now,query,'projects/foreign/databases/(default)/documents/seoTasks',true);
assert.equal(wrongParent.status,'unavailable');
assert.equal(editorialMixedTaskEvidence(record,site,now,doc(record,EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION),parent)?.releases?.get(canonicalKey(all[1]!)),releaseTime);
assert.equal(editorialMixedTaskEvidence(record,site,now)?.releases.size,0);
assert.equal(editorialMixedTaskEvidence(record,site,now)?.blocked.size,2);
assert.equal(editorialMixedTaskEvidence(record,site,now,doc(record,EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION),parent+'/foreign')?.releases.size,0);
// Simulate the exact numeric max that the existing daily renderer persists.
const observedReleases=daily.bySite.get(site.id)!.releases;
raw.visits=raw.visits!.map(v=>{const n=observedReleases.get(v.key);return n?{...v,routingObservation:{...v.routingObservation!,lastKnownReleaseAt:n}}:v;});
const snapshotBefore=JSON.stringify(raw);
const loadScope=(task:any,unexpectedId=false)=>siteEditorialWorklist(site.id,site.productionUrl,raw,async body=>{
 assert.deepEqual(body.structuredQuery.select.fields.map((f:any)=>f.fieldPath),EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION);
 return [{document:{name:'projects/fixture/databases/(default)/documents/seoTasks/'+task.id,
   fields:{...Object.fromEntries(EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.filter(k=>Object.hasOwn(task,k)).map(k=>[k,field(task[k])])),...(unexpectedId?{id:field(task.id)}:{})}},
  readTime:new Date(now).toISOString()}];
},now,repo,async()=>null,names=>names.length===1);
const beforeScope:any=await loadScope(old);
assert.equal(beforeScope.taskOwnershipSnapshot?.rows[0]?.protectedScope,true);
const afterScope:any=await loadScope(record);
assert.equal(afterScope.taskOwnershipSnapshot?.rows[0]?.priorOperationUnresolved,false);
assert.equal(afterScope.taskOwnershipSnapshot?.rows[0]?.protectedScope,false);
assert.equal(afterScope.scopedRepairQueue?.counts?.clefPassCurrent,0);
assert.equal(afterScope.scopedRepairQueue?.counts?.held,0);
assert.equal(afterScope.scopedRepairQueue?.counts?.recheck,2);
assert.equal(afterScope.scopedRepairQueue?.counts?.actionable,1);
assert.deepEqual(new Set(afterScope.activeReviewQueue.map((x:any)=>x.url)),new Set(all.slice(2)));
assert.equal(JSON.stringify(raw),snapshotBefore);
const unexpectedScoped:any=await loadScope(record,true);
assert.equal(unexpectedScoped.taskOwnershipSnapshot?.rows[0]?.protectedScope,true);
assert.equal(unexpectedScoped.scopedRepairQueue?.counts?.held,2);
const tampered:any=await loadScope({...record,deploymentVerification:{...record.deploymentVerification,detail:'unproved descendant receipt'}});
assert.equal(tampered.taskOwnershipSnapshot?.rows[0]?.protectedScope,true);
const forgedSame:any=await loadScope({...record,deploymentVerification:{...record.deploymentVerification,deployedCommitSha:merge,detail:'forged reserved receipt'}});
assert.equal(forgedSame.taskOwnershipSnapshot?.rows[0]?.protectedScope,true);
const {seoTaskUpdate,reconcileExactJobWorldJ82MergedRecovery}=await import('../packages/commands/src/remote-site-operations.js');
await assert.rejects(seoTaskUpdate({id:old.id,expectedRevision:4,appendHistory:{actor:'worker',event:JOBWORLD_J82_RECOVERY_EVENT,detail:'forged'}}),/reserved for the internal verified controller/);
assert.equal(await reconcileExactJobWorldJ82MergedRecovery('other',4),null);
assert.equal(await reconcileExactJobWorldJ82MergedRecovery(old.id,5),null);

assert.equal(proof.currentSharedBlob,currentBlob);
assert.deepEqual(proof.targetBodyShas,bodyHashes);
assert.equal(proof.bodyExtractorVersion,'job-world-profile-v1');
assert.equal(await observe(old,site,defaultRead,production,async()=>({...publicResult,bodyHashes:{...bodyHashes,[old.targetUrls[0]!]: 'a'.repeat(64)}})),null);
await negative('/issues/82/comments?per_page=100',[{body:'do not publish'}]);
await negative('/commits/'+head+'/check-runs?per_page=100',{total_count:1});
await negative('/commits/'+head+'/check-runs?per_page=100',{total_count:1,check_runs:[{name:'build-and-check',head_sha:head,status:'completed',conclusion:'failure'}]});
const cur='/contents/'+path+'?ref='+main;
await negative(cur,content(source.head,blob));
await negative(cur,{...content(source.current,currentBlob),content:'%%%='});
await negative(cur,{...content(source.current,currentBlob),size:1});
for(const mutate of [
 (x:any)=>{x.jobs[6].summary='preserve acceptance but change target'},
 (x:any)=>{x.jobs[0].slug=x.jobs[1].slug},
 (x:any)=>{[x.jobs[0],x.jobs[1]]=[x.jobs[1],x.jobs[0]]},
 (x:any)=>{x.jobs[0].summary='extra sibling edit'},
]){const changed=JSON.parse(source.current);mutate(changed);await negative(cur,content(JSON.stringify(changed),currentBlob));}
const withStoredId={...doc(record,EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION),fields:{...doc(record,EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION).fields,id:field(record.id)}};
assert.equal(editorialMixedTaskEvidence(record,site,now,withStoredId,parent)?.releases.size,2);

const {jobWorldJ82PublicEvidence}=await import('./seo-publication-verifier.js');
const actualFetch=globalThis.fetch;
try {
 for(const directive of ['googlebot:noindex','googlebot:none','all, googlebot:noindex','GOOGLEBOT: none']){
   let fetched=0;
   globalThis.fetch=async (input:any)=>{
     fetched++;
     const url=String(input);
     assert.equal(url,old.targetUrls[0]);
     const checks=old.acceptanceChecks.filter(c=>c.url===url);
     const html='<html><head><link rel="canonical" href="'+url+'"></head><body><main>'+
        checks.map(c=>'<p>'+c.containsText+'</p>'+c.internalLinks.map(l=>'<a href="'+l+'">reference</a>').join('')).join('')+'</main></body></html>';
     const response=new Response(html,{status:200,headers:{'content-type':'text/html','x-robots-tag':directive}});
     Object.defineProperty(response,'url',{value:url});return response;
   };
   await assert.rejects(jobWorldJ82PublicEvidence(old,site.productionUrl),/historical_public_identity_mismatch/);
   assert.equal(fetched,1,'deny before second target; no extra public read');
 }
}finally{globalThis.fetch=actualFetch;}

const noProofId={...withStoredId,fields:{...withStoredId.fields,id:field('unrelated')}};
assert.equal(editorialMixedTaskEvidence(record,site,now,noProofId,parent)?.releases.size,0);
assert.equal(editorialMixedTaskEvidence(record,site,now,{...withStoredId,fields:{...withStoredId.fields,id:{integerValue:'1'}}},parent)?.releases.size,0);
assert.equal(readEditorialCohort([{document:{...doc(record,EDITORIAL_SCOPE_TASK_PROJECTION),fields:{...doc(record,EDITORIAL_SCOPE_TASK_PROJECTION).fields,id:field(record.id)}},readTime:new Date(now).toISOString()}],[site],now,now,query,parent,true).bySite.get(site.id)?.releases.size??0,0);
// Frozen byte-level receipt generated by the original #507 formula, not
// by the new private shared materializer. Existing witnesses must accept it.
const {miaiRecoveryFixture,settledMiaiRecoveryRecord,witnessedMiaiRecoveredCompletion,witnessedMiaiRecoveredReleaseAt,miaiRecoveryIntroduction}=await import('../packages/commands/src/seo-miai-merged-recovery.js');
const oldProof={"version":1,"mainSha":"979e725714a5179a6b6068b6f2f28ddfac103a0e","deploymentSha":"979e725714a5179a6b6068b6f2f28ddfac103a0e","pagesDeploymentId":"68863dc5-6064-4d77-a27b-d73a516ba1bc","deployedAt":"2026-12-28T12:28:29.532664Z","publicDetail":"public HTTP/body/canonical passed for 5 HTML target(s); 0 sitemap XML target(s) checked; explicit text/link acceptance checked","mergeSha":"814477b80f97507adc951f8165e32b35a46a34a5","path":"src/data/worstEncounters.json","blob":"800b534a0154ec3885f247a57e0c34fb3a9282e4","prNumber":52} as const;
const oldAt="2026-12-29T00:00:00.000Z",oldDigest="db89c59f9098aafab4d556385a2ff9b19005bc3e979fe08644a9bfcc1b8b65c3";
const oldDetail="{\"version\":1,\"mainSha\":\"979e725714a5179a6b6068b6f2f28ddfac103a0e\",\"deploymentSha\":\"979e725714a5179a6b6068b6f2f28ddfac103a0e\",\"pagesDeploymentId\":\"68863dc5-6064-4d77-a27b-d73a516ba1bc\",\"deployedAt\":\"2026-12-28T12:28:29.532664Z\",\"publicDetail\":\"public HTTP/body/canonical passed for 5 HTML target(s); 0 sitemap XML target(s) checked; explicit text/link acceptance checked\",\"mergeSha\":\"814477b80f97507adc951f8165e32b35a46a34a5\",\"path\":\"src/data/worstEncounters.json\",\"blob\":\"800b534a0154ec3885f247a57e0c34fb3a9282e4\",\"prNumber\":52}";
const previous=miaiRecoveryFixture(),oldRecord=settledMiaiRecoveryRecord(previous,oldProof,oldAt)!;
assert.equal(oldRecord.history[4]?.detail,oldDetail);
assert.equal(oldRecord.deliveryHandoff.validationSummary,'Direct-Repo-Batch: v1\nMiai-Expired-Merged-Recovery: v1 '+oldDigest);
assert.equal(oldRecord.deploymentVerification.detail,oldProof.publicDetail+'; deployment='+oldProof.deploymentSha+'; Miai-Expired-Merged-Recovery: v1 '+oldDigest);
assert.equal(witnessedMiaiRecoveredCompletion(oldRecord),true);
assert.equal(witnessedMiaiRecoveredReleaseAt(oldRecord),Date.parse(oldProof.deployedAt)+1);
const oldDaily={...oldRecord};delete (oldDaily as any).articleIds;
assert.equal(witnessedMiaiRecoveredReleaseAt(oldDaily,true),Date.parse(oldProof.deployedAt)+1);
const oldSite={id:previous.siteId,repository:previous.repo,productionUrl:'https://miai.antonbase.com/'};
assert.equal(editorialMixedTaskEvidence(oldRecord,oldSite,now,doc(oldRecord,EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION),parent)?.releases.size,5);
assert.equal(readEditorialCohort(rows(oldRecord),[oldSite],now,now,editorialCohortQuery([oldSite.id]),parent,true).bySite.get(oldSite.id)?.releases.size,5);
assert.equal(miaiRecoveryIntroduction(intro),null);

console.log('Exact J82 already-merged recovery fixture: actual typed receipt, 13-field ownership release, no Clef score change, 30+ fail-closed cases.');
