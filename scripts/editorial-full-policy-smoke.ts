import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createEditorialTriage,finalDraftSample,samplePlainBody,canonicalKey} from '../packages/commands/src/editorial-public-triage.js';
import {CLEF_SAMPLE_POLICY_V3,readerValueV3ExpandedBytes,v3FullFromNormalizedBody,editorialNativeRequest,packReaderValueV3} from '../packages/commands/src/editorial-sample-policy.js';
import {readEditorialRepairRouting} from '../packages/commands/src/editorial-repair-queue.js';
import {createPublicScoreObservation,buildEditorialPortfolioReceipt,readEditorialPortfolioReceipt} from '../packages/commands/src/editorial-portfolio-receipt.js';
import {runDraftWorklist} from './editorial-draft-worklist-cli.js';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const origin='https://example.antonbase.com',url=origin+'/articles/reader/';
const html=(u:string,body:string)=>'<!doctype html><html><head><link rel="canonical" href="'+u+'"></head><body><article><h1>Reader task</h1><p>'+body+'</p></article></body></html>';
const body='A material test article with meaningful distinct sample wording. '.repeat(70).trim();
const markup=html(url,body);
const standard=finalDraftSample(url,origin,markup)!,whole=finalDraftSample(url,origin,markup,CLEF_SAMPLE_POLICY_V3)!;
assert.ok(standard&&whole);
assert.equal(whole.fullSha,standard.fullSha);assert.equal(whole.fullSha,whole.excerptSha);assert.notEqual(whole.excerptSha,standard.excerptSha);
assert.equal(v3FullFromNormalizedBody('a'.repeat(14729))?.length,14729);assert.equal(v3FullFromNormalizedBody('a'.repeat(14730)),null);
assert.equal(v3FullFromNormalizedBody('あ'.repeat(4910)),null);assert.equal(v3FullFromNormalizedBody('valid  but not normalized'),null);
assert.equal(samplePlainBody('a'.repeat(200)+' password: abc',CLEF_SAMPLE_POLICY_V3),null);
assert.equal(finalDraftSample(url,origin,markup.replace(url,origin+'/other/'),CLEF_SAMPLE_POLICY_V3),null);
const groups=packReaderValueV3([{excerpt:'legacy'}, {excerpt:whole.excerpt,samplePolicyVersion:CLEF_SAMPLE_POLICY_V3},{excerpt:'legacy other'}]);
assert.deepEqual(groups?.map(g=>g.length),[1,1,1]);
assert.equal(readerValueV3ExpandedBytes([whole.excerpt],CLEF_SAMPLE_POLICY_V3),Buffer.byteLength(JSON.stringify(whole.excerpt))-2+1271);
const now=Date.now(),at=new Date(now).toISOString(),past=new Date(now-31*86400000);
const cfg=(date:Date,full=true)=>({freeOnly:'confirmed-free',tokenProvider:async()=> 'offline-mock',budgetDay:date.toISOString().slice(0,10),...(full?{ordinaryFullPolicy:true as const}:{})});
const options={complete:true,queueRouting:{heldLookupComplete:true,releaseLookupComplete:true},reserveFullPolicyStorage:()=>true};
const answer=(request:any,risk=.2,marker=true)=>({mode:'advisory',model:'@cf/cloudflare/clef-flash',advisoryOnly:true,cached:false,inputTokens:1000,estimatedNeurons:3.455,check:'editorial_quality_check',rubricVersion:'reader-value-v3',primaryRisk:'valueRisk',results:request.excerpts.map(()=>({valueRisk:risk,claimRisk:.1})),...(marker&&request.samplePolicyVersion?{samplePolicyVersion:request.samplePolicyVersion}:{})});
function fixture(date:Date,render:(u:string)=>string,full=true,risk=.2,marker=true){
 const requests:any[]=[],readUrls:string[]=[];
 const fetcher:typeof fetch=async(u,opts)=>{const address=String(u);if(address.startsWith(origin+'/')){readUrls.push(address);return new Response(render(address),{headers:{'content-type':'text/html'}});}const req=JSON.parse(String(opts?.body));requests.push(req);return new Response(JSON.stringify(answer(req,risk,marker)),{headers:{'content-type':'application/json'}});};
 return {run:createEditorialTriage(cfg(date,full),fetcher,()=>date),requests,readUrls};
}
const f=fixture(new Date(now),()=>markup),obs=createPublicScoreObservation(canonicalKey,origin);
const result=await f.run(origin,[url],undefined,{...options,onFreshPublicScore:obs.observe});
assert.equal(result.scored,1);assert.equal(f.readUrls.length,1);assert.equal(f.requests.length,1);assert.deepEqual(f.requests[0],editorialNativeRequest([whole.excerpt],CLEF_SAMPLE_POLICY_V3));
assert.equal(result.queue[0].samplePolicyVersion,CLEF_SAMPLE_POLICY_V3);assert.equal(result.visits?.[0].fullSha,result.visits?.[0].excerptSha);
assert.equal(readEditorialRepairRouting(result,canonicalKey,now).samplePolicyBreakdown?.v3Actionable,1);
assert.deepEqual(obs.confirmed(result,structuredClone(result)),{returned:1,aboveThreshold:1,atOrBelowThreshold:0,unverified:0});
const invalid=structuredClone(result);invalid.visits![0].nativeSampleReceipt!.cardinality=2;
assert.equal(readEditorialRepairRouting(invalid,canonicalKey,now).counts?.actionable,0);
const absentMarker=fixture(new Date(now),()=>markup,true,.2,false),rejected=await absentMarker.run(origin,[url],undefined,options);
assert.equal(rejected.scored,0);assert.equal(absentMarker.requests.length,1);assert.equal(rejected.visits?.[0].lastNativeAttempt?.samplePolicyVersion,CLEF_SAMPLE_POLICY_V3);
const noRetry=fixture(new Date(now+8*86400000),()=>markup),revisited=await noRetry.run(origin,[url],rejected,options);
assert.equal(noRetry.requests.length,0);assert.equal(revisited.scored,0);
for(const oldRisk of [.2,.14]){
 const legacy=fixture(past,()=>markup,false,oldRisk),old=await legacy.run(origin,[url],undefined,options);
 const next=fixture(new Date(now),()=>markup),reuse=await next.run(origin,[url],old,options);
 if(oldRisk>.15){
  assert.equal(next.requests.length,1);assert.equal(reuse.scored,1);assert.equal(reuse.queue[0].samplePolicyVersion,CLEF_SAMPLE_POLICY_V3);assert.equal(reuse.visits?.[0].legacyV1?.valueRisk,oldRisk);
 }else{
  assert.equal(next.requests.length,0);assert.equal(reuse.reused,1);assert.equal(reuse.queue[0].samplePolicyVersion,undefined);assert.equal(reuse.queue[0].valueRisk,oldRisk);
 }
 const changed=fixture(new Date(now),()=>html(url,body+' A newly published source-dependent concrete decision.'));
 const fresh=await changed.run(origin,[url],old,options);
 assert.equal(changed.requests.length,1);assert.equal(fresh.queue[0].samplePolicyVersion,CLEF_SAMPLE_POLICY_V3);
 assert.equal(fresh.visits?.[0].legacyV1?.valueRisk,oldRisk);assert.equal(fresh.visits?.[0].legacyV1?.fullSha,old.visits?.[0].fullSha);
}

 // Owner-approved cutover: recent previously reused V1 failure is eligible
 // once within the same ordinary allocation, with actual prior and saved proof.
 const preCutover=new Date('2026-12-28T08:20:00.000Z'),afterCutover=new Date('2026-12-28T09:00:00.000Z');
 const earlier=new Date(preCutover.getTime()-31*86400000);
 const lf=fixture(earlier,()=>markup,false,.2),l0=await lf.run(origin,[url],undefined,options);
 const lr=fixture(preCutover,()=>markup,false,.2),reusedOld=await lr.run(origin,[url],l0,options);
 assert.equal(lr.requests.length,0);assert.equal(reusedOld.reused,1);assert.notEqual(reusedOld.visits![0].at,reusedOld.visits![0].scoredAt);
 assert.equal(readEditorialRepairRouting(reusedOld,canonicalKey,afterCutover.getTime()).counts?.actionable,1);
 const rr=fixture(afterCutover,()=>markup,true,.12),ro=createPublicScoreObservation(canonicalKey,origin,reusedOld);
 const upgrade=await rr.run(origin,[url],reusedOld,{...options,onFreshPublicScore:ro.observe});
 assert.equal(rr.requests.length,1);assert.equal(rr.readUrls.length,1);assert.equal(upgrade.scored,1);
 assert.deepEqual(rr.requests[0],editorialNativeRequest([whole.excerpt],CLEF_SAMPLE_POLICY_V3));
 assert.equal(upgrade.visits![0].legacyV1?.fullSha,reusedOld.visits![0].fullSha);
 assert.equal(upgrade.visits![0].legacyV1?.scoredAt,reusedOld.visits![0].scoredAt);
 assert.equal(readEditorialRepairRouting(upgrade,canonicalKey,afterCutover.getTime()).counts?.actionable,0);
 assert.equal(readEditorialRepairRouting(upgrade,canonicalKey,afterCutover.getTime()).counts?.clefPassCurrent,1);
 assert.deepEqual(ro.confirmed(upgrade,structuredClone(upgrade)),{returned:1,aboveThreshold:0,atOrBelowThreshold:1,unverified:0});
 const detailed=ro.confirmedDetailed(upgrade,structuredClone(upgrade))!;
 assert.deepEqual(detailed,{thisRunPublicScores:{returned:1,aboveThreshold:0,atOrBelowThreshold:1,unverified:0},sameVersionFullRechecks:{aboveThreshold:0,atOrBelowThreshold:1,priorActionablePassed:1}});
 const siteRouting=readEditorialRepairRouting(upgrade,canonicalKey,afterCutover.getTime());
 const built=buildEditorialPortfolioReceipt({runId:'offline-v3-regrade',startedAt:new Date(afterCutover.getTime()-1000).toISOString(),completedAt:new Date(afterCutover.getTime()+1000).toISOString(),roster:[{id:'site-example',status:'active'}],observations:[{siteId:'site-example',status:'sampled',capturedAt:upgrade.capturedAt,coverage:siteRouting.coverage,counts:siteRouting.counts,...detailed}]});
 assert.deepEqual(Object.keys(built.sites[0].thisRunPublicScores!).sort(),['aboveThreshold','atOrBelowThreshold','returned','unverified']);
 assert.equal(built.sites[0].sameVersionFullRechecks?.priorActionablePassed,1);
 const readNew=await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:built}}),afterCutover.getTime()+2000);
 assert.equal(readNew.status,'complete');
 const oldShape=structuredClone(built);delete oldShape.sites[0].sameVersionFullRechecks;
 assert.equal((await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:oldShape}}),afterCutover.getTime()+2000)).status,'complete');
 const impossible=structuredClone(built);impossible.sites[0].sameVersionFullRechecks!.priorActionablePassed=2;
 assert.equal((await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:impossible}}),afterCutover.getTime()+2000)).status,'unavailable');
 const altered=structuredClone(upgrade);altered.visits![0].legacyV1!.valueRisk=.9;
 assert.deepEqual(ro.confirmed(upgrade,altered),{returned:1,aboveThreshold:0,atOrBelowThreshold:1,unverified:0});
 const heldSaved=structuredClone(upgrade);heldSaved.queueRouting!.heldScoreKeys=[canonicalKey(url)];heldSaved.queueRouting!.heldInScope=1;
 assert.equal(ro.confirmedDetailed(upgrade,heldSaved)?.sameVersionFullRechecks?.priorActionablePassed,0);
 const manualSaved=structuredClone(upgrade);manualSaved.queueRouting!.manualHoldKeys=[canonicalKey(url)];
 assert.equal(ro.confirmedDetailed(upgrade,manualSaved)?.sameVersionFullRechecks?.priorActionablePassed,0);
 const malformedManualSaved=structuredClone(upgrade);(malformedManualSaved.queueRouting as any).manualHoldKeys='bad';
 assert.equal(ro.confirmedDetailed(upgrade,malformedManualSaved)?.sameVersionFullRechecks?.priorActionablePassed,0);
 const changedObservation=structuredClone(upgrade);changedObservation.visits![0].routingObservation!.lastKnownReleaseAt=Date.parse('2026-12-27T00:00:00.000Z');
 assert.equal(ro.confirmedDetailed(upgrade,changedObservation)?.sameVersionFullRechecks?.priorActionablePassed,0);
 assert.equal(ro.confirmedDetailed(upgrade,changedObservation)?.sameVersionFullRechecks?.atOrBelowThreshold,1);
 const badNative=structuredClone(upgrade);badNative.visits![0].nativeSampleReceipt!.cardinality=2;
 assert.equal(ro.confirmedDetailed(upgrade,badNative)?.sameVersionFullRechecks,undefined);
 const later=new Date(afterCutover.getTime()+31*86400000),nr=fixture(later,()=>markup);
 const sameNew=await nr.run(origin,[url],upgrade,options);assert.equal(nr.requests.length,0);assert.equal(sameNew.reused,1);assert.equal(sameNew.visits![0].legacyV1?.valueRisk,.2);
 const failUpgrade=fixture(afterCutover,()=>markup,true,.25),fo=createPublicScoreObservation(canonicalKey,origin,reusedOld);
 const stillFail=await failUpgrade.run(origin,[url],reusedOld,{...options,onFreshPublicScore:fo.observe});
 assert.deepEqual(fo.confirmedDetailed(stillFail,structuredClone(stillFail))?.sameVersionFullRechecks,{aboveThreshold:1,atOrBelowThreshold:0,priorActionablePassed:0});
 const missed=fixture(afterCutover,()=>markup,true,.15,false),uncertain=await missed.run(origin,[url],reusedOld,options);
 assert.equal(missed.requests.length,1);assert.equal(uncertain.scored,0);assert.equal(uncertain.visits![0].lastNativeAttempt?.samplePolicyVersion,CLEF_SAMPLE_POLICY_V3);
 assert.equal(uncertain.queue[0].valueRisk,.2);
 const again=fixture(later,()=>markup),uncertainAgain=await again.run(origin,[url],uncertain,options);
 assert.equal(again.requests.length,0);assert.equal(uncertainAgain.scored,0);
 const changedEarly=fixture(afterCutover,()=>html(url,body+' A genuine changed public version.'));
 const changedResult=await changedEarly.run(origin,[url],reusedOld,options);
 assert.equal(changedEarly.readUrls.length,1);assert.equal(changedEarly.requests.length,0);assert.equal(changedResult.visits![0].pendingScoreReason,'content_changed');assert.equal(changedResult.queue[0].valueRisk,.2);
 const recentPass=fixture(preCutover,()=>markup,false,.14),passedOld=await recentPass.run(origin,[url],undefined,options);
 const noPassRecheck=fixture(afterCutover,()=>markup);await noPassRecheck.run(origin,[url],passedOld,options);
 assert.equal(noPassRecheck.readUrls.length,0);assert.equal(noPassRecheck.requests.length,0);
 for(const bodyCase of [body.repeat(4),'Concrete short article details, verified conditions and practical decision steps. '.repeat(7)]){
   const htmlCase=html(url,bodyCase.trim());
   const op=fixture(preCutover,()=>htmlCase,false,.2),oldCase=await op.run(origin,[url],undefined,options);
   const np=fixture(afterCutover,()=>htmlCase),observed=await np.run(origin,[url],oldCase,options);
   assert.equal(np.readUrls.length,1);assert.equal(np.requests.length,0);assert.equal(observed.reused,1);assert.equal(observed.visits![0].at,afterCutover.toISOString());
   const nextDay=fixture(new Date(afterCutover.getTime()+86400000),()=>htmlCase);
   await nextDay.run(origin,[url],observed,options);assert.equal(nextDay.readUrls.length,0);assert.equal(nextDay.requests.length,0);
 }
 const heldEarly=fixture(afterCutover,()=>markup);
 await heldEarly.run(origin,[url],reusedOld,{...options,queueRouting:{...options.queueRouting,manuallyHeldKeys:new Set([canonicalKey(url)])}});
 assert.equal(heldEarly.readUrls.length,0);assert.equal(heldEarly.requests.length,0);
 const partialEarly=fixture(afterCutover,()=>markup);
 await partialEarly.run(origin,[url],reusedOld,{...options,queueRouting:{heldLookupComplete:false,releaseLookupComplete:false}});
 assert.equal(partialEarly.readUrls.length,0);assert.equal(partialEarly.requests.length,0);
 const missingPair=structuredClone(reusedOld);missingPair.queue=[];
 const missingEarly=fixture(afterCutover,()=>markup);await missingEarly.run(origin,[url],missingPair,options);
 assert.equal(missingEarly.readUrls.length,0);assert.equal(missingEarly.requests.length,0);

