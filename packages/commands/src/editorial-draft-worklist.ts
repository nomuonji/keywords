import { signedOrdinaryRequest, signedOrdinaryNativeProjection, publicClefKeys } from './editorial-signed-public-observation.js';
import { signedPublicHtmlIdentity } from './editorial-signed-public-render.js';
import { hasRecordedSeoTaskRefusal } from './seo-task-refusal.js';
import { checkResumedEditingBinding,matchingResumedNative,type TrustedResumeEvidence } from './editorial-resume-evidence.js';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { articleRoute, canonicalKey, publicArticleUrl, samplePlainBody, finalDraftSample, type ReviewCandidate } from './editorial-public-triage.js';
import { CLEF_REPAIR_MAX_VALUE_RISK, isNativeRepairRubric, requiredPublicExtractorVersion } from './editorial-repair-queue.js';
import { CLEF_SAMPLE_POLICY_V1, CLEF_SAMPLE_POLICY_V2, CLEF_SAMPLE_POLICY_V3, knownSamplePolicy, editorialNativeRequest, readerValueV3ExpandedBytes, clefV3InputTokenCeiling, type ClefSamplePolicy } from './editorial-sample-policy.js';

type Version = { siteId:string; taskId:string; canonicalUrl:string; origin:string; revision:string; workerRun:string };
type Source = { observedAt:string; excerptSha:string; bodyExtractorVersion?:string; sourceSamplePolicyVersion?:ClefSamplePolicy; sourceFullSha?:string; sourceRevision?:string };
type Basis = 'source_text'|'rendered_html';
type Assignment = {actor:string; claimedAt:string; expiresAt:string; taskRevision:number};
type Sample = NonNullable<ReturnType<typeof finalDraftSample>> & {basis?:Basis; rawTextSha?:string; assignment?:Assignment; candidateSamplePolicyVersion?:ClefSamplePolicy};
export type WorkerDraftReview = Version & {basis?:Basis; rawTextSha?:string; assignment?:Assignment; source:Source; candidateSamplePolicyVersion?:ClefSamplePolicy; repository?:string; candidateArtifactSha?:string; fullSha:string; excerptSha:string; valueRisk:number; claimRisk:number};

// Supplied only by the existing independently authorized worker/cohort boundary,
// not JSON stdin. V1 is the default and no live V2 assignment is enabled here.
// `assessedExcerptShas` and `assessedFullShas` are independently established
// complete prior sets for this target at assignment, not guesses from a
// current queue/history. A new sampler is not permission to regrade old text.
// The saved witness is an actual protected execution record, never history text.
type TrustedAssignmentBinding = {version:Version; repository:string; currentTask:Readonly<Record<string,unknown>>;
 expectedTaskRevision:number; workerActor:string; basis:Basis; candidateArtifactSha:string; sourceRevision:string};
// The actual native invocation witness is captured by the independently
// authorized caller from the execution result, not from the record envelope.
// Even a valid sample WeakMap entry cannot manufacture this witness.
type NativeInvocationWitness = {version:Version; repository:string; candidateArtifactSha:string; sourceRevision:string;
 sourceFullSha:string; sourceExcerptSha:string; sourceSamplePolicyVersion:ClefSamplePolicy; fullSha:string; excerptSha:string;
 checkedAt:string; assignment:Assignment; request:{nonSensitive:boolean;excerpts:string[]}; response:unknown};
export type TrustedDraftPolicyContext = {
 candidatePolicy:typeof CLEF_SAMPLE_POLICY_V2; siteId:string; cutoverAt:string;
 byUrl:ReadonlyMap<string,{binding:TrustedAssignmentBinding; sourceRow:SourceRow; priorAssessmentComplete:true; assessedExcerptShas:readonly string[]; assessedFullShas:readonly string[];
   native?:NativeInvocationWitness;
   saved?:{review:WorkerDraftReview; request:{nonSensitive:boolean;excerpts:string[]}; response:unknown;
     checkedAt:string; assignment:Assignment; sourceFullSha:string; sourceRevision:string; repository:string; candidateArtifactSha:string; historyAt?:string}}>
};
type SourceRow=ReviewCandidate & {fullSha?:string};
type TrustedDraftEvidence=NonNullable<ReturnType<TrustedDraftPolicyContext['byUrl']['get']>>;
type AcceptanceVerifier=(html:string,url:string,checks:readonly {url:string;containsText:string;internalLinks:readonly string[]}[])=>void;
const requiresRenderedSource=(version:string|undefined)=>version==='library-editorial-v1'||version==='qualification-doc-body-v1'||version==='job-world-profile-v1';
const risk=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
const hex=(v:string)=>/^[0-9a-f]{64}$/.test(v);
const immutableRevision=(v:unknown):v is string=>typeof v==='string'&&/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(v);
const sameAssignment=(a:Assignment|undefined,b:Assignment|undefined)=>!!a&&!!b&&a.actor===b.actor&&a.claimedAt===b.claimedAt&&a.expiresAt===b.expiresAt&&a.taskRevision===b.taskRevision;
const same=(a:Version,b:Version)=>a.siteId===b.siteId&&a.taskId===b.taskId&&a.canonicalUrl===b.canonicalUrl&&a.origin===b.origin&&a.revision===b.revision&&a.workerRun===b.workerRun;
const sourcePolicy=(a:Source|undefined)=>a&&(Object.hasOwn(a,'samplePolicyVersion')||(a.sourceFullSha!==undefined&&(typeof a.sourceFullSha!=='string'||!hex(a.sourceFullSha)))||(a.sourceRevision!==undefined&&!immutableRevision(a.sourceRevision)))?null:knownSamplePolicy(a?.sourceSamplePolicyVersion);
const rowPolicy=(a:ReviewCandidate)=>knownSamplePolicy(a.samplePolicyVersion);
const candidatePolicy=(s:Sample|undefined)=>{
 if(!s)return null;
 const sampled=knownSamplePolicy(s.samplePolicyVersion),claimed=knownSamplePolicy(s.candidateSamplePolicyVersion);
 return sampled!==null&&claimed!==null&&sampled===claimed?sampled:null;
};
const sourceMatches=(a:Source,b:ReviewCandidate,requiredVersion?:string)=>!!a&&!!b&&sourcePolicy(a)!==null&&sourcePolicy(a)===rowPolicy(b)&&a.observedAt===b.observedAt&&a.excerptSha===b.excerptSha&&(!requiredVersion||(a.bodyExtractorVersion===requiredVersion&&b.bodyExtractorVersion===requiredVersion));
const exactSource=(a:Source,b:SourceRow,legacyFull?:string)=>sourceMatches(a,b,requiredPublicExtractorVersion(b.url))&&a.bodyExtractorVersion===b.bodyExtractorVersion&&hex(a.excerptSha)&&Number.isFinite(Date.parse(a.observedAt))&&typeof b.fullSha==='string'&&hex(b.fullSha)&&(a.sourceFullSha??legacyFull)===b.fullSha;
const exactNativeRequest=(request:any)=>!!request&&typeof request==='object'&&Object.keys(request).length===2&&Object.hasOwn(request,'nonSensitive')&&Object.hasOwn(request,'excerpts')&&request.nonSensitive===true&&Array.isArray(request.excerpts)&&request.excerpts.length===1&&typeof request.excerpts[0]==='string';
const nativeV2=(response:any)=>isNativeRepairRubric(response)&&response.cached===false&&Number.isSafeInteger(response.inputTokens)&&response.inputTokens>0&&typeof response.estimatedNeurons==='number'&&Number.isFinite(response.estimatedNeurons)&&response.estimatedNeurons===response.inputTokens*3455/1000000&&
 Object.keys(response).length===10&&['mode','model','advisoryOnly','cached','inputTokens','estimatedNeurons','check','rubricVersion','primaryRisk','results'].every(k=>Object.hasOwn(response,k))&&
 Array.isArray(response.results)&&response.results.length===1&&response.results[0]&&Object.keys(response.results[0]).length===2&&Object.hasOwn(response.results[0],'valueRisk')&&Object.hasOwn(response.results[0],'claimRisk');
const sha=(text:string)=>createHash('sha256').update(text).digest('hex');
const standardTokenCeiling=(policy:ClefSamplePolicy,excerpt:string)=>{
 if(policy!==CLEF_SAMPLE_POLICY_V3)return 24576;
 const expanded=readerValueV3ExpandedBytes([excerpt],policy);
 return expanded===null?0:clefV3InputTokenCeiling(expanded,Buffer.byteLength(JSON.stringify(editorialNativeRequest([excerpt],policy)),'utf8'));
};
const standardNative=(policy:ClefSamplePolicy,request:unknown,excerpt:string,response:any)=>
  isDeepStrictEqual(request,editorialNativeRequest([excerpt],policy))&&isNativeRepairRubric(response)&&response.cached===false&&
  Number.isSafeInteger(response.inputTokens)&&response.inputTokens>0&&response.inputTokens<=standardTokenCeiling(policy,excerpt)&&
  response.estimatedNeurons===response.inputTokens*3455/1_000_000&&Array.isArray(response.results)&&response.results.length===1&&
  response.results[0]&&Object.keys(response.results[0]).length===2&&risk(response.results[0].valueRisk)&&risk(response.results[0].claimRisk)&&
  (policy===CLEF_SAMPLE_POLICY_V3?response.samplePolicyVersion===policy&&Object.keys(response).length===11:!Object.hasOwn(response,'samplePolicyVersion')&&Object.keys(response).length===10)&&
  ['mode','model','advisoryOnly','cached','inputTokens','estimatedNeurons','check','rubricVersion','primaryRisk','results'].every(k=>Object.hasOwn(response,k));
