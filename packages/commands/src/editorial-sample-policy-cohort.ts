// Policy choice is reviewed code, not an input schema or caller option.
// Empty by design until normal reader, writer, worker and capacity admission
// have been independently verified. No environment-variable override.
import { CLEF_SAMPLE_POLICY_V2 } from './editorial-sample-policy.js';
import { validNativeSampleReceipt, type NativeSampleReceipt } from './editorial-staged-prefix.js';
import { CLEF_REPAIR_MAX_VALUE_RISK, verifiedNativeReceiptPolicy } from './editorial-repair-queue.js';
import type { EditorialTriage } from './editorial-public-triage.js';

export type EditorialSampleCohortEntry = Readonly<{
  siteId:string; repository:string; origin:string; revision:string; cutoverAt:string;
  phase:'public_only'|'public_and_worker';
}>;
export type EditorialSampleAdmission = Readonly<{
  version:1; siteId:string; repository:string; origin:string; revision:string; cutoverAt:string;
  policy:typeof CLEF_SAMPLE_POLICY_V2; url:string; observedAt:string; scoredAt:string;
  fullSha:string; excerptSha:string;
  native:Readonly<NativeSampleReceipt>;
}>;
const COHORT:readonly EditorialSampleCohortEntry[]=Object.freeze([]);
const siteIdShape=/^[a-zA-Z0-9_-]{1,100}$/;
const repoShape=/^nomuonji\/[A-Za-z0-9_.-]{1,100}$/;
const revisionShape=/^[a-zA-Z0-9_.-]{1,100}$/;
const hash=/^[a-f0-9]{64}$/;
const date=(s:unknown):s is string=>typeof s==='string'&&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)&&
  Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString()===s;
