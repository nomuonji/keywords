// Private, programmatic adapter for the existing Dot editing session.
// Deliberately no stdin/argv entry, connector, endpoint, policy override or I/O.
// The caller is the already-authorized coordinator retaining actual tool results
// and the independently verified normal renderer/protected execution records.
// A JSON object is NOT authentication: do not expose this adapter to proposals.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
import {articleRoute,canonicalKey,publicArticleUrl,finalDraftSample,samplePlainBody} from '../packages/commands/src/editorial-public-triage.js';
import {verifiedNativeReceiptPolicy,requiredPublicExtractorVersion,isNativeRepairRubric,CLEF_REPAIR_MAX_VALUE_RISK} from '../packages/commands/src/editorial-repair-queue.js';
import {editorialSampleCohort,admittedEditorialSamplePolicyContext} from '../packages/commands/src/editorial-sample-policy-cohort.js';
import {CLEF_SAMPLE_POLICY_V1,CLEF_SAMPLE_POLICY_V2,CLEF_SAMPLE_POLICY_V3,knownSamplePolicy,type ClefSamplePolicy} from '../packages/commands/src/editorial-sample-policy.js';
import {hasRecordedSeoTaskRefusal} from '../packages/commands/src/seo-task-refusal.js';
import type {TrustedDraftPolicyContext} from '../packages/commands/src/editorial-draft-worklist.js';
import {verifyGeneratedPage} from './seo-generated-page-evidence.js';
import {runDraftWorklist} from './editorial-draft-worklist-cli.js';

type ActualCall={args:Record<string,unknown>;result:{isError?:boolean;structuredContent?:unknown};receivedAt:string};
type TaskCall=ActualCall&{kind:'get'|'claim'|'heartbeat'};
type PriorRecord=Readonly<{
  // Existing protected record locator and actual original invocation, not
  // an arbitrary score/details string. Source body is independently saved.
  id:string;siteId:string;repository:string;url:string;taskId:string;workerRun:string;actor:string;
  checkedAt:string;samplePolicyVersion?:ClefSamplePolicy;fullSha:string;excerptSha:string;
  basis:'rendered_html'|'source_text';body:string;call:ActualCall;
}>;
type PriorHistory=Readonly<{
  // Existing target-specific protected record index known to this coordinator.
  // Must correspond to the whole current canonical task history. No invented
  // "complete" bool or global all-time portfolio ledger.
  taskHistory:readonly unknown[];
  records:readonly PriorRecord[];
  groups:readonly {eventIndex:number;event:unknown;recordIds:readonly string[]}[];
  // Protected original successful claim responses for prior leases, ending at
  // the exact corresponding history event. Free-form event details are not proof.
  priorClaims:readonly {eventIndex:number;call:TaskCall}[];
  currentRunRecordIds:readonly string[];
}>;
type PublicArtifact=Readonly<{url:string;status:number;type:string;xRobots:string|null;rawHtml:string;rawSha:string}>;
type ExistingRenderProof=Readonly<{
  // Projection of the actual normal renderer execution already obtained by
  // the private coordinator. No caller-selected/synthetic HTML accepted.
  repository:string;sourcePath:string;baseCommit:string;
  original:{sourceBlob:string;fullSha:string};candidate:{sourceSha:string;fullSha:string;renderedHtmlSha:string};
  sourcePublicRawSha:string;
}>;
export type ExistingDotDraftEvidence=Readonly<{
  digest:ActualCall;optimization:ActualCall;task:TaskCall;sourceFile:ActualCall;
  // GET/heartbeat cannot itself establish own worker identity; retain the
  // same-run original actual successful claim if refreshing a current lease.
  currentClaim?:TaskCall;
  // Existing private coordinator's intended actor/run, retained before claiming.
  worker:Readonly<{actor:string;runId:string}>;
  // Existing original production bytes and normal exact source+candidate render.
  publicArtifact:PublicArtifact;renderProof:ExistingRenderProof;
  candidateSource:string;candidateHtml:string;
  // Existing authorized coordinator has screened the full rendered article
  // and confirmed publication intent; this is a private caller attestation.
  nonSensitive:true;publicationIntended:true;
  history:PriorHistory;
}>;
type SourceRow=NonNullable<ReturnType<TrustedDraftPolicyContext['byUrl']['get']>>['sourceRow'];
type Assignment=NonNullable<ReturnType<TrustedDraftPolicyContext['byUrl']['get']>>['binding'];

