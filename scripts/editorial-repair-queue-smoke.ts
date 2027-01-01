import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canonicalKey, createEditorialTriage, publicExcerpt, finalDraftSample, type EditorialTriage } from '../packages/commands/src/editorial-public-triage.js';
import { CLEF_REPAIR_RUBRIC, readEditorialRepairRouting, prepareEditorialQueueEvidence, requiredPublicExtractorVersion } from '../packages/commands/src/editorial-repair-queue.js';
import { CLEF_SAMPLE_POLICY_V1, CLEF_SAMPLE_POLICY_V2 } from '../packages/commands/src/editorial-sample-policy.js';
const nativeReceipt=(ordinal=0)=>({cached:false as const,inputTokens:2000,estimatedNeurons:2000*3455/1_000_000,requestSha:'a'.repeat(64),responseSha:'b'.repeat(64),cardinality:2,ordinal});

const origin='https://example.antonbase.com', start=Date.parse('2026-12-17T01:00:00Z'), DAY=86400000;
const url=(key:string)=>origin+'/blog/'+key+'/';
const a=url('passed'), b=url('exactly-threshold'), c=url('templated'), d=url('above-threshold');
const all=[a,b,c,d], flags={heldLookupComplete:true,releaseLookupComplete:true};
const render=(body:string)=>'<main><article><p>'+body+'</p></article></main>';
const filler=render('Compare the official opening hours with the reservation terms. A missed connection changes what the reader can book. '.repeat(5));
const path=(value:RequestInfo|URL)=>value instanceof Request?value.url:String(value);
const reply=(scores:number[], fields:Record<string,unknown>={})=>Response.json({
  mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',
  primaryRisk:'valueRisk',rubricVersion:CLEF_REPAIR_RUBRIC,results:scores.map(valueRisk=>({valueRisk,claimRisk:.95})),...fields
});
const get=(view: Awaited<ReturnType<ReturnType<typeof createEditorialTriage>>>, at=start)=>readEditorialRepairRouting(view,canonicalKey,at);
const expected=(actionable:number,recheck:number,clefPassCurrent:number,held:number)=>({actionable,recheck,clefPassCurrent,held});
let body=filler, requests=0, failure:0|429|503=0, missingRender=false;
let fields:Record<string,unknown>={}, scores=[.1501,.15,.1244,.4288];
const fetcher:typeof fetch=async(input,init)=>{
  if(init?.method==='POST'){
    requests++;
    assert.equal(path(input),'https://my-portal-agent.netlify.app/internal/editorial-triage');
    return failure?Response.json({reason:failure===429?'FREE_LIMIT_OR_RATE_LIMIT':'PROVIDER_UNAVAILABLE'},{status:failure}):reply(scores,fields);
  }
  assert.ok(path(input).startsWith(origin+'/blog/'));
  return new Response(body,{status:missingRender?503:200,headers:{'content-type':'text/html; charset=utf-8'}});
};
const plan=(time=start)=>createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=> 'test-only'},fetcher,()=>new Date(time));
const initial=await plan()(origin,all,undefined,{complete:true,queueRouting:flags});
assert.deepEqual(get(initial).counts,expected(2,0,2,0));
assert.equal(initial.queue.length,4);
assert.equal(initial.queueRouting?.policyVersion,'clef-repair-v2');
assert.equal(get(initial).valueRiskMax,.15);
// Original native scores are unchanged: reclassify only matching row-level evidence, not stored totals.
const v1={...initial,queueRouting:{...initial.queueRouting!,policyVersion:'clef-repair-v1' as const}};
const rawBefore=JSON.stringify(v1);
assert.deepEqual(get(v1).counts,expected(2,0,2,0));
assert.equal(JSON.stringify(v1),rawBefore);
assert.equal(get({...v1,queueRouting:{...v1.queueRouting,policyVersion:'unknown' as any}}).counts,null);
assert.equal(initial.visits?.every(v=>v.scoreRubricVersion===CLEF_REPAIR_RUBRIC),true);
assert.deepEqual(get(initial).activeReviewQueue.map(v=>v.url),[c,d]);
assert.equal(Object.hasOwn(initial.queueRouting!,'counts'),false);
assert.equal(Object.hasOwn(initial.queueRouting!,'activeReviewQueue'),false);
assert.equal(Object.hasOwn(initial.queueRouting!,'recheckSample'),false);
assert.equal(get({...initial,queueRouting:undefined}).counts,null);
assert.equal(get({...initial,queueRouting:{...initial.queueRouting!,capturedAt:'invalid'}}).counts,null);
assert.equal(get(initial,start+3*DAY).counts,null);
assert.equal(get({...initial,queue:[initial.queue[0],...initial.queue]}).counts,null);
const inconsistent={...initial,visits:initial.visits!.map(v=>v.key===canonicalKey(a)?{...v,excerptSha:'f'.repeat(64)}:v)};
assert.deepEqual(get(inconsistent).counts,expected(2,1,1,0));
{

 // V1/V2 are independent evidence identities, not interchangeable scores.
 const breakdown=(v1Actionable:number,v1Pass:number,v2Actionable:number,v2Pass:number)=>({v1Actionable,v1Pass,v2Actionable,v2Pass,migrationPending:v1Actionable+v1Pass});
 assert.deepEqual(get(initial).samplePolicyBreakdown,breakdown(2,2,0,0));
 assert.equal(get({...initial,queueRouting:undefined}).samplePolicyBreakdown,null);
 const both=structuredClone(initial);
 for(const row of both.queue)if(row.url===a||row.url===c)row.samplePolicyVersion=CLEF_SAMPLE_POLICY_V2;
 for(const v of both.visits!)if(v.key===canonicalKey(a)||v.key===canonicalKey(c)){v.samplePolicyVersion=CLEF_SAMPLE_POLICY_V2;v.nativeSampleReceipt=nativeReceipt(v.key===canonicalKey(c)?1:0);}
 const bothBefore=JSON.stringify(both),bothResult=get(both);
 assert.deepEqual(bothResult.counts,expected(2,0,2,0));
 assert.deepEqual(bothResult.samplePolicyBreakdown,breakdown(1,1,1,1));
 assert.equal(bothResult.activeReviewQueue.find(q=>q.url===c)?.samplePolicyVersion,CLEF_SAMPLE_POLICY_V2);
 assert.equal(bothResult.activeReviewQueue.find(q=>q.url===d)?.samplePolicyVersion,undefined);
 assert.equal(JSON.stringify(both),bothBefore);
 for(const native of [undefined,null,{...nativeReceipt(),cached:true},{...nativeReceipt(),inputTokens:0},{...nativeReceipt(),requestSha:'bad'},{...nativeReceipt(),ordinal:2}]){
   const bad=structuredClone(both);(bad.visits!.find(v=>v.key===canonicalKey(a)) as any).nativeSampleReceipt=native;
   const result=get(bad);assert.deepEqual(result.counts,expected(2,1,1,0));assert.equal(result.recheckEvidence?.unknownOrIncompatible,1);
 }
 // Explicit V1 and old absent both mean legacy V1 only after matching native proof.
 const explicit=structuredClone(initial);
 explicit.queue.find(q=>q.url===a)!.samplePolicyVersion=CLEF_SAMPLE_POLICY_V1;
 assert.deepEqual(get(explicit).samplePolicyBreakdown,breakdown(2,2,0,0));
 const tuple=()=>structuredClone(initial);
 for(const [qm,vm] of [[CLEF_SAMPLE_POLICY_V2,undefined],[undefined,CLEF_SAMPLE_POLICY_V2],[CLEF_SAMPLE_POLICY_V1,CLEF_SAMPLE_POLICY_V2],
                       [null,null],['unknown','unknown'],[{},CLEF_SAMPLE_POLICY_V2],[CLEF_SAMPLE_POLICY_V2,null]]){
   const raw=tuple(),q=raw.queue.find(q=>q.url===a)!,v=raw.visits!.find(v=>v.key===canonicalKey(a))!;
   (q as any).samplePolicyVersion=qm;(v as any).samplePolicyVersion=vm;
   const old=JSON.stringify(raw),result=get(raw);
   assert.deepEqual(result.counts,expected(2,1,1,0));
   assert.deepEqual(result.samplePolicyBreakdown,breakdown(2,1,0,0));
   assert.equal(result.recheckEvidence?.unknownOrIncompatible,1);
   assert.equal(result.recheckSample.find(x=>x.url===a)?.reason,'sample_policy_unverified');
   assert.equal(JSON.stringify(raw),old);
 }
 const interruptedV2=structuredClone(both);(interruptedV2.visits!.find(v=>v.key===canonicalKey(a)) as any).lastNativeAttempt={at:initial.capturedAt,fullSha:'f'.repeat(64),excerptSha:'f'.repeat(64),samplePolicyVersion:CLEF_SAMPLE_POLICY_V2,outcome:'cached_unknown'};
 assert.deepEqual(get(interruptedV2).counts,expected(2,1,1,0));
 const incompatible=structuredClone(both);
 const q=incompatible.queue.find(q=>q.url===a)!,v=incompatible.visits!.find(v=>v.key===canonicalKey(a))!;
 // A preserved legacy receipt cannot make a mismatched current V2 receipt pass.
 (v as any).legacyV1={at:v.at,scoredAt:v.scoredAt,fullSha:v.fullSha,excerptSha:v.excerptSha,valueRisk:v.valueRisk,claimRisk:v.claimRisk,scoreRubricVersion:CLEF_REPAIR_RUBRIC};
 v.samplePolicyVersion=CLEF_SAMPLE_POLICY_V1;
 assert.equal(get(incompatible).recheckEvidence?.unknownOrIncompatible,1);
 assert.deepEqual(get(incompatible).samplePolicyBreakdown,breakdown(1,1,1,0));
 const duplicate=structuredClone(both);
 duplicate.visits!.push({...duplicate.visits!.find(v=>v.key===canonicalKey(a))!});
 assert.deepEqual(get(duplicate).counts,expected(2,1,1,0));
 assert.equal(get(duplicate).recheckEvidence?.unknownOrIncompatible,1);
 const legacyDuplicate=structuredClone(initial);
 legacyDuplicate.visits!.push({...legacyDuplicate.visits!.find(v=>v.key===canonicalKey(a))!});
 assert.deepEqual(get(legacyDuplicate).counts,expected(2,0,2,0));
 assert.equal(get(legacyDuplicate).samplePolicyBreakdown,null);
 const mixedDuplicate=structuredClone(initial);
 mixedDuplicate.visits!.unshift({...mixedDuplicate.visits!.find(v=>v.key===canonicalKey(a))!,samplePolicyVersion:CLEF_SAMPLE_POLICY_V2});
 assert.deepEqual(get(mixedDuplicate).counts,expected(2,1,1,0));
 assert.equal(get(mixedDuplicate).recheckEvidence?.unknownOrIncompatible,1);
 const malformedDate=structuredClone(both);
 const mq=malformedDate.queue.find(q=>q.url===a)!,mv=malformedDate.visits!.find(v=>v.key===canonicalKey(a))!;
 mq.observedAt='2026-12-17T01:00:00Z';mv.at=mq.observedAt;mv.scoredAt=mq.observedAt;
 assert.deepEqual(get(malformedDate).counts,expected(2,1,1,0));
 assert.equal(get(malformedDate).recheckEvidence?.unknownOrIncompatible,1);
 const malformedV2Release=structuredClone(both);
 const rv=malformedV2Release.visits!.find(v=>v.key===canonicalKey(a))!;
 (rv.routingObservation as any).lastKnownReleaseAt='invalid';
 assert.deepEqual(get(malformedV2Release).counts,expected(2,1,1,0));
 assert.equal(get(malformedV2Release).recheckEvidence?.historicalNativeAtOrBelowThreshold,1);
 const stale=structuredClone(both),sv=stale.visits!.find(v=>v.key===canonicalKey(a))!;
 sv.pendingScoreReason='content_changed';
 const staleView=get(stale);
 assert.deepEqual(staleView.samplePolicyBreakdown,breakdown(1,1,1,0));
 assert.equal(staleView.recheckEvidence?.historicalNativeAtOrBelowThreshold,1);
 const heldV2=structuredClone(both);
 heldV2.queueRouting!.heldScoreKeys=[canonicalKey(a)];heldV2.queueRouting!.heldInScope=1;
 assert.deepEqual(get(heldV2).counts,expected(2,0,1,1));
 assert.deepEqual(get(heldV2).samplePolicyBreakdown,breakdown(1,1,1,0));
 console.log('Sample-policy routing: valid legacy/current split, no subtraction, strict mixed/unknown/duplicate native identity, historical-only and hold protection passed');

}
const now=start+DAY, before=requests;
const stable=await plan(now)(origin,all,initial,{complete:true,queueRouting:flags});
assert.equal(requests,before);
assert.deepEqual(get(stable,now).counts,expected(2,0,2,0));
const partial=await plan(now)(origin,[a,b],initial,{complete:false,queueRouting:flags});
assert.deepEqual(get(partial,now).counts,expected(0,2,2,0));
assert.equal(get(partial,now).coverage,'partial');
const empty=await plan(now)(origin,[],initial,{complete:false,queueRouting:flags});
assert.equal(get(empty,now).counts,null);
const missingProvider=await createEditorialTriage({},fetcher,()=>new Date(now))(origin,all,initial,{complete:true,queueRouting:flags});
assert.deepEqual(get(missingProvider,now).counts,expected(0,4,0,0));
const bounded=await plan(now)(origin,all,initial,{complete:true,queueRouting:{...flags,releaseLookupComplete:false}});
assert.deepEqual(get(bounded,now).counts,expected(0,4,0,0));
const uncertainHolds=await plan(now)(origin,all,initial,{complete:true,queueRouting:{...flags,heldLookupComplete:false}});
assert.deepEqual(get(uncertainHolds,now).counts,expected(0,4,0,0));
const active=await plan(now)(origin,all,initial,{complete:true,blockedKeys:new Set([canonicalKey(a)]),queueRouting:{...flags,manuallyHeldKeys:new Set([canonicalKey(b)])}});
assert.deepEqual(get(active,now).counts,expected(2,0,0,2));
const priorManual=await plan(now+1000)(origin,all,{...active,queueRouting:{...active.queueRouting!,policyVersion:'clef-repair-v1'}},{complete:true,queueRouting:flags});
assert.deepEqual(get(priorManual,now+1000).counts,expected(2,0,1,1));
const unscored=await plan(now)(origin,[a,b,c,d,url('never-scored')],initial,{
  complete:true,blockedKeys:new Set([canonicalKey(url('never-scored'))]),queueRouting:flags,
});
assert.deepEqual(get(unscored,now).counts,expected(2,0,2,1));
const releaseAfter=await plan(now)(origin,all,initial,{complete:true,limit:1,recentVerifiedAt:new Map([[canonicalKey(a),now-300]]),queueRouting:flags});
assert.deepEqual(get(releaseAfter,now).counts,expected(2,1,1,0));
assert.ok(get(releaseAfter,now).recheckSample.some(x=>x.url===a&&x.reason==='release_after_observation'));
const noInventory=await plan(now+1000)(origin,[b],releaseAfter,{complete:false,queueRouting:{...flags,releaseLookupComplete:false}});
// Without a priority slot, a receipt remains a recheck rather than an implied pass.
const capped=await plan(now+2000)(origin,all,noInventory,{complete:true,limit:1,queueRouting:flags});
assert.ok(get(capped,now+2000).recheckSample.some(x=>x.url===a&&x.reason==='release_after_observation'));
// Once the bounded Task feed moves on, a retained positive release receipt still
// gets one eligible slot. Unchanged current text reuses the original Clef score.
const boundedFlags={...flags,releaseLookupComplete:false};
const feedMovedOn=await plan(now+2000)(origin,all,noInventory,{complete:true,limit:2,queueRouting:boundedFlags});
assert.equal(feedMovedOn.visits?.find(v=>v.key===canonicalKey(a))?.routingObservation?.lastKnownReleaseAt,now-300);
assert.equal(feedMovedOn.recentReleasePriority,1);
assert.equal(feedMovedOn.attempted,1);
assert.equal(feedMovedOn.reused,1);
assert.equal(requests,before);
assert.deepEqual(get(feedMovedOn,now+2000).counts,expected(0,3,1,0));
const once=await plan(now+3000)(origin,all,feedMovedOn,{complete:true,limit:2,queueRouting:boundedFlags});
assert.equal(once.attempted,0);
assert.equal(requests,before);
// A remembered release must not introduce a new priority read under these holds.
const heldKey=new Set([canonicalKey(a)]);
const checks=[
  {queueRouting:{...boundedFlags,heldLookupComplete:false}},
  {queueRouting:{...boundedFlags,manuallyHeldKeys:heldKey}},
  {queueRouting:boundedFlags,blockedKeys:heldKey},
];
for(const check of checks){
  const skipped=await plan(now+3000)(origin,all,noInventory,{complete:true,limit:2,...check});
  assert.equal(skipped.attempted,0);
}
const withManual={...noInventory,queueRouting:{...noInventory.queueRouting!,manualHoldKeys:[...heldKey]}};
assert.equal((await plan(now+3000)(origin,all,withManual,{complete:true,limit:2,queueRouting:boundedFlags})).attempted,0);
assert.equal((await plan(now+15*DAY)(origin,all,noInventory,{complete:true,limit:2,queueRouting:boundedFlags})).attempted,0);
const originalBody=body;
body=render('This changed, public article has a current decision and specific steps. '.repeat(8));
scores=[.25];
const changedAfterEviction=await plan(now+2000)(origin,all,noInventory,{complete:true,limit:2,queueRouting:boundedFlags});
assert.equal(changedAfterEviction.recentReleasePriority,1);
assert.equal(changedAfterEviction.scored,1);
assert.equal(changedAfterEviction.reused,0);
assert.equal(requests,before+1);
assert.deepEqual(get(changedAfterEviction,now+2000).counts,expected(1,3,0,0));
body=originalBody;

scores=[.04];
fields={rubricVersion:'reader-value-v2'};
const legacy=await plan()(origin,[a],undefined);
assert.equal(legacy.visits?.[0].unavailable,undefined);
fields={};
const migrate=await plan(now)(origin,[a],legacy,{queueRouting:flags});
assert.equal(migrate.attempted,1);
assert.deepEqual(get(migrate,now).counts,expected(0,0,1,0));
fields={rubricVersion:'reader-value-v2'};
const rollback=await plan(now)(origin,[a],legacy,{queueRouting:flags});
assert.equal(rollback.attempted,1);
assert.equal(rollback.scored,0);
assert.equal(rollback.status,'failed');
assert.equal(rollback.reason,'rubric_unconfirmed');
assert.equal(rollback.visits?.[0].pendingScoreReason,'rubric_unconfirmed');
fields={};
const retryBackoff=await plan(now+DAY)(origin,[a],rollback,{queueRouting:flags});
assert.equal(retryBackoff.attempted,0);
assert.deepEqual(get(retryBackoff,now+DAY).counts,expected(0,1,0,0));
for(const metadata of [{rubricVersion:'reader-value-v2'},{rubricVersion:undefined},{check:'other'},{primaryRisk:'claimRisk'},{model:'other'}]){
  fields=metadata;
  const old=await plan()(origin,[a],undefined,{queueRouting:flags});
  assert.equal(old.queue.length,1);
  assert.equal(old.scored,0);
  assert.equal(old.status,'failed');
  assert.equal(old.reason,'rubric_unconfirmed');
  assert.deepEqual(get(old).counts,expected(0,1,0,0));
}
fields={};
const original=render('A'.repeat(650)+'x'.repeat(1000)+'y'.repeat(1200)+'z'.repeat(1000)+'B'.repeat(700));
const changed=render('A'.repeat(650)+'x'.repeat(80)+'q'+'x'.repeat(919)+'y'.repeat(1200)+'z'.repeat(1000)+'B'.repeat(700));
assert.equal(publicExcerpt(original),publicExcerpt(changed));
body=original;
const prior=await plan()(origin,[a],undefined,{queueRouting:flags});
assert.deepEqual(get(prior).counts,expected(0,0,1,0));
const release=new Map([[canonicalKey(a),now-300]]);
body=changed;
for(const http of [429,503] as const){
  failure=http;
  const notScored=await plan(now)(origin,[a],prior,{limit:4,recentVerifiedAt:release,queueRouting:flags});
  assert.equal(notScored.queue[0].valueRisk,.04);
  assert.equal(notScored.queue[0].observedAt,prior.queue[0].observedAt);
  assert.equal(notScored.visits?.[0].fullSha,prior.visits?.[0].fullSha);
  assert.deepEqual(get(notScored,now).counts,expected(0,1,0,0));
  assert.equal(get(notScored,now).recheckSample[0].reason,'content_changed');
}
failure=0;missingRender=true;
const noRender=await plan(now)(origin,[a],prior,{recentVerifiedAt:release,queueRouting:flags});
assert.deepEqual(get(noRender,now).counts,expected(0,1,0,0));
assert.equal(get(noRender,now).recheckSample[0].reason,'render_unavailable');
missingRender=false;fields={rubricVersion:'reader-value-v2'};
const olderProvider=await plan(now)(origin,[a],prior,{recentVerifiedAt:release,queueRouting:flags});
assert.equal(olderProvider.queue[0].observedAt,prior.queue[0].observedAt);
assert.equal(olderProvider.scored,0);
assert.equal(olderProvider.status,'failed');
assert.deepEqual(get(olderProvider,now).counts,expected(0,1,0,0));
fields={};scores=[.1501];
const regraded=await plan(now)(origin,[a],prior,{recentVerifiedAt:release,queueRouting:flags});
assert.equal(regraded.scored,1);
assert.equal(regraded.status,'sampled');
assert.notEqual(regraded.visits?.[0].fullSha,prior.visits?.[0].fullSha);
assert.equal(regraded.visits?.[0].excerptSha,prior.visits?.[0].excerptSha);
assert.deepEqual(get(regraded,now).counts,expected(1,0,0,0));

console.log('Clef repair routing: inclusive threshold, unchanged proof, legacy/provider mismatch, stale/unknown, holds, latest publish, and failed changed public text');