type SignedNativeScope={scope:{siteId:string;repository:string;canonicalUrl:string;bodyExtractorVersion:string|null};fullSha:string;excerptSha:string;windows:readonly {from:number;to:number}[];now:number};
const hasSignedField=(value:unknown,key:string)=>!!value&&typeof value==='object'&&Object.hasOwn(value,key);
const hasSignedNative=(request:unknown,response:unknown)=>hasSignedField(request,'receiptContext')||hasSignedField(response,'publicReceipt');
function normalNative(policy:ClefSamplePolicy,request:unknown,excerpt:string,response:any,proof?:SignedNativeScope):boolean{
 if(!hasSignedNative(request,response))return standardTokenCeiling(policy,excerpt)===24576&&standardNative(policy,request,excerpt,response);
 if(!proof)return false;
 const projected=signedOrdinaryNativeProjection(request,response,proof.scope,{fullSha:proof.fullSha,excerptSha:proof.excerptSha,excerpt},policy,proof.windows,proof.now);
 return !!projected&&standardNative(policy,projected.request,excerpt,projected.response);
}
function signedScope(v:Version,repository:string,sample:{fullSha:string;excerptSha:string},windows:SignedNativeScope['windows'],now:number):SignedNativeScope{
 return {scope:{siteId:v.siteId,repository,canonicalUrl:v.canonicalUrl,bodyExtractorVersion:requiredPublicExtractorVersion(v.canonicalUrl)??null},fullSha:sample.fullSha,excerptSha:sample.excerptSha,windows,now};
}
const assignmentWindow=(a:Pick<Assignment,'claimedAt'|'expiresAt'>)=>({from:Date.parse(a.claimedAt),to:Date.parse(a.expiresAt)});
function trustedEvidence(v:Version, context:TrustedDraftPolicyContext|undefined):TrustedDraftEvidence|null{
 if(!context||context.candidatePolicy!==CLEF_SAMPLE_POLICY_V2||context.siteId!==v.siteId||!Number.isFinite(Date.parse(context.cutoverAt))||Date.parse(context.cutoverAt)>Date.now()||!(context.byUrl instanceof Map))return null;
 const e=context.byUrl.get(v.canonicalUrl),row=e?.sourceRow;
 if(!e||!e.binding||!isDeepStrictEqual(v,e.binding.version)||e.priorAssessmentComplete!==true||!row||row.url!==v.canonicalUrl||(rowPolicy(row)===null||rowPolicy(row)===CLEF_SAMPLE_POLICY_V3)||!hex(row.excerptSha)||!Number.isFinite(Date.parse(row.observedAt))||!risk(row.valueRisk)||row.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK||!risk(row.claimRisk)||typeof row.fullSha!=='string'||!hex(row.fullSha)||!Array.isArray(e.assessedExcerptShas)||!Array.isArray(e.assessedFullShas))return null;
 const hashes=new Set<string>();
 for(const hash of e.assessedExcerptShas){if(typeof hash!=='string'||!hex(hash)||hashes.has(hash))return null;hashes.add(hash);}
 const fulls=new Set<string>();
 for(const hash of e.assessedFullShas){if(typeof hash!=='string'||!hex(hash)||fulls.has(hash))return null;fulls.add(hash);}
 if(!hashes.has(row.excerptSha)||!fulls.has(row.fullSha))return null;
 return e;
}

// Compare the proposed envelope to independently acquired canonical inputs.
// Equality alone never creates authority; the code-owned context is required
// to originate outside stdin from the actual authorized execution. If the
// existing boundary cannot supply this exact task snapshot/artifact, V2 is
// unavailable. Do not continue with a self-consistent fabricated proposal.
function boundInput(input:any,e:TrustedDraftEvidence):any|null{
 const b=e.binding,t=b.currentTask,v=b.version,basis=input?.basis??'rendered_html';
 const raw=basis==='rendered_html'?input?.finalHtml:basis==='source_text'?input?.finalText:null;
 if(!t||!v||!isDeepStrictEqual(input?.version,v)||!isDeepStrictEqual(input?.currentTask,t)||
    input.expectedTaskRevision!==b.expectedTaskRevision||input.workerActor!==b.workerActor||
    typeof b.repository!=='string'||!/^[-.\w]+\/[-.\w]+$/.test(b.repository)||t.repo!==b.repository||
    !immutableRevision(v.revision)||!immutableRevision(b.sourceRevision)||basis!==b.basis||
    typeof b.candidateArtifactSha!=='string'||!hex(b.candidateArtifactSha)||typeof raw!=='string'||sha(raw)!==b.candidateArtifactSha)return null;
 return {...input,version:v,currentTask:t,expectedTaskRevision:b.expectedTaskRevision,workerActor:b.workerActor};
}
const exactSourceRevision=(s:Source,b:Pick<TrustedAssignmentBinding,'sourceRevision'>)=>s.sourceRevision===b.sourceRevision;
// The CLI supplies its existing pure generated-page verifier, not a boolean
// from stdin. Direct library calls without that verifier cannot certify a
// rendered V2/frozen record with actual target checks. Plain source remains
// advisory and still needs the ordinary real-render release verification.
function boundAcceptance(input:any,verify?:AcceptanceVerifier):boolean {
 const checks=input.currentTask.acceptanceChecks.filter((c:any)=>c.url===input.version.canonicalUrl);
 if(input.basis==='source_text'||!checks.length)return true;
 if(typeof verify!=='function')return false;
 try{verify(input.finalHtml.slice(0,2_000_000),input.version.canonicalUrl,checks);return true;}catch{return false;}
}

// Check facts from an already-authorized caller's CURRENT canonical task read.
 // An stdin envelope cannot authenticate the caller or establish a service role.
function activeSourceAssignment(input:any,expiredOnly=false,now=Date.now()):Assignment|null {
 const t=input.currentTask,v=input.version,c=t?.executionClaim,cp=t?.gitOperationCheckpoint;
 if(!t||t.id!==v.taskId||t.siteId!==v.siteId||!Array.isArray(t.targetUrls)||!t.targetUrls.includes(v.canonicalUrl)
    ||t.status!=='in_progress'||!Number.isSafeInteger(t.revision)||t.revision<1||t.revision!==input.expectedTaskRevision
    ||!Array.isArray(t.history)||t.history.some((h:any)=>typeof h?.event!=='string')||hasRecordedSeoTaskRefusal(t)
    ||!Object.hasOwn(t,'gitOperationCheckpoint')||(cp!==null&&(!cp||cp.runId!==v.workerRun||!['started','handoff_intent'].includes(cp.phase)))
    ||t.deliveryHandoff?.state!=='none'||!c||typeof input.workerActor!=='string'||!input.workerActor.trim()
    ||c.actor!==input.workerActor||c.runId!==v.workerRun||!(Date.parse(c.claimedAt)<=now)
    ||(expiredOnly?!(Date.parse(c.claimedAt)<=Date.parse(c.expiresAt)&&Date.parse(c.expiresAt)<=now):!(Date.parse(c.expiresAt)>now)))return null;
 // Lease recovery is only a diagnostic for an unstarted, still-owned edit.
 // Do not classify an ambiguous/progressed/released ticket by a stale lease.
 if(expiredOnly&&(cp!==null||t.completedAt!==null||t.resultCommitSha!==null
    ||t.deploymentVerification?.status!=='pending'||t.deploymentVerification?.checkedAt!==null
    ||t.deploymentVerification?.deployedCommitSha!==null
    ||['headSha','baseSha','prNumber','prUrl','branch','handedOffAt'].some(k=>t.deliveryHandoff?.[k]!==null)))return null;
 if(expiredOnly){
   const seen=new Set<string>(),seenDecodedPaths=new Set<string>();
   for(const target of t.targetUrls){
     if(typeof target!=='string'||publicArticleUrl(target,v.origin)!==target)return null;
     const key=canonicalKey(target);
     // Keep the ordinary URL identity check, but do not count two
     // different spellings of the same decoded path as distinct targets.
     let decodedPath:string;
     try {decodedPath=decodeURIComponent(new URL(target).pathname).replace(/\/+$/,'');}
     catch{return null;}
     if(!key||seen.has(key)||seenDecodedPaths.has(decodedPath))return null;
     seen.add(key);
     seenDecodedPaths.add(decodedPath);
   }
 }
 return {actor:c.actor,claimedAt:c.claimedAt,expiresAt:c.expiresAt,taskRevision:t.revision};
}

// Both V2 editing bases and frozen V1 use the stronger current-task guard.
// Ordinary V1 remains byte compatible. Canonical scope, terminal fields and
// no-refusal are required before accepting a new-policy assignment.
function strictAssignment(input:any,now=Date.now()):Assignment|null {
 const a=activeSourceAssignment(input,false,now),t=input?.currentTask,v=input?.version;
 if(!a||!v||![v.siteId,v.taskId,v.workerRun].every(x=>typeof x==='string'&&x.trim()===x&&x.length)||
    typeof v.revision!=='string'||!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(v.revision)||
    t.completedAt!==null||t.resultCommitSha!==null||t.deploymentVerification?.status!=='pending'||
    t.deploymentVerification?.checkedAt!==null||t.deploymentVerification?.deployedCommitSha!==null||
    t.recoveryRequired||!Array.isArray(t.acceptanceChecks)||!t.acceptanceChecks.every((check:any)=>check&&typeof check.url==='string'&&t.targetUrls.includes(check.url)&&typeof check.containsText==='string'&&Array.isArray(check.internalLinks)&&check.internalLinks.every((url:any)=>typeof url==='string'))||
    ['headSha','baseSha','prNumber','prUrl','branch','handedOffAt'].some(k=>t.deliveryHandoff?.[k]!==null))return null;
 const seen=new Set<string>(),decoded=new Set<string>();
 for(const u of t.targetUrls){
   if(typeof u!=='string'||publicArticleUrl(u,v.origin)!==u)return null;
   const key=canonicalKey(u);let path:string;try{path=decodeURIComponent(new URL(u).pathname).replace(/\/+$/,'');}catch{return null;}
   if(!key||seen.has(key)||decoded.has(path))return null;seen.add(key);decoded.add(path);
 }
 return a;
}
const verifiedV2Edit=new WeakMap<Sample,{version:Version;sourceRow:SourceRow;assignment:Assignment;binding:Pick<TrustedAssignmentBinding,'repository'|'sourceRevision'|'candidateArtifactSha'>;native?:NativeInvocationWitness;cutoverAt:string}>();
// V2 dispatch samples are never returned by the ordinary sample/record path.
// Only the independently witnessed private record may use them.
const verifiedMixedDispatch=new WeakMap<Sample,{version:Version;review:WorkerDraftReview;sourceRow:SourceRow;sourceFullSha:string}>();

// A local worker attestation, not proof that a caller is the active worker. The
// coordinator must separately obtain the real current version/claim and an
// independently resolved source snapshot; do not populate these from the receipt.
function editingSample(input:any,expiredOnly=false,policy:ClefSamplePolicy=CLEF_SAMPLE_POLICY_V1,now=Date.now()):Sample|null {
 const v=input?.version;
 if(!v||typeof v.canonicalUrl!=='string'||typeof v.origin!=='string'||input.nonSensitive!==true||publicArticleUrl(v.canonicalUrl,v.origin)!==v.canonicalUrl||articleRoute(v.canonicalUrl)==='utility')return null;
 if(expiredOnly&&input.basis!=='source_text')return null;
 if(input.basis===undefined||input.basis==='rendered_html'){
   if(typeof input.finalHtml!=='string'||input.finalText!==undefined||input.sourceProof!==undefined)return null;
   return finalDraftSample(v.canonicalUrl,v.origin,input.finalHtml,policy);
 }
 if(input.basis!=='source_text'||input.finalHtml!==undefined||typeof input.finalText!=='string')return null;
 // These known article boundaries are established by the actual renderer,
 // not a hand-prepared plain-text excerpt or an older unmarked raw source.
 if(requiresRenderedSource(requiredPublicExtractorVersion(v.canonicalUrl)))return null;
 const p=input.sourceProof, txt=input.finalText, assignment=activeSourceAssignment(input,expiredOnly,now);
 if(!assignment)return null;
 if(!p?.version||!same(v,p.version)||![v.siteId,v.taskId,v.workerRun].every(id=>typeof id==='string'&&id.trim())||!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(v.revision)
    ||p.completeInPublicationOrder!==true||p.publicArticleConfirmed!==true||Buffer.byteLength(txt)>500000
    ||/^\s*---(?:\r?\n|$)/.test(txt)||/<\/?[a-z][\w:-]*(?:\s|\/?>)/i.test(txt))return null;
 const rawTextSha=createHash('sha256').update(txt).digest('hex');
 if(!hex(p.rawTextSha??'')||rawTextSha!==p.rawTextSha)return null;
 const body=samplePlainBody(txt,policy);if(!body||body.fullSha!==p.fullSha)return null;
 return {...body,basis:'source_text',rawTextSha,assignment,excerptSha:createHash('sha256').update(body.excerpt).digest('hex')};
}

