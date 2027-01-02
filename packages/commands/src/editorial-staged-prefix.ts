import { CLEF_SAMPLE_POLICY_V1, CLEF_SAMPLE_POLICY_V2, CLEF_SAMPLE_POLICY_V3, knownSamplePolicy, packReaderValueV3, readerValueV3ExpandedBytes, editorialNativeRequest, clefEnvelopeBytes, type ClefSamplePolicy } from './editorial-sample-policy.js';

import { MAX_ENCODED_PLANNING_DIGEST_BYTES } from './seo-planning-digest-capacity.js';

// Private integration candidate only; live activation requires complete cohort,
// mixed-reader/worker and encoded storage proof. No token, I/O or write here.
export type LegacyV1Receipt={at:string;scoredAt:string;fullSha:string;excerptSha:string;valueRisk:number;claimRisk:number;scoreRubricVersion:string;bodyExtractorVersion?:string};
export type NativeSampleReceipt={cached:false;inputTokens:number;estimatedNeurons:number;requestSha:string;responseSha:string;cardinality:number;ordinal:number};
export type LastNativeAttempt={at:string;fullSha:string;excerptSha:string;samplePolicyVersion:typeof CLEF_SAMPLE_POLICY_V2|typeof CLEF_SAMPLE_POLICY_V3;outcome:'uncertain'|'cached_unknown'};
type Candidate={url:string;excerpt:string;fullSha:string;excerptSha:string;samplePolicyVersion?:ClefSamplePolicy};
type Historical={at:string;scoredAt?:string;fullSha?:string;excerptSha?:string;valueRisk?:number;claimRisk?:number;scoreRubricVersion?:string;bodyExtractorVersion?:string;samplePolicyVersion?:ClefSamplePolicy;legacyV1?:LegacyV1Receipt;lastNativeAttempt?:LastNativeAttempt;nativeSampleReceipt?:NativeSampleReceipt;unavailable?:boolean;pendingScoreReason?:string};
type Row={observedAt:string;excerptSha:string;valueRisk:number;claimRisk:number;bodyExtractorVersion?:string;samplePolicyVersion?:ClefSamplePolicy};
const sha=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const risk=(x:unknown)=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const date=(x:unknown):number|null=>{if(typeof x!=='string')return null;const n=Date.parse(x);return Number.isFinite(n)&&new Date(n).toISOString()===x?n:null;};
export function validNativeSampleReceipt(n:unknown):n is NativeSampleReceipt {
  if(!n||typeof n!=='object'||Array.isArray(n))return false;
  const r=n as NativeSampleReceipt;
  const keys=['cached','inputTokens','estimatedNeurons','requestSha','responseSha','cardinality','ordinal'];
  return Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k))&&r.cached===false&&
    Number.isSafeInteger(r.inputTokens)&&r.inputTokens>0&&typeof r.estimatedNeurons==='number'&&Number.isFinite(r.estimatedNeurons)&&r.estimatedNeurons>=0&&
    r.estimatedNeurons===r.inputTokens*3455/1_000_000&&sha(r.requestSha)&&sha(r.responseSha)&&
    Number.isSafeInteger(r.cardinality)&&r.cardinality>=1&&r.cardinality<=4&&Number.isSafeInteger(r.ordinal)&&r.ordinal>=0&&r.ordinal<r.cardinality;
}
const nativeRubric='reader-value-v3';
export function strictV2OriginReceipt(v:Historical|undefined,q:Row|undefined,expectedExtractor:string|undefined,capturedAt:string,unique:boolean):ClefSamplePolicy|null {
  if(!unique||!q||!v||(v.unavailable!==undefined&&v.unavailable!==false)||v.pendingScoreReason!==undefined||v.scoreRubricVersion!==nativeRubric||
    !sha(v.fullSha)||!sha(v.excerptSha)||v.excerptSha!==q.excerptSha||v.at!==q.observedAt||v.valueRisk!==q.valueRisk||v.claimRisk!==q.claimRisk||
    !risk(v.valueRisk)||!risk(v.claimRisk)||v.bodyExtractorVersion!==q.bodyExtractorVersion||v.bodyExtractorVersion!==expectedExtractor)return null;
  const observed=date(v.at),scored=date(v.scoredAt),captured=date(capturedAt);
  if(observed===null||scored===null||captured===null||scored>observed||observed>captured)return null;
  const policy=knownSamplePolicy(v.samplePolicyVersion);
  if((policy===CLEF_SAMPLE_POLICY_V2||policy===CLEF_SAMPLE_POLICY_V3)&&(!validNativeSampleReceipt(v.nativeSampleReceipt)||Object.hasOwn(v,'lastNativeAttempt')))return null;
  if(policy===CLEF_SAMPLE_POLICY_V3&&(v.fullSha!==v.excerptSha||v.nativeSampleReceipt?.cardinality!==1||v.nativeSampleReceipt.ordinal!==0))return null;
  return policy!==null&&policy===knownSamplePolicy(q.samplePolicyVersion)?policy:null;
}
export function classifyV2Observation(s:Candidate,v:Historical|undefined,q:Row|undefined,expectedExtractor:string|undefined,capturedAt:string,unique:boolean,alreadyAssessed:ReadonlySet<string>):
 {kind:'reuse';policy:ClefSamplePolicy;valueRisk:number;claimRisk:number;scoredAt:string;legacyV1?:LegacyV1Receipt}|
 {kind:'native';legacyV1?:LegacyV1Receipt} | {kind:'blocked';reason:'unknown_source_policy'|'known_excerpt_without_exact_receipt'|'ambiguous_prior_state'|'invalid_v2_sample'} {
  if(s.samplePolicyVersion!==CLEF_SAMPLE_POLICY_V2||!sha(s.fullSha)||!sha(s.excerptSha)||readerValueV3ExpandedBytes([s.excerpt])===null)return {kind:'blocked',reason:'invalid_v2_sample'};
  if(!unique)return {kind:'blocked',reason:'ambiguous_prior_state'};
  if((v&&(knownSamplePolicy(v.samplePolicyVersion)===null||knownSamplePolicy(v.samplePolicyVersion)===CLEF_SAMPLE_POLICY_V3))||(q&&(knownSamplePolicy(q.samplePolicyVersion)===null||knownSamplePolicy(q.samplePolicyVersion)===CLEF_SAMPLE_POLICY_V3))||(v&&q&&knownSamplePolicy(v.samplePolicyVersion)!==knownSamplePolicy(q.samplePolicyVersion)))return {kind:'blocked',reason:'unknown_source_policy'};
  const policy=strictV2OriginReceipt(v,q,expectedExtractor,capturedAt,unique);
  if(policy&&v&&v.fullSha===s.fullSha&&v.excerptSha===s.excerptSha)return {kind:'reuse',policy,valueRisk:v.valueRisk!,claimRisk:v.claimRisk!,scoredAt:v.scoredAt!};
  // Never reissue known exact excerpt even if current full body, policy or
  // source authority differs. No old score is installed as a V2 grade.
  if(v?.excerptSha===s.excerptSha||q?.excerptSha===s.excerptSha||v?.legacyV1?.excerptSha===s.excerptSha||
     v?.lastNativeAttempt?.excerptSha===s.excerptSha||alreadyAssessed.has(s.excerptSha))return {kind:'blocked',reason:'known_excerpt_without_exact_receipt'};
  // Later V2 stores carry original legacy snapshot unchanged; D must validate
  // migration diagnostics separately. Do not invent proof from unknown rows.
  if(v?.legacyV1!==undefined){
    const l=v.legacyV1,at=date(l?.at),scored=date(l?.scoredAt),captured=date(capturedAt);
    if(!l||typeof l!=='object'||Object.keys(l).some(k=>!['at','scoredAt','fullSha','excerptSha','valueRisk','claimRisk','scoreRubricVersion','bodyExtractorVersion'].includes(k))||
      at===null||scored===null||captured===null||!(scored<=at&&at<=captured)||!sha(l.fullSha)||!sha(l.excerptSha)||!risk(l.valueRisk)||!risk(l.claimRisk)||l.scoreRubricVersion!==nativeRubric||
      (l.bodyExtractorVersion!==undefined&&typeof l.bodyExtractorVersion!=='string'))return {kind:'blocked',reason:'ambiguous_prior_state'};
    return {kind:'native',legacyV1:l};
  }
  if(policy===CLEF_SAMPLE_POLICY_V1&&v)return {kind:'native',legacyV1:{at:v.at,scoredAt:v.scoredAt!,fullSha:v.fullSha!,excerptSha:v.excerptSha!,valueRisk:v.valueRisk!,claimRisk:v.claimRisk!,scoreRubricVersion:v.scoreRubricVersion!,...(v.bodyExtractorVersion?{bodyExtractorVersion:v.bodyExtractorVersion}:{})}};
  return {kind:'native'};
}
export type NativePrefixStage<T extends {excerpt:string},N>={kind:'local';outcome:N}|{kind:'native';sample:T}|{kind:'blocked';reason:string};
export type NativeGroupResult<A>={kind:'success';answers:readonly A[];stopAfter?:string}|{kind:'attempted_failure';reason:string;cachedUnknown?:boolean}|{kind:'unattempted';reason:string};
// Every callback is owned by the one actual selected/fetched site window.
// Leading local outcomes may commit before a native group; interleaved ones
// remain staged until all earlier scoring rows have valid receipts. A blocked
// row is a barrier; later rows never start. On an attempted failure mark only
// that group's native members, never a later unattempted suffix.
export async function runStagedNativePrefix<T extends {excerpt:string;samplePolicyVersion?:ClefSamplePolicy},N,A>(
 stages:readonly NativePrefixStage<T,N>[], attempt:(group:readonly T[],expandedBytes:number,workflowBytes:number)=>Promise<NativeGroupResult<A>>,
 commitLocal:(s:N)=>void, commitGroup:(g:readonly T[],a:readonly A[])=>void,
 markFailed:(g:readonly T[],r:{reason:string;cachedUnknown?:boolean})=>void,
 advance:(index:number)=>void,
):Promise<{prefix:number;reason?:string}> {
  if(!Array.isArray(stages))return {prefix:0,reason:'invalid_stage'};
  const firstBlocked=stages.findIndex(s=>!s||s.kind==='blocked');
  const end=firstBlocked<0?stages.length:firstBlocked;
  const natives:{index:number;excerpt:string;sample:T;samplePolicyVersion?:ClefSamplePolicy}[]=[];
  for(let i=0;i<end;i++){const s=stages[i];if(s.kind==='native')natives.push({index:i,excerpt:s.sample.excerpt,sample:s.sample,...(s.sample.samplePolicyVersion?{samplePolicyVersion:s.sample.samplePolicyVersion}:{})});}
  const groups=packReaderValueV3(natives);
  if(!groups)return {prefix:0,reason:'invalid_stage'};
  let prefix=0;
  const localThrough=(endExclusive:number)=>{
    while(prefix<endExclusive){const s=stages[prefix];if(s.kind!=='local')throw Error('stage_prefix_not_local');commitLocal(s.outcome);advance(prefix++);}
  };
  for(const refs of groups){
    localThrough(refs[0].index);
    const group=refs.map(r=>r.sample);
    const policy=knownSamplePolicy(group[0].samplePolicyVersion);
    if(policy===null||group.some(s=>(knownSamplePolicy(s.samplePolicyVersion)===CLEF_SAMPLE_POLICY_V3)!==(policy===CLEF_SAMPLE_POLICY_V3)))return {prefix,reason:'invalid_stage'};
    const expanded=readerValueV3ExpandedBytes(group.map(s=>s.excerpt),policy);
    const workflow=Buffer.byteLength(JSON.stringify(editorialNativeRequest(group.map(s=>s.excerpt),policy)));
    if(expanded===null||expanded>clefEnvelopeBytes(policy)||workflow>clefEnvelopeBytes(policy))return {prefix,reason:'request_body_size'};
    const result=await attempt(group,expanded,workflow);
    if(result.kind==='unattempted')return {prefix,reason:result.reason};
    if(result.kind==='attempted_failure'){markFailed(group,result);return {prefix,reason:result.reason};}
    if(!Array.isArray(result.answers)||result.answers.length!==group.length||Array.from(result.answers).some(a=>a===undefined)){
      markFailed(group,{reason:'invalid_portal_response'});return {prefix,reason:'invalid_portal_response'};
    }
    commitGroup(group,result.answers);
    // All earlier native rows now committed. Apply local interleaving in
    // selected order; advance only this complete contiguous prefix.
    const last=refs.at(-1)!.index;
    while(prefix<=last){const s=stages[prefix];if(s.kind==='local')commitLocal(s.outcome);advance(prefix++);}
    if(result.stopAfter)return {prefix,reason:result.stopAfter};
  }
  localThrough(end);
  return firstBlocked<0?{prefix}:{prefix,reason:(stages[firstBlocked] as {reason?:string})?.reason??'invalid_stage'};
}

