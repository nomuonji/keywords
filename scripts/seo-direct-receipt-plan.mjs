// Offline argument builder for fresh direct batches. No API, credentials, writes or retries.
import { validateDirectDraftRevision, directDraftRevisionPrNumber, validateDirectDraftCompletion } from '../packages/commands/src/seo-direct-draft-revision.js';
// It consumes the current worker's ordinary readbacks. The server remains authoritative.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {hasRecordedSeoTaskRefusal} from '../packages/commands/src/seo-task-refusal.ts';
import {centralCheckpointAdmissionError} from '../packages/commands/src/seo-handoff-admission.ts';
const mark='Direct-Repo-Batch: v1\n', startTag=mark+'Fresh direct receipt plan: v1\n';
const full=s=>typeof s==='string' && /^[0-9a-f]{40}$/.test(s);
const insist=(condition,field)=>{if(!condition)throw Error('Do not submit: '+field)};
const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
const equalScope=(a,b)=>same([...a].sort(),[...b].sort());
const requiredNote=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=1800;
// Stable ownership/write/handoff events in the existing Task/controller contracts.
// Ordinary planner, editorial or preflight-only history is not a started write.
const priorDeliveryEvents=new Set([
  'worker_claimed','worker_claim_refreshed','worker_reclaimed','worker_reclaimed_checkpoint_review_required',
  'git_operation_started','git_checkpoint_started','git_checkpoint_handoff_intent',
  'git_started','git_handoff_intent','git_operation_handoff_intent',
  'delivery_push_pending','delivery_branch_push_pending','delivery_handoff_ready',
  'delivery_push_reconciled','delivery_pr_opened','delivery_merged',
  'direct_repository_batch_pr_open','direct_repository_batch_merged'
]);
const invalidGitPath=p=>p.startsWith('/')||p.includes('\\')||p.includes('\0')||
  p.split('/').some(part=>!part||part==='.'||part==='..');
// Diagnosis only, for NEW intake before claim or article/build work. It cannot
// authorize a lane, create claim/checkpoint args, or repair a denied operation.
export function preflightFreshDelivery({task:t,observed:o}) {
  const blocked=reason=>({status:'blocked',reason});
  if(!t||!o||o.authorizedRunnerObserved!==true||o.noPriorDenialOrUncertainWrite!==true)
    return blocked('actual authorized runner and no prior denial/uncertain write must be observed');
  if(!['ready','issued'].includes(t.status)||t.executionClaim!==null||t.deliveryHandoff?.state!=='none'||
      t.gitOperationCheckpoint!==null||t.recoveryRequired||!Array.isArray(t.history)||t.history.some(e=>typeof e?.event!=='string'||!e.event.trim())||
      hasRecordedSeoTaskRefusal(t)||t.history.some(e=>priorDeliveryEvents.has(e.event)||/refus|denied|safety_write_rejected|authorization_denied/i.test(e.event)))
    return blocked('not fresh intake: preserve and reconcile existing owner, checkpoint, handoff or refusal');
  if(!/^[a-zA-Z0-9_-]{1,100}$/.test(t.id??'')||!Number.isSafeInteger(t.revision)||t.revision<=0||
      typeof t.repo!=='string'||!t.repo.includes('/'))return blocked('observed task identity/revision required');
  if(!['direct','central'].includes(o.lane)||!['prepared','verified_branch'].includes(o.transport)||
      typeof o.actualActor!=='string'||o.actualActor.trim()!==o.actualActor||!o.actualActor||o.actualActor.length>120||!full(o.baseSha)||
      !Array.isArray(o.paths)||o.paths.length<1||o.paths.length>50||new Set(o.paths).size!==o.paths.length||
      !o.paths.every(p=>typeof p==='string'&&p.trim()===p&&p.length>=1&&p.length<=240))
    return blocked('selected lane/transport, actual actor, observed base and exact paths required');
  if(o.paths.some(invalidGitPath))return blocked('Unsafe changed path: relative Git path required');
  if(o.ownershipScopeInspected!==true||!Array.isArray(o.knownOwnedPaths)||
      !o.knownOwnedPaths.every(p=>typeof p==='string'&&p.length>0&&!invalidGitPath(p)))
    return blocked('existing owner/PR and shared source scope inspection required; unknown is not unowned');
  if(o.paths.some(path=>o.knownOwnedPaths.includes(path)))
    return blocked('known conflicting source path: preserve existing owner and reconcile normally');
  if(o.selectedLaneCapabilitiesObserved!==true||o.requiredValidationPlanObserved!==true)
    return blocked('selected lane capabilities and required validation plan not established');
  if(o.lane==='central'){
    // This exact existing server validator is intentionally reused, not relaxed.
    // Passing an actor label is NOT trusted authorization. Do not change the
    // actual actor or lane to obtain an admission result after a denial.
    const error=centralCheckpointAdmissionError({phase:'started',baseSha:o.baseSha,headSha:null,
      paths:o.paths,detail:'offline central preflight only'},o.actualActor);
    if(error)return blocked(error);
  } else if(t.repo==='nomuonji/moteru-lab'){
    return blocked('site-specific direct lane restriction');
  }
  return {status:'shape_preflight_ok',lane:o.lane,note:'Not authorization. Claim and actual checks/readbacks remain required in the selected existing lane.'};
}