// Ordinary approved full review: the local helper consumes the already obtained exact actionable row and current task.
// Like the legacy worker path, this is not an authentication or publication authority. A caller cannot select a window.
const verifiedOrdinaryEdit=new WeakMap<Sample,{version:Version;source:Source;row:SourceRow;repository:string;artifactSha:string;nativeRequest:ReturnType<typeof editorialNativeRequest>|NonNullable<ReturnType<typeof signedOrdinaryRequest>>}>();
// Only the ordinary verified rendered candidate may opt in to a signed request.
// The old V1/V2/V3 unsigned output is unchanged.
export function draftNativeRequest(sample:Sample){
 const verified=verifiedOrdinaryEdit.get(sample)?.nativeRequest;
 return verified?structuredClone(verified):editorialNativeRequest([sample.excerpt],knownSamplePolicy(sample.candidateSamplePolicyVersion)!);
}
function checkedOrdinaryNative(sample:Sample,request:unknown,response:unknown,now:number,assignment=sample.assignment){
 const b=verifiedOrdinaryEdit.get(sample),policy=candidatePolicy(sample);
 if(!b||!assignment||!policy||!isDeepStrictEqual(request,b.nativeRequest))return false;
 return normalNative(policy,request,sample.excerpt,response,signedScope(b.version,b.repository,sample,[assignmentWindow(assignment)],now));
}
const verifiedOrdinaryDispatch=new WeakMap<Sample,{version:Version;row:SourceRow;review:WorkerDraftReview}>();
// A resumed sample is still only a preview until the actual new invocation is independently bound.
const verifiedResumedNative=new WeakMap<Sample,{request:unknown;response:unknown}|null>();

// A fresh native review after the existing ordinary stale/unleased reclaim.
// This is deliberately separate from historical receipt replay. The actual
// authorized caller supplies the before-read and successful CAS envelopes and
// its retained prior-attempt journal; these are local attestations, not auth.
const reclaimObject=(v:any):boolean=>!!v&&typeof v==='object'&&!Array.isArray(v);
const reclaimExact=(v:any,keys:string[])=>reclaimObject(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const reclaimTime=(v:any):number=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v?Date.parse(v):NaN;
const reclaimId=(v:any):v is string=>typeof v==='string'&&v.length>0&&v.length<=120&&v.trim()===v&&!/[;\r\n]/.test(v);
const reclaimLeaseMinutes=(start:number,end:number)=>Number.isInteger((end-start)/60000)&&(end-start)/60000>=15&&(end-start)/60000<=180;
function reclaimClaimExpiry(detail:any,runId:string,at:number):number{
 const prefix='Claimed execution with ephemeral run '+runId+'; lease expires ';
 if(typeof detail!=='string'||!detail.startsWith(prefix)||!detail.endsWith('.'))return NaN;
 const end=reclaimTime(detail.slice(prefix.length,-1));
 return reclaimLeaseMinutes(at,end)?end:NaN;
}
const reclaimOmit=(v:any,keys:string[])=>Object.fromEntries(Object.entries(v).filter(([k])=>!keys.includes(k)));
const reclaimMisses=new Set(['editorial_review_unmet','editorial_review_below_quality_target','editorial_needs_rewrite_ready']);
function reclaimReceipt(e:any,now:number):any|null {
 if(!reclaimExact(e,['request','rawResponse','receivedAt'])||!(reclaimTime(e.receivedAt)<=now)||e.rawResponse?.isError!==false||
    !Array.isArray(e.rawResponse.content)||e.rawResponse.content.length!==1||e.rawResponse.content[0]?.type!=='text'||
    typeof e.rawResponse.content[0].text!=='string'||!reclaimObject(e.rawResponse.structuredContent))return null;
 try{return isDeepStrictEqual(JSON.parse(e.rawResponse.content[0].text),e.rawResponse.structuredContent)?e.rawResponse.structuredContent:null;}catch{return null;}
}
function reclaimUnstarted(t:any):boolean{
 return !!t&&t.status==='in_progress'&&t.gitOperationCheckpointRequired===true&&t.gitOperationCheckpoint===null&&
  (!Object.hasOwn(t,'recoveryRequired')||t.recoveryRequired===false)&&t.completedAt===null&&t.resultCommitSha===null&&
  t.deliveryHandoff?.state==='none'&&['branch','headSha','baseSha','prNumber','prUrl','handedOffAt','updatedAt'].every(k=>t.deliveryHandoff[k]===null)&&
  t.deliveryHandoff.lastError===''&&t.deliveryHandoff.validationSummary===''&&
  t.deploymentVerification?.status==='pending'&&t.deploymentVerification.checkedAt===null&&t.deploymentVerification.deployedCommitSha===null&&
  !hasRecordedSeoTaskRefusal(t);
}
function reclaimFreshAssignment(input:any,a:Assignment,dispatch:boolean):boolean{
 try{
  const e=input?.normalReclaimEvidence,t=input?.currentTask,v=input?.version,now=Date.now();
  if(!reclaimExact(e,['before','claim','priorAttemptsComplete','priorAttempts'])||e.priorAttemptsComplete!==true||
     !Array.isArray(e.priorAttempts)||!Array.isArray(input.normalPriorAttempts)||e.priorAttempts.length>64||
     !isDeepStrictEqual(input.normalPriorAttempts.slice(0,e.priorAttempts.length),e.priorAttempts))return false;
  const old=reclaimReceipt(e.before,now),claimed=reclaimReceipt(e.claim,now),r=e.claim?.request,c=claimed?.executionClaim,previous=old?.executionClaim;
  const beforeAt=reclaimTime(e.before?.receivedAt),claimAt=reclaimTime(e.claim?.receivedAt),started=reclaimTime(c?.claimedAt),expires=reclaimTime(c?.expiresAt);
  if(!reclaimUnstarted(old)||!reclaimUnstarted(claimed)||!reclaimExact(e.before.request,['id'])||e.before.request.id!==t.id||
     !reclaimExact(r,['id','expectedRevision','actor','runId','leaseMinutes'])||r.id!==t.id||r.expectedRevision!==old.revision||
     !Number.isSafeInteger(old.revision)||old.revision<1||claimed.revision!==old.revision+1||
     !reclaimId(r.actor)||!reclaimId(r.runId)||r.runId.length<8||r.actor!==a.actor||r.runId!==v.workerRun||
     !Number.isInteger(r.leaseMinutes)||r.leaseMinutes<15||r.leaseMinutes>180||
     !reclaimExact(c,['actor','runId','claimedAt','heartbeatAt','expiresAt'])||c.actor!==r.actor||c.runId!==r.runId||
     c.heartbeatAt!==c.claimedAt||claimed.updatedAt!==c.claimedAt||!(beforeAt<=started&&started<=claimAt&&claimAt<expires&&expires-started===r.leaseMinutes*60000)||
     !(reclaimTime(old.createdAt)<=reclaimTime(old.updatedAt)&&reclaimTime(old.updatedAt)<=beforeAt)||
     !Array.isArray(old.history)||!old.history.length||old.history.length>=99||!Array.isArray(claimed.history)||claimed.history.length!==old.history.length+1||
     !isDeepStrictEqual(claimed.history.slice(0,-1),old.history)||old.id!==t.id||old.siteId!==v.siteId||old.repo!==t.repo||
     old.taskType!=='revise'||!Array.isArray(old.articleIds)||old.articleIds.length>1||!old.articleIds.every((id:any)=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id))||
     !isDeepStrictEqual(old.targetUrls,[v.canonicalUrl])||!isDeepStrictEqual(old.targetUrls,t.targetUrls)||!isDeepStrictEqual(old.articleIds,t.articleIds)||
     !isDeepStrictEqual(reclaimOmit(old,['revision','updatedAt','executionClaim','history','auditRunId','recoveryRequired']),reclaimOmit(claimed,['revision','updatedAt','executionClaim','history','auditRunId','recoveryRequired']))||
     claimed.recoveryRequired!==false||!reclaimId(claimed.auditRunId))return false;
  const oldEvents=new Set(['proposed','ready','issued','worker_claimed','worker_claim_refreshed','allocation_classified',...reclaimMisses]);
  let last=reclaimTime(old.createdAt);
  for(const h of old.history){
   const time=reclaimTime(h?.at);
   if(!reclaimExact(h,['event','actor','detail','at'])||!oldEvents.has(h.event)||!reclaimId(h.actor)||typeof h.detail!=='string'||
      !(last<=time&&time<=reclaimTime(old.updatedAt)))return false;
   last=time;
  }
  const oldClaims=old.history.filter((h:any)=>h.event==='worker_claimed');
  // Only one explicitly recorded old ordinary run, or a genuinely unleased
  // unstarted task with no previous claim event, can use this minimal path.
  if(previous===null){
   if(oldClaims.length||old.history.some((h:any)=>h.event==='worker_claim_refreshed'||reclaimMisses.has(h.event))||e.priorAttempts.length)return false;
  }else{
   const oldClaim=oldClaims[0],previousAt=reclaimTime(previous?.claimedAt),previousBeat=reclaimTime(previous?.heartbeatAt),previousExpiry=reclaimTime(previous?.expiresAt);
   if(!reclaimExact(previous,['actor','runId','claimedAt','heartbeatAt','expiresAt'])||!reclaimId(previous.runId)||previous.runId.length<8||!reclaimId(previous.actor)||previous.runId===r.runId||
      !(previousAt<=previousBeat&&previousBeat<=previousExpiry&&previousExpiry<=beforeAt)||!reclaimLeaseMinutes(previousBeat,previousExpiry)||
      oldClaims.length!==1||oldClaim.actor!==previous.actor||oldClaim.at!==previous.claimedAt||e.priorAttempts.length===0||
      old.history.some((h:any)=>(h.event==='worker_claim_refreshed'||reclaimMisses.has(h.event))&&(h.actor!==previous.actor||!(previousAt<=reclaimTime(h.at)&&reclaimTime(h.at)<=previousBeat)))||
      old.history.filter((h:any)=>reclaimMisses.has(h.event)).length>e.priorAttempts.length)return false;
   const initialExpiry=reclaimClaimExpiry(oldClaim.detail,previous.runId,previousAt);
   if(!Number.isFinite(initialExpiry)||previousAt===previousBeat&&initialExpiry!==previousExpiry)return false;
   for(const h of old.history.filter((h:any)=>h.event==='worker_claim_refreshed')){
    const expiry=reclaimClaimExpiry(h.detail,previous.runId,reclaimTime(h.at));
    if(!Number.isFinite(expiry)||reclaimTime(h.at)===previousBeat&&expiry!==previousExpiry)return false;
   }
  }
  const ev=claimed.history.at(-1);
  if(!reclaimExact(ev,['event','actor','detail','at'])||ev.event!=='worker_reclaimed'||ev.actor!==c.actor||ev.at!==c.claimedAt||
     ev.detail!=='Reclaimed stale/unleased in_progress work with run '+c.runId+'; previous claim '+(previous?.runId??'none')+'. ')return false;
  if(!Array.isArray(t.history)||t.history.length<claimed.history.length||t.history.length>=100||
     !isDeepStrictEqual(t.history.slice(0,claimed.history.length),claimed.history)||t.revision<claimed.revision||
     t.executionClaim.claimedAt!==c.claimedAt||!reclaimExact(t.executionClaim,['actor','runId','claimedAt','heartbeatAt','expiresAt'])||
     !(started<=reclaimTime(t.executionClaim.heartbeatAt)&&reclaimTime(t.executionClaim.heartbeatAt)<=reclaimTime(t.updatedAt)&&reclaimTime(t.updatedAt)<=now)||
     reclaimTime(t.executionClaim.expiresAt)-reclaimTime(t.executionClaim.heartbeatAt)!==expires-started||
     t.revision===claimed.revision&&(!isDeepStrictEqual(t.executionClaim,c)||t.updatedAt!==claimed.updatedAt||!isDeepStrictEqual(t.gitOperationCheckpoint,claimed.gitOperationCheckpoint))||
     !isDeepStrictEqual(reclaimOmit(t,['revision','updatedAt','executionClaim','history','auditRunId','recoveryRequired',...(dispatch?['gitOperationCheckpoint']:[])]),
       reclaimOmit(claimed,['revision','updatedAt','executionClaim','history','auditRunId','recoveryRequired',...(dispatch?['gitOperationCheckpoint']:[])])))return false;
  const tail=t.history.slice(claimed.history.length);
  const tailEvents=new Set(['worker_claim_refreshed','allocation_classified',...reclaimMisses]);
  if(dispatch)for(const event of ['draft_editorial_pass_pending_release','editorial_pass_pending_release','editorial_pass_dispatched_pending_release','git_checkpoint_started','git_checkpoint_handoff_intent','handoff_intent'])tailEvents.add(event);
  last=started;
  const currentBeat=reclaimTime(t.executionClaim.heartbeatAt),currentExpiry=reclaimTime(t.executionClaim.expiresAt);
  for(const h of tail){
   const time=reclaimTime(h?.at);
   if(!reclaimExact(h,['event','actor','detail','at'])||!tailEvents.has(h.event)||typeof h.detail!=='string'||!reclaimId(h.actor)||
      !(last<=time&&time<=reclaimTime(t.updatedAt))||h.event!=='allocation_classified'&&(h.actor!==a.actor||time>currentBeat))return false;
   if(h.event==='worker_claim_refreshed'){
    const expiry=reclaimClaimExpiry(h.detail,c.runId,time);
    if(expiry-time!==expires-started||time===currentBeat&&expiry!==currentExpiry)return false;
   }
   last=time;
  }
  return t.revision>=claimed.revision+tail.length&&last<=reclaimTime(t.updatedAt)&&tail.filter((h:any)=>reclaimMisses.has(h.event)).length<=input.normalPriorAttempts.length-e.priorAttempts.length;
 }catch{return false;}
}