const exactOrigin=(s:unknown):string|null=>{
  if(typeof s!=='string')return null;
  try{
    const u=new URL(s);
    if(u.protocol!=='https:'||!/^(?:[a-z0-9-]+\.)+antonbase\.com$/.test(u.hostname)||
       u.username||u.password||u.port||u.search||u.hash||!(s===u.origin||s===u.origin+'/'))return null;
    return u.origin;
  }catch{return null;}
};
type Identity={id:string;repository:string;productionUrl:string};
// Pure validation for fixtures and the internal reviewed config. Merely
// passing an entry to this helper proves no authority. Runtime callers use
// editorialSampleCohort, which has no caller-supplied configuration.
export function matchReviewedEditorialCohort(site:Identity,entries:readonly EditorialSampleCohortEntry[],now:number):EditorialSampleCohortEntry|null{
  if(!site||!Number.isFinite(now)||typeof site.id!=='string'||!siteIdShape.test(site.id)||
     typeof site.repository!=='string'||!repoShape.test(site.repository))return null;
  const origin=exactOrigin(site.productionUrl);
  if(!origin||!Array.isArray(entries))return null;
  const candidates=entries.filter(e=>e&&(e.siteId===site.id||e.repository===site.repository||e.origin===origin));
  if(candidates.length!==1)return null;
  const row=candidates[0];
  if(row.siteId!==site.id||row.repository!==site.repository||row.origin!==origin||
     typeof row.revision!=='string'||!revisionShape.test(row.revision)||
     !date(row.cutoverAt)||Date.parse(row.cutoverAt)>now||
     !['public_only','public_and_worker'].includes(row.phase))return null;
  return Object.freeze({...row});
}
export function editorialSampleCohort(site:Identity,now=Date.now()):EditorialSampleCohortEntry|null{
  return matchReviewedEditorialCohort(site,COHORT,now);
}
const admissionKeys=['version','siteId','repository','origin','revision','cutoverAt','policy','url','observedAt','scoredAt','fullSha','excerptSha','native'] as const;
const nativeKeys=['cached','inputTokens','estimatedNeurons','requestSha','responseSha','cardinality','ordinal'] as const;
// The admission witness is only a small projection of a real committed
// V2 q/visit, not authority or an editorial score. The caller uses the
// existing same-document CAS after the real metered result. It must never
// fabricate it from a cached result, historic V1, task history, or a no-send.
export function verifiedEditorialSampleAdmission(entry:EditorialSampleCohortEntry,raw:EditorialTriage,witness:unknown,
    keyForUrl:(s:string)=>string,validArticle:(s:string,o:string)=>boolean,now:number):EditorialSampleAdmission|null{
  if(!entry||!raw||!witness||typeof witness!=='object'||Array.isArray(witness)||
     Object.keys(witness).length!==admissionKeys.length||!admissionKeys.every(k=>Object.hasOwn(witness,k)))return null;
  const w=witness as EditorialSampleAdmission,captured=Date.parse(raw.capturedAt??'');
  if(w.version!==1||w.siteId!==entry.siteId||w.repository!==entry.repository||w.origin!==entry.origin||
     w.revision!==entry.revision||w.cutoverAt!==entry.cutoverAt||w.policy!==CLEF_SAMPLE_POLICY_V2||
     !date(entry.cutoverAt)||!date(raw.capturedAt)||!date(w.observedAt)||!date(w.scoredAt)||
     !Number.isFinite(now)||captured>now||now-captured>2*86400000||!['sampled','partial','skipped'].includes(raw.status)||
     captured-Date.parse(w.observedAt)>=30*86400000||
     (w.observedAt!==raw.capturedAt&&raw.reason!==undefined&&raw.reason!=='recently_checked_or_deferred')||
     Date.parse(w.scoredAt)<Date.parse(entry.cutoverAt)||w.scoredAt!==w.observedAt||
     Date.parse(w.observedAt)>captured||typeof w.url!=='string'||!validArticle(w.url,entry.origin)||
     typeof w.fullSha!=='string'||!hash.test(w.fullSha)||typeof w.excerptSha!=='string'||!hash.test(w.excerptSha)||
     !validNativeSampleReceipt(w.native)||!Array.isArray(raw.queue)||!Array.isArray(raw.visits))return null;
  const k=keyForUrl(w.url);
  const routing=raw.queueRouting;
  if(!/^[a-f0-9]{32}$/.test(k)||!routing||routing.capturedAt!==raw.capturedAt||routing.inventoryComplete!==true||
     !Array.isArray(routing.heldScoreKeys)||!Array.isArray(routing.manualHoldKeys)||
     [routing.heldScoreKeys,routing.manualHoldKeys].some(keys=>keys.some(x=>typeof x!=='string'||!/^[a-f0-9]{32}$/.test(x))||new Set(keys).size!==keys.length||keys.includes(k)))return null;
  if(w.observedAt===raw.capturedAt&&(!Number.isSafeInteger(raw.scored)||raw.scored<w.native.cardinality||
     !Number.isSafeInteger(raw.attempted)||raw.attempted<w.native.cardinality||
     !Number.isSafeInteger(raw.inputTokens)||raw.inputTokens!<w.native.inputTokens||
     typeof raw.estimatedNeurons!=='number'||!Number.isFinite(raw.estimatedNeurons)||raw.estimatedNeurons<w.native.estimatedNeurons||
     !Array.isArray(raw.scoreRequestAttemptsByCardinality)||raw.scoreRequestAttemptsByCardinality.length!==4||
     raw.scoreRequestAttemptsByCardinality.some(n=>!Number.isSafeInteger(n)||n<0)||raw.scoreRequestAttemptsByCardinality[w.native.cardinality-1]<1))return null;
  const rows=raw.queue.filter(q=>q&&typeof q.url==='string'&&keyForUrl(q.url)===k);
  const visits=raw.visits.filter(v=>v&&v.key===k);
  if(rows.length!==1||visits.length!==1)return null;
  const q=rows[0],v=visits[0];
  if(q.url!==w.url||q.observedAt!==w.observedAt||v.at!==w.observedAt||v.scoredAt!==w.scoredAt||
     v.fullSha!==w.fullSha||v.excerptSha!==w.excerptSha||v.pendingScoreReason!==undefined||
     v.routingObservation?.inventorySeenAt!==raw.capturedAt||
     verifiedNativeReceiptPolicy(q,v,captured)!==CLEF_SAMPLE_POLICY_V2)return null;
  // Writer stores this exact bounded group meter on a real uncached commit
  // and clears lastNativeAttempt on success. The two copies must agree.
  // A cached/uncertain attempt, absent or malformed receipt blocks admission;
  // neither tuple is a signed score or a substitute for actual source/owner.
  const nativeVisit=v as typeof v&{nativeSampleReceipt?:unknown;lastNativeAttempt?:unknown};
  const native=nativeVisit.nativeSampleReceipt;
  if(Object.hasOwn(nativeVisit,'lastNativeAttempt')||!validNativeSampleReceipt(native)||
     nativeKeys.some(k=>native[k]!==w.native[k]))return null;
  const r=v.routingObservation;if(!r)return null;
  const last=r.lastKnownReleaseAt;
  if(Object.hasOwn(r,'lastKnownReleaseAt')&&
    (typeof last!=='number'||!Number.isSafeInteger(last)||last<=0||last>Date.parse(w.observedAt)||last>captured))return null;
  return Object.freeze({...w,native:Object.freeze({...w.native})});
}
export type EditorialSamplePolicyContext = Readonly<{
  version:1; siteId:string; repository:string; origin:string; revision:string; cutoverAt:string;
  candidateSamplePolicyVersion:typeof CLEF_SAMPLE_POLICY_V2;
  sourceCapturedAt:string; admission:EditorialSampleAdmission;
}>;
// The already-read scoped digest supplies the exact current worklist,
// storage preflight and immutable source witness. Context only selects the
// candidate sample; tasks/claim/optimization/source proof remain mandatory.
export function admittedEditorialSamplePolicyContext(entry:EditorialSampleCohortEntry,raw:EditorialTriage,
    witness:unknown,scope:any,storageAdmitted:boolean,keyForUrl:(s:string)=>string,validArticle:(s:string,o:string)=>boolean,
    now:number):EditorialSamplePolicyContext|null{
  if(!entry||!raw||entry.phase!=='public_and_worker'||storageAdmitted!==true||
     !['digest','site_tasks_verified'].includes(scope?.status))return null;
  const e=scope.scopedRepairQueue?.evidenceCoverage;
  if(scope.scopedRepairQueue?.capturedAt!==raw.capturedAt||!scope.scopedRepairQueue?.counts||
     e?.inventoryComplete!==true||e.heldLookupComplete!==true||e.releaseLookupComplete!==true||
     (scope.status==='site_tasks_verified'&&scope.sourceCapturedAt!==raw.capturedAt))return null;
  const admission=verifiedEditorialSampleAdmission(entry,raw,witness,keyForUrl,validArticle,now);
  if(!admission)return null;
  const counts=scope.scopedRepairQueue.counts;
  if(['actionable','recheck','clefPassCurrent','held'].some(k=>typeof counts[k]!=='number'||!Number.isSafeInteger(counts[k])||counts[k]<0)||
     counts.actionable+counts.clefPassCurrent<1||!Array.isArray(scope.activeReviewQueue)||counts.actionable!==scope.activeReviewQueue.length)return null;
  const key=keyForUrl(admission.url),q=raw.queue.find(row=>row&&typeof row.url==='string'&&keyForUrl(row.url)===key);
  if(!q)return null;
  if(q.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK){
    const active=scope.activeReviewQueue.filter((row:any)=>row&&typeof row.url==='string'&&keyForUrl(row.url)===key);
    if(counts.actionable<1||active.length!==1||active[0].url!==q.url||active[0].observedAt!==q.observedAt||
       active[0].fullSha!==admission.fullSha||active[0].excerptSha!==q.excerptSha||active[0].samplePolicyVersion!==q.samplePolicyVersion||
       active[0].bodyExtractorVersion!==q.bodyExtractorVersion||active[0].valueRisk!==q.valueRisk||active[0].claimRisk!==q.claimRisk)return null;
  }else{
    // A scoped projection does not list a pass URL. Do not use an apparent
    // aggregate current pass after on-demand hold changes to prove this row.
    if(scope.status!=='digest'||raw.queueRouting?.heldLookupComplete!==true||raw.queueRouting?.releaseLookupComplete!==true||
       counts.clefPassCurrent<1||scope.activeReviewQueue.some((row:any)=>row&&typeof row.url==='string'&&keyForUrl(row.url)===key))return null;
  }
  return Object.freeze({version:1,siteId:entry.siteId,repository:entry.repository,origin:entry.origin,
    revision:entry.revision,cutoverAt:entry.cutoverAt,candidateSamplePolicyVersion:CLEF_SAMPLE_POLICY_V2,
    sourceCapturedAt:raw.capturedAt,admission});
}