// Advisory intake grouping before creating ANY Task. Existing Tasks, receipts,
// claims and scores are not inputs and cannot be re-scoped by this function.
// The worker supplies observed source/acceptance boundaries from its own
// already-read inventory, main and ownership information.
const groupingBlocked=reason=>({status:'blocked',reason});
const exactGroupingObject=(v,keys)=>v&&typeof v==='object'&&
  (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)&&
  Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function planFreshIntakeGroupsFromCli(input) {
  if(!exactGroupingObject(input,['stage','observed'])||input.stage!=='plan_groups')
    return groupingBlocked('grouping CLI requires only stage and observed');
  return planFreshIntakeGroups({observed:input.observed});
}
export function planFreshIntakeGroups(input) {
  const blocked=groupingBlocked,exact=exactGroupingObject;
  if(!exact(input,['observed']))return blocked('grouping helper requires only observed');
  const o=input.observed;
  const pathOK=p=>typeof p==='string'&&p.trim()===p&&p.length>0&&p.length<=240&&!invalidGitPath(p);
  const listOK=(xs,valid,max)=>Array.isArray(xs)&&xs.length<=max&&Array.from(xs).every(valid)&&new Set(xs).size===xs.length;
  const urlKey=s=>{
    try{const u=new URL(s);if(typeof s!=='string'||u.href!==s||u.protocol!=='https:'||u.origin!==o.origin||u.username||u.password||u.hash||u.search||/[?#]/.test(s)||u.pathname==='/'||u.pathname.startsWith('//')||u.hostname.endsWith('.'))return null;
      if(/%(?![0-9a-fA-F]{2})|%(?:2f|5c|25)/i.test(u.pathname))return null;
      // Conflict key only: preserve the actual supplied target URL in output.
      const path=u.pathname.replace(/%([0-9a-fA-F]{2})/g,(_,hex)=>{
        const c=String.fromCharCode(parseInt(hex,16));
        return /^[A-Za-z0-9._~-]$/.test(c)?c:'%'+hex.toUpperCase();
      });
      return u.origin+path.replace(/\/+$/,'');}catch{return null;}
  };
  const keys=['siteId','repository','origin','baseSha','ownershipScopeInspected','currentInventoryObserved','knownOwnedPaths','knownOwnedUrls','candidates'];
  if(!exact(o,keys)||typeof o.siteId!=='string'||!/^[-A-Za-z0-9_]{1,100}$/.test(o.siteId)||typeof o.repository!=='string'||!/^[-A-Za-z0-9_.]+\/[-A-Za-z0-9_.]+$/.test(o.repository)||
      o.repository.split('/').some(p=>p==='.'||p==='..')||!full(o.baseSha)||
      o.ownershipScopeInspected!==true||o.currentInventoryObserved!==true)return blocked('actual current inventory, base and complete ownership scope required');
  try{const u=new URL(o.origin);if(u.protocol!=='https:'||u.origin!==o.origin||u.host!==u.hostname||u.hostname.endsWith('.'))return blocked('exact HTTPS site origin required');}catch{return blocked('exact HTTPS site origin required');}
  if(!listOK(o.knownOwnedPaths,pathOK,1000)||!listOK(o.knownOwnedUrls,u=>!!urlKey(u),1000)||
      !Array.isArray(o.candidates)||o.candidates.length<1||o.candidates.length>20)return blocked('bounded known owner paths/URLs and fresh candidate list required');
  const ownedUrls=new Set(o.knownOwnedUrls.map(urlKey)),ownedPaths=new Set(o.knownOwnedPaths),seen=new Set();
  const parts=[],candidatePaths=new Set();
  const pathConflict=(a,b)=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/');
  for(const c of o.candidates){
    if(!exact(c,['url','paths','boundary','compatibility','planning','freshNoPriorDenial','scopeConfirmed'])||!urlKey(c.url)||seen.has(urlKey(c.url))||
        !listOK(c.paths,pathOK,50)||!c.paths.length||typeof c.boundary!=='string'||!/^[-A-Za-z0-9_./]{1,120}$/.test(c.boundary)||typeof c.compatibility!=='string'||!/^[-A-Za-z0-9_./]{1,120}$/.test(c.compatibility)||
        !['ordinary','isolated','defer'].includes(c.planning)||c.scopeConfirmed!==true||typeof c.freshNoPriorDenial!=='boolean')
      return blocked('ambiguous candidate identity, dependency or source scope; do not invent independence');
    seen.add(urlKey(c.url));
    // A Git path cannot be both a file and an ancestor of another file.
    // Exact shared files remain valid and are connected below.
    for(const path of c.paths){
      if([...candidatePaths].some(p=>p!==path&&pathConflict(path,p)))
        return blocked('candidate Git file/directory path conflict');
      candidatePaths.add(path);
    }
    // Connected components are indivisible, even if their targets have
    // separate URLs. An explicit acceptance/rollback dependency or any shared
    // source path joins them. No row-level exception is inferred.
    const touching=parts.filter(p=>p.some(x=>x.boundary===c.boundary||x.paths.some(path=>c.paths.includes(path))));
    const union=[...touching.flat(),c];
    for(const p of touching)parts.splice(parts.indexOf(p),1);
    parts.push(union);
  }
  const groups=[],held=[],ordinary=[];
  const pathsOf=rows=>[...new Set(rows.flatMap(c=>c.paths))].sort();
  const entry=(rows,planning)=>({planning,targetUrls:rows.map(c=>c.url),paths:pathsOf(rows)});
  for(const rows of parts){
    const reason=rows.some(c=>!c.freshNoPriorDenial)?'not_fresh_or_prior_denial':
      rows.some(c=>ownedUrls.has(urlKey(c.url))||c.paths.some(p=>[...ownedPaths].some(owned=>pathConflict(p,owned))))?'owned_scope':
      rows.some(c=>c.planning==='defer')?'editorial_preparation_incomplete':
      rows.length>20||pathsOf(rows).length>50?'scope_exceeds_existing_contract':null;
    if(reason){held.push({...entry(rows,'held'),reason});continue;}
    if(rows.some(c=>c.planning==='isolated')||new Set(rows.map(c=>c.compatibility)).size!==1)groups.push(entry(rows,'isolated'));
    else ordinary.push(rows);
  }
  // Keep a coherent component together; otherwise use small groups so an
  // unusually hard editorial decision cannot delay an unrelated larger wave.
  // This is a scheduling suggestion, not a prediction of a Clef result.
  const packed=[],buckets=new Map();
  for(const rows of ordinary){
    const label=rows[0].compatibility;
    if(!buckets.has(label))buckets.set(label,[]);
    buckets.get(label).push(rows);
  }
  for(const bucket of buckets.values()){
    let pending=[];
    for(const rows of bucket){
      if(pending.length&&(pending.length+rows.length>4||pathsOf([...pending,...rows]).length>50)){
        packed.push(entry(pending,'ordinary'));pending=[];
      }
      pending.push(...rows);
      if(pending.length>=4){packed.push(entry(pending,'ordinary'));pending=[];}
    }
    if(pending.length)packed.push(entry(pending,'ordinary'));
  }
  return {status:'proposal_only',siteId:o.siteId,repository:o.repository,baseSha:o.baseSha,
    groups:[...packed,...groups],held,
    note:'Create/claim only one fresh independent group at a time after normal current-scope preflight. Never split or reassign an existing Task, reuse a receipt, or infer authorization.'};
}

// "observed" is attested by the executing worker from external readbacks, not derived by this helper.
export function prepareDirectReceipt(input) {
  const {task:t,observed:o}=input;
  insist(t && o && o.authorizedFreshDirectTask===true && o.noPriorDenialOrUncertainWrite===true,'fresh authorized scope; stop after any denial/uncertain result');
  return prepareDirectReceiptStages(input,startTag);
}
function prepareDirectReceiptStages({task:t,claimRunId,stage,observed:o,now=new Date().toISOString()},tag,verifiedCurioBase) {
  insist(t.status==='in_progress' && t.deliveryHandoff?.state==='none' && !t.recoveryRequired &&
    t.gitOperationCheckpointRequired===true && t.repo!=='nomuonji/moteru-lab' && !hasRecordedSeoTaskRefusal(t) &&
    !(t.history??[]).some(e=>/refus|denied|safety_write_rejected|authorization_denied/i.test(e.event)),'state, ownership, hold or refusal');
  insist(t.executionClaim?.runId===claimRunId && typeof claimRunId==='string' && claimRunId.length>=8 && t.executionClaim.actor &&
    Number.isFinite(Date.parse(now)) && Date.parse(t.executionClaim.expiresAt)>Date.parse(now),'current, unexpired claim');
  insist(/^[a-zA-Z0-9_-]{1,100}$/.test(t.id) && Number.isSafeInteger(t.revision)&&t.revision>0,'identity and current revision');
  insist(requiredNote(o.note),'concise verified evidence summary');
  const args={id:t.id,expectedRevision:t.revision,claimRunId};
  const prev=t.gitOperationCheckpoint;
  const body=tag+o.note;
  for(const key of ['status','deliveryHandoff','gitOperationCheckpoint','appendHistory','runId','claimRunId','resultCommitSha','expectedRevision'])
    insist(!(key in o),'observations cannot override '+key);
  const cp=(phase,head)=>({...prev,phase,headSha:head,detail:body,updatedAt:now,paths:[...prev.paths]});
  if(stage==='started'){
    insist(!prev && full(o.baseSha) && Array.isArray(o.paths)&&o.paths.length>=1&&o.paths.length<=50&&
      new Set(o.paths).size===o.paths.length &&o.paths.every(p=>typeof p==='string'&&p.trim()===p&&p.length>=1&&p.length<=240)&&
      ['prepared','verified_branch'].includes(o.transport),'fresh task, base, bounded exact paths and preselected transport');
    return {...args,gitOperationCheckpoint:{phase:'started',runId:claimRunId,transport:o.transport,branch:'seo/'+t.id,
      baseSha:o.baseSha,headSha:null,paths:[...o.paths],detail:body,updatedAt:now}};
  }
  insist(prev && prev.detail.startsWith(tag) && prev.runId===claimRunId&&prev.branch==='seo/'+t.id&&full(prev.baseSha),'saved fresh same-run checkpoint: no adoption of an older task');
  insist(o.transport===undefined && o.paths===undefined && o.branch===undefined && o.baseSha===undefined,'do not override saved transport, paths, branch or base');
  if(stage==='handoff_intent'){
    insist(prev.phase==='started' && prev.headSha===null && full(o.verifiedHeadSha) && o.verifiedHeadSha!==prev.baseSha &&
      o.verifiedParentSha===prev.baseSha && Array.isArray(o.verifiedChangedPaths)&&
      equalScope(o.verifiedChangedPaths,prev.paths) && o.verifiedCompleteTreeAndBlobs===true,'started checkpoint and exact verified commit/parent/path/tree/blob readbacks');
    return {...args,gitOperationCheckpoint:cp('handoff_intent',o.verifiedHeadSha)};
  }
  insist(stage==='handed_off'&&prev.phase==='handoff_intent'&&full(prev.headSha),'saved intent required; no bare completion');
  const p=o.pr, n=p?.number,canonical='https://github.com/'+t.repo+'/pull/'+n;
  const revisedPr=directDraftRevisionPrNumber(t);
  insist(revisedPr===undefined||revisedPr===n,'revision must merge the originally verified draft PR');
  insist(p?.merged===true && p.state==='closed' && Number.isSafeInteger(n)&&n>0 && p.html_url===canonical &&
    p.head?.sha===prev.headSha&&p.head.ref===prev.branch&&p.head.repo?.full_name===t.repo&&
    p.base?.repo?.full_name===t.repo&&p.base.ref===o.verifiedDefaultBranch&&o.verifiedDefaultBranch &&
    full(p.merge_commit_sha)&&typeof p.merged_at==='string'&&Number.isFinite(Date.parse(p.merged_at))&&Date.parse(p.merged_at)<=Date.parse(now),
    'exact merged same-repo PR, head, branch, real merge SHA and time');
  insist((o.verifiedBaseBeforeMerge===prev.baseSha || (verifiedCurioBase!==undefined&&o.verifiedBaseBeforeMerge===verifiedCurioBase)) && o.verifiedMainContainsMergeSha===p.merge_commit_sha &&
    o.verifiedMergedFileBytes===true&&o.verifiedRequiredChecksAndReleaseConditions===true,'verified original base, current main ancestry, final bytes and required checks');
  return {...args,status:'completed',resultCommitSha:p.merge_commit_sha,gitOperationCheckpoint:cp('handed_off',prev.headSha),
    deliveryHandoff:{state:'merged',branch:prev.branch,baseSha:prev.baseSha,headSha:prev.headSha,prNumber:n,prUrl:canonical,
      validationSummary:(tag===startTag?mark:tag)+o.note,handedOffAt:now,lastError:'',updatedAt:now},
    appendHistory:{actor:t.executionClaim.actor,event:'direct_repository_batch_merged',detail:o.note}};
}



// One exact already-started CURIO receipt, independently repaired browser test.
// Never exposed by CLI, and no ordinary/fresh/resumed receipt can supply the
// private fourth-stage argument. The prior Task base stays unchanged.
export async function prepareCurioGalleryRepairReceipt({task,claimRunId,evidence,note,now=new Date().toISOString()}) {
  const {verifyCurioGalleryMergedReceipt}=await import('./seo-curio-gallery-repair.mjs');
  const verified=verifyCurioGalleryMergedReceipt(task,evidence,Date.parse(now));
  return prepareDirectReceiptStages({task,claimRunId,stage:'handed_off',now,observed:{
    note,pr:verified.pr,verifiedDefaultBranch:'main',verifiedBaseBeforeMerge:verified.base,
    verifiedMainContainsMergeSha:verified.merge,verifiedMergedFileBytes:true,
    verifiedRequiredChecksAndReleaseConditions:true
  }},startTag,verified.base);
}

// Private same-run observation route, not a fresh-task CLI or a claim grant.
// The server repeats the strict signed miss and source/PR proof validation.
export function prepareDirectDraftRevision({task,claimRunId,newHead,proof,now=new Date().toISOString()}) {
  insist(task?.executionClaim?.runId===claimRunId&&task.gitOperationCheckpoint?.phase==='handoff_intent','existing same active draft intent');
  const cp={...task.gitOperationCheckpoint,headSha:newHead,detail:mark+'Genuine next draft: '+proof.rationale,updatedAt:now};
  insist(validateDirectDraftRevision(task,cp,proof,Date.parse(now)),'direct draft revision proof incomplete or conflicting');
  return {id:task.id,expectedRevision:task.revision,claimRunId,gitOperationCheckpoint:cp,directDraftRevision:proof};
}

export function prepareDirectDraftRevisionCompletion(input) {
  insist(input?.stage==='handed_off'&&directDraftRevisionPrNumber(input.task)===input.observed?.pr?.number,
    'existing verified revision chain and same final PR');
  insist(validateDirectDraftCompletion(input.task,input.proof,input.observed.pr.merge_commit_sha,Date.parse(input.now??new Date().toISOString())),'exact latest revised native pass and build evidence');
  return {...prepareDirectReceiptStages(input,mark),directDraftCompletion:input.proof};
}

// Explicit trusted in-process route only. The ordinary CLI never exposes
// this mode, and no prior Task is relabelled as authorizedFreshDirectTask.
// The actual server's unchanged Direct-Repo-Batch marker and receipt fields
// are reused; the local sub-marker makes resume provenance non-interchangeable.
const resumedTag=mark+'Verified same-task editorial resume: v1\n';
// Produce the existing typed history CAS from the same independently
// witnessed native result. No extra read, model call, or write is done here.
function resumedPassHistoryRequest(reviewInput,evidence,review) {
  const t=reviewInput.currentTask,c=t.executionClaim,src=review.source;
  const detail=JSON.stringify({canonicalUrl:review.canonicalUrl,draftRevision:review.revision,
    source:{observedAt:src.observedAt,excerptSha:src.excerptSha,sourceFullSha:src.sourceFullSha,
      sourceRevision:src.sourceRevision,sourceSamplePolicyVersion:src.sourceSamplePolicyVersion,bodyExtractorVersion:src.bodyExtractorVersion},
    fullSha:review.fullSha,excerptSha:review.excerptSha,
    samplePolicyVersion:review.candidateSamplePolicyVersion,rubricVersion:'reader-value-v3',
    valueRisk:review.valueRisk,claimRisk:review.claimRisk,nativeReceivedAt:evidence.live.candidate.native.receivedAt,
    candidateArtifactSha:evidence.live.candidate.rawArtifactSha});
  insist(detail.length<=2000,'bounded exact witnessed native pass history');
  return {id:t.id,expectedRevision:t.revision,claimRunId:c.runId,
    appendHistory:{actor:c.actor,event:'draft_editorial_pass_pending_release',detail}};
}
export async function prepareResumedPassHistory({reviewInput,evidence}) {
  const {runResumedDraftWorklist}=await import('./editorial-draft-worklist-cli.js');
  const dispatch=runResumedDraftWorklist('dispatch',reviewInput,evidence);
  insist(dispatch.state==='resume_release_proposal_only','current exact resume native pass and independent evidence required');
  return resumedPassHistoryRequest(reviewInput,evidence,dispatch.review);
}
export async function prepareResumedDirectReceipt({task,claimRunId,stage,observed,reviewInput,evidence,stageProofs,passReceipt}) {
  const {runResumedDraftWorklist}=await import('./editorial-draft-worklist-cli.js');
  const {verifyResumedCheckpointReceipt,verifyResumedPassReceipt}=await import('../packages/commands/src/editorial-resume-evidence.js');
  const {isDeepStrictEqual:equal}=await import('node:util');
  const dispatch=runResumedDraftWorklist('dispatch',reviewInput,evidence);
  insist(dispatch.state==='resume_release_proposal_only','current exact resume native pass and independent evidence required');
  const source=evidence.live.source,revision=reviewInput.version.revision;
  const validateObserved=(phase,o)=>{
    insist(o&&o.noPriorDenialOrUncertainWrite===true&&!Object.hasOwn(o,'authorizedFreshDirectTask'),'resumed scope; do not use fresh flag; stop after any uncertain or denied operation');
    if(phase==='started')
      insist(o.baseSha===source.baseSha&&equal(o.paths,[source.path])&&o.verifiedCandidateBlobSha===revision,'exact independently confirmed resume source file, base and candidate blob');
    if(phase==='handoff_intent')
      insist(equal(o.verifiedChangedPaths,[source.path])&&o.verifiedCandidateBlobSha===revision,'exact same candidate blob in the verified tree');
    if(phase==='handed_off')
      insist(o.verifiedMergedCandidateBlobSha===revision,'exact candidate source blob at observed merge');
  };
  const stages=['started','handoff_intent','handed_off'],index=stages.indexOf(stage);
  insist(index>=0&&Array.isArray(stageProofs)&&stageProofs.length===index,'exact prior same-run checkpoint receipt chain required');
  let current=reviewInput.currentTask,after=Date.parse(evidence.live.candidate.native.receivedAt);
  // A real typed history note increments the revision and renews the same
  // lease. Reuse its returned CAS envelope rather than querying again or
  // requiring a duplicate native invocation. It must precede all checkpoints.
  // No receipt means the existing pre-note route remains unchanged.
  if(passReceipt!==undefined){
    const expected=resumedPassHistoryRequest(reviewInput,evidence,dispatch.review);
    current=verifyResumedPassReceipt(current,passReceipt,expected,after);
    insist(current,'exact successful same-run typed native pass CAS required');
    after=Date.parse(passReceipt.receivedAt);
  }
  for(let i=0;i<index;i++){
    const p=stageProofs[i],phase=stages[i];
    insist(p?.stage===phase&&p.receipt?.request?.gitOperationCheckpoint?.phase===phase,'actual ordered checkpoint receipt required');
    validateObserved(phase,p.observed);
    const expected=prepareDirectReceiptStages({task:current,claimRunId,stage:phase,observed:p.observed,
       now:p.receipt.request.gitOperationCheckpoint.updatedAt},resumedTag);
    current=verifyResumedCheckpointReceipt(current,p.receipt,expected,after);
    insist(current,'exact successful same-run checkpoint write and readback required');
    after=Date.parse(p.receipt.receivedAt);
  }
  insist(equal(task,current)&&task.executionClaim?.runId===claimRunId,'actual latest same-run Task, no revision drift');
  validateObserved(stage,observed);
  return prepareDirectReceiptStages({task,claimRunId,stage,observed},resumedTag);
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const input=JSON.parse(readFileSync(0,'utf8'));
    if ('now' in input) throw Error('use actual time');
    console.log(JSON.stringify(input.stage==='plan_groups'?planFreshIntakeGroupsFromCli(input):input.stage==='preflight'?preflightFreshDelivery(input):prepareDirectReceipt(input)));
  } catch(e) { console.error(e.message); process.exitCode=1; }
}