// Existing job-world legacy publication origin: one verified historical alias
// must not make other genuine current scores unavailable. The path is exact;
// no legacy detail or guessed project/repository equivalence is evidence.
const { siteEditorialWorklist } = await import('../packages/commands/src/editorial-site-worklist.js');
const { field } = await import('../packages/db/src/firestore.js');
const siteId='wiki-job-world', repository='nomuonji/job-world';
const siteOrigin='https://job.antonbase.com/', old='https://job-world.pages.dev/jobs/kumihimo-braider';
// Keep the actual legacy alias target, but use an unmarked synthetic
// independent profile here: this test's filler is not a Job World renderer.
const mapped='https://job.antonbase.com/jobs/kumihimo-braider', other='https://job.antonbase.com/jobs/fixture-independent-profile';
const clock=Date.now()-5000, captured=new Date(clock).toISOString();
const seenAt=new Date(clock-1000).toISOString(), bindingAt=new Date(clock-500).toISOString();
const sha1='a'.repeat(40), sha2='b'.repeat(40);
const raw=await createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=> 'test-only'},async(input,init)=>{
  if(init?.method==='POST')return reply([.25,.35]);
  return new Response(filler,{status:200,headers:{'content-type':'text/html'}});
},()=>new Date(clock))(new URL(siteOrigin).origin,[mapped,other],undefined,{complete:true,queueRouting:{heldLookupComplete:false,releaseLookupComplete:false}});
const task={siteId,repo:repository,status:'completed',targetUrls:[old],resultCommitSha:sha1,
  history:[],gitOperationCheckpoint:null,deploymentVerification:{status:'verified',checkedAt:seenAt,
    productionUrl:siteOrigin,deployedCommitSha:sha2,detail:'not an authority',
    legacyPagesAliasBinding:{version:1,mode:'release_verified',siteId,repository,resultCommitSha:sha1,deployedCommitSha:sha2,
      observedDeploymentSha:sha2,productionUrl:siteOrigin,checkedAt:seenAt,observedAt:bindingAt,aliasOrigin:'https://job-world.pages.dev',
      targets:[{sourceUrl:old,targetUrl:mapped}]}}};
const readAt=new Date(clock+1000).toISOString();
const fetchFixture=(value:any)=>async()=>[{document:{name:'projects/test/databases/(default)/documents/seoTasks/legacy-job',
  fields:Object.fromEntries(Object.entries(value).map(([key,item])=>[key,field(item)]))},readTime:readAt}];
const admitted=await siteEditorialWorklist(siteId,siteOrigin,raw,fetchFixture(task),clock+1000,repository);
assert.equal(admitted.status,'site_tasks_verified');
assert.deepEqual(admitted.activeReviewQueue.map(q=>q.url).sort(),[mapped,other].sort());
// Daily triage writes blockedKeys to heldScoreKeys independently of manual
// holds. No release date is admitted for identity-only mapped targets.
const daily=prepareEditorialQueueEvidence(raw,new Set([canonicalKey(mapped),canonicalKey(other)]),
  new Set([canonicalKey(mapped)]),new Map(),{heldLookupComplete:true,releaseLookupComplete:true},
  true,canonicalKey);
assert.deepEqual(daily.queueRouting!.heldScoreKeys,[canonicalKey(mapped)]);
assert.deepEqual(daily.queueRouting!.manualHoldKeys,[]);
assert.equal(daily.visits!.find(v=>v.key===canonicalKey(mapped))?.routingObservation?.lastKnownReleaseAt,undefined);
assert.deepEqual(readEditorialRepairRouting(daily,canonicalKey,clock+1000).counts,expected(1,0,0,1));
assert.deepEqual(readEditorialRepairRouting(daily,canonicalKey,clock+1000).activeReviewQueue.map(q=>q.url),[other]);
const heldAlias=await siteEditorialWorklist(siteId,siteOrigin,raw,
  fetchFixture({...task,history:[{event:'worker_operation_refused'}]}),clock+1000,repository);
assert.equal(heldAlias.status,'site_tasks_verified');
assert.deepEqual(heldAlias.activeReviewQueue.map(q=>q.url),[other]);
const receipt=task.deploymentVerification, proof=receipt.legacyPagesAliasBinding;
const identityOnly={...task,deploymentVerification:{...receipt,legacyPagesAliasBinding:{...proof,
  mode:'identity_only',observedDeploymentSha:'c'.repeat(40)}}};
const scoped=await siteEditorialWorklist(siteId,siteOrigin,raw,fetchFixture(identityOnly),clock+1000,repository);
assert.equal(scoped.status,'site_tasks_verified');
assert.deepEqual(scoped.activeReviewQueue.map(q=>q.url),[other]);
assert.equal(identityOnly.deploymentVerification.checkedAt,receipt.checkedAt);
assert.equal(identityOnly.deploymentVerification.deployedCommitSha,receipt.deployedCommitSha);
for(const bad of [
  {...task,repo:'wrong/repository'},
  {...task,status:'in_progress'},
  {...task,deploymentVerification:{...receipt,status:'pending'}},
  {...task,deploymentVerification:{...receipt,legacyPagesAliasBinding:null,detail:'bound legacy Pages HTML targets: '+old+' -> '+mapped}},
  {...task,deploymentVerification:{...receipt,legacyPagesAliasBinding:{...proof,repository:'wrong/repository'}}},
  {...task,deploymentVerification:{...receipt,legacyPagesAliasBinding:{...proof,deployedCommitSha:'c'.repeat(40)}}},
  {...task,deploymentVerification:{...receipt,legacyPagesAliasBinding:{...proof,observedDeploymentSha:'c'.repeat(40)}}},
  {...task,deploymentVerification:{...receipt,legacyPagesAliasBinding:{...proof,mode:'identity_only'}}},
  {...task,deploymentVerification:{...receipt,legacyPagesAliasBinding:{...proof,targets:[{sourceUrl:old,targetUrl:other}]}}},
  {...task,deploymentVerification:{...receipt,legacyPagesAliasBinding:{...proof,targets:[{sourceUrl:'https://other.pages.dev/jobs/kumihimo-braider',targetUrl:mapped}]}}},
  {...task,deploymentVerification:{...receipt,legacyPagesAliasBinding:{...proof,targets:[{sourceUrl:old,targetUrl:'https://other.example/jobs/kumihimo-braider'}]}}},
]) assert.equal((await siteEditorialWorklist(siteId,siteOrigin,raw,fetchFixture(bad),clock+1000,repository)).status,'unavailable');


// A completed cohort may otherwise carry old card receipts through the normal
// cooldown without fetching; neither an old pass nor an old failure is current.
{
  const whiskyOrigin='https://whisky-en.antonbase.com';
  const ua=whiskyOrigin+'/distillery/asaka/',ub=whiskyOrigin+'/whisky/nikka-miyagikyo/';
  const urls=[ua,ub],keys=new Set(urls.map(canonicalKey)),cleared=new Set<string>();
  const day=Date.parse('2026-12-23T21:59:40Z'),later=day+DAY,at=new Date(day).toISOString(),nextAt=new Date(later).toISOString();
  const aFixture=readFileSync(new URL('./fixtures/whisky-en-asaka-main.html',import.meta.url),'utf8');
  const bFixture=readFileSync(new URL('./fixtures/whisky-en-miyagikyo-main.html',import.meta.url),'utf8');
  const actualBodies=new Map([[ua,aFixture],[ub,bFixture]]);
  const newA=finalDraftSample(ua,whiskyOrigin,aFixture)!,newB=finalDraftSample(ub,whiskyOrigin,bFixture)!;
  const oldHash='8415886a0ba9650bd2394678fb1e96e14a412a340e616c37fa6ab046dab6138a';
  const mkRow=(u:string,i:number)=>({url:u,observedAt:at,excerptSha:oldHash,valueRisk:i===0?.10:.40,claimRisk:.20});
  const old:EditorialTriage=prepareEditorialQueueEvidence({
    status:'sampled',capturedAt:at,cursor:null,inventoryCount:2,attempted:2,scored:2,
    queue:urls.map(mkRow),visits:urls.map((u,i)=>({key:canonicalKey(u),at,scoredAt:at,fullSha:oldHash,excerptSha:oldHash,
      valueRisk:i===0?.10:.40,claimRisk:.20,scoreRubricVersion:CLEF_REPAIR_RUBRIC})),
  },keys,cleared,undefined,flags,true,canonicalKey);
  const skipped=prepareEditorialQueueEvidence({...old,status:'skipped',capturedAt:nextAt,attempted:0,scored:0,reason:'recently_checked_or_deferred'},keys,cleared,undefined,flags,true,canonicalKey,old);
  assert.deepEqual(get(skipped,later).counts,expected(0,2,0,0));
  assert.ok(get(skipped,later).recheckSample.every(x=>x.reason==='public_text_unverified'));
  assert.equal(requiredPublicExtractorVersion(ua),'whisky-en-detail-v1');
  assert.equal(requiredPublicExtractorVersion(ub),'whisky-en-detail-v1');
  assert.equal(requiredPublicExtractorVersion(whiskyOrigin+'/article/japanese-whisky-vs-scotch/'),'whisky-en-article-header-v1');
  assert.equal(requiredPublicExtractorVersion('https://whisky-jp.antonbase.com/distillery/asaka/'),undefined);
  let fetchCount=0,providerCount=0,returnOld=false,renderFails=false;
  const mock:typeof fetch=async(input,init)=>{
    if(init?.method==='POST'){
      providerCount++;
      const excerpts=JSON.parse(String(init.body)).excerpts as string[];
      assert.ok(excerpts.every(e=>e===newA.excerpt||e===newB.excerpt));
      const values=excerpts.map(e=>e.includes('Asaka Distillery')?.10:.40);
      return reply(values,returnOld?{rubricVersion:'unverified-old'}:{});
    }
    fetchCount++;
    const html=actualBodies.get(path(input));assert.ok(html);
    return new Response(renderFails?'unavailable':html,{status:renderFails?503:200,headers:{'content-type':'text/html'}});
  };
  const runner=(time:number,config={freeOnly:'confirmed-free',tokenProvider:async()=> 'test-only'})=>createEditorialTriage(config,mock,()=>new Date(time));
  const noFree=await createEditorialTriage({},mock,()=>new Date(later))(whiskyOrigin,urls,old,{complete:true,queueRouting:flags});
  assert.deepEqual(get(noFree,later).counts,expected(0,2,0,0));
  assert.equal(fetchCount,0);assert.equal(providerCount,0);
  const held=await runner(later)(whiskyOrigin,urls,old,{complete:true,blockedKeys:keys,queueRouting:flags});
  assert.deepEqual(get(held,later).counts,expected(0,0,0,2));assert.equal(fetchCount,0);assert.equal(providerCount,0);
  const noBudget=await createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=> 'test-only',budgetDay:'2026-12-23'},mock,()=>new Date(later))(whiskyOrigin,urls,old,{complete:true,limit:2,queueRouting:flags});
  assert.deepEqual(get(noBudget,later).counts,expected(0,2,0,0));assert.equal(providerCount,0);assert.equal(noBudget.scored,0);
  const beforeFresh=fetchCount;
  const fresh=await runner(later)(whiskyOrigin,urls,old,{complete:true,limit:2,queueRouting:flags});
  assert.equal(fetchCount-beforeFresh,2);assert.equal(providerCount,1);assert.equal(fresh.scored,2);assert.equal(fresh.reused,0);
  assert.deepEqual(get(fresh,later).counts,expected(1,0,1,0));
  for(const u of urls){
    const receipt=fresh.visits!.find(v=>v.key===canonicalKey(u))!,row=fresh.queue.find(x=>x.url===u)!;
    assert.equal(receipt.bodyExtractorVersion,'whisky-en-detail-v1');assert.equal(row.bodyExtractorVersion,receipt.bodyExtractorVersion);
    assert.equal(receipt.fullSha,u===ua?newA.fullSha:newB.fullSha);assert.equal(row.excerptSha,u===ua?newA.excerptSha:newB.excerptSha);
  }
  const beforeCooldown=fetchCount,postBefore=providerCount;
  const cooldown=await runner(later+DAY)(whiskyOrigin,urls,fresh,{complete:true,queueRouting:flags});
  assert.equal(fetchCount,beforeCooldown);assert.equal(providerCount,postBefore);assert.deepEqual(get(cooldown,later+DAY).counts,expected(1,0,1,0));
  const noMarker={...fresh,queue:fresh.queue.map(({bodyExtractorVersion,...v})=>v),visits:fresh.visits!.map(({bodyExtractorVersion,...v})=>v)};
  const sameBodyNoMarker=await runner(later+DAY)(whiskyOrigin,urls,noMarker,{complete:true,queueRouting:flags});
  assert.equal(sameBodyNoMarker.reused,0);assert.equal(sameBodyNoMarker.scored,2);assert.equal(providerCount,postBefore+1);
  assert.deepEqual(get({...fresh,queue:fresh.queue.map(q=>({...q,bodyExtractorVersion:'wrong'}))},later).counts,expected(0,2,0,0));
  assert.deepEqual(get({...fresh,visits:fresh.visits!.map(v=>({...v,bodyExtractorVersion:'wrong'}))},later).counts,expected(0,2,0,0));
  renderFails=true;
  const providerBeforeFail=providerCount,failed=await runner(later)(whiskyOrigin,urls,old,{complete:true,queueRouting:flags});
  assert.equal(providerCount,providerBeforeFail);assert.equal(failed.attempted,2);assert.deepEqual(get(failed,later).counts,expected(0,2,0,0));
  const beforeRetry=fetchCount;renderFails=false;
  const cooling=await runner(later+DAY)(whiskyOrigin,urls,failed,{complete:true,queueRouting:flags});
  assert.equal(fetchCount,beforeRetry);assert.equal(cooling.attempted,0);assert.equal(providerCount,providerBeforeFail);
  returnOld=true;
  const wrongRubric=await runner(later)(whiskyOrigin,urls,old,{complete:true,queueRouting:flags});
  assert.equal(wrongRubric.scored,0);assert.ok(wrongRubric.visits!.every(v=>!v.bodyExtractorVersion));
  assert.ok(wrongRubric.queue.every(v=>!v.bodyExtractorVersion));
  assert.deepEqual(get(wrongRubric,later).counts,expected(0,2,0,0));
  console.log('Whisky EN legacy detail receipts wait for real corrected native score; hold, budget, cooldown and old rubric remain fail closed');
}

// A completed cohort may otherwise carry old card receipts through the normal
// cooldown without fetching; neither an old pass nor an old failure is current.
{
  const whiskyOrigin='https://whisky-jp.antonbase.com';
  const ua=whiskyOrigin+'/whisky/hakushu-12/',ub=whiskyOrigin+'/whisky/jameson/';
  const urls=[ua,ub],keys=new Set(urls.map(canonicalKey)),cleared=new Set<string>();
  const day=Date.parse('2026-12-23T21:59:40Z'),later=day+DAY,at=new Date(day).toISOString(),nextAt=new Date(later).toISOString();
  const aFixture=readFileSync(new URL('./fixtures/whisky-jp-hakushu-12-main.html',import.meta.url),'utf8');
  const bFixture=readFileSync(new URL('./fixtures/whisky-jp-jameson-main.html',import.meta.url),'utf8');
  const actualBodies=new Map([[ua,aFixture],[ub,bFixture]]);
  const newA=finalDraftSample(ua,whiskyOrigin,aFixture)!,newB=finalDraftSample(ub,whiskyOrigin,bFixture)!;
  const oldHash='8415886a0ba9650bd2394678fb1e96e14a412a340e616c37fa6ab046dab6138a';
  const mkRow=(u:string,i:number)=>({url:u,observedAt:at,excerptSha:oldHash,valueRisk:i===0?.10:.40,claimRisk:.20});
  const old:EditorialTriage=prepareEditorialQueueEvidence({
    status:'sampled',capturedAt:at,cursor:null,inventoryCount:2,attempted:2,scored:2,
    queue:urls.map(mkRow),visits:urls.map((u,i)=>({key:canonicalKey(u),at,scoredAt:at,fullSha:oldHash,excerptSha:oldHash,
      valueRisk:i===0?.10:.40,claimRisk:.20,scoreRubricVersion:CLEF_REPAIR_RUBRIC})),
  },keys,cleared,undefined,flags,true,canonicalKey);
  const skipped=prepareEditorialQueueEvidence({...old,status:'skipped',capturedAt:nextAt,attempted:0,scored:0,reason:'recently_checked_or_deferred'},keys,cleared,undefined,flags,true,canonicalKey,old);
  assert.deepEqual(get(skipped,later).counts,expected(0,2,0,0));
  assert.ok(get(skipped,later).recheckSample.every(x=>x.reason==='public_text_unverified'));
  assert.equal(requiredPublicExtractorVersion(ua),'whisky-jp-detail-v1');
  assert.equal(requiredPublicExtractorVersion(ub),'whisky-jp-detail-v1');
  assert.equal(requiredPublicExtractorVersion(whiskyOrigin+'/article/japanese-whisky-vs-scotch/'),undefined);
  assert.equal(requiredPublicExtractorVersion('https://whisky-en.antonbase.com/distillery/asaka/'),'whisky-en-detail-v1');
  assert.equal(requiredPublicExtractorVersion('https://whisky-jp.antonbase.com/distillery/glenrothes/'),undefined);
  let fetchCount=0,providerCount=0,returnOld=false,renderFails=false;
  const mock:typeof fetch=async(input,init)=>{
    if(init?.method==='POST'){
      providerCount++;
      const excerpts=JSON.parse(String(init.body)).excerpts as string[];
      assert.ok(excerpts.every(e=>e===newA.excerpt||e===newB.excerpt));
      const values=excerpts.map(e=>e.includes('白州12年')?.10:.40);
      return reply(values,returnOld?{rubricVersion:'unverified-old'}:{});
    }
    fetchCount++;
    const html=actualBodies.get(path(input));assert.ok(html);
    return new Response(renderFails?'unavailable':html,{status:renderFails?503:200,headers:{'content-type':'text/html'}});
  };
  const runner=(time:number,config={freeOnly:'confirmed-free',tokenProvider:async()=> 'test-only'})=>createEditorialTriage(config,mock,()=>new Date(time));
  const noFree=await createEditorialTriage({},mock,()=>new Date(later))(whiskyOrigin,urls,old,{complete:true,queueRouting:flags});
  assert.deepEqual(get(noFree,later).counts,expected(0,2,0,0));
  assert.equal(fetchCount,0);assert.equal(providerCount,0);
  const held=await runner(later)(whiskyOrigin,urls,old,{complete:true,blockedKeys:keys,queueRouting:flags});
  assert.deepEqual(get(held,later).counts,expected(0,0,0,2));assert.equal(fetchCount,0);assert.equal(providerCount,0);
  const noBudget=await createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=> 'test-only',budgetDay:'2026-12-23'},mock,()=>new Date(later))(whiskyOrigin,urls,old,{complete:true,limit:2,queueRouting:flags});
  assert.deepEqual(get(noBudget,later).counts,expected(0,2,0,0));assert.equal(providerCount,0);assert.equal(noBudget.scored,0);
  const beforeFresh=fetchCount;
  const fresh=await runner(later)(whiskyOrigin,urls,old,{complete:true,limit:2,queueRouting:flags});
  assert.equal(fetchCount-beforeFresh,2);assert.equal(providerCount,1);assert.equal(fresh.scored,2);assert.equal(fresh.reused,0);
  assert.deepEqual(get(fresh,later).counts,expected(1,0,1,0));
  for(const u of urls){
    const receipt=fresh.visits!.find(v=>v.key===canonicalKey(u))!,row=fresh.queue.find(x=>x.url===u)!;
    assert.equal(receipt.bodyExtractorVersion,'whisky-jp-detail-v1');assert.equal(row.bodyExtractorVersion,receipt.bodyExtractorVersion);
    assert.equal(receipt.fullSha,u===ua?newA.fullSha:newB.fullSha);assert.equal(row.excerptSha,u===ua?newA.excerptSha:newB.excerptSha);
  }
  const beforeCooldown=fetchCount,postBefore=providerCount;
  const cooldown=await runner(later+DAY)(whiskyOrigin,urls,fresh,{complete:true,queueRouting:flags});
  assert.equal(fetchCount,beforeCooldown);assert.equal(providerCount,postBefore);assert.deepEqual(get(cooldown,later+DAY).counts,expected(1,0,1,0));
  const noMarker={...fresh,queue:fresh.queue.map(({bodyExtractorVersion,...v})=>v),visits:fresh.visits!.map(({bodyExtractorVersion,...v})=>v)};
  const sameBodyNoMarker=await runner(later+DAY)(whiskyOrigin,urls,noMarker,{complete:true,queueRouting:flags});
  assert.equal(sameBodyNoMarker.reused,0);assert.equal(sameBodyNoMarker.scored,2);assert.equal(providerCount,postBefore+1);
  assert.deepEqual(get({...fresh,queue:fresh.queue.map(q=>({...q,bodyExtractorVersion:'wrong'}))},later).counts,expected(0,2,0,0));
  assert.deepEqual(get({...fresh,visits:fresh.visits!.map(v=>({...v,bodyExtractorVersion:'wrong'}))},later).counts,expected(0,2,0,0));
  renderFails=true;
  const providerBeforeFail=providerCount,failed=await runner(later)(whiskyOrigin,urls,old,{complete:true,queueRouting:flags});
  assert.equal(providerCount,providerBeforeFail);assert.equal(failed.attempted,2);assert.deepEqual(get(failed,later).counts,expected(0,2,0,0));
  const beforeRetry=fetchCount;renderFails=false;
  const cooling=await runner(later+DAY)(whiskyOrigin,urls,failed,{complete:true,queueRouting:flags});
  assert.equal(fetchCount,beforeRetry);assert.equal(cooling.attempted,0);assert.equal(providerCount,providerBeforeFail);
  returnOld=true;
  const wrongRubric=await runner(later)(whiskyOrigin,urls,old,{complete:true,queueRouting:flags});
  assert.equal(wrongRubric.scored,0);assert.ok(wrongRubric.visits!.every(v=>!v.bodyExtractorVersion));
  assert.ok(wrongRubric.queue.every(v=>!v.bodyExtractorVersion));
  assert.deepEqual(get(wrongRubric,later).counts,expected(0,2,0,0));
  console.log('Whisky JP legacy detail receipts wait for real corrected native score; hold, budget, cooldown and old rubric remain fail closed');
}


