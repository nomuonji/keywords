// Policy choice is reviewed code, not an input schema or caller option.
// Empty by design until normal reader, writer, worker and capacity admission
// have been independently verified. No environment-variable override.
import { CLEF_SAMPLE_POLICY_V1, CLEF_SAMPLE_POLICY_V2 } from './editorial-sample-policy.js';
import { validNativeSampleReceipt, editorialV2StorageReserveBound, reserveV2DigestCapacity, type NativeSampleReceipt } from './editorial-staged-prefix.js';
import { CLEF_REPAIR_MAX_VALUE_RISK, CLEF_REPAIR_RUBRIC, hasCompatibleRepairEvidence, verifiedNativeReceiptPolicy, requiredPublicExtractorVersion } from './editorial-repair-queue.js';
import type { EditorialTriage } from './editorial-public-triage.js';

import { MAX_ENCODED_PLANNING_DIGEST_BYTES } from './seo-planning-digest-capacity.js';

export type EditorialSampleCohortEntry = Readonly<{
  siteId:string; repository:string; origin:string; revision:string; cutoverAt:string;
  phase:'public_only'|'public_and_worker';
  // Optional only for compatibility readers. A production writer must have
  // one exact, independently reviewed target proof before it can score V2.
  pilot?:EditorialSamplePilotProof;
}>;
export type EditorialSamplePilotProof=Readonly<{
  version:1; url:string; utcDay:string; authoritativePublishedAt:string;
  preMaterialObservedAt:string; sourcePublishedAt:string; priorObservedAt:string;
  priorFullSha:string; priorExcerptSha:string; priorBodyExtractorVersion?:string;
  prospectiveV2ExcerptSha:string; prospectiveV2EscapedBytes:number;
  sourcePublicationSha:string; previousSourceRevision:string;
  authoritativeEvidenceSha:string; protectedHistorySha:string; historyThroughAt:string;
  priorAssessedExcerptShas:readonly string[];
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
// A review-approved fixed UTC day protects even an ambiguous post-native CAS:
// the existing once-daily durable allocation prevents a second run that day;
// no fresh V2 is admitted on a later day. Updating a reviewed target proof is
// a separate code review after a real attempt journal/readback reconciliation.
const dayShape=/^\d{4}-\d{2}-\d{2}$/;
const commit=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const pilotKeys=['version','url','utcDay','authoritativePublishedAt','preMaterialObservedAt','sourcePublishedAt','priorObservedAt','priorFullSha','priorExcerptSha','prospectiveV2ExcerptSha','prospectiveV2EscapedBytes','sourcePublicationSha','previousSourceRevision','authoritativeEvidenceSha','protectedHistorySha','historyThroughAt','priorAssessedExcerptShas'] as const;
export function validateReviewedPilotProof(entry:EditorialSampleCohortEntry,keyForUrl:(u:string)=>string,validArticle:(u:string,o:string)=>boolean):EditorialSamplePilotProof|null{
  const p=entry.pilot;
  if(!p||typeof p!=='object'||Array.isArray(p)||p.version!==1||!pilotKeys.every(k=>Object.hasOwn(p,k))||
     Object.keys(p).some(k=>!(pilotKeys as readonly string[]).includes(k)&&k!=='priorBodyExtractorVersion')||
     typeof p.url!=='string'||!validArticle(p.url,entry.origin)||!/^[a-f0-9]{32}$/.test(keyForUrl(p.url))||
     !dayShape.test(p.utcDay)||!date(p.utcDay+'T00:00:00.000Z')||
     !date(entry.cutoverAt)||!date(p.authoritativePublishedAt)||!date(p.preMaterialObservedAt)||!date(p.sourcePublishedAt)||!date(p.priorObservedAt)||!date(p.historyThroughAt)||p.historyThroughAt.slice(0,10)!==p.utcDay||
     !(Date.parse(p.preMaterialObservedAt)<Date.parse(p.authoritativePublishedAt)&&Date.parse(entry.cutoverAt)<Date.parse(p.authoritativePublishedAt)&&
       Date.parse(p.authoritativePublishedAt)<=Date.parse(p.sourcePublishedAt)&&Date.parse(p.sourcePublishedAt)<=Date.parse(p.priorObservedAt)&&
       Date.parse(p.priorObservedAt)<=Date.parse(p.historyThroughAt)&&Date.parse(p.historyThroughAt)<Date.parse(p.utcDay+'T23:59:59.999Z'))||
     ![p.priorFullSha,p.priorExcerptSha,p.prospectiveV2ExcerptSha,p.authoritativeEvidenceSha,p.protectedHistorySha].every(v=>typeof v==='string'&&hash.test(v))||
     ![p.sourcePublicationSha,p.previousSourceRevision].every(v=>typeof v==='string'&&commit.test(v))||p.sourcePublicationSha===p.previousSourceRevision||
     p.priorBodyExtractorVersion!==requiredPublicExtractorVersion(p.url)||
     !Number.isSafeInteger(p.prospectiveV2EscapedBytes)||p.prospectiveV2EscapedBytes<=2500||p.prospectiveV2EscapedBytes>10800||
     !Array.isArray(p.priorAssessedExcerptShas)||p.priorAssessedExcerptShas.length<1||p.priorAssessedExcerptShas.length>64||
     Array.from(p.priorAssessedExcerptShas).some(v=>typeof v!=='string'||!hash.test(v))||
     new Set(p.priorAssessedExcerptShas).size!==p.priorAssessedExcerptShas.length||
     !p.priorAssessedExcerptShas.includes(p.priorExcerptSha)||p.priorAssessedExcerptShas.includes(p.prospectiveV2ExcerptSha))return null;
  return Object.freeze({...p,priorAssessedExcerptShas:Object.freeze([...p.priorAssessedExcerptShas])});
}
// A reviewed target remains protected even if its admission fails or the
// one reviewed UTC day is over. Other ordinary V1 rows are not promoted.
// The context is minted only by the code-owned config and current existing
// scheduled scope/doc; the test fixture cannot mint production authority.
type PilotExecutionSnapshot={
  previous:EditorialTriage|undefined; documentVersion?:string; origin:string; now:number; budgetDay?:string;
  inventoryComplete:boolean; heldLookupComplete:boolean|undefined; releaseLookupComplete:boolean|undefined;
  visibleKeys:ReadonlySet<string>; blockedKeys:ReadonlySet<string>; manualHoldKeys:ReadonlySet<string>; latestReleaseAt?:number;
};
type PilotInput={
  site:Identity; registeredActive:boolean; gscRegistered:boolean; now:number; budgetDay:string;
  previous:EditorialTriage|undefined; documentVersion?:string; fullDecodedDoc?:unknown; rawEncodedFields?:Record<string,unknown>; encodedDocBytes?:number;
  inventoryComplete:boolean; heldLookupComplete:boolean; releaseLookupComplete:boolean;
  visibleKeys:ReadonlySet<string>; blockedKeys:ReadonlySet<string>; manualHoldKeys:ReadonlySet<string>;
  latestReleaseAt?:number; keyForUrl:(u:string)=>string; validArticle:(u:string,o:string)=>boolean;
  encodeField:(v:unknown)=>unknown;
};
export type ReviewedPilotContext=Readonly<{
  entry:EditorialSampleCohortEntry; proof:EditorialSamplePilotProof; permitFreshNative:boolean;
  reserveStorage:(prospective:unknown)=>boolean; snapshotIdentity:(previous:EditorialTriage|undefined,documentVersion:string|undefined,origin:string)=>boolean; snapshotMatches:(actual:PilotExecutionSnapshot)=>boolean;
}>;
const reviewedPilotContexts=new WeakSet<object>();
export function isReviewedPilotContext(value:unknown):value is ReviewedPilotContext{
  return !!value&&typeof value==='object'&&reviewedPilotContexts.has(value);
}
// Pure evidence validation for offline fixtures only; a fixture is never
// registered in reviewedPilotContexts. Code-owned production wrapper below
// is the only producer accepted by the normal scheduled triage.
export function reviewedPilotEvidence(entry:EditorialSampleCohortEntry,input:PilotInput):ReviewedPilotContext|null{
  const p=validateReviewedPilotProof(entry,input.keyForUrl,input.validArticle);
  if(!p||!matchReviewedEditorialCohort(input.site,[entry],input.now))return null;
  const previous=input.previous,key=input.keyForUrl(p.url),captured=Date.parse(previous?.capturedAt??'');
  let permit=false,bound:number|null=null,docSnapshot:unknown,rawFieldsSnapshot:Record<string,unknown>|undefined;
  const encodeField=input.encodeField;
  // Bind admission to the exact already-read digest and actual complete
  // scope from which it was minted. No caller can reuse a valid context on
  // an altered previous row, inventory, hold, release or daily allocation.
  // Capture plain immutable strings, not mutable caller Sets or objects.
  const roster=(keys:ReadonlySet<string>)=>JSON.stringify([...keys].sort());
  let snapshot:Readonly<{previous:string|undefined;visible:string;blocked:string;manual:string;version?:string;day:string;latestReleaseAt?:number;at:number;inventory:boolean;held:boolean;release:boolean}>|null=null;
  try{snapshot=Object.freeze({previous:JSON.stringify(previous),visible:roster(input.visibleKeys),blocked:roster(input.blockedKeys),
    manual:roster(input.manualHoldKeys),version:input.documentVersion,day:input.budgetDay,latestReleaseAt:input.latestReleaseAt,
    at:input.now,inventory:input.inventoryComplete,held:input.heldLookupComplete,release:input.releaseLookupComplete});}catch{}
  const snapshotIdentity=(prior:EditorialTriage|undefined,version:string|undefined,origin:string):boolean=>{
    if(!snapshot||origin!==entry.origin||version!==snapshot.version)return false;
    try{return JSON.stringify(prior)===snapshot.previous;}catch{return false;}
  };
  const snapshotMatches=(actual:PilotExecutionSnapshot):boolean=>{
    if(!snapshot||!actual||!snapshotIdentity(actual.previous,actual.documentVersion,actual.origin)||actual.budgetDay!==snapshot.day||
       !Number.isFinite(actual.now)||!Number.isFinite(new Date(actual.now).getTime())||actual.now<snapshot.at||
       new Date(actual.now).toISOString().slice(0,10)!==snapshot.day||
       actual.inventoryComplete!==snapshot.inventory||actual.heldLookupComplete!==snapshot.held||
       actual.releaseLookupComplete!==snapshot.release||actual.latestReleaseAt!==snapshot.latestReleaseAt)return false;
    try{return roster(actual.visibleKeys)===snapshot.visible&&
      roster(actual.blockedKeys)===snapshot.blocked&&roster(actual.manualHoldKeys)===snapshot.manual;}catch{return false;}
  };
  const reserveStorage=(prospective:unknown):boolean=>{
    if(!permit||bound===null||!rawFieldsSnapshot||!prospective||typeof prospective!=='object')return false;
    if(!reserveV2DigestCapacity(docSnapshot,encodeField,prospective,bound))return false;
    try{
      const outcomes=prospective as {success:unknown;failure:unknown};
      // Keep original raw Firestore fields untouched; value()/field() may
      // not roundtrip representations it does not decode. Replace only the
      // existing editorialTriage field in both exact projected outcomes.
      return [outcomes.success,outcomes.failure].every(next=>Buffer.byteLength(JSON.stringify({
        fields:{...rawFieldsSnapshot,editorialTriage:encodeField(next)}
      }),'utf8')+bound!<=MAX_ENCODED_PLANNING_DIGEST_BYTES);
    }catch{return false;}
  };
  const full=input.fullDecodedDoc as {siteId?:unknown;repository?:unknown;productionUrl?:unknown;editorialTriage?:unknown}|undefined;
  let sameDoc=false;try{sameDoc=!!full&&full.siteId===entry.siteId&&full.repository===entry.repository&&exactOrigin(full.productionUrl)===entry.origin&&JSON.stringify(full.editorialTriage)===JSON.stringify(previous);}catch{}
  if(snapshot&&sameDoc&&input.registeredActive===true&&input.gscRegistered===true&&input.inventoryComplete===true&&input.heldLookupComplete===true&&input.releaseLookupComplete===true&&
     input.budgetDay===p.utcDay&&new Date(input.now).toISOString().slice(0,10)===p.utcDay&&Date.parse(p.historyThroughAt)<=input.now&&
     previous&&['sampled','partial','skipped'].includes(previous.status)&&date(previous.capturedAt)&&captured<=input.now&&input.now-captured<=2*86400000&&
     typeof input.documentVersion==='string'&&input.documentVersion.length>0&&
     input.fullDecodedDoc&&typeof input.fullDecodedDoc==='object'&&!Array.isArray(input.fullDecodedDoc)&&
     input.rawEncodedFields&&typeof input.rawEncodedFields==='object'&&!Array.isArray(input.rawEncodedFields)&&
     Number.isSafeInteger(input.encodedDocBytes)&&input.encodedDocBytes!>0&&
     input.visibleKeys.has(key)&&!input.blockedKeys.has(key)&&!input.manualHoldKeys.has(key)&&
     previous.queueRouting&&hasCompatibleRepairEvidence(previous.queueRouting.policyVersion)&&previous.queueRouting.rubricVersion===CLEF_REPAIR_RUBRIC&&
     previous.queueRouting.capturedAt===previous.capturedAt&&previous.queueRouting.inventoryComplete===true&&
     Array.isArray(previous.queueRouting.manualHoldKeys)&&!previous.queueRouting.manualHoldKeys.includes(key)&&
     Array.isArray(previous.queueRouting.heldScoreKeys)&&!previous.queueRouting.heldScoreKeys.includes(key)&&
     [previous.queueRouting.manualHoldKeys,previous.queueRouting.heldScoreKeys].every(list=>list.every(x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x))&&new Set(list).size===list.length)&&
     Array.isArray(previous.queue)&&Array.isArray(previous.visits)&&!Object.hasOwn(previous,'samplePolicyAdmission')){
    const q=previous.queue.filter(q=>q&&typeof q.url==='string'&&input.keyForUrl(q.url)===key);
    const v=previous.visits.filter(v=>v&&v.key===key),routingObservation=v[0]?.routingObservation;
    if(q.length===1&&v.length===1&&q[0].url===p.url&&q[0].observedAt===p.priorObservedAt&&
       q[0].excerptSha===p.priorExcerptSha&&v[0].fullSha===p.priorFullSha&&v[0].pendingScoreReason===undefined&&
       !Object.hasOwn(v[0],'lastNativeAttempt')&&!Object.hasOwn(v[0],'legacyV1')&&!Object.hasOwn(v[0],'nativeSampleReceipt')&&
       verifiedNativeReceiptPolicy(q[0],v[0],captured)===CLEF_SAMPLE_POLICY_V1&&
       routingObservation&&routingObservation.inventorySeenAt===previous.capturedAt&&
       (!Object.hasOwn(routingObservation,'lastKnownReleaseAt')||
        (typeof routingObservation.lastKnownReleaseAt==='number'&&Number.isSafeInteger(routingObservation.lastKnownReleaseAt)&&routingObservation.lastKnownReleaseAt>0&&routingObservation.lastKnownReleaseAt<=Date.parse(p.priorObservedAt)))&&
       (input.latestReleaseAt===undefined||Number.isSafeInteger(input.latestReleaseAt)&&input.latestReleaseAt>0&&input.latestReleaseAt<=Date.parse(p.priorObservedAt))){
      try{
        bound=editorialV2StorageReserveBound(entry.origin,64,encodeField);
        if(bound!==null&&bound>0&&input.encodedDocBytes!+bound<=MAX_ENCODED_PLANNING_DIGEST_BYTES){
          // Snapshot only the already-read bounded document. A later local
          // mutation of the caller's object cannot shrink the capacity proof.
          const serialized=JSON.stringify(input.fullDecodedDoc),rawSerialized=JSON.stringify({fields:input.rawEncodedFields});
          if(Buffer.byteLength(serialized,'utf8')+bound<=MAX_ENCODED_PLANNING_DIGEST_BYTES&&Buffer.byteLength(rawSerialized,'utf8')===input.encodedDocBytes){
            docSnapshot=JSON.parse(serialized);rawFieldsSnapshot=JSON.parse(rawSerialized).fields;
            permit=true;
            permit=reserveStorage({success:previous,failure:previous});
          }
        }
      }catch{/* no native; ordinary non-target V1 remains available */}
    }
  }
  return Object.freeze({entry:Object.freeze({...entry,pilot:p}),proof:p,permitFreshNative:permit,reserveStorage,snapshotIdentity,snapshotMatches});
}
export function scheduledReviewedEditorialPilot(input:PilotInput):ReviewedPilotContext|null{
  const entry=editorialSampleCohort(input.site,input.now);
  if(!entry)return null;
  const result=reviewedPilotEvidence(entry,input);
  if(result)reviewedPilotContexts.add(result);
  return result;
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
