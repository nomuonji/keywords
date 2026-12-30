import { z } from 'zod';
// Vercel serverless tracing compiles relative workspace source as .js; a
// package-export .ts target is absent from the production function bundle.
import { fetchSitemapUrls } from '../../research/src/sitemap.js';
import { siteRegistryGet } from './remote-site-operations.js';
import { firestore, field, value, routeFirestoreRequest, firestoreDocumentNameFor } from '../../db/src/firestore.js';
import { finalDraftSample, canonicalKey, publicArticleUrl, articleRoute, nativeCohortOrigin } from './editorial-public-triage.js';
import { signedPublicHtmlIdentity, signedPublicNoindex } from './editorial-signed-public-render.js';
import { requiredPublicExtractorVersion, verifiedNativeReceiptPolicy, CLEF_REPAIR_MAX_VALUE_RISK } from './editorial-repair-queue.js';
import { knownSamplePolicy, CLEF_SAMPLE_POLICY_V1, CLEF_SAMPLE_POLICY_V3 } from './editorial-sample-policy.js';
import { verifySignedPublicClefReceipt, signedReceiptMatchesCurrentSample, publicClefKeys, boundedSignedObservations, sameSignedPublicReceipt,
  signedPublicCanonicalJson, signedOverlayState, signedOverlayMatchesScope, signedOriginalScope, signedHistoricalIdentity, currentSignedObservation, signedObservationReusable, SIGNED_PUBLIC_OBSERVATION_LIMIT, SIGNED_PUBLIC_OBSERVATION_BYTES, SIGNED_PUBLIC_RECEIPT_BATCH_LIMIT,
  type SignedPublicClefReceipt, type SignedPublicObservation, type PublicClefKeyring } from './editorial-signed-public-observation.js';

const MAX_HTML=500000;
const MAX_DIGEST_BYTES=500000;
export const seoEditorialSignedPublicObservationsSaveShape={
 siteId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
 receipts:z.array(z.unknown()).min(1).max(SIGNED_PUBLIC_RECEIPT_BATCH_LIMIT)
};
type Result={receiptId:string;url:string;status:'synced'|'already_synced'|'already_native'|'held';reason?:string};
type Site={id:string;repository?:string|null;productionUrl:string;status:string};
type Inventory={complete:boolean;rejectedUrls:number;urls:string[]};
async function currentInventory(origin:string):Promise<Inventory>{
 try{return await fetchSitemapUrls({sitemapUrl:origin+'/sitemap.xml',targetOrigin:origin,discover:true});}
 catch{return fetchSitemapUrls({sitemapUrl:origin+'/sitemap-index.xml',targetOrigin:origin});}
}
const obj=(x:unknown):x is Record<string,any>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const decode=(doc:any)=>Object.fromEntries(Object.entries(doc?.fields??{}).map(([k,v])=>[k,value(v)]));
const stamp=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(v)&&Number.isFinite(Date.parse(v));
async function boundedHtml(response:Response):Promise<string>{
 if(!response.body||Number(response.headers.get('content-length')??0)>MAX_HTML)throw Error('public_body_limit');
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>MAX_HTML)throw Error('public_body_limit');chunks.push(r.value);}}
 finally{await reader.cancel().catch(()=>{});}
 return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
}
export async function currentSignedPublicSample(receipt:SignedPublicClefReceipt,site:Site,fetcher:typeof fetch=fetch){
 const p=receipt.payload,u=p.canonicalUrl,origin=new URL(site.productionUrl).origin;
 if(site.status!=='active'||site.id!==p.siteId||site.repository!==p.repository||nativeCohortOrigin(site)!=='supported'||
   publicArticleUrl(u,origin)!==u||articleRoute(u)==='utility'||p.bodyExtractorVersion!==(requiredPublicExtractorVersion(u)??null))return false;
 const path=decodeURIComponent(new URL(u).pathname);
 if(/(?:porn|jav|fuzoku|adult|actress|sexless|cheat|medical|diagnos|patient|personality|症例|人物|医療|病気)/i.test(path))return false;
 try{
  const response=await fetcher(u,{redirect:'error',signal:AbortSignal.timeout(10_000),headers:{accept:'text/html','user-agent':'editorial-triage/1'}});
  if(response.status!==200||response.url!==u||!response.headers.get('content-type')?.includes('text/html')||signedPublicNoindex(response.headers.get('x-robots-tag')??''))return false;
  const html=await boundedHtml(response);
  if(!signedPublicHtmlIdentity(html,u,p.bodyExtractorVersion))return false;
  const sample=finalDraftSample(u,origin,html,p.samplePolicyVersion);
  return signedReceiptMatchesCurrentSample(receipt,{siteId:site.id,repository:site.repository!,canonicalUrl:u,bodyExtractorVersion:requiredPublicExtractorVersion(u)??null},sample);
 }catch{return false;}
}
const result=(r:SignedPublicClefReceipt,status:Result['status'],reason?:string):Result=>({receiptId:r.payload.receiptId,url:r.payload.canonicalUrl,status,...(reason?{reason}:{})});
/** Current signed observations are not Task claims, delivery steps or
 * publication receipts. Preserve one exact site digest and one site CAS.
 * Private test dependency seam; the authenticated public tool supplies only
 * its strict input, never keys/reader/writer/fetcher. */
