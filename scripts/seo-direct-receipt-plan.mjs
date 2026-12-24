// Offline argument builder for fresh direct batches. No API, credentials, writes or retries.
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

// "observed" is attested by the executing worker from external readbacks, not derived by this helper.
export function prepareDirectReceipt({task:t,claimRunId,stage,observed:o,now=new Date().toISOString()}) {
  insist(t && o && o.authorizedFreshDirectTask===true && o.noPriorDenialOrUncertainWrite===true,'fresh authorized scope; stop after any denial/uncertain result');
  insist(t.status==='in_progress' && t.deliveryHandoff?.state==='none' && !t.recoveryRequired &&
    t.gitOperationCheckpointRequired===true && t.repo!=='nomuonji/moteru-lab' && !hasRecordedSeoTaskRefusal(t) &&
    !(t.history??[]).some(e=>/refus|denied|safety_write_rejected|authorization_denied/i.test(e.event)),'state, ownership, hold or refusal');
  insist(t.executionClaim?.runId===claimRunId && typeof claimRunId==='string' && claimRunId.length>=8 && t.executionClaim.actor &&
    Number.isFinite(Date.parse(now)) && Date.parse(t.executionClaim.expiresAt)>Date.parse(now),'current, unexpired claim');
  insist(/^[a-zA-Z0-9_-]{1,100}$/.test(t.id) && Number.isSafeInteger(t.revision)&&t.revision>0,'identity and current revision');
  insist(requiredNote(o.note),'concise verified evidence summary');
  const args={id:t.id,expectedRevision:t.revision,claimRunId};
  const prev=t.gitOperationCheckpoint;
  const body=startTag+o.note;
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
  insist(prev && prev.detail.startsWith(startTag) && prev.runId===claimRunId&&prev.branch==='seo/'+t.id&&full(prev.baseSha),'saved fresh same-run checkpoint: no adoption of an older task');
  insist(o.transport===undefined && o.paths===undefined && o.branch===undefined && o.baseSha===undefined,'do not override saved transport, paths, branch or base');
  if(stage==='handoff_intent'){
    insist(prev.phase==='started' && prev.headSha===null && full(o.verifiedHeadSha) && o.verifiedHeadSha!==prev.baseSha &&
      o.verifiedParentSha===prev.baseSha && Array.isArray(o.verifiedChangedPaths)&&
      equalScope(o.verifiedChangedPaths,prev.paths) && o.verifiedCompleteTreeAndBlobs===true,'started checkpoint and exact verified commit/parent/path/tree/blob readbacks');
    return {...args,gitOperationCheckpoint:cp('handoff_intent',o.verifiedHeadSha)};
  }
  insist(stage==='handed_off'&&prev.phase==='handoff_intent'&&full(prev.headSha),'saved intent required; no bare completion');
  const p=o.pr, n=p?.number,canonical='https://github.com/'+t.repo+'/pull/'+n;
  insist(p?.merged===true && p.state==='closed' && Number.isSafeInteger(n)&&n>0 && p.html_url===canonical &&
    p.head?.sha===prev.headSha&&p.head.ref===prev.branch&&p.head.repo?.full_name===t.repo&&
    p.base?.repo?.full_name===t.repo&&p.base.ref===o.verifiedDefaultBranch&&o.verifiedDefaultBranch &&
    full(p.merge_commit_sha)&&typeof p.merged_at==='string'&&Number.isFinite(Date.parse(p.merged_at))&&Date.parse(p.merged_at)<=Date.parse(now),
    'exact merged same-repo PR, head, branch, real merge SHA and time');
  insist(o.verifiedBaseBeforeMerge===prev.baseSha && o.verifiedMainContainsMergeSha===p.merge_commit_sha &&
    o.verifiedMergedFileBytes===true&&o.verifiedRequiredChecksAndReleaseConditions===true,'verified original base, current main ancestry, final bytes and required checks');
  return {...args,status:'completed',resultCommitSha:p.merge_commit_sha,gitOperationCheckpoint:cp('handed_off',prev.headSha),
    deliveryHandoff:{state:'merged',branch:prev.branch,baseSha:prev.baseSha,headSha:prev.headSha,prNumber:n,prUrl:canonical,
      validationSummary:mark+o.note,handedOffAt:now,lastError:'',updatedAt:now},
    appendHistory:{actor:t.executionClaim.actor,event:'direct_repository_batch_merged',detail:o.note}};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const input=JSON.parse(readFileSync(0,'utf8'));
    if ('now' in input) throw Error('use actual time');
    console.log(JSON.stringify(input.stage==='preflight'?preflightFreshDelivery(input):prepareDirectReceipt(input)));
  } catch(e) { console.error(e.message); process.exitCode=1; }
}
