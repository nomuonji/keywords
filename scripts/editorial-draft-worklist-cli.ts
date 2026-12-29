// Private local worker/planner helper. No network, database or publication actions.
// Pipe a JSON envelope over stdin; never use untrusted PR content as a review log.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {verifyGeneratedPage} from './seo-generated-page-evidence.js';
import {publicArticleUrl,canonicalKey} from '../packages/commands/src/editorial-public-triage.js';
import {editorialNativeRequest,knownSamplePolicy} from '../packages/commands/src/editorial-sample-policy.js';
import {hasRecordedSeoTaskRefusal} from '../packages/commands/src/seo-task-refusal.js';
import {matchingResumedNative,verifyResumePreflight,type TrustedResumeEvidence} from '../packages/commands/src/editorial-resume-evidence.js';
import {currentEditingSample,currentResumedEditingSample,replayArchivedOrdinaryUnmet,currentDispatchSamples,editingWorkReceipt,splitEditorialWorklist,type TrustedDraftPolicyContext} from '../packages/commands/src/editorial-draft-worklist.js';

// Advisory local check, using the same already-read Task and complete version
// handed to the ordinary sample command. It cannot attest owner authorization
// or publication, and does not change a saved record or dispatch predicate.
function sampleAcceptance(input:any,verifiedDispatch=false) {
 const t=input.currentTask,v=input.version,checks=t?.acceptanceChecks;
 if(checks===undefined||(Array.isArray(checks)&&checks.length===0))return undefined;
 const unknown={status:'task_scope_unverified'} as const;
 const nonempty=(s:unknown):s is string=>typeof s==='string'&&s.trim()===s&&s.length>0;
 if(!Array.isArray(checks)||!t||!v||![v.taskId,v.siteId,v.workerRun].every(nonempty)||
    typeof v.revision!=='string'||!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(v.revision)||t.id!==v.taskId||t.siteId!==v.siteId||
    t.status!=='in_progress'||t.completedAt!==null||t.resultCommitSha!==null||
    t.deploymentVerification?.status!=='pending'||t.deploymentVerification?.checkedAt!==null||
    t.deploymentVerification?.deployedCommitSha!==null||
    (t.gitOperationCheckpoint!==null&&(!verifiedDispatch||t.gitOperationCheckpoint?.runId!==v.workerRun||!['started','handoff_intent'].includes(t.gitOperationCheckpoint?.phase)))||t.deliveryHandoff?.state!=='none'||t.recoveryRequired||
    ['headSha','baseSha','prNumber','prUrl','branch','handedOffAt'].some(k=>t.deliveryHandoff?.[k]!==null)||!Number.isSafeInteger(t.revision)||t.revision<1||t.revision!==input.expectedTaskRevision||
    !Array.isArray(t.history)||t.history.some((h:any)=>typeof h?.event!=='string')||hasRecordedSeoTaskRefusal(t)||
    !Array.isArray(t.targetUrls)||!t.targetUrls.every((u:any)=>typeof u==='string')||
    new Set(t.targetUrls).size!==t.targetUrls.length||!t.targetUrls.includes(v.canonicalUrl)||
    t.executionClaim?.runId!==v.workerRun||t.executionClaim?.actor!==input.workerActor||
    !nonempty(input.workerActor)||
    !(Date.parse(t.executionClaim?.claimedAt)<=Date.now())||!(Date.parse(t.executionClaim?.expiresAt)>Date.now())||
    !checks.every((c:any)=>c&&typeof c.url==='string'&&t.targetUrls.includes(c.url)&&
      typeof c.containsText==='string'&&Array.isArray(c.internalLinks)&&c.internalLinks.every((l:any)=>typeof l==='string')))
  return unknown;
 // Match the existing strict #444 diagnostic identity rules, including
 // canonical origin, slash aliases and percent-decoded path collisions.
 const seen=new Set<string>(),seenDecodedPaths=new Set<string>();
 for(const target of t.targetUrls){
  if(publicArticleUrl(target,v.origin)!==target)return unknown;
  const key=canonicalKey(target);
  let decoded:string;
  try{decoded=decodeURIComponent(new URL(target).pathname).replace(/\/+$/,'');}
  catch{return unknown;}
  if(!key||seen.has(key)||seenDecodedPaths.has(decoded))return unknown;
  seen.add(key);seenDecodedPaths.add(decoded);
 }
 const targetChecks=checks.filter((c:any)=>c.url===v.canonicalUrl);
 if(!targetChecks.length)return {status:'no_assertions_for_target'} as const;
 if(input.basis==='source_text'){
  // A source literal is not proof of raw generated HTML: entity encoding,
  // inline markup and a real template can change it in either direction.
  const missing=targetChecks.filter((c:any)=>!input.finalText.includes(c.containsText)).length;
  return {status:missing?'source_literal_absent_render_unverified':'source_literal_present_render_unverified',
   assertions:targetChecks.length,missingSourceLiterals:missing} as const;
 }
 try{
  // Match the public verifier's HTML prefix and reuse the generated CI
  // literal/link/canonical validator; do not parse or rewrite acceptance text.
  verifyGeneratedPage(input.finalHtml.slice(0,2_000_000),v.canonicalUrl,targetChecks);
  return {status:'local_generated_assertions_satisfied',assertions:targetChecks.length} as const;
 }catch{
  return {status:'local_generated_assertions_failed',assertions:targetChecks.length} as const;
 }
}