const over=fixture(new Date(now),()=>html(url,'overlong '.repeat(2000)));
const fallback=await over.run(origin,[url],undefined,options);
assert.equal(fallback.scored,1);assert.equal(over.requests[0].samplePolicyVersion,undefined);
assert.equal(fallback.queue[0].samplePolicyVersion,undefined);
const held=fixture(new Date(now),()=>markup);
assert.equal((await held.run(origin,[url],undefined,{...options,blockedKeys:new Set([canonicalKey(url)])})).scored,0);assert.equal(held.requests.length,0);
const manual=fixture(new Date(now),()=>markup);
assert.equal((await manual.run(origin,[url],undefined,{...options,queueRouting:{...options.queueRouting,manuallyHeldKeys:new Set([canonicalKey(url)])}})).scored,0);
assert.equal(manual.readUrls.length,0);assert.equal(manual.requests.length,0);
const remembered=structuredClone(result);remembered.queueRouting!.manualHoldKeys=[canonicalKey(url)];
const rememberedRun=fixture(new Date(now+31*86400000),()=>markup);
assert.equal((await rememberedRun.run(origin,[url],remembered,options)).scored,0);
assert.equal(rememberedRun.readUrls.length,0);assert.equal(rememberedRun.requests.length,0);
// Leaving the complete daily cohort must not stop unrelated legacy eligible URLs.
const otherUrl=origin+'/articles/reader-other/';
const partial=fixture(new Date(now+31*86400000),u=>html(u,body+' independent '+u));
const partialResult=await partial.run(origin,[url,otherUrl],result,{...options,queueRouting:{heldLookupComplete:false,releaseLookupComplete:false}});
assert.equal(partial.requests.length,1);assert.equal(partial.requests[0].samplePolicyVersion,undefined);assert.deepEqual(partial.readUrls,[otherUrl]);
assert.equal(partialResult.scored,1);assert.deepEqual(partialResult.queue.find(q=>q.url===url),result.queue[0]);
assert.deepEqual(partialResult.visits?.find(v=>v.key===canonicalKey(url)),result.visits?.[0]);
const denyLegacy=fixture(new Date(now+31*86400000),u=>html(u,body));
const denied=await denyLegacy.run(origin,[url,otherUrl],result,{...options,queueRouting:{heldLookupComplete:false,releaseLookupComplete:false},reserveFullPolicyStorage:()=>false});
assert.equal(denyLegacy.requests.length,0);assert.deepEqual(denied.queue,result.queue);
// A genuinely ambiguous V3 attempt is just as protected even without an accepted V3 score.
const partialAttempt=fixture(new Date(now+31*86400000),u=>html(u,body+' new '+u));
const keptAttempt=await partialAttempt.run(origin,[url,otherUrl],rejected,{...options,queueRouting:{heldLookupComplete:false,releaseLookupComplete:false}});
assert.equal(partialAttempt.requests.length,1);assert.deepEqual(partialAttempt.readUrls,[otherUrl]);
assert.deepEqual(keptAttempt.visits?.find(v=>v.key===canonicalKey(url)),rejected.visits?.[0]);
const oldDeferred=structuredClone(result);oldDeferred.queue=[];oldDeferred.visits=[];oldDeferred.samplePolicyDeferredCursors={article:canonicalKey(url),unknown:null};
const incompatible=fixture(new Date(now),()=>markup);
const stale=await incompatible.run(origin,[url],oldDeferred,options);
assert.equal(stale.reason,'sample_policy_writer_incompatible');assert.deepEqual(stale.samplePolicyDeferredCursors,oldDeferred.samplePolicyDeferredCursors);
assert.equal(incompatible.readUrls.length,0);assert.equal(incompatible.requests.length,0);
assert.equal(Object.hasOwn(revisited,'samplePolicyDeferrals'),false);
// Raw malformed remembered hold and supplied malformed current sets must never turn into an empty hold list.
for(const malformed of [canonicalKey(url),{[canonicalKey(url)]:true},[canonicalKey(url),'BAD'],[canonicalKey(url),canonicalKey(url)],new Array(1),null]){
 const prior=structuredClone(result);(prior.queueRouting as any).manualHoldKeys=malformed;
 const test=fixture(new Date(now+31*86400000),()=>markup);
 const saved=await test.run(origin,[url],prior,options);
 assert.equal(saved.reason,'sample_policy_snapshot_unverified');assert.deepEqual(saved.queueRouting,prior.queueRouting);
 assert.equal(test.readUrls.length,0);assert.equal(test.requests.length,0);
}
for(const malformed of [canonicalKey(url),{[canonicalKey(url)]:true},new Set(['BAD']),null]){
 const test=fixture(new Date(now),()=>markup);
 assert.equal((await test.run(origin,[url],undefined,{...options,queueRouting:{...options.queueRouting,manuallyHeldKeys:malformed as any}})).reason,'sample_policy_snapshot_unverified');
 assert.equal(test.readUrls.length,0);assert.equal(test.requests.length,0);
}
const omitted=structuredClone(result);delete (omitted.queueRouting as any).manualHoldKeys;
const validLegacy=fixture(new Date(now+31*86400000),u=>html(u,body+' distinct '+u));
const continued=await validLegacy.run(origin,[url,otherUrl],omitted,{...options,queueRouting:{heldLookupComplete:false,releaseLookupComplete:false}});
assert.equal(continued.scored,1);assert.deepEqual(validLegacy.readUrls,[otherUrl]);assert.equal(validLegacy.requests[0].samplePolicyVersion,undefined);
const capacity=fixture(new Date(now),()=>markup);
assert.equal((await capacity.run(origin,[url],undefined,{...options,reserveFullPolicyStorage:()=>false})).scored,0);assert.equal(capacity.requests.length,0);
// Fresh full singletons must charge the actual marked wire shape before calling.
const many=Array.from({length:40},(_,i)=>origin+'/articles/reader-'+i+'/');
const large=fixture(new Date(now),u=>html(u,'Detailed test body '+u+' '+('abcde '.repeat(2300))));
const bounded=await large.run(origin,many,undefined,{...options,limit:64});
assert.ok(large.requests.length>1&&large.requests.length<40);
assert.ok(large.requests.every(r=>r.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3&&r.excerpts.length===1));
assert.ok(large.requests.reduce((n,r)=>n+Buffer.byteLength(JSON.stringify(r)),0)<=500000);
assert.ok(['remaining_input_bytes','input_bytes_cap'].includes(bounded.stopCause??''));
const legacyText=('Original article with specific information and concrete steps for a different audience. '.repeat(28)).trim();
const old=samplePlainBody(legacyText)!,oldRow={url,observedAt:at,excerptSha:sha(old.excerpt),fullSha:old.fullSha,valueRisk:.23,claimRisk:.11};
const source={observedAt:at,excerptSha:oldRow.excerptSha,sourceFullSha:old.fullSha,sourceRevision:'a'.repeat(40)};
const version={siteId:'site-example',taskId:'task-x',canonicalUrl:url,origin,revision:'b'.repeat(40),workerRun:'actual-run'};
const task={id:version.taskId,siteId:version.siteId,repo:'nomuonji/example',targetUrls:[url],status:'in_progress',revision:2,completedAt:null,resultCommitSha:null,gitOperationCheckpoint:null,deliveryHandoff:{state:'none',headSha:null,baseSha:null,prNumber:null,prUrl:null,branch:null,handedOffAt:null},deploymentVerification:{status:'pending',checkedAt:null,deployedCommitSha:null},acceptanceChecks:[],history:[{event:'ready',actor:'worker',at},{event:'worker_claimed',actor:'worker',at,detail:'Claimed execution with ephemeral run actual-run; lease expires later.'}],executionClaim:{actor:'worker',runId:'actual-run',claimedAt:at,expiresAt:new Date(now+600000).toISOString()}};
const input={version,source,normalReviewSource:oldRow,normalPriorAttempts:[],finalHtml:markup,nonSensitive:true,currentTask:task,expectedTaskRevision:2,workerActor:'worker'};
const sample:any=runDraftWorklist('sample',input);
assert.equal(sample.candidateSamplePolicyVersion,CLEF_SAMPLE_POLICY_V3);assert.equal(sample.fullSha,sample.excerptSha);assert.equal(sample.request.samplePolicyVersion,CLEF_SAMPLE_POLICY_V3);
const response=answer(sample.request,.14);
const recordInput={...input,candidateSamplePolicyVersion:sample.candidateSamplePolicyVersion,request:sample.request,response};
const rec:any=runDraftWorklist('record',recordInput);assert.equal(rec.state,'editorial_pass_pending_release');
const disp:any=runDraftWorklist('dispatch',{siteId:version.siteId,active:[oldRow],current:[{...recordInput,state:'awaiting_release',review:rec.review}]});
assert.equal(disp.counts.passedAwaitingRelease,1);
assert.equal((runDraftWorklist('record',{...recordInput,response:{...response,cached:true}}) as any).state,'needs_rewrite_or_review');
assert.equal((runDraftWorklist('record',{...recordInput,response:answer(sample.request,.14,false)}) as any).state,'needs_rewrite_or_review');
assert.equal((runDraftWorklist('sample',{...input,normalReviewSource:{...oldRow,valueRisk:.14}}) as any).state,'needs_rewrite_or_review');
assert.equal((runDraftWorklist('sample',{...input,normalPriorAttempts:[{fullSha:sample.fullSha,excerptSha:sample.excerptSha,request:sample.request,response:answer(sample.request,.21)}]}) as any).state,'needs_rewrite_or_review');
assert.equal((runDraftWorklist('sample',{...input,currentTask:{...task,history:[...task.history,{event:'safety_refused',actor:'worker',at}]}}) as any).state,'needs_rewrite_or_review');
assert.equal((runDraftWorklist('dispatch',{siteId:version.siteId,active:[{...oldRow,fullSha:'c'.repeat(64)}],current:[{...recordInput,state:'awaiting_release',review:rec.review}]}) as any).counts.passedAwaitingRelease,0);
console.log('ordinary full article policy smoke passed (no provider or persistent writes)');