// Injected only by offline tests, not production config or worker stdin.
// The combined rollout must derive these from trusted cohort assignment and
// the existing full digest doc + actual encoded field() representation.
export type OfflineV2Draft={
  mode:'offline-v2-candidate';
  previouslyAssessedExcerptShas:ReadonlySet<string>;
  reserveStorage:(origin:string,prospective:unknown)=>boolean;
};

// Pure conservative bound using the *existing* full decoded document and its
// same field() encoder, not the smaller patch body. The additional bound is
// supplied by the combined reader/writer for all remaining routing metadata
// and the maximum source-scan patch; no guessed default. Missing/invalid
// inputs fail closed. Tests cover both full decoded and encoded boundaries.
export function reserveV2DigestCapacity(fullDecodedDoc:unknown,encodeField:(v:unknown)=>unknown,prospective:unknown,remainingBoundBytes:unknown):boolean {
  if(!fullDecodedDoc||typeof fullDecodedDoc!=='object'||Array.isArray(fullDecodedDoc)||typeof encodeField!=='function'||
    !Number.isSafeInteger(remainingBoundBytes)||Number(remainingBoundBytes)<0||!prospective||typeof prospective!=='object'||Array.isArray(prospective))return false;
  const {success,failure}=prospective as {success?:unknown;failure?:unknown};
  if(!success||typeof success!=='object'||!failure||typeof failure!=='object')return false;
  try{
    for(const triage of [success,failure]){
      const next={...(fullDecodedDoc as Record<string,unknown>),editorialTriage:triage};
      const fields={fields:Object.fromEntries(Object.entries(next).map(([k,v])=>[k,encodeField(v)]))};
      if(Math.max(Buffer.byteLength(JSON.stringify(next),'utf8'),Buffer.byteLength(JSON.stringify(fields),'utf8'))+Number(remainingBoundBytes)>MAX_ENCODED_PLANNING_DIGEST_BYTES)return false;
    }
    return true;
  }catch{return false;}
}

