// Dormant proposal. No CLI, MCP, workflow, credential or persistent writer.
// Existing unresolved-checkpoint prohibitions remain in force.
// A trusted operator decision and a real atomic store must be connected
// separately before any use against live Tasks.
import { isDeepStrictEqual } from 'node:util';
import type { SeoTaskRecord } from '../packages/db/src/site-operations-schema.js';
import type { interruptedDirectMergePacket } from './seo-interrupted-recovery.js';

type Observation=Extract<Awaited<ReturnType<typeof interruptedDirectMergePacket>>,{kind:'direct_merge_recovery_observation'}>;
const scopes=[
 {id:'seo-books-migration-reading-guides-20261211',repo:'nomuonji/book-discovery',siteId:'wiki-book-discovery',revision:6,prNumber:35,
  headSha:'52a51dd8e9fb49416cac64054453675f52ad4ce8',currentMain:'fcf1d9a31bf062b37de723d34e3f309fee219145',
  originalBase:'c06a43ea60939624a6e9ab300afd88525479601d',proofRun:49157863912,proofJob:151219515622,
  paths:['src/data/categories/contemporary-fiction.json','src/data/categories/world-fiction.json']},
 {id:'seo-shikaku-webdesign-fees-eligibility-20261211',repo:'nomuonji/shikaku-wiki',siteId:'wiki-shikaku-wiki',revision:6,prNumber:50,
  headSha:'aeda9c9fecf4f67fc688c8a1973a55875c8d4c9c',currentMain:'979367ec2ad665d8559c70c189c446f6f1ce7c71',
  originalBase:'b8478a4c2d7fcc990e995fab47b36b781a140ed5',proofRun:49156712875,proofJob:151215892340,
  paths:['docs/technology/Development/design/web-design-ginou-kentei-2kyuu.md','docs/technology/General/web-design-ginou-kentei.md']}
] as const;
type Scope=typeof scopes[number];
// This is a reference to authenticated authority, NOT a signature or an
// authentication mechanism. A trusted caller must verify the actual decision.
export type RecoveryDecision={decisionId:string;id:string;revision:number;prNumber:number;headSha:string;currentMain:string;action:'resolve_non_applied_then_new_merge'};
export type BuildEvidence={run:number;job:number;headSha:string;currentMain:string;result:'passed';htmlCanonicalTargets:number};
export type RecoveryRecord={
  operationId:string;version:number;state:'reserved'|'write_started'|'merged_observed'|'uncertain';
  original:{id:string;revision:number;checkpoint:SeoTaskRecord['gitOperationCheckpoint'];claim:SeoTaskRecord['executionClaim'];history:SeoTaskRecord['history'];handoff:SeoTaskRecord['deliveryHandoff']};
  decision:RecoveryDecision;proof:BuildEvidence;observation:Observation;
  resultCommitSha:string|null;
};
const sha=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const sameScope=(scope:Scope,o:Observation)=>o.id===scope.id&&o.repo===scope.repo&&o.siteId===scope.siteId&&o.revision===scope.revision
 &&o.prNumber===scope.prNumber&&o.headSha===scope.headSha&&o.currentMain===scope.currentMain&&o.originalBase===scope.originalBase
 &&o.branch==='seo/'+scope.id&&isDeepStrictEqual(o.fingerprints.map(x=>x.path).sort(),[...scope.paths].sort())
 &&o.fingerprints.every(x=>sha(x.originalBlob)&&x.originalBlob===x.mainBlob&&sha(x.preparedBlob)&&x.preparedBlob!==x.mainBlob);