// Narrow administrative restart: the prior run was released without a
// native attempt solely because exact URL tracking was missing. This is
// separate from stale in_progress reclaim and historical native-miss replay.
// The authorized local caller supplies actual retained connector objects and
// complete attempt history. Server-assigned UTC on prior administrative CAS
// is checked; do not invent an old client receivedAt where none was retained.
function administrativeReceipt(e:any):any|null {
 if(!reclaimExact(e,['request','rawResponse'])||e.rawResponse?.isError!==false||
    !Array.isArray(e.rawResponse.content)||e.rawResponse.content.length!==1||e.rawResponse.content[0]?.type!=='text'||
    typeof e.rawResponse.content[0].text!=='string'||!reclaimObject(e.rawResponse.structuredContent))return null;
 try{return isDeepStrictEqual(JSON.parse(e.rawResponse.content[0].text),e.rawResponse.structuredContent)?e.rawResponse.structuredContent:null;}catch{return null;}
}
function administrativeFreshAssignment(input:any,a:Assignment,dispatch:boolean):boolean{
 try{
  const e=input?.normalAdministrativeHoldEvidence,t=input?.currentTask,v=input?.version,now=Date.now();
  if(!reclaimExact(e,['initialClaim','release','before','claim','oldScope','registeredScope','priorAttemptsComplete','priorAttempts'])||
     e.priorAttemptsComplete!==true||!Array.isArray(e.priorAttempts)||e.priorAttempts.length!==0||
     !Array.isArray(input.normalPriorAttempts)||!v||!t)return false;
  const old=administrativeReceipt(e.initialClaim),ready=administrativeReceipt(e.release),
    before=reclaimReceipt(e.before,now),claimed=reclaimReceipt(e.claim,now),scope=reclaimReceipt(e.registeredScope,now);
  const oldReq=e.initialClaim.request,releaseReq=e.release.request,newReq=e.claim.request,oldLease=old?.executionClaim,newLease=claimed?.executionClaim;
  const oldStart=reclaimTime(oldLease?.claimedAt),oldEnd=reclaimTime(oldLease?.expiresAt),releasedAt=reclaimTime(ready?.updatedAt),
    beforeAt=reclaimTime(e.before?.receivedAt),scopeAt=reclaimTime(e.registeredScope?.receivedAt),
    newStart=reclaimTime(newLease?.claimedAt),newEnd=reclaimTime(newLease?.expiresAt),newAt=reclaimTime(e.claim?.receivedAt);
  if(!old||!ready||!before||!claimed||!scope||!reclaimUnstarted(old)||!reclaimUnstarted(claimed)||
     ready.status!=='ready'||ready.executionClaim!==null||!reclaimUnstarted({...ready,status:'in_progress'})||
     before.recoveryRequired===true||!reclaimId(old.auditRunId)||!reclaimId(ready.runId)||!reclaimId(claimed.auditRunId)||
     new Set([old.auditRunId,ready.runId,claimed.auditRunId]).size!==3||
     ![old,ready,before,claimed,t].every(x=>x.id===v.taskId&&x.siteId===v.siteId&&x.repo===t.repo&&x.taskType==='revise'&&isDeepStrictEqual(x.targetUrls,[v.canonicalUrl]))||
     ![old,ready,before,claimed].every(x=>Array.isArray(x.articleIds)&&x.articleIds.length===0)||
     old.revision!==2||ready.revision!==3||before.revision!==3||claimed.revision!==4||
     !reclaimExact(oldReq,['id','expectedRevision','actor','runId','leaseMinutes'])||oldReq.id!==v.taskId||oldReq.expectedRevision!==1||
     !reclaimExact(oldLease,['actor','runId','claimedAt','heartbeatAt','expiresAt'])||oldReq.actor!==oldLease.actor||oldReq.runId!==oldLease.runId||
     oldLease.heartbeatAt!==oldLease.claimedAt||old.updatedAt!==oldLease.claimedAt||
     !reclaimLeaseMinutes(oldStart,oldEnd)||oldReq.leaseMinutes!==(oldEnd-oldStart)/60000||
     !reclaimId(oldLease.actor)||!reclaimId(oldLease.runId)||oldLease.runId.length<8||old.recoveryRequired!==false||
     !reclaimExact(releaseReq,['id','expectedRevision','claimRunId','status','appendHistory','executionSummary'])||
     releaseReq.id!==v.taskId||releaseReq.expectedRevision!==old.revision||releaseReq.claimRunId!==oldLease.runId||releaseReq.status!=='ready'||
     !reclaimExact(releaseReq.appendHistory,['actor','event','detail'])||releaseReq.appendHistory.actor!==oldLease.actor||
     releaseReq.appendHistory.event!=='editorial_scope_hold_ready'||typeof releaseReq.appendHistory.detail!=='string'||
     !releaseReq.appendHistory.detail.includes('unregistered_url optimization_context returned changeAllowed=true restricted to independently evidenced factual/technical repair')||
     !releaseReq.appendHistory.detail.includes('No native send, Git source mutation, merge, or publication.')||
     typeof releaseReq.executionSummary!=='string'||ready.executionSummary!==releaseReq.executionSummary||
     !reclaimExact(e.before.request,['id'])||e.before.request.id!==v.taskId||
     !reclaimExact(newReq,['id','expectedRevision','actor','runId','leaseMinutes'])||newReq.id!==v.taskId||newReq.expectedRevision!==before.revision||
     newReq.actor!==oldLease.actor||newReq.actor!==a.actor||newReq.runId===oldLease.runId||newReq.runId!==v.workerRun||
     !reclaimId(newReq.runId)||newReq.runId.length<8||
     !reclaimExact(newLease,['actor','runId','claimedAt','heartbeatAt','expiresAt'])||newLease.actor!==newReq.actor||newLease.runId!==newReq.runId||
     newLease.heartbeatAt!==newLease.claimedAt||claimed.updatedAt!==newLease.claimedAt||claimed.recoveryRequired!==false||
     !reclaimLeaseMinutes(newStart,newEnd)||newReq.leaseMinutes!==(newEnd-newStart)/60000||
     !(reclaimTime(old.createdAt)<=oldStart&&oldStart<releasedAt&&releasedAt<oldEnd&&releasedAt<=beforeAt&&releasedAt<=scopeAt&&beforeAt<=newStart&&scopeAt<=newStart&&newStart<=newAt&&newAt<newEnd)||
     newStart-beforeAt>5*60_000||newStart-scopeAt>5*60_000)return false;
  if(!Array.isArray(old.history)||old.history.length!==2||!old.history.every((h:any)=>reclaimExact(h,['event','actor','detail','at'])&&reclaimId(h.actor)&&typeof h.detail==='string')||old.history[0].event!=='ready'||old.history[0].at!==old.createdAt||
     old.history[1].event!=='worker_claimed'||old.history[1].actor!==oldLease.actor||old.history[1].at!==oldLease.claimedAt||
     reclaimClaimExpiry(old.history[1].detail,oldLease.runId,oldStart)!==oldEnd||
     !isDeepStrictEqual(ready.history,[...old.history,{...releaseReq.appendHistory,at:ready.updatedAt}])||
     !isDeepStrictEqual(claimed.history,[...before.history,{event:'worker_claimed',actor:newLease.actor,at:newLease.claimedAt,detail:'Claimed execution with ephemeral run '+newLease.runId+'; lease expires '+newLease.expiresAt+'.'}]))return false;
  const meta=['auditRunId','recoveryRequired','runId'],changed=['revision','updatedAt','status','executionClaim','history'];
  if(!isDeepStrictEqual(reclaimOmit(old,[...meta,...changed,'executionSummary']),reclaimOmit(ready,[...meta,...changed,'executionSummary']))||
     !isDeepStrictEqual(reclaimOmit(ready,meta),reclaimOmit(before,meta))||
     !isDeepStrictEqual(reclaimOmit(before,[...meta,...changed]),reclaimOmit(claimed,[...meta,...changed])))return false;
  // Exact target URL lookup, not a site summary or inferred article identity.
  const target=v.canonicalUrl.replace(/\/+$/,'');
  const scoped=(s:any)=>s?.site?.id===v.siteId&&s.site.repository===t.repo&&s.site.status==='active'&&
   new URL(s.site.productionUrl).origin===v.origin&&s.targetUrl===target&&s.changeAllowed===true&&s.activeOptimization===null&&s.cooldownUntil===null;
  if(!scoped(e.oldScope)||e.oldScope.scope!=='unregistered_url'||e.oldScope.articleId!==null||
     e.oldScope.articleTrackingAvailable!==false||e.oldScope.servedFrom!=='exact_url_registry_check'||
     !e.oldScope.policy?.note?.includes('Only independently evidenced factual/technical repair')||
     !reclaimExact(e.registeredScope.request,['siteId','targetUrl'])||e.registeredScope.request.siteId!==v.siteId||
     e.registeredScope.request.targetUrl!==v.canonicalUrl||!scoped(scope)||scope.scope!=='article'||
     scope.articleTrackingAvailable!==true||typeof scope.articleId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(scope.articleId))return false;
  if(!Array.isArray(t.history)||t.history.length<claimed.history.length||t.history.length>=100||
     !isDeepStrictEqual(t.history.slice(0,claimed.history.length),claimed.history)||t.revision<claimed.revision||
     !reclaimExact(t.executionClaim,['actor','runId','claimedAt','heartbeatAt','expiresAt'])||t.executionClaim.claimedAt!==newLease.claimedAt||t.executionClaim.actor!==newLease.actor||t.executionClaim.runId!==newLease.runId||
     !(newStart<=reclaimTime(t.executionClaim.heartbeatAt)&&reclaimTime(t.executionClaim.heartbeatAt)<=reclaimTime(t.updatedAt)&&reclaimTime(t.updatedAt)<=now)||
     reclaimTime(t.executionClaim.expiresAt)-reclaimTime(t.executionClaim.heartbeatAt)!==newEnd-newStart||
     !(isDeepStrictEqual(t.articleIds,claimed.articleIds)||t.revision>claimed.revision&&isDeepStrictEqual(t.articleIds,[scope.articleId]))||
     t.revision===claimed.revision&&(!isDeepStrictEqual(t.executionClaim,newLease)||t.updatedAt!==claimed.updatedAt||!isDeepStrictEqual(t.gitOperationCheckpoint,claimed.gitOperationCheckpoint))||
     !isDeepStrictEqual(reclaimOmit(t,[...meta,'revision','updatedAt','executionClaim','history','articleIds',...(dispatch?['gitOperationCheckpoint']:[])]),
       reclaimOmit(claimed,[...meta,'revision','updatedAt','executionClaim','history','articleIds',...(dispatch?['gitOperationCheckpoint']:[])])))return false;
  const tail=t.history.slice(claimed.history.length),events=new Set(['worker_claim_refreshed',...reclaimMisses]);
  if(dispatch)for(const ev of ['draft_editorial_pass_pending_release','editorial_pass_pending_release','editorial_pass_dispatched_pending_release','git_checkpoint_started','git_checkpoint_handoff_intent','handoff_intent'])events.add(ev);
  let last=newStart;
  for(const h of tail){
   const at=reclaimTime(h?.at);
   if(!reclaimExact(h,['event','actor','detail','at'])||!events.has(h.event)||h.actor!==newLease.actor||
      typeof h.detail!=='string'||!(last<=at&&at<=reclaimTime(t.executionClaim.heartbeatAt)))return false;
   if(h.event==='worker_claim_refreshed'){
    const expiry=reclaimClaimExpiry(h.detail,newLease.runId,at);
    if(expiry-at!==newEnd-newStart||at===reclaimTime(t.executionClaim.heartbeatAt)&&expiry!==reclaimTime(t.executionClaim.expiresAt))return false;
   }
   last=at;
  }
  return t.revision>=claimed.revision+tail.length&&last<=reclaimTime(t.updatedAt)&&tail.filter((h:any)=>reclaimMisses.has(h.event)).length<=input.normalPriorAttempts.length;
 }catch{return false;}
}

