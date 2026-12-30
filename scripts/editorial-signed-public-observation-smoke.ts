import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync, sign } from 'node:crypto';
import { field, value } from '../packages/db/src/firestore.js';
import { canonicalKey, createEditorialTriage, finalDraftSample, type EditorialTriage } from '../packages/commands/src/editorial-public-triage.js';
import { prepareEditorialQueueEvidence, readEditorialRepairRouting } from '../packages/commands/src/editorial-repair-queue.js';
import { CLEF_SAMPLE_POLICY_V1 as V1, CLEF_SAMPLE_POLICY_V3 as V3 } from '../packages/commands/src/editorial-sample-policy.js';
import { PUBLIC_CLEF_RECEIPT_VERSION, PUBLIC_CLEF_RECEIPT_ISSUER, PUBLIC_CLEF_MODEL, PUBLIC_CLEF_RUBRIC, PUBLIC_CLEF_KEYS_ENV,
 parsePublicClefKeys, signedPublicCanonicalJson as canonical, signedPublicSha as hash, signedProviderPayload, verifySignedPublicClefReceipt,
 scopeUrl, signedReceiptMatchesCurrentSample, signedObservationReusable, type PublicClefReceiptPayload, type SignedPublicClefReceipt } from '../packages/commands/src/editorial-signed-public-observation.js';
import { LEGACY_OWNER_KIND,LEGACY_KOKENIWA_READING_PROFILE,legacyOwnerRecord,legacyOwnerObservations,type LegacyOwnerRecord } from '../packages/commands/src/editorial-legacy-public-observation.js';
import { legacyKokeniwaReadingBodySha } from '../packages/commands/src/editorial-public-canonical.js';
import { createSignedPublicObservationsWriter } from '../packages/commands/src/seo-editorial-signed-observations-save.js';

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
function payload(u:string,policy:typeof V1|typeof V3=V3,valueRisk=.14):PublicClefReceiptPayload{
 const s=finalDraftSample(u,origin,bodies.get(u)!,policy)!;assert.ok(s);
 const id={version:PUBLIC_CLEF_RECEIPT_VERSION,issuer:PUBLIC_CLEF_RECEIPT_ISSUER,model:PUBLIC_CLEF_MODEL,rubricVersion:PUBLIC_CLEF_RUBRIC,
  samplePolicyVersion:policy,siteId:site.id,repository:site.repository,canonicalUrl:u,fullSha:s.fullSha,excerptSha:s.excerptSha,bodyExtractorVersion:null};
 const inputTokens=200,estimatedNeurons=inputTokens*3455/1_000_000,claimRisk=.1;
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
 console.log('signed public Clef sync: signature/current body, one site CAS, scoped routing, no repeat native spend PASS');
}finally{if(priorEnv===undefined)delete process.env[PUBLIC_CLEF_KEYS_ENV];else process.env[PUBLIC_CLEF_KEYS_ENV]=priorEnv;}
