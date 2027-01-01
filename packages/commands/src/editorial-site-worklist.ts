import { witnessedDescendantPublication,witnessedJobWorldNoEdit,JOBWORLD_NO_EDIT_ID } from './seo-descendant-publication.js';
import { DIRECT_DRAFT_REVISION_EVENT, directDraftRevisionPrNumber, witnessedDirectDraftRetirement } from './seo-direct-draft-revision.js';
import { createHash } from 'node:crypto';
import { value,FirestoreError,EDITORIAL_SCOPE_TASK_LIMIT,EDITORIAL_DAILY_COHORT_LIMIT,EDITORIAL_SCOPE_TASK_PROJECTION,EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION } from '../../db/src/firestore.js';
import { articleRoute, canonicalKey, publicArticleUrl, nativeCohortOrigin, refineEditorialNativeCohort, type EditorialTriage, type ReviewCandidate } from './editorial-public-triage.js';
import { CLEF_REPAIR_MAX_VALUE_RISK, CLEF_REPAIR_RUBRIC, readEditorialRepairRouting, requiredPublicExtractorVersion, matchedEditorialSamplePolicy, verifiedNativeReceiptPolicy } from './editorial-repair-queue.js';
import { extractVerifiedReleaseDocuments, validateVerifiedReleaseTasks } from './editorial-release-lookup.js';
import { verifiedLegacyPagesTargets } from './editorial-legacy-pages-binding.js';
import { hasRecordedSeoTaskRefusal } from './seo-task-refusal.js';
import { completedInstant,MIAI_MERGED_RECOVERY_ID, MIAI_MERGED_RECOVERY_EVENT, JOBWORLD_J82_RECOVERY_ID, JOBWORLD_J82_RECOVERY_EVENT, isReviewedMergedRecoveryId, isReservedMergedRecoveryEvent, witnessedReviewedRecoveredCompletion, witnessedReviewedRecoveredReleaseAt } from './seo-miai-merged-recovery.js';
import { CLEF_SAMPLE_POLICY_V2, CLEF_SAMPLE_POLICY_V3 } from './editorial-sample-policy.js';
import { defaultDeploymentVerification, defaultDeliveryHandoff } from './seo-task-defaults.js';

const active=new Set(['proposed','ready','issued','in_progress']);
const states=new Set([...active,'completed','cancelled','superseded']);
const phases=new Set(['started','handoff_intent','handed_off','refused','review_required']);
const verification=new Set(['pending','verified','failed','not_required']);
// Refuse malformed encodings rather than allowing a permissive decoder to turn an unknown history into an empty one.
export function validField(x:any):boolean {
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==1)return false;
  if('nullValue' in x)return x.nullValue===null || x.nullValue==='NULL_VALUE';
  if('stringValue' in x)return typeof x.stringValue==='string';
  if('integerValue' in x)return /^-?\d+$/.test(String(x.integerValue));
  if('booleanValue' in x)return typeof x.booleanValue==='boolean';
  if('doubleValue' in x)return typeof x.doubleValue==='number'&&Number.isFinite(x.doubleValue);
  const t=x.arrayValue??x.mapValue;if(!t||typeof t!=='object'||Array.isArray(t))return false;
  if('arrayValue' in x)return !Object.keys(t).length||(Object.keys(t).length===1&&Array.isArray(t.values)&&t.values.every(validField));
  if('mapValue' in x)return !Object.keys(t).length||(Object.keys(t).length===1&&t.fields&&typeof t.fields==='object'&&!Array.isArray(t.fields)&&Object.values(t.fields).every(validField));
  return false;
}
type SiteWorklistUnavailableReason =
  |'precheck_invalid'|'no_failing_rows'|'scope_or_alias'|'query_failure'|'query_timeout'|'query_daily_quota'|'query_rate_limited'
  |'invalid_envelope'|'empty'|'cap'|'readtime_invalid'|'readtime_not_uniform'
  |'readtime_monotonic_distinct'|'readtime_nonmonotonic'|'duplicate_doc'
  |'invalid_task_encoding'|'repair_invalid';
// Bounded stage evidence only: never task identity, raw upstream errors, or a
// permission diagnosis. Stage means that this requirement was not established.
export type ScopeDiagnostic =
  |'task_scope_unproven'|'legacy_candidate_ineligible'|'legacy_candidate_multiple'|'other_task_unproven'
  |'task_parent_unproven'|'alias_source_unproven'|'provider_config_unproven'|'provider_list_unproven'
  |'provider_detail_unproven'|'provider_deployment_unproven'|'legacy_public_read_unproven'|'legacy_public_canonical_unproven'
  |'current_public_read_unproven'|'current_public_canonical_unproven'|'deadline';
export type ReportScopeDiagnostic=(stage:ScopeDiagnostic)=>void;
type CandidateDiagnostic =
  |'site_or_repo_mismatch'|'target_shape_or_nonlegacy'|'status_not_proposed'
  |'proof_field_missing'|'proof_field_invalid_encoding'|'ownership_or_completion_unproven'
  |'acceptance_unproven'|'deployment_shape'|'handoff_shape'|'history_or_refusal';
type OtherTaskDiagnostic={cause:'invalid_evidence';taskId:string}|{cause:'repo_mismatch'|'site_mismatch'};
const unavailable=(reason:SiteWorklistUnavailableReason,scopeDiagnostic?:ScopeDiagnostic,candidateDiagnostic?:CandidateDiagnostic,otherTaskDiagnostic?:OtherTaskDiagnostic)=>({status:'unavailable' as const,activeReviewQueue:[],reason,scopedRepairQueue:null,
  ...(reason==='scope_or_alias'&&scopeDiagnostic?{scopeDiagnostic}:{}),
  ...(reason==='scope_or_alias'&&scopeDiagnostic==='legacy_candidate_ineligible'&&candidateDiagnostic?{candidateDiagnostic}:{}),
  ...(reason==='scope_or_alias'&&scopeDiagnostic==='other_task_unproven'&&otherTaskDiagnostic?{otherTaskDiagnostic}:{})});
const countsView=(r:ReturnType<typeof readEditorialRepairRouting>)=>({observation:'tracked_rows_as_of_source_capture_not_live_inventory' as const,policyVersion:r.policyVersion,rubricVersion:r.rubricVersion,valueRiskMax:r.valueRiskMax,capturedAt:r.capturedAt,coverage:r.coverage,counts:r.counts,recheckEvidence:r.recheckEvidence,evidenceCoverage:r.evidenceCoverage,...(r.samplePolicyBreakdown?{samplePolicyBreakdown:r.samplePolicyBreakdown}:{})});
// Diagnostic only: keep the existing uniform timestamp gate unchanged. A
// Z-normalized Firestore stream can differ at sub-millisecond precision.
function distinctReadTimes(rows:any[]):SiteWorklistUnavailableReason {
  const stamps=rows.map(r=>typeof r.readTime==='string'&&r.readTime.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/));
  if(stamps.some(m=>!m))return 'readtime_not_uniform';
  const ordered=stamps.map(m=>m[1]+'.'+(m[2]??'').padEnd(9,'0'));
  return ordered.some((s,i)=>i>0&&s<ordered[i-1]!)?'readtime_nonmonotonic':'readtime_monotonic_distinct';
}
const validDate=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s)&&Number.isFinite(Date.parse(s));

// Read-only convenience for an explicitly requested site worklist. The
// routing engine has already selected these rows. Bind an optional full-body
// hash only to a unique, exact native visit from this very digest. Missing or
// ambiguous proof changes neither routing nor the old row fields.
type ScopedReviewCandidate = ReviewCandidate & { fullSha?: string };
// Native triage records clock().toISOString(), with exact UTC milliseconds.
// Date.parse alone accepts impossible calendar dates and discards finer
// precision; neither may establish this optional evidence.
const canonicalObservationDate=(s:unknown):s is string=>
  typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)&&
  Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString()===s;
function withObservedFullSha(active:readonly ReviewCandidate[], raw:EditorialTriage, siteUrl:string):ScopedReviewCandidate[] {
  // Never trust a field of this new response name if it is present in an old
  // persisted queue row. Only the verified visit below can supply it.
  const clean=active.map(q=>{
    const {fullSha:_unbound,...row}=q as ReviewCandidate & {fullSha?:unknown};
    return row;
  });
  let origin:string;
  try{
    const site=new URL(siteUrl);
    if(site.protocol!=='https:'||site.username||site.password||site.port||site.search||site.hash)return clean;
    origin=site.origin;
  }catch{return clean;}
  if(!clean.length||!Array.isArray(raw.visits)||!canonicalObservationDate(raw.capturedAt))return clean;
  const captured=Date.parse(raw.capturedAt);
  type Visit=NonNullable<EditorialTriage['visits']>[number];
  const visits=new Map<string,Visit>(), duplicate=new Set<string>();
  for(const v of raw.visits){
    if(typeof v?.key!=='string'||!/^[0-9a-f]{32}$/.test(v.key))continue;
    if(visits.has(v.key))duplicate.add(v.key);
    else visits.set(v.key,v);
  }
  const validRisk=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
  const sha=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
  return clean.map(q=>{
    if(typeof q.url!=='string'||publicArticleUrl(q.url,origin)!==q.url||/\/{2,}/.test(new URL(q.url).pathname))return q;
    const key=canonicalKey(q.url), v=visits.get(key), marker=requiredPublicExtractorVersion(q.url);
    const observation=v?.routingObservation, released=observation?.lastKnownReleaseAt;
    const releasePresent=!!observation&&Object.hasOwn(observation,'lastKnownReleaseAt');
    if(!key||duplicate.has(key)||!v||
      v.scoreRubricVersion!==CLEF_REPAIR_RUBRIC||matchedEditorialSamplePolicy(q,v)===null||
      ((q.samplePolicyVersion===CLEF_SAMPLE_POLICY_V2||q.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3)&&(verifiedNativeReceiptPolicy(q,v,captured)!==q.samplePolicyVersion||
       Object.hasOwn(v,'lastNativeAttempt')))||
      (v.unavailable!==undefined&&v.unavailable!==false)||v.pendingScoreReason!==undefined||
      !canonicalObservationDate(q.observedAt)||!canonicalObservationDate(v.scoredAt)||
      v.at!==q.observedAt||Date.parse(v.scoredAt)>Date.parse(v.at)||Date.parse(v.at)>captured||
      !sha(v.fullSha)||!sha(q.excerptSha)||q.excerptSha!==v.excerptSha||
      !validRisk(q.valueRisk)||!validRisk(q.claimRisk)||q.valueRisk!==v.valueRisk||q.claimRisk!==v.claimRisk||
      q.bodyExtractorVersion!==marker||v.bodyExtractorVersion!==marker||
      observation?.inventorySeenAt!==raw.capturedAt||
      releasePresent&&!(typeof released==='number'&&Number.isSafeInteger(released)&&released>0&&released<=Date.parse(v.at)&&released<=captured))return q;
    return {...q,fullSha:v.fullSha};
  });
}



const fields=['siteId','repo','status','targetUrls','resultCommitSha','history','gitOperationCheckpoint','deploymentVerification'];
// These optional fields are only used to prove an explicit terminal
// wrong-target cancellation. Existing legacy records retain their original
// decoding/routing behavior if the extra fields are absent or malformed.
const wrongTargetProofFields=['executionClaim','deliveryHandoff'];
const projectionFields=[...fields,...wrongTargetProofFields];
// These two additional fields are required only for the live identity-only
// exception, never for ordinary worklist or daily task evidence.
const liveAliasProofFields=['completedAt','acceptanceChecks'];
const ownershipProofFields=['articleIds'];
type Scope={id:string;repository?:string;productionUrl:string};
type Evidence={keys:string[];blocked:Set<string>;manual:Set<string>;releases:Map<string,number>;valid:boolean;historicalIssueRefused?:true};
type LiveAliasResolver=(sourceUrl:string,scope:{id:string;repository:string;productionUrl:string},documentNames:readonly string[],report:ReportScopeDiagnostic)=>Promise<string|null>;