const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const blob=(s:string)=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const hex=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const date=(s:unknown):s is string=>typeof s==='string'&&Number.isFinite(Date.parse(s));
const nonempty=(s:unknown):s is string=>typeof s==='string'&&s.trim()===s&&s.length>0;
const risk=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const actual=(call:ActualCall|undefined,now:number):any|null=>call&&object(call.args)&&call.result?.isError===false&&object(call.result.structuredContent)&&date(call.receivedAt)&&Date.parse(call.receivedAt)<=now?call.result.structuredContent:null;
const targetEqual=(a:unknown,b:string,origin:string)=>typeof a==='string'&&publicArticleUrl(a,origin)===a&&(a===b||a.replace(/\/+$/,'')===b.replace(/\/+$/,''));
const versionMarker=(v:unknown)=>v===undefined||typeof v==='string'&&v.trim()===v&&v.length>0;
const sameSource=(q:any,row:any)=>q&&row&&q.url===row.url&&q.observedAt===row.observedAt&&q.excerptSha===row.excerptSha&&q.valueRisk===row.valueRisk&&q.claimRisk===row.claimRisk&&q.bodyExtractorVersion===row.bodyExtractorVersion&&knownSamplePolicy(q.samplePolicyVersion)!==null&&knownSamplePolicy(q.samplePolicyVersion)===knownSamplePolicy(row.samplePolicyVersion);
const fail=(reason:string)=>({state:'unavailable' as const,reason});

function readAssignment(call:TaskCall,now:number,siteId:string,repository:string,target:string):any|null{
  const t=actual(call,now),a=call?.args,c=t?.executionClaim;
  if(!t||!a||!nonempty(t.id)||a.id!==t.id||t.siteId!==siteId||t.repo!==repository||
     t.status!=='in_progress'||!Number.isSafeInteger(t.revision)||t.revision<1||
     !Array.isArray(t.targetUrls)||t.targetUrls.length!==1||t.targetUrls[0]!==target||
     !Array.isArray(t.history)||t.history.some((h:any)=>!object(h)||!nonempty(h.event)||!date(h.at)||Date.parse(h.at)>Date.parse(call.receivedAt))||
     hasRecordedSeoTaskRefusal(t)||t.gitOperationCheckpoint!==null||t.deliveryHandoff?.state!=='none'||
     t.recoveryRequired||t.completedAt!==null||t.resultCommitSha!==null||t.deploymentVerification?.status!=='pending'||
     t.deploymentVerification?.checkedAt!==null||t.deploymentVerification?.deployedCommitSha!==null||
     ['headSha','baseSha','prNumber','prUrl','branch','handedOffAt'].some(k=>t.deliveryHandoff?.[k]!==null)||
     !Array.isArray(t.acceptanceChecks)||!c||!nonempty(c.actor)||!nonempty(c.runId)||!date(c.claimedAt)||!date(c.expiresAt)||
     Date.parse(c.claimedAt)>Date.parse(call.receivedAt)||Date.parse(c.expiresAt)<=now)return null;
  if(call.kind==='get'){if(Object.keys(a).length!==1)return null;}
  else if(call.kind==='claim'){if(a.actor!==c.actor||a.runId!==c.runId||!Number.isSafeInteger(a.expectedRevision)||t.revision!==Number(a.expectedRevision)+1)return null;}
  else if(call.kind==='heartbeat'){if(a.runId!==c.runId||!Number.isSafeInteger(a.expectedRevision)||t.revision!==Number(a.expectedRevision)+1)return null;}
  else return null;
  return t;
}

function verifiedSource(digest:any,scope:any,target:string,origin:string,now:number):{row:SourceRow;visit:any}|null{
  if(!Array.isArray(scope.activeReviewQueue)||!Array.isArray(digest.editorialTriage?.queue)||!Array.isArray(digest.editorialTriage?.visits))return null;
  const key=canonicalKey(target),raw=digest.editorialTriage,routing=raw.queueRouting;
  if(!routing||!Array.isArray(routing.manualHoldKeys)||routing.manualHoldKeys.includes(key)||!Array.isArray(routing.heldScoreKeys)||(scope.status==='digest'&&routing.heldScoreKeys.includes(key)))return null;
  const rows=scope.activeReviewQueue.filter((q:any)=>q&&typeof q.url==='string'&&canonicalKey(q.url)===key);
  const rawRows=raw.queue.filter((q:any)=>q&&typeof q.url==='string'&&canonicalKey(q.url)===key);
  const visits=raw.visits.filter((v:any)=>v?.key===key);
  if(rows.length!==1||rawRows.length!==1||visits.length!==1)return null;
  const row=rows[0],q=rawRows[0],v=visits[0],policy=knownSamplePolicy(row.samplePolicyVersion),at=Date.parse(raw.capturedAt);
  if(policy===null||policy===CLEF_SAMPLE_POLICY_V3||row.url!==target||publicArticleUrl(target,origin)!==target||articleRoute(target)==='utility'||
     !hex(row.fullSha)||!hex(row.excerptSha)||!date(row.observedAt)||!risk(row.valueRisk)||row.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK||!risk(row.claimRisk)||
     !versionMarker(row.bodyExtractorVersion)||row.bodyExtractorVersion!==requiredPublicExtractorVersion(target)||
     !sameSource(q,row)||v.fullSha!==row.fullSha||v.excerptSha!==row.excerptSha||v.at!==row.observedAt||
     v.routingObservation?.inventorySeenAt!==raw.capturedAt||v.pendingScoreReason!==undefined||
     !Number.isFinite(at)||at>now||verifiedNativeReceiptPolicy(q,v,at)!==policy)return null;
  return {row,visit:v};
}