const equalObservation=(a:Observation,b:Observation)=>isDeepStrictEqual({...a,observedAt:''},{...b,observedAt:''});
const refused=(t:SeoTaskRecord)=>t.history.some(e=>/refus|denied|review_required|changes_requested/i.test(e.event)||/permission denied|safety rejected|changes requested/i.test(e.detail??''));
const oldReceipt=(task:SeoTaskRecord)=>({id:task.id,revision:task.revision,checkpoint:task.gitOperationCheckpoint,claim:task.executionClaim,history:task.history,handoff:task.deliveryHandoff});
export function reserveNonAppliedRecovery(task:SeoTaskRecord,observation:Observation,decision:RecoveryDecision,proof:BuildEvidence,
  now:number,existing:RecoveryRecord|null):RecoveryRecord {
  const scope=scopes.find(s=>s.id===task.id),cp=task.gitOperationCheckpoint,c=task.executionClaim;
  if(existing!==null)throw Error('Existing recovery reservation: never reserve twice');
  if(!scope||!sameScope(scope,observation)||task.status!=='in_progress'||task.revision!==scope.revision||task.repo!==scope.repo||task.siteId!==scope.siteId
    ||!cp||cp.phase!=='handoff_intent'||cp.transport!=='prepared'||cp.runId!==c?.runId||!c||c.actor!=='chatgpt_seo_worker'
    ||cp.headSha!==scope.headSha||cp.baseSha!==scope.originalBase||cp.branch!==observation.branch
    ||!isDeepStrictEqual([...cp.paths].sort(),[...scope.paths].sort())||!cp.detail.startsWith('Direct-Repo-Batch: v1\n')
    ||task.deliveryHandoff.state!=='none'||task.deliveryHandoff.prNumber||task.deliveryHandoff.headSha||refused(task)
    ||task.history.map(e=>e.event).join(',')!=='ready,worker_claimed,direct_repository_batch_pr_open,merge_transport_error'
    ||task.history[3]?.detail!=='Exact preview passed. Merge call returned internal error; readback shows open/unmerged and unchanged base. Preserve checkpoint; no alternate transport.'
    ||!Number.isFinite(now)||!Number.isFinite(Date.parse(c.expiresAt))||Date.parse(c.expiresAt)>=now
    ||!Number.isFinite(Date.parse(observation.observedAt))||Date.parse(observation.observedAt)>now||now-Date.parse(observation.observedAt)>120000)
    throw Error('Original unresolved operation not eligible for formal resolution');
  if(!decision.decisionId.trim()||decision.id!==scope.id||decision.revision!==scope.revision||decision.prNumber!==scope.prNumber
    ||decision.headSha!==scope.headSha||decision.currentMain!==scope.currentMain||decision.action!=='resolve_non_applied_then_new_merge')
    throw Error('Exact authenticated decision reference required');
  if(proof.run!==scope.proofRun||proof.job!==scope.proofJob||proof.headSha!==scope.headSha||proof.currentMain!==scope.currentMain
    ||proof.result!=='passed'||proof.htmlCanonicalTargets!==2)
    throw Error('Pinned actual combined build evidence required');
  return structuredClone({operationId:'direct-recovery:'+task.id+':'+task.revision,version:1,state:'reserved',
    original:oldReceipt(task),decision,proof,observation,resultCommitSha:null});
}
// Persist this transition atomically before the new merge call. A record
// already in write_started/uncertain is read-only, even after process death.
export function beginRecoveryWrite(record:RecoveryRecord,expectedVersion:number,task:SeoTaskRecord,fresh:Observation,now:number):RecoveryRecord {
  if(record.version!==expectedVersion||record.state!=='reserved'||!isDeepStrictEqual(record.original,oldReceipt(task))
    ||task.status!=='in_progress'||refused(task)||!equalObservation(record.observation,fresh)
    ||!Number.isFinite(now)||!Number.isFinite(Date.parse(fresh.observedAt))||Date.parse(fresh.observedAt)>now||now-Date.parse(fresh.observedAt)>120000)
    throw Error('Recovery reservation stale, already consumed or blocked');
  return {...record,version:record.version+1,state:'write_started'};
}
export type MergeReadback={prNumber:number;headSha:string;merged:boolean;commitSha:string|null;parentSha:string|null;actualMain:string|null;
  files:{path:string;blob:string}[]};
// Only exact single-parent squash merge with the observed intended blobs
// counts. Failure/ambiguous response is not authority for another write.
export function recordRecoveryOutcome(record:RecoveryRecord,expectedVersion:number,result:MergeReadback|null):RecoveryRecord {
  if(record.version!==expectedVersion||record.state!=='write_started')throw Error('No matching consumed recovery reservation');
  const o=record.observation;
  const exact=!!result&&result.merged===true&&result.prNumber===o.prNumber&&result.headSha===o.headSha
    &&sha(result.commitSha)&&result.parentSha===o.currentMain&&result.actualMain===result.commitSha
    &&isDeepStrictEqual([...result.files].sort((a,b)=>a.path.localeCompare(b.path)),o.fingerprints.map(f=>({path:f.path,blob:f.preparedBlob})).sort((a,b)=>a.path.localeCompare(b.path)));
  return {...record,version:record.version+1,state:exact?'merged_observed':'uncertain',resultCommitSha:exact?result!.commitSha:null};
}