function ordinaryEditingSample(input:any,verify?:AcceptanceVerifier,dispatch=false,proven?:{now:number;priorClaimCount:number}):Sample|null {
 const v=input?.version,t=input?.currentTask,source=input?.source,row=input?.normalReviewSource as SourceRow|undefined;
 const a=v?strictAssignment(input,proven?.now):null,p=sourcePolicy(source);
 if(!a||!v||!t||!row||!source||row.url!==v.canonicalUrl||!risk(row.valueRisk)||row.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK||!risk(row.claimRisk)||
    (p!==CLEF_SAMPLE_POLICY_V1&&p!==CLEF_SAMPLE_POLICY_V3)||!exactSource(source,row)||!immutableRevision(source.sourceRevision)||
    p===CLEF_SAMPLE_POLICY_V3&&row.fullSha!==row.excerptSha||typeof t.repo!=='string'||!/^[-.\w]+\/[-.\w]+$/.test(t.repo)||
    !dispatch&&t.gitOperationCheckpoint!==null||!boundAcceptance(input,verify)||Object.hasOwn(input,'samplePolicyVersion'))return null;
 // Ordinary fresh current run and narrow actual reclaim evidence are separate paths.
 // Historical replay and the #483 resumed witness cannot use the reclaim lane.
 const reclaimed=Object.hasOwn(input,'normalReclaimEvidence'),administrative=Object.hasOwn(input,'normalAdministrativeHoldEvidence');
 if(reclaimed&&(proven||administrative||!reclaimFreshAssignment(input,a,dispatch)))return null;
 if(administrative&&(proven||!administrativeFreshAssignment(input,a,dispatch)))return null;
 const ordinaryEvents=new Set(['proposed','ready','issued','worker_claimed','worker_claim_refreshed','allocation_classified','editorial_review_unmet','editorial_review_below_quality_target','editorial_needs_rewrite_ready']);
 if(reclaimed)ordinaryEvents.add('worker_reclaimed');
 if(administrative)ordinaryEvents.add('editorial_scope_hold_ready');
 if(dispatch)for(const event of ['draft_editorial_pass_pending_release','editorial_pass_pending_release','editorial_pass_dispatched_pending_release','git_checkpoint_started','git_checkpoint_handoff_intent','handoff_intent'])ordinaryEvents.add(event);
 if(t.history.some((h:any)=>!ordinaryEvents.has(h.event)))return null;
 const claimEvents=t.history.filter((h:any)=>h?.event==='worker_claimed');
 const claimEvent=claimEvents.at(-1);
 if(!reclaimed&&!administrative&&(claimEvents.length!==1+(proven?.priorClaimCount??0)||claimEvent?.actor!==a.actor||typeof claimEvent?.detail!=='string'||!claimEvent.detail.includes('run '+v.workerRun+';')||
    t.history.some((h:any)=>typeof h.event==='string'&&/worker_reclaimed|recovery_|refused|review_required/i.test(h.event))))return null;
 const prior=input.normalPriorAttempts;
 if(!Array.isArray(prior)||prior.length>64)return null;
 const priorFull=new Set<string>(),priorExcerpt=new Set<string>();
 const currentWindow=assignmentWindow(a),previousClaim=reclaimed?reclaimReceipt(input.normalReclaimEvidence.before,Date.now())?.executionClaim:null;
 // An independently witnessed settled-ready resume replays its old attempts
 // under their own archived claim. Only that verifier can supply proven.
 const provedOldWindows:{from:number;to:number}[]=[];
 if(proven){
   if(!Number.isSafeInteger(proven.priorClaimCount)||proven.priorClaimCount<0||proven.priorClaimCount>64)return null;
   // Each old run is independently verified by the same-task witness. Do
   // not allow a later claim's renewal to widen an earlier run's window.
   for(let i=0;i<proven.priorClaimCount;i++){
    const old=claimEvents[i],match=typeof old?.detail==='string'?/^Claimed execution with ephemeral run ([^;]+); lease expires /.exec(old.detail):null;
    if(!match)return null;
    const from=reclaimTime(old.at),run=match[1],first=reclaimClaimExpiry(old.detail,run,from),next=reclaimTime(claimEvents[i+1]?.at);
    if(!Number.isFinite(first)||!(from<next))return null;
    const ends=t.history.filter((h:any)=>h.event==='worker_claim_refreshed'&&h.actor===old.actor&&from<=reclaimTime(h.at)&&reclaimTime(h.at)<next)
      .map((h:any)=>reclaimClaimExpiry(h.detail,run,reclaimTime(h.at))).filter(Number.isFinite);
    provedOldWindows.push({from,to:Math.min(next,Math.max(first,...ends))});
   }
 }
 for(const [index,x] of prior.entries()){
   const windows=reclaimed&&index<input.normalReclaimEvidence.priorAttempts.length?(previousClaim?[assignmentWindow(previousClaim)]:[]):[currentWindow,...provedOldWindows];
   const policy=knownSamplePolicy(x?.request?.samplePolicyVersion),excerpt=x?.request?.excerpts?.[0];
   if(!x||!hex(x.fullSha)||!hex(x.excerptSha)||typeof excerpt!=='string'||sha(excerpt)!==x.excerptSha||
      policy===null||policy===CLEF_SAMPLE_POLICY_V2||policy===CLEF_SAMPLE_POLICY_V3&&x.fullSha!==x.excerptSha||
      !normalNative(policy,x.request,excerpt,x.response,signedScope(v,t.repo,x,windows,proven?.now??Date.now()))||x.response.results[0].valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK||
      priorFull.has(x.fullSha)||priorExcerpt.has(x.excerptSha))return null;
   priorFull.add(x.fullSha);priorExcerpt.add(x.excerptSha);
 }
 const priorMissEvents=t.history.filter((h:any)=>(reclaimed||h.actor===a.actor)&&['editorial_review_unmet','editorial_review_below_quality_target','editorial_needs_rewrite_ready'].includes(h.event));
 if(priorMissEvents.length>prior.length||!dispatch&&t.history.some((h:any)=>/editorial.*pass|clef.*pass/i.test(h.event)))return null;
 const ordinary=editingSample(input,false,CLEF_SAMPLE_POLICY_V1,proven?.now),full=editingSample(input,false,CLEF_SAMPLE_POLICY_V3,proven?.now);
 if(!ordinary||!hex(ordinary.fullSha)||!hex(ordinary.excerptSha)||p===CLEF_SAMPLE_POLICY_V3&&!full)return null;
 const useFull=!!full&&(p===CLEF_SAMPLE_POLICY_V3||full.excerptSha!==ordinary.excerptSha);
 const chosen=useFull?full!:ordinary,policy=useFull?CLEF_SAMPLE_POLICY_V3:CLEF_SAMPLE_POLICY_V1;
 if(input.candidateSamplePolicyVersion!==undefined&&input.candidateSamplePolicyVersion!==policy||
    input.basis==='source_text'&&input.sourceProof?.candidateSamplePolicyVersion!==undefined&&input.sourceProof.candidateSamplePolicyVersion!==policy||
    chosen.fullSha===row.fullSha||chosen.excerptSha===row.excerptSha||priorFull.has(chosen.fullSha)||priorExcerpt.has(chosen.excerptSha)||sha(chosen.excerpt)!==chosen.excerptSha||useFull&&chosen.fullSha!==chosen.excerptSha)return null;
 const basis=chosen.basis??'rendered_html',raw=basis==='source_text'?input.finalText:input.finalHtml;
 if(Object.hasOwn(input,'requestPublicReceipt')&&typeof input.requestPublicReceipt!=='boolean')return null;
 // Newly admitted long V3 draft inputs require the existing exact-rendered
 // signed native result; the historical short unsigned path is unchanged.
 if(standardTokenCeiling(policy,chosen.excerpt)<24576&&input.requestPublicReceipt!==true)return null;
 let nativeRequest:ReturnType<typeof editorialNativeRequest>|NonNullable<ReturnType<typeof signedOrdinaryRequest>>=editorialNativeRequest([chosen.excerpt],policy);
 if(input.requestPublicReceipt===true){
   const scope=signedScope(v,t.repo,chosen,[currentWindow],proven?.now??Date.now()).scope;
   if(basis!=='rendered_html'||!publicClefKeys()||!signedPublicHtmlIdentity(raw,v.canonicalUrl,scope.bodyExtractorVersion))return null;
   const signed=signedOrdinaryRequest(scope,chosen,policy);if(!signed)return null;nativeRequest=signed;
 }
 const sample:Sample={...chosen,candidateSamplePolicyVersion:policy,assignment:Object.freeze({...a})};
 Object.freeze(sample);
 verifiedOrdinaryEdit.set(sample,{version:{...v},source:{...source},row:{...row},repository:t.repo,artifactSha:sha(raw),nativeRequest});
 return sample;
}


