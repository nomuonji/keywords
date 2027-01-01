import { MAX_ENCODED_PLANNING_DIGEST_BYTES } from '../packages/commands/src/seo-planning-digest-capacity.js';
import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {createEditorialTriage,canonicalKey,publicArticleUrl,articleRoute,finalDraftSample,type EditorialTriage} from '../packages/commands/src/editorial-public-triage.js';
import {CLEF_SAMPLE_POLICY_V1 as V1,CLEF_SAMPLE_POLICY_V2 as V2} from '../packages/commands/src/editorial-sample-policy.js';
import {reviewedPilotEvidence,scheduledReviewedEditorialPilot,validateReviewedPilotProof,isReviewedPilotContext,verifiedEditorialSampleAdmission,type EditorialSampleCohortEntry,type ReviewedPilotContext} from '../packages/commands/src/editorial-sample-policy-cohort.js';
import {readEditorialRepairRouting,CLEF_REPAIR_POLICY,CLEF_REPAIR_RUBRIC} from '../packages/commands/src/editorial-repair-queue.js';
import {field} from '../packages/db/src/firestore.js';
const origin='https://example.antonbase.com',site={id:'test-pilot',repository:'nomuonji/test-pilot',productionUrl:origin};
const urls=['a','b','c'].map(s=>origin+'/blog/'+s+'/'),[a,b,c]=urls;
const utcDay='2027-02-28',now=new Date(utcDay+'T17:24:00.000Z'),captured='2027-02-27T17:24:00.000Z',oldAt='2027-01-04T17:24:00.000Z';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex'),bytes=(s:string)=>Buffer.byteLength(JSON.stringify(s),'utf8')-2;
const html=(u:string,changed=false)=>'<!doctype html><html><head><link rel="canonical" href="'+u+'"></head><body><main><article><h1>'+u.slice(-4)+'</h1><p>'+((changed?'新規資料':'既知資料')+u.slice(-4)+'：日常の判断を具体的に示す根拠と条件。').repeat(110)+'</p></article></main></body></html>';
const targetHtml=html(b,true);
const targetV1=finalDraftSample(b,origin,targetHtml,V1)!,targetV2=finalDraftSample(b,origin,targetHtml,V2)!;
assert.ok(targetV1&&targetV2&&targetV1.fullSha===targetV2.fullSha&&bytes(targetV1.excerpt)<=2500&&bytes(targetV2.excerpt)>2500);
const entry:EditorialSampleCohortEntry={siteId:site.id,repository:site.repository,origin,revision:'pilot-review-1',cutoverAt:'2027-01-01T00:00:00.000Z',phase:'public_only',
 pilot:{version:1,url:b,utcDay,authoritativePublishedAt:'2027-01-02T00:00:00.000Z',preMaterialObservedAt:'2026-12-31T00:00:00.000Z',
 sourcePublishedAt:'2027-01-03T00:00:00.000Z',priorObservedAt:oldAt,priorFullSha:targetV1.fullSha,priorExcerptSha:targetV1.excerptSha,
 prospectiveV2ExcerptSha:targetV2.excerptSha,prospectiveV2EscapedBytes:bytes(targetV2.excerpt),sourcePublicationSha:'a'.repeat(40),previousSourceRevision:'b'.repeat(40),
 authoritativeEvidenceSha:'c'.repeat(64),protectedHistorySha:'d'.repeat(64),historyThroughAt:utcDay+'T16:00:00.000Z',priorAssessedExcerptShas:[targetV1.excerptSha,'e'.repeat(64)]}};
const old=urls.map(u=>finalDraftSample(u,origin,u===b?targetHtml:html(u),V1)!);
const previous:EditorialTriage={status:'sampled',capturedAt:captured,cursor:null,routeCursors:{article:null,unknown:null},inventoryCount:3,attempted:3,scored:3,
 queue:urls.map((url,i)=>({url,observedAt:oldAt,excerptSha:old[i].excerptSha,valueRisk:.22,claimRisk:.1})),
 visits:urls.map((url,i)=>({key:canonicalKey(url),at:oldAt,scoredAt:oldAt,fullSha:old[i].fullSha,excerptSha:old[i].excerptSha,valueRisk:.22,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC,routingObservation:{inventorySeenAt:captured}})),
 queueRouting:{policyVersion:CLEF_REPAIR_POLICY,rubricVersion:CLEF_REPAIR_RUBRIC,capturedAt:captured,inventoryComplete:true,heldLookupComplete:true,releaseLookupComplete:true,heldInScope:0,unscoredInInventory:0,heldScoreKeys:[],manualHoldKeys:[]}};