// No score inheritance across the library metadata boundary. Keep the
// existing bounded rotation, holds and failure cooldown; use only a real new
// provider observation (mocked here) with the new extractor version.
{
  const origin='https://books.antonbase.com',url=origin+'/library/editorial-fixture/',keys=new Set([canonicalKey(url)]),cleared=new Set<string>();
  const day=Date.parse('2026-12-23T21:59:40Z'),later=day+DAY,at=new Date(day).toISOString(),nextAt=new Date(later).toISOString();
  const html=readFileSync(new URL('./fixtures/library-dossier-shell.html',import.meta.url),'utf8');
  const sample=finalDraftSample(url,origin,html)!;assert.ok(sample);
  assert.equal(requiredPublicExtractorVersion(url),'library-editorial-v1');
  assert.equal(requiredPublicExtractorVersion(url.replace(/\/$/,'')),'library-editorial-v1');
  assert.equal(requiredPublicExtractorVersion(origin+'/books/editorial-fixture/'),undefined);
  assert.equal(requiredPublicExtractorVersion('https://other.antonbase.com/library/editorial-fixture/'),undefined);
  const old:EditorialTriage=prepareEditorialQueueEvidence({
    status:'sampled',capturedAt:at,cursor:null,inventoryCount:1,attempted:1,scored:1,
    queue:[{url,observedAt:at,excerptSha:sample.excerptSha,valueRisk:.1,claimRisk:.2}],
    visits:[{key:canonicalKey(url),at,scoredAt:at,fullSha:sample.fullSha,excerptSha:sample.excerptSha,valueRisk:.1,claimRisk:.2,scoreRubricVersion:CLEF_REPAIR_RUBRIC}],
  },keys,cleared,undefined,flags,true,canonicalKey);
  const skipped=prepareEditorialQueueEvidence({...old,status:'skipped',capturedAt:nextAt,attempted:0,scored:0},keys,cleared,undefined,flags,true,canonicalKey,old);
  assert.deepEqual(get(skipped,later).counts,expected(0,1,0,0));
  let reads=0,posts=0,fail=false,oldRubric=false;
  const mock:typeof fetch=async(input,init)=>{
    if(init?.method==='POST'){
      posts++;const payload=JSON.parse(String(init.body));assert.deepEqual(payload.excerpts,[sample.excerpt]);
      assert.doesNotMatch(JSON.stringify(payload),/9780000000000|架空の参照版/);
      return reply([.2],oldRubric?{rubricVersion:'unverified-old'}:{});
    }
    reads++;assert.equal(path(input),url);
    return new Response(fail?'unavailable':html,{status:fail?503:200,headers:{'content-type':'text/html'}});
  };
  const runner=(time:number)=>createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=> 'test-only'},mock,()=>new Date(time));
  const noFree=await createEditorialTriage({},mock,()=>new Date(later))(origin,[url],old,{complete:true,queueRouting:flags});
  assert.deepEqual(get(noFree,later).counts,expected(0,1,0,0));assert.equal(reads,0);assert.equal(posts,0);
  const held=await runner(later)(origin,[url],old,{complete:true,blockedKeys:keys,queueRouting:flags});
  assert.deepEqual(get(held,later).counts,expected(0,0,0,1));assert.equal(reads,0);assert.equal(posts,0);
  const fresh=await runner(later)(origin,[url],old,{complete:true,queueRouting:flags});
  assert.equal(reads,1);assert.equal(posts,1);assert.equal(fresh.scored,1);assert.equal(fresh.reused,0);
  assert.equal(fresh.visits?.[0].bodyExtractorVersion,'library-editorial-v1');
  assert.equal(fresh.queue[0].bodyExtractorVersion,'library-editorial-v1');
  assert.deepEqual(get(fresh,later).counts,expected(1,0,0,0));
  const cooldown=await runner(later+DAY)(origin,[url],fresh,{complete:true,queueRouting:flags});
  assert.equal(reads,1);assert.equal(posts,1);assert.equal(cooldown.attempted,0);
  fail=true;
  const failed=await runner(later)(origin,[url],old,{complete:true,queueRouting:flags});
  assert.deepEqual(get(failed,later).counts,expected(0,1,0,0));assert.equal(posts,1);
  fail=false;const retryHold=await runner(later+DAY)(origin,[url],failed,{complete:true,queueRouting:flags});
  assert.equal(retryHold.attempted,0);assert.equal(posts,1);
  oldRubric=true;
  const wrong=await runner(later)(origin,[url],old,{complete:true,queueRouting:flags});
  assert.equal(wrong.scored,0);assert.ok(wrong.visits?.every(v=>!v.bodyExtractorVersion));
  console.log('Library dossier marker: true new native observation required, no old hash reuse, holds/cooldown/free gates unchanged');
}