export function createSignedPublicObservationsWriter(deps:{keys:()=>PublicClefKeyring|null;site:(id:string)=>Promise<Site>;get:(id:string)=>Promise<any>;save:(id:string,triage:any,updateTime:string)=>Promise<any>;expectedName:(id:string)=>string;fetcher:typeof fetch;clock:()=>number;inventory:(origin:string)=>Promise<Inventory>}){
 return async(input:unknown)=>{
  const args=z.object(seoEditorialSignedPublicObservationsSaveShape).strict().parse(input);
  const started=deps.clock(),keys=deps.keys();
  if(!keys)throw Error('Signed public Clef verification key unavailable; no read or write');
  const receipts=args.receipts.map(r=>verifySignedPublicClefReceipt(r,keys,started));
  if(receipts.some(r=>!r||r.payload.siteId!==args.siteId))throw Error('Invalid signed public Clef receipt or scope');
  const incoming=receipts as SignedPublicClefReceipt[];
  if(new Set(incoming.map(r=>r.payload.canonicalUrl)).size!==incoming.length||new Set(incoming.map(r=>r.payload.receiptId)).size!==incoming.length)
   throw Error('Duplicate URL/receipt in signed public Clef batch');
  const site=await deps.site(args.siteId);
  if(site.id!==args.siteId||site.status!=='active'||nativeCohortOrigin(site)!=='supported'||
   incoming.some(r=>r.payload.repository!==site.repository||publicArticleUrl(r.payload.canonicalUrl,new URL(site.productionUrl).origin)!==r.payload.canonicalUrl))
   throw Error('Signed public Clef site scope mismatch');
  const doc=await deps.get(args.siteId);
  if(doc?.name!==deps.expectedName(args.siteId)||!stamp(doc.updateTime))throw Error('Canonical site digest identity/version unavailable');
  const data=decode(doc),triage=data.editorialTriage;
  if(data.siteId!==site.id||data.repository!==site.repository||data.productionUrl!==site.productionUrl||!obj(triage)||
   !Array.isArray(triage.queue)||!Array.isArray(triage.visits)||!stamp(triage.capturedAt))throw Error('Canonical site editorial digest unavailable');
  const existing=boundedSignedObservations(triage.signedPublicObservations,keys,started);
  const signedScope={siteId:site.id,repository:site.repository!,origin:new URL(site.productionUrl).origin};
  if(!existing||existing.length&&!signedOverlayMatchesScope(signedOverlayState(triage.signedPublicObservations,keys,started),triage.signedPublicScope,signedScope))throw Error('Prior signed public observations malformed or key/scope unavailable');
  const byUrl=new Map(existing.map(o=>[o.receipt.payload.canonicalUrl,o]));
  const allSamples=new Set<string>();
  for(const v of triage.visits){
   for(const sample of [v?.excerptSha,v?.legacyV1?.excerptSha,v?.lastNativeAttempt?.excerptSha])if(typeof sample==='string')allSamples.add(sample);
  }
  for(const q of triage.queue)if(typeof q?.excerptSha==='string')allSamples.add(q.excerptSha);
  for(const o of existing)for(const sha of [o.receipt.payload.excerptSha,...o.previousExcerptShas])allSamples.add(sha);
  const results=new Map<string,Result>(),eligible:SignedPublicClefReceipt[]=[],kinds=new Map<string,SignedPublicObservation['scopeKind']>(),priorProofs=new Map<string,string|null>(),renewals=new Set<string>();
  let inventory:Promise<Set<string>|null>|undefined;
  const inCurrentInventory=async(u:string)=>{
   inventory??=deps.inventory(new URL(site.productionUrl).origin).then(i=>i.complete===true&&i.rejectedUrls===0&&Array.isArray(i.urls)&&i.urls.length<=10000?new Set(i.urls):null).catch(()=>null);
   return (await inventory)?.has(u)===true;
  };
  for(const r of incoming){
   const p=r.payload,u=p.canonicalUrl,k=canonicalKey(u),prior=byUrl.get(u);
   if(prior&&prior.previousExcerptShas.length>=8&&prior.receipt.payload.receiptId!==p.receiptId){results.set(p.receiptId,result(r,'held','signed_observation_history_capacity'));continue;}
   const qs=triage.queue.filter((q:any)=>typeof q?.url==='string'&&canonicalKey(q.url)===k);
   const vs=triage.visits.filter((v:any)=>v?.key===k);
   if(prior?.receipt.payload.receiptId===p.receiptId){
    if(!sameSignedPublicReceipt(prior.receipt,r)||qs.length>1||vs.length>1||qs.length===1&&qs[0].url!==u){
     results.set(p.receiptId,result(r,'held','same_version_receipt_conflict'));continue;
    }
    if(currentSignedObservation(prior,qs[0],vs[0],started)){
     results.set(p.receiptId,result(r,'already_synced'));continue;
    }
    // Stale or later render-unavailable only: same immutable receipt, exact
    // prior grade/body/attempt/release witness, freshly recheck live public.
    // No native call and no append of the same excerpt to pending history.
    if(!signedObservationReusable(prior,qs[0],vs[0],started)||
      prior.scopeKind==='current_sitemap'&&!await inCurrentInventory(u)){
     results.set(p.receiptId,result(r,'held','signed_observation_renewal_scope_unverified'));continue;
    }
    renewals.add(p.receiptId);eligible.push(r);kinds.set(p.receiptId,prior.scopeKind);priorProofs.set(p.receiptId,prior.priorIdentitySha);continue;
   }
   // An unscored URL is admissible only via the same complete current sitemap
   // inventory as the ordinary daily task, fetched once per site batch.
   // A partial/conflicting historic identity is never repaired by a score.
   if(qs.length===0&&vs.length===0){
    if(!await inCurrentInventory(u)){results.set(p.receiptId,result(r,'held','current_complete_inventory_membership_unverified'));continue;}
    if(allSamples.has(p.excerptSha)||prior?.receipt.payload.fullSha===p.fullSha){results.set(p.receiptId,result(r,'held','already_assessed_or_attempted_sample'));continue;}
    eligible.push(r);allSamples.add(p.excerptSha);kinds.set(p.receiptId,'current_sitemap');priorProofs.set(p.receiptId,null);continue;
   }
   if(qs.length!==1||qs[0].url!==u||vs.length!==1){results.set(p.receiptId,result(r,'held','existing_exact_queue_scope_unavailable'));continue;}
   const old=vs[0],q=qs[0],policy=verifiedNativeReceiptPolicy(q,old,Date.parse(triage.capturedAt));
   if(old.fullSha===p.fullSha&&old.excerptSha===p.excerptSha&&knownSamplePolicy(old.samplePolicyVersion)===p.samplePolicyVersion){
    results.set(p.receiptId,result(r,policy===p.samplePolicyVersion&&old.valueRisk===p.valueRisk&&old.claimRisk===p.claimRisk?'already_native':'held',
     policy===p.samplePolicyVersion&&old.valueRisk===p.valueRisk&&old.claimRisk===p.claimRisk?undefined:'same_version_receipt_conflict'));continue;
   }
   if(allSamples.has(p.excerptSha)){results.set(p.receiptId,result(r,'held','already_assessed_or_attempted_sample'));continue;}
   if(prior?.receipt.payload.fullSha===p.fullSha){results.set(p.receiptId,result(r,'held','already_observed_full_version'));continue;}
   if(old.fullSha===p.fullSha&&!(policy===CLEF_SAMPLE_POLICY_V1&&p.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3&&
    old.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK&&!old.lastNativeAttempt&&old.excerptSha!==p.excerptSha)){
    results.set(p.receiptId,result(r,'held','same_body_policy_not_eligible'));continue;
   }
   const observedAt=new Date(started).toISOString(),priorIdentitySha=signedHistoricalIdentity(q,old);
   if(!priorIdentitySha||!signedOriginalScope({receipt:r,observedAt,scopeKind:'existing_queue',previousExcerptShas:[],priorIdentitySha},q,old)||old.lastNativeAttempt!==undefined||p.samplePolicyVersion===CLEF_SAMPLE_POLICY_V1&&(q.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3||old.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3)){
    results.set(p.receiptId,result(r,'held','historical_row_identity_or_policy_unverified'));continue;
   }
   eligible.push(r);allSamples.add(p.excerptSha);kinds.set(p.receiptId,'existing_queue');priorProofs.set(p.receiptId,priorIdentitySha);
  }
  // Bounded public reads, never another Firestore round trip per URL.
  let changed=0;
  for(let i=0;i<eligible.length;i+=4){
   const batch=eligible.slice(i,i+4);
   const checked=await Promise.all(batch.map(async r=>({r,ok:await currentSignedPublicSample(r,site,deps.fetcher),observedAt:new Date(deps.clock()).toISOString()})));
   for(const {r,ok,observedAt} of checked){
    const p=r.payload;if(!ok||Date.parse(observedAt)<Date.parse(p.scoredAt)){results.set(p.receiptId,result(r,'held','current_canonical_sample_unverified'));continue;}
    const previous=byUrl.get(p.canonicalUrl);
    if(previous&&Date.parse(previous.observedAt)>Date.parse(observedAt)){results.set(p.receiptId,result(r,'held','newer_observation_exists'));continue;}
    const previousExcerptShas=previous?(renewals.has(p.receiptId)?[...previous.previousExcerptShas]:[...previous.previousExcerptShas,previous.receipt.payload.excerptSha]):[];
    byUrl.set(p.canonicalUrl,{receipt:r,observedAt,scopeKind:kinds.get(p.receiptId)!,previousExcerptShas,priorIdentitySha:priorProofs.get(p.receiptId)??null});
    if(byUrl.size>SIGNED_PUBLIC_OBSERVATION_LIMIT||Buffer.byteLength(JSON.stringify([...byUrl.values()]))>SIGNED_PUBLIC_OBSERVATION_BYTES){
     if(previous)byUrl.set(p.canonicalUrl,previous);else byUrl.delete(p.canonicalUrl);
     results.set(p.receiptId,result(r,'held','signed_observation_capacity'));continue;
    }
    changed++;results.set(p.receiptId,result(r,'synced'));
   }
  }
  const observations=[...byUrl.values()].sort((a,b)=>a.receipt.payload.canonicalUrl.localeCompare(b.receipt.payload.canonicalUrl));
  if(changed){
   const next={...triage,signedPublicScope:signedScope,signedPublicObservations:observations};
   if(Buffer.byteLength(JSON.stringify({fields:{...doc.fields,editorialTriage:field(next)}}))>MAX_DIGEST_BYTES)
    throw Error('Signed public observation would exceed canonical digest capacity; no write');
   const saved=await deps.save(site.id,next,doc.updateTime),actual=saved?.fields?.editorialTriage?value(saved.fields.editorialTriage):null;
   if(saved?.name!==doc.name||!stamp(saved.updateTime)||saved.updateTime===doc.updateTime||
    (signedPublicCanonicalJson(actual?.signedPublicObservations)!==signedPublicCanonicalJson(observations)||signedPublicCanonicalJson(actual?.signedPublicScope)!==signedPublicCanonicalJson(signedScope)))
    throw Error('Signed public observation CAS response uncertain; read canonical digest before retry');
  }
  return {siteId:site.id,synced:changed,results:incoming.map(r=>results.get(r.payload.receiptId)),inventoryCaptureUnchanged:true};
 };
}

const receiptDigestPath=(id:string)=>'/seoPlanningDigests/'+id;
export const seoEditorialSignedPublicObservationsSave=createSignedPublicObservationsWriter({
 keys:publicClefKeys,site:async id=>siteRegistryGet({id}),get:id=>firestore(receiptDigestPath(id)),
 expectedName:id=>firestoreDocumentNameFor(routeFirestoreRequest(receiptDigestPath(id)),receiptDigestPath(id).slice(1)),
 save:(id,next,updateTime)=>firestore(receiptDigestPath(id)+'?updateMask.fieldPaths=editorialTriage&currentDocument.updateTime='+encodeURIComponent(updateTime),
  {method:'PATCH',body:JSON.stringify({fields:{editorialTriage:field(next)}})}),fetcher:fetch,clock:Date.now,inventory:currentInventory
});