// Retain target-specific previously assessed real materials; these hashes are
// exclusion evidence only, never a new grade or a frozen release receipt.
function priorRecord(r:PriorRecord,identity:{siteId:string;repository:string;origin:string;target:string},now:number):boolean{
  if(!r||!nonempty(r.id)||r.siteId!==identity.siteId||r.repository!==identity.repository||r.url!==identity.target||
     !nonempty(r.taskId)||!nonempty(r.workerRun)||!nonempty(r.actor)||!date(r.checkedAt)||Date.parse(r.checkedAt)>now||
     !hex(r.fullSha)||!hex(r.excerptSha)||typeof r.body!=='string'||Buffer.byteLength(r.body)>2_000_000)return false;
  const policy=knownSamplePolicy(r.samplePolicyVersion);if(policy===null||policy===CLEF_SAMPLE_POLICY_V3)return false;
  const sample=r.basis==='rendered_html'?finalDraftSample(r.url,identity.origin,r.body,policy):r.basis==='source_text'?samplePlainBody(r.body,policy):null;
  if(!sample||sample.fullSha!==r.fullSha||sha(sample.excerpt)!==r.excerptSha)return false;
  const request=r.call?.args;
  // Exact protected invocation identity is separate from a normal score.
  // A genuine error is evidence of a stopped run, never a grade. Accept only
  // the observed explicit tool-error envelope and typed HTTP error status,
  // after the same full source/sample/hash/request/time checks as a score.
  if(!object(request)||request.nonSensitive!==true||Object.keys(request).length!==2||!Array.isArray(request.excerpts)||
     request.excerpts.length!==1||request.excerpts[0]!==sample.excerpt||r.call.receivedAt!==r.checkedAt||
     !object(r.call.result))return false;
  const error=r.call.result.structuredContent;
  if(r.call.result.isError===true)return object(error)&&Object.hasOwn(error,'status')&&typeof error.status==='number'&&Number.isSafeInteger(error.status)&&error.status>=400&&error.status<=599;
  const response=actual(r.call,now);
  return !!response&&isNativeRepairRubric(response)&&Array.isArray(response.results)&&response.results.length===1&&
    risk(response.results[0]?.valueRisk)&&risk(response.results[0]?.claimRisk);
}
// Only an exact genuine uncached native result can establish a completed miss
// or pass. Cached/uncertain/malformed results are never retry authorization.
function nativeOutcome(response:any):'pass'|'miss'|'unknown'{
  if(!response||!isNativeRepairRubric(response)||response.cached!==false||!Number.isSafeInteger(response.inputTokens)||response.inputTokens<=0||response.estimatedNeurons!==response.inputTokens*3455/1_000_000||Object.keys(response).length!==10||!['mode','model','advisoryOnly','cached','inputTokens','estimatedNeurons','check','rubricVersion','primaryRisk','results'].every(k=>Object.hasOwn(response,k))||!Array.isArray(response.results)||response.results.length!==1||!object(response.results[0])||Object.keys(response.results[0]).length!==2||!risk(response.results[0]?.valueRisk)||!risk(response.results[0]?.claimRisk))return 'unknown';
  return response.results[0].valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK?'pass':'miss';
}
const bookkeeping=new Set(['ready','worker_claimed','worker_claim_refreshed','allocation_classified','skipped_cooldown','cooldown_deferred']);
const targetEvents=new Set(['editorial_review_unmet','editorial_review_below_quality_target','draft_editorial_pass_pending_release','editorial_needs_rewrite_ready']);
type SeenAttempt={fullSha:string;excerptSha:string;request:unknown;response:unknown};
const completedAttempts=new Map<string,SeenAttempt[]>();
function historyHashes(history:PriorHistory,t:any,identity:{siteId:string;repository:string;origin:string;target:string},row:SourceRow,visit:any,now:number){
  if(!history||!equal(history.taskHistory,t.history)||!Array.isArray(history.records)||!Array.isArray(history.groups)||!Array.isArray(history.priorClaims)||!Array.isArray(history.currentRunRecordIds))return null;
  const records=new Map<string,PriorRecord>(),invocations=new Set<string>(),full=new Set<string>([row.fullSha!]),excerpt=new Set<string>([row.excerptSha]);
  for(const r of history.records){
    if(!priorRecord(r,identity,now)||records.has(r.id))return null;
    const invocation=JSON.stringify([r.checkedAt,r.call.args,r.call.result.structuredContent]);
    if(invocations.has(invocation))return null;
    invocations.add(invocation);records.set(r.id,r);full.add(r.fullSha);excerpt.add(r.excerptSha);
  }
  // Old visible retained observations/attempts supplement the actual private
  // execution journal; no assumption of a global all-time history.
  const legacy=visit.legacyV1,attempt=visit.lastNativeAttempt;
  if(legacy!==undefined){
    if(!object(legacy)||!hex(legacy.fullSha)||!hex(legacy.excerptSha)||!date(legacy.at)||!date(legacy.scoredAt)||Date.parse(legacy.scoredAt)>Date.parse(legacy.at)||Date.parse(legacy.at)>now||legacy.scoreRubricVersion!=='reader-value-v3'||!risk(legacy.valueRisk)||!risk(legacy.claimRisk))return null;
    full.add(legacy.fullSha);excerpt.add(legacy.excerptSha);
  }
  if(attempt!==undefined){
    if(!object(attempt)||!hex(attempt.fullSha)||!hex(attempt.excerptSha)||!date(attempt.at)||Date.parse(attempt.at)>now||attempt.samplePolicyVersion!==CLEF_SAMPLE_POLICY_V2||!['uncertain','cached_unknown'].includes(String(attempt.outcome)))return null;
    full.add(attempt.fullSha);excerpt.add(attempt.excerptSha);
  }
  const groups=new Map<number,readonly string[]>(),grouped=new Set<string>();
  for(const g of history.groups){
    if(!g||!Number.isSafeInteger(g.eventIndex)||g.eventIndex<0||g.eventIndex>=t.history.length||groups.has(g.eventIndex)||
       !equal(g.event,t.history[g.eventIndex])||!Array.isArray(g.recordIds)||!g.recordIds.length||new Set(g.recordIds).size!==g.recordIds.length)return null;
    const event=t.history[g.eventIndex];
    if(!targetEvents.has(event.event))return null;
    for(const id of g.recordIds){const r=records.get(id);if(!r||grouped.has(id)||r.taskId!==t.id||r.actor!==event.actor||Date.parse(r.checkedAt)>Date.parse(event.at))return null;grouped.add(id);}
    groups.set(g.eventIndex,g.recordIds);
  }
  // A previous lease must have an independently retained record group before
  // the next claim. Unknown events and unresolved prior attempts are held;
  // free-form history detail alone cannot prove a complete set.
  const claimIndexes=t.history.flatMap((ev:any,i:number)=>['worker_claimed','worker_reclaimed'].includes(ev.event)?[i]:[]);
  const lastClaim=claimIndexes.at(-1);if(lastClaim===undefined||history.priorClaims.length!==claimIndexes.length-1)return null;
  const priorClaims=new Map<number,any>(),runs=new Set<string>();
  for(const p of history.priorClaims){
    if(!p||!claimIndexes.includes(p.eventIndex)||p.eventIndex===lastClaim||priorClaims.has(p.eventIndex)||p.call?.kind!=='claim'||!date(p.call.receivedAt))return null;
    // Evaluate the actual old claim as of its own receipt time, not today's lease.
    const old=readAssignment(p.call,Date.parse(p.call.receivedAt),identity.siteId,identity.repository,identity.target);
    const event=t.history[p.eventIndex],next=t.history[claimIndexes[claimIndexes.indexOf(p.eventIndex)+1]];
    if(!old||old.id!==t.id||old.revision>=t.revision||!equal(old.history,t.history.slice(0,p.eventIndex+1))||
       old.executionClaim.actor!==event.actor||Date.parse(old.executionClaim.claimedAt)!==Date.parse(event.at)||
       Date.parse(p.call.receivedAt)>Date.parse(next.at)||runs.has(old.executionClaim.runId))return null;
    priorClaims.set(p.eventIndex,old.executionClaim);runs.add(old.executionClaim.runId);
  }
  if(runs.has(t.executionClaim.runId))return null;
  let claimIndex=-1,coveredAfterClaim=false,lease:any=null,lastReviewAt=-Infinity,previousAt=-Infinity;
  for(let i=0;i<t.history.length;i++){
    const ev=t.history[i],at=Date.parse(ev.at);
    if(at<previousAt)return null;previousAt=at;
    if(ev.event==='worker_claimed'||ev.event==='worker_reclaimed'){
      if(claimIndex>=0&&!coveredAfterClaim)return null;
      claimIndex=i;coveredAfterClaim=false;lastReviewAt=-Infinity;
      if(ev.event==='worker_reclaimed'&&i===0)return null;
      lease=i===lastClaim?t.executionClaim:priorClaims.get(i);
      if(!lease||lease.actor!==ev.actor||Date.parse(lease.claimedAt)!==at)return null;
    }else if(targetEvents.has(ev.event)){
      const ids=groups.get(i);if(!lease||!ids||ev.actor!==lease.actor)return null;
      for(const id of ids){const r=records.get(id)!,checked=Date.parse(r.checkedAt);
        if(r.workerRun!==lease.runId||r.actor!==lease.actor||checked<Date.parse(lease.claimedAt)||
           checked>Math.min(at,Date.parse(lease.expiresAt))||checked<=lastReviewAt)return null;}
      lastReviewAt=at;coveredAfterClaim=true;
    }else if(!bookkeeping.has(ev.event))return null;
  }
  if(claimIndex!==lastClaim)return null;
  for(const r of records.values())if(r.taskId===t.id&&r.workerRun!==t.executionClaim.runId&&!grouped.has(r.id))return null;
  const current=[...records.values()].filter(r=>r.workerRun===t.executionClaim.runId);
  // The current target's entire known same-run record journal is the durable
  // exclusion/terminal proof. A prior different task in the same run cannot be
  // adopted as the current assignment; ambiguous history is not retry authority.
  if(current.some(r=>r.taskId!==t.id))return null;
  if(current.some(r=>r.actor!==t.executionClaim.actor||Date.parse(r.checkedAt)<Date.parse(t.executionClaim.claimedAt)||Date.parse(r.checkedAt)>Date.parse(t.executionClaim.expiresAt)))return null;
  const currentIds=current.map(r=>r.id).sort();
  if(!equal([...history.currentRunRecordIds].sort(),currentIds)||new Set(history.currentRunRecordIds).size!==history.currentRunRecordIds.length)return null;
  const key=JSON.stringify([t.siteId,identity.repository,t.executionClaim.runId,identity.target]);
  for(const attempt of completedAttempts.get(key)??[]){
    if(!current.some(r=>r.fullSha===attempt.fullSha&&r.excerptSha===attempt.excerptSha&&equal(r.call.args,attempt.request)&&equal(r.call.result.structuredContent,attempt.response)))return null;
  }
  const outcomes=current.map(r=>nativeOutcome(actual(r.call,now)));
  // A persisted unresolved pass event on this still-active same task is not
  // restart permission either, even if it predates the current lease.
  const outcome=outcomes.includes('unknown')?'stop':outcomes.includes('pass')||t.history.some((e:any)=>e.event==='draft_editorial_pass_pending_release')?'pass':'continue';
  return {full:[...full],excerpt:[...excerpt],key,outcome};
}