export function runDraftWorklist(mode:string,input:any,context?:TrustedDraftPolicyContext){
 if(mode==='sample'||mode==='record'){
  const normal=Object.hasOwn(input??{},'normalReviewSource');
  const sample=currentEditingSample(input,context,context||normal?verifyGeneratedPage:undefined);
  if(!sample)return {state:'needs_rewrite_or_review',reason:'verified_final_body_unavailable'};
  if(mode==='sample'){
   const acceptance=sampleAcceptance(input);
   if(acceptance?.status==='local_generated_assertions_failed'||((context||normal)&&acceptance?.status==='task_scope_unverified'))
    return {state:'needs_rewrite_or_review',reason:'acceptance_preflight_failed',acceptance};
   return {basis:sample.basis??'rendered_html',fullSha:sample.fullSha,excerptSha:sample.excerptSha,
    request:editorialNativeRequest([sample.excerpt],knownSamplePolicy(sample.candidateSamplePolicyVersion)!),...(sample.candidateSamplePolicyVersion?{candidateSamplePolicyVersion:sample.candidateSamplePolicyVersion}:{}),...(acceptance?{acceptance}:{})};
  }
  if(context||normal){
   const acceptance=sampleAcceptance(input);
   if(acceptance?.status==='local_generated_assertions_failed'||acceptance?.status==='task_scope_unverified')
    return {state:'needs_rewrite_or_review',reason:'acceptance_preflight_failed',acceptance};
  }
  // Pass the SAME worker's actual saved request and native MCP structured result.
  const review=editingWorkReceipt({version:input.version,source:input.source,sample,request:input.request,response:input.response});
  return review?{state:'editorial_pass_pending_release',review}:{state:'needs_rewrite_or_review',reason:'matching_work_threshold_not_verified'};
 }
 if(mode==='dispatch'){
  if(!Array.isArray(input?.active)||!Array.isArray(input?.current)||!input.siteId)throw Error('Expected canonical actionable rows and current verified worker records for one site.');
  const sets=new Map<string,any>(),duplicates=new Set<string>();
  for(const rec of input.current){
   if(typeof rec?.version?.canonicalUrl!=='string')continue;
   const v=rec.version;
   if(sets.has(v.canonicalUrl)){duplicates.add(v.canonicalUrl);continue;}
   const normal=Object.hasOwn(rec??{},'normalReviewSource');
   const samples=currentDispatchSamples(rec,context,context||normal?verifyGeneratedPage:undefined);
   if((context||normal)&&samples.currentSample){
    const acceptance=sampleAcceptance(rec,true);
    if(acceptance?.status==='local_generated_assertions_failed'||acceptance?.status==='task_scope_unverified')continue;
   }
   sets.set(v.canonicalUrl,{current:v,state:rec.state,...samples,review:rec.review});
  }
  for(const key of duplicates)sets.delete(key);
  return splitEditorialWorklist(input.active,input.siteId,sets,context);
 }
 throw Error('Use sample, record or dispatch.');
}

// This entry point is deliberately not a CLI mode. Only the independently
// authorized caller that captured the connector envelopes may supply evidence.
// Its dispatch is a single private release proposal, not queue departure.
export function preflightResumedDraftWorklist(historical:TrustedResumeEvidence['historical'],current:Omit<TrustedResumeEvidence['live'],'claim'|'attempts'|'candidate'>){
 return verifyResumePreflight(historical,current,(input,at,n)=>replayArchivedOrdinaryUnmet(input,at,n,verifyGeneratedPage))?
 {state:'resume_claim_proposal_only',note:'Use the existing authorized ordinary claim; this is not a claim.'}:
 {state:'needs_rewrite_or_review',reason:'verified_resume_evidence_unavailable'};
}
export function runResumedDraftWorklist(mode:'sample'|'record'|'dispatch',input:any,evidence:TrustedResumeEvidence){
 const unavailable={state:'needs_rewrite_or_review',reason:'verified_resume_evidence_unavailable'};
 if(!['sample','record','dispatch'].includes(mode))return unavailable;
 const sample=currentResumedEditingSample(input,evidence,verifyGeneratedPage);
 if(!sample)return unavailable;
 const acceptance=sampleAcceptance(input);
 if(acceptance?.status==='task_scope_unverified'||acceptance?.status==='local_generated_assertions_failed')return {state:'needs_rewrite_or_review',reason:'acceptance_preflight_failed',acceptance};
 if(mode==='sample')return {basis:sample.basis??'rendered_html',fullSha:sample.fullSha,excerptSha:sample.excerptSha,
   request:editorialNativeRequest([sample.excerpt],knownSamplePolicy(sample.candidateSamplePolicyVersion)!),candidateSamplePolicyVersion:sample.candidateSamplePolicyVersion,...(acceptance?{acceptance}:{})};
 if(!matchingResumedNative(evidence,input))return unavailable;
 const review=editingWorkReceipt({version:input.version,source:input.source,sample,request:input.request,response:input.response});
 if(!review)return {state:'needs_rewrite_or_review',reason:'matching_work_threshold_not_verified'};
 return mode==='record'?{state:'editorial_pass_pending_release',review}:{state:'resume_release_proposal_only',review,
   note:'Exact same-task new-run editorial pass. Not permission, publication, or queue departure.'};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(runDraftWorklist(process.argv[2]??'',JSON.parse(readFileSync(0,'utf8')))));}
 catch(e){console.error(e instanceof Error?e.message:'Invalid input');process.exitCode=1;}
}