// Reporting only: scope already computed by the existing worklist query.
// The base snapshot remains partial and never turns historical scores into
// current pass/fail. No additional query is made by the counts projection.
{
  const siteOrigin='https://books.antonbase.com', id='books', repository='owner/books';
  const time=Date.now()-1000, capturedAt=new Date(time).toISOString();
  const urls=['a','b','c','d','e','f'].map(x=>siteOrigin+'/library/'+x+'/');
  const sha='a'.repeat(64), marker='library-editorial-v1';
  const mk=(url:string,valueRisk:number,bodyExtractorVersion?:string)=>({url,observedAt:capturedAt,excerptSha:sha,valueRisk,claimRisk:.1,...(bodyExtractorVersion?{bodyExtractorVersion}:{})});
  const queue=[mk(urls[0],.25,marker),mk(urls[1],.35,marker),mk(urls[2],.15,marker),mk(urls[3],.3),mk(urls[4],.4,marker)];
  const raw:EditorialTriage={status:'sampled',capturedAt,cursor:null,inventoryCount:6,attempted:5,scored:5,queue,
    visits:queue.map(q=>({key:canonicalKey(q.url),at:capturedAt,scoredAt:capturedAt,fullSha:sha,excerptSha:sha,valueRisk:q.valueRisk,claimRisk:q.claimRisk,scoreRubricVersion:CLEF_REPAIR_RUBRIC,...(q.bodyExtractorVersion?{bodyExtractorVersion:q.bodyExtractorVersion}:{}),routingObservation:{inventorySeenAt:capturedAt}})),
    queueRouting:{policyVersion:'clef-repair-v2',rubricVersion:CLEF_REPAIR_RUBRIC,capturedAt,inventoryComplete:true,heldLookupComplete:false,releaseLookupComplete:false,unscoredInInventory:1,heldInScope:1,heldScoreKeys:[canonicalKey(urls[4])],manualHoldKeys:[]}};
  const base=readEditorialRepairRouting(raw,canonicalKey,time);
  assert.deepEqual(base.counts,expected(0,5,0,1));
  assert.deepEqual(base.recheckEvidence,{unscoredInObservedInventory:1,historicalNativeAboveThreshold:2,historicalNativeAtOrBelowThreshold:1,unknownOrIncompatible:1});
  assert.deepEqual(base.evidenceCoverage,{inventoryComplete:true,heldLookupComplete:false,releaseLookupComplete:false});
  const task={siteId:id,repo:repository,status:'in_progress',targetUrls:[urls[1]],history:[],gitOperationCheckpoint:null,deploymentVerification:{status:'pending'}};
  let reads=0;
  const readAt=new Date(time+500).toISOString();
  const fetchFixture=async()=>{reads++;return [{document:{name:'projects/test/databases/(default)/documents/seoTasks/one',fields:Object.fromEntries(Object.entries(task).map(([key,item])=>[key,field(item)]))},readTime:readAt}]};
  const scoped=await siteEditorialWorklist(id,siteOrigin,raw,fetchFixture,time+500,repository);
  assert.equal(reads,1);
  if(scoped.status!=='site_tasks_verified')throw Error('expected_scoped_worklist');
  assert.equal(scoped.sourceCapturedAt,capturedAt);assert.equal(scoped.taskReadTime,readAt);
  assert.equal(scoped.activeReviewQueue.length,1);
  assert.deepEqual(scoped.activeReviewQueue,[{...queue[0],fullSha:sha}]);
  assert.equal(scoped.scopedRepairQueue.observation,'tracked_rows_as_of_source_capture_not_live_inventory');
  assert.deepEqual(scoped.scopedRepairQueue.counts,expected(1,2,1,2));
  assert.deepEqual(scoped.scopedRepairQueue.recheckEvidence,{unscoredInObservedInventory:1,historicalNativeAboveThreshold:0,historicalNativeAtOrBelowThreshold:0,unknownOrIncompatible:1});
  assert.deepEqual(scoped.scopedRepairQueue.evidenceCoverage,{inventoryComplete:true,heldLookupComplete:true,releaseLookupComplete:true});
  assert.deepEqual(readEditorialRepairRouting(raw,canonicalKey,time).counts,expected(0,5,0,1));
  const completeScope={...raw,queueRouting:{...raw.queueRouting!,heldLookupComplete:true,releaseLookupComplete:true}};
  reads=0;const digest=await siteEditorialWorklist(id,siteOrigin,completeScope,fetchFixture,time,repository);
  assert.equal(reads,0);if(digest.status!=='digest')throw Error('expected_digest_worklist');
  assert.deepEqual(digest.scopedRepairQueue.counts,readEditorialRepairRouting(completeScope,canonicalKey,time).counts);
  assert.deepEqual(digest.activeReviewQueue.map(q=>q.url),[urls[1],urls[0]]);
  assert.ok(digest.activeReviewQueue.every(q=>q.fullSha===sha));
  assert.ok(readEditorialRepairRouting(completeScope,canonicalKey,time).activeReviewQueue.every(q=>!Object.hasOwn(q,'fullSha')));

  // The scoped routing intentionally combines original and verified-release
  // evidence. A legitimate scoped release can numerically replace a malformed
  // stored lastKnownReleaseAt without changing routing. That must not turn
  // the original digest visit into optional full-body proof.
  const originalReleaseTask={...task,status:'completed',targetUrls:[urls[0]],deploymentVerification:{
    status:'verified',checkedAt:new Date(time-500).toISOString(),productionUrl:urls[0],deployedCommitSha:'a'.repeat(40)}};
  const originalObservation=async(original:EditorialTriage,released=originalReleaseTask)=>{
    let count=0;
    const before=JSON.stringify(original);
    const result=await siteEditorialWorklist(id,siteOrigin,original,async()=>{
      count++;return [{document:{name:'projects/test/databases/(default)/documents/seoTasks/released-known',
       fields:Object.fromEntries(Object.entries(released).map(([key,item])=>[key,field(item)]))},readTime:readAt}];
    },time+500,repository);
    assert.equal(count,1);assert.equal(JSON.stringify(original),before);
    if(result.status!=='site_tasks_verified')throw Error('expected_released_scope');
    return result;
  };
  for(const lastKnownReleaseAt of [null,String(time-1000),-1,undefined]){
    const original=structuredClone(raw);
    Object.assign(original.visits![0].routingObservation!,{lastKnownReleaseAt});
    const projected=await originalObservation(original);
    assert.deepEqual(projected.scopedRepairQueue.counts,expected(2,2,1,1));
    const retained=projected.activeReviewQueue.find(q=>q.url===urls[0]);assert.ok(retained);
    assert.equal(Object.hasOwn(retained,'fullSha'),false);
    assert.equal(projected.activeReviewQueue.find(q=>q.url===urls[1])?.fullSha,sha);
  }
  const originalAbsent=await originalObservation(raw);
  assert.deepEqual(originalAbsent.scopedRepairQueue.counts,expected(2,2,1,1));
  assert.equal(originalAbsent.activeReviewQueue.find(q=>q.url===urls[0])?.fullSha,sha);
  const originalValid=structuredClone(raw);
  originalValid.visits![0].routingObservation!.lastKnownReleaseAt=time-1000;
  assert.equal((await originalObservation(originalValid)).activeReviewQueue.find(q=>q.url===urls[0])?.fullSha,sha);
  const lateObservation=await originalObservation(raw,{...originalReleaseTask,deploymentVerification:{
    ...originalReleaseTask.deploymentVerification,checkedAt:readAt}});
  assert.deepEqual(lateObservation.scopedRepairQueue.counts,expected(1,3,1,1));
  assert.equal(lateObservation.activeReviewQueue.some(q=>q.url===urls[0]),false);
  // A larger complete read must not drop ownership/refusal/release evidence
  // after the former boundary. These are still the original validator and
  // exact observed row hashes; the base score state is not changed.
  const manyRows=Array.from({length:100},(_,i)=>({document:{name:'projects/test/databases/(default)/documents/seoTasks/neutral-'+i,
    fields:Object.fromEntries(Object.entries({...task,targetUrls:[siteOrigin+'/library/unrelated-'+i+'/']}).map(([key,item])=>[key,field(item)]))},readTime:readAt}));
  const row=(name:string,t:unknown)=>({document:{name:'projects/test/databases/(default)/documents/seoTasks/'+name,
    fields:Object.fromEntries(Object.entries(t as object).map(([key,item])=>[key,field(item)]))},readTime:readAt});
  const refusal={...task,status:'cancelled',targetUrls:[urls[1]],history:[{event:'worker_operation_refused'}]};
  const release={...task,status:'completed',targetUrls:[urls[0]],deploymentVerification:{status:'verified',checkedAt:readAt,productionUrl:urls[0],deployedCommitSha:'a'.repeat(40)}};
  reads=0;
  const late=await siteEditorialWorklist(id,siteOrigin,raw,async body=>{
    reads++;assert.equal(body.structuredQuery.limit,200);assert.equal(body.structuredQuery.where.fieldFilter.value.stringValue,id);
    return [...manyRows,row('refusal',refusal),row('release',release)];
  },time+500,repository);
  assert.equal(reads,1);assert.equal(late.status,'site_tasks_verified');
  assert.deepEqual(late.activeReviewQueue,[]);
  assert.deepEqual(late.scopedRepairQueue?.counts,expected(0,3,1,2));
  const lateAlias=await siteEditorialWorklist(id,siteOrigin,raw,async()=>[...manyRows,row('foreign',{...task,targetUrls:['https://foreign.pages.dev/library/a/']})],time+500,repository);
  if(lateAlias.status!=='unavailable')throw Error('expected late alias hold');assert.equal(lateAlias.reason,'scope_or_alias');
  // Live scope identity can only add a hold from the complete snapshot. It
  // may not create a release, mutate raw evidence, or suppress other owners.
  const legacyUrl='https://books-old.pages.dev/library/b';
  const legacy={...task,status:'proposed',targetUrls:[legacyUrl],resultCommitSha:null,executionClaim:null,
    gitOperationCheckpoint:null,completedAt:null,acceptanceChecks:[],history:[{event:'ready',at:capturedAt,actor:'fixture',detail:'old target planning'}],
    deliveryHandoff:{state:'none',validationSummary:'',updatedAt:null,lastError:'',handedOffAt:null,baseSha:null,headSha:null,branch:null,prUrl:null,prNumber:null},
    deploymentVerification:{status:'pending',productionUrl:legacyUrl,deployedCommitSha:null,checkedAt:null,detail:'pending'}};
  let calls=0;
  const oldProof=async(source:string,site:{id:string;repository:string;productionUrl:string},names:readonly string[])=>{
    calls++;assert.equal(source,legacyUrl);assert.deepEqual(site,{id,repository,productionUrl:siteOrigin});
    assert.equal(names.length,1);return urls[1];
  };
  const before=JSON.stringify({raw,legacy});
  const recovered=await siteEditorialWorklist(id,siteOrigin,raw,async()=>[row('legacy',legacy)],time+500,repository,oldProof);
  assert.equal(calls,1);assert.equal(recovered.status,'site_tasks_verified');
  assert.deepEqual(recovered.scopedRepairQueue?.counts,expected(1,2,1,2));
  assert.deepEqual(recovered.activeReviewQueue.map(q=>q.url),[urls[0]]);
  assert.equal(JSON.stringify({raw,legacy}),before);
  // The official task reader supplies five absence defaults. The all-status
  // raw projection can recognize only genuine omission, and only for the
  // same hold-only candidate. A missing field must not manufacture a release
  // or unlock the aliased target itself.
  for(const omitted of [
    ['acceptanceChecks'],
    ['executionClaim','gitOperationCheckpoint','acceptanceChecks','deliveryHandoff','deploymentVerification'],
  ]){
    const incomplete=Object.fromEntries(Object.entries(legacy).filter(([k])=>!omitted.includes(k)));
    const original=JSON.stringify(incomplete);calls=0;
    const inferred=await siteEditorialWorklist(id,siteOrigin,raw,async()=>[row('legacy',incomplete)],time+500,repository,oldProof);
    assert.equal(calls,1);assert.equal(inferred.status,'site_tasks_verified');
    assert.deepEqual(inferred,recovered);
    assert.deepEqual(inferred.scopedRepairQueue?.counts,expected(1,2,1,2));
    assert.deepEqual(inferred.activeReviewQueue.map(q=>q.url),[urls[0]]);
    assert.equal(JSON.stringify(incomplete),original);assert.equal(JSON.stringify({raw,legacy}),before);
  }
  // An explicitly corrected, never-started wrong-domain row contributes only
  // conservative holds for a unique later canonical, verified replacement.
  // It cannot turn a foreign URL into an alias or a release, and never calls
  // the Cloudflare provider. Exact task parent proof reuses the same query.
  const oldWrongOrigin='https://mistyped.example.test';
  const wrongTargets=[urls[1],urls[4]].map(x=>x.replace(siteOrigin,oldWrongOrigin));
  const stamp=(delta:number)=>new Date(time+delta).toISOString();
  const oldWrong={...legacy,status:'cancelled',targetUrls:wrongTargets,
    history:[{event:'ready',at:stamp(-1000),actor:'fixture',detail:'created'},
      {event:'target_url_correction',at:stamp(-900),actor:'fixture',detail:'corrected'}],
    deploymentVerification:{...legacy.deploymentVerification,productionUrl:wrongTargets[0]}};
  const branch='seo/verified-replacement',headSha='d'.repeat(40),baseSha='c'.repeat(40),resultCommitSha='b'.repeat(40);
  const completedAt=stamp(-400);
  const successor={...legacy,status:'completed',targetUrls:[urls[1],urls[4]].map(x=>x.replace(/\/$/,'')),
    completedAt,resultCommitSha,history:[{event:'ready',at:stamp(-800),actor:'planner',detail:'ready'},
      {event:'worker_claimed',at:stamp(-750),actor:'worker',detail:'claimed'},
      {event:'delivery_merged',at:completedAt,actor:'seo_delivery_controller',detail:'merged'}],
    gitOperationCheckpoint:{phase:'handed_off',transport:'prepared',runId:'fixture-run',branch,baseSha,headSha,
      paths:['src/b.md','src/e.md'],detail:'prepared',updatedAt:stamp(-600)},
    deliveryHandoff:{state:'merged',branch,baseSha,headSha,prNumber:1,prUrl:'https://github.com/'+repository+'/pull/1',
      updatedAt:completedAt,handedOffAt:stamp(-500),validationSummary:'verified',lastError:''},
    deploymentVerification:{status:'verified',productionUrl:siteOrigin+'/',deployedCommitSha:resultCommitSha,checkedAt:stamp(-300),detail:'verified'}};
  const targetParent='projects/test/databases/(default)/documents/seoTasks/';
  let parentChecks=0,providerCalls=0;
  const parentProof=(names:readonly string[])=>{parentChecks++;return names.length>0&&names.every(n=>n.startsWith(targetParent)&&/^[^/]+$/.test(n.slice(targetParent.length)))};
  const correctionResolver=async()=>{providerCalls++;return null;};
  const correctedLookup=async(rows:ReturnType<typeof row>[],prove?:typeof parentProof)=>{
    const original=JSON.stringify(rows);let count=0;
    const res=await siteEditorialWorklist(id,siteOrigin,raw,async q=>{count++;
      assert.equal(q.structuredQuery.limit,200);assert.equal(q.structuredQuery.select.fields.length,13);
      return rows;
    },time+500,repository,correctionResolver,prove);
    assert.equal(count,1);assert.equal(JSON.stringify(rows),original);assert.equal(providerCalls,0);
    return res;
  };
  const correctionRows=[row('wrong-target',oldWrong),row('verified-replacement',successor)];
  const correction=await correctedLookup(correctionRows,parentProof);
  assert.equal(parentChecks,1);assert.equal(correction.status,'site_tasks_verified');
  assert.deepEqual(correction.activeReviewQueue.map(q=>q.url),[urls[0]]);
  assert.deepEqual(correction.scopedRepairQueue?.counts,expected(1,2,1,2));
  const absentWrong=Object.fromEntries(Object.entries(oldWrong).filter(([k])=>!['executionClaim','gitOperationCheckpoint','acceptanceChecks','deliveryHandoff','deploymentVerification'].includes(k)));
  assert.deepEqual(await correctedLookup([row('wrong-target',absentWrong),row('verified-replacement',successor)],parentProof),correction);

  // Complete typed correction can now return the full owner projection without
  // changing routing, transferring ownership, or reclassifying the old URL.
  const strictWrong={...oldWrong,articleIds:[]};
  const strictSuccessor={...successor,articleIds:[]};
  const strictRows=[row('wrong-target',strictWrong),row('verified-replacement',strictSuccessor)];
  const strictCorrected:any=await correctedLookup(strictRows,parentProof);
  assert.equal(strictCorrected.status,'site_tasks_verified');
  assert.deepEqual(strictCorrected.scopedRepairQueue,correction.scopedRepairQueue);
  assert.deepEqual(strictCorrected.activeReviewQueue,correction.activeReviewQueue);
  assert.equal(strictCorrected.taskOwnershipSnapshot.taskCount,2);
  assert.equal(strictCorrected.sameTaskReclaimHints,undefined);
  assert.equal(strictCorrected.claimLeaseDiagnostic,undefined);
  const original=strictCorrected.taskOwnershipSnapshot.rows.find((r:any)=>r.taskId==='wrong-target');
  const replacement=strictCorrected.taskOwnershipSnapshot.rows.find((r:any)=>r.taskId==='verified-replacement');
  assert.equal(original.targetScope,'explicit_cancelled_wrong_target');
  assert.deepEqual(original.targetUrls,wrongTargets);
  assert.equal(original.legacySourceTargets,undefined);
  assert.equal(original.requiresIdentityProof,true);
  assert.equal(replacement.targetScope,'same_origin');
  assert.deepEqual(replacement.targetUrls,strictSuccessor.targetUrls);
  for(const projected of [original,replacement]){
    assert.equal(projected.protectedScope,true);assert.equal(projected.heldTargets,true);
    assert.equal(projected.priorOperationUnresolved,true);assert.equal(projected.requiresPathProof,true);
  }
  // Retain a separate locally cancelled/refused, previously attempted row
  // for the same canonical targets; it cannot be absorbed into the correction.
  const refused={...strictSuccessor,status:'cancelled',completedAt:null,resultCommitSha:null,
    history:[...strictSuccessor.history.slice(0,2),{event:'worker_operation_refused',at:stamp(-400),actor:'worker',detail:'refused'}],
    gitOperationCheckpoint:{...strictSuccessor.gitOperationCheckpoint,branch:'seo/refused-owner'},
    deliveryHandoff:{...strictSuccessor.deliveryHandoff,state:'push_pending',branch:'seo/refused-owner',prNumber:null,prUrl:null,lastError:'refused'},
    deploymentVerification:{...legacy.deploymentVerification,productionUrl:strictSuccessor.targetUrls[0]}};
  const strictWithRefusal:any=await correctedLookup([...strictRows,row('refused-owner',refused)],parentProof);
  assert.equal(strictWithRefusal.taskOwnershipSnapshot.taskCount,3);
  const refusedRow=strictWithRefusal.taskOwnershipSnapshot.rows.find((r:any)=>r.taskId==='refused-owner');
  assert.equal(refusedRow.recordedRefusal,true);assert.equal(refusedRow.priorOperationUnresolved,true);assert.equal(refusedRow.protectedScope,true);
  assert.deepEqual(strictWithRefusal.activeReviewQueue,correction.activeReviewQueue);
  for(const incomplete of [
    [row('wrong-target',{...strictWrong,articleIds:['unknown']}),row('verified-replacement',strictSuccessor)],
    [row('wrong-target',oldWrong),row('verified-replacement',strictSuccessor)],
    [row('wrong-target',strictWrong),row('verified-replacement',successor)],
    [row('wrong-target',{...strictWrong,id:'stored-id'}),row('verified-replacement',strictSuccessor)],
    [row('wrong-target',strictWrong),row('verified-replacement',{...strictSuccessor,unprojectedField:true})],
    [row('wrong-target',{...strictWrong,targetUrls:[wrongTargets[0],urls[4]]}),row('verified-replacement',strictSuccessor)],
    [row('wrong-target',{...strictWrong,executionClaim:{runId:'active'}}),row('verified-replacement',strictSuccessor)],
  ]){
    const rejected:any=await correctedLookup(incomplete,parentProof);
    assert.equal(rejected.taskOwnershipSnapshot,undefined);
    assert.equal(rejected.sameTaskReclaimHints,undefined);
  }
  console.log('Strict corrected wrong-target ownership: foreign row and replacement remain held; refused owner unchanged, independent routing unchanged, incomplete proof rejected.');
  // Historical pre-implementation replan of a Pages URL. The old URL stays
  // foreign and protected; only the separately completed canonical successor
  // contributes the known target hold. No Cloudflare lookup or alias proof.
  const oldReplanURL='https://books-old.pages.dev/blog/b';
  const canonicalReplanURL=siteOrigin+'/blog/b/',independentReplanURL=siteOrigin+'/blog/a/';
  const blogQueue=[mk(independentReplanURL,.25),mk(canonicalReplanURL,.35)];
  const blogRaw:EditorialTriage={...raw,inventoryCount:2,attempted:2,scored:2,queue:blogQueue,
    visits:blogQueue.map(q=>({key:canonicalKey(q.url),at:capturedAt,scoredAt:capturedAt,fullSha:sha,excerptSha:sha,valueRisk:q.valueRisk,claimRisk:q.claimRisk,scoreRubricVersion:CLEF_REPAIR_RUBRIC,routingObservation:{inventorySeenAt:capturedAt}})),
    queueRouting:{...raw.queueRouting!,unscoredInInventory:0,heldInScope:0,heldScoreKeys:[]}};
  const replanOld={...strictWrong,status:'superseded',targetUrls:[oldReplanURL],
    history:['ready','worker_claimed','skipped_cooldown','skipped_cooldown','cooldown_deferred','allocation_classified','revalidated_and_reopened','cooldown_deferred','superseded_by_current_year_canonical_replan'].map((event,i)=>({event,at:stamp([-2000,-1950,-1900,-1850,-1800,-1700,-1600,-1500,-900][i]),actor:'fixture',
      detail:i===8?'Replacement canonical-replan saved and read back ready. Old proposed 2026/Pages URL task was never implemented and has no unresolved claim/checkpoint/PR/ref. Exact canonical post-update crawl 2026-11-08, changeAllowed true, 2027 official SKU and planner guide confirmed. Preserve old evidence; this is not completed delivery.':'ordinary no-write history'})),
    deploymentVerification:{...legacy.deploymentVerification,productionUrl:oldReplanURL}};
  const replanBranch='seo/canonical-replan';
  const replanSuccessor={...strictSuccessor,targetUrls:[canonicalReplanURL],articleIds:['fixture-article'],
    history:['ready','worker_claimed','git_checkpoint_started','git_checkpoint_handoff_intent','delivery_push_pending','delivery_push_reconciled','delivery_pr_opened','central_ci_passed','delivery_merged'].map((event,i)=>({event,at:stamp([-950,-850,-800,-750,-700,-650,-550,-450,-400][i]),actor:i===8?'seo_delivery_controller':'fixture',detail:'ordinary central delivery'})),
    gitOperationCheckpoint:{...strictSuccessor.gitOperationCheckpoint,branch:replanBranch,paths:['src/content/blog/b.mdx']},
    deliveryHandoff:{...strictSuccessor.deliveryHandoff,branch:replanBranch}};
  const replanRows=[row('old-replan',replanOld),row('canonical-replan',replanSuccessor)];
  const replanLookup=async(rows:ReturnType<typeof row>[],prove=parentProof)=>{
    const original=JSON.stringify(rows);let reads=0;
    const result=await siteEditorialWorklist(id,siteOrigin,blogRaw,async q=>{
      reads++;assert.equal(q.structuredQuery.select.fields.length,13);return rows;
    },time+500,repository,correctionResolver,prove);
    assert.equal(reads,1);assert.equal(JSON.stringify(rows),original);assert.equal(providerCalls,0);return result;
  };
  const replan:any=await replanLookup(replanRows);
  assert.equal(replan.status,'site_tasks_verified');
  assert.deepEqual(replan.activeReviewQueue.map((q:any)=>q.url),[independentReplanURL]);
  assert.equal(replan.taskOwnershipSnapshot.taskCount,2);
  assert.equal(replan.sameTaskReclaimHints,undefined);assert.equal(replan.claimLeaseDiagnostic,undefined);
  const originalReplan=replan.taskOwnershipSnapshot.rows.find((r:any)=>r.taskId==='old-replan');
  const canonicalSuccessor=replan.taskOwnershipSnapshot.rows.find((r:any)=>r.taskId==='canonical-replan');
  assert.equal(originalReplan.targetScope,'explicit_superseded_legacy_target');
  assert.deepEqual(originalReplan.targetUrls,[oldReplanURL]);assert.equal(originalReplan.legacySourceTargets,undefined);
  assert.equal(canonicalSuccessor.targetScope,'same_origin');assert.deepEqual(canonicalSuccessor.targetUrls,[canonicalReplanURL]);
  for(const r of [originalReplan,canonicalSuccessor]){
    assert.equal(r.protectedScope,true);assert.equal(r.heldTargets,true);assert.equal(r.requiresPathProof,true);
  }
  const independentOwner={...strictWrong,status:'ready',targetUrls:[canonicalReplanURL],history:[{event:'ready',at:stamp(-100),actor:'fixture',detail:'ready'}],
    deploymentVerification:{...legacy.deploymentVerification,productionUrl:canonicalReplanURL}};
  const alongside:any=await replanLookup([...replanRows,row('other-existing-owner',independentOwner)]);
  assert.equal(alongside.taskOwnershipSnapshot.taskCount,3);assert.deepEqual(alongside.activeReviewQueue,replan.activeReviewQueue);
  assert.equal(alongside.taskOwnershipSnapshot.rows.find((r:any)=>r.taskId==='other-existing-owner').protectedScope,true);
  for(const rows of [
    [row('old-replan',replanOld)],
    [row('old-replan',replanOld),row('wrong-successor',replanSuccessor)],
    [...replanRows,row('second-old-replan',replanOld)],
    [row('old-replan',{...replanOld,status:'ready'}),row('canonical-replan',replanSuccessor)],
    [row('old-replan',{...replanOld,repo:'other/repo'}),row('canonical-replan',replanSuccessor)],
    [row('old-replan',{...replanOld,targetUrls:[oldReplanURL,independentReplanURL]}),row('canonical-replan',replanSuccessor)],
    [row('old-replan',{...replanOld,executionClaim:{runId:'active'}}),row('canonical-replan',replanSuccessor)],
    [row('old-replan',{...replanOld,gitOperationCheckpoint:{phase:'started'}}),row('canonical-replan',replanSuccessor)],
    [row('old-replan',{...replanOld,history:replanOld.history.map((e,i)=>i===2?{...e,event:'worker_operation_refused'}:e)}),row('canonical-replan',replanSuccessor)],
    [row('old-replan',{...replanOld,history:replanOld.history.map((e,i)=>i===2?{...e,event:'unknown_git_write'}:e)}),row('canonical-replan',replanSuccessor)],
    [row('old-replan',{...replanOld,history:replanOld.history.filter((_,i)=>i!==3)}),row('canonical-replan',replanSuccessor)],
    [row('old-replan',{...replanOld,history:replanOld.history.map((e,i)=>i===4?{...e,event:'allocation_classified'}:i===5?{...e,event:'cooldown_deferred'}:e)}),row('canonical-replan',replanSuccessor)],
    [row('old-replan',{...replanOld,history:replanOld.history.map((e,i)=>i===8?{...e,detail:e.detail+' Earlier work published separately.'}:e)}),row('canonical-replan',replanSuccessor)],
    [row('old-replan',Object.fromEntries(Object.entries(replanOld).filter(([k])=>k!=='executionClaim'))),row('canonical-replan',replanSuccessor)],
    [row('old-replan',replanOld),row('canonical-replan',{...replanSuccessor,targetUrls:[independentReplanURL]})],
    [row('old-replan',replanOld),row('canonical-replan',{...replanSuccessor,status:'in_progress'})],
    [row('old-replan',replanOld),row('canonical-replan',{...replanSuccessor,gitOperationCheckpoint:{...replanSuccessor.gitOperationCheckpoint,paths:['src/shared.mdx']}})],
    [row('old-replan',replanOld),row('canonical-replan',{...replanSuccessor,deploymentVerification:{...replanSuccessor.deploymentVerification,status:'pending'}})],
    [row('old-replan',replanOld),row('canonical-replan',{...replanSuccessor,history:replanSuccessor.history.map((e,i)=>i===1?{...e,at:stamp(-940)}:e)})],
    [row('old-replan',replanOld),row('canonical-replan',{...replanSuccessor,history:replanSuccessor.history.map((e,i)=>i===4?{...e,event:'worker_operation_refused'}:e)})],
    [...replanRows,row('foreign-other',{...independentOwner,repo:'foreign/repo'})],
  ]){
    const invalid=await replanLookup(rows);assert.equal(invalid.status,'unavailable');assert.deepEqual(invalid.activeReviewQueue,[]);
  }
  assert.equal((await replanLookup(replanRows,()=>false)).status,'unavailable');
  // Only the existing authenticated exact-response and physical-parent
  // witnesses permit a bounded lookup pointer; routing stays unavailable.
  const invalidLocal={...replanSuccessor,targetUrls:[independentReplanURL],
    deploymentVerification:{...replanSuccessor.deploymentVerification,checkedAt:null}};
  const invalidRows=[...replanRows,row('local-invalid-evidence',invalidLocal)];
  assert.equal(Object.hasOwn(await replanLookup(invalidRows),'otherTaskDiagnostic'),false);
  const diagnosticLookup=async(rows:ReturnType<typeof row>[],parent=parentProof,proof=true)=>{
    let actualQuery:unknown,reads=0;
    const result=await siteEditorialWorklist(id,siteOrigin,blogRaw,async q=>{reads++;actualQuery=q;return rows;},
      time+500,repository,correctionResolver,parent,(q,r)=>proof&&q===actualQuery&&r===rows);
    assert.equal(reads,1);assert.equal(providerCalls,0);return result;
  };
  const explained:any=await diagnosticLookup(invalidRows);
  assert.equal(explained.status,'unavailable');assert.equal(explained.scopeDiagnostic,'other_task_unproven');
  assert.deepEqual(explained.activeReviewQueue,[]);assert.equal(explained.scopedRepairQueue,null);
  assert.deepEqual(explained.otherTaskDiagnostic,{cause:'invalid_evidence',taskId:'local-invalid-evidence'});
  const repoMismatch:any=await diagnosticLookup([...replanRows,row('other-repo-private-id',{...invalidLocal,repo:'foreign/repo'})]);
  assert.deepEqual(repoMismatch.otherTaskDiagnostic,{cause:'repo_mismatch'});
  assert.equal(JSON.stringify(repoMismatch).includes('other-repo-private-id'),false);

  // A genuinely never-implemented old issue rejection had no verification
  // record. Only the exact raw missing/null legacy default may isolate that
  // local target as a manual hold; the other legacy Pages hold stays intact.
  const issueURL=siteOrigin+'/blog/c/',issueQ=mk(issueURL,.45);
  const issueRaw:EditorialTriage={...blogRaw,inventoryCount:3,attempted:3,scored:3,
    queue:[...blogQueue,issueQ],visits:[...blogRaw.visits!,{key:canonicalKey(issueURL),at:capturedAt,scoredAt:capturedAt,fullSha:sha,excerptSha:sha,
      valueRisk:issueQ.valueRisk,claimRisk:issueQ.claimRisk,scoreRubricVersion:CLEF_REPAIR_RUBRIC,routingObservation:{inventorySeenAt:capturedAt}}]};
  const rejectedIssue={...strictWrong,status:'superseded',targetUrls:[issueURL],deploymentVerification:null,
    history:[
      {event:'proposed',at:stamp(-3000),actor:'chatgpt_scheduler',detail:'SEO task record created before GitHub Issue issuance.'},
      {event:'issue_create_failed',at:stamp(-2900),actor:'chatgpt_scheduler',detail:'GitHub Issue creation was attempted twice after the task record was created, but the connector write was blocked by OpenAI safety checks. Task remains proposed and resumable; no GitHub Issue was created.'},
      {event:'superseded_by_existing_completed_issue',at:stamp(-2800),actor:'chatgpt_manual_verification',
        detail:"The scheduled planner proposed an already completed change. GitHub books Issue #2 is closed/completed; current src/content/blog/c.mdx already has the required title 'Reader guide', exact description, and answer-first lead. Proposed task superseded, not completed."}]};
  const issueLookup=async(rows:ReturnType<typeof row>[],parent=parentProof,proof=true)=>{
    let query:unknown,reads=0;const result=await siteEditorialWorklist(id,siteOrigin,issueRaw,async q=>{reads++;query=q;return rows;},
      time+500,repository,correctionResolver,parent,(q,r)=>proof&&q===query&&r===rows);
    assert.equal(reads,1);assert.equal(providerCalls,0);return result;
  };
  const declinedRows=[...replanRows,row('rejected-issue',rejectedIssue)];
  for(const old of [rejectedIssue,Object.fromEntries(Object.entries(rejectedIssue).filter(([k])=>k!=='deploymentVerification')),
    {...rejectedIssue,deliveryHandoff:null}]){
    const confirmed:any=await issueLookup([...replanRows,row('rejected-issue',old)]);
    assert.equal(confirmed.status,'site_tasks_verified');
    assert.deepEqual(confirmed.activeReviewQueue.map((q:any)=>q.url),[independentReplanURL]);
    assert.equal(confirmed.taskOwnershipSnapshot.taskCount,3);
    const declined=confirmed.taskOwnershipSnapshot.rows.find((r:any)=>r.taskId==='rejected-issue');
    assert.equal(declined.targetScope,'same_origin');assert.deepEqual(declined.targetUrls,[issueURL]);
    assert.equal(declined.protectedScope,true);assert.equal(declined.heldTargets,true);
    assert.equal(declined.recordedRefusal,true);assert.equal(declined.priorDenialOrReview,true);assert.equal(declined.requiresPathProof,true);
    assert.equal(confirmed.sameTaskReclaimHints,undefined);
  }
  for(const invalid of [
    await issueLookup(declinedRows,()=>false),await issueLookup(declinedRows,parentProof,false),
    await issueLookup([...declinedRows,row('other-rejected-issue',rejectedIssue)]),
    await issueLookup([...replanRows,row('rejected-issue',{...rejectedIssue,executionClaim:{actor:'worker'}})]),
    await issueLookup([...replanRows,row('rejected-issue',{...rejectedIssue,gitOperationCheckpoint:{phase:'started'}})]),
    await issueLookup([...replanRows,row('rejected-issue',{...rejectedIssue,deliveryHandoff:{state:'pr_open'}})]),
    await issueLookup([...replanRows,row('rejected-issue',{...rejectedIssue,history:rejectedIssue.history.map((ev,i)=>i===1?{...ev,detail:'Issue failed.'}:ev)})]),
    await issueLookup([...replanRows,row('rejected-issue',{...rejectedIssue,history:rejectedIssue.history.map((ev,i)=>i===2?{...ev,detail:ev.detail+' The task later merged.'}:ev)})]),
    await issueLookup([...replanRows,row('rejected-issue',{...rejectedIssue,targetUrls:[issueURL,independentReplanURL]})]),
  ]){
    assert.equal(invalid.status,'unavailable');assert.deepEqual(invalid.activeReviewQueue,[]);
  }

  for(const result of [
    await diagnosticLookup(invalidRows,()=>false),
    await diagnosticLookup(invalidRows,parentProof,false),
    await diagnosticLookup([...replanRows,row('spoofed-id',{...invalidLocal,id:'unexpected'})]),
    await diagnosticLookup([...replanRows,row('invalid-field',{...invalidLocal,unexpected:'private'})]),
    await diagnosticLookup([...replanRows,row('unknown-target',{...invalidLocal,targetUrls:[independentReplanURL+'?q=private']})]),
    await diagnosticLookup([...replanRows,row('normalized-duplicate',{...invalidLocal,targetUrls:[independentReplanURL,independentReplanURL.replace(/\/$/,'')]})]),
    await diagnosticLookup([...replanRows,row('private-path',{...invalidLocal,targetUrls:[siteOrigin+'/private/foo/']})]),
    await diagnosticLookup([...replanRows,row('admin-path',{...invalidLocal,targetUrls:[siteOrigin+'/admin/foo/']})]),
    await diagnosticLookup([...replanRows,row('unknown-route',{...invalidLocal,targetUrls:[siteOrigin+'/unknown-route/']})]),
    await diagnosticLookup([...replanRows,row('bad-physical/path',invalidLocal)]),
    await diagnosticLookup([...replanRows,row('foreign-site-id',{...invalidLocal,siteId:'different-site'})]),
  ]){
    assert.equal(result.status,'unavailable');assert.equal(Object.hasOwn(result,'otherTaskDiagnostic'),false);
    assert.deepEqual(result.activeReviewQueue,[]);
  }


  // Canonical correction never releases another owner, nor does the existence
  // of one earlier verified release authorize a different or ambiguous row.
  const other=await correctedLookup([...correctionRows,row('other-owner',{...task,targetUrls:[urls[0]]})],parentProof);
  assert.equal(other.status,'site_tasks_verified');assert.deepEqual(other.activeReviewQueue,[]);
  const malformedWrong=row('wrong-target',oldWrong);malformedWrong.document.fields.acceptanceChecks={arrayValue:{unexpected:[]}};
  const badParent=row('verified-replacement',successor);badParent.document.name=badParent.document.name.replace('/test/','/other/');
  const otherSuccessor={...successor,gitOperationCheckpoint:{...successor.gitOperationCheckpoint,branch:'seo/duplicate'},
    deliveryHandoff:{...successor.deliveryHandoff,branch:'seo/duplicate'}};
  const negative=[
    [row('wrong-target',oldWrong)],
    [row('wrong-target',oldWrong),row('verified-replacement',{...successor,targetUrls:[urls[1],urls[0]]})],
    [...correctionRows,row('duplicate',otherSuccessor)],
    [row('wrong-target',oldWrong),row('verified-replacement',{...successor,executionClaim:{runId:'active'}})],
    [row('wrong-target',oldWrong),row('verified-replacement',{...successor,resultCommitSha:'f'.repeat(40)})],
    [row('wrong-target',oldWrong),row('verified-replacement',{...successor,deliveryHandoff:{...successor.deliveryHandoff,baseSha:'f'.repeat(40)}})],
    [row('wrong-target',oldWrong),row('verified-replacement',{...successor,history:[...successor.history.slice(0,2),{...successor.history[2],event:'worker_operation_refused'}]})],
    [row('wrong-target',oldWrong),row('verified-replacement',{...successor,history:[{...successor.history[0],at:oldWrong.history[0].at},...successor.history.slice(1)]})],
    [row('wrong-target',{...oldWrong,history:[oldWrong.history[0],{...oldWrong.history[1],event:'wrong-domain prose'}]}),row('verified-replacement',successor)],
    [row('wrong-target',{...oldWrong,executionClaim:{runId:'active'}}),row('verified-replacement',successor)],
    [row('wrong-target',{...oldWrong,gitOperationCheckpoint:{phase:'started'}}),row('verified-replacement',successor)],
    [row('wrong-target',Object.fromEntries(Object.entries(oldWrong).filter(([k])=>k!=='completedAt'))),row('verified-replacement',successor)],
    [row('wrong-target',{...oldWrong,deliveryHandoff:null}),row('verified-replacement',successor)],
    [row('wrong-target',{...oldWrong,targetUrls:[wrongTargets[0],urls[4]]}),row('verified-replacement',successor)],
    [row('wrong-target',{...oldWrong,targetUrls:[wrongTargets[0],wrongTargets[0].replace(/\/$/,'')]}),row('verified-replacement',successor)],
    [row('wrong-target',{...oldWrong,targetUrls:[wrongTargets[0],wrongTargets[1].replace('/e/','/%65/')]}),row('verified-replacement',successor)],
    [malformedWrong,row('verified-replacement',successor)],
    [row('wrong-target',oldWrong),badParent],
    [...correctionRows,row('duplicate-correction',oldWrong)],
    [...correctionRows,row('wrongrepo',{...task,repo:'foreign/repo'})],
    [...correctionRows,row('wrongsite',{...task,siteId:'foreign'})],
  ];
  for(const rows of negative){const rejected=await correctedLookup(rows,parentProof);assert.equal(rejected.status,'unavailable');assert.deepEqual(rejected.activeReviewQueue,[]);}
  const missingParent=await correctedLookup(correctionRows);assert.equal(missingParent.status,'unavailable');
  assert.equal(providerCalls,0);
  // A fresh lookup cannot resurrect other ownership. Aliased target remains
  // held even if a separate genuine completed receipt exists for that URL.
  calls=0;
  const otherOwner=await siteEditorialWorklist(id,siteOrigin,raw,async()=>[row('legacy',legacy),row('owner',{...task,targetUrls:[urls[0]]})],
    time+500,repository,async()=>{calls++;return urls[1];});
  assert.equal(calls,1);assert.equal(otherOwner.status,'site_tasks_verified');assert.deepEqual(otherOwner.activeReviewQueue,[]);
  for(const bad of [
    {...legacy,repo:'foreign/repo'},{...legacy,siteId:'foreign'},{...legacy,status:'in_progress'},
    {...legacy,executionClaim:{runId:'active'}},{...legacy,gitOperationCheckpoint:{phase:'refused'}},
    Object.fromEntries(Object.entries(legacy).filter(([k])=>k!=='completedAt')),
    Object.fromEntries(Object.entries(legacy).filter(([k])=>k!=='resultCommitSha')),
    {...legacy,acceptanceChecks:null},
    {...legacy,completedAt:readAt},{...legacy,acceptanceChecks:[{url:legacyUrl}]},
    {...legacy,resultCommitSha:'b'.repeat(40)},{...legacy,deliveryHandoff:{...legacy.deliveryHandoff,state:'handed_off'}},
    {...legacy,history:[...legacy.history,{event:'worker_operation_refused',at:readAt,actor:'fixture',detail:'refused'}]},
    {...legacy,history:[...legacy.history,{event:'unknown',at:readAt,actor:'fixture',detail:'unknown'}]},
    {...legacy,history:[...legacy.history,{event:'ready',at:'not-a-date',actor:'fixture',detail:'invalid'}]},
    {...legacy,targetUrls:['https://books-old.pages.dev/library/%62']},
    {...legacy,targetUrls:[legacyUrl+'?q=x']},{...legacy,targetUrls:[legacyUrl,urls[0]]},
    {...legacy,deploymentVerification:{...legacy.deploymentVerification,checkedAt:readAt}},
    {...legacy,deploymentVerification:{...legacy.deploymentVerification,legacyPagesAliasBinding:{fake:true}}}
  ]){
    calls=0;
    const denied=await siteEditorialWorklist(id,siteOrigin,raw,async()=>[row('bad',bad)],time+500,repository,async()=>{calls++;return urls[1];});
    assert.equal(calls,0);assert.equal(denied.status,'unavailable');assert.deepEqual(denied.activeReviewQueue,[]);
  }
  // A field actually present but malformed is not an absent default.
  const malformedAcceptance=row('malformed-acceptance',legacy);
  malformedAcceptance.document.fields.acceptanceChecks={arrayValue:{unexpected:[]}};
  calls=0;
  const malformedDenied=await siteEditorialWorklist(id,siteOrigin,raw,async()=>[malformedAcceptance],time+500,repository,async()=>{calls++;return urls[1];});
  assert.equal(calls,0);assert.equal(malformedDenied.status,'unavailable');
  assert.deepEqual(malformedDenied.activeReviewQueue,[]);
  if(malformedDenied.status==='unavailable'){
    assert.equal(malformedDenied.reason,'scope_or_alias');
    assert.equal(malformedDenied.scopeDiagnostic,'legacy_candidate_ineligible');
    assert.equal(malformedDenied.candidateDiagnostic,'proof_field_invalid_encoding');
  }
  for(const rows of [
    [row('legacy',legacy),row('otherlegacy',legacy)],
    [row('legacy',legacy),row('unknown',{...task,status:'unknown'})],
    [row('legacy',legacy),row('wrongrepo',{...task,repo:'foreign/repo'})],
    [row('legacy',legacy),row('legacy',legacy)],
    [...Array.from({length:199},(_,i)=>row('more'+i,task)),row('legacy',legacy)]
  ]){
    calls=0;const denied=await siteEditorialWorklist(id,siteOrigin,raw,async()=>rows,time+500,repository,async()=>{calls++;return urls[1];});
    assert.equal(calls,0);assert.equal(denied.status,'unavailable');assert.deepEqual(denied.activeReviewQueue,[]);
  }
  for(const result of [null,'https://foreign.example/library/b/',urls[0],urls[1]+'?q=1']){
    calls=0;const denied=await siteEditorialWorklist(id,siteOrigin,raw,async()=>[row('legacy',legacy)],time+500,repository,async()=>{calls++;return result;});
    assert.equal(calls,1);assert.equal(denied.status,'unavailable');
  }
  const lateDuplicate=await siteEditorialWorklist(id,siteOrigin,raw,async()=>[...manyRows,manyRows[0]],time+500,repository);
  if(lateDuplicate.status!=='unavailable')throw Error('expected late duplicate hold');assert.equal(lateDuplicate.reason,'duplicate_doc');
  assert.deepEqual(readEditorialRepairRouting(raw,canonicalKey,time).counts,base.counts);
  const missing=await siteEditorialWorklist(id,siteOrigin,raw,async()=>[{readTime:readAt}],time+500,repository);
  assert.equal(missing.status,'unavailable');assert.equal(missing.scopedRepairQueue,null);
  for(const changed of [
    {...raw,visits:[...raw.visits!,raw.visits![0]]},
    {...raw,visits:raw.visits!.map((v,i)=>i===0?{...v,unavailable:true}:v)},
    {...raw,visits:raw.visits!.map((v,i)=>i===0?{...v,scoreRubricVersion:'old'}:v)},
    {...raw,visits:raw.visits!.map((v,i)=>i===0?{...v,excerptSha:'b'.repeat(64)}:v)},
  ]){
    const observed=readEditorialRepairRouting(changed,canonicalKey,time);
    assert.deepEqual(observed.counts,base.counts);
    assert.equal(observed.recheckEvidence?.historicalNativeAboveThreshold,1);
    assert.equal(observed.recheckEvidence?.unknownOrIncompatible,2);
    assert.equal(Object.values(observed.recheckEvidence!).reduce((sum,n)=>sum+n,0),observed.counts?.recheck);
  }
  const duplicate=readEditorialRepairRouting({...raw,queue:[...raw.queue,raw.queue[0]]},canonicalKey,time);
  assert.equal(duplicate.counts,null);assert.equal(duplicate.recheckEvidence,null);assert.equal(duplicate.evidenceCoverage,null);
  console.log('Editorial reporting: base unknown/partial preserved, existing scoped counts returned; no extra query');
}