// Only the historical verifier uses a captured actual invocation time. This
// never yields an editorial pass: it replays the already saved native miss.
export function replayArchivedOrdinaryUnmet(input:any,at:number,priorClaimCount:number,verify?:AcceptanceVerifier) {
 const sample=ordinaryEditingSample(input,verify,false,{now:at,priorClaimCount});
 if(!sample||!Number.isFinite(at)||!checkedOrdinaryNative(sample,input.request,input.response,at)||
    input.response.results[0].valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK)return null;
 // Do not expose the verified Sample object (or its WeakMap registration) from historical replay.
 return {proof:{archivedBasis:sample.basis??'rendered_html',archivedFullSha:sample.fullSha,archivedExcerptSha:sample.excerptSha,
  expectedNativeRequest:draftNativeRequest(sample),archivedCandidatePolicy:sample.candidateSamplePolicyVersion},
  record:{state:'needs_rewrite_or_review',reason:'matching_work_threshold_not_verified'}};
}

// In-process, independently acquired connector evidence only; ordinary JSON
// stdin cannot select this path. Historical replay never produces this binding.
export function currentResumedEditingSample(input:any,evidence:TrustedResumeEvidence,verify?:AcceptanceVerifier):Sample|null {
 const bound=checkResumedEditingBinding(evidence,input,(old,at,count)=>replayArchivedOrdinaryUnmet(old,at,count,verify));
 if(!bound)return null;
 const sample=ordinaryEditingSample(input,verify,false,{now:Date.now(),priorClaimCount:1+(evidence.historical.settledCycles?.length??0)});
 if(!sample||sample.fullSha===evidence.live.source.publicFullSha||sample.excerptSha===evidence.live.source.publicExcerptSha)return null;
 verifiedResumedNative.set(sample,matchingResumedNative(evidence,input)?{request:structuredClone(input.request),response:structuredClone(input.response)}:null);
 return sample;
}

// The ordinary sample/record path never accepts an expired assignment.
export function currentEditingSample(input:any,context?:TrustedDraftPolicyContext,verify?:AcceptanceVerifier):Sample|null {
 // A policy declaration in stdin may confirm, never select, the code-owned assignment.
 if(!context){
   if(Object.hasOwn(input??{},'normalReviewSource'))return ordinaryEditingSample(input,verify);
   if(input?.requestPublicReceipt===true)return null;
   if(knownSamplePolicy(input?.candidateSamplePolicyVersion)!==CLEF_SAMPLE_POLICY_V1||
      knownSamplePolicy(input?.sourceProof?.candidateSamplePolicyVersion)!==CLEF_SAMPLE_POLICY_V1||
      (input&&Object.hasOwn(input,'samplePolicyVersion'))||(input?.source&&sourcePolicy(input.source)!==CLEF_SAMPLE_POLICY_V1))return null;
   return editingSample(input);
 }
 if(input?.requestPublicReceipt===true)return null;
 const v=input?.version,e=v?trustedEvidence(v,context):null,verified=e?boundInput(input,e):null,a=verified?strictAssignment(verified):null;
 if(!e||!verified||!a||verified.currentTask.gitOperationCheckpoint!==null||!boundAcceptance(verified,verify)||Date.parse(a.claimedAt)<Date.parse(context.cutoverAt)||input.candidateSamplePolicyVersion!==CLEF_SAMPLE_POLICY_V2||Object.hasOwn(input,'samplePolicyVersion')||
    !input.source||!exactSource(input.source,e.sourceRow)||!exactSourceRevision(input.source,e.binding)||
    (input.basis==='source_text'&&input.sourceProof?.candidateSamplePolicyVersion!==CLEF_SAMPLE_POLICY_V2))return null;
 const s=editingSample(verified,false,CLEF_SAMPLE_POLICY_V2);
 if(!s||s.samplePolicyVersion!==CLEF_SAMPLE_POLICY_V2||!hex(s.excerptSha)||sha(s.excerpt)!==s.excerptSha||
    e.assessedExcerptShas.includes(s.excerptSha)||e.assessedFullShas.includes(s.fullSha))return null;
 const sample:Sample={...s,candidateSamplePolicyVersion:CLEF_SAMPLE_POLICY_V2,assignment:Object.freeze({...a})};
 Object.freeze(sample);
 let native:NativeInvocationWitness|undefined;
 try{native=e.native?structuredClone(e.native):undefined;}catch{return null;}
 verifiedV2Edit.set(sample,{version:{...e.binding.version},sourceRow:{...e.sourceRow},assignment:{...a},
   binding:{repository:e.binding.repository,sourceRevision:e.binding.sourceRevision,candidateArtifactSha:e.binding.candidateArtifactSha},native,cutoverAt:context.cutoverAt});
 return sample;
}

// Private dispatch evidence only. An expired sample can never produce a new
// editing receipt or grant/recover a claim, release, or submission authority.
const verifiedLeaseRecoverySamples=new WeakMap<Sample,Version>();
export function currentDispatchSamples(input:any,context?:TrustedDraftPolicyContext,verify?:AcceptanceVerifier) {
 if(context)return {currentSample:verifiedDispatchSample(input,context,verify),expiredLeaseSample:null};
 if(Object.hasOwn(input??{},'normalReviewSource'))return {currentSample:ordinaryVerifiedDispatch(input,verify),expiredLeaseSample:null};
 if(input?.requestPublicReceipt===true)return {currentSample:null,expiredLeaseSample:null};
 if(knownSamplePolicy(input?.candidateSamplePolicyVersion)!==CLEF_SAMPLE_POLICY_V1||knownSamplePolicy(input?.sourceProof?.candidateSamplePolicyVersion)!==CLEF_SAMPLE_POLICY_V1||
    (input&&Object.hasOwn(input,'samplePolicyVersion'))||(input?.source&&sourcePolicy(input.source)!==CLEF_SAMPLE_POLICY_V1))return {currentSample:null,expiredLeaseSample:null};
 const currentSample=currentEditingSample(input);
 const expiredLeaseSample=currentSample?null:editingSample(input,true);
 // Only this concrete recomputation may provide diagnostic evidence. It is
 // not a new proof or authorization; the private caller must provide the
 // independently read current task and saved, actual editorial receipt.
 if(expiredLeaseSample){
   if(expiredLeaseSample.assignment)Object.freeze(expiredLeaseSample.assignment);
   Object.freeze(expiredLeaseSample);
   verifiedLeaseRecoverySamples.set(expiredLeaseSample,{...input.version});
 }
 return {currentSample,expiredLeaseSample};
}