type Session=Readonly<{readonly kind:'dot_editorial_v2_session'}>;
type SessionValue={context:TrustedDraftPolicyContext;proposal:any;sample:any;binding:Assignment;historyKey:string;startedAt:number;consumed:boolean};
const sessions=new WeakMap<Session,SessionValue>(),pendingTargets=new Set<string>(),pendingRuns=new Set<string>(),stoppedRuns=new Set<string>(),passedTargets=new Set<string>();
const prepared=new Map<string,{full:Set<string>;excerpt:Set<string>}>();
// The already authenticated coordinator's run ID is the stop domain across targets and sites.
const runKey=(b:Assignment)=>b.version.workerRun;
export function beginDotDraftReview(e:ExistingDotDraftEvidence){
  const now=Date.now(),d=actual(e?.digest,now),o=actual(e?.optimization,now),sf=actual(e?.sourceFile,now);
  if(!d||!o||!sf)return fail('actual_connector_evidence_unavailable');
  if(e.nonSensitive!==true||e.publicationIntended!==true||Object.hasOwn(e,'candidateSamplePolicyVersion')||Object.hasOwn(e,'policy'))return fail('publication_or_policy_unverified');
  const optSite=o.site,siteId=d.siteId,repository=d.repository,productionUrl=d.productionUrl,scope=d.editorialWorklist;
  const actualContext=scope?.editorialSamplePolicyContext;
  if(!nonempty(siteId)||!nonempty(repository)||typeof productionUrl!=='string'||e.digest.args.siteId!==siteId||e.digest.args.editorialWorklist!==true||
     Object.keys(e.digest.args).length!==2||!optSite||optSite.id!==siteId||optSite.repository!==repository||optSite.productionUrl!==productionUrl||optSite.status!=='active')return fail('site_identity_unverified');
  // The only runtime selector: reviewed code-owned configuration (empty
  // in this release). The actual scoped server context must also exist.
  const cohort=editorialSampleCohort({id:siteId,repository,productionUrl},now);
  if(!cohort||cohort.phase!=='public_and_worker'||!actualContext)return fail('worker_cohort_not_admitted');
  const raw=d.editorialTriage,coverage=scope.scopedRepairQueue?.evidenceCoverage;
  if(!raw||!['digest','site_tasks_verified'].includes(scope.status)||scope.scopedRepairQueue?.capturedAt!==raw.capturedAt||
    coverage?.inventoryComplete!==true||coverage.heldLookupComplete!==true||coverage.releaseLookupComplete!==true||
    (scope.status==='site_tasks_verified'&&(scope.sourceCapturedAt!==raw.capturedAt||!date(scope.taskReadTime)||Date.parse(scope.taskReadTime)>Date.parse(e.digest.receivedAt))))return fail('scope_incomplete');
  const expectedContext=admittedEditorialSamplePolicyContext(cohort,raw,actualContext.admission,scope,true,canonicalKey,(u,origin)=>publicArticleUrl(u,origin)===u&&articleRoute(u)!=='utility',now);
  if(!expectedContext||!equal(actualContext,expectedContext))return fail('worker_capacity_or_admission_unverified');
  const target=e.publicArtifact?.url,origin=cohort.origin;
  if(!nonempty(target)||publicArticleUrl(target,origin)!==target||e.optimization.args.siteId!==siteId||
     !targetEqual(e.optimization.args.targetUrl,target,origin)||!targetEqual(o.targetUrl,target,origin)||
     o.changeAllowed!==true||o.activeOptimization!==null||o.cooldownUntil!==null)return fail('optimization_unverified');
  const source=verifiedSource(d,scope,target,origin,now);if(!source)return fail('active_source_unverified');
  const t=readAssignment(e.task,now,siteId,repository,target);
  if(!t||!e.worker||e.worker.actor!==t.executionClaim.actor||e.worker.runId!==t.executionClaim.runId||Date.parse(t.executionClaim.claimedAt)<Date.parse(cohort.cutoverAt)||
     Date.parse(e.digest.receivedAt)>Date.parse(t.executionClaim.claimedAt)||Date.parse(e.optimization.receivedAt)>Date.parse(t.executionClaim.claimedAt))return fail('current_assignment_unverified');
  if(e.task.kind!=='claim'){
    const proof=e.currentClaim;
    if(proof?.kind!=='claim'||!date(proof.receivedAt)||Date.parse(proof.receivedAt)>Date.parse(e.task.receivedAt))return fail('own_claim_unverified');
    const original=readAssignment(proof,Date.parse(proof.receivedAt),siteId,repository,target);
    if(!original||original.id!==t.id||original.revision>t.revision||
       original.executionClaim.actor!==t.executionClaim.actor||original.executionClaim.runId!==t.executionClaim.runId||
       original.executionClaim.claimedAt!==t.executionClaim.claimedAt||
       Date.parse(original.executionClaim.expiresAt)>Date.parse(t.executionClaim.expiresAt)||
       !equal(original.history,t.history.slice(0,original.history.length)))return fail('own_claim_unverified');
  }
  const rp=e.renderProof,publicArtifact=e.publicArtifact,sourceArgs=e.sourceFile.args;
  if(!rp||rp.repository!==repository||!nonempty(rp.sourcePath)||!/^([a-f0-9]{40})$/.test(rp.baseCommit)||
     sourceArgs.repository_full_name!==repository||sourceArgs.path!==rp.sourcePath||sourceArgs.ref!==rp.baseCommit||
     typeof sf.content!=='string'||sf.encoding!=='utf-8'||sf.git_lfs_pointer===true||typeof sf.sha!=='string'||blob(sf.content)!==sf.sha||rp.original.sourceBlob!==sf.sha||
     typeof e.candidateSource!=='string'||typeof e.candidateHtml!=='string'||sha(e.candidateSource)!==rp.candidate.sourceSha||
     sha(e.candidateHtml)!==rp.candidate.renderedHtmlSha||publicArtifact.status!==200||
     typeof publicArtifact.type!=='string'||!/^text\/html(?:;|$)/i.test(publicArtifact.type)||
     (publicArtifact.xRobots!==null&&(!nonempty(publicArtifact.xRobots)||/noindex/i.test(publicArtifact.xRobots)))||
     typeof publicArtifact.rawHtml!=='string'||sha(publicArtifact.rawHtml)!==publicArtifact.rawSha||
     rp.sourcePublicRawSha!==publicArtifact.rawSha)return fail('immutable_render_proof_unverified');
  try{verifyGeneratedPage(publicArtifact.rawHtml,target,[]);verifyGeneratedPage(e.candidateHtml,target,[]);}catch{return fail('canonical_unverified');}
  const sourcePolicy=knownSamplePolicy(source.row.samplePolicyVersion)!;
  const actualSource=finalDraftSample(target,origin,publicArtifact.rawHtml,sourcePolicy);
  const candidate=finalDraftSample(target,origin,e.candidateHtml,CLEF_SAMPLE_POLICY_V2);
  if(!actualSource||actualSource.fullSha!==source.row.fullSha||actualSource.excerptSha!==source.row.excerptSha||
     rp.original.fullSha!==actualSource.fullSha||!candidate||candidate.fullSha!==rp.candidate.fullSha)return fail('source_or_candidate_body_unverified');
  const identity={siteId,repository,origin,target},prior=historyHashes(e.history,t,identity,source.row,source.visit,now);
  if(!prior)return fail('prior_history_unproven');
  if(prior.outcome==='stop'){stoppedRuns.add(t.executionClaim.runId);return fail('native_run_stopped');}
  if(prior.outcome==='pass'){passedTargets.add(prior.key);return fail('target_pass_pending_release');}
  if(prior.full.includes(candidate.fullSha)||prior.excerpt.includes(candidate.excerptSha))return fail('previously_assessed_body_or_excerpt');
  if(passedTargets.has(prior.key))return fail('target_pass_pending_release');
  if(pendingTargets.has(prior.key))return fail('attempt_already_prepared');
  const fingerprints=prepared.get(prior.key);
  if(fingerprints?.full.has(candidate.fullSha)||fingerprints?.excerpt.has(candidate.excerptSha))return fail('previously_assessed_body_or_excerpt');
  const version={siteId,taskId:t.id,canonicalUrl:target,origin,revision:rp.candidate.sourceSha,workerRun:t.executionClaim.runId};
  const binding:Assignment={version,repository,currentTask:structuredClone(t),expectedTaskRevision:t.revision,workerActor:t.executionClaim.actor,basis:'rendered_html',
    candidateArtifactSha:rp.candidate.renderedHtmlSha,sourceRevision:sf.sha};
  if(stoppedRuns.has(runKey(binding)))return fail('native_run_stopped');
  if(pendingRuns.has(runKey(binding)))return fail('native_run_pending');
  const sourceProof={observedAt:source.row.observedAt,excerptSha:source.row.excerptSha,sourceFullSha:source.row.fullSha!,sourceSamplePolicyVersion:sourcePolicy,sourceRevision:sf.sha,
    ...(source.row.bodyExtractorVersion!==undefined?{bodyExtractorVersion:source.row.bodyExtractorVersion}:{})};
  const evidence={binding,sourceRow:structuredClone(source.row),priorAssessmentComplete:true as const,assessedExcerptShas:prior.excerpt,assessedFullShas:prior.full};
  const context:TrustedDraftPolicyContext={candidatePolicy:CLEF_SAMPLE_POLICY_V2,siteId,cutoverAt:cohort.cutoverAt,byUrl:new Map([[target,evidence]])};
  const proposal={version,source:sourceProof,basis:'rendered_html',finalHtml:e.candidateHtml,nonSensitive:true,currentTask:structuredClone(binding.currentTask),
    expectedTaskRevision:binding.expectedTaskRevision,workerActor:binding.workerActor,candidateSamplePolicyVersion:CLEF_SAMPLE_POLICY_V2};
  const sample:any=runDraftWorklist('sample',proposal,context);
  if(!sample?.request||sample.fullSha!==candidate.fullSha||sample.excerptSha!==candidate.excerptSha||!equal(sample.request,{nonSensitive:true,excerpts:[candidate.excerpt]}))return fail('official_sample_unverified');
  const session:Session=Object.freeze({kind:'dot_editorial_v2_session'});
  sessions.set(session,{context,proposal,sample:structuredClone(sample),binding,historyKey:prior.key,startedAt:now,consumed:false});
  pendingTargets.add(prior.key);pendingRuns.add(runKey(binding));
  const priorPrepared=fingerprints??{full:new Set<string>(),excerpt:new Set<string>()};
  priorPrepared.full.add(candidate.fullSha);priorPrepared.excerpt.add(candidate.excerptSha);prepared.set(prior.key,priorPrepared);
  return {state:'sample_ready' as const,session,sample:structuredClone(sample)};
}