// Conservative *measured* increment for the bounded remainder of one ordinary
// site run. Does not reserve arbitrary future documents or score a page.
// The caller still projects the exact existing D routing metadata and exact
// admission witness into both prospective snapshots; this covers additional
// possible rows, cursor/attempt/counter growth and array punctuation. Existing
// source-scan fallback is excluded from V2 admission. A 32 ASCII char sizing
// placeholder exceeds every finite unit-risk / nonnegative safe-integer JSON
// spelling and its Firestore encoding; a 64 ASCII char marker placeholder
// exceeds all current fixed policy/rubric/body-extractor/deferral values.
// URL bound uses the existing canonical public pathname max300 and exact
// HTTPS ASCII origin. All secret/user data and network I/O remain excluded.
export function editorialV2StorageReserveBound(origin:string,selectedLimit:number,encodeField:(v:unknown)=>unknown):number|null {
  try{
    if(typeof origin!=='string'||typeof encodeField!=='function'||!Number.isSafeInteger(selectedLimit)||selectedLimit<1||selectedLimit>64)return null;
    const u=new URL(origin);if(u.origin!==origin||u.protocol!=='https:'||u.username||u.password||u.port||!/^https:\/\/[a-z0-9.-]+$/.test(origin))return null;
    const h='f'.repeat(64),key='f'.repeat(32),marker='x'.repeat(64),num='x'.repeat(32),time='9999-12-31T23:59:59.999Z',url=origin+'/'+'x'.repeat(299);
    const legacy={at:time,scoredAt:time,fullSha:h,excerptSha:h,valueRisk:num,claimRisk:num,scoreRubricVersion:marker,bodyExtractorVersion:marker};
    const nativeSampleReceipt={cached:false,inputTokens:num,estimatedNeurons:num,requestSha:h,responseSha:h,cardinality:num,ordinal:num};
    const visit={key,at:time,fullSha:h,excerptSha:h,valueRisk:num,claimRisk:num,scoredAt:time,unavailable:true,scoreRubricVersion:marker,bodyExtractorVersion:marker,samplePolicyVersion:marker,pendingScoreReason:marker,...(origin==='https://the-annotated-world.pages.dev'?{annotatedCollection:{url,observedAt:time}}:{}),routingObservation:{inventorySeenAt:time,lastKnownReleaseAt:num},legacyV1:legacy,lastNativeAttempt:{at:time,fullSha:h,excerptSha:h,samplePolicyVersion:marker,outcome:marker},nativeSampleReceipt};
    const queue={url,observedAt:time,excerptSha:h,valueRisk:num,claimRisk:num,bodyExtractorVersion:marker,samplePolicyVersion:marker};
    const repeat=<T>(x:T)=>Array.from({length:selectedLimit},()=>x);
    const worst={queue:repeat(queue),visits:repeat(visit),cursor:url,routeCursors:{article:url,unknown:url},samplePolicyDeferredCursors:{article:key,unknown:key},samplePolicyDeferrals:{known_excerpt_without_exact_receipt:num,ambiguous_prior_state:num,unknown_source_policy:num},
      queueRouting:{heldScoreKeys:repeat(key),manualHoldKeys:repeat(key),policyVersion:marker,rubricVersion:marker,capturedAt:time,inventoryComplete:true,heldLookupComplete:true,releaseLookupComplete:true,unscoredInInventory:num,heldInScope:num},
      renderDiagnostics:Object.fromEntries(['sensitive_path_excluded','http_3xx','http_4xx','http_5xx','http_other','non_html','noindex','body_unavailable','body_too_large','body_read_error','extractor_unavailable_or_insufficient_visible_text','fetch_timeout','fetch_error',...(origin==='https://the-annotated-world.pages.dev'?['non_article_collection']:[])].map(r=>[r,num])),
      capturedAt:time,status:marker,reason:marker,stopCause:marker,inventoryCount:num,attempted:num,scored:num,reused:num,deferred:num,inputTokens:num,estimatedNeurons:num,batchLimit:num,recentReleasePriority:num,eligibleCount:num,excludedCount:num,taskSuppressed:num,scoreRequestAttemptsByCardinality:[num,num,num,num],releasePrioritySingletonAttempts:num,releasePrioritySingletonScored:num,
      // Additional row-bound witness content; exact site/repo/revision/cutover
      // strings are included in the caller's prospective full admission proof.
      samplePolicyAdmission:{url,observedAt:time,scoredAt:time,fullSha:h,excerptSha:h,policy:marker,native:nativeSampleReceipt}};
    const raw=JSON.stringify(worst),encoded=JSON.stringify({fields:{editorialTriage:encodeField(worst)}});
    return Math.max(Buffer.byteLength(raw,'utf8'),Buffer.byteLength(encoded,'utf8'));
  }catch{return null;}
}
