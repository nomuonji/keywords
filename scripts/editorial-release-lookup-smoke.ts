import assert from 'node:assert/strict';
import {
  createVerifiedReleaseLookup,
  VERIFIED_RELEASE_LOOKUP_LIMIT,
  verifiedReleaseQueryBody,
  validateVerifiedReleaseTasks,
  extractVerifiedReleaseDocuments,
  type VerifiedReleaseTask,
} from '../packages/commands/src/editorial-release-lookup.js';

const now=Date.parse('2026-12-22T12:00:00Z');
const sha='a'.repeat(40);
const valid=(checkedAt:string, target='https://bungu.antonbase.com/blog/pen-care/')=>({
  status:'completed',
  siteId:'wiki-bungu',
  targetUrls:[target],
  deploymentVerification:{status:'verified',checkedAt,productionUrl:'https://bungu.antonbase.com/',deployedCommitSha:sha},
});
const unrelated=Array.from({length:130},(_,i)=>({
  status:i%2?'completed':'in_progress',siteId:'other-site',
  targetUrls:['https://other.antonbase.com/blog/'+i+'/'],
  deploymentVerification:{status:'pending',checkedAt:null,productionUrl:null,deployedCommitSha:null},
}));
// The production reader uses exactly these two server-side equality filters,
// not the unrelated latest-100 human feed. Simulate Firestore filter+limit.
const query=verifiedReleaseQueryBody();
const filters=query.structuredQuery.where.compositeFilter.filters;
assert.equal(query.structuredQuery.limit,VERIFIED_RELEASE_LOOKUP_LIMIT);
assert.deepEqual(filters.map(f=>[f.fieldFilter.field.fieldPath,f.fieldFilter.op,f.fieldFilter.value.stringValue]),[
  ['status','EQUAL','completed'],
  ['deploymentVerification.status','EQUAL','verified'],
]);
let readCount=0;
const source=[...unrelated,valid('2026-12-20T12:00:00Z'),valid('2026-11-01T12:00:00Z','https://bungu.antonbase.com/blog/old/')];
const read=async(q:typeof query)=>{
  readCount++;
  const matches=source.filter((row:any)=>row.status==='completed'&&row.deploymentVerification.status==='verified');
  return matches.slice(0,q.structuredQuery.limit) as any;
};
const lookup=createVerifiedReleaseLookup(read);
const recent=await lookup(now);
assert.equal(readCount,1);
assert.equal(recent.documentCount,2);
assert.deepEqual(recent.items.map(x=>x.siteId),['wiki-bungu','wiki-bungu']);
const scoreAt=Date.parse('2026-12-19T12:00:00Z');
const releaseAt=Date.parse(recent.items[0].deploymentVerification!.checkedAt as string);
assert.ok(releaseAt>scoreAt,'release newer than the score must remain detectable');
const olderAt=Date.parse(recent.items[1].deploymentVerification!.checkedAt as string);
assert.ok(olderAt<scoreAt,'older release must not be mistaken for a later release');