// Optional observation body hash on explicit site-worklist only. The
// ordinary routing output and daily/compact decision state must be identical;
// every ambiguity omits the new proof, not a previously actionable row.
{
  const activeRaw:EditorialTriage = structuredClone(initial);
  const q=readEditorialRepairRouting(activeRaw,canonicalKey,start).activeReviewQueue[0]!;
  const key=canonicalKey(q.url), v=activeRaw.visits!.find(x=>x.key===key)!;
  const full='b'.repeat(64), fake='e'.repeat(64);
  v.fullSha=full; // Distinct full and excerpt hashes: never return excerpt as full.
  let reads=0;
  const inspect=async(raw:EditorialTriage,siteUrl=origin,at=start)=>{
    const before=JSON.stringify(raw);
    const normal=readEditorialRepairRouting(raw,canonicalKey,at);
    const explicit=await siteEditorialWorklist('exact-worklist-fixture',siteUrl,raw,async()=>{reads++;throw Error('unexpected_scope_read');},at,'owner/example');
    assert.equal(explicit.status,'digest');assert.equal(reads,0);
    if(explicit.status!=='digest')throw Error('expected_digest');
    assert.deepEqual(explicit.scopedRepairQueue.counts,normal.counts);
    assert.deepEqual(explicit.scopedRepairQueue.samplePolicyBreakdown,normal.samplePolicyBreakdown??undefined);
    assert.equal(Object.hasOwn(explicit.scopedRepairQueue,'samplePolicyBreakdown'),normal.samplePolicyBreakdown!==null);
    const without=(r:any)=>{const {fullSha,...old}=r;return old;};
    assert.deepEqual(explicit.activeReviewQueue.map(without),normal.activeReviewQueue.map(without));
    assert.equal(JSON.stringify(raw),before);
    assert.ok(normal.activeReviewQueue.every(row=>!Object.hasOwn(row,'fullSha')||Object.hasOwn(raw.queue.find(x=>x.url===row.url)!,'fullSha')));
    return explicit.activeReviewQueue.find(row=>row.url===raw.queue.find(row=>canonicalKey(row.url)===key)?.url);
  };
  assert.equal((await inspect(activeRaw))?.fullSha,full);
  const storedSpoof=structuredClone(activeRaw);
  Object.assign(storedSpoof.queue.find(row=>row.url===q.url)!,{fullSha:fake});
  assert.equal((await inspect(storedSpoof))?.fullSha,full);
  // An identical or conflicting duplicate is ambiguous, even when routing
  // still picks its last compatible receipt. Never enrich that active row.
  for(const duplicate of [structuredClone(v),{...v,fullSha:fake}]){
    const cloned=structuredClone(storedSpoof);
    cloned.visits!.unshift(duplicate);
    const row=await inspect(cloned);assert.ok(row);
    assert.equal(Object.hasOwn(row,'fullSha'),false);
  }
  // Unrequired historical marker differences or malformed optional flags
  // can still be selected by existing routing. Omit only our convenience hash.
  for(const patch of [{bodyExtractorVersion:'unmatched-marker'},{unavailable:null},{pendingScoreReason:'unknown-future-state'}]){
    const cloned=structuredClone(storedSpoof);
    Object.assign(cloned.visits!.find(x=>x.key===key)!,patch);
    const row=await inspect(cloned);assert.ok(row);assert.equal(Object.hasOwn(row,'fullSha'),false);
  }
  const unknownMarker=structuredClone(storedSpoof);
  Object.assign(unknownMarker.queue.find(row=>row.url===q.url)!,{bodyExtractorVersion:'unsupported-old-marker'});
  Object.assign(unknownMarker.visits!.find(x=>x.key===key)!,{bodyExtractorVersion:'unsupported-old-marker'});
  const unknownMarkerRow=await inspect(unknownMarker);assert.ok(unknownMarkerRow);
  assert.equal(Object.hasOwn(unknownMarkerRow,'fullSha'),false);
  // Scope-complete digest historically allows these route representations in
  // ordinary routing; the binding must not trust their canonical-key aliases.
  for(const url of [q.url+'?tracking=1',q.url.replace('example.antonbase.com','EXAMPLE.antonbase.com'),q.url+'/']){
    const cloned=structuredClone(storedSpoof);
    cloned.queue.find(row=>row.url===q.url)!.url=url;
    const row=await inspect(cloned);assert.ok(row);assert.equal(Object.hasOwn(row,'fullSha'),false);
  }
  const wrongSite=await inspect(storedSpoof,'https://other.antonbase.com');
  assert.ok(wrongSite);assert.equal(Object.hasOwn(wrongSite,'fullSha'),false);
  // Existing rejection/recheck decisions remain unchanged and no optional
  // proof is fabricated for rows no longer present in the active list.
  for(const patch of [{fullSha:'x'},{excerptSha:fake},{at:new Date(start-1).toISOString()},
    {scoredAt:new Date(start+1).toISOString()},{scoreRubricVersion:'old-rubric'},{valueRisk:.99},
    {claimRisk:.99},{unavailable:true},{pendingScoreReason:'content_changed'}]){
    const cloned=structuredClone(activeRaw);
    Object.assign(cloned.visits!.find(x=>x.key===key)!,patch);
    assert.equal(await inspect(cloned),undefined);
  }

  // An exact native timestamp is UTC .sssZ with a real calendar date.
  // These are existing routing selections, not new criteria for that engine:
  // Date.parse normalizes Feb31 and truncates sub-millisecond differences.
  const times=(at:string,scoredAt:string,capturedAt:string)=>{
    const cloned=structuredClone(storedSpoof);
    cloned.capturedAt=capturedAt;cloned.queueRouting!.capturedAt=capturedAt;
    cloned.queue.forEach(row=>row.observedAt=at);
    cloned.visits!.forEach(receipt=>{
      receipt.at=at;receipt.scoredAt=scoredAt;
      receipt.routingObservation={inventorySeenAt:capturedAt};
    });
    return cloned;
  };
  for(const [at,scoredAt,capturedAt] of [
    ['2026-02-31T03:00:00.000Z','2026-02-31T03:00:00.000Z','2026-02-31T03:00:00.000Z'],
    ['2026-12-27T03:00:00.000000001Z','2026-12-27T03:00:00.000000002Z','2026-12-27T03:00:00.000000003Z'],
    ['2026-12-27T03:00:00.000Z','2026-12-27T03:00:00.000000001Z','2026-12-27T03:00:00.000Z'],
    ['2026-12-27T03:00:00.000Z','2026-12-27T03:00:00.000Z','2026-12-27T03:00:00.000000001Z'],
    ['2026-12-27T12:00:00.000+09:00','2026-12-27T12:00:00.000+09:00','2026-12-27T12:00:00.000+09:00'],
    ['2026-12-27T03:00:00Z','2026-12-27T03:00:00Z','2026-12-27T03:00:00Z'],
  ] as const){
    const row=await inspect(times(at,scoredAt,capturedAt),origin,Date.parse(capturedAt));
    assert.ok(row);assert.equal(Object.hasOwn(row,'fullSha'),false);
  }
  const leap='2024-02-29T03:00:00.000Z';
  assert.equal((await inspect(times(leap,leap,leap),origin,Date.parse(leap)))?.fullSha,full);

  // Optional release observation is either absent or a positive safe integer
  // epoch-millisecond timestamp no later than observed/captured. Malformed
  // values ignored by old routing still cannot prove a full hash.
  for(const malformed of ['9999999999999',null,undefined,NaN,Infinity,0,-1,start-.5]){
    const cloned=structuredClone(storedSpoof);
    Object.assign(cloned.visits!.find(x=>x.key===key)!.routingObservation!,{lastKnownReleaseAt:malformed});
    const row=await inspect(cloned);assert.ok(row);assert.equal(Object.hasOwn(row,'fullSha'),false);
  }
  for(const lastKnownReleaseAt of [start-1,start]){
    const cloned=structuredClone(storedSpoof);
    Object.assign(cloned.visits!.find(x=>x.key===key)!.routingObservation!,{lastKnownReleaseAt});
    assert.equal((await inspect(cloned))?.fullSha,full);
  }
  const laterRelease=structuredClone(activeRaw);
  laterRelease.visits!.find(x=>x.key===key)!.routingObservation!.lastKnownReleaseAt=start+1;
  assert.equal(await inspect(laterRelease),undefined);
  console.log('Scoped editorial body hash: exact unique receipt only; no extra read, mutation, or routing change');
}