// Only the normal authorized editorial worker calls this after reading the whole
// article and its sources, checking privacy/publication intent, and receiving the
// REAL response to its single exact editing sample. Never use pasted scores or
// individual excerpts chosen by the author in place of that call. It is a worker
// editorial decision, not a signed model receipt, public quality result or merge gate.
function witnessedV2Native(e:NonNullable<ReturnType<typeof verifiedV2Edit.get>>,source:Source,sample:Sample,request:unknown,response:unknown):NativeInvocationWitness|null{
 const w=e.native,b=e.binding,checked=Date.parse(w?.checkedAt??'');
 if(!w||!isDeepStrictEqual(w.version,e.version)||w.repository!==b.repository||w.candidateArtifactSha!==b.candidateArtifactSha||
    w.sourceRevision!==b.sourceRevision||!exactSourceRevision(source,b)||w.sourceFullSha!==source.sourceFullSha||
    w.sourceExcerptSha!==source.excerptSha||w.sourceSamplePolicyVersion!==sourcePolicy(source)||
    w.fullSha!==sample.fullSha||w.excerptSha!==sample.excerptSha||!sameAssignment(w.assignment,e.assignment)||
    !(Date.parse(e.assignment.claimedAt)<=checked&&Date.parse(e.cutoverAt)<=checked&&checked<=Date.now()&&checked<=Date.parse(e.assignment.expiresAt))||
    !exactNativeRequest(w.request)||!isDeepStrictEqual(w.request,request)||!isDeepStrictEqual(w.response,response)||!nativeV2(w.response))return null;
 return w;
}
export function editingWorkReceipt(args:{version:Version; source:Source; sample:Sample; request:{nonSensitive:boolean;excerpts:string[];samplePolicyVersion?:typeof CLEF_SAMPLE_POLICY_V3}; response:any}):WorkerDraftReview|null{
 const {version:v,source,sample}=args;
 let {request,response}=args;
 let actualBinding:Pick<TrustedAssignmentBinding,'repository'|'sourceRevision'|'candidateArtifactSha'>|undefined,actualSource:Source|undefined;
 const requiredExtractorVersion=v?requiredPublicExtractorVersion(v.canonicalUrl):undefined;
 if(requiredExtractorVersion&&source?.bodyExtractorVersion!==requiredExtractorVersion)return null;
 if(requiresRenderedSource(requiredExtractorVersion)&&(sample?.basis??'rendered_html')!=='rendered_html')return null;
 const policy=candidatePolicy(sample),marker=sourcePolicy(source);
 const ordinary=sample?verifiedOrdinaryEdit.get(sample):undefined;
  if(sample&&verifiedResumedNative.has(sample)){
    const witness=verifiedResumedNative.get(sample);
    if(!witness||!isDeepStrictEqual(witness.request,request)||!isDeepStrictEqual(witness.response,response))return null;
  }
  if(policy===null||marker===null||!ordinary&&(policy===CLEF_SAMPLE_POLICY_V3||policy===CLEF_SAMPLE_POLICY_V1&&marker!==CLEF_SAMPLE_POLICY_V1))return null;
  if(ordinary&&(!v||!same(v,ordinary.version)||!isDeepStrictEqual(source,ordinary.source)||!sample.assignment||!(Date.parse(sample.assignment.expiresAt)>Date.now())||!checkedOrdinaryNative(sample,request,response,Date.now())))return null;
  if(!ordinary&&(Object.hasOwn(response??{},'samplePolicyVersion')||hasSignedNative(request,response)))return null;
 if(policy===CLEF_SAMPLE_POLICY_V2){
   const e=sample?verifiedV2Edit.get(sample):undefined;
   if(!e||!v||!same(e.version,v)||!exactSource(source,e.sourceRow)||!exactSourceRevision(source,e.binding)||
      !sample.assignment||sample.assignment.actor!==e.assignment.actor||sample.assignment.claimedAt!==e.assignment.claimedAt||
      sample.assignment.taskRevision!==e.assignment.taskRevision||!(Date.parse(sample.assignment.expiresAt)>Date.now()))return null;
   const native=witnessedV2Native(e,source,sample,request,response);if(!native)return null;
   request=native.request;response=native.response;actualBinding=e.binding;
   actualSource={observedAt:e.sourceRow.observedAt,excerptSha:e.sourceRow.excerptSha,sourceSamplePolicyVersion:marker,
     sourceFullSha:e.sourceRow.fullSha!,sourceRevision:e.binding.sourceRevision,
     ...(e.sourceRow.bodyExtractorVersion!==undefined?{bodyExtractorVersion:e.sourceRow.bodyExtractorVersion}:{})};
 }
 if(!v||!source||!v.siteId||!v.taskId||!v.workerRun||!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(v.revision)||!hex(source.excerptSha)||!Number.isFinite(Date.parse(source.observedAt))||
    !sample||!hex(sample.fullSha)||!hex(sample.excerptSha)||request?.nonSensitive!==true||request?.excerpts?.length!==1||
    request.excerpts[0]!==sample.excerpt||!isNativeRepairRubric(response)||!Array.isArray(response.results)||response.results.length!==1)return null;
 const r=response.results[0];
 if(sample.basis==='source_text'&&(!sample.rawTextSha||!hex(sample.rawTextSha)||!sample.assignment||!(Date.parse(sample.assignment.expiresAt)>Date.now())))return null;
 if(!risk(r?.valueRisk)||!risk(r?.claimRisk)||r.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK)return null;
 return {...v,...(sample.basis==='source_text'?{basis:'source_text' as const,rawTextSha:sample.rawTextSha,assignment:sample.assignment}:{}),
  ...(policy===CLEF_SAMPLE_POLICY_V2?{candidateSamplePolicyVersion:CLEF_SAMPLE_POLICY_V2,assignment:sample.assignment,repository:actualBinding!.repository,candidateArtifactSha:actualBinding!.candidateArtifactSha}:ordinary?{candidateSamplePolicyVersion:policy,assignment:sample.assignment,repository:ordinary.repository,candidateArtifactSha:ordinary.artifactSha}:{}),
  source:policy===CLEF_SAMPLE_POLICY_V2?actualSource!:{...source},fullSha:sample.fullSha,excerptSha:sample.excerptSha,valueRisk:r.valueRisk,claimRisk:r.claimRisk};
}

// Frozen V1 receipt (or V2 dispatch) is witnessed independently by the code
// calling the helper. No stdin value, arbitrary typed history note, or cached
// unproven response can create this witness. The existing current task/receipt
// authority remains outside of this offline calculator.
function sameSavedReview(a:WorkerDraftReview,b:WorkerDraftReview):boolean{
 return !!a&&!!b&&!!a.source&&!!b.source&&same(a,b)&&knownSamplePolicy(a.candidateSamplePolicyVersion)===knownSamplePolicy(b.candidateSamplePolicyVersion)&&
  sourcePolicy(a.source)===sourcePolicy(b.source)&&a.source.observedAt===b.source.observedAt&&a.source.excerptSha===b.source.excerptSha&&
  a.source.bodyExtractorVersion===b.source.bodyExtractorVersion&&a.source.sourceFullSha===b.source.sourceFullSha&&a.source.sourceRevision===b.source.sourceRevision&&a.repository===b.repository&&a.candidateArtifactSha===b.candidateArtifactSha&&(a.basis??'rendered_html')===(b.basis??'rendered_html')&&
  a.rawTextSha===b.rawTextSha&&a.fullSha===b.fullSha&&a.excerptSha===b.excerptSha&&a.valueRisk===b.valueRisk&&a.claimRisk===b.claimRisk&&
  (a.assignment===undefined&&b.assignment===undefined||!!a.assignment&&!!b.assignment&&
   a.assignment.actor===b.assignment.actor&&a.assignment.claimedAt===b.assignment.claimedAt&&a.assignment.expiresAt===b.assignment.expiresAt&&a.assignment.taskRevision===b.assignment.taskRevision);
}
function ordinaryVerifiedDispatch(input:any,verify?:AcceptanceVerifier):Sample|null {
 const sample=ordinaryEditingSample(input,verify,true),p=input?.review;
 if(!sample||!p||input.state!=='awaiting_release'||!same(p,input.version)||!sample.assignment||!p.assignment||
    p.assignment.actor!==sample.assignment.actor||p.assignment.claimedAt!==sample.assignment.claimedAt||
    !Number.isSafeInteger(p.assignment.taskRevision)||p.assignment.taskRevision<1||p.assignment.taskRevision>sample.assignment.taskRevision||
    !(Date.parse(p.assignment.claimedAt)<=Date.parse(p.assignment.expiresAt)&&Date.parse(p.assignment.expiresAt)<=Date.parse(sample.assignment.expiresAt))||
    input.candidateSamplePolicyVersion!==p.candidateSamplePolicyVersion)return null;
 if(hasSignedNative(input.request,input.response)&&!checkedOrdinaryNative(sample,input.request,input.response,Date.now(),p.assignment))return null;
 const recomputed=editingWorkReceipt({version:input.version,source:input.source,sample,request:input.request,response:input.response});
 if(!recomputed||!sameSavedReview({...recomputed,assignment:p.assignment},p))return null;
 const binding=verifiedOrdinaryEdit.get(sample)!;
 verifiedOrdinaryDispatch.set(sample,{version:{...input.version},row:{...binding.row},review:structuredClone(p)});
 return sample;
}
function verifiedDispatchSample(input:any,context:TrustedDraftPolicyContext,verify?:AcceptanceVerifier):Sample|null{
 const v=input?.version,e=v?trustedEvidence(v,context):null,verified=e?boundInput(input,e):null,a=verified?strictAssignment(verified):null;
 const saved=e?.saved,p=saved?.review,t=verified?.currentTask;
 if(!e||!verified||!a||!boundAcceptance(verified,verify)||!saved||!p||input.state!=='awaiting_release'||!sameSavedReview(input.review,p)||!same(p,v)||!hex(saved.sourceFullSha)||saved.sourceFullSha!==e.sourceRow.fullSha||saved.repository!==e.binding.repository||saved.candidateArtifactSha!==e.binding.candidateArtifactSha||saved.sourceRevision!==e.binding.sourceRevision||
    (p.source.sourceRevision!==undefined&&p.source.sourceRevision!==saved.sourceRevision)||!exactSource(p.source,e.sourceRow,saved.sourceFullSha))return null;
 const policy=knownSamplePolicy(p.candidateSamplePolicyVersion),checked=Date.parse(saved.checkedAt),cutover=Date.parse(context.cutoverAt),old=saved.assignment;
 if(policy===null||policy===CLEF_SAMPLE_POLICY_V3||!old||old.actor!==a.actor||old.claimedAt!==a.claimedAt||!Number.isSafeInteger(old.taskRevision)||old.taskRevision<1||old.taskRevision>a.taskRevision||
    !(Date.parse(old.claimedAt)<=checked&&checked<=Date.parse(old.expiresAt)&&Date.parse(old.expiresAt)<=Date.parse(a.expiresAt)&&checked<=Date.now())||
    !(e.assessedExcerptShas.includes(p.excerptSha))||!(e.assessedFullShas.includes(p.fullSha))||
    knownSamplePolicy(input.candidateSamplePolicyVersion)!==policy||Object.hasOwn(input,'samplePolicyVersion')||knownSamplePolicy(input.sourceProof?.candidateSamplePolicyVersion)!==((input.basis==='source_text')?policy:CLEF_SAMPLE_POLICY_V1))return null;
 // A V1 source may support a V2 candidate, never vice versa. A legacy
 // receipt must precede the cutover and have its original exact typed
 // history event in the actual task. Do not derive proof from free text.
 if(policy===CLEF_SAMPLE_POLICY_V1){
   if(rowPolicy(e.sourceRow)!==CLEF_SAMPLE_POLICY_V1||!(checked<cutover)||
      !Number.isFinite(Date.parse(saved.historyAt??''))||!(checked<=Date.parse(saved.historyAt!)&&Date.parse(saved.historyAt!)<cutover)||
      t.history.filter((h:any)=>h?.event==='draft_editorial_pass_pending_release'&&h.actor===old.actor&&h.at===saved.historyAt).length!==1)return null;
 }else{
   if(!(checked>=cutover&&Date.parse(old.claimedAt)>=cutover)||!nativeV2(saved.response)||p.source.sourceFullSha!==saved.sourceFullSha||!exactSourceRevision(p.source,e.binding)||p.repository!==saved.repository||p.candidateArtifactSha!==saved.candidateArtifactSha||
      !p.assignment||p.assignment.actor!==old.actor||p.assignment.claimedAt!==old.claimedAt||p.assignment.expiresAt!==old.expiresAt||p.assignment.taskRevision!==old.taskRevision||
      (input.basis==='source_text'&&input.sourceProof?.candidateSamplePolicyVersion!==CLEF_SAMPLE_POLICY_V2))return null;
 }
 const s=editingSample(verified,false,policy);
 const response=saved.response as any,request=saved.request,result=response?.results?.[0];
 if(!s||knownSamplePolicy(s.samplePolicyVersion)!==policy||(s.basis??'rendered_html')!==(p.basis??'rendered_html')||
    !hex(s.fullSha)||!hex(s.excerptSha)||sha(s.excerpt)!==s.excerptSha||p.fullSha!==s.fullSha||p.excerptSha!==s.excerptSha||
    (s.basis==='source_text'&&(!p.assignment||p.assignment.actor!==old.actor||p.assignment.claimedAt!==old.claimedAt||p.assignment.taskRevision!==old.taskRevision||p.assignment.expiresAt!==old.expiresAt||p.rawTextSha!==s.rawTextSha))||
    !exactNativeRequest(request)||request.excerpts[0]!==s.excerpt||
    !isNativeRepairRubric(response)||!Array.isArray(response.results)||response.results.length!==1||
    !risk(result?.valueRisk)||result.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK||!risk(result?.claimRisk)||p.valueRisk!==result.valueRisk||p.claimRisk!==result.claimRisk)return null;
 const sample:Sample=policy===CLEF_SAMPLE_POLICY_V2?{...s,assignment:Object.freeze({...a}),candidateSamplePolicyVersion:CLEF_SAMPLE_POLICY_V2}:s;
 Object.freeze(sample);
 // Copy the witnessed receipt to avoid using a later mutated private envelope.
 verifiedMixedDispatch.set(sample,{version:{...v},review:{...p,source:{...p.source},...(p.assignment?{assignment:{...p.assignment}}:{})},sourceRow:{...e.sourceRow},sourceFullSha:saved.sourceFullSha});
 return sample;
}