// Only a genuinely unstarted, unbound, single-target old proposal can use
// fresh read-only provider identity proof. It will always remain held, never
// become a release or an actionable target. No optional receipt is fabricated.
type CandidateDecision={source:string;failure?:never}|{source:null;failure:CandidateDiagnostic};
function unstartedLegacyScopeTarget(t:any,rawFields:Record<string,unknown>,site:Scope,now:number):CandidateDecision {
  const fail=(failure:CandidateDiagnostic):CandidateDecision=>({source:null,failure});
  const exact=(x:any,ks:string[])=>!!x&&typeof x==='object'&&!Array.isArray(x)&&
    Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
  if(t.siteId!==site.id||!site.repository||t.repo!==site.repository)return fail('site_or_repo_mismatch');
  if(t.status!=='proposed')return fail('status_not_proposed');
  if(!Array.isArray(t.targetUrls)||t.targetUrls.length!==1)return fail('target_shape_or_nonlegacy');
  const src=t.targetUrls[0];
  if(typeof src!=='string'||!/^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pages\.dev\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\/?$/.test(src)||
    new URL(src).origin===new URL(site.productionUrl).origin)return fail('target_shape_or_nonlegacy');
  const present=(k:string)=>Object.hasOwn(rawFields,k);
  // Only normalization defaults explicitly defined by the ordinary task
  // contract may stand in for a definitely missing property. In particular,
  // decodeTask drops malformed optional proof fields; never confuse that with
  // a genuinely absent field. Do not mutate t or use these values as evidence
  // for a release, a claim, an active task, or a write.
  const normalizedFields=['executionClaim','gitOperationCheckpoint','acceptanceChecks','deliveryHandoff','deploymentVerification'];
  const explicitFields=['completedAt','resultCommitSha'];
  if([...normalizedFields,...explicitFields].some(k=>present(k)&&!validField(rawFields[k])))return fail('proof_field_invalid_encoding');
  if(explicitFields.some(k=>!present(k)))return fail('proof_field_missing');
  const valueOrAbsentDefault=(k:string,defaultValue:unknown)=>present(k)?t[k]:defaultValue;
  if(valueOrAbsentDefault('executionClaim',null)!==null||valueOrAbsentDefault('gitOperationCheckpoint',null)!==null||
    t.resultCommitSha!==null||t.completedAt!==null)return fail('ownership_or_completion_unproven');
  const checks=valueOrAbsentDefault('acceptanceChecks',[]);
  if(!Array.isArray(checks)||checks.length!==0)return fail('acceptance_unproven');
  const v=valueOrAbsentDefault('deploymentVerification',defaultDeploymentVerification(t));
  if(!exact(v,['status','productionUrl','deployedCommitSha','checkedAt','detail'])||v.status!=='pending'||
    v.productionUrl!==src||v.deployedCommitSha!==null||v.checkedAt!==null||typeof v.detail!=='string')return fail('deployment_shape');
  const h=valueOrAbsentDefault('deliveryHandoff',defaultDeliveryHandoff());
  if(!exact(h,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'])||
    h.state!=='none'||h.validationSummary!==''||h.lastError!==''||
    ['updatedAt','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'].some(k=>h[k]!==null))return fail('handoff_shape');
  const events=new Set(['ready','skipped_cooldown','cooldown_deferred','allocation_classified']);
  if(!Array.isArray(t.history)||!t.history.length||t.history[0]?.event!=='ready'||
    t.history.some((h:any,i:number)=>!exact(h,['event','at','actor','detail'])||!events.has(h.event)||
    !validDate(h.at)||Date.parse(h.at)>now||i>0&&Date.parse(h.at)<Date.parse(t.history[i-1].at)||
    typeof h.actor!=='string'||!h.actor.trim()||typeof h.detail!=='string'||!h.detail.trim())||
    hasRecordedSeoTaskRefusal(t))return fail('history_or_refusal');
  return {source:src};
}
function scopedKey(url:unknown,origin:string):string {
  if(typeof url!=='string')throw Error('bad target');
  const u=new URL(url);
  if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password||u.hash||u.search)throw Error('target scope');
  const key=canonicalKey(u.href);
  if(!key)throw Error('bad canonical key');
  return key;
}
function decodeTask(d:any):any {
  if(typeof d.name!=='string'||!/^projects\/[^/]+\/databases\/[^/]+\/documents\/seoTasks\/[^/]+$/.test(d.name))throw Error('invalid task document');
  if(!d.fields||typeof d.fields!=='object'||Array.isArray(d.fields)||
    fields.some(k=>Object.hasOwn(d.fields,k)&&!validField(d.fields[k]))||
    !['siteId','targetUrls'].every(k=>Object.hasOwn(d.fields,k)))throw Error('invalid task fields');
  return Object.fromEntries([...fields.filter(k=>Object.hasOwn(d.fields,k)),
    ...[...wrongTargetProofFields,...liveAliasProofFields,...ownershipProofFields].filter(k=>Object.hasOwn(d.fields,k)&&validField(d.fields[k]))].map(k=>[k,value(d.fields[k])]));
}
// Only an explicitly cancelled, never-delivered, wholly foreign mistaken
// target can be neutral evidence. This is not an alias or a release: no URL
// from this task is mapped to the registered site. Missing/unknown fields
// fall back to the original strict legacy alias validation.
function cancelledWrongTarget(t:any,site:Scope,origin:string,now:number):boolean {
  const exactKeys=(x:any,ks:string[])=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
  if(t.siteId!==site.id||!site.repository||t.repo!==site.repository||t.status!=='cancelled'||
    t.executionClaim!==null||t.gitOperationCheckpoint!==null||t.resultCommitSha!==null||
    !Array.isArray(t.history)||t.history.length!==3)return false;
  const events=['ready','worker_claimed','cancelled_wrong_target'];
  if(t.history.some((h:any,i:number)=>!exactKeys(h,['event','at','actor','detail'])||h.event!==events[i]||
    !validDate(h.at)||Date.parse(h.at)>now||i>0&&Date.parse(h.at)<Date.parse(t.history[i-1].at)||
    typeof h.actor!=='string'||!h.actor.trim()||typeof h.detail!=='string'||!h.detail.trim())||hasRecordedSeoTaskRefusal(t))return false;
  const h=t.deliveryHandoff;
  if(!exactKeys(h,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'])||
    h.state!=='none'||h.validationSummary!==''||h.lastError!==''||
    ['updatedAt','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'].some(k=>h[k]!==null))return false;
  const v=t.deploymentVerification;
  if(!exactKeys(v,['status','productionUrl','deployedCommitSha','checkedAt','detail'])||
    v.status!=='pending'||v.deployedCommitSha!==null||v.checkedAt!==null||
    typeof v.detail!=='string'||!t.targetUrls.includes(v.productionUrl))return false;
  // Do not treat a legacy Pages origin as a wrong-target cancellation.
  // Require exact, unique HTTPS targets with no local/mixed URL or query.
  try {
    const urls=t.targetUrls.map((s:unknown)=>{
      if(typeof s!=='string'||/[?#]/.test(s))throw Error('bad target');
      const u=new URL(s);
      if(u.protocol!=='https:'||u.origin===origin||u.host!==u.hostname||u.username||u.password||
        u.pathname.startsWith('//')||u.href!==s||u.hostname.endsWith('.')||/(?:^|\.)pages\.dev$/i.test(u.hostname))throw Error('bad target');
      return u;
    });
    const proof=new URL(v.productionUrl);
    return urls.length>0&&new Set(t.targetUrls).size===urls.length&&urls.every((u:URL)=>u.origin===proof.origin);
  }catch{return false;}
}

// Internal transient identity of an already-recognized #434 terminal neutral row.
// A normalized mixed record alone never establishes scope: the exact identity
// must also occur in a completely proved site of the strict raw cohort read.
export function editorialNeutralTaskWitness(taskId:unknown,t:any,site:Scope,now=Date.now()):string|null {
  try{
    if(typeof taskId!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(taskId)||
      !cancelledWrongTarget(t,site,new URL(site.productionUrl).origin,now))return null;
    const h=t.deliveryHandoff,v=t.deploymentVerification;
    const identity=[taskId,site.productionUrl,t.siteId,t.repo,t.status,t.targetUrls,t.resultCommitSha,
      t.history.map((e:any)=>[e.event,e.at,e.actor,e.detail]),t.gitOperationCheckpoint,t.executionClaim,
      [h.state,h.validationSummary,h.updatedAt,h.lastError,h.handedOffAt,h.baseSha,h.headSha,h.branch,h.prUrl,h.prNumber],
      [v.status,v.productionUrl,v.deployedCommitSha,v.checkedAt,v.detail]];
    return createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  }catch{return null;}
}
// Sidecar comes only from the already-read original human-feed document.
// The public decoder may otherwise replace its real key with a stored id or
// normalize missing proof fields. Both raw identity and normalized row must
// agree with the same strict witness; neither is a negative proof by itself.
export function editorialMixedNeutralTaskWitness(document:any,task:any,site:Scope,expectedParent:string,now=Date.now()):string|null {
  try{
    if(typeof task?.id!=='string'||typeof expectedParent!=='string'||!/^projects\/[^/]+\/databases\/\(default\)\/documents\/seoTasks$/.test(expectedParent)||
      document?.name!==expectedParent+'/'+task.id)return null;
    const stored=document.fields?.id;
    if(Object.hasOwn(document.fields??{},'id')&&(!validField(stored)||stored.stringValue!==task.id))return null;
    const raw=editorialNeutralTaskWitness(task.id,decodeTask(document),site,now);
    return raw&&raw===editorialNeutralTaskWitness(task.id,task,site,now)?raw:null;
  }catch{return null;}
}
export function retainUnprovedEditorialNeutralAliases(incomplete:Set<string>,pending:ReadonlyArray<readonly [string,string]>,confirmed:ReadonlySet<string>):void {
  // Never clear any independently unproved alias, even on this same site.
  for(const [id,witness] of pending)if(!confirmed.has(witness))incomplete.add(id);
}

// A structured, never-started wrong-domain cancellation with a subsequently
// completed canonical replacement can no longer poison an entire site's query.
// This is not alias or release proof. The old record contributes only holds
// for the already independently verified replacement scope.
type CorrectedWrongTarget={paths:string[];at:number;legacyReplan?:{successorId:string;supersededAt:number;path:string}};
function strictCorrectionPaths(targets:unknown,origin:string,foreign:boolean):string[]|null {
  if(!Array.isArray(targets)||!targets.length)return null;
  try{
    const urls=targets.map(s=>{
      if(typeof s!=='string'||!/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\/?$/.test(s))throw Error('target');
      const u=new URL(s);
      if(u.href!==s||u.protocol!=='https:'||u.host!==u.hostname||u.username||u.password||u.search||u.hash||
        (u.origin!==origin)!==foreign||/(?:^|\.)pages\.dev$/i.test(u.hostname))throw Error('target');
      return u;
    });
    const paths=urls.map(u=>u.pathname.replace(/\/$/,'')).sort();
    if(!urls.every(u=>u.origin===urls[0].origin)||new Set(paths).size!==paths.length)return null;
    return paths;
  }catch{return null;}
}
const correctionExactKeys=(x:any,ks:string[])=>!!x&&typeof x==='object'&&!Array.isArray(x)&&
  Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
function correctionHistory(t:any,now:number):boolean{
  return Array.isArray(t.history)&&t.history.length>0&&t.history.every((h:any,i:number)=>
    correctionExactKeys(h,['event','at','actor','detail'])&&typeof h.event==='string'&&!!h.event.trim()&&
    validDate(h.at)&&Date.parse(h.at)<=now&&(i===0||Date.parse(h.at)>=Date.parse(t.history[i-1].at))&&
    typeof h.actor==='string'&&!!h.actor.trim()&&typeof h.detail==='string'&&!!h.detail.trim())&&
    !hasRecordedSeoTaskRefusal(t);
}
function correctedWrongTarget(t:any,rawFields:Record<string,unknown>,site:Scope,now:number):CorrectedWrongTarget|null {
  if(t.siteId!==site.id||!site.repository||t.repo!==site.repository||!correctionHistory(t,now))return null;
  const origin=new URL(site.productionUrl).origin;
  let paths:string[]|null=null, at:number, legacyReplan:CorrectedWrongTarget['legacyReplan'];
  if(t.status==='superseded'){
    // Old proposed Pages URL replaced before any implementation. This is
    // held foreign scope, not evidence that the old hostname is an alias.
    const events=['ready','worker_claimed','skipped_cooldown','skipped_cooldown','cooldown_deferred',
      'allocation_classified','revalidated_and_reopened','cooldown_deferred','superseded_by_current_year_canonical_replan'];
    const last=t.history.at(-1),prior=t.history.at(-2);
    const successor=last?.event==='superseded_by_current_year_canonical_replan'&&
      /^Replacement ([A-Za-z0-9_-]{1,100}) saved and read back ready\. Old proposed \d{4}\/Pages URL task was never implemented and has no unresolved claim\/checkpoint\/PR\/ref\. Exact canonical post-update crawl \d{4}-\d{2}-\d{2}, changeAllowed true, \d{4} official SKU and planner guide confirmed\. Preserve old evidence; this is not completed delivery\.$/.exec(last.detail);
    const target=Array.isArray(t.targetUrls)&&t.targetUrls.length===1&&typeof t.targetUrls[0]==='string'&&
      /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pages\.dev\/blog\/([a-z0-9_-]+)\/?$/.exec(t.targetUrls[0]);
    if(!successor||!target||new URL(target[0]).href!==target[0]||new URL(target[0]).origin===origin||
      !prior||JSON.stringify(t.history.map((ev:any)=>ev.event))!==JSON.stringify(events)||
      Date.parse(last.at)<=Date.parse(prior.at)||
      !Object.hasOwn(rawFields,'articleIds')||!validField(rawFields.articleIds)||!Array.isArray(t.articleIds)||t.articleIds.length!==0||
      Object.keys(rawFields).length!==EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.length||
      EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.some(k=>!Object.hasOwn(rawFields,k)||!validField(rawFields[k])))return null;
    paths=['/blog/'+target[1]];at=Date.parse(prior.at);
    legacyReplan={successorId:successor[1],supersededAt:Date.parse(last.at),path:'src/content/blog/'+target[1]+'.mdx'};
  }else{
    if(t.status!=='cancelled'||t.history.length!==2||t.history[0].event!=='ready'||
      t.history[1].event!=='target_url_correction'||t.history[0].actor!==t.history[1].actor||
      Date.parse(t.history[1].at)<=Date.parse(t.history[0].at))return null;
    paths=strictCorrectionPaths(t.targetUrls,origin,true);
    at=Date.parse(t.history[1].at);
  }
  if(!paths)return null;
  const present=(k:string)=>Object.hasOwn(rawFields,k);
  const defaults=['executionClaim','gitOperationCheckpoint','acceptanceChecks','deliveryHandoff','deploymentVerification'];
  const explicit=['completedAt','resultCommitSha'];
  if([...defaults,...explicit].some(k=>present(k)&&!validField(rawFields[k]))||explicit.some(k=>!present(k)))return null;
  const valueOrAbsentDefault=(k:string,d:unknown)=>present(k)?t[k]:d;
  if(valueOrAbsentDefault('executionClaim',null)!==null||valueOrAbsentDefault('gitOperationCheckpoint',null)!==null||
    t.completedAt!==null||t.resultCommitSha!==null)return null;
  const checks=valueOrAbsentDefault('acceptanceChecks',[]);
  if(!Array.isArray(checks)||checks.length!==0)return null;
  const v=valueOrAbsentDefault('deploymentVerification',defaultDeploymentVerification(t));
  if(!correctionExactKeys(v,['status','productionUrl','deployedCommitSha','checkedAt','detail'])||v.status!=='pending'||
    !t.targetUrls.includes(v.productionUrl)||v.deployedCommitSha!==null||v.checkedAt!==null||typeof v.detail!=='string')return null;
  const h=valueOrAbsentDefault('deliveryHandoff',defaultDeliveryHandoff());
  if(!correctionExactKeys(h,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'])||
    h.state!=='none'||h.validationSummary!==''||h.lastError!==''||
    ['updatedAt','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'].some(k=>h[k]!==null))return null;
  return {paths,at,...(legacyReplan?{legacyReplan}:{})};
}
function correctionReplacement(candidate:CorrectedWrongTarget,records:{name:string;task:any;rawFields:Record<string,unknown>;evidence:Evidence}[],
  site:Scope,now:number):{name:string;keys:string[]}|null{
  const origin=new URL(site.productionUrl).origin;
  const matches=records.filter(({name,task:t})=>t.status==='completed'&&
    (!candidate.legacyReplan||name.slice(name.lastIndexOf('/')+1)===candidate.legacyReplan.successorId)&&
    JSON.stringify(strictCorrectionPaths(t.targetUrls,origin,false))===JSON.stringify(candidate.paths));
  if(matches.length!==1)return null;
  const {name,task:t,rawFields,evidence}=matches[0]!;
  const present=(k:string)=>Object.hasOwn(rawFields,k);
  if(t.siteId!==site.id||t.repo!==site.repository||!evidence.valid||!correctionHistory(t,now)||
    t.history[0].event!=='ready'||Date.parse(t.history[0].at)<=candidate.at||
    !validDate(t.completedAt)||Date.parse(t.completedAt)<Date.parse(t.history[0].at)||
    !present('completedAt')||!validField(rawFields.completedAt)||!present('resultCommitSha')||!validField(rawFields.resultCommitSha)||
    typeof t.resultCommitSha!=='string'||!/^[a-f0-9]{40}$/.test(t.resultCommitSha)||
    present('executionClaim')&&(!validField(rawFields.executionClaim)||t.executionClaim!==null)||
    t.gitOperationCheckpoint?.phase!=='handed_off'||t.deliveryHandoff?.state!=='merged'||
    t.deliveryHandoff?.lastError!==''||t.history.at(-1)?.event!=='delivery_merged'||
    t.history.at(-1)?.actor!=='seo_delivery_controller'||t.history.at(-1)?.at!==t.completedAt)return null;
  const cp=t.gitOperationCheckpoint,h=t.deliveryHandoff,branch='seo/'+name.split('/').at(-1);
  if(candidate.legacyReplan&&(
    Object.keys(rawFields).length!==EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.length||
    EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.some(k=>!Object.hasOwn(rawFields,k)||!validField(rawFields[k]))||
    t.executionClaim!==null||Date.parse(t.history[0].at)>=candidate.legacyReplan.supersededAt||
    !Array.isArray(t.articleIds)||t.articleIds.length!==1||typeof t.articleIds[0]!=='string'||!(/^[A-Za-z0-9_-]{1,100}$/).test(t.articleIds[0])||
    !Array.isArray(t.acceptanceChecks)||t.acceptanceChecks.length!==0||
    JSON.stringify(t.history.map((ev:any)=>ev.event))!==JSON.stringify(['ready','worker_claimed','git_checkpoint_started',
      'git_checkpoint_handoff_intent','delivery_push_pending','delivery_push_reconciled','delivery_pr_opened','central_ci_passed','delivery_merged'])||
    Date.parse(t.history[1].at)<candidate.legacyReplan.supersededAt||
    !Array.isArray(cp.paths)||cp.paths.length!==1||cp.paths[0]!==candidate.legacyReplan.path))return null;
  if(!correctionExactKeys(cp,['phase','runId','transport','branch','baseSha','headSha','paths','detail','updatedAt'])||
    cp.branch!==branch||cp.transport!=='prepared'||typeof cp.runId!=='string'||!cp.runId.trim()||
    ![cp.baseSha,cp.headSha].every(x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x))||
    !Array.isArray(cp.paths)||!cp.paths.length||cp.paths.some((x:any)=>typeof x!=='string'||!x.trim())||
    new Set(cp.paths).size!==cp.paths.length||!validDate(cp.updatedAt)||Date.parse(cp.updatedAt)<Date.parse(t.history[0].at)||
    Date.parse(cp.updatedAt)>Date.parse(t.completedAt)||typeof cp.detail!=='string'||
    !correctionExactKeys(h,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'])||
    h.branch!==branch||h.baseSha!==cp.baseSha||h.headSha!==cp.headSha||h.updatedAt!==t.completedAt||
    !validDate(h.handedOffAt)||Date.parse(h.handedOffAt)<Date.parse(cp.updatedAt)||Date.parse(h.handedOffAt)>Date.parse(t.completedAt)||
    !Number.isSafeInteger(h.prNumber)||h.prNumber<=0||h.prUrl!=='https://github.com/'+t.repo+'/pull/'+h.prNumber||
    typeof h.validationSummary!=='string'||!h.validationSummary.trim())return null;
  // The replacement is accepted only by the ordinary release validator, its
  // own completed commit and the already-established canonical evidence.
  try{validateVerifiedReleaseTasks([t],now);scopedKey(t.deploymentVerification.productionUrl,origin);}catch{return null;}
  if(t.deploymentVerification.deployedCommitSha!==t.resultCommitSha||
    Date.parse(t.deploymentVerification.checkedAt)<Date.parse(t.completedAt)||
    evidence.keys.length!==candidate.paths.length||evidence.releases.size!==candidate.paths.length||
    evidence.keys.some(k=>!evidence.releases.has(k)||evidence.manual.has(k)||evidence.blocked.has(k)))return null;
  return {name,keys:evidence.keys};
}

// Historical public-body verification could mark a completed Task verified without
// a provider deployment commit. Its already-known canonical target must stay
// held; it is not release evidence and must not poison unrelated ownership.
function knownCompletedBodyOnlyHold(t:any,site:Scope,now:number):boolean {
  const v=t.deploymentVerification,h=t.deliveryHandoff,cp=t.gitOperationCheckpoint;
  const sha=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
  const at=(x:unknown):x is string=>canonicalObservationDate(x)&&Date.parse(x)<=now;
  if(t.status!=='completed'||t.siteId!==site.id||!site.repository||t.repo!==site.repository||
    t.targetUrls.length!==1||t.executionClaim!==null||!sha(t.resultCommitSha)||!at(t.completedAt)||
    !Array.isArray(t.articleIds)||t.articleIds.length!==0||!Array.isArray(t.acceptanceChecks)||t.acceptanceChecks.length!==0||
    !correctionExactKeys(v,['status','checkedAt','productionUrl','deployedCommitSha','detail'])||
    v.status!=='verified'||v.deployedCommitSha!==null||!at(v.checkedAt)||v.productionUrl!==t.targetUrls[0]||
    typeof v.detail!=='string'||!v.detail.trim()||hasRecordedSeoTaskRefusal(t))return false;
  try{
    const u=new URL(t.targetUrls[0]),origin=new URL(site.productionUrl).origin;
    if(u.href!==t.targetUrls[0]||u.protocol!=='https:'||u.origin!==origin||u.username||u.password||
      u.search||u.hash||/[?#%]/.test(t.targetUrls[0])||u.pathname.includes('//'))return false;
  }catch{return false;}
  if(!t.history.length||!t.history.every((x:any,i:number)=>correctionExactKeys(x,['event','at','actor','detail'])&&
    at(x.at)&&(i===0||Date.parse(x.at)>=Date.parse(t.history[i-1].at))&&
    typeof x.actor==='string'&&!!x.actor.trim()&&typeof x.detail==='string'&&!!x.detail.trim()))return false;
  const events=(expected:string[])=>t.history.length===expected.length&&expected.every((e,i)=>t.history[i].event===e);
  if(!correctionExactKeys(h,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber']))return false;
  if(cp===null&&events(['ready','worker_claimed','public_version_editorial_pass_no_content_change','public_body_reclassified_without_git_change']))
    return h.state==='none'&&h.validationSummary===''&&h.lastError===''&&
      ['updatedAt','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'].every(k=>h[k]===null)&&
      t.history[3].at===t.completedAt&&Date.parse(t.history[2].at)<=Date.parse(v.checkedAt)&&Date.parse(v.checkedAt)<=Date.parse(t.completedAt);
  return events(['ready','worker_claimed','git_operation_started','worker_git_handoff_intent','direct_repository_batch_merged','verified_public_article_body'])&&
    correctionExactKeys(cp,['phase','runId','transport','branch','baseSha','headSha','paths','detail','updatedAt'])&&
    cp.phase==='handed_off'&&cp.transport==='prepared'&&typeof cp.runId==='string'&&!!cp.runId.trim()&&
    typeof cp.branch==='string'&&cp.branch.startsWith('seo/')&&sha(cp.baseSha)&&sha(cp.headSha)&&
    Array.isArray(cp.paths)&&cp.paths.length>0&&cp.paths.every((p:unknown)=>typeof p==='string'&&!!p.trim())&&
    typeof cp.detail==='string'&&at(cp.updatedAt)&&h.state==='merged'&&h.branch===cp.branch&&h.baseSha===cp.baseSha&&h.headSha===cp.headSha&&
    Number.isSafeInteger(h.prNumber)&&h.prNumber>0&&h.prUrl==='https://github.com/'+site.repository+'/pull/'+h.prNumber&&
    h.lastError===''&&typeof h.validationSummary==='string'&&at(h.handedOffAt)&&at(h.updatedAt)&&
    t.history[4].at===t.completedAt&&Date.parse(t.completedAt)<=Date.parse(v.checkedAt)&&Date.parse(v.checkedAt)<=Date.parse(t.history[5].at);
}

// Shared exact target and receipt validator. In a complete daily cohort require
// the registered repository too; local legacy worklist keeps its conservative
// known-target quarantine semantics.
function taskEvidence(t:any,site:Scope,now:number,strictRepo:boolean,reviewedVerifiedReleaseAt?:number,reviewedNoEditReleaseAt?:number):Evidence {
  const origin=new URL(site.productionUrl).origin;
  if(t.siteId!==site.id||!Array.isArray(t.targetUrls)||!t.targetUrls.length||
    (strictRepo&&(!site.repository||t.repo!==site.repository)))throw Error('task scope');
  if(cancelledWrongTarget(t,site,origin,now))return {keys:[],blocked:new Set(),manual:new Set(),releases:new Map(),valid:true};
  const alias=t.targetUrls.some((x:any)=>typeof x==='string'&&new URL(x).origin!==origin)
    ? verifiedLegacyPagesTargets(t,site.id,site.repository??'',site.productionUrl,now):null;
  const keys=t.targetUrls.map((url:string)=>scopedKey(alias?.targets.get(url)??url,origin));
  const blocked=new Set<string>(),manual=new Set<string>(),releases=new Map<string,number>();
  const identityOnly=new Set<string>();
  if(alias?.mode==='identity_only')for(const target of alias.targets.values()){
    const k=scopedKey(target,origin);identityOnly.add(k);blocked.add(k);
  }
  const quarantine=(valid=false):Evidence=>{
    for(const k of keys)blocked.add(k);
    return {keys,blocked,manual,releases,valid};
  };
  if(!states.has(t.status)||!Array.isArray(t.history)||t.history.some((h:any)=>typeof h?.event!=='string'||!h.event.trim())||
    !verification.has(t.deploymentVerification?.status))return quarantine();
  // Older records legitimately omit this optional checkpoint. The existing
  // worklist quarantines their known targets; do not let this documented shape
  // make unrelated URLs permanently inaccessible. It yields no release proof.
  if(t.gitOperationCheckpoint===undefined)return quarantine(true);
  if(!(t.gitOperationCheckpoint===null||phases.has(t.gitOperationCheckpoint?.phase)))return quarantine();
  const refusal=hasRecordedSeoTaskRefusal(t)||t.gitOperationCheckpoint?.phase==='review_required';
  if(refusal)for(const k of keys)manual.add(k);
  if(active.has(t.status)||refusal||((t.status==='completed'||t.gitOperationCheckpoint?.phase==='handed_off')&&t.deploymentVerification.status!=='verified'))
    for(const k of keys)blocked.add(k);
  if(t.deploymentVerification.status==='verified'){
    // Superseded legacy rows and an in-progress task with a verified
    // partial deployment are known holds, never release evidence. Verify
    // the receipt shape, but do not treat that task as completed (or its
    // targeted URLs as released). Complete scoped lookup may still prove
    // unrelated URLs. Unknown/malformed receipts stay invalid.
    const partialInProgress=t.status==='in_progress'&&typeof t.resultCommitSha==='string'&&
      /^[a-f0-9]{40}$/.test(t.resultCommitSha)&&t.resultCommitSha===t.deploymentVerification.deployedCommitSha;
    if(t.status==='superseded'||partialInProgress){
      try{validateVerifiedReleaseTasks([{...t,status:'completed'}],now);}catch{return quarantine();}
      if(strictRepo){try{scopedKey(t.deploymentVerification.productionUrl,origin);}catch{return quarantine();}}
      return quarantine(true);
    }
    try {
      validateVerifiedReleaseTasks([t],now);
      if(strictRepo)scopedKey(t.deploymentVerification.productionUrl,origin);
    }catch{return !strictRepo&&knownCompletedBodyOnlyHold(t,site,now)?quarantine(true):quarantine();}
    const noEditMarker=t.deploymentVerification.noEditPublicationBinding!=null;
    // A new internal marker is never an ordinary caller audit receipt. Until
    // the exact routed physical proof is established, retain known-target
    // quarantine; local complete scope may resolve it without another read.
    if(noEditMarker!== (reviewedNoEditReleaseAt!==undefined)||
      noEditMarker&&(!Number.isSafeInteger(reviewedNoEditReleaseAt)||reviewedNoEditReleaseAt!<=0||
        reviewedNoEditReleaseAt!>Date.parse(t.deploymentVerification.checkedAt)))return quarantine(true);
    const reserved=t.history.some((ev:any)=>isReservedMergedRecoveryEvent(ev.event));
    // Never let a later audit date from a reserved recovery become a false
    // release observation. An incomplete exact proof is conservatively held.
    if((reserved||reviewedVerifiedReleaseAt!==undefined)&&(!Number.isSafeInteger(reviewedVerifiedReleaseAt)||reviewedVerifiedReleaseAt!<=0||
      reviewedVerifiedReleaseAt!>Date.parse(t.deploymentVerification.checkedAt)))return quarantine(true);
    for(const k of keys)if(!identityOnly.has(k))releases.set(k,reviewedNoEditReleaseAt??reviewedVerifiedReleaseAt??Date.parse(t.deploymentVerification.checkedAt));
  }
  return {keys,blocked,manual,releases,valid:true};
}
export const EDITORIAL_COHORT_LIMIT=EDITORIAL_DAILY_COHORT_LIMIT;
// Stable striped rotation: adjacent heavy site IDs no longer fill a single
// lexicographic group. Every ceil(N/6) consecutive group days still covers
// the roster exactly once. Independent singleton turns remain unchanged;
// a site with >=200 of its own rows stays partial.
export function editorialCohortSites<T extends {id:string}>(sites:T[],utcDay:number):T[] {
  const sorted=[...sites].sort((a,b)=>a.id.localeCompare(b.id));
  if(!sorted.length)return [];
  const step=Math.floor(utcDay/2);
  if(utcDay%2===1)return [sorted[step%sorted.length]];
  const groups=Math.ceil(sorted.length/6),group=step%groups;
  return sorted.filter((_,i)=>i%groups===group);
}
type CohortOrder='ASCENDING'|'DESCENDING';
const asciiSiteId=(id:unknown):id is string=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);
// Keep the selected striped site set and one 200-document cap unchanged.
// Reverse the order only between complete group cycles.
export function editorialCohortOrder(siteCount:number,utcDay:number):CohortOrder {
  if(!Number.isSafeInteger(siteCount)||siteCount<1||!Number.isSafeInteger(utcDay)||utcDay<0)throw Error('invalid cohort rotation');
  return utcDay%2===1||Math.floor(Math.floor(utcDay/2)/Math.ceil(siteCount/6))%2===0?'ASCENDING':'DESCENDING';
}
export function editorialCohortQuery(siteIds:string[],direction?:CohortOrder,limit=EDITORIAL_COHORT_LIMIT) {
  if(!Number.isSafeInteger(limit)||limit<1||limit>EDITORIAL_COHORT_LIMIT||
    !siteIds.length||siteIds.length>6||new Set(siteIds).size!==siteIds.length||
    (direction!==undefined&&(!['ASCENDING','DESCENDING'].includes(direction)||!siteIds.every(asciiSiteId))))throw Error('invalid cohort');
  return {structuredQuery:{from:[{collectionId:'seoTasks'}],
    where:{fieldFilter:{field:{fieldPath:'siteId'},op:'IN',value:{arrayValue:{values:siteIds.map(stringValue=>({stringValue}))}}}},
    select:{fields:EDITORIAL_SCOPE_TASK_PROJECTION.map(fieldPath=>({fieldPath}))},...(direction?{orderBy:[{field:{fieldPath:'siteId'},direction}]}:{}),limit}};
}
function absorb(target:Evidence,source:Evidence){
  for(const k of source.blocked)target.blocked.add(k);
  for(const k of source.manual)target.manual.add(k);
  for(const [k,at] of source.releases)target.releases.set(k,Math.max(target.releases.get(k)??0,at));
  target.valid=target.valid&&source.valid;
}
const blank=():Evidence=>({keys:[],blocked:new Set(),manual:new Set(),releases:new Map(),valid:true});
// Both private query lanes require a fresh, Z-normalized Firestore snapshot.
function strictTaskQueryTimestamp(x:unknown,readStartedAt:number,now:number):string {
  if(!validDate(x)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(x)||
    Date.parse(x)<readStartedAt-1000||Date.parse(x)>now+1000)throw Error('invalid query readTime');
  const [whole,fraction='']=x.slice(0,-1).split('.');
  return whole+'.'+fraction.padEnd(9,'0');
}
// One all-status projection, no fallback reads. Any ambiguous envelope/scope
// fails the whole cohort; a malformed known-site row invalidates that site.
type EditorialCohortEvidence={status:'sampled'|'capped'|'unavailable';bySite:Map<string,Evidence>;documentCount:number|null;
  completeSiteIds:string[];readTime?:string;neutralTaskWitnesses?:string[];miaiRecoveryVerified?:true;j82RecoveryVerified?:true;jobWorldNoEditVerified?:true};
export function readEditorialCohort(response:unknown,sites:Scope[],now=Date.now(),readStartedAt=now,query?:ReturnType<typeof editorialCohortQuery>,expectedParent?:string,strictBudgetEnvelope=false):EditorialCohortEvidence {
  const bySite=new Map<string,Evidence>(),lookup=new Map(sites.map(s=>[s.id,s]));
  const neutralWitnesses=new Map<string,string[]>();
  let exactMiaiReleaseVerified=false,exactJ82ReleaseVerified=false,exactJobWorldNoEditVerified=false;
  try{
    const docs=extractVerifiedReleaseDocuments(response);
    const limit=query?.structuredQuery.limit??EDITORIAL_COHORT_LIMIT;
    if(!Number.isSafeInteger(limit)||limit<1||limit>EDITORIAL_COHORT_LIMIT||docs.length>limit)throw Error('cohort exceeded limit');
    const capped=docs.length===limit;
    const direction=query?.structuredQuery.orderBy?.[0]?.direction;
    if(query&&JSON.stringify(query)!==JSON.stringify(editorialCohortQuery(sites.map(s=>s.id),direction,limit)))throw Error('cohort query identity mismatch');
    // Historical/unordered capped responses have no complete subset proof.
    if(capped&&!direction&&!strictBudgetEnvelope)return {status:'capped' as const,bySite,documentCount:docs.length,completeSiteIds:[] as string[]};
    // A negative completeness proof must refer to the actually routed project
    // and database, rather than just a self-consistent foreign collection.
    if(strictBudgetEnvelope&&!query)throw Error('missing exact budget query');
    if((strictBudgetEnvelope||capped&&direction)&&(typeof expectedParent!=='string'||!/^projects\/[^/]+\/databases\/\(default\)\/documents\/seoTasks$/.test(expectedParent)))throw Error('missing routed cohort parent');
    const rows=response as any[],readTime=rows.at(-1)?.readTime;
    // Firestore string ordering is UTF-8 byte order. Limit this proof to the
    // canonical ASCII site ids in our schema, using ordinary code-unit order.
    const before=(a:string,b:string)=>direction==='DESCENDING'?a>b:a<b;
    // Firestore explicitly guarantees earlier documents are unchanged through
    // a later monotonically increasing RunQuery readTime. Reject out-of-order,
    // stale/future and premature-done streams, rather than invent completeness.
    let previous='';
    for(const [i,r] of rows.entries()){
      const at=strictTaskQueryTimestamp(r.readTime,readStartedAt,now);
      if(at<previous||(r.done===true&&i!==rows.length-1)||
        ((capped||strictBudgetEnvelope)&&r.done!==undefined&&r.done!==true)||
        // A capped prefix is a negative completeness proof, not merely
        // positive freshness evidence. Use one fixed snapshot only.
        (capped&&previous&&at!==previous))throw Error('inconsistent cohort snapshot');
      previous=at;
    }
    const ids=new Set<string>();let collection:string|undefined,lastSite:string|undefined;
    for(const site of sites){
      const e=blank();
      try{if(!site.repository||!site.id)throw Error('missing registry identity');scopedKey(site.productionUrl,new URL(site.productionUrl).origin);}catch{e.valid=false;}
      bySite.set(site.id,e);
    }
    for(const d of docs as any[]){
      // Require unique full document names across every site before trusting
      // any negative coverage. Unknown site identity invalidates the cohort.
      if(typeof d.name!=='string'||!/^projects\/[^/]+\/databases\/[^/]+\/documents\/seoTasks\/[^/]+$/.test(d.name)||ids.has(d.name))throw Error('invalid cohort document');
      ids.add(d.name);
      const parent=d.name.slice(0,d.name.lastIndexOf('/'));
      if(collection&&collection!==parent||(strictBudgetEnvelope||capped&&direction)&&parent!==expectedParent)throw Error('inconsistent task collection');
      collection=parent;
      const id=d.fields?.siteId?.stringValue;
      const site=lookup.get(id);
      if(!site||!validField(d.fields.siteId)||(direction&&(!asciiSiteId(id)||(lastSite!==undefined&&before(id,lastSite)))))throw Error('unknown or unsorted cohort site');
      lastSite=id;
      const result=bySite.get(id)!;
      try{
        const t=decodeTask(d),evidenceTime=Math.min(Date.parse(readTime),now);
        const taskId=d.name.slice(d.name.lastIndexOf('/')+1);
        // Exact daily query/physical parent are already proved. Its 12-field
        // projection intentionally omits articleIds; never grant ownership
        // from it, only the same reserved verified release-time evidence.
        const reviewedAt=strictBudgetEnvelope&&!!query&&parent===expectedParent&&typeof expectedParent==='string'&&/^projects\/[^/]+\/databases\/\(default\)\/documents\/seoTasks$/.test(expectedParent)&&isReviewedMergedRecoveryId(taskId)&&
          !Object.hasOwn(d.fields,'id')&&!Object.hasOwn(d.fields,'articleIds')
          ?witnessedReviewedRecoveredReleaseAt({...t,id:taskId},true):null;
        const noEdit=strictBudgetEnvelope&&!!query&&parent===expectedParent&&typeof expectedParent==='string'&&/^projects\/[^/]+\/databases\/\(default\)\/documents\/seoTasks$/.test(expectedParent)&&
          taskId===JOBWORLD_NO_EDIT_ID&&!Object.hasOwn(d.fields,'id')&&!Object.hasOwn(d.fields,'articleIds')
          ?witnessedJobWorldNoEdit({...t,id:taskId},evidenceTime,true):null;
        const e=taskEvidence(t,site,evidenceTime,true,reviewedAt??undefined,noEdit?completedInstant(noEdit.deployedAt)??undefined:undefined);
        if(t.deploymentVerification?.noEditPublicationBinding!=null&&!noEdit)e.valid=false;
        if(noEdit&&e.valid&&e.releases.size===t.targetUrls.length)exactJobWorldNoEditVerified=true;
        const reserved=Array.isArray(t.history)&&t.history.some((ev:any)=>isReservedMergedRecoveryEvent(ev?.event));
        if(reserved&&reviewedAt===null)e.valid=false;
        if(reviewedAt!==null&&e.valid&&e.releases.size===t.targetUrls.length){
          if(taskId===MIAI_MERGED_RECOVERY_ID)exactMiaiReleaseVerified=true;
          if(taskId===JOBWORLD_J82_RECOVERY_ID)exactJ82ReleaseVerified=true;
        }
        absorb(result,e);
        // The exact cohort projection never requests the stored id field. Its
        // unexpected presence cannot attest a real document identity.
        if(strictBudgetEnvelope&&e.valid&&e.keys.length===0&&!Object.hasOwn(d.fields,'id')){
          const witness=editorialNeutralTaskWitness(d.name.slice(d.name.lastIndexOf('/')+1),t,site,evidenceTime);
          if(witness){const known=neutralWitnesses.get(id)??[];known.push(witness);neutralWitnesses.set(id,known);}
        }
      }catch{result.valid=false;}
    }
    // At the limit, only sites strictly before the last returned site in
    // the exact server order are complete, even when they had zero matches.
    // The boundary site and all later ones may have arbitrarily many unseen
    // records. Do not return even a partial release from those sites.
    if(capped){
      if(!direction)return {status:'capped' as const,bySite:new Map<string,Evidence>(),documentCount:docs.length,completeSiteIds:[] as string[]};
      if(!lastSite)throw Error('missing cohort boundary');
      for(const id of bySite.keys())if(!before(id,lastSite))bySite.delete(id);
    }
    const completeSiteIds=[...bySite].filter(([,e])=>e.valid).map(([id])=>id);
    const completeNeutralWitnesses=completeSiteIds.flatMap(id=>neutralWitnesses.get(id)??[]);
    return {status:capped?'capped' as const:'sampled' as const,bySite,documentCount:docs.length,readTime,completeSiteIds,
      ...(completeNeutralWitnesses.length?{neutralTaskWitnesses:completeNeutralWitnesses}:{}),
      ...(strictBudgetEnvelope&&exactMiaiReleaseVerified&&completeSiteIds.includes('miai-no-atode')?{miaiRecoveryVerified:true as const}:{}),
      ...(strictBudgetEnvelope&&exactJ82ReleaseVerified&&completeSiteIds.includes('wiki-job-world')?{j82RecoveryVerified:true as const}:{}),
      ...(strictBudgetEnvelope&&exactJobWorldNoEditVerified&&completeSiteIds.includes('wiki-job-world')?{jobWorldNoEditVerified:true as const}:{})};
  }catch{return {status:'unavailable' as const,bySite:new Map<string,Evidence>(),documentCount:null,completeSiteIds:[] as string[]};}
}

// One primary and one ordinary disjoint cohort; one residual singleton is
// allowed only through the explicit third-call lane inside the same reservation.
// Only strict complete responses refund unused capacity. Error/timeout,
// cap or uncertain envelope consumes its entire reserved limit; no refund.
// The provider's actual invoice and other project traffic are not this ledger.
export function createEditorialCohortReadBudget(
  read:(query:ReturnType<typeof editorialCohortQuery>,signal:AbortSignal)=>Promise<{response:unknown;expectedParent:string}>,
  clock:()=>number=Date.now,signal:AbortSignal=AbortSignal.timeout(60_000)
){
  let remaining=EDITORIAL_COHORT_LIMIT,calls=0,pending=false;
  const requested=new Set<string>();
  return {
    state:()=>({remaining,calls,pending}),
    async read(sites:Scope[],direction?:CohortOrder,reservationLimit?:number,residualSingleton=false):Promise<{query:ReturnType<typeof editorialCohortQuery>;limit:number;evidence:EditorialCohortEvidence;strictNeutralTaskWitnesses?:string[]}|null>{
      const ids=sites.map(s=>s.id);
      if(pending||(residualSingleton?(calls!==2||ids.length!==1||remaining<2):calls>=2)||!remaining||!ids.length||ids.some(id=>requested.has(id))||signal.aborted)return null;
      const limit=reservationLimit??remaining;
      if(!Number.isSafeInteger(limit)||limit<1||limit>remaining)return null;
      const query=editorialCohortQuery(ids,direction,limit);
      // Reserve before invoking the only transport. This also excludes parallel refunds.
      remaining-=limit;calls++;pending=true;for(const id of ids)requested.add(id);
      const started=clock();
      try{
        const confirmed=await read(query,signal);
        if(signal.aborted)throw Error('cohort deadline');
        const completed=clock();
        // Preserve the primary's existing routing contract; the extra read is
        // admitted only by independently strict meter evidence from the same response.
        const strict=readEditorialCohort(confirmed.response,sites,completed,started,query,confirmed.expectedParent,true);
        const evidence=calls===1&&reservationLimit===undefined?readEditorialCohort(confirmed.response,sites,completed,started,query,direction?confirmed.expectedParent:undefined):strict;
        // The legacy primary adapter keeps its ordinary behavior, but cannot
        // independently authorize the reserved receipt on a malformed stream.
        // Reuse only the already decoded strict-positive exact Miai site.
        if(evidence!==strict&&strict.miaiRecoveryVerified&&evidence.bySite.has('miai-no-atode')){
          const verified=strict.bySite.get('miai-no-atode');
          if(verified?.valid){evidence.bySite.set('miai-no-atode',verified);
            evidence.completeSiteIds=[...evidence.bySite].filter(([,e])=>e.valid).map(([id])=>id);}
        }
        if(evidence!==strict&&(strict.j82RecoveryVerified||strict.jobWorldNoEditVerified)&&evidence.bySite.has('wiki-job-world')){
          const verified=strict.bySite.get('wiki-job-world');
          if(verified?.valid){evidence.bySite.set('wiki-job-world',verified);
            evidence.completeSiteIds=[...evidence.bySite].filter(([,e])=>e.valid).map(([id])=>id);}
        }
        const count=strict.documentCount;
        if(strict.status==='sampled'&&Number.isSafeInteger(count)&&count!==null&&count>=0&&count<limit)
          remaining+=limit-Math.max(1,count);
        if(reservationLimit!==undefined&&strict.status==='unavailable')remaining=0; // abandon the independent reservation on unknown
        return {query,limit,evidence,...(strict.neutralTaskWitnesses?.length?{strictNeutralTaskWitnesses:strict.neutralTaskWitnesses}:{})};
      }catch{
        if(reservationLimit!==undefined)remaining=0; // no second attempt after transport/authorization uncertainty
        return {query,limit,evidence:{status:'unavailable' as const,bySite:new Map<string,Evidence>(),documentCount:null,completeSiteIds:[] as string[]}};
      }finally{pending=false;}
    }
  };
}
// Admission gate for the post-score residual slot. Calls alone do not prove
// two prior successful reads: an unavailable second read must not be retried as call 3.
export function canUseFreshFailResidualScope(input:{
  firstStatus:'sampled'|'capped'|'unavailable';secondStatus:'sampled'|'capped'|'unavailable';calls:number;remaining:number;
  freshFail:boolean;taskLookupComplete:boolean;globalHoldLookupComplete:boolean;
  aliasesComplete:boolean;scopeIncomplete:boolean;
}):boolean{
  return input.firstStatus==='sampled'&&input.secondStatus==='sampled'&&input.calls===2&&input.remaining>=2&&
    input.freshFail&&input.taskLookupComplete&&input.globalHoldLookupComplete&&input.aliasesComplete&&input.scopeIncomplete;
}

// One out of every three complete group cycles, isolate a dense leading
// site from the other half of the same original group. Full-200 group modes
// retain both directions over six cycles; all original singleton turns stay.
// Unknown origins, non-ASCII IDs and incomplete global holds use the old plan.
export function editorialCohortSplitGroup<T extends Scope>(rotation:T[],primary:T[],utcDay:number,taskLookupComplete:boolean):T[][]|null{
  if(taskLookupComplete!==true||utcDay%2!==0||primary.length<4||primary.length>6||!rotation.length||
    !Number.isSafeInteger(utcDay)||utcDay<0||new Set(primary.map(s=>s.id)).size!==primary.length||
    !primary.every(s=>asciiSiteId(s.id)&&nativeCohortOrigin(s)==='supported'))return null;
  const original=refineEditorialNativeCohort(rotation,editorialCohortSites(rotation,utcDay)).sites;
  if(original.length!==primary.length||original.some((site,i)=>site!==primary[i]))return null;
  const cycle=Math.floor(Math.floor(utcDay/2)/Math.ceil(rotation.length/6));
  if(cycle%3!==2)return null;
  const descending=editorialCohortOrder(rotation.length,utcDay)==='DESCENDING';
  const ordered=[...primary].sort((a,b)=>a.id<b.id?(descending?1:-1):a.id>b.id?(descending?-1:1):0);
  const mid=Math.ceil(ordered.length/2);
  return [ordered.slice(0,mid),ordered.slice(mid)];
}

// Ranking only: choose fresh independent demand outside today's original group.
function coverageProbe<T extends Scope>(rotation:T[],primary:T[],day:number,demand:ReadonlySet<string>,hintDemand:ReadonlySet<string>):T[]{
  if(!demand.size&&!hintDemand.size||!rotation.length)return [];
  const used=new Set(primary.map(s=>s.id));
  const wait=new Map<string,number>();
  for(let dt=1;dt<=2*rotation.length;dt++){
    const normal=refineEditorialNativeCohort(rotation,editorialCohortSites(rotation,day+dt)).sites;
    for(const s of normal)if(!wait.has(s.id))wait.set(s.id,dt);
  }
  const ordered=[...rotation].sort((a,b)=>a.id.localeCompare(b.id)),offset=day%ordered.length;
  const cyclic=[...ordered.slice(offset),...ordered.slice(0,offset)];
  return cyclic.filter(s=>(demand.has(s.id)||hintDemand.has(s.id))&&!used.has(s.id)&&wait.has(s.id)&&asciiSiteId(s.id)&&nativeCohortOrigin(s)==='supported')
    // Only the existing bonus probe is ranked. The original primary cohort
    // and its reservation are never enlarged or displaced by hint demand.
    .sort((a,b)=>Number(hintDemand.has(b.id))-Number(hintDemand.has(a.id))||wait.get(b.id)!-wait.get(a.id)!).slice(0,2);
}

// Existing daily orchestration only. The primary's original #475 selection,
// direction and evidence are authoritative; a failed secondary can never
// replace it. The second is a disjoint, confirmed native-capable bonus from
// the next same-parity turn in the original local-only-filtered rotation.
export async function readDailyEditorialCohorts<T extends Scope>(
  budget:ReturnType<typeof createEditorialCohortReadBudget>,rotation:T[],primary:T[],utcDay:number,taskLookupComplete:boolean,demand:ReadonlySet<string>=new Set(),hintDemand:ReadonlySet<string>=new Set()
){
  type Read=Awaited<ReturnType<typeof budget.read>>;
  const primaryOrder=primary.length>1?editorialCohortOrder(rotation.length,utcDay):undefined;
  let first:Read=null,second:Read=null,secondary:T[]=[],secondaryOrder:CohortOrder|undefined;
  const split=editorialCohortSplitGroup(rotation,primary,utcDay,taskLookupComplete);
  const ordinaryProbe=taskLookupComplete===true?coverageProbe(rotation,primary,utcDay,demand,new Set()):[];
  const probe=hintDemand.size&&taskLookupComplete===true?coverageProbe(rotation,primary,utcDay,demand,hintDemand):ordinaryProbe;
  // A hint may rank the already authorized bonus-first lane; it cannot
  // create that lane on a day whose original split needs both scope slots.
  const prioritySplit=!!split&&ordinaryProbe.length>0,firstSites=prioritySplit?probe:split?.[0]??primary;
  try{if(firstSites.length)first=await budget.read(firstSites,primaryOrder,prioritySplit?16:split?Math.floor(EDITORIAL_COHORT_LIMIT/2):undefined);}catch{/* preserve ordinary unavailable primary */}
  const reserved=budget.state();
  if(split){
    // The other half was reserved before the first request. A strict cap uses
    // its whole first reservation; a sampled response may refund unused docs.
    // A malformed, failed, refused or timed-out primary is never a second try.
    if(first&&(first.evidence.status==='sampled'||first.evidence.status==='capped')&&reserved.calls===1&&!reserved.pending&&reserved.remaining>0){
      try{const next=prioritySplit?primary:split[1]!,result=await budget.read(next,primaryOrder);if(result){secondary=next;secondaryOrder=primaryOrder;second=result;}}catch{/* no further query */}
    }
  }else if(first?.evidence.status==='sampled'&&taskLookupComplete===true&&reserved.calls===1&&!reserved.pending&&reserved.remaining>0){
    try{
      const primaryIds=new Set(primary.map(s=>s.id)),nextDay=utcDay+2;
      // Unknown registry records remain on their ordinary primary turn,
      // not a discretionary second read. Do not search another group or
      // refill an overlap after the deterministic next turn is exhausted.
      const ordinaryNext=ordinaryProbe.length?ordinaryProbe:refineEditorialNativeCohort(rotation,editorialCohortSites(rotation,nextDay)).sites
        .filter(s=>!primaryIds.has(s.id)&&nativeCohortOrigin(s)==='supported');
      // Rank only an already existing second opportunity, even when hint
      // demand is positive and the original fallback has no disjoint site.
      const next=ordinaryNext.length?(probe.length?probe:ordinaryNext):[];
      if(next.length){
        const order=next.length>1?editorialCohortOrder(rotation.length,nextDay):undefined;
        const result=await budget.read(next,order);
        if(result){secondary=next;secondaryOrder=order;second=result;}
      }
    }catch{/* no retry; keep first and all previously known holds */}
  }
  // The existing two scope reads retain their full reservation and ranking.
  // After both succeeded, use only strictly refunded remainder on one more
  // disjoint demanded site; no repeated scope, expanded doc cap or retry.
  let third:Read=null,tertiary:T[]=[];
  const residual=budget.state();
  if(taskLookupComplete===true&&first&&first.evidence.status!=='unavailable'&&second?.evidence.status==='sampled'&&residual.calls===2&&!residual.pending&&residual.remaining>=2){
    try{
      const next=coverageProbe(rotation,[...primary,...firstSites,...secondary],utcDay,demand,hintDemand).slice(0,1);
      if(next.length){const result=await budget.read(next,undefined,undefined,true);if(result){tertiary=next;third=result;}}
    }catch{/* no fourth query; preserve prior scopes */}
  }
  return {primary:{sites:firstSites,order:primaryOrder,read:first},secondary:{sites:secondary,order:secondaryOrder,read:second},tertiary:{sites:tertiary,read:third},budget:budget.state(),splitGroup:!!split&&!prioritySplit,prioritySplit,priorityProbeCount:prioritySplit?probe.length:secondary===probe?probe.length:0};
}

// Keep the original rotated first site as a fairness anchor: every registered
// site still gets its ordinary first chance once per roster cycle. Only the
// remaining sites are prioritized by actually established complete Task scope.
// No expected cohort, incomplete global feed, or unresolved alias can qualify.
export function prioritizeDailyEditorialSites<T extends {id:string}>(
  rotated:readonly T[],completeSiteIds:ReadonlySet<string>,aliasIncomplete:ReadonlySet<string>,taskLookupComplete:boolean,hintDemand:ReadonlySet<string>=new Set()
):T[]{
  if(!taskLookupComplete||rotated.length<2)return [...rotated];
  const [first,...rest]=rotated;
  const complete=(site:T)=>completeSiteIds.has(site.id)&&!aliasIncomplete.has(site.id);
  return [first,...rest.filter(site=>complete(site)&&hintDemand.has(site.id)),...rest.filter(site=>complete(site)&&!hintDemand.has(site.id)),...rest.filter(site=>!complete(site))];
}

// The existing mixed feed is incomplete. Only exact positive receipts from
// known sites may affect freshness; never count coverage or a release for an
// identity-only binding. The caller retains recorded holds separately.
export function editorialMixedTaskEvidence(t:unknown,site:Scope,now=Date.now(),sourceDocument?:unknown,expectedParent?:string):Evidence|null {
  try{
    // Mixed feed already retains raw full documents. A normalized task alone
    // cannot establish this reserved release; prove the exact physical ID.
    const d=sourceDocument as any;
    const id=(t as any)?.id;
    const reviewedAt=d&&typeof expectedParent==='string'&&/^projects\/[^/]+\/databases\/\(default\)\/documents\/seoTasks$/.test(expectedParent)&&
      isReviewedMergedRecoveryId(id)&&d.name===expectedParent+'/'+id&&
      (id!==JOBWORLD_J82_RECOVERY_ID||!Object.hasOwn(d.fields??{},'id')||validField(d.fields.id)&&value(d.fields.id)===id)
      ?witnessedReviewedRecoveredReleaseAt({...decodeTask(d),id}):null;
    const matched=reviewedAt!==null&&witnessedReviewedRecoveredReleaseAt(t as any)===reviewedAt?reviewedAt:null;
    const noEditRaw=d&&typeof expectedParent==='string'&&/^projects\/[^/]+\/databases\/\(default\)\/documents\/seoTasks$/.test(expectedParent)&&
      id===JOBWORLD_NO_EDIT_ID&&d.name===expectedParent+'/'+id&&
      (!Object.hasOwn(d.fields??{},'id')||validField(d.fields.id)&&value(d.fields.id)===id)
      ?witnessedJobWorldNoEdit({...decodeTask(d),id},now):null;
    const noEdit=noEditRaw&&noEditRaw.scopeDigest===witnessedJobWorldNoEdit(t,now)?.scopeDigest?noEditRaw:null;
    const rawVerificationFields=d?.fields?.deploymentVerification?.mapValue?.fields;
    const rawMarker=rawVerificationFields&&Object.hasOwn(rawVerificationFields,'noEditPublicationBinding')&&
      (!validField(rawVerificationFields.noEditPublicationBinding)||value(rawVerificationFields.noEditPublicationBinding)!==null);
    if(((t as any)?.deploymentVerification?.noEditPublicationBinding!=null||rawMarker)&&!noEdit)return null;
    const e=taskEvidence(t,site,now,true,matched??undefined,noEdit?completedInstant(noEdit.deployedAt)??undefined:undefined);
    if(!e.valid)return null;
    return e;
  }catch{return null;}
}

// A lookup hint is NOT a claim, release, new score or actionable row. It
// identifies only a held, explicitly recorded unstarted same-task retry to
// inspect for genuinely new work. The worker still reads the canonical current
// Task/revision, checks source/optimization/paths/branch, and may never replay
// the previous native sample. No historical score is returned by this hint.
type CheckedTask={name:string;task:any;rawFields:Record<string,unknown>;evidence:Evidence};
// A historical issue-creation refusal was never an implementation. The
// ordinary task decoder supplies pending on missing/null verification, but
// scope may only retain this exact raw no-write shape as a manual hold.
// This neither verifies the referenced older issue nor releases its target.
function historicalRefusedIssueHold(row:CheckedTask,site:Scope,now:number):Evidence|null{
  const {name,task:t,rawFields}=row;
  if(row.evidence.valid||t.siteId!==site.id||!site.repository||t.repo!==site.repository||t.status!=='superseded'||
    !/^[A-Za-z0-9_-]{1,100}$/.test(name.slice(name.lastIndexOf('/')+1))||
    Object.hasOwn(rawFields,'id')||Object.keys(rawFields).some(k=>!(EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION as readonly string[]).includes(k)||!validField(rawFields[k])))return null;
  const nullable=(k:string)=>!Object.hasOwn(rawFields,k)?t[k]===undefined:
    !!(rawFields[k]&&typeof rawFields[k]==='object'&&Object.hasOwn(rawFields[k] as object,'nullValue'))&&t[k]===null;
  const explicitNull=(k:string)=>Object.hasOwn(rawFields,k)&&nullable(k);
  if(!nullable('deploymentVerification')||!nullable('executionClaim')||!nullable('gitOperationCheckpoint')||
    !explicitNull('resultCommitSha')||!explicitNull('completedAt')||
    !Object.hasOwn(rawFields,'articleIds')||!Array.isArray(t.articleIds)||t.articleIds.length!==0||
    !(nullable('acceptanceChecks')||Array.isArray(t.acceptanceChecks)&&t.acceptanceChecks.length===0))return null;
  const h=t.deliveryHandoff;
  if(!nullable('deliveryHandoff')&&(!correctionExactKeys(h,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'])||
    h.state!=='none'||h.validationSummary!==''||h.lastError!==''||['updatedAt','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'].some(k=>h[k]!==null)))return null;
  if(!Array.isArray(t.targetUrls)||t.targetUrls.length!==1||typeof t.targetUrls[0]!=='string')return null;
  const raw=t.targetUrls[0],origin=new URL(site.productionUrl).origin;
  const url=new URL(raw),slug=/^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(url.pathname)?.[1];
  if(!slug||publicArticleUrl(raw,origin)!==raw||articleRoute(raw)!=='article'||url.href!==raw||/[?#%]/.test(raw))return null;
  const history=t.history;
  if(!Array.isArray(history)||history.length!==3||history.some((ev:any,i:number)=>
    !correctionExactKeys(ev,['event','at','actor','detail'])||!validDate(ev.at)||Date.parse(ev.at)>now||
    i>0&&Date.parse(ev.at)<=Date.parse(history[i-1].at)))return null;
  const [proposed,refused,superseded]=history;
  if(proposed.event!=='proposed'||proposed.actor!=='chatgpt_scheduler'||proposed.detail!=='SEO task record created before GitHub Issue issuance.'||
    refused.event!=='issue_create_failed'||refused.actor!==proposed.actor||
    refused.detail!=='GitHub Issue creation was attempted twice after the task record was created, but the connector write was blocked by OpenAI safety checks. Task remains proposed and resumable; no GitHub Issue was created.'||
    superseded.event!=='superseded_by_existing_completed_issue'||superseded.actor!=='chatgpt_manual_verification'||typeof superseded.detail!=='string')return null;
  const terminal=/^The scheduled planner proposed an already completed change\. GitHub ([A-Za-z0-9_.-]{1,100}) Issue #([1-9][0-9]{0,8}) is closed\/completed; current (src\/content\/blog\/[a-z0-9-]+\.mdx?) already has the required title '[^'<>\r\n]{1,200}', exact description, and answer-first lead\. Proposed task superseded, not completed\.$/.exec(superseded.detail);
  if(!terminal||terminal[1]!==site.repository.split('/')[1]||![`src/content/blog/${slug}.md`,`src/content/blog/${slug}.mdx`].includes(terminal[3]))return null;
  const key=scopedKey(raw,origin);
  return {keys:[key],blocked:new Set([key]),manual:new Set([key]),releases:new Map(),valid:true,historicalIssueRefused:true};
}
// Diagnostic only, called after the existing authenticated exact query,
// response and routed physical parent witnesses agree. Never expose raw
// target, field values or a foreign site's/repository's physical Task ID.
function firstUnprovenTaskDiagnostic(checked:readonly CheckedTask[],site:Scope):OtherTaskDiagnostic|undefined {
  const row=checked.find(({task:t,evidence})=>!evidence.valid||t.repo!==site.repository||t.siteId!==site.id);
  if(!row||!site.repository||!asciiSiteId(site.id))return;
  const {name,task:t,rawFields}=row;
  const taskId=name.slice(name.lastIndexOf('/')+1);
  if(!/^[A-Za-z0-9_-]{1,100}$/.test(taskId)||Object.hasOwn(rawFields,'id')||
    !['siteId','repo','targetUrls'].every(k=>Object.hasOwn(rawFields,k)&&validField(rawFields[k]))||
    Object.keys(rawFields).some(k=>!(EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION as readonly string[]).includes(k)||!validField(rawFields[k]))||
    typeof t.siteId!=='string'||typeof t.repo!=='string')return;
  // A mismatch may explain the failure, not authorize a cross-scope lookup.
  if(t.siteId!==site.id)return {cause:'site_mismatch'};
  if(t.repo!==site.repository)return {cause:'repo_mismatch'};
  try{
    const origin=new URL(site.productionUrl);
    if(origin.protocol!=='https:'||origin.username||origin.password||origin.port||origin.search||origin.hash||
      !Array.isArray(t.targetUrls)||!t.targetUrls.length||new Set(t.targetUrls).size!==t.targetUrls.length||
      !t.targetUrls.every((raw:unknown)=>{
        if(typeof raw!=='string'||raw.length>2048||/[?#%]/.test(raw))return false;
        const url=new URL(raw);
        return url.href===raw&&url.origin===origin.origin&&url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&
          !url.search&&!url.hash&&!/\/{2,}/.test(url.pathname)&&publicArticleUrl(raw,origin.origin)===raw&&
          articleRoute(raw)==='article'&&!!scopedKey(raw,origin.origin);
      })||new Set(t.targetUrls.map((raw:string)=>scopedKey(raw,origin.origin))).size!==t.targetUrls.length)return;
    return {cause:'invalid_evidence',taskId};
  }catch{return;}
}
type SameTaskReclaimHint={taskId:string;url:string;reason:'expired_editorial_review_unmet';historicalSourceProof:'verified_historical_visit'|'unverified_missing_visit';next:'verify_current_task_and_source'};

// Read-only planning snapshot of the *already verified* site Task query.
// Task IDs only for targeted lookup; no raw histories, actors, run/branch IDs, acceptance texts or
// details. This is as-of evidence for one fresh intake, not ownership/claim
// authorization, a durable cache, or a replacement for current Task CAS.
// A real complete strict 153-row projection measured 81,788 UTF-8 bytes.
// Keep every row and the 200-document query cap; admit it within this small
// bounded response allowance rather than truncate ownership evidence.
const ownershipSnapshotMaxBytes=96*1024;
type OwnershipCheckpoint={state:'none'|'unknown'}|{state:'recorded';phase:string;paths:string[]};
type OwnershipRow={
  taskId:string;status:string;targetUrls:string[];articleIds:string[];targetScope:'same_origin'|'explicit_cancelled_wrong_target'|'explicit_superseded_legacy_target'|'verified_live_legacy_alias_hold'|'verified_bound_legacy_alias_hold';legacySourceTargets?:string[];recordedRefusal:boolean;priorDenialOrReview:boolean;priorOperationUnresolved:boolean;
  checkpoint:OwnershipCheckpoint;claimState:'none'|'present'|'unknown';
  handoffState:string;heldTargets:boolean;protectedScope:boolean;requiresPathProof:boolean;requiresIdentityProof:boolean;
  reviewedNoEditOwnership?:NonNullable<ReturnType<typeof witnessedJobWorldNoEdit>>;
};
type TaskOwnershipSnapshot={version:'verified-site-task-snapshot-v1';siteId:string;repository:string;
  sourceCapturedAt:string;taskReadTime:string;taskCount:number;purpose:'task_list_projection_only';rows:OwnershipRow[]};
// This is a diagnostic about the optional projection only, never proof of
// ownership, permission, or absence of a task. The byte count is emitted only
// when the *whole* existing strict snapshot was built and exceeded its limit.
// Bounded first-failing validation stage, not a row identity or raw detail.
type OwnershipRowDiagnostic=
  |'ordinary_identity'|'ordinary_article_ids_missing'|'ordinary_article_ids_invalid'|'ordinary_article_ids_values'
  |'ordinary_target_scope'|'ordinary_target_path_alias'|'ordinary_claim_encoding'|'ordinary_handoff_encoding'
  |'ordinary_checkpoint_encoding'|'ordinary_checkpoint_shape'|'ordinary_checkpoint_paths'|'ordinary_claim_shape'|'ordinary_handoff_shape'
  |'legacy_alias_identity'|'legacy_alias_proof'|'legacy_alias_article_ids_missing'|'legacy_alias_article_ids_invalid'
  |'legacy_alias_article_ids_nonempty'|'legacy_alias_mapping'|'legacy_alias_refusal';
type TargetScopeCause='parse_or_length'|'scheme_or_credentials'|'foreign_or_legacy_origin'|'nondefault_port'|
  'raw_query_fragment'|'encoded_path'|'duplicate_separator'|'lexical_host_case'|'lexical_parser_normalized'|
  'canonical_key'|'repeated_neutral_cancel'|'neutral_cancel_with_articles'|'other';
type RowIdOmission='local_scope'|'projection'|'typed_shape';
type InvalidOwnershipRow={reason:'row_invalid';rowDiagnostic:OwnershipRowDiagnostic;rowTaskId?:string;
  targetScopeCause?:TargetScopeCause;rowIdOmission?:RowIdOmission;rowTaskFingerprint?:string};
const invalidOwnershipRow=(rowDiagnostic:OwnershipRowDiagnostic):InvalidOwnershipRow=>({reason:'row_invalid',rowDiagnostic});
type OwnershipSnapshotOmission={reason:'scope_unconfirmed'|'exception';validatedDocCount:number}|
  (InvalidOwnershipRow&{validatedDocCount:number})|{reason:'size_limit';validatedDocCount:number;byteCount:number};
type OwnershipSnapshotBuild=TaskOwnershipSnapshot|{reason:'scope_unconfirmed'}|{reason:'size_limit';byteCount:number}|InvalidOwnershipRow;
type UnstartedAliasHold={name:string;task:any;rawFields:Record<string,unknown>;source:string;target:string};
// An identity-only legacy lookup already held its single canonical URL in
// the normal scoped queue. Export that row as *protected* provenance, not
// as ordinary source ownership or a new release/claim. Preserve the actual
// persisted source and the separately proved current canonical identity.
// A historical direct merge records the real PR merge instant in handedOffAt,
// then the Worker persists the handed_off checkpoint and server completion.
// Accept this opposite order only for the explicit old direct receipt shape;
// it is completed-path diagnostic evidence, never a new claim or release.
function verifiedDirectPostMergeCheckpoint(t:any,cp:any,h:any,date:(v:unknown)=>v is string):boolean {
  if(cp?.phase!=='handed_off'||h?.state!=='merged'||typeof cp.detail!=='string'||
    !cp.detail.startsWith('Direct-Repo-Batch: v1\n')||h.validationSummary!==cp.detail||
    !date(cp.updatedAt)||!date(h.handedOffAt)||!date(h.updatedAt)||!date(t.completedAt)||
    h.updatedAt!==t.completedAt||
    !(Date.parse(h.handedOffAt)<Date.parse(cp.updatedAt)&&Date.parse(cp.updatedAt)<=Date.parse(h.updatedAt)))return false;
  const history=t.history;
  // This is the old direct complete shape only, not a way to adopt a
  // reclaimed, interrupted or otherwise ambiguous operation. Current
  // direct receipts with the original timestamp order use the old lane.
  const prefixEvents=['ready','worker_claimed','git_checkpoint_started','git_checkpoint_handoff_intent','direct_repository_batch_merged'];
  if(t.repo==='nomuonji/moteru-lab'||!Array.isArray(history)||history.length<5||
    prefixEvents.some((event,n)=>history[n]?.event!==event)||
    history.slice(5).some((e:any)=>!['production_rendered_body_verified','deployment_verified','production_verified','clef_native_retrospective'].includes(e?.event)))return false;
  const [,c,a,i,m]=history,actor=c?.actor;
  if(typeof actor!=='string'||!actor.trim()||[a,i,m].some(e=>e?.actor!==actor)||
    ![c,a,i,m].every(e=>date(e?.at))||
    !(Date.parse(c.at)<=Date.parse(a.at)&&Date.parse(a.at)<=Date.parse(i.at)&&Date.parse(i.at)<=Date.parse(h.handedOffAt))||
    m.at!==t.completedAt||typeof cp.runId!=='string'||cp.runId.trim()!==cp.runId||cp.runId.length<8||cp.runId.length>120||typeof c.detail!=='string')return false;
  // Only the exact server-generated claim event grammar is used; a score,
  // permission, or other free-text assertion is not evidence.
  const prefix='Claimed execution with ephemeral run '+cp.runId+'; lease expires ';
  if(!c.detail.startsWith(prefix)||!c.detail.endsWith('.'))return false;
  const expires=c.detail.slice(prefix.length,-1),expiry=Date.parse(expires);
  const leaseMinutes=(expiry-Date.parse(c.at))/60000;
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(expires)&&Number.isFinite(expiry)&&
    new Date(expiry).toISOString()===expires&&Number.isSafeInteger(leaseMinutes)&&leaseMinutes>=15&&leaseMinutes<=180&&expiry>Date.parse(t.completedAt);
}
function taskOwnershipSnapshot(checked:readonly CheckedTask[],site:Scope,sourceCapturedAt:string,taskReadTime:string,now:number,aliasHold?:UnstartedAliasHold,correctedForeignName?:string):OwnershipSnapshotBuild {
  const rowCount=checked.length+(aliasHold?1:0);
  if(!site.repository||!rowCount||rowCount>=EDITORIAL_SCOPE_TASK_LIMIT)return {reason:'scope_unconfirmed'};
  const origin=new URL(site.productionUrl).origin;
  const exactUrl=(url:unknown):url is string=>{
    if(typeof url!=='string'||url.length>2048)return false;
    try {
      const u=new URL(url);
      return u.href===url&&u.protocol==='https:'&&u.origin===origin&&!u.username&&!u.password&&!u.port&&
        !u.search&&!u.hash&&!/[?#]/.test(url)&&!/%(?:2f|5c|25)|%(?![0-9a-fA-F]{2})/i.test(u.pathname)&&
        !/\/{2,}/.test(u.pathname)&&!!decodeURIComponent(u.pathname)&&!!scopedKey(url,origin);
    } catch{return false;}
  };
  const pathOK=(p:unknown):p is string=>typeof p==='string'&&p.length>0&&p.length<=240&&p.trim()===p&&
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(p)&&!p.startsWith('/')&&!/[\\\x00-\x1f\x7f]/.test(p)&&
    p.split('/').every(part=>!!part&&part!=='.'&&part!=='..'&&part.toLowerCase()!=='.git');
  const handoffStates=new Set(['none','push_pending','branch_ready','pr_open','ci_failed','merged']);
  const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
  const date=(v:unknown):v is string=>typeof v==='string'&&Date.parse(v)<=now&&
    (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v)&&new Date(Date.parse(v)).toISOString()===v.replace(/Z$/,'.000Z')||canonicalObservationDate(v));
  // The persisted checkpoint writer has always accepted offset-aware ISO
  // timestamps. An otherwise exact old checkpoint with a valid explicit
  // RFC3339 offset may retain its declared paths (not a proof of completed
  // delivery). No raw timestamps are rewritten or silently rounded.
  const checkpointDate=(v:unknown):boolean=>{
    if(date(v))return true;
    if(typeof v!=='string')return false;
    const m=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?([+-])(\d{2}):(\d{2})$/.exec(v);
    if(!m)return false;
    const [,wall,fraction='',sign,hours,minutes]=m,hh=Number(hours),mm=Number(minutes);
    // RFC3339 time-hour/minute bounds; -00:00 is the explicit unknown
    // local offset convention, not positive evidence of a known offset.
    if(hh>23||mm>59||sign==='-'&&hh===0&&mm===0)return false;
    const local=wall+'.'+fraction.padEnd(3,'0').slice(0,3)+'Z';
    const wallMs=Date.parse(local);
    if(!Number.isFinite(wallMs)||new Date(wallMs).toISOString()!==local)return false; // no calendar/24h rollover
    const instant=wallMs-(sign==='+'?1:-1)*(hh*60+mm)*60_000;
    // Reject sub-millisecond future values at the last witnessed instant;
    // the source's fractional precision and offset are kept as supplied.
    return Date.parse(v)===instant&&instant<=now&&!(instant===now&&/[1-9]/.test(fraction.slice(3)));
  };
  // Only explicitly typed, non-operation history can be treated as non-writing.
  // Unknown events/fields are legacy uncertainty, not absence of a prior write.
  const noWriteEvents=new Set(['ready','worker_claimed','cancelled_wrong_target','superseded_duplicate']);
  const verifiedCompletionEvents=new Set([...noWriteEvents,'worker_reclaimed','draft_editorial_pass_pending_release',
    'worker_git_handoff_intent','direct_repository_batch_merged','production_rendered_body_verified','git_operation_started',
    'delivery_push_reconciled','delivery_pr_opened','central_ci_passed','delivery_merged','deployment_verified','direct_pr_open',
    'git_handoff_intent','production_verified','delivery_push_pending','git_checkpoint_started','git_checkpoint_handoff_intent',MIAI_MERGED_RECOVERY_EVENT,JOBWORLD_J82_RECOVERY_EVENT,
    'delivery_failed','central_ci_target_verifier_retry','delivery_branch_push_pending','clef_native_retrospective','direct_repository_batch_pr_open']);
  const rows:OwnershipRow[]=[];let foreignCancelled=0;
  for(const {name,task:t,rawFields,evidence} of checked){
    const taskId=name.slice(name.lastIndexOf('/')+1);
    if(!/^[a-zA-Z0-9_-]{1,100}$/.test(taskId)||!evidence.valid||t.siteId!==site.id||t.repo!==site.repository||!states.has(t.status)||
      !Array.isArray(t.targetUrls)||!t.targetUrls.length||
      new Set(t.targetUrls).size!==t.targetUrls.length||!Array.isArray(t.history))return invalidOwnershipRow('ordinary_identity');
    const present=(key:string)=>Object.hasOwn(rawFields,key);
    if(!present('articleIds'))return invalidOwnershipRow('ordinary_article_ids_missing');
    if(!validField(rawFields.articleIds)||!Array.isArray(t.articleIds))return invalidOwnershipRow('ordinary_article_ids_invalid');
    if(!t.articleIds.every((id:unknown)=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id))||
      new Set(t.articleIds).size!==t.articleIds.length)return invalidOwnershipRow('ordinary_article_ids_values');
    // The existing, exact #434 cancellation is already valid neutral task
    // evidence. Preserve at most one such row without mapping its foreign
    // target. All other foreign/alias/correction ambiguity omits the snapshot.
    let targetScope:OwnershipRow['targetScope']='same_origin';
    let boundLegacyTargets:string[]|undefined;
    // The caller supplies this physical row only after the existing exact,
    // same-query correction and replacement proof. It is a protected foreign
    // cancellation, never a canonical alias or a release.
    const correctedForeign=name===correctedForeignName&&!!correctedWrongTarget(t,rawFields,site,now);
    if(!t.targetUrls.every(exactUrl)){
      if(t.articleIds.length!==0||evidence.keys.length!==0||!(cancelledWrongTarget(t,site,origin,now)||correctedForeign)||++foreignCancelled>1){
        // Diagnostic only: the private builder is called after the complete
        // routed parent check, and this physical ID passed ordinary identity.
        // Never reveal a foreign/legacy target, an unexpected projected field,
        // malformed evidence or a stored id alias. This authorizes no action.
        const localKeys=new Set<string>();
        const local=t.targetUrls.every((u:unknown)=>{
          try{
            if(typeof u!=='string')return false;
            // Only canonical ASCII URL spelling with optional HOST casing
            // differences, not WHATWG parser repairs or other aliases.
            const m=/^https:\/\/([A-Za-z0-9.-]+)(\/[A-Za-z0-9._~\/-]*)$/.exec(u);
            if(!m||m[0]!==u||m[2].includes('//')||m[2].split('/').some(s=>s==='.'||s==='..'))return false;
            const x=new URL(u);
            if(x.origin!==origin||x.href!=='https://'+m[1].toLowerCase()+m[2])return false;
            const key=scopedKey(x.href,origin);
            if(localKeys.has(key))return false;
            localKeys.add(key);return true;
          }catch{return false;}
        });
        const exactProjection=!Object.hasOwn(rawFields,'id')&&Object.keys(rawFields).length===EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.length&&
          EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.every(k=>Object.hasOwn(rawFields,k)&&validField(rawFields[k]));
        // Old completed delivery controllers used seo/<uuid-prefix>-<slug>
        // with a write-ahead, branch readback and PR/merge history. A trusted
        // identity-only Pages binding may protect that one canonical target
        // despite this historical naming/history. It may never release it.
        const historicalIdentityHold=(()=>{
          const v=t.deploymentVerification,h=t.deliveryHandoff;
          if(local||!exactProjection||t.status!=='completed'||t.targetUrls.length!==1||
            v?.status!=='verified'||v.legacyPagesAliasBinding?.mode!=='identity_only'||
            t.executionClaim!==null||t.gitOperationCheckpoint!==null||h?.state!=='merged'||
            !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(taskId)||
            typeof h.branch!=='string'||!/^seo\/[a-f0-9]{8}-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(h.branch)||
            !h.branch.startsWith('seo/'+taskId.slice(0,8)+'-')||
            !sha(h.baseSha)||!sha(h.headSha)||!sha(t.resultCommitSha)||
            !Number.isSafeInteger(h.prNumber)||h.prNumber<=0)return false;
          const events=['delivery_push_pending','delivery_handoff_ready','delivery_pr_opened','delivery_merged',
            'deployment_verification_failed','later_production_descendant_verified'];
          const indexes=events.map(event=>t.history.reduce((a:number[],x:any,i:number)=>x?.event===event?[...a,i]:a,[]));
          if(indexes.some(a=>a.length!==1)||indexes.some((a,i)=>i>0&&a[0]<=indexes[i-1][0]))return false;
          const [push,ready,opened,merged,failed,descendant]=indexes.map(a=>t.history[a[0]]?.detail);
          // These are consistency checks on the old recorded Git delivery
          // sequence, not a substitute for verifiedLegacyPagesTargets below.
          return typeof push==='string'&&push.startsWith('Write-ahead before push. branch='+h.branch+' headSha='+h.headSha+' baseSha='+h.baseSha+'.')&&
            typeof ready==='string'&&ready.startsWith('Remote '+h.branch+' HEAD '+h.headSha+' matches push_pending.')&&
            opened==='PR #'+h.prNumber+' opened for '+h.branch+' -> main; waiting for CI.'&&
            typeof merged==='string'&&merged.startsWith('PR #'+h.prNumber+' merged; default-branch resultCommitSha='+t.resultCommitSha+'.')&&
            failed==='Exact Cloudflare deployment for result commit '+t.resultCommitSha.slice(0,8)+' was skipped by [CF-Pages-Skip].'&&
            descendant==='Verified GitHub ancestry and Cloudflare production descendant; target HTTP/body/canonical still pending.';
        })();
        const cleanShape=(allowBoundLegacy=false)=>{
          const nonempty=(v:unknown)=>typeof v==='string'&&!!v.trim();
          const timestamp=(v:unknown):v is string=>canonicalObservationDate(v)||
            (typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v.replace(/Z$/,'.000Z'));
          const web=(v:unknown)=>{try{if(typeof v!=='string')return false;const x=new URL(v);return ['https:','http:'].includes(x.protocol)&&!x.username&&!x.password;}catch{return false;}};
          if(!(t.resultCommitSha===null||sha(t.resultCommitSha))||!(t.completedAt===null||date(t.completedAt))||
            (t.status==='completed'&&(!sha(t.resultCommitSha)||!date(t.completedAt)))||
            !Array.isArray(t.acceptanceChecks)||!t.acceptanceChecks.every((x:any)=>correctionExactKeys(x,['url','containsText','internalLinks'])&&
              t.targetUrls.includes(x.url)&&nonempty(x.containsText)&&Array.isArray(x.internalLinks)&&x.internalLinks.every(web))||
            !t.history.length||t.history.length>=100||t.history[0]?.event!=='ready'||!t.history.every((x:any,i:number)=>
              correctionExactKeys(x,['event','at','actor','detail'])&&nonempty(x.event)&&nonempty(x.actor)&&typeof x.detail==='string'&&
              date(x.at)&&(i===0||Date.parse(x.at)>=Date.parse(t.history[i-1].at))))return false;
          const lease=t.executionClaim;
          if(lease!==null&&(!correctionExactKeys(lease,['runId','actor','claimedAt','heartbeatAt','expiresAt'])||
            !nonempty(lease.runId)||!nonempty(lease.actor)||!date(lease.claimedAt)||!date(lease.heartbeatAt)||!timestamp(lease.expiresAt)||
            Date.parse(lease.claimedAt)>Date.parse(lease.heartbeatAt)||Date.parse(lease.heartbeatAt)>=Date.parse(lease.expiresAt)))return false;
          const cp=t.gitOperationCheckpoint;
          if(cp!==null&&(!correctionExactKeys(cp,['phase','runId','transport','branch','baseSha','headSha','paths','detail','updatedAt'])||
            !phases.has(cp.phase)||!nonempty(cp.runId)||!['prepared','verified_branch'].includes(cp.transport)||cp.branch!=='seo/'+taskId||
            !sha(cp.baseSha)||!(cp.headSha===null||sha(cp.headSha))||(['handoff_intent','handed_off'].includes(cp.phase)&&!sha(cp.headSha))||
            !Array.isArray(cp.paths)||!cp.paths.length||cp.paths.length>50||!cp.paths.every(pathOK)||new Set(cp.paths).size!==cp.paths.length||
            cp.paths.some((p:string,i:number)=>cp.paths.some((q:string,j:number)=>i!==j&&q.startsWith(p+'/')))||
            typeof cp.detail!=='string'||!checkpointDate(cp.updatedAt)))return false;
          const h=t.deliveryHandoff;
          if(!correctionExactKeys(h,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'])||
            !handoffStates.has(h.state)||typeof h.validationSummary!=='string'||typeof h.lastError!=='string'||
            !(h.updatedAt===null||date(h.updatedAt))||!(h.handedOffAt===null||date(h.handedOffAt))||
            !(h.baseSha===null||sha(h.baseSha))||!(h.headSha===null||sha(h.headSha))||!(h.branch===null||h.branch==='seo/'+taskId||allowBoundLegacy&&historicalIdentityHold)||
            !(h.prNumber===null&&h.prUrl===null||Number.isSafeInteger(h.prNumber)&&h.prNumber>0&&h.prUrl==='https://github.com/'+site.repository+'/pull/'+h.prNumber)||
            (h.state==='none'&&(h.validationSummary!==''||h.lastError!==''||
              ['updatedAt','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'].some(k=>h[k]!==null)))||
            (h.state==='merged'&&(!sha(h.baseSha)||!sha(h.headSha)||h.branch===null||h.prNumber===null||!date(h.updatedAt)||!date(h.handedOffAt))))return false;
          const v=t.deploymentVerification,required=['status','checkedAt','productionUrl','deployedCommitSha','detail'];
          return !!v&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>required.includes(k)||
            (['legacyPagesAliasBinding','descendantPublicationBinding'].includes(k)&&v[k]===null||allowBoundLegacy&&k==='legacyPagesAliasBinding'))&&verification.has(v.status)&&
            (v.checkedAt===null||date(v.checkedAt))&&(v.productionUrl===null||web(v.productionUrl)&&new URL(v.productionUrl).origin===origin)&&
            (v.deployedCommitSha===null||sha(v.deployedCommitSha))&&typeof v.detail==='string'&&
            (v.status!=='verified'||date(v.checkedAt)&&v.productionUrl!==null&&sha(v.deployedCommitSha));
        };
        // Only reuse the already accepted, internal publication-verifier
        // binding. Preserve canonical protection, not a new release or a
        // claim. Every persisted target must be a unique old Pages URL;
        // mixed native/legacy rows, refusal and incomplete proof stay closed.
        if(!local&&exactProjection&&t.status==='completed'&&t.deploymentVerification?.legacyPagesAliasBinding&&
          cleanShape(true)&&t.acceptanceChecks.length===0&&
          (t.deliveryHandoff.state!=='merged'||t.deliveryHandoff.lastError==='')&&!hasRecordedSeoTaskRefusal(t)&&!['refused','review_required'].includes(t.gitOperationCheckpoint?.phase)&&
          t.history.every((ev:any)=>(verifiedCompletionEvents.has(ev.event)||historicalIdentityHold&&
            ['delivery_handoff_ready','deployment_verification_failed','later_production_descendant_verified'].includes(ev.event))&&
            !isReservedMergedRecoveryEvent(ev.event)&&!/refus|denied|reject|review_required/i.test(ev.event)))try{
          const bound=verifiedLegacyPagesTargets(t,site.id,site.repository!,site.productionUrl,now);
          const source=t.targetUrls as string[],targets=source.map(u=>bound.targets.get(u));
          // The established verifier binds raw path identity one-to-one. For
          // this ownership projection also require the ordinary canonical
          // URL/path bijection and agreement with the already computed keys.
          if(bound.targets.size===source.length&&source.every(u=>u.length<=2048&&new URL(u).href===u&&
            !/%|\/{2,}/.test(new URL(u).pathname))&&targets.every(exactUrl)&&
            targets.every(u=>!new URL(u).pathname.includes('%'))&&
            new Set(targets.map(u=>new URL(u).pathname.replace(/\/+$/,''))).size===targets.length&&
            new Set(targets.map(u=>scopedKey(u,origin))).size===targets.length&&
            evidence.keys.length===targets.length&&targets.every((u,i)=>scopedKey(u,origin)===evidence.keys[i])&&
            (bound.mode!=='identity_only'||targets.every(u=>evidence.blocked.has(scopedKey(u,origin))&&!evidence.releases.has(scopedKey(u,origin))))){
            boundLegacyTargets=targets;targetScope='verified_bound_legacy_alias_hold';
          }
        }catch{/* Unknown/changed alias proof retains the former diagnostic. */}
        if(!boundLegacyTargets){
        // Preserve the previous #510 ID/hold result and short-circuit.
        const idEligible=local&&exactProjection&&cleanShape();
        const base={...invalidOwnershipRow('ordinary_target_scope'),...(idEligible?{rowTaskId:taskId}:{})};
        // A full routed document/site/repo identity has already been proved.
        // Unexpected fields/aliases are not a diagnostic identity either.
        // Incomplete but valid projected rows may expose a bounded reason,
        // never an ID or fingerprint without the full typed projection.
        const diagnosticIdentity=!Object.hasOwn(rawFields,'id')&&Object.hasOwn(rawFields,'siteId')&&Object.hasOwn(rawFields,'repo')&&
          Object.keys(rawFields).every(k=>(EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION as readonly string[]).includes(k)&&validField(rawFields[k]));
        if(!diagnosticIdentity)return base;
        const firstCause=():TargetScopeCause=>{
          if(foreignCancelled>1)return 'repeated_neutral_cancel';
          // Only the already-recognized wrong-target cancellation contributes
          // zero keys from nonempty targets. Separate its article mismatch.
          if(evidence.keys.length===0&&t.articleIds.length!==0)return 'neutral_cancel_with_articles';
          // The first rejected target only; this is not a release or a
          // certificate that the remaining targets are valid. No raw text.
          const raw=t.targetUrls.find((u:unknown)=>!exactUrl(u));
          if(typeof raw!=='string'||raw.length>2048)return 'parse_or_length';
          try{
            const u=new URL(raw);
            if(u.protocol!=='https:'||u.username||u.password)return 'scheme_or_credentials';
            if(u.origin!==origin)return 'foreign_or_legacy_origin';
            if(u.port)return 'nondefault_port';
            if(u.search||u.hash||/[?#]/.test(raw))return 'raw_query_fragment';
            if(/%(?:2f|5c|25)|%(?![0-9a-fA-F]{2})/i.test(u.pathname))return 'encoded_path';
            try{if(!decodeURIComponent(u.pathname))return 'encoded_path';}catch{return 'encoded_path';}
            if(/\/{2,}/.test(u.pathname))return 'duplicate_separator';
            if(u.href!==raw){
              const m=/^https:\/\/([A-Za-z0-9.-]+)(\/[A-Za-z0-9._~\/-]*)$/.exec(raw);
              return m&&m[0]===raw&&u.href==='https://'+m[1].toLowerCase()+m[2]?'lexical_host_case':'lexical_parser_normalized';
            }
            try{if(!scopedKey(raw,origin))return 'canonical_key';}catch{return 'canonical_key';}
            return 'other';
          }catch{return 'parse_or_length';}
        };
        let fingerprintEligible=false;
        // No redundant hash for an already emitted physical ID. Keep the
        // same strict complete typed proof; only the lexical target rule can
        // prevent a raw ID. Do not alter the former exception behavior.
        if(!idEligible&&!local&&exactProjection)try{
          const keys=t.targetUrls.map((u:string)=>scopedKey(u,origin));
          fingerprintEligible=t.targetUrls.every((u:unknown)=>typeof u==='string'&&u.length<=2048)&&
            new Set(keys).size===keys.length&&cleanShape()&&!hasRecordedSeoTaskRefusal(t)&&
            !['refused','review_required'].includes(t.gitOperationCheckpoint?.phase)&&
            t.history.every((ev:any)=>verifiedCompletionEvents.has(ev.event)&&!isReservedMergedRecoveryEvent(ev.event)&&
              !/refus|denied|reject|review_required/i.test(ev.event));
        }catch{/* no same-origin typed proof */}
        const rowIdOmission:RowIdOmission|undefined=idEligible?undefined:!local?'local_scope':!exactProjection?'projection':'typed_shape';
        return {...base,targetScopeCause:firstCause(),...(rowIdOmission?{rowIdOmission}:{}),
          ...(fingerprintEligible?{rowTaskFingerprint:createHash('sha256').update('my46-ownership-row-task-v1\0').update(JSON.stringify([site.id,site.repository,taskId])).digest('hex')}:{})};
        }
      } else targetScope=correctedForeign&&t.status==='superseded'?'explicit_superseded_legacy_target':'explicit_cancelled_wrong_target';
    } else {
      // Multiple spellings/aliases for one canonical path need a separate
      // existing identity resolution, not a complete-looking optional list.
      if(t.targetUrls.some((u:string)=>new URL(u).pathname.includes('%'))||
        new Set(t.targetUrls.map((u:string)=>new URL(u).pathname.replace(/\/+$/,''))).size!==t.targetUrls.length)return invalidOwnershipRow('ordinary_target_path_alias');
    }
    // Preserve the same short-circuit order as the original proof-field guard.
    if(present('executionClaim')&&!validField(rawFields.executionClaim))return invalidOwnershipRow('ordinary_claim_encoding');
    if(present('deliveryHandoff')&&!validField(rawFields.deliveryHandoff))return invalidOwnershipRow('ordinary_handoff_encoding');
    if(present('gitOperationCheckpoint')&&!validField(rawFields.gitOperationCheckpoint))return invalidOwnershipRow('ordinary_checkpoint_encoding');
    let checkpoint:OwnershipCheckpoint;
    const cp=t.gitOperationCheckpoint;
    if(!present('gitOperationCheckpoint'))checkpoint={state:'unknown'};
    else if(cp===null)checkpoint={state:'none'};
    else {
      if(!cp||!phases.has(cp.phase))return invalidOwnershipRow('ordinary_checkpoint_shape');
      if(!Array.isArray(cp.paths)||!cp.paths.length||cp.paths.length>50||
        !cp.paths.every(pathOK)||new Set(cp.paths).size!==cp.paths.length)return invalidOwnershipRow('ordinary_checkpoint_paths');
      if(cp.paths.some((p:string,i:number)=>cp.paths.some((q:string,j:number)=>i!==j&&q.startsWith(p+'/'))))return invalidOwnershipRow('ordinary_checkpoint_paths');
      // A phase + paths alone is not a trustworthy checkpoint. Keep the old
      // full-list path for malformed/incomplete checkpoint records.
      if(!correctionExactKeys(cp,['phase','runId','transport','branch','baseSha','headSha','paths','detail','updatedAt'])||
        typeof cp.runId!=='string'||!cp.runId.trim()||!['prepared','verified_branch'].includes(cp.transport)||
        cp.branch!=='seo/'+taskId||!sha(cp.baseSha)||!(cp.headSha===null||sha(cp.headSha))||
        (cp.phase==='handoff_intent'||cp.phase==='handed_off')&&!sha(cp.headSha)||
        typeof cp.detail!=='string'||!checkpointDate(cp.updatedAt))return invalidOwnershipRow('ordinary_checkpoint_shape');
      checkpoint={state:'recorded',phase:cp.phase,paths:[...cp.paths]};
    }
    let claimState:OwnershipRow['claimState']='unknown';
    if(present('executionClaim')){
      if(t.executionClaim===null)claimState='none';
      else if(t.executionClaim&&typeof t.executionClaim==='object'&&!Array.isArray(t.executionClaim))claimState='present';
      else return invalidOwnershipRow('ordinary_claim_shape');
    }
    let handoffState='unknown';
    if(present('deliveryHandoff')){
      const h=t.deliveryHandoff;
      if(h===null&&evidence.historicalIssueRefused)handoffState='unknown';
      else if(!h||typeof h!=='object'||Array.isArray(h)||!handoffStates.has(h.state))return invalidOwnershipRow('ordinary_handoff_shape');
      // A legacy/contradictory 'none' cannot prove absence of a handoff.
      else if(h.state==='none'&&(!correctionExactKeys(h,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'])||
        h.validationSummary!==''||h.lastError!==''||
        ['updatedAt','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'].some(k=>h[k]!==null)))handoffState='unknown';
      else if(h.state==='merged'&&(!correctionExactKeys(h,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'])||
        typeof h.branch!=='string'||!h.branch.startsWith('seo/')||typeof h.headSha!=='string'||!/^[a-f0-9]{40}$/.test(h.headSha)||
        typeof h.baseSha!=='string'||!/^[a-f0-9]{40}$/.test(h.baseSha)||
        !Number.isSafeInteger(h.prNumber)||h.prNumber<=0||h.prUrl!=='https://github.com/'+site.repository+'/pull/'+h.prNumber||
        !validDate(h.handedOffAt)||!validDate(h.updatedAt)||typeof h.validationSummary!=='string'||h.lastError!==''))handoffState='unknown';
      else handoffState=h.state;
    }
    const recordedRefusal=hasRecordedSeoTaskRefusal(t)||evidence.historicalIssueRefused===true;
    const priorDenialOrReview=recordedRefusal||cp?.phase==='review_required'||t.history.some((h:any)=>/refus|denied|safety_write_rejected|authorization_denied/i.test(h.event));
    const heldTargets=!!boundLegacyTargets||correctedForeign||evidence.blocked.size>0||evidence.manual.size>0;
    const typedHistory=t.history.length>0&&t.history.length<100&&t.history[0]?.event==='ready'&&t.history.every((ev:any,i:number)=>
      correctionExactKeys(ev,['event','at','actor','detail'])&&typeof ev.event==='string'&&!!ev.event.trim()&&
      date(ev.at)&&(i===0||Date.parse(ev.at)>=Date.parse(t.history[i-1].at))&&typeof ev.actor==='string'&&!!ev.actor.trim()&&typeof ev.detail==='string');
    // A fully witnessed current completion can close known delivery history,
    // but not untyped/unknown/truncated history, a cancellation/supersede,
    // a missing checkpoint, or any prior denial/review. No history prose or
    // any new claim permission is exported.
    const h=t.deliveryHandoff,v=t.deploymentVerification;
    const reviewedRecovered=witnessedReviewedRecoveredCompletion({...t,id:taskId});
    const revisionPr=directDraftRevisionPrNumber({...t,id:taskId},true);
    // Only the verified same-PR direct revision chain may close the new
    // reserved event; other legacy completion paths keep their old allowlist.
    const revisionChainValid=revisionPr!==undefined&&revisionPr!==null&&h?.prNumber===revisionPr;
    const verifiedCompletion=typedHistory&&(revisionPr===undefined||revisionChainValid)&&t.history.every((ev:any)=>verifiedCompletionEvents.has(ev.event)||(revisionChainValid&&[DIRECT_DRAFT_REVISION_EVENT,'editorial_review_unmet','editorial_review_below_quality_target'].includes(ev.event)))&&
      (!t.history.some((ev:any)=>isReservedMergedRecoveryEvent(ev.event))||reviewedRecovered)&&
      !priorDenialOrReview&&t.status==='completed'&&checkpoint.state==='recorded'&&cp.phase==='handed_off'&&date(cp.updatedAt)&&
      claimState==='none'&&handoffState==='merged'&&h.branch===cp.branch&&h.baseSha===cp.baseSha&&h.headSha===cp.headSha&&
      date(h.updatedAt)&&date(h.handedOffAt)&&(Date.parse(cp.updatedAt)<=Date.parse(h.handedOffAt)||verifiedDirectPostMergeCheckpoint(t,cp,h,date))&&Date.parse(h.handedOffAt)<=Date.parse(h.updatedAt)&&
      present('completedAt')&&validField(rawFields.completedAt)&&date(t.completedAt)&&Date.parse(h.updatedAt)<=Date.parse(t.completedAt)&&
      present('resultCommitSha')&&validField(rawFields.resultCommitSha)&&sha(t.resultCommitSha)&&
      v?.status==='verified'&&(v.deployedCommitSha===t.resultCommitSha||reviewedRecovered||(!Object.hasOwn(rawFields,'id')&&witnessedDescendantPublication({...t,id:taskId},now)))&&date(v.checkedAt)&&Date.parse(t.completedAt)<=Date.parse(v.checkedAt)&&
      evidence.keys.length>0&&evidence.keys.every(k=>evidence.releases.has(k))&&!heldTargets;
    const completionIndices=t.history.flatMap((ev:any,i:number)=>['delivery_merged','direct_repository_batch_merged',MIAI_MERGED_RECOVERY_EVENT,JOBWORLD_J82_RECOVERY_EVENT].includes(ev.event)?[i]:[]);
    const startEvents=t.history.filter((ev:any)=>['git_operation_started','git_checkpoint_started','direct_repository_batch_started','worker_reclaimed'].includes(ev.event));
    const completedReceipt=verifiedCompletion&&Date.parse(cp.updatedAt)>=Date.parse(t.history[0].at)&&
      completionIndices.length===1&&Date.parse(t.history[completionIndices[0]].at)===Date.parse(t.completedAt)&&startEvents.length<=1&&startEvents.every((ev:any)=>Date.parse(ev.at)<=Date.parse(cp.updatedAt))&&
      // Array order is authoritative even when adjacent timestamps are equal.
      // A later possible write or second completion cannot be absorbed by an
      // earlier receipt (and legacy multi-start scope remains uncertain).
      t.history.slice(completionIndices[0]+1).every((ev:any)=>['production_rendered_body_verified','deployment_verified','production_verified','clef_native_retrospective'].includes(ev.event));
    const noEdit=!Object.hasOwn(rawFields,'id')&&targetScope==='same_origin'&&!priorDenialOrReview&&!heldTargets&&
      checkpoint.state==='none'&&claimState==='none'&&handoffState==='none'
      ?witnessedJobWorldNoEdit({...t,id:taskId},now):null;
    const retiredDraft=!present('id')&&Object.keys(rawFields).length===EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.length&&
      EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.every(k=>present(k)&&validField(rawFields[k]))&&
      typedHistory&&targetScope==='same_origin'&&!priorDenialOrReview&&!heldTargets&&
      checkpoint.state==='recorded'&&claimState==='none'&&handoffState==='none'&&witnessedDirectDraftRetirement({...t,id:taskId});
    const priorOperationUnresolved=!!boundLegacyTargets||!completedReceipt&&!noEdit&&!retiredDraft&&(!typedHistory||t.history.some((ev:any)=>!noWriteEvents.has(ev.event))||
      checkpoint.state!=='none'||claimState!=='none'||handoffState!=='none'||
      !present('resultCommitSha')||t.resultCommitSha!==null||!present('completedAt')||t.completedAt!==null);
    const protectedScope=targetScope!=='same_origin'||active.has(t.status)||priorDenialOrReview||priorOperationUnresolved||heldTargets||
      checkpoint.state==='unknown'||checkpoint.state==='recorded'&&checkpoint.phase!=='handed_off'&&!retiredDraft||
      claimState!=='none'||!['none','merged'].includes(handoffState);
    rows.push({taskId,status:t.status,targetUrls:boundLegacyTargets??[...t.targetUrls],articleIds:[...t.articleIds],targetScope,...(boundLegacyTargets?{legacySourceTargets:[...t.targetUrls]}:{}),recordedRefusal,priorDenialOrReview,priorOperationUnresolved,
      checkpoint,claimState,handoffState,heldTargets,protectedScope,requiresPathProof:priorOperationUnresolved||protectedScope&&checkpoint.state!=='recorded',
      requiresIdentityProof:targetScope!=='same_origin'||t.articleIds.length>0,...(noEdit?{reviewedNoEditOwnership:noEdit}:{})});
  }
  if(aliasHold){
    const {name,task:t,rawFields,source,target}=aliasHold;
    const taskId=name.slice(name.lastIndexOf('/')+1);
    // Recheck all strict legacy conditions, actual projected identity and
    // fresh mapped URL. Missing proof or field uncertainty never produces
    // an ordinary row; normalized absent optional fields remain unknown.
    if(!/^[a-zA-Z0-9_-]{1,100}$/.test(taskId)||rows.some(r=>r.taskId===taskId))return invalidOwnershipRow('legacy_alias_identity');
    if(unstartedLegacyScopeTarget(t,rawFields,site,now).source!==source)return invalidOwnershipRow('legacy_alias_proof');
    if(!Object.hasOwn(rawFields,'articleIds'))return invalidOwnershipRow('legacy_alias_article_ids_missing');
    if(!validField(rawFields.articleIds)||!Array.isArray(t.articleIds))return invalidOwnershipRow('legacy_alias_article_ids_invalid');
    if(t.articleIds.length!==0)return invalidOwnershipRow('legacy_alias_article_ids_nonempty');
    if(!exactUrl(target)||new URL(source).pathname.replace(/\/$/,'')!==new URL(target).pathname.replace(/\/$/,''))
      return invalidOwnershipRow('legacy_alias_mapping');
    if(hasRecordedSeoTaskRefusal(t))return invalidOwnershipRow('legacy_alias_refusal');
    rows.push({taskId,status:t.status,targetUrls:[source,target],articleIds:[],targetScope:'verified_live_legacy_alias_hold',
      recordedRefusal:false,priorDenialOrReview:false,priorOperationUnresolved:true,
      checkpoint:{state:Object.hasOwn(rawFields,'gitOperationCheckpoint')?'none':'unknown'},
      claimState:Object.hasOwn(rawFields,'executionClaim')?'none':'unknown',
      handoffState:Object.hasOwn(rawFields,'deliveryHandoff')?'none':'unknown',
      heldTargets:true,protectedScope:true,requiresPathProof:true,requiresIdentityProof:true});
  }
  const snapshot:TaskOwnershipSnapshot={version:'verified-site-task-snapshot-v1',siteId:site.id,repository:site.repository,
    sourceCapturedAt,taskReadTime,taskCount:rows.length,purpose:'task_list_projection_only',rows};
  const byteCount=Buffer.byteLength(JSON.stringify(snapshot),'utf8');
  return byteCount<=ownershipSnapshotMaxBytes?snapshot:{reason:'size_limit',byteCount};
}

// Optional time-of-read diagnostic for already protected, explicitly null
// checkpoint rows. It cannot clear a path, grant a claim, or replace a Task
// CAS. Keep the v1 owner snapshot and the older reclaim hint exactly intact.
type ClaimLeaseDiagnostic={
  purpose:'lease_state_only_no_authorization';asOf:string;
  scope:'protected_checkpoint_none';total:number;activeAtRead:number;expiredAtRead:number;noLease:number;unknown:number;
  unstartedExpiredLookup:{count:number;taskIds:string[];omittedCount:number;next:'verify_current_task_and_source'};
};
type ClaimLeaseState='activeAtRead'|'expiredAtRead'|'noLease'|'unknown';
function claimLeaseState(entry:CheckedTask,row:OwnershipRow,asOf:number):ClaimLeaseState{
  const {task:t,rawFields}=entry,c=t.executionClaim;
  if(!Object.hasOwn(rawFields,'executionClaim')||!validField(rawFields.executionClaim))return 'unknown';
  if(c===null&&row.claimState==='none')return 'noLease';
  if(t.status!=='in_progress'||row.claimState!=='present'||
    !correctionExactKeys(c,['actor','runId','claimedAt','heartbeatAt','expiresAt'])||
    typeof c.actor!=='string'||c.actor.length<1||c.actor.length>120||c.actor.trim()!==c.actor||/[\x00-\x1f\x7f]/.test(c.actor)||
    typeof c.runId!=='string'||c.runId.length<8||c.runId.length>120||c.runId.trim()!==c.runId||/[\x00-\x1f\x7f]/.test(c.runId)||
    ![c.claimedAt,c.heartbeatAt,c.expiresAt].every(canonicalObservationDate))return 'unknown';
  const claimed=Date.parse(c.claimedAt),heartbeat=Date.parse(c.heartbeatAt),expires=Date.parse(c.expiresAt),ttl=(expires-heartbeat)/60_000;
  // Date.parse(readTime) discards excess Firestore precision; the lease
  // timestamps are exact milliseconds, so expiration at equality is expired
  // under the existing server's strictly-greater-than active test.
  if(claimed>heartbeat||heartbeat>asOf||!Number.isInteger(ttl)||ttl<15||ttl>180)return 'unknown';
  return expires>asOf?'activeAtRead':'expiredAtRead';
}
function strictUnstartedExpiredLookup(entry:CheckedTask,row:OwnershipRow,allRows:readonly OwnershipRow[],asOf:number,
  manualKeys:ReadonlySet<string>):boolean{
  const {task:t,rawFields,evidence}=entry,c=t.executionClaim,h=t.deliveryHandoff,v=t.deploymentVerification;
  const link=(l:unknown):boolean=>{
    if(typeof l!=='string'||l.trim()!==l||!/^https?:\/\//i.test(l))return false;
    try{const u=new URL(l);return u.protocol==='http:'||u.protocol==='https:';}catch{return false;}
  };
  // Only a narrow lookup pointer for a positively typed original, unrefreshed
  // claim. Prior editorial attempts, unknown history, other owner identities,
  // manual holds and any unproven delivery remain outside this pointer.
  if(row.recordedRefusal||row.priorDenialOrReview||!row.heldTargets||row.requiresIdentityProof||
    row.handoffState!=='none'||row.checkpoint.state!=='none'||hasRecordedSeoTaskRefusal(t)||
    !['completedAt','resultCommitSha','gitOperationCheckpoint','deliveryHandoff','deploymentVerification','acceptanceChecks']
      .every(k=>Object.hasOwn(rawFields,k)&&validField(rawFields[k]))||
    t.completedAt!==null||t.resultCommitSha!==null||t.gitOperationCheckpoint!==null||
    !correctionExactKeys(h,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'])||
    h.state!=='none'||h.validationSummary!==''||h.lastError!==''||
    ['updatedAt','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'].some(k=>h[k]!==null)||
    !correctionExactKeys(v,['status','productionUrl','deployedCommitSha','checkedAt','detail'])||
    v.status!=='pending'||v.deployedCommitSha!==null||v.checkedAt!==null||
    typeof v.detail!=='string'||!row.targetUrls.includes(v.productionUrl)||
    !Array.isArray(t.acceptanceChecks)||!t.acceptanceChecks.length||t.acceptanceChecks.length>20||row.targetUrls.length>20||
    row.targetUrls.some(u=>!t.acceptanceChecks.some((a:any)=>a?.url===u))||
    t.acceptanceChecks.some((a:any)=>!correctionExactKeys(a,['url','containsText','internalLinks'])||
      !row.targetUrls.includes(a.url)||typeof a.containsText!=='string'||a.containsText.trim()!==a.containsText||
      a.containsText.length<8||a.containsText.length>300||!Array.isArray(a.internalLinks)||a.internalLinks.length>10||
      a.internalLinks.some((l:unknown)=>!link(l))))return false;
  const keys=row.targetUrls.map(canonicalKey);
  if(keys.some(k=>!k||!evidence.blocked.has(k)||evidence.manual.has(k)||manualKeys.has(k))||
    allRows.some(r=>r.taskId!==row.taskId&&r.targetUrls.some(u=>keys.includes(canonicalKey(u)))))return false;
  const history=t.history;
  if(!correctionHistory(t,asOf)||history.length!==2||!history.every((ev:any)=>canonicalObservationDate(ev.at))||history[0].event!=='ready'||
    history[0].detail!=='Evidence-backed SEO task recorded in Sites Operator for later implementation; no GitHub Issue required.'||
    history[1].event!=='worker_claimed'||history[1].actor!==c.actor||history[1].at!==c.claimedAt||
    c.claimedAt!==c.heartbeatAt||history[1].detail!=='Claimed execution with ephemeral run '+c.runId+'; lease expires '+c.expiresAt+'.')return false;
  return true;
}
// Firestore readTime may carry up to nanosecond precision. Date.parse
// tolerates impossible calendar dates, non-UTC offsets and excess precision;
// keep that existing route behavior untouched, but never use it as a
// positive lease diagnostic. Validate the calendar at exact milliseconds.
function strictLeaseReadTime(s:string):number|null{
  const match=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/.exec(s);
  if(!match||match[1].startsWith('0000-'))return null;
  const normalized=match[1]+'.'+(match[2]??'').padEnd(3,'0').slice(0,3)+'Z';
  const at=Date.parse(normalized);
  return Number.isFinite(at)&&new Date(at).toISOString()===normalized&&Date.parse(s)===at?at:null;
}
function ownershipClaimLeaseDiagnostic(checked:readonly CheckedTask[],snapshot:TaskOwnershipSnapshot,evidenceTime:number,
  manualKeys:ReadonlySet<string>):ClaimLeaseDiagnostic|undefined{
  const asOf=strictLeaseReadTime(snapshot.taskReadTime);
  // No positive diagnostic on identity-only, foreign, incomplete or
  // future-skewed snapshots; an absent diagnostic isn't a no-lease report.
  if(asOf===null||asOf!==evidenceTime||snapshot.rows.length!==checked.length||
    snapshot.rows.some(r=>r.targetScope!=='same_origin'))return;
  const byId=new Map(checked.map(c=>[c.name.slice(c.name.lastIndexOf('/')+1),c]));
  if(byId.size!==checked.length||snapshot.rows.some(r=>!byId.has(r.taskId)))return;
  const d:ClaimLeaseDiagnostic={purpose:'lease_state_only_no_authorization',asOf:snapshot.taskReadTime,
    scope:'protected_checkpoint_none',total:0,activeAtRead:0,expiredAtRead:0,noLease:0,unknown:0,
    unstartedExpiredLookup:{count:0,taskIds:[],omittedCount:0,next:'verify_current_task_and_source'}};
  const ids:string[]=[];
  for(const r of snapshot.rows){
    if(!r.protectedScope||!r.requiresPathProof||r.checkpoint.state!=='none')continue;
    const entry=byId.get(r.taskId)!; const state=claimLeaseState(entry,r,asOf);
    d.total++;d[state]++;
    if(state==='expiredAtRead'&&strictUnstartedExpiredLookup(entry,r,snapshot.rows,asOf,manualKeys))ids.push(r.taskId);
  }
  d.unstartedExpiredLookup.count=ids.length;
  d.unstartedExpiredLookup.taskIds=ids.sort().slice(0,10);
  d.unstartedExpiredLookup.omittedCount=ids.length-d.unstartedExpiredLookup.taskIds.length;
  // Leave the existing complete snapshot intact at its own byte boundary.
  // If the combined optional data does not fit, omit the diagnostic only.
  if(Buffer.byteLength(JSON.stringify({taskOwnershipSnapshot:snapshot,claimLeaseDiagnostic:d}),'utf8')>ownershipSnapshotMaxBytes)return;
  return d;
}

function sameTaskReclaimHints(checked:CheckedTask[],raw:EditorialTriage,site:Scope,now:number,
  releases:ReadonlyMap<string,number>,holds:ReadonlySet<string>):SameTaskReclaimHint[] {
  const origin=new URL(site.productionUrl).origin;
  const manualKeys=new Set(raw.queueRouting?.manualHoldKeys??[]);
  const hints:SameTaskReclaimHint[]=[];
  const date=(s:unknown):s is string=>canonicalObservationDate(s)&&Date.parse(s)<=now;
  const pathIdentity=(url:unknown):string|null=>{
    try{
      if(typeof url!=='string')return null;
      const u=new URL(url);
      if(u.origin!==origin||u.href!==url||u.protocol!=='https:'||u.username||u.password||u.port||
        u.search||u.hash||/%|\/{2,}/.test(u.pathname))return null;
      return u.pathname.replace(/\/+$/,'');
    }catch{return null;}
  };
  // Do not infer anything from failed lexical normalization, foreign targets
  // or an unexpected repository. Existing routing is untouched; these only
  // prevent this optional lookup hint from appearing.
  if(!site.repository||checked.some(({task:t,evidence:e})=>!e.valid||t.repo!==site.repository||
    t.siteId!==site.id||t.targetUrls.some((u:unknown)=>pathIdentity(u)===null)))return hints;
  // Full-body proof comes only from the original digest, exactly as for the
  // ordinary scoped fullSha convenience field. Never trust old row fields,
  // mismatched marker, duplicate visit, or the later scoped release projection.
  const rows=withObservedFullSha(raw.queue,raw,site.productionUrl);
  for(const entry of checked){
    const {name,task:t,rawFields,evidence:e}=entry;
    const taskId=name.slice(name.lastIndexOf('/')+1);
    if(!/^[A-Za-z0-9_-]{1,200}$/.test(taskId)||t.status!=='in_progress'||
      EDITORIAL_SCOPE_TASK_PROJECTION.some(k=>!Object.hasOwn(rawFields,k)||!validField(rawFields[k]))||
      !Array.isArray(t.targetUrls)||t.targetUrls.length!==1||t.completedAt!==null||
      t.resultCommitSha!==null||t.gitOperationCheckpoint!==null||
      hasRecordedSeoTaskRefusal(t)||!correctionHistory(t,now))continue;
    const url=t.targetUrls[0];
    if(typeof url!=='string'||!/^https:\/\/[a-z0-9.-]+\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\/?$/.test(url)||
      publicArticleUrl(url,origin)!==url||articleRoute(url)==='utility')continue;
    const key=canonicalKey(url),path=pathIdentity(url);
    if(!key||!path||e.keys.length!==1||e.keys[0]!==key||!e.blocked.has(key)||
      !holds.has(key)||e.manual.has(key)||manualKeys.has(key))continue;
    // Hint only a unique same-task target across the entire proven lookup.
    // Even another terminal row may carry unresolved legacy ownership or
    // checkpoint evidence. Leave that ambiguity to ordinary task handling,
    // and never infer that different URLs imply distinct editable files.
    if(checked.some(other=>other!==entry&&(
      other.evidence.keys.includes(key)||
      other.task.targetUrls.some((u:unknown)=>pathIdentity(u)===path))))continue;
    const q=rows.find(q=>q.url===url);
    if(!q||!canonicalObservationDate(raw.capturedAt)||!canonicalObservationDate(q.observedAt)||
      Date.parse(q.observedAt)>Date.parse(raw.capturedAt)||
      Date.parse(raw.capturedAt)-Date.parse(q.observedAt)>=30*86_400_000||
      typeof q.valueRisk!=='number'||!Number.isFinite(q.valueRisk)||q.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK||q.valueRisk>1||
      typeof q.claimRisk!=='number'||!Number.isFinite(q.claimRisk)||q.claimRisk<0||q.claimRisk>1||
      typeof q.excerptSha!=='string'||!/^[a-f0-9]{64}$/.test(q.excerptSha)||
      (releases.get(key)??0)>Date.parse(q.observedAt))continue;
    // A held ticket's old visit can legitimately be absent from the digest.
    // In that narrow unversioned case give only a Task lookup pointer, not a
    // source/grade/current-inventory attestation. A present conflicting visit
    // or required extractor marker never qualifies for this distinction.
    const missingVisit=!raw.visits?.some(v=>v.key===key);
    const historicalSourceProof=q.fullSha?'verified_historical_visit' as const:
      missingVisit&&requiredPublicExtractorVersion(url)===undefined&&q.bodyExtractorVersion===undefined&&q.samplePolicyVersion===undefined?
        'unverified_missing_visit' as const:null;
    if(!historicalSourceProof)continue;
    const c=t.executionClaim;
    if(!correctionExactKeys(c,['actor','runId','claimedAt','heartbeatAt','expiresAt'])||
      typeof c.actor!=='string'||!c.actor.trim()||typeof c.runId!=='string'||!c.runId.trim()||
      !date(c.claimedAt)||!date(c.heartbeatAt)||!date(c.expiresAt)||
      Date.parse(c.claimedAt)>Date.parse(c.heartbeatAt)||Date.parse(c.heartbeatAt)>Date.parse(c.expiresAt))continue;
    const h=t.deliveryHandoff, v=t.deploymentVerification;
    if(!correctionExactKeys(h,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'])||
      h.state!=='none'||h.validationSummary!==''||h.lastError!==''||
      ['updatedAt','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'].some(k=>h[k]!==null)||
      !correctionExactKeys(v,['status','productionUrl','deployedCommitSha','checkedAt','detail'])||
      v.status!=='pending'||v.productionUrl!==url||v.deployedCommitSha!==null||v.checkedAt!==null||
      typeof v.detail!=='string'||!Array.isArray(t.acceptanceChecks)||!t.acceptanceChecks.length||
      t.acceptanceChecks.some((a:any)=>!correctionExactKeys(a,['url','containsText','internalLinks'])||
        a.url!==url||typeof a.containsText!=='string'||!a.containsText.trim()||
        !Array.isArray(a.internalLinks)||a.internalLinks.some((l:unknown)=>typeof l!=='string'||!l.trim())))continue;
    // The typed execution history is only a reason to inspect the same task,
    // never the native receipt itself. Do not parse score/permission prose.
    const history=t.history;
    if(history.length<3||history[0].event!=='ready'||history[1].event!=='worker_claimed'||
      history.some((x:any)=>!date(x.at)))continue;
    let lastClaim=history[1],lastUnmet=false,valid=true;
    for(const x of history.slice(2)){
      if(x.event==='editorial_review_unmet'&&x.actor===lastClaim.actor){lastUnmet=true;continue;}
      if(x.event==='worker_reclaimed'&&lastUnmet){lastClaim=x;lastUnmet=false;continue;}
      valid=false;break;
    }
    if(!valid||!lastUnmet||lastClaim.actor!==c.actor||lastClaim.at!==c.claimedAt||
      Date.parse(history.at(-1).at)>Date.parse(c.heartbeatAt))continue;
    hints.push({taskId,url,reason:'expired_editorial_review_unmet',historicalSourceProof,next:'verify_current_task_and_source'});
  }
  return hints.sort((a,b)=>a.url.localeCompare(b.url)||a.taskId.localeCompare(b.taskId));
}

// On-demand, single-site, read-only worklist. No score/queue write or claim.
export async function siteEditorialWorklist(siteId:string, siteUrl:string, raw:EditorialTriage,
  fetchRows:(body:any)=>Promise<unknown>, now=Date.now(), repository?:string, resolveLiveAlias?:LiveAliasResolver, proveTaskParent?:(names:readonly string[])=>boolean,
  proveEmptyTaskQuery?:(query:unknown,response:unknown)=>boolean) {
  let reason:SiteWorklistUnavailableReason='precheck_invalid';
  let scopeDiagnostic:ScopeDiagnostic|undefined;
  const report:ReportScopeDiagnostic=stage=>{scopeDiagnostic=stage;};
  try {
    const base=readEditorialRepairRouting(raw,canonicalKey,now), e=raw.queueRouting;
    if(!e||!base.counts||!e.inventoryComplete||!Array.isArray(e.manualHoldKeys)||
      e.manualHoldKeys.some(k=>typeof k!=='string'||!/^[a-f0-9]{32}$/.test(k)))return unavailable(reason);
    if(e.heldLookupComplete&&e.releaseLookupComplete)return {status:'digest' as const,activeReviewQueue:withObservedFullSha(base.activeReviewQueue,raw,siteUrl),scopedRepairQueue:countsView(base)};
    if(!raw.queue.some(q=>q.valueRisk>base.valueRiskMax)||!Array.isArray(raw.visits))return unavailable('no_failing_rows');
    reason='scope_or_alias';report('task_scope_unproven');
    const origin=new URL(siteUrl).origin,keyFor=(s:unknown)=>scopedKey(s,origin);
    const scoredKeys=new Set(raw.queue.map(q=>keyFor(q.url)));
    reason='query_failure';
    const query={structuredQuery:{from:[{collectionId:'seoTasks'}],where:{fieldFilter:{field:{fieldPath:'siteId'},op:'EQUAL',value:{stringValue:siteId}}},
      select:{fields:(resolveLiveAlias?EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION:projectionFields).map(fieldPath=>({fieldPath}))},limit:EDITORIAL_SCOPE_TASK_LIMIT}};
    const readStartedAt=Date.now();
    const response=await fetchRows(query);
    reason='invalid_envelope';
    const docs=extractVerifiedReleaseDocuments(response);
    if(!Array.isArray(response))return unavailable(reason);
    // Firestore's done continuation marker, when present, is terminal. Preserve
    // the existing response shape without it, but never infer complete scope
    // from an explicit false marker or from documents after a terminal marker.
    if(response.some((r,i)=>Object.hasOwn(r,'done')&&(r.done!==true||i!==response.length-1)))return unavailable(reason);
    // Only the strict extractor's actual singleton readTime-only success
    // may certify zero Tasks, and only with the private caller's routed query
    // witness. An empty names list cannot replace the ordinary parent proof.
    const emptyVerified=docs.length===0;
    if(emptyVerified){
      const scopeUrl=new URL(siteUrl);
      if(!resolveLiveAlias||!asciiSiteId(siteId)||typeof repository!=='string'||
        !/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(repository)||repository.split('/').some(x=>x==='.'||x==='..')||
        scopeUrl.protocol!=='https:'||scopeUrl.username||scopeUrl.password||scopeUrl.port||scopeUrl.search||scopeUrl.hash||
        proveEmptyTaskQuery?.(query,response)!==true)return unavailable('empty');
    }
    // Exactly a full result is ambiguous. Never retry or infer absence beyond it.
    if(docs.length>=EDITORIAL_SCOPE_TASK_LIMIT)return unavailable('cap');
    const readTime=response[0]?.readTime;
    if(!validDate(readTime)||Date.parse(readTime)<Date.parse(raw.capturedAt)||Date.parse(readTime)>Date.now()+1000)return unavailable('readtime_invalid');
    if(emptyVerified)try{
      strictTaskQueryTimestamp(readTime,readStartedAt,Date.now());
      if(new Date(Date.parse(readTime)).toISOString().slice(0,19)!==readTime.slice(0,19))return unavailable('readtime_invalid');
    }catch{return unavailable('readtime_invalid');}
    if(response.some(r=>r.readTime!==readTime))return unavailable(distinctReadTimes(response));
    const ids=new Set<string>(),holds=new Set([...e.heldScoreKeys,...e.manualHoldKeys.filter(k=>scoredKeys.has(k))]);
    const releases=new Map<string,number>();
    const site={id:siteId,repository,productionUrl:siteUrl}, evidenceTime=Math.min(Date.parse(readTime),Date.now());
    let pendingAlias:Omit<UnstartedAliasHold,'target'>|null=null,verifiedAliasHold:UnstartedAliasHold|undefined,unprovenOther=false,wrongTarget:(CorrectedWrongTarget&{record:CheckedTask})|null=null;
    let correctionOwnership:{foreign:CheckedTask;replacement:{name:string;keys:string[]}}|undefined;
    const checked:CheckedTask[]=[];
    for(const d of docs as any[]){
      reason='invalid_task_encoding';
      const t=decodeTask(d);
      if(ids.has(d.name))return unavailable('duplicate_doc');
      ids.add(d.name);
      reason='scope_or_alias';report('task_scope_unproven');
      // Defer the single exceptional candidate until all other rows and the
      // complete response have been validated. No external I/O on partial or
      // ambiguous scope, and never resolve arbitrary foreign URLs.
      let evidence:Evidence;
      try{evidence=taskEvidence(t,site,evidenceTime,false);}catch{
        if(!resolveLiveAlias)return unavailable(reason,scopeDiagnostic);
        const corrected=proveTaskParent&&correctedWrongTarget(t,d.fields,site,evidenceTime);
        if(corrected){
          if(wrongTarget||pendingAlias)return unavailable(reason,'legacy_candidate_multiple');
          wrongTarget={...corrected,record:{name:d.name,task:t,rawFields:d.fields,evidence:blank()}};continue;
        }
        const candidate=unstartedLegacyScopeTarget(t,d.fields,site,evidenceTime);
        if(!candidate.source)return unavailable(reason,'legacy_candidate_ineligible',candidate.failure);
        if(pendingAlias||wrongTarget)return unavailable(reason,'legacy_candidate_multiple');
        pendingAlias={name:d.name,task:t,rawFields:d.fields,source:candidate.source};continue;
      }
      if(!evidence.valid||t.repo!==repository||t.siteId!==siteId)unprovenOther=true;
      checked.push({name:d.name,task:t,rawFields:d.fields,evidence});
      for(const k of evidence.blocked)if(scoredKeys.has(k))holds.add(k);
      for(const [k,at] of evidence.releases)releases.set(k,Math.max(releases.get(k)??0,at));
    }
    // This hold-only legacy shape is admitted only on the existing exact
    // authenticated query and parent proof, with all rows already checked.
    let historicalManualKey:string|undefined;
    if(unprovenOther&&resolveLiveAlias&&repository&&ids.size===docs.length)try{
      const candidates=checked.flatMap(row=>{const e=historicalRefusedIssueHold(row,site,evidenceTime);return e?[{row,e}]:[];});
      if(candidates.length===1&&proveTaskParent?.([...ids])===true&&proveEmptyTaskQuery?.(query,response)===true){
        const {row,e}=candidates[0]!;
        row.evidence=e;const key=e.keys[0]!;historicalManualKey=key;
        if(scoredKeys.has(key))holds.add(key);
        unprovenOther=checked.some(({task:t,evidence})=>!evidence.valid||t.repo!==repository||t.siteId!==siteId);
      }
    }catch{/* previous incomplete result remains */}
    // The existing exact query witness (also used for the zero-task case)
    // binds nonempty responses too, without another DB call. No new positive
    // scope proof or hold is created by exposing this bounded lookup pointer.
    const otherUnproven=()=>{
      let diagnostic:OtherTaskDiagnostic|undefined;
      try{
        if(resolveLiveAlias&&repository&&ids.size===docs.length&&proveTaskParent?.([...ids])===true&&
          proveEmptyTaskQuery?.(query,response)===true)diagnostic=firstUnprovenTaskDiagnostic(checked,site);
      }catch{/* keep the former generic unavailable result */}
      return unavailable(reason,'other_task_unproven',undefined,diagnostic);
    };
    if(wrongTarget){
      if(!repository||unprovenOther)return otherUnproven();
      if(!proveTaskParent?.([...ids]))return unavailable(reason,'task_parent_unproven');
      const replacement=correctionReplacement(wrongTarget,checked,site,evidenceTime);
      if(!replacement)return unavailable(reason,'task_scope_unproven');
      for(const k of replacement.keys)if(scoredKeys.has(k))holds.add(k);
      // A legacy correction can still route known holds with absent optional
      // fields, as before. Export full ownership only with the complete typed
      // projection of both the old row and its already-proved replacement.
      const fullProjection=(row:CheckedTask)=>Object.keys(row.rawFields).length===EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.length&&
        EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.every(k=>Object.hasOwn(row.rawFields,k)&&validField(row.rawFields[k]));
      const successor=checked.find(c=>c.name===replacement.name);
      if(successor&&fullProjection(wrongTarget.record)&&fullProjection(successor))
        correctionOwnership={foreign:wrongTarget.record,replacement};
    }
    if(pendingAlias){
      if(!resolveLiveAlias||!repository||unprovenOther)return otherUnproven();
      report('task_parent_unproven');
      const target=await resolveLiveAlias(pendingAlias.source,{id:siteId,repository,productionUrl:siteUrl},[...ids],report);
      if(!target)return unavailable(reason,scopeDiagnostic);
      report('task_scope_unproven');
      // Restrict the result itself even though it comes only from the private
      // server resolver. The canonical path may differ by a final slash only.
      const src=new URL(pendingAlias.source), mapped=new URL(target);
      if(mapped.href!==target||mapped.origin!==origin||mapped.username||mapped.password||mapped.search||mapped.hash||
        mapped.pathname.replace(/\/$/,'')!==src.pathname.replace(/\/$/,''))return unavailable(reason,scopeDiagnostic);
      const k=keyFor(target);
      if(scoredKeys.has(k))holds.add(k);
      verifiedAliasHold={...pendingAlias,target};
    }
    // Only the exact reviewed reserved receipt, in the already complete
    // 13-field scope with verified document parent, proves the actual current
    // canonical deployment timestamp independently of the later audit time.
    // Keep all competing later releases/holds and never change native scores.
    let reviewedRecoveryParent:boolean|undefined;
    if(!wrongTarget&&!pendingAlias&&!unprovenOther&&resolveLiveAlias&&checked.length===docs.length){
      const candidates=checked.filter(x=>isReviewedMergedRecoveryId(x.name.slice(x.name.lastIndexOf('/')+1)));
      const c=candidates.length===1?candidates[0]:undefined;
      if(c&&c.evidence.valid&&(c.name.slice(c.name.lastIndexOf('/')+1)!==JOBWORLD_J82_RECOVERY_ID||!Object.hasOwn(c.rawFields,'id'))){
        const deploymentAt=witnessedReviewedRecoveredReleaseAt({...c.task,id:c.name.slice(c.name.lastIndexOf('/')+1)});
        if(deploymentAt!==null){
          try{reviewedRecoveryParent=proveTaskParent?.([...ids])===true;}catch{reviewedRecoveryParent=false;}
          if(reviewedRecoveryParent){
            c.evidence=taskEvidence(c.task,site,evidenceTime,false,deploymentAt);
            // Replace only this row's conservative temporary hold using the
            // verified complete raw scope. Keep historic/other Tasks' holds.
            holds.clear();for(const k of e.heldScoreKeys)holds.add(k);
            for(const k of e.manualHoldKeys)if(scoredKeys.has(k))holds.add(k);
            releases.clear();
            for(const entry of checked){
              for(const k of entry.evidence.blocked)if(scoredKeys.has(k))holds.add(k);
              for(const [k,at] of entry.evidence.releases)releases.set(k,Math.max(releases.get(k)??0,at));
            }
          }
        }
      }
    }
    // Exact independently proved no-edit audit: use the actual old provider
    // timestamp for this row only. Preserve every competing release and any
    // later timestamp already in the digest; never clear old score/hold state.
    if(!wrongTarget&&!pendingAlias&&!unprovenOther&&resolveLiveAlias&&checked.length===docs.length){
      const c=checked.find(x=>x.name.slice(x.name.lastIndexOf('/')+1)===JOBWORLD_NO_EDIT_ID&&!Object.hasOwn(x.rawFields,'id'));
      const proof=c&&c.evidence.valid?witnessedJobWorldNoEdit({...c.task,id:JOBWORLD_NO_EDIT_ID},evidenceTime):null;
      if(c&&proof){
        try{reviewedRecoveryParent??=proveTaskParent?.([...ids])===true;}catch{reviewedRecoveryParent=false;}
        if(reviewedRecoveryParent){
          c.evidence=taskEvidence(c.task,site,evidenceTime,false,undefined,completedInstant(proof.deployedAt)??undefined);
          holds.clear();for(const k of e.heldScoreKeys)holds.add(k);
          for(const k of e.manualHoldKeys)if(scoredKeys.has(k))holds.add(k);
          releases.clear();
          for(const entry of checked){
            for(const k of entry.evidence.blocked)if(scoredKeys.has(k))holds.add(k);
            for(const [k,at] of entry.evidence.releases)releases.set(k,Math.max(releases.get(k)??0,at));
          }
        }
      }
    }
    reason='repair_invalid';
    const visits=raw.visits.map(v=>{
      const at=releases.get(v.key);if(!at||!v.routingObservation)return v;
      return {...v,routingObservation:{...v.routingObservation,lastKnownReleaseAt:Math.max(at,v.routingObservation.lastKnownReleaseAt??0)}};
    });
    const scoped={...raw,visits,queueRouting:{...e,heldLookupComplete:true,releaseLookupComplete:true,
      heldScoreKeys:[...holds],heldInScope:e.heldInScope+holds.size-e.heldScoreKeys.length,
      ...(historicalManualKey?{manualHoldKeys:[...new Set([...e.manualHoldKeys,historicalManualKey])]}:{})}};
    const r=readEditorialRepairRouting(scoped,canonicalKey,now);
    if(!r.counts)return unavailable(reason);
    // The scoped routing may combine old/new release times. Only the original
    // digest visit can prove the optional body hash; never normalize malformed
    // stored observation fields into positive evidence through that projection.
    const result={status:'site_tasks_verified' as const,sourceCapturedAt:raw.capturedAt,taskReadTime:readTime,activeReviewQueue:withObservedFullSha(r.activeReviewQueue,raw,siteUrl),scopedRepairQueue:countsView(r)};
    if(emptyVerified){
      // Reuse the same routing above, retaining all historical/manual holds
      // and releases. There is no Task, alias, lease or reclaim evidence.
      const taskOwnershipSnapshot:TaskOwnershipSnapshot={version:'verified-site-task-snapshot-v1',siteId,
        repository:repository!,sourceCapturedAt:raw.capturedAt,taskReadTime:readTime,taskCount:0,purpose:'task_list_projection_only',rows:[]};
      return {...result,taskOwnershipSnapshot};
    }
    // No query when the digest was already complete, no retry on an
    // unavailable/foreign/capped scope, and no new route-parent read. Even
    // a diagnostic exception cannot affect the normal scoped result.
    let hints:SameTaskReclaimHint[]=[];
    let ownership:TaskOwnershipSnapshot|null=null,ownershipDiagnostic:OwnershipSnapshotOmission|undefined;
    // Count only rows whose existing scope evidence and exact site/repo were
    // checked, excluding alias/correction or uncertain rows. This number is
    // NOT a complete-owner count, even on an otherwise verified worklist.
    const validatedDocCount=resolveLiveAlias?checked.filter(c=>c.evidence.valid&&c.task.siteId===siteId&&c.task.repo===repository).length:0;
    try{
      if((!wrongTarget||correctionOwnership)&&!unprovenOther&&(!pendingAlias||verifiedAliasHold)&&(correctionOwnership||
        (reviewedRecoveryParent??proveTaskParent?.([...ids])))){
        // No reclaim hints across the alias exception, as before.
        if(!pendingAlias&&!wrongTarget)try{hints=sameTaskReclaimHints(checked,raw,site,evidenceTime,releases,holds);}catch{/* optional hint only */}
        // The same strict 13-field projection, complete parent and single
        // fresh identity-only hold; a legacy 10-field result is not enough.
        if(resolveLiveAlias){
          const projected=correctionOwnership?[...checked.map(row=>row.name===correctionOwnership!.replacement.name?
            {...row,evidence:{...row.evidence,blocked:new Set([...row.evidence.blocked,...correctionOwnership!.replacement.keys])}}:row),
            correctionOwnership.foreign]:checked;
          if(projected.length+(verifiedAliasHold?1:0)!==docs.length)ownershipDiagnostic={reason:'scope_unconfirmed',validatedDocCount};
          else try{
            const built=taskOwnershipSnapshot(projected,site,raw.capturedAt,readTime,evidenceTime,verifiedAliasHold,correctionOwnership?.foreign.name);
            if('version' in built)ownership=built;
            else if(built.reason==='size_limit')ownershipDiagnostic={reason:'size_limit',validatedDocCount,byteCount:built.byteCount};
            else if(built.reason==='row_invalid')ownershipDiagnostic={reason:'row_invalid',validatedDocCount,rowDiagnostic:built.rowDiagnostic,
              ...(built.rowTaskId!==undefined?{rowTaskId:built.rowTaskId}:{}),
              ...(built.targetScopeCause!==undefined?{targetScopeCause:built.targetScopeCause}:{}),
              ...(built.rowIdOmission!==undefined?{rowIdOmission:built.rowIdOmission}:{}),
              ...(built.rowTaskFingerprint!==undefined?{rowTaskFingerprint:built.rowTaskFingerprint}:{})};
            else ownershipDiagnostic={reason:built.reason,validatedDocCount};
          }catch{ownershipDiagnostic={reason:'exception',validatedDocCount};}
        }
      }else if(resolveLiveAlias)ownershipDiagnostic={reason:'scope_unconfirmed',validatedDocCount};
    }catch{if(resolveLiveAlias)ownershipDiagnostic={reason:'exception',validatedDocCount};}
    let leaseDiagnostic:ClaimLeaseDiagnostic|undefined;
    if(ownership)try{leaseDiagnostic=ownershipClaimLeaseDiagnostic(checked,ownership,evidenceTime,new Set(raw.queueRouting?.manualHoldKeys??[]));}catch{/* optional diagnostic only */}
    if(hints.length||ownership||ownershipDiagnostic)return {...result,...(hints.length?{sameTaskReclaimHints:hints}:{}),
      ...(ownership?{taskOwnershipSnapshot:ownership}:{}),...(ownershipDiagnostic?{taskOwnershipDiagnostic:ownershipDiagnostic}:{}),
      ...(leaseDiagnostic?{claimLeaseDiagnostic:leaseDiagnostic}:{})};
    return result;
  }catch(error){
    if(reason==='query_failure'){
      if(error instanceof FirestoreError&&error.status===429)return unavailable(error.kind==='daily_quota'?'query_daily_quota':'query_rate_limited');
      if(error instanceof DOMException&&error.name==='TimeoutError')return unavailable('query_timeout');
    }
    return unavailable(reason,scopeDiagnostic);
  }
}
