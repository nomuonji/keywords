import assert from 'node:assert/strict';
import { runDraftWorklist } from './editorial-draft-worklist-cli.js';
import { replayArchivedOrdinaryUnmet, currentEditingSample, draftNativeRequest, editingWorkReceipt } from '../packages/commands/src/editorial-draft-worklist.js';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { generateKeyPairSync, sign } from 'node:crypto';
import { field, value } from '../packages/db/src/firestore.js';
import { canonicalKey, createEditorialTriage, finalDraftSample, type EditorialTriage } from '../packages/commands/src/editorial-public-triage.js';
import { prepareEditorialQueueEvidence, readEditorialRepairRouting } from '../packages/commands/src/editorial-repair-queue.js';
import { CLEF_SAMPLE_POLICY_V1 as V1, CLEF_SAMPLE_POLICY_V3 as V3 } from '../packages/commands/src/editorial-sample-policy.js';
import { PUBLIC_CLEF_RECEIPT_VERSION, PUBLIC_CLEF_RECEIPT_ISSUER, PUBLIC_CLEF_MODEL, PUBLIC_CLEF_RUBRIC, PUBLIC_CLEF_KEYS_ENV,
 parsePublicClefKeys, signedPublicCanonicalJson as canonical, signedPublicSha as hash, signedProviderPayload, verifySignedPublicClefReceipt,
 scopeUrl, signedReceiptMatchesCurrentSample,signedOrdinaryRequest,signedOrdinaryNativeProjection, signedObservationReusable, signedHistoricalIdentity, type PublicClefReceiptPayload, type SignedPublicClefReceipt } from '../packages/commands/src/editorial-signed-public-observation.js';
import { LEGACY_OWNER_KIND,LEGACY_KOKENIWA_READING_PROFILE,legacyOwnerRecord,legacyOwnerObservations,type LegacyOwnerRecord } from '../packages/commands/src/editorial-legacy-public-observation.js';
import { legacyKokeniwaReadingBodySha } from '../packages/commands/src/editorial-public-canonical.js';
import { createSignedPublicObservationsWriter } from '../packages/commands/src/seo-editorial-signed-observations-save.js';
import { describePlanningDigestCapacity, encodedPlanningDigestBytes, fitEncodedPlanningDigestPages, fitPreferredPlanningDigestPages, MAX_ENCODED_PLANNING_DIGEST_BYTES } from '../packages/commands/src/seo-planning-digest-capacity.js';

// The deployed Vercel function compiles source-relative .js imports; a TS
// workspace package export previously crashed before the MCP handler ran.
const writerSource=readFileSync(new URL('../packages/commands/src/seo-editorial-signed-observations-save.ts',import.meta.url),'utf8');
assert.match(writerSource,/from '\.\.\/\.\.\/research\/src\/sitemap\.js'/);
assert.doesNotMatch(writerSource,/from '@keywords\/research\/sitemap'/);

const {privateKey,publicKey}=generateKeyPairSync('ed25519'),keyBytes=publicKey.export({format:'der',type:'spki'}),keyId=hash(keyBytes);
const keySpec=JSON.stringify({[keyId]:keyBytes.toString('base64')}),keys=parsePublicClefKeys(keySpec)!;
const now=Date.parse('2027-01-01T10:00:00.000Z'),capture='2026-12-31T00:00:00.000Z';
const iso=(ms:number)=>new Date(ms).toISOString(),site={id:'fixture-site',repository:'owner/repo',productionUrl:'https://fixture.antonbase.com/',status:'active'};
const origin=new URL(site.productionUrl).origin,urls=['/blog/first/','/blog/second/','/blog/third/'].map(x=>origin+x);
const text=(u:string,variant:string)=>Array.from({length:14},(_,i)=>'Article '+u.split('/').at(-2)+' '+variant+' section '+i+': compare the local installation choices, determine the dimensions, inspect the connection and confirm the remaining material.').join(' ');
const html=(u:string,variant:string)=>'<!DOCTYPE html><html><head><link rel="canonical" href="'+u+'"></head><body><article><h1>Reader guide</h1><p>'+text(u,variant)+'</p></article></body></html>';
const unscored=origin+'/blog/unscored/';
const bodies=new Map([...urls,unscored].map(u=>[u,html(u,'changed')]));
function payload(u:string,policy:typeof V1|typeof V3=V3,valueRisk=.14,scope=site,extractor:string|null=null,inputTokens=200):PublicClefReceiptPayload{
 const s=finalDraftSample(u,new URL(scope.productionUrl).origin,bodies.get(u)!,policy)!;assert.ok(s);
 const id={version:PUBLIC_CLEF_RECEIPT_VERSION,issuer:PUBLIC_CLEF_RECEIPT_ISSUER,model:PUBLIC_CLEF_MODEL,rubricVersion:PUBLIC_CLEF_RUBRIC,
  samplePolicyVersion:policy,siteId:scope.id,repository:scope.repository,canonicalUrl:u,fullSha:s.fullSha,excerptSha:s.excerptSha,bodyExtractorVersion:extractor};
 const estimatedNeurons=inputTokens*3455/1_000_000,claimRisk=.1;
 const req={nonSensitive:true,excerpts:[s.excerpt],...(policy===V3?{samplePolicyVersion:V3}:{})};
 const res={mode:'advisory',model:PUBLIC_CLEF_MODEL,advisoryOnly:true,cached:false,inputTokens,estimatedNeurons,check:'editorial_quality_check',rubricVersion:PUBLIC_CLEF_RUBRIC,primaryRisk:'valueRisk',...(policy===V3?{samplePolicyVersion:V3}:{}),results:[{valueRisk,claimRisk}]};
 return {...id,receiptId:hash(canonical(id)),scoredAt:iso(now-60000),cached:false,inputTokens,estimatedNeurons,valueRisk,claimRisk,
  standardRequestSha:hash(JSON.stringify(req)),standardResponseSha:hash(JSON.stringify(res)),providerRequestSha:hash(JSON.stringify(signedProviderPayload([s.excerpt]))),
  providerResponseJsonSha:hash('provider response fixture'),portalArgumentsSha:hash('portal arguments fixture')};
}
function signed(p:PublicClefReceiptPayload):SignedPublicClefReceipt{return {payload:p,keyId,signature:sign(null,Buffer.from(canonical(p)),privateKey).toString('base64url')};}
const a=signed(payload(urls[0])),b=signed(payload(urls[1],V1,.18)),c=signed(payload(urls[2]));
for(const r of [a,b,c]){
 assert.ok(verifySignedPublicClefReceipt(r,keys,now));
 const p=r.payload,s=finalDraftSample(p.canonicalUrl,origin,bodies.get(p.canonicalUrl)!,p.samplePolicyVersion);
 assert.ok(signedReceiptMatchesCurrentSample(r,p,s));
 assert.equal(signedReceiptMatchesCurrentSample(r,p,finalDraftSample(p.canonicalUrl,origin,html(p.canonicalUrl,'other content'),p.samplePolicyVersion)),false);
 assert.equal(verifySignedPublicClefReceipt({...r,payload:{...p,valueRisk:.01}},keys,now),null);
 assert.equal(verifySignedPublicClefReceipt(signed({...p,scoredAt:iso(now-31*86400000)}),keys,now),null);
 assert.equal(signedReceiptMatchesCurrentSample(signed({...p,providerRequestSha:hash('other wire')}),p,s),false);
}
const oldScores=urls.map(u=>{
 const s=finalDraftSample(u,origin,html(u,'before'),V1)!;assert.ok(s);
 return {q:{url:u,observedAt:capture,excerptSha:s.excerptSha,valueRisk:.5,claimRisk:.1},v:{key:canonicalKey(u),at:capture,scoredAt:capture,scoreRubricVersion:PUBLIC_CLEF_RUBRIC,fullSha:s.fullSha,excerptSha:s.excerptSha,valueRisk:.5,claimRisk:.1}};
});
const scopeFlags={heldLookupComplete:true,releaseLookupComplete:true};
const old=prepareEditorialQueueEvidence({status:'sampled',capturedAt:capture,cursor:null,inventoryCount:3,attempted:3,scored:3,queue:oldScores.map(r=>r.q),visits:oldScores.map(r=>r.v)},new Set(urls.map(canonicalKey)),new Set(),undefined,scopeFlags,true,canonicalKey);
let counts={site:0,get:0,save:0,http:0,native:0,inventory:0},configured=true,failCas=false,inventoryComplete=false,clockNow=now;
const expectedName='projects/test/databases/(default)/documents/seoPlanningDigests/'+site.id;
const makeDoc=(t:any,updateTime:string)=>({name:expectedName,updateTime,fields:{siteId:field(site.id),repository:field(site.repository),productionUrl:field(site.productionUrl),editorialTriage:field(t)}});
let doc=makeDoc(old,capture),fetchVariant:'ok'|'redirect'|'noindex'='ok';
const fetcher:typeof fetch=async(input)=>{
 const u=String(input);
 if(!bodies.has(u)){counts.native++;throw Error('unexpected native request');}
 counts.http++;
 const r=new Response(bodies.get(u),{status:200,headers:{'content-type':'text/html; charset=utf-8',...(fetchVariant==='noindex'?{'x-robots-tag':'googlebot: noindex'}:{})}});
 Object.defineProperty(r,'url',{value:fetchVariant==='redirect'?u+'redirect':u});return r;
};
const write=createSignedPublicObservationsWriter({keys:()=>configured?keys:null,site:async()=>{counts.site++;return site;},get:async()=>{counts.get++;return structuredClone(doc);},
 save:async(_id,t,ut)=>{counts.save++;assert.equal(ut,doc.updateTime);if(failCas)throw Error('stale CAS');doc=makeDoc(t,iso(now+counts.save));return structuredClone(doc);},
 expectedName:()=>expectedName,fetcher,clock:()=>clockNow,inventory:async()=>{counts.inventory++;return {complete:inventoryComplete,rejectedUrls:0,urls:[...urls,unscored]};}});