// Call only after the existing authorized worker receives the actual native
// connector result. This does not itself invoke a model or publish anything.
export function finishDotDraftReview(session:Session,call:ActualCall){
  const s=sessions.get(session);
  if(!s||s.consumed)return fail('unknown_or_consumed_session');
  s.consumed=true;pendingTargets.delete(s.historyKey);pendingRuns.delete(runKey(s.binding));
  if(stoppedRuns.has(runKey(s.binding)))return fail('native_run_stopped');
  const stop=(reason:string)=>{stoppedRuns.add(runKey(s.binding));return fail(reason);};
  const now=Date.now(),response=actual(call,now),t=s.binding.currentTask as any,c=t.executionClaim;
  if(!equal(call?.args,s.sample.request)||!date(call?.receivedAt)||Date.parse(call.receivedAt)<s.startedAt||Date.parse(call.receivedAt)>Date.parse(c.expiresAt)||Date.parse(c.expiresAt)<=now)return stop('native_invocation_unverified');
  const seen=completedAttempts.get(s.historyKey)??[];
  seen.push({fullSha:s.sample.fullSha,excerptSha:s.sample.excerptSha,request:structuredClone(call.args),response:structuredClone(call.result?.structuredContent)});
  completedAttempts.set(s.historyKey,seen);
  if(!response)return stop('native_result_unavailable');
  const source=s.proposal.source,version=s.binding.version;
  const assignment={actor:c.actor,claimedAt:c.claimedAt,expiresAt:c.expiresAt,taskRevision:s.binding.expectedTaskRevision};
  const native={version:structuredClone(version),repository:s.binding.repository,candidateArtifactSha:s.binding.candidateArtifactSha,sourceRevision:s.binding.sourceRevision,
    sourceFullSha:source.sourceFullSha,sourceExcerptSha:source.excerptSha,sourceSamplePolicyVersion:source.sourceSamplePolicyVersion,
    fullSha:s.sample.fullSha,excerptSha:s.sample.excerptSha,checkedAt:call.receivedAt,assignment,
    request:structuredClone(call.args) as {nonSensitive:boolean;excerpts:string[]},response:structuredClone(response)};
  const evidence=s.context.byUrl.get(version.canonicalUrl)!;
  const recordContext:TrustedDraftPolicyContext={...s.context,byUrl:new Map([[version.canonicalUrl,{...evidence,native}]])};
  const result:any=runDraftWorklist('record',{...s.proposal,request:native.request,response:native.response},recordContext);
  if(result.state!=='editorial_pass_pending_release'){
    // A completed, uncached, strictly metered native below-target result is
    // the only non-pass that may proceed to another genuinely new draft.
    if(nativeOutcome(response)!=='miss')stoppedRuns.add(runKey(s.binding));
    return result;
  }
  // A genuine native pass is terminal for this target/run even if a later
  // dispatch predicate or publication step is pending. Never score it again.
  passedTargets.add(s.historyKey);
  const saved={review:result.review,request:native.request,response:native.response,checkedAt:native.checkedAt,assignment:native.assignment,
    sourceFullSha:native.sourceFullSha,sourceRevision:native.sourceRevision,repository:native.repository,candidateArtifactSha:native.candidateArtifactSha};
  const dispatchContext:TrustedDraftPolicyContext={...s.context,byUrl:new Map([[version.canonicalUrl,{...evidence,
    assessedExcerptShas:[...evidence.assessedExcerptShas,s.sample.excerptSha],assessedFullShas:[...evidence.assessedFullShas,s.sample.fullSha],saved}]])};
  const dispatch=runDraftWorklist('dispatch',{siteId:version.siteId,active:[evidence.sourceRow],current:[{...s.proposal,state:'awaiting_release',review:result.review}]},dispatchContext);
  if((dispatch as any)?.counts?.passedAwaitingRelease!==1)return {state:'needs_rewrite_or_review' as const,reason:'verified_dispatch_unavailable',review:result.review,saved};
  return {state:'editorial_pass_pending_release' as const,review:result.review,dispatch,saved};
}