const emptySentinel=extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z'}]);
assert.deepEqual(emptySentinel,[],'Firestore readTime-only empty result is complete');
assert.throws(()=>extractVerifiedReleaseDocuments([]),/verified_release_lookup_invalid_result/,'undocumented empty transport payload must fail closed');
assert.deepEqual(extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z',done:true}]),[]);
assert.throws(()=>extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z',skippedResults:1}]),/verified_release_lookup_invalid_result/);
assert.throws(()=>extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z',unexpected:true}]),/verified_release_lookup_invalid_result/);
assert.throws(()=>extractVerifiedReleaseDocuments([{readTime:'bad'}]),/verified_release_lookup_invalid_result/);
assert.deepEqual(extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z',document:{name:'projects/p/databases/d/documents/seoTasks/t'}}]),[{name:'projects/p/databases/d/documents/seoTasks/t'}]);
const noVerified=createVerifiedReleaseLookup(async()=>[]);
assert.deepEqual(await noVerified(now),{items:[],documentCount:0});
const malformed=valid('not-a-date') as VerifiedReleaseTask;
assert.throws(()=>validateVerifiedReleaseTasks([malformed],now),/verified_release_lookup_invalid_receipt/);
assert.throws(()=>validateVerifiedReleaseTasks([valid('2026-12-23T00:00:00Z')],now),/verified_release_lookup_invalid_receipt/);
assert.throws(()=>validateVerifiedReleaseTasks([{...valid('2026-12-20T12:00:00Z'),deploymentVerification:{...valid('2026-12-20T12:00:00Z').deploymentVerification,deployedCommitSha:'bad'}}],now),/verified_release_lookup_invalid_receipt/);
assert.throws(()=>validateVerifiedReleaseTasks(Array.from({length:VERIFIED_RELEASE_LOOKUP_LIMIT},()=>valid('2026-12-20T12:00:00Z')),now),/verified_release_lookup_cap/);
const fails=createVerifiedReleaseLookup(async()=>{throw new Error('firestore_unavailable');});
await assert.rejects(()=>fails(now),/firestore_unavailable/);
console.log('editorial verified-release lookup smoke: ok');

import { field } from '../packages/db/src/firestore.js';
import { canonicalKey } from '../packages/commands/src/editorial-public-triage.js';
import { siteEditorialWorklist } from '../packages/commands/src/editorial-site-worklist.js';
import { readEditorialRepairRouting } from '../packages/commands/src/editorial-repair-queue.js';

{
 const origin='https://test.antonbase.com',site='test',url=origin+'/articles/one/',key=canonicalKey(url);
 const seenAt='2026-12-22T10:00:00Z',capture='2026-12-22T11:00:00Z',time='2026-12-22T12:00:00Z',now=Date.parse(time),sha='1'.repeat(64);
 const row={url,observedAt:seenAt,excerptSha:sha,valueRisk:.18,claimRisk:.32};
 const raw:any={status:'sampled',inventoryCount:1,capturedAt:capture,queue:[row],visits:[{key,at:seenAt,scoredAt:seenAt,fullSha:sha,excerptSha:sha,valueRisk:.18,claimRisk:.32,scoreRubricVersion:'reader-value-v3',routingObservation:{inventorySeenAt:capture}}],queueRouting:{policyVersion:'clef-repair-v1',rubricVersion:'reader-value-v3',capturedAt:capture,inventoryComplete:true,heldLookupComplete:false,releaseLookupComplete:false,unscoredInInventory:0,heldInScope:0,heldScoreKeys:[],manualHoldKeys:[]}};
 const task={siteId:site,status:'superseded',targetUrls:[url],history:[{event:'ready'}],gitOperationCheckpoint:null,deploymentVerification:{status:'pending'}};
 const doc=(o:any=task,n=1)=>({document:{name:'projects/p/databases/d/documents/seoTasks/'+n,fields:Object.fromEntries(Object.entries(o).map(([k,v])=>[k,field(v)]))},readTime:time});
 let calls=0;
 const lookup=(response:any,triage=raw)=>siteEditorialWorklist(site,origin,triage,async q=>{
   calls++;assert.equal(q.structuredQuery.where.fieldFilter.value.stringValue,site);assert.equal(q.structuredQuery.limit,100);return response;
 },now);
 assert.equal(readEditorialRepairRouting(raw,canonicalKey,now).counts?.actionable,0);
 assert.deepEqual((await lookup([doc()])).activeReviewQueue,[row]);
 assert.equal(readEditorialRepairRouting(raw,canonicalKey,now).counts?.actionable,0);
 const fail=(result:any)=>assert.equal(result.activeReviewQueue.length,0);
 for(const bad of [[],[{readTime:time}],[{bad:1}],[doc({...task,siteId:'elsewhere'})],[doc({...task,history:null})],
   [doc({...task,deploymentVerification:{status:'unknown'}})],[doc({...task,gitOperationCheckpoint:{phase:'unexpected'}})],
   [doc({...task,status:'completed'})],[doc({...task,gitOperationCheckpoint:{phase:'handed_off'}})],[doc({...task,status:'in_progress'})],[doc({...task,status:'cancelled',history:[{event:'permission_denied'}]})],
   [doc({...task,gitOperationCheckpoint:{phase:'review_required'}})],
   [doc({...task,status:'completed',deploymentVerification:{status:'verified',productionUrl:origin+'/',checkedAt:capture,deployedCommitSha:'1'.repeat(40)}})],
   [doc(),doc()],[{...doc(),skippedResults:1}],Array.from({length:100},(_,i)=>doc(task,i+1))])fail(await lookup(bad));
 // Live legacy shape: a superseded multi-target task keeps its formerly verified deployment.
 const otherUrl=origin+'/articles/two/',otherRow={...row,url:otherUrl},otherKey=canonicalKey(otherUrl);
 const two={...raw,inventoryCount:2,queue:[row,otherRow],visits:[...raw.visits,{...raw.visits[0],key:otherKey}]};
 const legacy={...task,status:'superseded',targetUrls:[url,origin+'/situations/',origin+'/guides/'],deploymentVerification:{
   status:'verified',checkedAt:'2026-10-13T07:30:00Z',deployedCommitSha:'178d933b87606552a8b4afe85ef4a4380fadcc22',productionUrl:origin+'/'}};
 const legacyReply=await lookup([doc(legacy)],two);
 assert.equal(legacyReply.status,'site_tasks_verified');
 assert.deepEqual(legacyReply.activeReviewQueue,[otherRow]);
 const missingOptional=doc({...task});delete missingOptional.document.fields.gitOperationCheckpoint;
 assert.deepEqual((await lookup([missingOptional],two)).activeReviewQueue,[otherRow]);
 for(const unknown of [doc({...legacy,targetUrls:[]}),doc({...legacy,targetUrls:[url,'https://elsewhere.example/']}),
   doc({...legacy,siteId:'elsewhere'}),{...doc(legacy),skippedResults:1}])assert.equal((await lookup([unknown],two)).status,'unavailable');
 const missingIdentity=doc(legacy);delete missingIdentity.document.fields.targetUrls;
 assert.equal((await lookup([missingIdentity],two)).status,'unavailable');
 const malformed=doc();malformed.document.fields.history={arrayValue:{unexpected:[]}};fail(await lookup([malformed]));
 for(const defect of [{pendingScoreReason:'content_changed'},{unavailable:true},{fullSha:'broken'},{at:capture}]){
   fail(await lookup([doc()],{...raw,visits:[{...raw.visits[0],...defect}]}));
 }
 fail(await lookup([doc()],{...raw,queueRouting:{...raw.queueRouting,heldScoreKeys:[key],manualHoldKeys:[key],heldInScope:1}}));
 const before=calls;await lookup([],{...raw,queueRouting:{...raw.queueRouting,heldLookupComplete:true,releaseLookupComplete:true}});
 await lookup([],{...raw,queue:[]});assert.equal(calls,before);
 fail(await siteEditorialWorklist(site,origin,raw,async()=>{throw Error('offline')},now));
 console.log('site-scoped editorial worklist: ok');
}