const scope={heldLookupComplete:true,releaseLookupComplete:true,manuallyHeldKeys:new Set<string>()};
const valid=(url:string,o:string)=>publicArticleUrl(url,o)===url&&articleRoute(url)!=='utility'&&!/\/{2,}/.test(new URL(url).pathname);
function input(state=previous,when=now,overrides:any={}){
 const full={siteId:site.id,repository:site.repository,productionUrl:origin,editorialTriage:state,editorialReviewFeedback:'unchanged'};
 return {site,registeredActive:true,gscRegistered:true,now:when.getTime(),budgetDay:when.toISOString().slice(0,10),previous:state,documentVersion:'2027-02-27T17:24:00Z',
 fullDecodedDoc:full,rawEncodedFields:Object.fromEntries(Object.entries(full).map(([k,v])=>[k,field(v)])),encodedDocBytes:Buffer.byteLength(JSON.stringify({fields:Object.fromEntries(Object.entries(full).map(([k,v])=>[k,field(v)]))})),
 inventoryComplete:true,heldLookupComplete:true,releaseLookupComplete:true,visibleKeys:new Set(urls.map(canonicalKey)),blockedKeys:new Set<string>(),manualHoldKeys:new Set<string>(),keyForUrl:canonicalKey,validArticle:valid,encodeField:field,...overrides};
}
const good=reviewedPilotEvidence(entry,input())!;assert.ok(good?.permitFreshNative);assert.equal(isReviewedPilotContext(good),false);
assert.equal(scheduledReviewedEditorialPilot(input()),null,'default empty config cannot mint production context');
const p=entry.pilot!;
for(const bad of [{...p,url:a+'?x=1'},{...p,utcDay:'2027-02-31'},{...p,authoritativePublishedAt:'2026-12-01T00:00:00.000Z'},
 {...p,sourcePublishedAt:p.preMaterialObservedAt},{...p,historyThroughAt:'2027-02-27T20:00:00.000Z'},{...p,protectedHistorySha:'not-a-hash'},{...p,priorAssessedExcerptShas:[p.priorExcerptSha,p.prospectiveV2ExcerptSha]},
 {...p,priorAssessedExcerptShas:[p.priorExcerptSha,p.priorExcerptSha]},{...p,prospectiveV2EscapedBytes:2500},{...p,priorBodyExtractorVersion:'wrong'}])assert.equal(validateReviewedPilotProof({...entry,pilot:bad},canonicalKey,valid),null);
for(const bad of [{registeredActive:false},{gscRegistered:false},{inventoryComplete:false},{heldLookupComplete:false},{releaseLookupComplete:false},
 {blockedKeys:new Set([canonicalKey(b)])},{manualHoldKeys:new Set([canonicalKey(b)])},{latestReleaseAt:now.getTime()},{documentVersion:undefined},
 {encodedDocBytes:MAX_ENCODED_PLANNING_DIGEST_BYTES},{rawEncodedFields:undefined},{fullDecodedDoc:{siteId:'wrong',editorialTriage:previous}}])assert.equal(reviewedPilotEvidence(entry,input(previous,now,bad))?.permitFreshNative,false);
const huge={...input().fullDecodedDoc,editorialReviewFeedback:'x'.repeat(MAX_ENCODED_PLANNING_DIGEST_BYTES)};
assert.equal(reviewedPilotEvidence(entry,input(previous,now,{fullDecodedDoc:huge}))?.permitFreshNative,false);
assert.equal(reviewedPilotEvidence(entry,input(previous,new Date('2027-03-01T17:24:00.000Z')))?.permitFreshNative,false);
for(const bad of [{...previous,queue:previous.queue.map(q=>q.url===b?{...q,excerptSha:'f'.repeat(64)}:q)},
 {...previous,visits:previous.visits!.map(v=>v.key===canonicalKey(b)?{...v,fullSha:'f'.repeat(64)}:v)},
 {...previous,visits:previous.visits!.map(v=>v.key===canonicalKey(b)?{...v,pendingScoreReason:'content_changed' as const}:v)},
 {...previous,queue:[...previous.queue,previous.queue[1]]},{...previous,queueRouting:{...previous.queueRouting!,manualHoldKeys:['bad']}}])assert.equal(reviewedPilotEvidence(entry,input(bad))?.permitFreshNative,false);