// Operational view. The input entries come from the coordinator/authorized worker's
// own authenticated execution records only, NOT from user-editable article text,
// PR descriptions or arbitrary SEO history entries. One existing site/repo batch at
// a time. No Firestore scan, model call or persisted deletion. Parent can run this
// against its private, verified staging entries while the canonical ledger is down.
type DispatchReview = {state:'awaiting_release'|'withdrawn'|'changed'|'failed'; current:Version;
    currentSample:Sample|null; expiredLeaseSample?:Sample|null; review:WorkerDraftReview|null};

// This is deliberately independent of the old release-ready predicate. All
// exact version, source and saved receipt checks still apply. Only a confirmed
// expired same-owner source-text assignment is identified as needing renewal
// instead of another edit. An uncertain record remains in the old review lane.
function provenExpiredLeasePass(row:ReviewCandidate,siteId:string,r:DispatchReview|undefined):boolean {
 const p=r?.review,s=r?.expiredLeaseSample,requiredExtractorVersion=requiredPublicExtractorVersion(row.url),now=Date.now();
 const verifiedVersion=s?verifiedLeaseRecoverySamples.get(s):undefined;
 if(!r||r.currentSample!==null||r.state!=='awaiting_release'||r.current.siteId!==siteId||r.current.canonicalUrl!==row.url
    ||!p||!s||!verifiedVersion||!same(verifiedVersion,r.current)||!same(p,r.current)||p.basis!=='source_text'||s.basis!=='source_text'
    ||candidatePolicy(s)!==CLEF_SAMPLE_POLICY_V1||knownSamplePolicy(p.candidateSamplePolicyVersion)!==CLEF_SAMPLE_POLICY_V1||rowPolicy(row)!==CLEF_SAMPLE_POLICY_V1
    ||requiresRenderedSource(requiredExtractorVersion)
    ||(requiredExtractorVersion&&row.bodyExtractorVersion!==requiredExtractorVersion)
    ||!s.rawTextSha||!hex(s.rawTextSha)||p.rawTextSha!==s.rawTextSha||!s.assignment||!p.assignment
    ||typeof s.assignment.actor!=='string'||!s.assignment.actor.trim()
    ||s.assignment.actor!==p.assignment.actor||s.assignment.claimedAt!==p.assignment.claimedAt
    ||!Number.isSafeInteger(s.assignment.taskRevision)||!Number.isSafeInteger(p.assignment.taskRevision)
    ||p.assignment.taskRevision<1||p.assignment.taskRevision>s.assignment.taskRevision
    ||!(Date.parse(p.assignment.claimedAt)<=Date.parse(p.assignment.expiresAt)
        &&Date.parse(p.assignment.expiresAt)<=Date.parse(s.assignment.expiresAt)
        &&Date.parse(s.assignment.expiresAt)<=now)
    ||!sourceMatches(p.source,row,requiredExtractorVersion)
    ||p.source.bodyExtractorVersion!==row.bodyExtractorVersion
    ||(row.bodyExtractorVersion!==undefined&&(typeof row.bodyExtractorVersion!=='string'||!row.bodyExtractorVersion.trim()))
    ||!hex(p.source.excerptSha)||!Number.isFinite(Date.parse(p.source.observedAt))
    ||!hex(s.fullSha)||!hex(s.excerptSha)
    ||p.fullSha!==s.fullSha||p.excerptSha!==s.excerptSha
    ||!risk(p.valueRisk)||p.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK||!risk(p.claimRisk))return false;
 return true;
}

export function splitEditorialWorklist(
 active:readonly ReviewCandidate[], siteId:string,
 byUrl:ReadonlyMap<string,DispatchReview>,context?:TrustedDraftPolicyContext){
 const needsRewrite:ReviewCandidate[]=[],passedAwaitingRelease:ReviewCandidate[]=[],passedAwaitingLeaseRecovery:ReviewCandidate[]=[],needsRewriteOrReview:ReviewCandidate[]=[];
 // Duplicate observations are ambiguous for this diagnostic, even when
 // the old release projection still processes each input row independently.
 const observationKey=(row:ReviewCandidate)=>JSON.stringify([row.url,row.observedAt,row.excerptSha,row.bodyExtractorVersion,rowPolicy(row)]);
 const observationCounts=new Map<string,number>(),urlCounts=new Map<string,number>();
 for(const row of active){
   const key=observationKey(row);
   observationCounts.set(key,(observationCounts.get(key)??0)+1);urlCounts.set(row.url,(urlCounts.get(row.url)??0)+1);
 }
 for(const row of active){
  const r=byUrl.get(row.url),p=r?.review,s=r?.currentSample;
  const requiredExtractorVersion=requiredPublicExtractorVersion(row.url);
  const witness=s?verifiedMixedDispatch.get(s):undefined,ordinary=s?verifiedOrdinaryDispatch.get(s):undefined,policy=s?candidatePolicy(s):null;
  const policyGood=!!p&&!!s&&policy!==null&&knownSamplePolicy(p.candidateSamplePolicyVersion)===policy&&
    (context?urlCounts.get(row.url)===1&&!!witness&&same(witness.version,r!.current)&&sameSavedReview(witness.review,p)&&exactSource(p.source,row,witness.sourceFullSha)&&witness.sourceRow.valueRisk===row.valueRisk&&witness.sourceRow.claimRisk===row.claimRisk:ordinary?urlCounts.get(row.url)===1&&same(ordinary.version,r!.current)&&sameSavedReview(ordinary.review,p)&&exactSource(p.source,row)&&ordinary.row.valueRisk===row.valueRisk&&ordinary.row.claimRisk===row.claimRisk:policy===CLEF_SAMPLE_POLICY_V1&&rowPolicy(row)===CLEF_SAMPLE_POLICY_V1);
  if(policyGood&&(!requiredExtractorVersion||row.bodyExtractorVersion===requiredExtractorVersion)&&r?.state==='awaiting_release'&&r.current.siteId===siteId&&r.current.canonicalUrl===row.url&&p&&s&&same(p,r.current)&&
    (p.basis??'rendered_html')===(s.basis??'rendered_html')&&
    (!requiresRenderedSource(requiredExtractorVersion)||(s.basis??'rendered_html')==='rendered_html')&&
    (s.basis!=='source_text'||(!!s.rawTextSha&&hex(s.rawTextSha)&&p.rawTextSha===s.rawTextSha&&s.assignment&&p.assignment&&
      s.assignment.actor===p.assignment.actor&&s.assignment.claimedAt===p.assignment.claimedAt&&
      Number.isSafeInteger(p.assignment.taskRevision)&&p.assignment.taskRevision>0&&p.assignment.taskRevision<=s.assignment.taskRevision&&Date.parse(s.assignment.expiresAt)>Date.now()))&&
    sourceMatches(p.source,row,requiredExtractorVersion)&&hex(s.fullSha)&&p.fullSha===s.fullSha&&p.excerptSha===s.excerptSha&&
    risk(p.valueRisk)&&p.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK&&risk(p.claimRisk))passedAwaitingRelease.push(row);
  else {
    needsRewrite.push(row);
    if(!context&&observationCounts.get(observationKey(row))===1&&provenExpiredLeasePass(row,siteId,r))passedAwaitingLeaseRecovery.push(row);
    else needsRewriteOrReview.push(row);
  }
 }
 // Preserve the two legacy queues/counts exactly. They represent normal
 // dispatch/release eligibility, not the editorial judgment in isolation.
 // The additive diagnostic is never an input to record/claim/merge/dispatch.
 return {needsRewrite,passedAwaitingRelease,counts:{needsRewrite:needsRewrite.length,passedAwaitingRelease:passedAwaitingRelease.length},
   editorialDisposition:{needsRewriteOrReview,passedAwaitingLeaseRecovery,passedAwaitingRelease,
     counts:{needsRewriteOrReview:needsRewriteOrReview.length,passedAwaitingLeaseRecovery:passedAwaitingLeaseRecovery.length,passedAwaitingRelease:passedAwaitingRelease.length}}};
}