// Existing on-demand Task projection: a held, expired ordinary same-task
// editorial-review failure can be a lookup hint, never an active candidate.
{
 const siteOrigin='https://example.antonbase.com',id='hint-fixture',repository='owner/example';
 const now=Date.now()-500,iso=(t:number)=>new Date(t).toISOString(),capturedAt=iso(now-500),readAt=iso(now);
 const observedAt=iso(now-86400000),target=siteOrigin+'/blog/held/',other=siteOrigin+'/blog/independent/';
 const receipt='a'.repeat(64),full='b'.repeat(64),key=canonicalKey(target);
 const raw:EditorialTriage={status:'sampled',capturedAt,cursor:null,inventoryCount:2,attempted:0,scored:0,
   queue:[target,other].map(url=>({url,observedAt,excerptSha:receipt,valueRisk:.25,claimRisk:.1})),
   visits:[target,other].map(url=>({key:canonicalKey(url),at:observedAt,scoredAt:observedAt,
      fullSha:full,excerptSha:receipt,valueRisk:.25,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC,
      routingObservation:{inventorySeenAt:capturedAt}})),
   queueRouting:{policyVersion:'clef-repair-v2',rubricVersion:CLEF_REPAIR_RUBRIC,capturedAt,inventoryComplete:true,
      heldLookupComplete:false,releaseLookupComplete:false,unscoredInInventory:0,heldInScope:1,heldScoreKeys:[key],manualHoldKeys:[]}};
 const claimedAt=iso(now-500000),unmetAt=iso(now-400000);
 const task={siteId:id,repo:repository,status:'in_progress',targetUrls:[target],resultCommitSha:null,
   completedAt:null,gitOperationCheckpoint:null,
   history:[{event:'ready',at:iso(now-600000),actor:'planner',detail:'ordinary plan'},
     {event:'worker_claimed',at:claimedAt,actor:'worker-a',detail:'ordinary claim'},
     {event:'editorial_review_unmet',at:unmetAt,actor:'worker-a',detail:'historical attempt only'}],
   executionClaim:{actor:'worker-a',runId:'old-run',claimedAt,heartbeatAt:unmetAt,expiresAt:iso(now-1000)},
   deliveryHandoff:{state:'none',validationSummary:'',updatedAt:null,lastError:'',handedOffAt:null,baseSha:null,headSha:null,branch:null,prUrl:null,prNumber:null},
   deploymentVerification:{status:'pending',productionUrl:target,deployedCommitSha:null,checkedAt:null,detail:'pending'},
   acceptanceChecks:[{url:target,containsText:'fixture criterion',internalLinks:[]}]};
 const parent='projects/test/databases/(default)/documents/seoTasks/';
 const row=(name:string,t:any)=>({document:{name:parent+name,
   fields:Object.fromEntries(Object.entries(t).map(([k,v])=>[k,field(v)]))},readTime:readAt});
 let reads=0,aliases=0,parents=0;
 const proof=(names:readonly string[])=>{parents++;return names.length>0&&names.every(n=>n.startsWith(parent)&&/^[^/]+$/.test(n.slice(parent.length)));};
 const noAlias=async()=>{aliases++;return null;};
 const getHints=(r:any)=>r.sameTaskReclaimHints??[];
 const run=async(rows:any[],snapshot:EditorialTriage=raw,prove:((names:readonly string[])=>boolean)|undefined=proof)=>{
   const before=JSON.stringify({rows,snapshot});
   const result=await siteEditorialWorklist(id,siteOrigin,snapshot,async body=>{
     reads++;
     assert.equal(body.structuredQuery.limit,200);
     assert.equal(body.structuredQuery.select.fields.length,13);
     assert.equal(body.structuredQuery.where.fieldFilter.value.stringValue,id);
     return rows;
   },now,repository,noAlias,prove);
   assert.equal(JSON.stringify({rows,snapshot}),before);
   return result;
 };
 const good=await run([row('failed-one',task)]);
 assert.equal(good.status,'site_tasks_verified');
 assert.deepEqual(getHints(good),[{taskId:'failed-one',url:target,reason:'expired_editorial_review_unmet',historicalSourceProof:'verified_historical_visit',next:'verify_current_task_and_source'}]);
 assert.deepEqual(good.activeReviewQueue.map(r=>r.url),[other]);
 assert.deepEqual(good.scopedRepairQueue?.counts,expected(1,0,0,1));
 assert.equal(reads,1);assert.equal(aliases,0);assert.equal(parents,1);
 const ordinary=await run([row('failed-one',task)],raw,()=>false);
 const {sameTaskReclaimHints:_hint,taskOwnershipDiagnostic:goodDiagnostic,...unchanged}=good as typeof good&{sameTaskReclaimHints?:unknown;taskOwnershipDiagnostic?:unknown};
 const {taskOwnershipDiagnostic:ordinaryDiagnostic,...ordinaryUnchanged}=ordinary as typeof ordinary&{taskOwnershipDiagnostic?:unknown};
 assert.deepEqual(goodDiagnostic,{reason:'row_invalid',validatedDocCount:1,rowDiagnostic:'ordinary_article_ids_missing'});
 assert.deepEqual(ordinaryDiagnostic,{reason:'scope_unconfirmed',validatedDocCount:1});
 assert.deepEqual(ordinaryUnchanged,unchanged);
 assert.equal(reads,2);assert.equal(aliases,0);
 const omitted=async(t:any,extra:any[]=[],snapshot:EditorialTriage=raw)=>{
   const result=await run([row('failed-one',t),...extra],snapshot);
   assert.deepEqual(getHints(result),[]);
 };
 const missing=(k:string)=>Object.fromEntries(Object.entries(task).filter(([n])=>n!==k));
 for(const k of ['executionClaim','gitOperationCheckpoint','completedAt','resultCommitSha','deploymentVerification','deliveryHandoff','acceptanceChecks'])
   await omitted(missing(k));
 for(const patch of [
    {status:'ready'},{executionClaim:null},{executionClaim:{...task.executionClaim,expiresAt:iso(now+1)}},
    {executionClaim:{...task.executionClaim,heartbeatAt:iso(now-900000)}},
    {executionClaim:{...task.executionClaim,actor:'another'}},
    {executionClaim:{...task.executionClaim,claimedAt:iso(now-499999)}},
    {gitOperationCheckpoint:{phase:'started'}},{resultCommitSha:'a'.repeat(40)},{completedAt:unmetAt},
    {deliveryHandoff:{...task.deliveryHandoff,state:'push_pending'}},
    {deliveryHandoff:{...task.deliveryHandoff,lastError:'unresolved'}},
    {deploymentVerification:{...task.deploymentVerification,productionUrl:other}},
    {deploymentVerification:{...task.deploymentVerification,checkedAt:unmetAt}},
    {acceptanceChecks:[]},{acceptanceChecks:[{url:other,containsText:'wrong',internalLinks:[]}]},
    {history:[...task.history,{event:'worker_operation_refused',at:unmetAt,actor:'worker-a',detail:'recorded'}]},
    {history:[...task.history,{event:'unknown_transport',at:unmetAt,actor:'worker-a',detail:'unknown'}]},
    {history:task.history.slice(0,2)},{history:task.history.map(h=>h.event==='editorial_review_unmet'?{...h,actor:'other'}:h)},
    {targetUrls:[target,other]},{targetUrls:[target.replace('/held/','/%68eld/')]},
    {targetUrls:[target+'?x=1']},{repo:'owner/wrong'},
 ])await omitted({...task,...patch});
 // Reclaimed in the ordinary way after a genuinely different assessment:
 // the last typed claim must match the current expired assignment.
 const newClaim=iso(now-300000),newUnmet=iso(now-200000);
 const retry={...task,history:[...task.history,{event:'worker_reclaimed',at:newClaim,actor:'worker-b',detail:'new run'},
   {event:'editorial_review_unmet',at:newUnmet,actor:'worker-b',detail:'new attempt unmet'}],
   executionClaim:{actor:'worker-b',runId:'next-run',claimedAt:newClaim,heartbeatAt:newUnmet,expiresAt:iso(now-1000)}};
 assert.equal(getHints(await run([row('failed-one',retry)])).length,1);
 await omitted(task,[row('owner',{...task,status:'ready',targetUrls:[target.replace(/\/$/,'')]})]);
 await omitted(task,[row('encoded-owner',{...task,status:'ready',targetUrls:[target.replace('/held/','/%68eld/')]})]);
 await omitted(task,[row('refusal',{...task,status:'cancelled',history:[{event:'worker_operation_refused'}]})]);
 // A legacy terminal row may not appear in ordinary blocked/manual sets.
 // Hints require one persisted task for this route, regardless of that row's status.
 await omitted(task,[row('cancelled-unresolved',{...task,status:'cancelled',history:[{event:'unknown_legacy'}]})]);
 await omitted(task,[row('superseded-unresolved',{...task,status:'superseded',gitOperationCheckpoint:{phase:'started'}})]);
 await omitted(task,[row('older-completed',{...task,status:'completed',deploymentVerification:{status:'verified',productionUrl:target,deployedCommitSha:'a'.repeat(40),checkedAt:iso(now-2*86400000)}})]);
 await omitted(task,[row('release',{...task,status:'completed',deploymentVerification:{status:'verified',productionUrl:target,deployedCommitSha:'a'.repeat(40),checkedAt:readAt}})]);
 await omitted(task,[],{...raw,queueRouting:{...raw.queueRouting!,manualHoldKeys:[key]}});
 for(const visitPatch of [{fullSha:'bad'},{excerptSha:'e'.repeat(64)},{scoreRubricVersion:'old'},
   {unavailable:true},{pendingScoreReason:'content_changed'},{bodyExtractorVersion:'old-marker'},
   {routingObservation:{inventorySeenAt:observedAt}}]){
   const changed=structuredClone(raw);Object.assign(changed.visits![0],visitPatch);
   await omitted(task,[],changed);
 }
 await omitted(task,[],{...raw,visits:[...raw.visits!,raw.visits![0]]});
 const missingVisit=await run([row('failed-one',task)],{...raw,visits:raw.visits!.slice(1)});
 assert.deepEqual(getHints(missingVisit),[{taskId:'failed-one',url:target,reason:'expired_editorial_review_unmet',historicalSourceProof:'unverified_missing_visit',next:'verify_current_task_and_source'}]);

 // Same-task hint remains a historical pointer, never an authority for a new policy.
 const v2Held=structuredClone(raw);v2Held.queue[0].samplePolicyVersion=CLEF_SAMPLE_POLICY_V2;v2Held.visits![0].samplePolicyVersion=CLEF_SAMPLE_POLICY_V2;v2Held.visits![0].nativeSampleReceipt=nativeReceipt();
 const v2Hint=await run([row('failed-one',task)],v2Held);
 assert.deepEqual(getHints(v2Hint),getHints(good));
 assert.deepEqual(v2Hint.scopedRepairQueue?.counts,expected(1,0,0,1));
 assert.deepEqual(v2Hint.scopedRepairQueue?.samplePolicyBreakdown,{v1Actionable:1,v1Pass:0,v2Actionable:0,v2Pass:0,migrationPending:1});
 for(const policy of [undefined,CLEF_SAMPLE_POLICY_V1,null,'unknown']){
   const conflicting=structuredClone(v2Held);(conflicting.visits![0] as any).samplePolicyVersion=policy;
   await omitted(task,[],conflicting);
 }
 await omitted(task,[],{...v2Held,visits:v2Held.visits!.slice(1)});
 const heldMissingNative=structuredClone(v2Held);delete heldMissingNative.visits![0].nativeSampleReceipt;await omitted(task,[],heldMissingNative);
 const v2Active=structuredClone(raw);
 v2Active.queue[1].samplePolicyVersion=CLEF_SAMPLE_POLICY_V2;v2Active.visits![1].samplePolicyVersion=CLEF_SAMPLE_POLICY_V2;v2Active.visits![1].nativeSampleReceipt=nativeReceipt(1);
 const bothPolicies=await run([row('failed-one',task)],v2Active);
 assert.equal(bothPolicies.activeReviewQueue[0]?.fullSha,full);
 assert.equal(bothPolicies.activeReviewQueue[0]?.samplePolicyVersion,CLEF_SAMPLE_POLICY_V2);
 const activeMismatch=structuredClone(v2Active);activeMismatch.visits![1].samplePolicyVersion=CLEF_SAMPLE_POLICY_V1;
 const guarded=await run([row('failed-one',task)],activeMismatch);
 assert.deepEqual(guarded.activeReviewQueue,[]);
 assert.deepEqual(guarded.scopedRepairQueue?.counts,expected(0,1,0,1));
 assert.deepEqual(guarded.scopedRepairQueue?.samplePolicyBreakdown,{v1Actionable:0,v1Pass:0,v2Actionable:0,v2Pass:0,migrationPending:0});
 const missingButUnknownMarker=structuredClone(raw);
 missingButUnknownMarker.queue[0].bodyExtractorVersion='other-marker';missingButUnknownMarker.visits=missingButUnknownMarker.visits!.slice(1);
 await omitted(task,[],missingButUnknownMarker);
 const malformed=row('failed-one',task);Object.assign(malformed.document.fields,{executionClaim:{stringValue:'not-an-object'}});
 assert.deepEqual(getHints(await run([malformed])),[]);
 const foreign=row('failed-one',task);foreign.document.name=foreign.document.name.replace('projects/test/','projects/foreign/');
 assert.deepEqual(getHints(await run([foreign])),[]);
 assert.deepEqual(getHints(await run([row('failed-one',task)],raw,()=>{throw Error('no parent proof')})),[]);
 const capped=Array.from({length:200},(_,i)=>row('cap-'+i,{...task,targetUrls:[siteOrigin+'/blog/cap-'+i+'/']}));
 assert.deepEqual(getHints(await run(capped)),[]);
 const complete={...raw,queueRouting:{...raw.queueRouting!,heldLookupComplete:true,releaseLookupComplete:true}};
 const readsBefore=reads;
 const digest=await run([row('failed-one',task)],complete);
 assert.equal(digest.status,'digest');assert.equal(reads,readsBefore);assert.deepEqual(getHints(digest),[]);
 const markedOrigin='https://otonano.antonbase.com',markedUrl=markedOrigin+'/blog/fixture/';
 const marked=structuredClone(raw);marked.queue=[{...raw.queue[0],url:markedUrl}];marked.visits=[];
 marked.queueRouting={...marked.queueRouting!,heldScoreKeys:[canonicalKey(markedUrl)]};
 marked.inventoryCount=1;
 const markedTask={...task,targetUrls:[markedUrl],acceptanceChecks:[{...task.acceptanceChecks[0],url:markedUrl}],
   deploymentVerification:{...task.deploymentVerification,productionUrl:markedUrl}};
 const markedResult=await siteEditorialWorklist(id,markedOrigin,marked,async()=>[row('marked-old',markedTask)],now,repository,noAlias,proof);
 assert.deepEqual(getHints(markedResult),[]);
 for(const marker of ['otona-blog-body-v1','otona-blog-body-v2']){
   marked.queue[0].bodyExtractorVersion=marker;
   assert.deepEqual(getHints(await siteEditorialWorklist(id,markedOrigin,marked,async()=>[row('marked-old',markedTask)],now,repository,noAlias,proof)),[]);
 }
 assert.equal(aliases,0);
 console.log('Same-task reclaim hints: one complete existing projection, strict current ownership/old observation identity; held counts and all writer/claim gates unchanged');
}