const priorEnv=process.env[PUBLIC_CLEF_KEYS_ENV];process.env[PUBLIC_CLEF_KEYS_ENV]=keySpec;
try{
 // New long V3 receipt/actual request binding; raw historical short receipt
 // validator stays at its old 24576 limit, current long sample rejects >12000.
 const longUrl=origin+'/blog/long-fixture/',longBody='日本語の実用例。'.repeat(1500);
 bodies.set(longUrl,'<!DOCTYPE html><html><head><link rel="canonical" href="'+longUrl+'"></head><body><article><h1>Reader guide</h1><p>'+longBody+'</p></article></body></html>');
 const longSample=finalDraftSample(longUrl,origin,bodies.get(longUrl)!,V3)!;assert.ok(longSample);
 const scope={siteId:site.id,repository:site.repository,canonicalUrl:longUrl,bodyExtractorVersion:null};
 const request=signedOrdinaryRequest(scope,longSample,V3)!;assert.ok(Buffer.byteLength(JSON.stringify(request))>16000);assert.equal(request.excerpts[0],longSample.excerpt);
 for(const n of [12000,12001]){
  const p={...payload(longUrl,V3,.14,site,null,n),portalArgumentsSha:hash(JSON.stringify(request))},r=signed(p);
  const response={mode:'advisory',model:PUBLIC_CLEF_MODEL,advisoryOnly:true,cached:false,inputTokens:p.inputTokens,estimatedNeurons:p.estimatedNeurons,check:'editorial_quality_check',rubricVersion:PUBLIC_CLEF_RUBRIC,primaryRisk:'valueRisk',samplePolicyVersion:V3,results:[{valueRisk:p.valueRisk,claimRisk:p.claimRisk}],publicReceipt:r};
  assert.ok(verifySignedPublicClefReceipt(r,keys,now));
  assert.equal(signedReceiptMatchesCurrentSample(r,scope,longSample),n===12000);
  assert.equal(!!signedOrdinaryNativeProjection(request,response,scope,longSample,V3,[{from:now-120000,to:now+1}],now),n===12000);
 }
 bodies.delete(longUrl);
 // Capacity regression: the old decoded-size guard can admit a document
 // whose encoded fields exceed the hard internal capacity. Keep *every* original editorial,
 // ownership and raw field, shortening only the existing selected-page tail.
 const analyticsPolicy={purpose:'article_driven_issue_planning',overwriteLatestOnly:true,durableAnalyticsRecord:'one_site_digest_only',durableUrlAnalytics:false,maxPages:60};
 const pageRows=Array.from({length:60},(_,i)=>({pageId:'analytics-'+i,url:origin+'/blog/analytics-'+i+'/',title:'選定記事 '+i,source:'sitemap',current7:null,previous7:null,current28:{clicks:i,impressions:500,ctr:.03,averagePosition:14},previous28:null,trailing90:null,organicGa4:{current7:null,current28:{organicSessions:3,organicActiveUsers:2,organicEngagement:null,organicViews:4},trailing90:null},topQueries28:[{query:'比較の検索語 '+i,clicks:1,impressions:1,ctr:1,averagePosition:4}],topQueries90:[],notObservedInComplete90dGsc:false}));
 const makeCapacityDoc=(n:number,encodedTarget:number)=>{
  const d=makeDoc(old,capture);
  const fields={...d.fields,pages:field(pageRows.slice(0,n)),selectedCount:field(n),policy:field(analyticsPolicy),
   editorialReviewFeedback:field({immutable:'',refusal:'retain prior state',owner:'other scoped owner'}),historicalMarker:field({source:'preserve'})};
  const feedback={immutable:'x'.repeat(encodedTarget-encodedPlanningDigestBytes(fields)),refusal:'retain prior state',owner:'other scoped owner'};
  fields.editorialReviewFeedback=field(feedback);
  return {...d,fields};
 };
 const decodedBytes=(fields:Record<string,unknown>)=>Buffer.byteLength(JSON.stringify(Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,value(v)]))),'utf8');
 let capacityDoc=makeCapacityDoc(60,MAX_ENCODED_PLANNING_DIGEST_BYTES+500),capacityCounts={get:0,save:0,http:0},capacityBadReadback=false;
 const capacityWriter=createSignedPublicObservationsWriter({keys:()=>keys,site:async()=>site,get:async()=>{capacityCounts.get++;return structuredClone(capacityDoc);},
  save:async(_id,t,ut,analyticsPatch)=>{
   capacityCounts.save++;assert.equal(ut,capacityDoc.updateTime);
   capacityDoc={...capacityDoc,updateTime:iso(now+capacityCounts.save),fields:{...capacityDoc.fields,editorialTriage:field(t),...analyticsPatch} as typeof capacityDoc.fields};
   if(capacityBadReadback)return {...capacityDoc,fields:{...capacityDoc.fields,selectedCount:field(999)}};
   return structuredClone(capacityDoc);
  },expectedName:()=>expectedName,clock:()=>now,inventory:async()=>{throw Error('unexpected sitemap read');},fetcher:async(u)=>{capacityCounts.http++;assert.equal(String(u),urls[0]);const r=new Response(bodies.get(String(u)),{headers:{'content-type':'text/html'}});Object.defineProperty(r,'url',{value:String(u)});return r;}});
 const inputFields=structuredClone(capacityDoc.fields);
 assert.ok(decodedBytes(inputFields)<MAX_ENCODED_PLANNING_DIGEST_BYTES);
 assert.equal(encodedPlanningDigestBytes(inputFields),MAX_ENCODED_PLANNING_DIGEST_BYTES+500);
 const directFit=fitEncodedPlanningDigestPages(inputFields);assert.ok(directFit?.analyticsPatch);
 const diagnostic=describePlanningDigestCapacity(inputFields);
 assert.equal(diagnostic.encodedBytes,MAX_ENCODED_PLANNING_DIGEST_BYTES+500);assert.equal(diagnostic.limitBytes,600000);assert.equal(diagnostic.pageCount,60);
 assert.equal(diagnostic.knownAnalyticsShape,true);assert.equal(diagnostic.unknownPageRows,0);
 assert.equal(diagnostic.selectedCountMatches,true);assert.equal(diagnostic.knownPolicy,true);
 assert.equal(diagnostic.floorEncodedBytes,encodedPlanningDigestBytes({...inputFields,pages:field(pageRows.slice(0,10)),selectedCount:field(10)}));
 assert.equal(Object.values(diagnostic.buckets).reduce((a,b)=>a+b,0),diagnostic.encodedBytes);
 assert.ok(diagnostic.buckets.queueBytes>0&&diagnostic.buckets.visitsBytes>0);
 assert.doesNotMatch(JSON.stringify(diagnostic),/retain prior state|owner scoped|fixture.antonbase|editorialReviewFeedback|historicalMarker/);
 assert.equal(diagnostic.buckets.signedOverlayBytes,0);
 const restEmpty=structuredClone(inputFields);
 restEmpty.pages.arrayValue.values.at(-1).mapValue.fields.topQueries90={arrayValue:{}};
 restEmpty.pages.arrayValue.values.at(-1).mapValue.fields.current7={nullValue:'NULL_VALUE'};
 assert.ok(fitEncodedPlanningDigestPages(restEmpty)?.analyticsPatch,'ordinary REST empty arrays/nulls stay eligible');
 assert.equal(encodedPlanningDigestBytes(inputFields),MAX_ENCODED_PLANNING_DIGEST_BYTES+500,'pure helper must not mutate existing raw fields');
 const compactResult=await capacityWriter({siteId:site.id,receipts:[a]});
 assert.equal(compactResult.synced,1);assert.deepEqual(capacityCounts,{get:1,save:1,http:1});
 const compactCount=value(capacityDoc.fields.selectedCount);
 assert.ok(compactCount>=10&&compactCount<60);
 assert.deepEqual(value(capacityDoc.fields.pages),pageRows.slice(0,compactCount));
 assert.ok(encodedPlanningDigestBytes(capacityDoc.fields)<=MAX_ENCODED_PLANNING_DIGEST_BYTES);
 const newRaw=value(capacityDoc.fields.editorialTriage),{signedPublicScope:_scope,signedPublicObservations:observations,...preservedTriage}=newRaw;
 assert.deepEqual(preservedTriage,old);assert.deepEqual(observations[0].receipt,a);
 for(const [k,v] of Object.entries(inputFields))if(!['pages','selectedCount','editorialTriage'].includes(k))assert.deepEqual((capacityDoc.fields as Record<string,unknown>)[k],v);
 assert.equal((await capacityWriter({siteId:site.id,receipts:[a]})).results[0]?.status,'already_synced');
 assert.equal(capacityCounts.save,1);
 // If the 10-page floor cannot fit or the analytics contract is malformed,
 // fail *before* the single CAS. Never use historical rows as a size budget.
 capacityDoc=makeCapacityDoc(10,MAX_ENCODED_PLANNING_DIGEST_BYTES-5);
 const floor=structuredClone(capacityDoc);
 await assert.rejects(capacityWriter({siteId:site.id,receipts:[a]}),/capacity; no write/);assert.deepEqual(capacityDoc,floor);assert.equal(capacityCounts.save,1);
 capacityDoc=makeCapacityDoc(60,MAX_ENCODED_PLANNING_DIGEST_BYTES+500);
 capacityDoc.fields.selectedCount=field(59);
 const malformedCapacity=structuredClone(capacityDoc);
 await assert.rejects(capacityWriter({siteId:site.id,receipts:[a]}),/capacity; no write/);assert.deepEqual(capacityDoc,malformedCapacity);assert.equal(capacityCounts.save,1);
 // Never trim a row that contains an unknown field or an unrecognized
 // nested payload. Both the retained and tail rows must be ordinary analytics.
 for(const [index,foreign] of [[59,{...pageRows[59],unrecognizedEvidence:{keep:'owner refusal'}}],[0,{...pageRows[0],topQueries28:[{...pageRows[0].topQueries28[0],foreignReceipt:'do not delete'}]}]] as const){
  capacityDoc=makeCapacityDoc(60,MAX_ENCODED_PLANNING_DIGEST_BYTES+500);
  const rows=value(capacityDoc.fields.pages);rows[index]=foreign;capacityDoc.fields.pages=field(rows);
  const unknown=structuredClone(capacityDoc);
  const malformed=describePlanningDigestCapacity(capacityDoc.fields);
  assert.equal(malformed.knownAnalyticsShape,false);assert.equal(malformed.unknownPageRows,1);assert.equal(malformed.floorEncodedBytes,null);
  assert.equal(fitEncodedPlanningDigestPages(capacityDoc.fields),null);
  await assert.rejects(capacityWriter({siteId:site.id,receipts:[a]}),/capacity; no write/);
  assert.deepEqual(capacityDoc,unknown);assert.equal(capacityCounts.save,1);
 }
 // A compaction readback mismatch is an uncertain CAS; no internal replay.
 capacityDoc=makeCapacityDoc(60,MAX_ENCODED_PLANNING_DIGEST_BYTES+500);capacityBadReadback=true;
 await assert.rejects(capacityWriter({siteId:site.id,receipts:[a]}),/CAS response uncertain/);assert.equal(capacityCounts.save,2);
 console.log('signed digest encoded capacity regression passed: decoded='+decodedBytes(inputFields)+'B encoded='+encodedPlanningDigestBytes(inputFields)+'B, kept '+compactCount+'/60 selected pages; raw evidence exact; 10-floor/malformed no write');
 // Real Book Discovery measurement was 538421 encoded, floor 531163.
 // Reproduce its scale (541 KB), not a larger storage or native score budget.
 capacityBadReadback=false;capacityDoc=makeCapacityDoc(21,541000);
 const bookLike=structuredClone(capacityDoc.fields),bookBefore=capacityCounts.save;
 assert.equal(encodedPlanningDigestBytes(bookLike),541000);
 assert.equal(fitEncodedPlanningDigestPages(bookLike,500000),null);
 assert.deepEqual(fitEncodedPlanningDigestPages(bookLike),{});
 const preferred=fitPreferredPlanningDigestPages(bookLike);
 assert.ok(preferred?.analyticsPatch);
 assert.equal(value(preferred.analyticsPatch.selectedCount),10,'routine analytics may not grow simply because immutable evidence needs more headroom');
 const unknownBetweenLimits=structuredClone(bookLike);
 const unknownPages=value(unknownBetweenLimits.pages);unknownPages[20]={...unknownPages[20],foreignEvidence:'not analytics'};
 unknownBetweenLimits.pages=field(unknownPages);
 assert.ok(encodedPlanningDigestBytes(unknownBetweenLimits)>500000&&encodedPlanningDigestBytes(unknownBetweenLimits)<MAX_ENCODED_PLANNING_DIGEST_BYTES);
 assert.equal(fitPreferredPlanningDigestPages(unknownBetweenLimits),null,'refresh must not fall back for an unknown selection');
 assert.deepEqual(fitEncodedPlanningDigestPages(unknownBetweenLimits),{},'signed writer may preserve existing raw without any page compaction within the hard cap');
 const bookSynced=await capacityWriter({siteId:site.id,receipts:[a]});
 assert.equal(bookSynced.synced,1);assert.equal(capacityCounts.save,bookBefore+1);
 assert.ok(encodedPlanningDigestBytes(capacityDoc.fields)<MAX_ENCODED_PLANNING_DIGEST_BYTES);
 for(const [k,v] of Object.entries(bookLike))if(k!=='editorialTriage')assert.deepEqual((capacityDoc.fields as Record<string,unknown>)[k],v);
 const {signedPublicScope:_bookScope,signedPublicObservations:bookOverlay,...bookTriage}=value(capacityDoc.fields.editorialTriage);
 assert.deepEqual(bookTriage,old);assert.deepEqual(bookOverlay[0].receipt,a);
 console.log('541 KB signed digest fits 600 KB internal cap with all original fields and receipt retained; routine refresh still trims to its floor');
 configured=false;await assert.rejects(write({siteId:site.id,receipts:[a]}),/verification key/);assert.equal(counts.get,0);configured=true;
 await assert.rejects(write({siteId:site.id,receipts:[a,a]}),/Duplicate URL/);assert.equal(counts.get,0);
 const r=await write({siteId:site.id,receipts:[a,b]});
 assert.equal(r.synced,2);assert.deepEqual(counts,{site:1,get:1,save:1,http:2,native:0,inventory:0});
 const ov=value(doc.fields.editorialTriage) as EditorialTriage;
 assert.equal(ov.capturedAt,capture);assert.deepEqual(ov.queue,old.queue);assert.deepEqual(ov.visits,old.visits);
 const route=readEditorialRepairRouting(ov,canonicalKey,now);
 const stored=ov.signedPublicObservations!.find(o=>o.receipt.payload.canonicalUrl===urls[0])!;
 assert.ok(signedObservationReusable(stored,ov.queue[0],ov.visits![0],now+3*86400000));
 assert.equal(signedObservationReusable(stored,ov.queue[0],ov.visits![0],now+31*86400000),false);
 assert.equal(signedObservationReusable(stored,ov.queue[0],{...ov.visits![0],at:iso(now+1)},now+30000),false);
 assert.equal(signedObservationReusable(stored,ov.queue[0],{...ov.visits![0],excerptSha:hash('mismatch')},now+30000),false);
 assert.equal(signedObservationReusable(stored,undefined,ov.visits![0],now),false);
 const pendingChanged=structuredClone(ov);const changedVisit=pendingChanged.visits!.find(v=>v.key===canonicalKey(urls[0]))!;
 changedVisit.pendingScoreReason='content_changed';changedVisit.unavailable=true; // same old timestamp deliberately retained
 assert.equal(signedObservationReusable(stored,ov.queue[0],changedVisit,now+30000),false);
 assert.equal(readEditorialRepairRouting(pendingChanged,canonicalKey,now).counts?.clefPassCurrent,0);
 assert.deepEqual(route.counts,{actionable:2,recheck:0,clefPassCurrent:1,held:0});
 assert.equal(route.coverage,'partial');assert.equal(route.signedPublicCurrent?.observed,2);
 const duplicate=await write({siteId:site.id,receipts:[a,b]});assert.deepEqual(duplicate.results.map(x=>x?.status),['already_synced','already_synced']);
 assert.equal(counts.save,1);assert.equal(counts.http,2);
 const forged=structuredClone(ov);forged.signedPublicObservations![0].receipt.payload.valueRisk=.01;
 assert.ok(readEditorialRepairRouting(forged,canonicalKey,now).counts!.recheck>=2);
 const stale=readEditorialRepairRouting(ov,canonicalKey,now+2*86400000);
 assert.equal(stale.counts?.clefPassCurrent,0);assert.equal(stale.evidenceCoverage?.inventoryComplete,false);
 const held=structuredClone(ov);held.queueRouting!.heldScoreKeys=[canonicalKey(urls[0])];held.queueRouting!.heldInScope=1;
 assert.equal(readEditorialRepairRouting(held,canonicalKey,now).counts?.clefPassCurrent,0);
 fetchVariant='noindex';assert.equal((await write({siteId:site.id,receipts:[c]})).results[0]?.status,'held');
 fetchVariant='redirect';assert.equal((await write({siteId:site.id,receipts:[c]})).results[0]?.status,'held');
 fetchVariant='ok';bodies.set(urls[2],html(urls[2],'different again'));assert.equal((await write({siteId:site.id,receipts:[c]})).results[0]?.status,'held');
 bodies.set(urls[2],html(urls[2],'changed'));failCas=true;await assert.rejects(write({siteId:site.id,receipts:[c]}),/stale CAS/);failCas=false;
 assert.equal(counts.native,0);assert.equal(counts.save,2);

 // Normal daily processing re-renders exact signed versions and consumes the
 // receipts into conventional native rows without spending new native budget.
 const next=await createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=>{throw Error('unexpected scorer token');},budgetDay:'2027-01-01',ordinaryFullPolicy:true},fetcher,()=>new Date(now+30000))
 (origin,urls.slice(0,2),ov,{limit:4,complete:true,queueRouting:scopeFlags,reserveFullPolicyStorage:()=>true,signedPublicSite:{siteId:site.id,repository:site.repository}});
 assert.equal(next.scored,0);assert.equal(next.signedPublicReused,2);assert.equal(next.reused,2);assert.equal(counts.native,0);
 assert.equal(next.signedPublicObservations?.length??0,0);
 assert.equal(next.queue.find(q=>q.url===urls[0])?.valueRisk,.14);
 assert.equal(next.visits?.find(v=>v.key===canonicalKey(urls[0]))?.scoredAt,a.payload.scoredAt);
 assert.equal(next.visits?.find(v=>v.key===canonicalKey(urls[0]))?.signedPublicReceiptId,a.payload.receiptId);
 assert.equal(readEditorialRepairRouting(next,canonicalKey,now+30000).counts?.clefPassCurrent,1);
 const first=signed(payload(unscored));
 const heldFirst=await write({siteId:site.id,receipts:[first]});assert.equal(heldFirst.results[0]?.status,'held');assert.equal(counts.inventory,1);
 inventoryComplete=true;const synchronizedFirst=await write({siteId:site.id,receipts:[first]});assert.equal(synchronizedFirst.synced,1);assert.equal(counts.inventory,2);
 const firstOverlay=value(doc.fields.editorialTriage) as EditorialTriage;
 assert.equal(firstOverlay.inventoryCount,old.inventoryCount);assert.equal(firstOverlay.capturedAt,capture);assert.equal(firstOverlay.queue.length,old.queue.length);
 const firstRoute=readEditorialRepairRouting(firstOverlay,canonicalKey,now);
 assert.equal(firstRoute.counts?.clefPassCurrent,2);assert.equal(firstRoute.signedPublicCurrent?.newInventory,1);assert.equal(firstRoute.coverage,'partial');
 const heldFirstOverlay=structuredClone(firstOverlay);heldFirstOverlay.queueRouting!.manualHoldKeys=[canonicalKey(unscored)];heldFirstOverlay.queueRouting!.heldInScope=1;
 const heldFirstRoute=readEditorialRepairRouting(heldFirstOverlay,canonicalKey,now);
 assert.equal(heldFirstRoute.counts?.clefPassCurrent,1);assert.equal(heldFirstRoute.counts?.held,1);assert.equal(heldFirstRoute.signedPublicCurrent?.newInventory,0);assert.equal(heldFirstRoute.signedPublicCurrent?.heldNewInventoryEvidence,1);
 const opaqueHeld=structuredClone(heldFirstOverlay);opaqueHeld.queueRouting!.manualHoldKeys=[];
 const opaqueRoute=readEditorialRepairRouting(opaqueHeld,canonicalKey,now);assert.equal(opaqueRoute.counts?.clefPassCurrent,1);assert.equal(opaqueRoute.signedPublicCurrent?.heldNewInventoryEvidence,1);

 // Production regression: the Niche route had only this exact historic
 // renderer-miss visit, before fixing its article metadata. A synthetic
 // current signature/body can enter the ordinary sitemap scope, not the
 // historical q/v lane. No production call or real receipt is used here.
 const nicheSite={id:'niche-village',repository:'nomuonji/niche-village',productionUrl:'https://niche.antonbase.com/',status:'active'};
 const nicheUrl=nicheSite.productionUrl+'markets/keyboard-switch-lubing/';
 const nicheKey='0750f0fbecea71e8347d0583cdc5dc52';
 assert.equal(canonicalKey(nicheUrl),nicheKey);
 const nicheMiss={key:nicheKey,at:'2026-12-29T00:16:10.380Z',unavailable:true,pendingScoreReason:'render_unavailable' as const};
 const nicheHtml=html(nicheUrl,'synthetic current verified guide').replace('</head>','<meta property="og:type" content="article"></head>');
 bodies.set(nicheUrl,nicheHtml);
 const nicheReceipt=signed(payload(nicheUrl,V3,.122,nicheSite));
 const nicheOld=prepareEditorialQueueEvidence({status:'partial',capturedAt:capture,cursor:null,inventoryCount:1,attempted:1,scored:0,queue:[],visits:[nicheMiss]},new Set([nicheKey]),new Set(),undefined,scopeFlags,true,canonicalKey);
 const nicheName='projects/test/databases/(default)/documents/seoPlanningDigests/'+nicheSite.id;
 const nicheDocFor=(t:any,updated=capture)=>({name:nicheName,updateTime:updated,fields:{siteId:field(nicheSite.id),repository:field(nicheSite.repository),productionUrl:field(nicheSite.productionUrl),editorialTriage:field(t)}});
 let nicheDoc=nicheDocFor(nicheOld),nicheInventory={complete:false,rejectedUrls:0,urls:[nicheUrl]},nicheHttp=0,nicheSave=0,nicheReads=0,nicheInventoryReads=0,nicheSiteReads=0,nicheBody=nicheHtml;
 const nicheWriter=createSignedPublicObservationsWriter({
  keys:()=>keys,site:async()=>{nicheSiteReads++;return nicheSite;},get:async()=>{nicheReads++;return structuredClone(nicheDoc);},
  save:async(_id,t,ut)=>{assert.equal(ut,nicheDoc.updateTime);nicheSave++;nicheDoc=nicheDocFor(t,iso(now+nicheSave));return structuredClone(nicheDoc);},
  expectedName:()=>nicheName,clock:()=>now,inventory:async()=>{nicheInventoryReads++;return nicheInventory;},
  fetcher:async(u)=>{assert.equal(String(u),nicheUrl);nicheHttp++;const r=new Response(nicheBody,{headers:{'content-type':'text/html'}});Object.defineProperty(r,'url',{value:nicheUrl});return r;}
 });
 const saveNiche=()=>nicheWriter({siteId:nicheSite.id,receipts:[nicheReceipt]});
 for(const i of [{complete:false,rejectedUrls:0,urls:[nicheUrl]},{complete:true,rejectedUrls:1,urls:[nicheUrl]},{complete:true,rejectedUrls:0,urls:[]}]){
  nicheInventory=i;assert.equal((await saveNiche()).results[0]?.reason,'current_complete_inventory_membership_unverified');
 }
 assert.equal(nicheSave,0);assert.equal(nicheHttp,0);
 nicheInventory={complete:true,rejectedUrls:0,urls:[nicheUrl]};
 const rejectedMisses=[
  {...nicheMiss,fullSha:hash('other prior body')},{...nicheMiss,excerptSha:hash('prior sample')},
  {...nicheMiss,valueRisk:.4},{...nicheMiss,scoredAt:capture},{...nicheMiss,lastNativeAttempt:{excerptSha:hash('attempt')}},
  {...nicheMiss,pendingScoreReason:'content_changed'},{...nicheMiss,pendingScoreReason:'rubric_unconfirmed'},
  {...nicheMiss,unavailable:false},{...nicheMiss,at:iso(now+1)},{...nicheMiss,unknown:true},
  {...nicheMiss,routingObservation:{lastKnownReleaseAt:now-1000}},
  {...nicheMiss,routingObservation:{lastKnownReleaseAt:now+1}},
  {...nicheMiss,routingObservation:{inventorySeenAt:iso(now+1)}},
  {...nicheMiss,routingObservation:{inventorySeenAt:capture,unknown:true}},
 ];
 for(const v of rejectedMisses){
  nicheDoc=nicheDocFor({...nicheOld,visits:[v]});
  assert.equal((await saveNiche()).results[0]?.reason,'existing_exact_queue_scope_unavailable');
 }
 nicheDoc=nicheDocFor({...nicheOld,visits:[nicheMiss,nicheMiss]});
 assert.equal((await saveNiche()).results[0]?.reason,'existing_exact_queue_scope_unavailable');
 nicheDoc=nicheDocFor({...nicheOld,queue:[{...oldScores[0].q,url:nicheUrl}],visits:[]});
 assert.equal((await saveNiche()).results[0]?.reason,'existing_exact_queue_scope_unavailable');
 nicheDoc=nicheDocFor({...nicheOld,queue:[{...oldScores[0].q,url:nicheUrl}],visits:[nicheMiss]});
 assert.equal((await saveNiche()).results[0]?.reason,'historical_row_identity_or_policy_unverified');
 assert.equal(nicheHttp,0);assert.equal(nicheSave,0);
 nicheDoc=nicheDocFor(nicheOld);
 await assert.rejects(nicheWriter({siteId:nicheSite.id,receipts:[{...nicheReceipt,payload:{...nicheReceipt.payload,valueRisk:.01}}]}),/Invalid signed/);
 nicheBody=html(nicheUrl,'different final content').replace('</head>','<meta property="og:type" content="article"></head>');
 assert.equal((await saveNiche()).results[0]?.status,'held');assert.equal(nicheSave,0);
 nicheBody=nicheHtml;
 const beforeNiche={site:nicheSiteReads,get:nicheReads,save:nicheSave,http:nicheHttp,inventory:nicheInventoryReads};
 assert.equal((await saveNiche()).synced,1);
 assert.deepEqual({site:nicheSiteReads,get:nicheReads,save:nicheSave,http:nicheHttp,inventory:nicheInventoryReads},
  {site:beforeNiche.site+1,get:beforeNiche.get+1,save:beforeNiche.save+1,http:beforeNiche.http+1,inventory:beforeNiche.inventory+1});
 const nicheOverlay=value(nicheDoc.fields.editorialTriage) as EditorialTriage;
 assert.deepEqual(nicheOverlay.queue,nicheOld.queue);assert.deepEqual(nicheOverlay.visits,nicheOld.visits);
 assert.equal(nicheOverlay.capturedAt,capture);
 assert.equal(nicheOverlay.signedPublicObservations?.[0].scopeKind,'current_sitemap');
 assert.equal(nicheOverlay.signedPublicObservations?.[0].priorIdentitySha,null);
 assert.equal(readEditorialRepairRouting(nicheOverlay,canonicalKey,now).counts?.clefPassCurrent,1);
 const nicheHeld=structuredClone(nicheOverlay);nicheHeld.queueRouting!.manualHoldKeys=[nicheKey];nicheHeld.queueRouting!.heldInScope=1;
 assert.equal(readEditorialRepairRouting(nicheHeld,canonicalKey,now).counts?.clefPassCurrent,0);
 const nicheReplay=await saveNiche();assert.equal(nicheReplay.results[0]?.status,'already_synced');
 assert.equal(nicheSave,beforeNiche.save+1);
 let nicheNative=0;
 const nicheDaily=await createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=>{nicheNative++;throw Error('unexpected native');},budgetDay:'2027-01-01',ordinaryFullPolicy:true},async(u)=>{
  assert.equal(String(u),nicheUrl);const r=new Response(nicheHtml,{headers:{'content-type':'text/html'}});Object.defineProperty(r,'url',{value:nicheUrl});return r;
 },()=>new Date(now+30000))(new URL(nicheSite.productionUrl).origin,[nicheUrl],nicheOverlay,{limit:2,complete:true,queueRouting:scopeFlags,reserveFullPolicyStorage:()=>true,signedPublicSite:{siteId:nicheSite.id,repository:nicheSite.repository}});
 assert.equal(nicheDaily.signedPublicReused,1);assert.equal(nicheDaily.scored,0);assert.equal(nicheNative,0);
 assert.equal(nicheDaily.visits?.find(v=>v.key===nicheKey)?.signedPublicReceiptId,nicheReceipt.payload.receiptId);
 // The ordinary renderer can also add a bounded inventory-only witness.
 nicheDoc=nicheDocFor({...nicheOld,visits:[{...nicheMiss,routingObservation:{inventorySeenAt:capture}}]});
 assert.equal((await saveNiche()).synced,1);
 bodies.delete(nicheUrl);

 // A genuinely new extractor/body identity is delivered on the *existing*
 // immutable prior q/v writer, not a same-body migration or marker rewrite.
 const qualFixture=JSON.parse(readFileSync(new URL('./fixtures/qualification-illustrator-public-html.json',import.meta.url),'utf8'));
 const qualUrl=qualFixture.url,qualHtml=gunzipSync(Buffer.from(qualFixture.htmlGzipBase64,'base64')).toString('utf8'),qualKey=canonicalKey(qualUrl);
 const qualSite={id:'wiki-shikaku-wiki',repository:'nomuonji/shikaku-wiki',productionUrl:'https://shikaku.antonbase.com/',status:'active'};
 const qualMarker='qualification-doc-body-v1';bodies.set(qualUrl,qualHtml);
 const qualReceipt=signed(payload(qualUrl,V3,.14,qualSite,qualMarker));
 assert.equal(qualReceipt.payload.fullSha,qualFixture.expectedFullSha);
 const qualQ={url:qualUrl,observedAt:capture,excerptSha:qualFixture.oldExcerptSha,valueRisk:.23,claimRisk:.1};
 const qualVisit={key:qualKey,at:capture,scoredAt:capture,scoreRubricVersion:PUBLIC_CLEF_RUBRIC,fullSha:qualFixture.oldFullSha,excerptSha:qualFixture.oldExcerptSha,valueRisk:.23,claimRisk:.1};
 const qualOld=prepareEditorialQueueEvidence({status:'sampled',capturedAt:capture,cursor:null,inventoryCount:1,attempted:1,scored:1,queue:[qualQ],visits:[qualVisit]},new Set([qualKey]),new Set(),undefined,scopeFlags,true,canonicalKey);
 const qualName='projects/test/databases/(default)/documents/seoPlanningDigests/'+qualSite.id;
 const qualDocFor=(t:any,updated=capture)=>({name:qualName,updateTime:updated,fields:{siteId:field(qualSite.id),repository:field(qualSite.repository),productionUrl:field(qualSite.productionUrl),editorialTriage:field(t)}});
 let qualDoc=qualDocFor(qualOld),qualHttp=0,qualWrites=0,qualInventory=0,qualNative=0,qualBody=qualHtml;
 const qualWriter=createSignedPublicObservationsWriter({keys:()=>keys,site:async()=>qualSite,get:async()=>structuredClone(qualDoc),
  save:async(_id,t,ut)=>{assert.equal(ut,qualDoc.updateTime);qualWrites++;qualDoc=qualDocFor(t,iso(now+qualWrites));return structuredClone(qualDoc);},
  expectedName:()=>qualName,clock:()=>now,inventory:async()=>{qualInventory++;return {complete:true,rejectedUrls:0,urls:[qualUrl]};},
  fetcher:async(u)=>{assert.equal(String(u),qualUrl);qualHttp++;const r=new Response(qualBody,{headers:{'content-type':'text/html'}});Object.defineProperty(r,'url',{value:qualUrl});return r;}});
 const saveQual=()=>qualWriter({siteId:qualSite.id,receipts:[qualReceipt]});
 const oldPrior=signedHistoricalIdentity(qualOld.queue[0],qualOld.visits![0]);assert.ok(oldPrior);
 assert.equal(readEditorialRepairRouting(qualOld,canonicalKey,now).counts?.clefPassCurrent,0);
 // No same-body or unknown attempted-row substitution; no score inherited
 // from an old unmarked record even if its full hash happens to match.
 qualDoc=qualDocFor({...qualOld,visits:[{...qualOld.visits![0],fullSha:qualReceipt.payload.fullSha}]});
 assert.equal((await saveQual()).results[0]?.reason,'same_body_policy_not_eligible');
 qualDoc=qualDocFor({...qualOld,visits:[{...qualOld.visits![0],lastNativeAttempt:{excerptSha:hash('unknown old attempt')}}]});
 assert.equal((await saveQual()).results[0]?.reason,'historical_row_identity_or_policy_unverified');
 qualDoc=qualDocFor({...qualOld,queue:[{...qualOld.queue[0],bodyExtractorVersion:qualMarker}]});
 assert.equal((await saveQual()).results[0]?.reason,'historical_row_identity_or_policy_unverified');
 assert.equal(qualHttp,0);assert.equal(qualWrites,0);
 qualDoc=qualDocFor(qualOld);qualBody=qualHtml.replace('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" hidden');
 assert.equal((await saveQual()).results[0]?.status,'held');assert.equal(qualWrites,0);
 qualBody=qualHtml;assert.equal((await saveQual()).synced,1);assert.equal(qualWrites,1);assert.equal(qualInventory,0);
 const qualOverlay=value(qualDoc.fields.editorialTriage) as EditorialTriage;
 assert.deepEqual(qualOverlay.queue,qualOld.queue);assert.deepEqual(qualOverlay.visits,qualOld.visits);
 assert.equal(qualOverlay.signedPublicObservations?.[0].priorIdentitySha,oldPrior);
 assert.equal(qualOverlay.signedPublicObservations?.[0].scopeKind,'existing_queue');
 assert.equal(readEditorialRepairRouting(qualOverlay,canonicalKey,now).counts?.clefPassCurrent,1);
 const qualHeld=structuredClone(qualOverlay);qualHeld.queueRouting!.manualHoldKeys=[qualKey];qualHeld.queueRouting!.heldScoreKeys=[qualKey];qualHeld.queueRouting!.heldInScope=1;
 assert.equal(readEditorialRepairRouting(qualHeld,canonicalKey,now).counts?.clefPassCurrent,0);
 const qualDaily=await createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=>{qualNative++;throw Error('unexpected native');},budgetDay:iso(now).slice(0,10),ordinaryFullPolicy:true},async(u)=>{
  assert.equal(String(u),qualUrl);const r=new Response(qualHtml,{headers:{'content-type':'text/html'}});Object.defineProperty(r,'url',{value:qualUrl});return r;
 },()=>new Date(now+30000))(new URL(qualSite.productionUrl).origin,[qualUrl],qualOverlay,{limit:2,complete:true,queueRouting:scopeFlags,reserveFullPolicyStorage:()=>true,signedPublicSite:{siteId:qualSite.id,repository:qualSite.repository}});
 assert.equal(qualDaily.signedPublicReused,1);assert.equal(qualDaily.scored,0);assert.equal(qualNative,0);
 assert.equal(qualDaily.visits?.find(v=>v.key===qualKey)?.fullSha,qualFixture.expectedFullSha);
 assert.equal(qualDaily.visits?.find(v=>v.key===qualKey)?.bodyExtractorVersion,qualMarker);
 assert.deepEqual(qualOverlay.queue,qualOld.queue);assert.deepEqual(qualOverlay.visits,qualOld.visits);
 bodies.delete(qualUrl);

 // A real failed ordinary render must not deadlock a durable signed receipt.
 const daily=(before:EditorialTriage,u:string,at:number,fetchImpl:typeof fetch)=>createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=>{throw Error('unexpected scorer token');},budgetDay:iso(at).slice(0,10),ordinaryFullPolicy:true},fetchImpl,()=>new Date(at))(origin,[u],before,{limit:2,complete:true,queueRouting:scopeFlags,reserveFullPolicyStorage:()=>true,signedPublicSite:{siteId:site.id,repository:site.repository}});
 const missFetch:typeof fetch=async input=>{assert.ok(bodies.has(String(input)));return new Response('',{status:503});};
 const miss=await daily(ov,urls[0],now+1000,missFetch);
 assert.equal(miss.visits?.find(v=>v.key===canonicalKey(urls[0]))?.pendingScoreReason,'render_unavailable');
 assert.ok(miss.signedPublicObservations?.some(o=>o.receipt.payload.receiptId===a.payload.receiptId));
 const restored=await daily(miss,urls[0],now+2000,fetcher);
 assert.equal(restored.signedPublicReused,1);assert.equal(restored.scored,0);assert.equal(restored.queue.find(q=>q.url===urls[0])?.valueRisk,.14);
 const changedPrior=structuredClone(miss);changedPrior.visits!.find(v=>v.key===canonicalKey(urls[0]))!.fullSha=hash('different prior source');
 const prohibited=await daily(changedPrior,urls[0],now+2000,fetcher);
 assert.equal(prohibited.signedPublicReused??0,0);assert.equal(prohibited.scored,0);assert.ok(prohibited.signedPublicObservations?.some(o=>o.receipt.payload.receiptId===a.payload.receiptId));
 const unknownFirst=await daily(firstOverlay,unscored,now+1000,missFetch);
 assert.equal(unknownFirst.visits?.find(v=>v.key===canonicalKey(unscored))?.pendingScoreReason,'render_unavailable');
 const restoredFirst=await daily(unknownFirst,unscored,now+2000,fetcher);
 assert.equal(restoredFirst.signedPublicReused,1);assert.equal(restoredFirst.scored,0);

 // Stale same receipt renewal: one actual same-version GET + CAS, no native;
 // then exact fresh replay is no-write. Use the real prior render-miss rows.
 doc=makeDoc(miss,iso(now+1000));clockNow=now+2*86400000+2000;
 const savesBefore=counts.save,httpBefore=counts.http;
 assert.equal((await write({siteId:site.id,receipts:[a]})).synced,1);
 assert.equal(counts.save,savesBefore+1);assert.equal(counts.http,httpBefore+1);
 const renewed=value(doc.fields.editorialTriage) as EditorialTriage;
 assert.equal(renewed.signedPublicObservations?.find(o=>o.receipt.payload.receiptId===a.payload.receiptId)?.observedAt,iso(clockNow));
 const same=await write({siteId:site.id,receipts:[a]});assert.equal(same.results[0]?.status,'already_synced');assert.equal(counts.save,savesBefore+1);
 assert.equal(counts.native,0);
 doc=makeDoc(changedPrior,iso(now+1000));assert.equal((await write({siteId:site.id,receipts:[a]})).results[0]?.status,'held');assert.equal(counts.save,savesBefore+1);
 clockNow=now+31*86400000;await assert.rejects(write({siteId:site.id,receipts:[a]}),/Invalid signed/);

 // Import old owner summaries separately, with no signing key/provider and
 // no fabricated scoredAt, excerpt, rubric, native receipt or formal pass.
 clockNow=now;doc=makeDoc(old,capture);configured=false;
 const archive=(u:string,unknown=false):LegacyOwnerRecord=>({kind:LEGACY_OWNER_KIND,siteId:site.id,repository:site.repository,canonicalUrl:u,fullSha:finalDraftSample(u,origin,bodies.get(u)!,V3)!.fullSha,
  samplePolicyVersion:unknown?null:V3,valueRisk:.09,claimRisk:unknown?null:.51,sourcePageId:'page_fixture',sourceBlockId:'block-'+u.split('/').at(-2),sourceCheckedAt:iso(now-5000),sourceScoredAt:null,sourceExcerptSha:null,sourceRubricVersion:null});
 const l1=archive(urls[0]),l2=archive(unscored,true),beforeLegacy={...counts};
 await assert.rejects(write({siteId:site.id,receipts:[l1,a]}),/mixed legacy/);assert.equal(counts.get,beforeLegacy.get);
 const migrated=await write({siteId:site.id,receipts:[l1,l2]});
 assert.equal(migrated.legacyImported,2);assert.equal(migrated.formalNativePassed,0);
 assert.equal(counts.site,beforeLegacy.site+1);assert.equal(counts.get,beforeLegacy.get+1);assert.equal(counts.save,beforeLegacy.save+1);assert.equal(counts.native,0);
 const archiveOverlay=value(doc.fields.editorialTriage) as EditorialTriage;
 assert.deepEqual(archiveOverlay.queue,old.queue);assert.deepEqual(archiveOverlay.visits,old.visits);
 assert.equal(archiveOverlay.legacyPublicObservations?.find(o=>o.record.canonicalUrl===unscored)?.record.samplePolicyVersion,null);
 assert.equal(archiveOverlay.legacyPublicObservations?.[0].record.sourceScoredAt,null);
 const archiveRoute=readEditorialRepairRouting(archiveOverlay,canonicalKey,now);
 assert.equal(archiveRoute.counts?.clefPassCurrent,0);assert.equal(archiveRoute.counts?.actionable,2);
 assert.equal(archiveRoute.legacyOwnerCurrent?.legacy_owner_pass_current,2);
 assert.ok(!archiveRoute.activeReviewQueue.some(q=>q.url===urls[0]));
 const replayBefore=counts.save;
 assert.deepEqual((await write({siteId:site.id,receipts:[l1,l2]})).results.map(x=>x.status),['already_legacy','already_legacy']);assert.equal(counts.save,replayBefore);
 const heldArchive=structuredClone(archiveOverlay);heldArchive.queueRouting!.heldScoreKeys=[canonicalKey(urls[0])];heldArchive.queueRouting!.heldInScope=1;heldArchive.queueRouting!.manualHoldKeys=[canonicalKey(urls[0])];
 const heldArchiveRoute=readEditorialRepairRouting(heldArchive,canonicalKey,now);
 assert.equal(heldArchiveRoute.counts?.held,1);assert.equal(heldArchiveRoute.legacyOwnerCurrent?.legacy_owner_pass_current,2);assert.equal(heldArchiveRoute.legacyOwnerCurrent?.held,1);
 const partialHolds=structuredClone(heldArchive);partialHolds.queueRouting!.heldLookupComplete=false;partialHolds.queueRouting!.manualHoldKeys=undefined as any;
 const partialRoute=readEditorialRepairRouting(partialHolds,canonicalKey,now);
 assert.equal(partialRoute.legacyOwnerCurrent?.legacy_owner_pass_current,2);assert.equal(partialRoute.legacyOwnerCurrent?.held,2);
 assert.equal(partialRoute.counts?.held,1);assert.equal(partialRoute.counts?.clefPassCurrent,0);
 assert.ok(!partialRoute.activeReviewQueue.some(q=>q.url===urls[0]));
 const unknownOnly=structuredClone(archiveOverlay);unknownOnly.queueRouting!.heldLookupComplete=false;
 const unknownRoute=readEditorialRepairRouting(unknownOnly,canonicalKey,now);
 assert.equal(unknownRoute.legacyOwnerCurrent?.legacy_owner_pass_current,2);assert.equal(unknownRoute.legacyOwnerCurrent?.held,2);
 assert.equal(unknownRoute.counts?.held,0);assert.equal(unknownRoute.counts?.recheck,2);assert.equal(unknownRoute.counts?.clefPassCurrent,0);
 assert.ok(!unknownRoute.activeReviewQueue.some(q=>q.url===urls[0]));
 const legacyDay=now+2*86400000+1000;
 const reusedLegacy=await daily(archiveOverlay,urls[0],legacyDay,fetcher);
 assert.equal(reusedLegacy.legacyOwnerReused,1);assert.equal(reusedLegacy.scored,0);assert.equal(reusedLegacy.reused??0,0);assert.equal(counts.native,0);
 assert.equal(reusedLegacy.queue.find(q=>q.url===urls[0])?.valueRisk,.5);
 assert.equal(readEditorialRepairRouting(reusedLegacy,canonicalKey,legacyDay).legacyOwnerCurrent?.legacy_owner_pass_current,1);
 const reusedFirstLegacy=await daily(archiveOverlay,unscored,legacyDay,fetcher);
 assert.equal(reusedFirstLegacy.legacyOwnerReused,1);assert.equal(reusedFirstLegacy.scored,0);assert.equal(reusedFirstLegacy.visits?.find(v=>v.key===canonicalKey(unscored)),undefined);
 // New body is not transferred or treated as the old quality record. It can
 // enter the existing native path only as a genuinely distinct new sample.
 bodies.set(urls[0],html(urls[0],'brand new distinct version'));let attemptedNew=0;
 const changedLegacy=await createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=>{attemptedNew++;throw Error('synthetic native stop');},budgetDay:iso(legacyDay+1000).slice(0,10),ordinaryFullPolicy:true},fetcher,()=>new Date(legacyDay+1000))(origin,[urls[0]],archiveOverlay,{limit:2,complete:true,queueRouting:scopeFlags,reserveFullPolicyStorage:()=>true,signedPublicSite:{siteId:site.id,repository:site.repository}});
 assert.equal(changedLegacy.legacyOwnerReused??0,0);assert.equal(changedLegacy.legacyPublicObservations?.find(o=>o.record.canonicalUrl===urls[0])?.invalidatedAt,iso(legacyDay+1000));assert.equal(attemptedNew,1);
 assert.ok(!readEditorialRepairRouting(changedLegacy,canonicalKey,legacyDay+1000).legacyOwnerCurrent?.passUrls.includes(urls[0]));
 bodies.set(urls[0],html(urls[0],'changed'));
 // Newer actual formal same-body result wins over legacy owner's different score.
 doc=makeDoc(next,iso(now+30000));clockNow=now+60000;
 const conflict=await write({siteId:site.id,receipts:[l1]});assert.equal(conflict.results[0]?.status,'held');assert.equal(conflict.results[0]?.reason,'formal_same_body_conflict');
 assert.equal(value(doc.fields.editorialTriage).legacyPublicObservations,undefined);

 // Unknown or newer native attempt is not displaced by a publication check
 // timestamp; actual source score time takes precedence when recorded.
 doc=makeDoc(old,capture);clockNow=now;
 const attemptedPrior=structuredClone(old);
 attemptedPrior.visits![0].lastNativeAttempt={at:iso(now-50000),fullSha:hash('previous attempted body'),excerptSha:hash('previous attempted body'),samplePolicyVersion:V3,outcome:'response_unknown'} as any;
 doc=makeDoc(attemptedPrior,capture);
 const attemptBefore=counts.save;
 assert.equal((await write({siteId:site.id,receipts:[l1]})).results[0]?.reason,'native_attempt_precedence_unverified');
 assert.equal((await write({siteId:site.id,receipts:[{...l1,sourceScoredAt:iso(now-100000)}]})).results[0]?.reason,'native_attempt_precedence_unverified');
 assert.equal(counts.save,attemptBefore);
 const unknownNative=structuredClone(old);unknownNative.queue[0].excerptSha=l1.fullSha;unknownNative.queue[0].samplePolicyVersion=V3;
 unknownNative.visits![0].fullSha=l1.fullSha;unknownNative.visits![0].excerptSha=l1.fullSha;unknownNative.visits![0].samplePolicyVersion=V3;
 doc=makeDoc(unknownNative,capture);
 assert.equal((await write({siteId:site.id,receipts:[l1]})).results[0]?.reason,'existing_same_body_formal_unverified');
 assert.equal(counts.save,attemptBefore);
 // A legacy owner's current fail must not promote the prior different-body
 // formal pass into a current native pass.
 const oldPassed=structuredClone(old);oldPassed.queue[0].valueRisk=.10;oldPassed.visits![0].valueRisk=.10;
 doc=makeDoc(oldPassed,capture);
 const legacyFail=await write({siteId:site.id,receipts:[{...l1,valueRisk:.20}]});assert.equal(legacyFail.legacyImported,1);
 const legacyFailedOverlay=value(doc.fields.editorialTriage) as EditorialTriage;
 const failRoute=readEditorialRepairRouting(legacyFailedOverlay,canonicalKey,now);
 assert.equal(failRoute.legacyOwnerCurrent?.legacy_owner_fail_current,1);assert.equal(failRoute.counts?.clefPassCurrent,0);
 assert.equal(failRoute.recheckEvidence?.historicalNativeAtOrBelowThreshold,1);
 const unknownFail=structuredClone(legacyFailedOverlay);unknownFail.queueRouting!.heldLookupComplete=false;
 const unknownFailRoute=readEditorialRepairRouting(unknownFail,canonicalKey,now);
 assert.equal(unknownFailRoute.legacyOwnerCurrent?.legacy_owner_fail_current,1);assert.equal(unknownFailRoute.legacyOwnerCurrent?.held,1);
 assert.equal(unknownFailRoute.counts?.clefPassCurrent,0);assert.equal(unknownFailRoute.counts?.actionable,0);assert.equal(unknownFailRoute.counts?.recheck,3);
 const knownFail=structuredClone(unknownFail);knownFail.queueRouting!.heldScoreKeys=[canonicalKey(urls[0])];knownFail.queueRouting!.heldInScope=1;
 const knownFailRoute=readEditorialRepairRouting(knownFail,canonicalKey,now);
 assert.equal(knownFailRoute.legacyOwnerCurrent?.legacy_owner_fail_current,1);assert.equal(knownFailRoute.counts?.held,1);assert.equal(knownFailRoute.counts?.recheck,2);
 // The archived sleep article is not adult content. Only this exact legacy
 // site/repository/URL tuple can pass the owner archive admission; ordinary
 // signed/native sensitive-path filters remain unchanged.
 const napSite={id:'otonano-reset',repository:'nomuonji/otonano_reset-blog',productionUrl:'https://otonano.antonbase.com/',status:'active'};
 const napOrigin=new URL(napSite.productionUrl).origin,napUrl=napOrigin+'/blog/2026-08-26-nap-cannot-sleep-adult/';
 const napHtml='<!DOCTYPE html><html><head><link rel="canonical" href="'+napUrl+'"></head><body><main><article><div class="prose"><div class="title"><h1>Reader guide</h1></div><p>'+text(napUrl,'synthetic nap guide')+'</p><div class="share-section"></div></div></article></main></body></html>',napSample=finalDraftSample(napUrl,napOrigin,napHtml,V3)!;assert.ok(napSample);
 const nap={...l1,siteId:napSite.id,repository:napSite.repository,canonicalUrl:napUrl,fullSha:napSample.fullSha};
 assert.ok(legacyOwnerRecord(nap,now));assert.equal(scopeUrl(napUrl),false);
 for(const record of [{...nap,siteId:'other-site'},{...nap,repository:'owner/other'},{...nap,canonicalUrl:napUrl+'?x=1'},{...nap,canonicalUrl:napOrigin+'/blog/other-adult/'},{...nap,canonicalUrl:napUrl.replace('otonano.','other.')},{...nap,canonicalUrl:napUrl+'#'}])assert.equal(legacyOwnerRecord(record,now),null);
 let napFetches=0,napWrites=0;
 const napName='projects/test/databases/(default)/documents/seoPlanningDigests/'+napSite.id;
 const napMiss={key:canonicalKey(napUrl),at:capture,unavailable:true,pendingScoreReason:'render_unavailable'};
 const napOld={...old,queue:[],visits:[napMiss],inventoryCount:1,queueRouting:{...old.queueRouting,unscoredInInventory:1}};
 let napDoc={name:napName,updateTime:capture,fields:{siteId:field(napSite.id),repository:field(napSite.repository),productionUrl:field(napSite.productionUrl),editorialTriage:field(napOld)}};
 const napWriter=createSignedPublicObservationsWriter({keys:()=>null,site:async()=>napSite,get:async()=>structuredClone(napDoc),save:async(_id,t,ut)=>{assert.equal(ut,napDoc.updateTime);napWrites++;napDoc={...napDoc,updateTime:iso(now+napWrites),fields:{...napDoc.fields,editorialTriage:field(t)}};return structuredClone(napDoc);},expectedName:()=>napName,clock:()=>now,inventory:async()=>({complete:true,rejectedUrls:0,urls:[napUrl]}),fetcher:async(u)=>{assert.equal(String(u),napUrl);napFetches++;const r=new Response(napHtml,{headers:{'content-type':'text/html'}});Object.defineProperty(r,'url',{value:napUrl});return r;}});
 const validNapDoc=structuredClone(napDoc);
 napDoc={...napDoc,fields:{...napDoc.fields,editorialTriage:field({...napOld,visits:[{...napMiss,fullSha:hash('unknown prior body')}]})}};
 assert.equal((await napWriter({siteId:napSite.id,receipts:[nap]})).results[0]?.reason,'ambiguous_historical_scope');assert.equal(napWrites,0);assert.equal(napFetches,0);
 napDoc=validNapDoc;
 assert.equal((await napWriter({siteId:napSite.id,receipts:[{...nap,fullSha:hash('wrong body')}]})).results[0]?.reason,'current_v3_public_body_mismatch');assert.equal(napWrites,0);
 assert.equal((await napWriter({siteId:napSite.id,receipts:[nap]})).legacyImported,1);assert.equal(napWrites,1);assert.equal(napFetches,2);
 assert.equal(readEditorialRepairRouting(value(napDoc.fields.editorialTriage) as EditorialTriage,canonicalKey,now).legacyOwnerCurrent?.legacy_owner_pass_current,1);
 assert.equal((await napWriter({siteId:napSite.id,receipts:[nap]})).results[0]?.status,'already_legacy');assert.equal(napFetches,2);assert.equal(napWrites,1);
 // Explicit historical Kokeniwa reader scope: the old and actual official
 // current body hashes are both verified, never treated as one native score.
 const jpSite={id:'kokeniwa-japanese',repository:'nomuonji/kokeniwa-japanese',productionUrl:'https://ja.kokeniwa.net/',status:'active'};
 const jpOrigin=new URL(jpSite.productionUrl).origin,jpUrl=jpOrigin+'/blog/fixture-reading/';
 const makeReading=(heading:string,reading:string)=>'<!DOCTYPE html><html><head><link rel="canonical" href="'+jpUrl+'"></head><body><main tabindex="-1" id="main" class="container container-wide"><article class="topic-reading ke-article"><header class="article-header"><h1>'+heading+'</h1><p class="ke-dek">Reader opening text.</p></header><div class="ke-article-grid"><div class="article-body"><p>'+text(jpUrl,reading)+'</p><aside class="vocab-box" aria-label="Vocabulary from this article"><h2>Vocabulary from this article</h2><ul class="vocab-list"><li>Term</li></ul><p class="vocab-cta">More practice</p></aside></div></div></article></main></body></html>';
 let jpHtml=makeReading('Reader guide','reading version'),jpClock=now;
 const jpOldSha=legacyKokeniwaReadingBodySha(jpHtml,jpUrl)!,jpFull=finalDraftSample(jpUrl,jpOrigin,jpHtml,V3)!;
 assert.ok(jpOldSha&&jpFull&&jpFull.fullSha!==jpOldSha);
 const jpRecord={...l1,siteId:jpSite.id,repository:jpSite.repository,canonicalUrl:jpUrl,fullSha:jpOldSha,sourceExtractorVersion:LEGACY_KOKENIWA_READING_PROFILE};
 assert.equal(legacyOwnerRecord({...jpRecord,siteId:'other'},now),null);assert.equal(legacyOwnerRecord({...jpRecord,currentPublicFullSha:jpFull.fullSha},now),null);
 const jpName='projects/test/databases/(default)/documents/seoPlanningDigests/'+jpSite.id;
 let jpWrites=0,jpFetches=0,jpNative=0;
 const jpSnapshot=prepareEditorialQueueEvidence({status:'sampled',capturedAt:capture,cursor:null,inventoryCount:1,attempted:0,scored:0,queue:[],visits:[]},new Set([canonicalKey(jpUrl)]),new Set(),undefined,scopeFlags,true,canonicalKey);
 let jpDoc={name:jpName,updateTime:capture,fields:{siteId:field(jpSite.id),repository:field(jpSite.repository),productionUrl:field(jpSite.productionUrl),editorialTriage:field(jpSnapshot)}};
 const jpFetch:typeof fetch=async u=>{if(String(u)!==jpUrl){jpNative++;throw Error('unexpected native');}jpFetches++;const r=new Response(jpHtml,{headers:{'content-type':'text/html'}});Object.defineProperty(r,'url',{value:jpUrl});return r;};
 const jpWriter=createSignedPublicObservationsWriter({keys:()=>null,site:async()=>jpSite,get:async()=>structuredClone(jpDoc),save:async(_id,t,ut)=>{assert.equal(ut,jpDoc.updateTime);jpWrites++;jpDoc={...jpDoc,updateTime:iso(jpClock+jpWrites),fields:{...jpDoc.fields,editorialTriage:field(t)}};return structuredClone(jpDoc);},expectedName:()=>jpName,clock:()=>jpClock,inventory:async()=>({complete:true,rejectedUrls:0,urls:[jpUrl]}),fetcher:jpFetch});
 assert.equal((await jpWriter({siteId:jpSite.id,receipts:[{...jpRecord,fullSha:hash('wrong old reading')}]})).results[0]?.status,'held');assert.equal(jpWrites,0);
 const jpImported=await jpWriter({siteId:jpSite.id,receipts:[jpRecord]});assert.equal(jpImported.legacyImported,1);assert.equal(jpImported.formalNativePassed,0);
 const jpOverlay=value(jpDoc.fields.editorialTriage) as EditorialTriage,jpStored=jpOverlay.legacyPublicObservations![0];
 assert.equal(jpStored.record.fullSha,jpOldSha);assert.equal(jpStored.currentPublicFullSha,jpFull.fullSha);
 assert.equal(legacyOwnerObservations([{...jpStored,currentPublicFullSha:jpOldSha}],now),null);
 const beforeJpFormal=structuredClone(jpDoc);
 const currentFormal=prepareEditorialQueueEvidence({...jpSnapshot,queue:[{url:jpUrl,observedAt:capture,excerptSha:jpFull.fullSha,valueRisk:.2,claimRisk:.1}],visits:[{key:canonicalKey(jpUrl),at:capture,scoredAt:capture,scoreRubricVersion:PUBLIC_CLEF_RUBRIC,fullSha:jpFull.fullSha,excerptSha:jpFull.fullSha,valueRisk:.2,claimRisk:.1}]},new Set([canonicalKey(jpUrl)]),new Set(),undefined,scopeFlags,true,canonicalKey);
 jpDoc={...jpDoc,fields:{...jpDoc.fields,editorialTriage:field(currentFormal)}};
 assert.equal((await jpWriter({siteId:jpSite.id,receipts:[jpRecord]})).results[0]?.reason,'formal_same_body_conflict');assert.equal(jpWrites,1);
 jpDoc=beforeJpFormal;const beforeJpReplay=jpFetches;
 const jpRoute=readEditorialRepairRouting(jpOverlay,canonicalKey,now);assert.equal(jpRoute.legacyOwnerCurrent?.readingProfilePassCurrent,1);assert.equal(jpRoute.counts?.clefPassCurrent,0);
 assert.equal((await jpWriter({siteId:jpSite.id,receipts:[jpRecord]})).results[0]?.status,'already_legacy');assert.equal(jpWrites,1);assert.equal(jpFetches,beforeJpReplay);
 const jpDay=now+2*86400000+1000;
 const jpDaily=async(s:EditorialTriage,ms:number)=>createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=>{jpNative++;throw Error('unexpected native');},budgetDay:iso(ms).slice(0,10),ordinaryFullPolicy:true},jpFetch,()=>new Date(ms))(jpOrigin,[jpUrl],s,{limit:2,complete:true,queueRouting:scopeFlags,reserveFullPolicyStorage:()=>true,signedPublicSite:{siteId:jpSite.id,repository:jpSite.repository}});
 const jpReused=await jpDaily(jpOverlay,jpDay);assert.equal(jpReused.legacyOwnerReused,1);assert.equal(jpReused.scored,0);assert.equal(jpNative,0);
 assert.equal(readEditorialRepairRouting(jpReused,canonicalKey,jpDay).legacyOwnerCurrent?.readingProfilePassCurrent,1);
 jpHtml=makeReading('Changed header only','reading version');
 assert.equal(legacyKokeniwaReadingBodySha(jpHtml,jpUrl),jpOldSha);
 const jpChanged=await jpDaily(jpOverlay,jpDay);assert.equal(jpChanged.legacyOwnerReused??0,0);assert.equal(jpChanged.legacyPublicObservations![0].invalidatedAt,iso(jpDay));assert.equal(jpNative,0);
 assert.equal(readEditorialRepairRouting(jpChanged,canonicalKey,jpDay).legacyOwnerCurrent?.readingProfilePassCurrent,0);
 jpClock=jpDay;assert.equal((await jpWriter({siteId:jpSite.id,receipts:[jpRecord]})).results[0]?.status,'held');assert.equal(jpWrites,1);
 jpHtml=makeReading('Reader guide','reading version').replace('class="article-body"','class="different-body"');
 const jpUnavailable=await jpDaily(jpOverlay,jpDay);assert.equal(jpUnavailable.legacyOwnerReused??0,0);assert.equal(jpNative,0);
 assert.equal(readEditorialRepairRouting(jpUnavailable,canonicalKey,jpDay).legacyOwnerCurrent?.readingProfilePassCurrent,0);
 console.log('legacy Kokeniwa exact reading and separate public V3 synchronization: no native repeat or wrapper-change pass PASS');
 console.log('legacy owner current complete V3 migration: separate historical summary, no formal pass or repeat native, one CAS, changed/held/newer proof PASS');

 // Offline ordinary worker integration: fixture key only. No network or
 // synthetic production receipts. A signed draft score is NOT proof of release.
 {
 const time=Date.now(),claimedAt=iso(time-60_000),expiresAt=iso(time+900_000),observedAt=iso(time-120_000),u=origin+'/articles/signed-draft/';
 const old=finalDraftSample(u,origin,html(u,'old version'))!,oldRow={url:u,observedAt,fullSha:old.fullSha,excerptSha:old.excerptSha,valueRisk:.27,claimRisk:.11};
 const source={observedAt,excerptSha:oldRow.excerptSha,sourceFullSha:old.fullSha,sourceRevision:'a'.repeat(40)};
 const version={siteId:site.id,taskId:'signed-fixture-task',canonicalUrl:u,origin,revision:'b'.repeat(40),workerRun:'signed-fixture-run'};
 const task={id:version.taskId,siteId:version.siteId,repo:site.repository,targetUrls:[u],status:'in_progress',revision:2,completedAt:null,resultCommitSha:null,gitOperationCheckpoint:null,
  deliveryHandoff:{state:'none',headSha:null,baseSha:null,prNumber:null,prUrl:null,branch:null,handedOffAt:null},deploymentVerification:{status:'pending',checkedAt:null,deployedCommitSha:null},acceptanceChecks:[],
  history:[{event:'ready',actor:'worker',at:observedAt},{event:'worker_claimed',actor:'worker',at:claimedAt,detail:'Claimed execution with ephemeral run signed-fixture-run; lease expires '+expiresAt+'.'}],executionClaim:{actor:'worker',runId:version.workerRun,claimedAt,expiresAt}};
 const candidate=(variant:string,n:number)=>'<!doctype html><html><head><link rel="canonical" href="'+u+'"></head><body><article><h1>Reader guide</h1><p>'+('Concrete '+variant+' reader example with useful context and conditions. ').repeat(n)+'</p></article></body></html>';
 const input={version,source,normalReviewSource:oldRow,normalPriorAttempts:[],finalHtml:candidate('new',70),nonSensitive:true,currentTask:task,expectedTaskRevision:2,workerActor:'worker',requestPublicReceipt:true};
 const issueFixture=(sample:any,risk=.14,changes:Partial<PublicClefReceiptPayload>={},rawRequest=sample.request,rawResponse?:any)=>{
   const policy=sample.candidateSamplePolicyVersion,inputTokens=200,estimatedNeurons=inputTokens*3455/1_000_000,claimRisk=.1;
   const ctx=sample.request.receiptContext,standard={nonSensitive:true,excerpts:sample.request.excerpts,...(policy===V3?{samplePolicyVersion:V3}:{})};
   const base=rawResponse??{mode:'advisory',model:PUBLIC_CLEF_MODEL,advisoryOnly:true,cached:false,inputTokens,estimatedNeurons,check:'editorial_quality_check',rubricVersion:PUBLIC_CLEF_RUBRIC,primaryRisk:'valueRisk',...(policy===V3?{samplePolicyVersion:V3}:{}),results:[{valueRisk:risk,claimRisk}]};
   const id={version:PUBLIC_CLEF_RECEIPT_VERSION,issuer:PUBLIC_CLEF_RECEIPT_ISSUER,model:PUBLIC_CLEF_MODEL,rubricVersion:PUBLIC_CLEF_RUBRIC,
    samplePolicyVersion:policy,siteId:ctx.siteId,repository:ctx.repository,canonicalUrl:ctx.canonicalUrl,fullSha:sample.fullSha,excerptSha:sample.excerptSha,bodyExtractorVersion:ctx.bodyExtractorVersion};
   const payload={...id,receiptId:hash(canonical(id)),scoredAt:iso(time-1000),cached:false,inputTokens,estimatedNeurons,valueRisk:risk,claimRisk,
    standardRequestSha:hash(JSON.stringify(standard)),standardResponseSha:hash(JSON.stringify(base)),providerRequestSha:hash(JSON.stringify(signedProviderPayload(standard.excerpts))),
    providerResponseJsonSha:hash('offline provider result fixture'),portalArgumentsSha:hash(JSON.stringify(rawRequest)),...changes};
   return {...base,publicReceipt:signed(payload as PublicClefReceiptPayload)};
 };
 for(const [markup,policy] of [[candidate('small',8),V1],[candidate('large',70),V3]] as const){
   const inpt={...input,finalHtml:markup};const sample:any=runDraftWorklist('sample',inpt);
   assert.equal(sample.candidateSamplePolicyVersion,policy);assert.equal(sample.request.receiptContext.fullSha,sample.fullSha);assert.equal(sample.request.receiptContext.canonicalUrl,u);
   const defaultSample:any=runDraftWorklist('sample',{...inpt,requestPublicReceipt:false});assert.equal(defaultSample.request.receiptContext,undefined);
   const response=issueFixture(sample),recordIn={...inpt,candidateSamplePolicyVersion:policy,request:sample.request,response};
   const record:any=runDraftWorklist('record',recordIn);assert.equal(record.state,'editorial_pass_pending_release');assert.equal(record.review.valueRisk,.14);
   const d:any=runDraftWorklist('dispatch',{siteId:site.id,active:[oldRow],current:[{...recordIn,state:'awaiting_release',review:record.review}]});assert.equal(d.counts.passedAwaitingRelease,1);
   const {publicReceipt:_,...standardResponse}=response;
   const internal=currentEditingSample(inpt)!;assert.ok(internal);const returned=draftNativeRequest(internal) as any;delete returned.receiptContext;
   assert.ok(draftNativeRequest(internal).hasOwnProperty('receiptContext'));
   assert.equal(editingWorkReceipt({version,source,sample:internal,request:returned,response:standardResponse}),null);
   assert.equal((runDraftWorklist('record',{...inpt,requestPublicReceipt:false,request:defaultSample.request,response:standardResponse}) as any).state,'editorial_pass_pending_release');
   const refused=(x:any)=>assert.equal((runDraftWorklist('record',x) as any).state,'needs_rewrite_or_review');
   refused({...recordIn,request:defaultSample.request});refused({...recordIn,requestPublicReceipt:false});refused({...recordIn,response:standardResponse});refused({...recordIn,response:{...response,publicReceipt:null}});
   refused({...recordIn,response:{...response,publicReceipt:{...response.publicReceipt,signature:'A'.repeat(86)}}});
   refused({...recordIn,response:{...response,publicReceipt:{...response.publicReceipt,keyId:'f'.repeat(64)}}});
   for(const change of [{portalArgumentsSha:'f'.repeat(64)},{standardRequestSha:'f'.repeat(64)},{standardResponseSha:'f'.repeat(64)},{providerRequestSha:'f'.repeat(64)},
     {scoredAt:iso(time-61_000)},{scoredAt:iso(time+100_000)},{scoredAt:iso(time-31*86400000)},{cached:true},{estimatedNeurons:0},{valueRisk:.01},
     {bodyExtractorVersion:'other-extractor'},{canonicalUrl:origin+'/wrong/'},{repository:'other/repo'},{siteId:'foreign-site'},
     {fullSha:'c'.repeat(64)},{excerptSha:'d'.repeat(64)},{samplePolicyVersion:policy===V3?V1:V3}])refused({...recordIn,response:issueFixture(sample,.14,change as any)});
   refused({...recordIn,response:{...response,results:[{valueRisk:.01,claimRisk:.1}]}});refused({...recordIn,response:{...response,extra:true}});
   refused({...recordIn,response:issueFixture(sample,.14,{},sample.request,{...standardResponse,extra:true})});
   const reordered={receiptContext:sample.request.receiptContext,...defaultSample.request};
   refused({...recordIn,request:reordered});
   assert.equal((runDraftWorklist('record',{...recordIn,request:reordered,response:issueFixture(sample,.14,{},reordered)}) as any).state,'editorial_pass_pending_release');
   refused({...recordIn,request:{...sample.request,extra:true},response:issueFixture(sample,.14,{}, {...sample.request,extra:true})});
   refused({...recordIn,request:{...sample.request,receiptContext:{...sample.request.receiptContext,fullSha:'e'.repeat(64)}}});
   refused({...recordIn,currentTask:{...task,executionClaim:{...task.executionClaim,runId:'other-run'}}});
   refused({...recordIn,currentTask:{...task,executionClaim:{...task.executionClaim,expiresAt:iso(time-1)}}});
   refused({...recordIn,currentTask:{...task,history:[...task.history,{event:'safety_refused',actor:'worker',at:claimedAt}]}});
   refused({...recordIn,finalHtml:candidate('mutated',70)});
   const badDispatch:any=runDraftWorklist('dispatch',{siteId:site.id,active:[oldRow],current:[{...recordIn,state:'awaiting_release',review:{...record.review,assignment:{...record.review.assignment,expiresAt:iso(time-2000)}}}]});assert.equal(badDispatch.counts.passedAwaitingRelease,0);
   const miss=issueFixture(sample,.22),missIn={...recordIn,response:miss};refused(missIn);
   const replay=replayArchivedOrdinaryUnmet(missIn,time,0);assert.deepEqual(replay?.proof.expectedNativeRequest,sample.request);
   const journal={fullSha:sample.fullSha,excerptSha:sample.excerptSha,request:sample.request,response:miss};
   assert.equal((runDraftWorklist('sample',{...inpt,normalPriorAttempts:[journal]}) as any).state,'needs_rewrite_or_review');
   assert.ok((runDraftWorklist('sample',{...inpt,normalPriorAttempts:[journal],finalHtml:candidate('genuinely distinct',80)}) as any).request);
   assert.equal((runDraftWorklist('sample',{...inpt,normalPriorAttempts:[{...journal,response:{...miss,publicReceipt:null}}],finalHtml:candidate('genuinely distinct',80)}) as any).state,'needs_rewrite_or_review');
 }

 // Signed misses survive only the existing independently validated old-run
 // journal; a signature outside the old lease cannot seed a new claim.
 {
 const tm=(offset:number)=>iso(time+offset),oldRun='signed-old-run',nextRun='signed-new-run',oldActor='old-worker',nextActor='new-worker';
 const oldClaimedAt=tm(-1400000),oldExpiry=tm(-500000),createdAt=tm(-1500000),started=tm(-2000),newExpiry=tm(-2000+900000);
 const oldTask:any={...task,articleIds:[],taskType:'revise',createdAt,updatedAt:oldClaimedAt,revision:2,gitOperationCheckpointRequired:true,
   deliveryHandoff:{...task.deliveryHandoff,updatedAt:null,lastError:'',validationSummary:''},
   history:[{event:'ready',actor:'planner',at:createdAt,detail:'Fixture initial ready'},{event:'worker_claimed',actor:oldActor,at:oldClaimedAt,detail:'Claimed execution with ephemeral run '+oldRun+'; lease expires '+oldExpiry+'.'}],
   executionClaim:{actor:oldActor,runId:oldRun,claimedAt:oldClaimedAt,heartbeatAt:oldClaimedAt,expiresAt:oldExpiry}};
 const claimRequest={id:task.id,expectedRevision:2,actor:nextActor,runId:nextRun,leaseMinutes:15};
 const nextTask={...oldTask,revision:3,updatedAt:started,recoveryRequired:false,auditRunId:'signed-fixture-audit-id',
   executionClaim:{actor:nextActor,runId:nextRun,claimedAt:started,heartbeatAt:started,expiresAt:newExpiry},
   history:[...oldTask.history,{event:'worker_reclaimed',actor:nextActor,at:started,detail:'Reclaimed stale/unleased in_progress work with run '+nextRun+'; previous claim '+oldRun+'. '}]};
 const envelope=(request:any,response:any,receivedAt:string)=>({request,rawResponse:{isError:false,content:[{type:'text',text:JSON.stringify(response)}],structuredContent:structuredClone(response)},receivedAt});
 const prior:any=runDraftWorklist('sample',input),priorAttempt={fullSha:prior.fullSha,excerptSha:prior.excerptSha,request:prior.request,response:issueFixture(prior,.22,{scoredAt:tm(-1000000)})};
 const e={before:envelope({id:task.id},oldTask,tm(-3000)),claim:envelope(claimRequest,nextTask,tm(-1000)),priorAttemptsComplete:true,priorAttempts:[priorAttempt]};
 const next={...input,version:{...version,workerRun:nextRun,revision:'d'.repeat(40)},currentTask:nextTask,expectedTaskRevision:3,workerActor:nextActor,finalHtml:candidate('new run distinct',80),normalPriorAttempts:[priorAttempt],normalReclaimEvidence:e};
 const sample:any=runDraftWorklist('sample',next);assert.ok(sample.request);
 const recIn={...next,candidateSamplePolicyVersion:sample.candidateSamplePolicyVersion,request:sample.request,response:issueFixture(sample)};
 assert.equal((runDraftWorklist('record',recIn) as any).state,'editorial_pass_pending_release');
 const stale={...priorAttempt,response:issueFixture(prior,.22,{scoredAt:tm(-400000)})};
 assert.equal((runDraftWorklist('sample',{...next,normalPriorAttempts:[stale],normalReclaimEvidence:{...e,priorAttempts:[stale]}}) as any).state,'needs_rewrite_or_review');
 }
 const validKeyring=process.env[PUBLIC_CLEF_KEYS_ENV];
 try{process.env[PUBLIC_CLEF_KEYS_ENV]='invalid-json';assert.equal((runDraftWorklist('sample',input) as any).state,'needs_rewrite_or_review');assert.ok((runDraftWorklist('sample',{...input,requestPublicReceipt:false}) as any).request);}
 finally{if(validKeyring===undefined)delete process.env[PUBLIC_CLEF_KEYS_ENV];else process.env[PUBLIC_CLEF_KEYS_ENV]=validKeyring;}
 assert.equal((runDraftWorklist('sample',{...input,finalHtml:input.finalHtml.replace(u,origin+'/wrong/')}) as any).state,'needs_rewrite_or_review');
 assert.equal((runDraftWorklist('sample',{...input,finalHtml:input.finalHtml.replace('</head>','<meta name="googlebot" content="noindex"></head>')}) as any).state,'needs_rewrite_or_review');
 console.log('ordinary finalized-render signed native v1/v3: exact projection, key/signature/body/lease/duplicate/refusal guards, unchanged unsigned flow PASS');
 }
 console.log('signed public Clef sync: signature/current body, one site CAS, scoped routing, no repeat native spend PASS');
}finally{if(priorEnv===undefined)delete process.env[PUBLIC_CLEF_KEYS_ENV];else process.env[PUBLIC_CLEF_KEYS_ENV]=priorEnv;}