type Opt={cache?:boolean;fail?:boolean;wrongSource?:boolean;wrongCanonical?:boolean;oldRubric?:boolean;limit?:number;context?:ReviewedPilotContext|null;when?:Date;state?:EditorialTriage;forceDefault?:boolean;scopeOverride?:any;docVersion?:string;mutateSecondToken?:()=>void};
async function run(opt:Opt={}){
 const gets:string[]=[],sent:string[][]=[],wire:{request:string;response:string}[]=[],day=(opt.when??now).toISOString().slice(0,10);
 const f=async(u:RequestInfo|URL,init?:RequestInit)=>{
   const url=String(u);
   if(url.startsWith(origin)){gets.push(url);return new Response(url===b&&opt.wrongCanonical?targetHtml.replace('href="'+b+'"','href="'+a+'"'):url===b&&!opt.wrongSource?targetHtml:html(url,url!==b),{headers:{'content-type':'text/html'}});}
   const request=String(init?.body),excerpts=JSON.parse(request).excerpts as string[];sent.push(excerpts);
   const isV2=excerpts.some(s=>bytes(s)>2500);
   if(isV2&&opt.fail)return Response.json({reason:'FREE_LIMIT_OR_RATE_LIMIT'},{status:429});
   const tokens=1500,cached=isV2&&!!opt.cache;
   const response=JSON.stringify({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:opt.oldRubric&&!isV2?'old-rubric':'reader-value-v3',
     cached,inputTokens:cached?0:tokens,estimatedNeurons:cached?0:tokens*3455/1000000,results:excerpts.map(()=>({valueRisk:.14,claimRisk:.1}))});
   wire.push({request,response});return new Response(response,{headers:{'Content-Type':'application/json'}});
 };
 const context=opt.context??good;
 let tokens=0;
 const runner=createEditorialTriage({freeOnly:'confirmed-free',budgetDay:day,tokenProvider:async()=> {if(++tokens===2)opt.mutateSecondToken?.();return 'fixture-only';}},f as typeof fetch,()=>opt.when??now,
   opt.forceDefault?undefined:{mode:'offline-target-pilot',context});
 const result=await runner(origin,urls,opt.state??previous,{queueRouting:{...scope,...opt.scopeOverride},complete:true,limit:opt.limit??3,reviewedPilotDocumentVersion:opt.docVersion??'2027-02-27T17:24:00Z'});
 return {gets,sent,wire,result,runner};
}
const one=await run();
assert.deepEqual(one.gets,urls);
assert.deepEqual(one.sent.map(g=>g.map(bytes).map(n=>n>2500)),[[false],[true],[false]]);
const w=one.result.samplePolicyAdmission!;
assert.ok(w&&w.url===b&&w.fullSha===p.priorFullSha&&w.excerptSha===p.prospectiveV2ExcerptSha);
assert.equal(w.native.requestSha,sha(one.wire[1].request));assert.equal(w.native.responseSha,sha(one.wire[1].response));
assert.equal(w.native.cardinality,1);assert.equal(w.native.ordinal,0);assert.equal(w.native.cached,false);
assert.deepEqual(one.result.visits!.find(v=>v.key===canonicalKey(b))?.nativeSampleReceipt,w.native);
assert.ok(verifiedEditorialSampleAdmission(entry,one.result,w,canonicalKey,valid,now.getTime()));
assert.deepEqual(one.result.queue.map(q=>[q.url,q.samplePolicyVersion]).sort(),[[a,undefined],[b,V2],[c,undefined]]);
assert.equal(one.result.visits!.find(v=>v.key===canonicalKey(b))?.legacyV1?.excerptSha,p.priorExcerptSha);
assert.equal(one.result.scored,3);
const routing=readEditorialRepairRouting(one.result,canonicalKey,now.getTime());assert.deepEqual(routing.samplePolicyBreakdown,{v1Actionable:0,v1Pass:2,v2Actionable:0,v2Pass:1,migrationPending:2});
for(const opt of [{wrongSource:true},{wrongCanonical:true},{oldRubric:true},{context:reviewedPilotEvidence(entry,input(previous,now,{encodedDocBytes:MAX_ENCODED_PLANNING_DIGEST_BYTES}))!},{context:reviewedPilotEvidence(entry,input(previous,now,{heldLookupComplete:false}))!}]){
 const r=await run(opt);assert.ok(r.sent.flat().every(s=>bytes(s)<=2500));assert.equal(r.result.samplePolicyAdmission,undefined);assert.equal(r.result.queue.find(q=>q.url===b)?.observedAt,oldAt);assert.ok(r.gets.includes(a)&&r.gets.includes(c),'other V1 rows continue');
}
const changed=await run({wrongSource:true});assert.equal(changed.result.visits!.find(v=>v.key===canonicalKey(b))?.at,oldAt);assert.equal(changed.result.visits!.find(v=>v.key===canonicalKey(b))?.pendingScoreReason,'content_changed');
const wrongCanonical=await run({wrongCanonical:true});assert.equal(wrongCanonical.result.visits!.find(v=>v.key===canonicalKey(b))?.at,oldAt);assert.equal(wrongCanonical.result.visits!.find(v=>v.key===canonicalKey(b))?.pendingScoreReason,'render_unavailable');
const duplicate=structuredClone(previous);duplicate.queue[0].excerptSha=p.prospectiveV2ExcerptSha;duplicate.visits![0].excerptSha=p.prospectiveV2ExcerptSha;
const dup=await run({state:duplicate,context:reviewedPilotEvidence(entry,input(duplicate))!});assert.ok(dup.sent.flat().every(s=>bytes(s)<=2500));assert.equal(dup.result.samplePolicyAdmission,undefined);
for(const opt of [{cache:true},{fail:true}]){
 const r=await run(opt);assert.equal(r.sent.filter(g=>g.some(s=>bytes(s)>2500)).length,1);assert.equal(r.result.samplePolicyAdmission,undefined);
 const v=r.result.visits!.find(v=>v.key===canonicalKey(b))!;assert.equal(v.lastNativeAttempt?.excerptSha,p.prospectiveV2ExcerptSha);assert.equal(v.lastNativeAttempt?.outcome,opt.cache?'cached_unknown':'uncertain');
 assert.deepEqual(r.result.queue.find(q=>q.url===c),previous.queue.find(q=>q.url===c),'unsent suffix score untouched');
 const tomorrow=new Date('2027-03-01T17:24:00Z'),next=await run({state:r.result,when:tomorrow,context:reviewedPilotEvidence(entry,input(r.result,tomorrow))!});
 assert.ok(next.sent.flat().every(s=>bytes(s)<=2500));assert.equal(next.gets.includes(b),false);assert.equal(next.result.visits!.find(x=>x.key===canonicalKey(b))?.lastNativeAttempt?.excerptSha,p.prospectiveV2ExcerptSha);
}
const later=new Date('2027-03-01T17:24:00Z'),after=await run({state:one.result,when:later,context:reviewedPilotEvidence(entry,input(one.result,later))!});
assert.equal(after.gets.includes(b),false);assert.deepEqual(after.result.samplePolicyAdmission,one.result.samplePolicyAdmission);
assert.equal(after.result.queue.find(q=>q.url===b)?.samplePolicyVersion,V2);
const noForce=await run({limit:1});assert.deepEqual(noForce.gets,[a]);assert.equal(noForce.result.samplePolicyAdmission,undefined);assert.ok(!Object.hasOwn(noForce.result,'samplePolicyDeferredCursors'));
const changedPrior=structuredClone(previous);changedPrior.visits![1].excerptSha='9'.repeat(64);const stalePrior=await run({state:changedPrior,context:good});assert.ok(stalePrior.sent.flat().every(s=>bytes(s)<=2500));assert.equal(stalePrior.gets.length,0);assert.equal(stalePrior.result.reason,'sample_policy_snapshot_unverified');
for(const opt of [{scopeOverride:{heldLookupComplete:false}},{scopeOverride:{releaseLookupComplete:false}},{scopeOverride:{manuallyHeldKeys:new Set([canonicalKey(b)])}}]) {
 const stale=await run({...opt,context:good});assert.ok(stale.sent.flat().every(s=>bytes(s)<=2500));assert.equal(stale.gets.includes(b),false);assert.ok(stale.gets.includes(a)&&stale.gets.includes(c));
}
const staleDoc=await run({docVersion:'wrong-doc-version',context:good});assert.equal(staleDoc.gets.length,0);assert.equal(staleDoc.result.reason,'sample_policy_snapshot_unverified');
const stateDuring=structuredClone(previous),ctxDuring=reviewedPilotEvidence(entry,input(stateDuring))!;
const altered=await run({state:stateDuring,context:ctxDuring,mutateSecondToken:()=>{stateDuring.visits![1].excerptSha='8'.repeat(64)}});
assert.ok(altered.sent.flat().every(s=>bytes(s)<=2500));assert.equal(altered.result.samplePolicyAdmission,undefined);assert.equal(altered.result.reason,'sample_policy_snapshot_unverified');
const oldOnly=await run({forceDefault:true});assert.ok(oldOnly.sent.flat().every(s=>bytes(s)<=2500));assert.ok(!Object.hasOwn(oldOnly.result,'samplePolicyAdmission')&&!Object.hasOwn(oldOnly.result,'samplePolicyDeferredCursors'));
await assert.rejects(()=>oldOnly.runner(origin,urls,previous,{queueRouting:scope,complete:true,reviewedPilot:good}),/inactive_sample_policy/);
console.log('Reviewed target pilot: default empty, exact source/history/scope/capacity; mixed ordinary V1, one V2 proof/failed/cache/no-send/future protection PASS');