// On-demand task-scope snapshot: exact 13-field projection only. Unknown
// identity/path rows remain explicit, and the existing routing/claims are unchanged.
{
 const {field,firestoreEditorialScopeRead,EDITORIAL_SCOPE_TASK_PROJECTION,EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION}=await import('../packages/db/src/firestore.js');
 const {siteEditorialWorklist}=await import('../packages/commands/src/editorial-site-worklist.js');
 const projectFields=(task:Record<string,unknown>,keys:string[])=>Object.fromEntries(keys.filter(k=>Object.hasOwn(task,k)).map(k=>[k,field(task[k])]));
 const parent='projects/fixture/databases/(default)/documents/seoTasks/';

 const site='wiki-book-discovery',repo='nomuonji/book-discovery',origin='https://books.antonbase.com';
 // Aborted before any network/OAuth invocation: prove narrow allowlist
 // accepts only existing exact 12 fields or added exact 13 field order.
 const signal=AbortSignal.abort();
 const query=(keys:readonly string[],limit=200):any=>({structuredQuery:{from:[{collectionId:'seoTasks'}],where:{fieldFilter:{field:{fieldPath:'siteId'},op:'EQUAL',value:{stringValue:site}}},select:{fields:keys.map(fieldPath=>({fieldPath}))},limit}});
 const guard=async(body:any,want:string)=>assert.rejects(firestoreEditorialScopeRead(':runQuery',{method:'POST',body:JSON.stringify(body)},signal),(e:any)=>want==='allowed'?e?.name==='AbortError':e?.message==='not_editorial_scope_read');
 await guard(query([...EDITORIAL_SCOPE_TASK_PROJECTION]),'allowed');
 await guard(query([...EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION]),'allowed');
 await guard(query([...EDITORIAL_SCOPE_TASK_PROJECTION].slice(0,10)),'allowed');
 await guard(query([...EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION].reverse()),'denied');
 await guard(query([...EDITORIAL_SCOPE_TASK_PROJECTION,'wrongField']),'denied');
 await guard(query([...EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION,'extraField']),'denied');
 await guard(query([...EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION],201),'denied');
 const changedSite=query([...EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION]);changedSite.structuredQuery.where.fieldFilter.field.fieldPath='repo';await guard(changedSite,'denied');
 const offset=query([...EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION]);offset.structuredQuery.offset=1;await guard(offset,'denied');
 const now=Date.now()-500,iso=x=>new Date(x).toISOString(),at=iso(now),capture=iso(now-500),observed=iso(now-86400000);
 let readCalls=0,writeCalls=0,aliasCalls=0,parentCalls=0;
 const proof=(names:readonly string[])=>{parentCalls++;return names.length>0&&names.every(n=>n.startsWith(parent)&&/^[^/]+$/.test(n.slice(parent.length)))};
 const loader=(tasks:any[],raw:EditorialTriage,opts:any={})=>siteEditorialWorklist(site,origin,raw,async body=>{
  readCalls++;const key=body.structuredQuery.select.fields.map((f:any)=>f.fieldPath);
  assert.equal(body.structuredQuery.limit,200);assert.equal(body.structuredQuery.where.fieldFilter.value.stringValue,site);
  assert.equal(key.length,opts.noAlias?10:13);
  if(!opts.noAlias)assert.deepEqual(key,EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION);
  const list=tasks.map(t=>({document:{name:parent+t.id,fields:projectFields(t,key)},readTime:opts.badReadTime??at}));
  return opts.transform?opts.transform(list):list;
 },opts.now??now,repo,opts.noAlias?undefined:async()=>{aliasCalls++;return opts.aliasTarget??null;},opts.throwProof?()=>{throw Error('secret exception fixture');}:opts.noProof?()=>false:proof);
 const publicTarget=(slug:string)=>origin+'/library/'+slug+'/';
 const currentRaw:EditorialTriage={status:'sampled',capturedAt:capture,cursor:null,inventoryCount:2,attempted:0,scored:0,
  queue:['held','fresh'].map(s=>({url:publicTarget(s),observedAt:observed,excerptSha:'a'.repeat(64),valueRisk:.25,claimRisk:.1})),
  visits:['held','fresh'].map(s=>({key:canonicalKey(publicTarget(s)),at:observed,scoredAt:observed,fullSha:'b'.repeat(64),excerptSha:'a'.repeat(64),valueRisk:.25,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC,routingObservation:{inventorySeenAt:capture}})),
  queueRouting:{policyVersion:'clef-repair-v2',rubricVersion:CLEF_REPAIR_RUBRIC,capturedAt:capture,inventoryComplete:true,heldLookupComplete:false,releaseLookupComplete:false,unscoredInInventory:0,heldInScope:0,heldScoreKeys:[],manualHoldKeys:[]}};
 const pending=(u:string)=>({status:'pending',productionUrl:u,deployedCommitSha:null,checkedAt:null,detail:'pending'});
 const handoffNone={state:'none',validationSummary:'',updatedAt:null,lastError:'',handedOffAt:null,baseSha:null,headSha:null,branch:null,prUrl:null,prNumber:null};
 const history=[{event:'ready',at:iso(now-2000),actor:'planner',detail:'secret fixture history omitted'}];
 const base={id:'one',siteId:site,repo,status:'ready',targetUrls:[publicTarget('held')],articleIds:[],resultCommitSha:null,history,gitOperationCheckpoint:null,deploymentVerification:pending(publicTarget('held')),executionClaim:null,deliveryHandoff:handoffNone,completedAt:null,acceptanceChecks:[]};
 const cp={phase:'started',runId:'not-exposed',transport:'prepared',branch:'seo/multi',baseSha:'a'.repeat(40),headSha:null,paths:['src/data/held.json'],detail:'secret fixture detail omitted',updatedAt:at};
 const multi={...base,id:'multi',targetUrls:[publicTarget('held'),publicTarget('other')],articleIds:['registered-foreign-id'],gitOperationCheckpoint:cp};
 const refused={...base,id:'refused',status:'cancelled',targetUrls:[publicTarget('refused')],history:[...history,{event:'safety_write_rejected_task_cancelled',at,actor:'worker',detail:'secret fixture refusal prose'}],deploymentVerification:pending(publicTarget('refused'))};
 const foreign='https://wrong.book.example/books/held/';
 const wrong={...base,id:'wrong',status:'cancelled',targetUrls:[foreign],articleIds:[],history:[history[0],{event:'worker_claimed',at:iso(now-1500),actor:'worker',detail:'claim'},{event:'cancelled_wrong_target',at,actor:'worker',detail:'wrong target'}],deploymentVerification:pending(foreign)};
 const get=(x:any)=>x.taskOwnershipSnapshot??null;
 const good=await loader([multi,refused,wrong],currentRaw);assert.equal(good.status,'site_tasks_verified');const gs=get(good);assert.ok(gs);assert.equal(gs.taskCount,3);assert.equal(gs.rows.length,3);
 assert.deepEqual(gs.rows[0].targetUrls,multi.targetUrls);assert.deepEqual(gs.rows[0].articleIds,['registered-foreign-id']);assert.equal(gs.rows[0].requiresIdentityProof,true);assert.deepEqual(gs.rows[0].checkpoint.paths,['src/data/held.json']);
 assert.equal(gs.rows[1].recordedRefusal,true);assert.equal(gs.rows[1].protectedScope,true);assert.equal(gs.rows[1].requiresPathProof,true);
 assert.equal(gs.rows[2].targetScope,'explicit_cancelled_wrong_target');assert.deepEqual(gs.rows[2].targetUrls,[foreign]);assert.equal(gs.rows[2].protectedScope,true);assert.equal(gs.rows[2].requiresIdentityProof,true);
 const ser=JSON.stringify(gs);for(const secret of ['not-exposed','secret fixture','planner','worker','acceptanceChecks','deploymentVerification','gitOperationCheckpoint','baseSha','runId','actor'])assert.equal(ser.includes(secret),false,secret);
 assert.equal(parentCalls,1);assert.equal(aliasCalls,0);assert.equal(readCalls,1);
 // Missing, malformed, duplicated, ID-only/alias/foreign and path ambiguity
 // never yield a complete-looking ownership snapshot.
 const no=(x:any,opts:any={})=>loader([x],currentRaw,opts).then(r=>assert.equal(get(r),null));
 const omit=(t:Record<string,unknown>,key:string)=>Object.fromEntries(Object.entries(t).filter(([k])=>k!==key));
 await no(omit(base,'articleIds'));await no({...base,articleIds:null});await no({...base,articleIds:['weird/id']});await no({...base,articleIds:['a','a']});
 await no({...base,targetUrls:[],articleIds:['external-id']});await no(omit(base,'targetUrls'));
 await no({...multi,targetUrls:[publicTarget('held'),publicTarget('held')]});
 await no({...base,repo:'foreign/other'});await no({...base,siteId:'different'});
 await no({...wrong,articleIds:['old-registry-id']});await no({...wrong,history:[...wrong.history,{event:'safety_write_rejected_task_cancelled',actor:'x',detail:'no',at}]});
 await no({...wrong,targetUrls:['https://arbitrary.pages.dev/books/held/'],deploymentVerification:pending('https://arbitrary.pages.dev/books/held/')});
 await no({...base,targetUrls:[origin+'/library/a%2fb/']});await no({...base,targetUrls:[origin+'/library/a//b/']});await no({...base,targetUrls:[origin+'/library/%E3/']});
 for(const paths of [['/etc/passwd'],['../a'],['a/../b'],['a/.git/x'],['C:/secret'],['a\\b'],['a//b'],['a','a/b'],['a','a'],[],['a\u0000b']])await no({...multi,gitOperationCheckpoint:{...cp,paths}});
 await no({...base,gitOperationCheckpoint:{phase:'started'}});await no({...base,gitOperationCheckpoint:'path'});
 await no(base,{noProof:true});await no(base,{noAlias:true});
 await no(base,{transform:(rows:any[])=>[...rows,{done:false,readTime:at}]});await no(base,{transform:rows=>[...rows,rows[0]]});
 await no(base,{badReadTime:iso(now-1000)});
 assert.equal(get(await loader(Array.from({length:200},(_,i)=>({...base,id:'cap'+i})),currentRaw)),null);
 assert.equal(get(await loader([{...wrong,id:'wrong-1'},{...wrong,id:'wrong-2'}],currentRaw)),null);
 // A legacy absent CP is not interpreted as empty; every unknown scope
 // is a protected/targeted lookup candidate, even on a terminal record.
 const legacy=await loader([omit({...refused,id:'legacy-refused'},'gitOperationCheckpoint')],currentRaw);
 assert.equal(get(legacy)?.rows[0].checkpoint.state,'unknown');
 assert.equal(get(legacy)?.rows[0].recordedRefusal,true);assert.equal(get(legacy)?.rows[0].requiresPathProof,true);
 const badHandoff=await loader([{...base,deliveryHandoff:{state:'none',branch:'seo/stale'}}],currentRaw);
 assert.equal(get(badHandoff)?.rows[0].handoffState,'unknown');assert.equal(get(badHandoff)?.rows[0].protectedScope,true);
 // Terminal legacy history that may hide a write is never an unprotected row.
 for(const event of ['git_operation_started','git_checkpoint_started','delivery_push_pending','unknown_history_without_fields']){
   for(const status of ['cancelled','superseded']){
     const hx=event==='unknown_history_without_fields'?{event}:{event,at,actor:'worker',detail:'prior operation'};
     const task={...base,id:'terminal',status,history:[...history,{event:'worker_claimed',at:iso(now-1500),actor:'worker',detail:'claim'},hx]};
     const sr=get(await loader([task],currentRaw));
     assert.equal(sr?.rows[0].priorOperationUnresolved,true,event);
     assert.equal(sr?.rows[0].protectedScope,true,event);
     assert.equal(sr?.rows[0].requiresPathProof,true,event);
   }
 }
 // A phase/paths only checkpoint or mismatched branch must not masquerade
 // as a known scope; an encoded alias/same-path alternate spelling is unknown.
 await no({...base,status:'cancelled',gitOperationCheckpoint:{phase:'handed_off',paths:['src/data/held.json']}});
 await no({...base,status:'cancelled',gitOperationCheckpoint:{...cp,branch:'seo/another'}});
 await no({...base,targetUrls:[publicTarget('held'),publicTarget('held').replace(/\/$/,'')]});
 await no({...base,targetUrls:[publicTarget('held'),publicTarget('held').replace('/held/','/%68eld/')]});
 // A valid past completion cannot absorb a later write/start event.
 const doneAt=iso(now-1000),cpAt=iso(now-1200);
 const doneCP={...cp,phase:'handed_off',branch:'seo/done',headSha:'b'.repeat(40),updatedAt:cpAt};
 const merged={state:'merged',validationSummary:'complete',updatedAt:doneAt,lastError:'',handedOffAt:cpAt,baseSha:doneCP.baseSha,headSha:doneCP.headSha,branch:doneCP.branch,prUrl:'https://github.com/'+repo+'/pull/1',prNumber:1};
 const done={...base,id:'done',status:'completed',completedAt:doneAt,resultCommitSha:'c'.repeat(40),gitOperationCheckpoint:doneCP,deliveryHandoff:merged,
   deploymentVerification:{status:'verified',productionUrl:publicTarget('held'),deployedCommitSha:'c'.repeat(40),checkedAt:at,detail:'done'},
   history:[...history,{event:'worker_claimed',at:iso(now-1500),actor:'worker',detail:'claim'},{event:'delivery_merged',at:doneAt,actor:'worker',detail:'done'}]};
 assert.equal(get(await loader([done],currentRaw))?.rows[0].priorOperationUnresolved,false);
 // Reproduce the old direct receipt chronology: GitHub's merge/handoff
 // time predates the caller's final handed_off checkpoint, which predates
 // the same CAS server's handoff.updatedAt/completedAt. This is not a new
 // scope, claim, or release: only a completed-path diagnostic.
 const directId='legacy-direct-post-merge',actor='worker',oldRun='synthetic-old-direct-run';
 const claimed=iso(now-50000),started=iso(now-49000),intent=iso(now-25000),gitMerged=iso(now-17000),postMergeCp=iso(now-3500);
 const directDetail='Direct-Repo-Batch: v1\nSynthetic exact direct receipt only';
 const directCP={...doneCP,branch:'seo/'+directId,runId:oldRun,detail:directDetail,updatedAt:postMergeCp,paths:['src/data/held.json']};
 const directAfter={...done,id:directId,gitOperationCheckpoint:directCP,deliveryHandoff:{...merged,branch:directCP.branch,
   handedOffAt:gitMerged,validationSummary:directDetail},history:[
   {event:'ready',at:iso(now-60000),actor:'planner',detail:'synthetic task'},
   {event:'worker_claimed',at:claimed,actor,detail:'Claimed execution with ephemeral run '+oldRun+'; lease expires '+iso(Date.parse(claimed)+45*60000)+'.'},
   {event:'git_checkpoint_started',at:started,actor,detail:'synthetic started'},
   {event:'git_checkpoint_handoff_intent',at:intent,actor,detail:'synthetic verified head'},
   {event:'direct_repository_batch_merged',at:doneAt,actor,detail:'synthetic merged'},
   {event:'production_verified',at,actor,detail:'synthetic deployed'}
 ]};
 const directReads=readCalls,directAliases=aliasCalls;
 const directResult=await loader([directAfter],currentRaw);
 const directRow=get(directResult)?.rows[0];assert.ok(directRow);
 assert.equal(directRow.priorOperationUnresolved,false);
 assert.equal(directRow.protectedScope,false);assert.equal(directRow.requiresPathProof,false);
 assert.deepEqual(directRow.checkpoint,{state:'recorded',phase:'handed_off',paths:['src/data/held.json']});
 assert.equal(readCalls,directReads+1);assert.equal(aliasCalls,directAliases);
 const directBad=[
   (t:any)=>{t.gitOperationCheckpoint.updatedAt=iso(now+1000);},
   (t:any)=>{t.gitOperationCheckpoint.updatedAt=at;}, // after completion
   (t:any)=>{t.history[3].at=iso(now-10000);}, // intent after actual merge
   (t:any)=>{t.gitOperationCheckpoint.detail='not a direct receipt';t.deliveryHandoff.validationSummary=t.gitOperationCheckpoint.detail;},
   (t:any)=>{t.deliveryHandoff.validationSummary='different receipt';},
   (t:any)=>{t.history[4].actor='foreign-actor';},
   (t:any)=>{t.history[3].actor='foreign-actor';},
   (t:any)=>{t.gitOperationCheckpoint.runId='foreign-claim';},
   (t:any)=>{t.history[1].detail='Claimed execution with ephemeral run '+oldRun+'; lease expires '+iso(Date.parse(claimed)+1000)+'.';},
   (t:any)=>{t.history.splice(2,0,{...t.history[1]});},
   (t:any)=>{t.history.splice(2,0,{event:'allocation_classified',actor,at:claimed,detail:'unexpected prior history'});},
   (t:any)=>{t.history.splice(4,0,{event:'authorization_denied',actor,at:intent,detail:'refused'});},
   (t:any)=>{t.history[4].event='delivery_merged';},
   (t:any)=>{t.history=[t.history[0],t.history[4]];},
   (t:any)=>{t.history.push({...t.history[4],event:'worker_reclaimed'});},
   (t:any)=>{const exactClaim=iso(Date.parse(doneAt)-45*60000);t.history[0].at=iso(Date.parse(exactClaim)-1000);t.history[1].at=exactClaim;t.history[1].detail='Claimed execution with ephemeral run '+oldRun+'; lease expires '+doneAt+'.';},
   (t:any)=>{t.gitOperationCheckpoint.updatedAt=new Date(Date.parse(postMergeCp)+540*60000).toISOString().replace(/Z$/,'+09:00');},
   (t:any)=>{t.deploymentVerification=pending(publicTarget('held'));},
   (t:any)=>{t.deploymentVerification.deployedCommitSha='d'.repeat(40);},
   (t:any)=>{t.deploymentVerification.checkedAt=gitMerged;},
   (t:any)=>{t.deliveryHandoff.headSha='c'.repeat(40);},
   (t:any)=>{t.deliveryHandoff.baseSha='d'.repeat(40);},
   (t:any)=>{t.gitOperationCheckpoint.branch='seo/other';},
   (t:any)=>{t.gitOperationCheckpoint.paths=['../outside'];},
   (t:any)=>{t.executionClaim={actor,runId:oldRun,claimedAt:claimed,heartbeatAt:claimed,expiresAt:at};},
   (t:any)=>{t.completedAt=iso(now-900);},
 ];
 for(const change of directBad){
   const candidate=structuredClone(directAfter);change(candidate);
   const row=get(await loader([candidate],currentRaw))?.rows[0];
   assert.ok(!row||row.protectedScope&&row.priorOperationUnresolved&&row.requiresPathProof);
 }
 const oldDirectOrder={...directAfter,gitOperationCheckpoint:{...directCP,updatedAt:gitMerged}};
 const oldDirectResult=await loader([oldDirectOrder],currentRaw);
 assert.equal(get(oldDirectResult)?.rows[0].priorOperationUnresolved,false);
 assert.deepEqual(oldDirectResult.activeReviewQueue,directResult.activeReviewQueue);assert.deepEqual(oldDirectResult.scopedRepairQueue,directResult.scopedRepairQueue);
 console.log('Direct post-merge checkpoint chronology: exact completed-only legacy receipt, original order retained, malformed history/actor/claim/CP/release protected; one scope read');
 // A production old checkpoint used the valid explicit offset
 // 2026-10-25T18:48:43+09:00 (writer datetime offset:true). Its CP
 // had all nine expected keys and a single safe recorded source path.
 // Reproduce that exact timestamp/shape with synthetic identities. It is
 // still protected historical path evidence, not a completion receipt.
 const offsetClock=(isoText:string,minutes:number)=>{
   const total=Math.abs(minutes),sign=minutes<0?'-':'+',hh=String(Math.floor(total/60)).padStart(2,'0'),mm=String(total%60).padStart(2,'0');
   return new Date(Date.parse(isoText)+minutes*60_000).toISOString().replace(/Z$/,sign+hh+':'+mm);
 };
 const whiteOakOffset='2026-10-25T18:48:43+09:00';
 const whiteOakId='legacy-offset-white-oak';
 const whiteOakCP={...doneCP,branch:'seo/'+whiteOakId,paths:['src/content/distilleries/white-oak.json'],updatedAt:whiteOakOffset};
 const whiteOak={...done,id:whiteOakId,targetUrls:[publicTarget('white-oak')],gitOperationCheckpoint:whiteOakCP,
   deliveryHandoff:{...merged,branch:whiteOakCP.branch},deploymentVerification:{...done.deploymentVerification,productionUrl:publicTarget('white-oak')}};
 const beforeOffsetReads=readCalls,beforeOffsetAliases=aliasCalls,oldWhiteOak=JSON.stringify(whiteOak);
 const keptOffset=await loader([whiteOak],currentRaw);assert.equal(keptOffset.status,'site_tasks_verified');
 assert.equal(readCalls,beforeOffsetReads+1);assert.equal(aliasCalls,beforeOffsetAliases);assert.equal(JSON.stringify(whiteOak),oldWhiteOak);
 const offsetRow=get(keptOffset)?.rows[0];assert.ok(offsetRow);assert.deepEqual(offsetRow.checkpoint,{state:'recorded',phase:'handed_off',paths:['src/content/distilleries/white-oak.json']});
 assert.equal(offsetRow.priorOperationUnresolved,true);assert.equal(offsetRow.protectedScope,true);assert.equal(offsetRow.requiresPathProof,true);
 assert.equal((keptOffset as any).sameTaskReclaimHints,undefined);assert.equal((keptOffset as any).claimLeaseDiagnostic?.total,0);assert.equal((keptOffset as any).claimLeaseDiagnostic?.unstartedExpiredLookup?.count,0);
 // Preserve the old strict UTC completion test: replacing ONLY its
 // checkpoint date with an offset-equivalent timestamp must not close it.
 const sameInstant={...done,gitOperationCheckpoint:{...doneCP,updatedAt:offsetClock(doneCP.updatedAt,540)}};
 const sameInstantResult=await loader([sameInstant],currentRaw);const sameInstantRow=get(sameInstantResult)?.rows[0];assert.ok(sameInstantRow);
 assert.equal(Date.parse(sameInstant.gitOperationCheckpoint.updatedAt),Date.parse(doneCP.updatedAt));assert.equal(sameInstantRow.checkpoint.state,'recorded');
 assert.equal(sameInstantRow.priorOperationUnresolved,true);assert.equal(sameInstantRow.protectedScope,true);assert.equal(sameInstantRow.requiresPathProof,true);
 const normalDone=await loader([done],currentRaw);assert.equal(get(normalDone)?.rows[0].priorOperationUnresolved,false);
 assert.deepEqual(sameInstantResult.activeReviewQueue,normalDone.activeReviewQueue);assert.deepEqual(sameInstantResult.scopedRepairQueue,normalDone.scopedRepairQueue);
 for(const stamp of [whiteOakOffset,'2026-10-25T04:18:43-05:30','2026-10-25T09:48:43+00:00','2026-10-25T18:48:43.123456789+09:00']){
   const r=await loader([{...whiteOak,gitOperationCheckpoint:{...whiteOakCP,updatedAt:stamp}}],currentRaw);
   const row=get(r)?.rows[0];assert.ok(row,stamp);assert.equal(row.checkpoint.state,'recorded');assert.equal(row.protectedScope,true);assert.equal(row.priorOperationUnresolved,true);
 }
 const cpOffsetFuture=offsetClock(iso(now+1000),540),cpOffsetSubMsFuture=offsetClock(iso(now),540).replace('+09:00','999+09:00');
 for(const stamp of ['2026-02-30T01:02:03+09:00','2026-10-25T24:00:00+09:00','2026-10-25T18:48:60+09:00','2026-10-25T18:48:43+24:00','2026-10-25T18:48:43+09:60','2026-10-25T18:48:43+0900','2026-10-25T18:48:43-00:00','2026-10-25T18:48:43.1234567890+09:00',cpOffsetFuture,cpOffsetSubMsFuture]){
   const r=await loader([{...whiteOak,gitOperationCheckpoint:{...whiteOakCP,updatedAt:stamp}}],currentRaw);
   assert.equal(get(r),null,stamp);assert.deepEqual((r as any).taskOwnershipDiagnostic,{reason:'row_invalid',validatedDocCount:1,rowDiagnostic:'ordinary_checkpoint_shape'});
 }
 for(const checkpoint of [{...whiteOakCP,baseSha:'abc1234'},{...whiteOakCP,headSha:'abcd123'},{...whiteOakCP,branch:'seo/different'},{...whiteOakCP,paths:['../blocked']}])assert.equal(get(await loader([{...whiteOak,gitOperationCheckpoint:checkpoint}],currentRaw)),null);
 console.log('Ownership checkpoint date: actual legacy explicit offset retained as protected path, strict UTC completion unchanged, equivalent offset completion blocked, malformed/future/short-SHA rejected; single query');
 const later={...done,history:[...done.history,{event:'git_operation_started',at,actor:'worker',detail:'new write'}]};
 assert.equal(get(await loader([later],currentRaw))?.rows[0].priorOperationUnresolved,true);
 assert.equal(get(await loader([later],currentRaw))?.rows[0].requiresPathProof,true);
 // Same-time post-completion events and duplicate completion receipts
 // are unresolved according to actual append order, not just timestamps.
 for(const event of ['git_operation_started','worker_reclaimed','delivery_merged','direct_repository_batch_merged']){
   const same={...done,history:[...done.history,{event,at:doneAt,actor:'worker',detail:'later array event'}]};
   assert.equal(get(await loader([same],currentRaw))?.rows[0].priorOperationUnresolved,true,event);
   assert.equal(get(await loader([same],currentRaw))?.rows[0].requiresPathProof,true,event);
 }
 const newStartBeforeMerge={...done,history:[...done.history.slice(0,-1),{event:'git_operation_started',at:iso(now-1100),actor:'worker',detail:'new uncheckpointed start'},done.history.at(-1)]};
 assert.equal(get(await loader([newStartBeforeMerge],currentRaw))?.rows[0].priorOperationUnresolved,true);
 const multipleStart={...done,history:[...done.history.slice(0,-1),{event:'git_operation_started',at:iso(now-1400),actor:'worker',detail:'start1'},{event:'git_checkpoint_started',at:iso(now-1300),actor:'worker',detail:'start2'},done.history.at(-1)]};
 assert.equal(get(await loader([multipleStart],currentRaw))?.rows[0].priorOperationUnresolved,true);
 // A second earlier merge event is also ambiguous even at a distinct time.
 for(const event of ['delivery_merged','direct_repository_batch_merged']){
   const oldMerge={...done,history:[...done.history.slice(0,-1),{event,at:iso(now-1100),actor:'worker',detail:'earlier unbound merge'},done.history.at(-1)]};
   assert.equal(get(await loader([oldMerge],currentRaw))?.rows[0].priorOperationUnresolved,true,event);
   assert.equal(get(await loader([oldMerge],currentRaw))?.rows[0].requiresPathProof,true,event);
 }
 const digestOnly={...currentRaw,queueRouting:{...currentRaw.queueRouting,heldLookupComplete:true,releaseLookupComplete:true}};
 const beforeReads=readCalls;const digest=await loader([base],digestOnly);assert.equal(digest.status,'digest');assert.equal(readCalls,beforeReads);assert.equal(get(digest),null);
 // Bound output size: no truncation masquerading as completeness.
 const big=Array.from({length:120},(_,i)=>({...base,id:'big'+i,targetUrls:Array.from({length:12},(_,j)=>origin+'/library/'+String(i).padStart(4,'0')+'-'+j+'-'+'a'.repeat(100)+'/')}));
 assert.equal(get(await loader(big,currentRaw)),null);

 // Omission diagnostics are bounded non-authorizing facts from the same
 // existing explicit query. Old outputs/counts and unknown ownership stay
 // unchanged; legacy and digest-only/unavailable routes gain no field.
 const diag=(x:any)=>x.taskOwnershipDiagnostic;
 assert.equal(diag(good),undefined);assert.equal(diag(digest),undefined);
 let before=readCalls;const rowInvalid=await loader([omit(base,'articleIds')],currentRaw);
 assert.equal(readCalls,before+1);assert.equal(rowInvalid.status,'site_tasks_verified');assert.equal(get(rowInvalid),null);
 assert.deepEqual(diag(rowInvalid),{reason:'row_invalid',validatedDocCount:1,rowDiagnostic:'ordinary_article_ids_missing'});
 before=readCalls;const scopeMissing=await loader([base],currentRaw,{noProof:true});
 assert.equal(readCalls,before+1);assert.equal(scopeMissing.status,'site_tasks_verified');assert.equal(get(scopeMissing),null);
 assert.deepEqual(diag(scopeMissing),{reason:'scope_unconfirmed',validatedDocCount:1});
 before=readCalls;const caught=await loader([base],currentRaw,{throwProof:true});
 assert.equal(readCalls,before+1);assert.equal(caught.status,'site_tasks_verified');assert.equal(get(caught),null);
 assert.deepEqual(diag(caught),{reason:'exception',validatedDocCount:1});
 assert.doesNotMatch(JSON.stringify(diag(caught)),/secret|fixture/);
 before=readCalls;const legacyResult=await loader([base],currentRaw,{noAlias:true});
 assert.equal(readCalls,before+1);assert.equal(get(legacyResult),null);assert.equal(diag(legacyResult),undefined);
 const {taskOwnershipDiagnostic:_rowDiagnostic,...rowOriginal}=rowInvalid as any;
 const {taskOwnershipDiagnostic:_scopeDiagnostic,...scopeOriginal}=scopeMissing as any;
 const {taskOwnershipDiagnostic:_exceptionDiagnostic,...caughtOriginal}=caught as any;
 assert.deepEqual(rowOriginal,legacyResult);assert.deepEqual(scopeOriginal,legacyResult);assert.deepEqual(caughtOriginal,legacyResult);
 const capped=await loader(Array.from({length:200},(_,i)=>({...base,id:'capDiag'+i})),currentRaw);
 assert.equal(capped.status,'unavailable');assert.equal(get(capped),null);assert.equal(diag(capped),undefined);
 // Independently reconstruct the full would-be JSON byte count from *small
 // individually valid* projections in the test fixture only. Runtime never
 // splits the real query or returns a partially authoritative snapshot.
 const parts=[];for(let i=0;i<big.length;i+=10){const part=get(await loader(big.slice(i,i+10),currentRaw));assert.ok(part);parts.push(part);}
 const completeBig={...parts[0],taskCount:big.length,rows:parts.flatMap(p=>p.rows)};
 const byteCount=Buffer.byteLength(JSON.stringify(completeBig),'utf8');assert.ok(byteCount>96*1024);
 before=readCalls;const sizeFailure=await loader(big,currentRaw);
 assert.equal(readCalls,before+1);assert.equal(sizeFailure.status,'site_tasks_verified');assert.equal(get(sizeFailure),null);
 assert.deepEqual(diag(sizeFailure),{reason:'size_limit',validatedDocCount:big.length,byteCount});
 const bigLegacy=await loader(big,currentRaw,{noAlias:true});const {taskOwnershipDiagnostic:_sizeDiagnostic,...sizeOriginal}=sizeFailure as any;
 assert.deepEqual(sizeOriginal,bigLegacy);assert.equal(aliasCalls,0);assert.equal(writeCalls,0);

 // A fully validated real site reported 153 rows / 81,788 UTF-8 bytes.
 // Use independently reconstructed SYNTHETIC projections of that exact
 // size and both sides of the new byte boundary, not a claimed live receipt.
 const medium=Array.from({length:153},(_,i)=>({...base,id:'medium'+i,targetUrls:[publicTarget('medium'+i)]}));
 const reconstruct=async(tasks:any[])=>{
   const ps=[];for(let i=0;i<tasks.length;i+=10){const part=get(await loader(tasks.slice(i,i+10),currentRaw));assert.ok(part);ps.push(part);}
   return {...ps[0],taskCount:tasks.length,rows:ps.flatMap(p=>p.rows)};
 };
 const mediumBase=await reconstruct(medium),baseBytes=Buffer.byteLength(JSON.stringify(mediumBase),'utf8');
 const exactSize=async(want:number)=>{
   let extra=want-baseBytes;assert.ok(extra>=0);
   const tasks=medium.map(t=>{const pad=Math.min(extra,250);extra-=pad;return {...t,targetUrls:[t.targetUrls[0].replace(/\/$/,'x'.repeat(pad)+'/')]};});
   assert.equal(extra,0);const expected=await reconstruct(tasks);assert.equal(Buffer.byteLength(JSON.stringify(expected),'utf8'),want);
   return {tasks,expected};
 };
 for(const sz of [81788,98304,98305]){
   const {tasks,expected}=await exactSize(sz);before=readCalls;const m=await loader(tasks,currentRaw);
   assert.equal(readCalls,before+1);assert.equal(m.status,'site_tasks_verified');
   if(sz<=96*1024){
     assert.deepEqual(get(m),expected);assert.equal(get(m).taskCount,153);assert.equal(diag(m),undefined);
     // Model the existing JSON/text dual output (actual API uses the same
     // pretty JSON text plus structured object). Neither copy loses a row.
     const dual={content:[{type:'text',text:JSON.stringify(m,null,2)}],structuredContent:m};
     assert.deepEqual(JSON.parse(dual.content[0].text),dual.structuredContent);
     assert.ok(Buffer.byteLength(JSON.stringify(dual),'utf8')<400*1024);
   }else{assert.equal(get(m),null);assert.deepEqual(diag(m),{reason:'size_limit',validatedDocCount:153,byteCount:sz});}
 }
 // Within the new byte range, a malformed row still prevents the WHOLE
 // snapshot rather than silently dropping that row or reporting its size.
 const {tasks:mediumTasks}=await exactSize(81788);
 const malformedMediumTasks=mediumTasks.map((task,i)=>i===76?omit(task,'articleIds'):task);before=readCalls;
 const malformedMedium=await loader(malformedMediumTasks,currentRaw);assert.equal(readCalls,before+1);
 assert.equal(malformedMedium.status,'site_tasks_verified');assert.equal(get(malformedMedium),null);
 assert.deepEqual(diag(malformedMedium),{reason:'row_invalid',validatedDocCount:153,rowDiagnostic:'ordinary_article_ids_missing'});
 assert.equal(aliasCalls,0);assert.equal(writeCalls,0);
 console.log('Ownership snapshot size bound: 153-row exact 81,788 / 98,304 / 98,305 UTF-8 byte fixtures; dual JSON parity, malformed whole-scope rejection');
 console.log('Ownership snapshot omission diagnostics: exact scope/row/size/exception, same single query and no partial ownership evidence');
 // Lease presence is not expiry. Classify the same complete protected/null-CP
 // rows by exact server lease shape, never emit rights/claim identifiers.
 const leaseDiag=(x:any)=>x.claimLeaseDiagnostic;
 const createLeaseTask=(id:string,claimedMs:number,leaseMinutes=60)=>{
   const url=publicTarget(id),claimedAt=iso(claimedMs),expiresAt=iso(claimedMs+leaseMinutes*60_000);
   const runId='private-test-claim-'+id,actor='private-test-worker';
   return {...base,id,status:'in_progress',targetUrls:[url],
     history:[{event:'ready',at:iso(claimedMs-1000),actor:'private-planner',
       detail:'Evidence-backed SEO task recorded in Sites Operator for later implementation; no GitHub Issue required.'},
       {event:'worker_claimed',at:claimedAt,actor,
       detail:'Claimed execution with ephemeral run '+runId+'; lease expires '+expiresAt+'.'}],
     executionClaim:{actor,runId,claimedAt,heartbeatAt:claimedAt,expiresAt},
     deploymentVerification:pending(url),acceptanceChecks:[{url,containsText:'exact acceptance',internalLinks:[]}]};
 };
 const oldLease=createLeaseTask('lease-expired',now-61*60_000);
 const activeLease=createLeaseTask('lease-active',now-30*60_000);
 const boundaryLease=createLeaseTask('lease-boundary',now-60*60_000);
 const priorNative={...createLeaseTask('lease-old-native',now-61*60_000)};
 priorNative.history.push({event:'editorial_review_unmet',at:iso(now-60*60_000),actor:priorNative.executionClaim.actor,detail:'past native attempt'});
 const malformedLease={...createLeaseTask('lease-malformed',now-61*60_000)};
 malformedLease.executionClaim={...malformedLease.executionClaim,expiresAt:iso(now+200*60_000)};
 const absentLease=omit(createLeaseTask('lease-absent',now-61*60_000),'executionClaim');
 const nullLease={...base,id:'lease-null',targetUrls:[publicTarget('lease-null')],deploymentVerification:pending(publicTarget('lease-null'))};
 let leaseReads=readCalls,leaseParents=parentCalls;
 const mixedLease=await loader([oldLease,activeLease,boundaryLease,priorNative,malformedLease,absentLease,nullLease],currentRaw);
 assert.equal(readCalls,leaseReads+1);assert.equal(parentCalls,leaseParents+1);
 assert.ok(get(mixedLease));assert.ok(get(mixedLease).rows.every((r:any)=>Object.keys(r).length===15&&r.protectedScope));
 assert.deepEqual(leaseDiag(mixedLease),{purpose:'lease_state_only_no_authorization',asOf:at,scope:'protected_checkpoint_none',
   total:7,activeAtRead:1,expiredAtRead:3,noLease:1,unknown:2,
   unstartedExpiredLookup:{count:2,taskIds:['lease-boundary','lease-expired'],omittedCount:0,next:'verify_current_task_and_source'}});
 assert.doesNotMatch(JSON.stringify(leaseDiag(mixedLease)),/private-test|private-planner|expiresAt|heartbeatAt|runId|acceptance/);
 const oldScoped=await loader([oldLease,activeLease,boundaryLease,priorNative,malformedLease,absentLease,nullLease],currentRaw,{noAlias:true});
 assert.deepEqual(mixedLease.activeReviewQueue,oldScoped.activeReviewQueue);assert.deepEqual(mixedLease.scopedRepairQueue,oldScoped.scopedRepairQueue);
 // Sub-millisecond uniform readTime retains its original string. An exact
 // millisecond expiration at that instant must not be called active.
 const nanosReadAt=at.replace(/Z$/,'123Z');
 const nanos=await loader([boundaryLease],currentRaw,{badReadTime:nanosReadAt});
 assert.equal(leaseDiag(nanos)?.asOf,nanosReadAt);assert.equal(leaseDiag(nanos)?.expiredAtRead,1);
 // The legacy scope gate accepts Date.parse's broad timestamp spellings.
 // Optional diagnostics require a real UTC Firestore timestamp, not a
 // normalized impossible date or excess fractional precision.
 for(const invalidReadTime of [at.replace(/Z$/,'1234567Z'),at.replace(/Z$/,'+00:00'),at.replace(/Z$/,'z')]){
   const invalid=await loader([oldLease],currentRaw,{badReadTime:invalidReadTime});
   const legacyInvalid=await loader([oldLease],currentRaw,{badReadTime:invalidReadTime,noAlias:true});
   assert.equal(invalid.status,legacyInvalid.status);assert.deepEqual(invalid.activeReviewQueue,legacyInvalid.activeReviewQueue);
   assert.equal(leaseDiag(invalid),undefined);
 }
 const march=Date.parse('2026-03-02T00:00:00.000Z'),marchCapture=iso(march-500),marchObserved=iso(march-86400000);
 const marchRaw:EditorialTriage={...currentRaw,capturedAt:marchCapture,queue:currentRaw.queue.map(q=>({...q,observedAt:marchObserved})),
   visits:currentRaw.visits!.map(v=>({...v,at:marchObserved,scoredAt:marchObserved,routingObservation:{...v.routingObservation!,inventorySeenAt:marchCapture}})),
   queueRouting:{...currentRaw.queueRouting!,capturedAt:marchCapture}};
 const marchLease=createLeaseTask('lease-march',march-61*60_000);
 const rollover=await loader([marchLease],marchRaw,{now:march,badReadTime:'2026-02-30T00:00:00.000Z'});
 assert.equal(rollover.status,'site_tasks_verified');assert.ok(get(rollover));assert.equal(leaseDiag(rollover),undefined);
 for(const valid of ['2026-03-02T00:00:00Z','2026-03-02T00:00:00.0Z','2026-03-02T00:00:00.000000000Z']){
   const normal=await loader([marchLease],marchRaw,{now:march,badReadTime:valid});
   assert.equal(leaseDiag(normal)?.asOf,valid);assert.equal(leaseDiag(normal)?.expiredAtRead,1);
 }

 // A future-skewed allowed readTime is not a positive lease diagnostic.
 const future=await loader([activeLease],currentRaw,{badReadTime:iso(Date.now()+900)});
 assert.equal(leaseDiag(future),undefined);
 // Shape and chronology failures remain unknown; expired pointers never
 // follow prior writes, refusal, alternate identities, or incomplete checks.
 const baseClaim=oldLease.executionClaim;
 for(const claim of [
   {...baseClaim,actor:''},{...baseClaim,runId:'tiny'},{...baseClaim,actor:' bad '},
   {...baseClaim,claimedAt:iso(now+1000)},{...baseClaim,heartbeatAt:iso(now+1000),expiresAt:iso(now+61*60_000)},
   {...baseClaim,expiresAt:iso(now-1000).replace(/\.\d{3}Z$/,'Z')},{...baseClaim,extra:true},
   {...baseClaim,expiresAt:'2026-02-30T00:00:00.000Z'},{...baseClaim,actor:'x'.repeat(121)}]){
   const r=await loader([{...oldLease,executionClaim:claim}],currentRaw);
   assert.equal(leaseDiag(r)?.unknown,1);assert.equal(leaseDiag(r)?.unstartedExpiredLookup.count,0);
 }
 const expiredNonPointers=[
   {...oldLease,history:[...oldLease.history,{event:'worker_operation_refused',at:iso(now-1000),actor:'worker',detail:'refused'}]},
   {...oldLease,history:[oldLease.history[0],{...oldLease.history[1],detail:'not an exact normal claim'}]},
   {...oldLease,history:[oldLease.history[0],{...oldLease.history[1],at:iso(now-62*60_000)}]},
   {...oldLease,history:[...oldLease.history,{event:'git_operation_started',at:iso(now-1000),actor:'worker',detail:'uncertain write'}]},
   {...oldLease,articleIds:['registered-other']},
   {...oldLease,acceptanceChecks:[]},
   {...oldLease,acceptanceChecks:[{...oldLease.acceptanceChecks[0],containsText:'',internalLinks:['not-a-url']}]},
   {...oldLease,acceptanceChecks:[{...oldLease.acceptanceChecks[0],containsText:'x'}]},
   {...oldLease,acceptanceChecks:[{...oldLease.acceptanceChecks[0],containsText:'x'.repeat(301)}]},
   {...oldLease,acceptanceChecks:[{...oldLease.acceptanceChecks[0],containsText:' padded exact criterion '}]},
   {...oldLease,acceptanceChecks:[{...oldLease.acceptanceChecks[0],internalLinks:['not-a-url']}]},
   {...oldLease,acceptanceChecks:[{...oldLease.acceptanceChecks[0],internalLinks:Array(11).fill('https://example.org/')}]},
   {...oldLease,acceptanceChecks:Array(21).fill(oldLease.acceptanceChecks[0])},
   {...oldLease,deliveryHandoff:{...handoffNone,branch:'seo/unknown'}},
   {...oldLease,deploymentVerification:{...oldLease.deploymentVerification,checkedAt:at}},
   {...oldLease,executionClaim:{...baseClaim,claimedAt:iso(now-62*60_000)}}
 ];
 for(const task of expiredNonPointers){const r=await loader([task],currentRaw);assert.equal(leaseDiag(r)?.expiredAtRead,1);assert.equal(leaseDiag(r)?.unstartedExpiredLookup.count,0);}
 const terminalClaim=await loader([{...oldLease,status:'completed'}],currentRaw);
 assert.equal(leaseDiag(terminalClaim)?.unknown,1);assert.equal(leaseDiag(terminalClaim)?.unstartedExpiredLookup.count,0);
 const manualLease=await loader([oldLease],{...currentRaw,queueRouting:{...currentRaw.queueRouting!,manualHoldKeys:[canonicalKey(oldLease.targetUrls[0])]}});
 assert.equal(leaseDiag(manualLease)?.expiredAtRead,1);assert.equal(leaseDiag(manualLease)?.unstartedExpiredLookup.count,0);
 const competing=await loader([oldLease,{...nullLease,id:'lease-competing',targetUrls:oldLease.targetUrls,deploymentVerification:pending(oldLease.targetUrls[0])}],currentRaw);
 assert.equal(leaseDiag(competing)?.expiredAtRead,1);assert.equal(leaseDiag(competing)?.unstartedExpiredLookup.count,0);
 const many=Array.from({length:12},(_,i)=>createLeaseTask('lease-many-'+String(i).padStart(2,'0'),now-61*60_000));
 const limited=await loader(many,currentRaw);assert.deepEqual(leaseDiag(limited)?.unstartedExpiredLookup,{count:12,
   taskIds:many.slice(0,10).map(t=>t.id),omittedCount:2,next:'verify_current_task_and_source'});
 const noCandidate=await loader([nullLease],currentRaw);assert.equal(leaseDiag(noCandidate)?.unstartedExpiredLookup.count,0);
 assert.equal(leaseDiag(digest),undefined);assert.equal(leaseDiag(rowInvalid),undefined);assert.equal(leaseDiag(capped),undefined);
 // The 96 KiB owner projection is never reduced by the sibling diagnostic.
 const almostLimit=await exactSize(98304);const atCap=await loader(almostLimit.tasks,currentRaw);
 assert.deepEqual(get(atCap),almostLimit.expected);assert.equal(leaseDiag(atCap),undefined);
 const realSized=await exactSize(81788);const room=await loader(realSized.tasks,currentRaw);
 assert.deepEqual(get(room),realSized.expected);assert.equal(leaseDiag(room)?.total,153);
 assert.ok(Buffer.byteLength(JSON.stringify({taskOwnershipSnapshot:get(room),claimLeaseDiagnostic:leaseDiag(room)}),'utf8')<=96*1024);
 assert.equal(aliasCalls,0);assert.equal(writeCalls,0);
 console.log('Ownership claim lease diagnostic: exact readTime, unknown and expiry boundary, strict lookup only, 10-pointer/96KiB bound and same single query');

 // An existing eligible single proposed legacy alias has already proved its
 // live provider+canonical identity and was held by the ordinary worklist.
 // The new optional snapshot retains that row without granting a release,
 // claim, or path clearance. Synthetic 48 ordinary + 1 alias rows models
 // the observed shape, not a replay or fabricated receipt of that scope.
 const aliasSource='https://books-old.pages.dev/library/held',aliasTarget=publicTarget('held');
 const oldAlias={...base,id:'old-alias',status:'proposed',targetUrls:[aliasSource],deploymentVerification:pending(aliasSource),
   history:[history[0],{event:'skipped_cooldown',at:iso(now-1500),actor:'fixture',detail:'held'},{event:'cooldown_deferred',at:iso(now-1000),actor:'fixture',detail:'deferred'},{event:'allocation_classified',at:at,actor:'fixture',detail:'classified'}]};
 const extraTasks=Array.from({length:48},(_,i)=>({...base,id:'other-owner-'+i,targetUrls:[publicTarget('owned-'+i)]}));
 const independent=Array.from({length:28},(_,i)=>'fresh-'+i);
 const tracked=['held',...independent],largeAliasRaw={...currentRaw,inventoryCount:tracked.length,
   queue:tracked.map(s=>({url:publicTarget(s),observedAt:observed,excerptSha:'a'.repeat(64),valueRisk:.25,claimRisk:.1,bodyExtractorVersion:requiredPublicExtractorVersion(publicTarget(s))})),
   visits:tracked.map(s=>({key:canonicalKey(publicTarget(s)),at:observed,scoredAt:observed,fullSha:'b'.repeat(64),excerptSha:'a'.repeat(64),valueRisk:.25,claimRisk:.1,bodyExtractorVersion:requiredPublicExtractorVersion(publicTarget(s)),scoreRubricVersion:CLEF_REPAIR_RUBRIC,routingObservation:{inventorySeenAt:capture}}))};
 const aliasOpts={aliasTarget};const beforeAliasReads=readCalls,beforeAliasCalls=aliasCalls;
 const aliasSuccess=await loader([...extraTasks,oldAlias],largeAliasRaw,aliasOpts);assert.equal(aliasSuccess.status,'site_tasks_verified');
 const aliasSnapshot=get(aliasSuccess);assert.ok(aliasSnapshot);assert.equal(aliasSnapshot.taskCount,49);assert.equal(aliasSnapshot.rows.length,49);
 assert.equal(aliasSuccess.activeReviewQueue.length,28);assert.deepEqual(aliasSuccess.activeReviewQueue.map(q=>q.url).sort(),independent.map(publicTarget).sort());
 assert.equal(aliasSuccess.scopedRepairQueue?.counts.held,1);assert.equal(diag(aliasSuccess),undefined);assert.equal((aliasSuccess as any).sameTaskReclaimHints,undefined);assert.equal(leaseDiag(aliasSuccess),undefined);
 assert.equal(readCalls,beforeAliasReads+1);assert.equal(aliasCalls,beforeAliasCalls+1);
 assert.deepEqual(aliasSnapshot.rows[48],{taskId:'old-alias',status:'proposed',targetUrls:[aliasSource,aliasTarget],articleIds:[],targetScope:'verified_live_legacy_alias_hold',
   recordedRefusal:false,priorDenialOrReview:false,priorOperationUnresolved:true,checkpoint:{state:'none'},claimState:'none',handoffState:'none',
   heldTargets:true,protectedScope:true,requiresPathProof:true,requiresIdentityProof:true});
 // Ordinary rows are byte-identical; an old strict consumer still rejects
 // the explicit non-same-origin row rather than treating it as owned/clear.
 const ordinary=get(await loader(extraTasks,largeAliasRaw));assert.deepEqual(aliasSnapshot.rows.slice(0,48),ordinary.rows);
 assert.equal(aliasSnapshot.rows.every((r:any)=>r.targetScope==='same_origin'),false);
 assert.equal(JSON.stringify(aliasSnapshot).includes('secret fixture history'),false);
 const aliasWithUnknown=omit(omit(omit(oldAlias,'gitOperationCheckpoint'),'executionClaim'),'deliveryHandoff');
 const unknownAlias=get(await loader([aliasWithUnknown],largeAliasRaw,aliasOpts));assert.ok(unknownAlias);
 assert.equal(unknownAlias.rows[0].checkpoint.state,'unknown');assert.equal(unknownAlias.rows[0].claimState,'unknown');assert.equal(unknownAlias.rows[0].handoffState,'unknown');
 assert.equal(unknownAlias.rows[0].protectedScope,true);assert.equal(unknownAlias.rows[0].requiresPathProof,true);assert.equal(unknownAlias.rows[0].requiresIdentityProof,true);
 // Source-bound and mapped identities may not be silently substituted,
 // and even a successful identity lookup with an incomplete row cannot
 // create a complete-looking snapshot.
 for(const [t,stage] of [[omit(oldAlias,'articleIds'),'legacy_alias_article_ids_missing'],[{...oldAlias,articleIds:['legacy-registered-id']},'legacy_alias_article_ids_nonempty'],[{...oldAlias,articleIds:null},'legacy_alias_article_ids_invalid']] as const){
   const rejected=await loader([t],largeAliasRaw,aliasOpts);assert.equal(rejected.status,'site_tasks_verified');assert.deepEqual(rejected.activeReviewQueue.map(q=>q.url).sort(),independent.map(publicTarget).sort());
   assert.equal(get(rejected),null);assert.deepEqual(diag(rejected),{reason:'row_invalid',validatedDocCount:0,rowDiagnostic:stage});assert.equal(leaseDiag(rejected),undefined);
 }
 for(const t of [{...oldAlias,status:'cancelled'},{...oldAlias,gitOperationCheckpoint:cp},
   {...oldAlias,executionClaim:{runId:'active'}},{...oldAlias,history:[...oldAlias.history,{event:'worker_operation_refused',at,actor:'fixture',detail:'no'}]},
   {...oldAlias,targetUrls:[aliasSource+'?q=1']},{...oldAlias,resultCommitSha:'c'.repeat(40)}]){
   const rejected=await loader([t],largeAliasRaw,aliasOpts);assert.equal(rejected.status,'unavailable');assert.equal(get(rejected),null);
 }
 for(const target of [null,publicTarget('fresh-0'),aliasTarget+'?q=1','https://wrong.example/library/held/']){
   const rejected=await loader([oldAlias],largeAliasRaw,{aliasTarget:target});assert.equal(rejected.status,'unavailable');assert.equal(get(rejected),null);
 }
 for(const invalid of [[oldAlias,{...oldAlias,id:'second-alias'}],[oldAlias,oldAlias],[...Array.from({length:199},(_,i)=>({...base,id:'limit'+i})),oldAlias]]){
   const rejected=await loader(invalid,largeAliasRaw,aliasOpts);assert.equal(rejected.status,'unavailable');assert.equal(get(rejected),null);
 }
 const aliasUnproved=await loader([oldAlias],largeAliasRaw,{...aliasOpts,noProof:true});assert.equal(get(aliasUnproved),null);
 const unprovedParent=await loader([oldAlias],largeAliasRaw,{...aliasOpts,transform:(rows:any[])=>rows.map(r=>({...r,document:{...r.document,name:r.document.name.replace('/fixture/','/wrong-parent/')}}))});
 assert.equal(get(unprovedParent),null);
 const aliasPartial=await loader([oldAlias],largeAliasRaw,{...aliasOpts,transform:(rows:any[])=>[...rows,{done:false,readTime:at}]});assert.equal(aliasPartial.status,'unavailable');assert.equal(get(aliasPartial),null);
 // Even if a same-target old completed task exists, the freshly mapped
 // canonical target is held, never released by this auxiliary projection.
 const aliasWithRelease=await loader([oldAlias,done],largeAliasRaw,aliasOpts);assert.equal(aliasWithRelease.status,'site_tasks_verified');assert.ok(get(aliasWithRelease));assert.equal(aliasWithRelease.activeReviewQueue.some(q=>q.url===aliasTarget),false);
 console.log('Ownership snapshot live legacy alias: single held-only dual identity, complete 49-row fixture, 28 independent candidates, unknown/refusal/CP/partial/cap failures, no reclaim hint or release');
 // Observe only the first failing projection stage, never the row ID,
 // path, URL, history, field value or partial row. The prior scope query,
 // hold/routing result, timeout, lease/hint and ownership omission survive.
 const stageCases=[
   [{...base,id:'x'.repeat(101)},'ordinary_identity'],
   [omit(base,'articleIds'),'ordinary_article_ids_missing'],
   [{...base,articleIds:null},'ordinary_article_ids_invalid'],
   [{...base,articleIds:['private/id']},'ordinary_article_ids_values'],
   [{...base,targetUrls:[origin+'/library/%68eld/']},'ordinary_target_path_alias'],
   [{...multi,gitOperationCheckpoint:{...cp,paths:['private/path','private/path/inside']}},'ordinary_checkpoint_paths'],
   [{...multi,gitOperationCheckpoint:{...cp,branch:'seo/secret-wrong'}},'ordinary_checkpoint_shape'],
   [{...base,executionClaim:'private-claim-value'},'ordinary_claim_shape'],
   [{...base,deliveryHandoff:{state:'private-handoff-value'}},'ordinary_handoff_shape'],
 ] as const;
 for(const [task,stage] of stageCases){
   const n=readCalls,a=aliasCalls;const r=await loader([task],currentRaw);
   assert.equal(readCalls,n+1);assert.equal(aliasCalls,a);assert.equal(r.status,'site_tasks_verified');assert.equal(get(r),null);assert.equal(leaseDiag(r),undefined);
   assert.deepEqual(diag(r),{reason:'row_invalid',validatedDocCount:1,rowDiagnostic:stage});assert.doesNotMatch(JSON.stringify(diag(r)),/private\/|secret-wrong|fixture|wrong-parent|held\//);
 }
 // Discriminates the exact observed shape (48 ordinary + one proved
 // legacy hold) without copying any real task or inferring missing raw data.
 const ordinaryMissing=extraTasks.map((t,i)=>i===17?omit(t,'articleIds'):t);
 const aliasMissing=omit(oldAlias,'articleIds');
 const aStart=aliasCalls,rStart=readCalls;
 const ordinaryStage=await loader([...ordinaryMissing,oldAlias],largeAliasRaw,aliasOpts);
 const aliasStage=await loader([...extraTasks,aliasMissing],largeAliasRaw,aliasOpts);
 const dualStage=await loader([...ordinaryMissing,aliasMissing],largeAliasRaw,aliasOpts);
 assert.equal(aliasCalls,aStart+3);assert.equal(readCalls,rStart+3);
 for(const [r,stage] of [[ordinaryStage,'ordinary_article_ids_missing'],[aliasStage,'legacy_alias_article_ids_missing'],[dualStage,'ordinary_article_ids_missing']] as const){
    assert.equal(r.status,'site_tasks_verified');assert.equal(get(r),null);assert.equal(leaseDiag(r),undefined);
    assert.deepEqual(diag(r),{reason:'row_invalid',validatedDocCount:48,rowDiagnostic:stage});
    assert.deepEqual(r.activeReviewQueue,aliasSuccess.activeReviewQueue);assert.deepEqual(r.scopedRepairQueue,aliasSuccess.scopedRepairQueue);
    assert.equal(Object.hasOwn(r,'sameTaskReclaimHints'),false);assert.doesNotMatch(JSON.stringify(diag(r)),/old-alias|other-owner|library|pages\.dev|http/);
 }
 console.log('Ownership snapshot row-invalid stages: ordinary vs verified legacy alias, exact first failure only; no private details, extra read, partial owner or lease/hint/release');

 console.log('Editorial task ownership projection: strict 13-field admission and fail-closed scope fixture');
}
