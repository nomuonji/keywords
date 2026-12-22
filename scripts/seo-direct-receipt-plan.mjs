// Offline argument builder for fresh direct batches. No API, credentials, writes or retries.
// It consumes the current worker's ordinary readbacks. The server remains authoritative.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {hasRecordedSeoTaskRefusal} from '../packages/commands/src/seo-task-refusal.ts';
const mark='Direct-Repo-Batch: v1\n', startTag=mark+'Fresh direct receipt plan: v1\n';
const full=s=>typeof s==='string' && /^[0-9a-f]{40}$/.test(s);
const insist=(condition,field)=>{if(!condition)throw Error('Do not submit: '+field)};
const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
const equalScope=(a,b)=>same([...a].sort(),[...b].sort());
const requiredNote=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=1800;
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
    console.log(JSON.stringify(prepareDirectReceipt(input)));
  } catch(e) { console.error(e.message); process.exitCode=1; }
}
