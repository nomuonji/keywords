// Draft persistence adapter: no network call, credential, MCP or workflow.
// Uses the existing seoTasks document and a single Firestore write precondition.
// A trusted, authorized caller must supply the actual snapshot and persist the
// plan exactly once. This module does not authenticate owner decisions.
import { isDeepStrictEqual } from 'node:util';
import { field } from '../packages/db/src/firestore.js';
import type { SeoTaskRecord } from '../packages/db/src/site-operations-schema.js';
import { reserveNonAppliedRecovery, beginRecoveryWrite, recordRecoveryOutcome,
  type RecoveryRecord, type RecoveryDecision, type BuildEvidence, type MergeReadback } from './seo-direct-recovery-protocol.js';
type Observation=Parameters<typeof reserveNonAppliedRecovery>[1];
type StoredTask=SeoTaskRecord & {directRecovery?:RecoveryRecord|null};
export type TaskSnapshot={name:string;updateTime:string;task:StoredTask};
export type RecoveryCommit={expectedUpdateTime:string;next:StoredTask;write:{
  update:{name:string;fields:Record<string,unknown>};
  updateMask:{fieldPaths:string[]};currentDocument:{updateTime:string};
}};
function validSnapshot(s:TaskSnapshot) {
  if(!/^[A-Za-z0-9_-]{1,100}$/.test(s.task.id)||
    !/^projects\/[^/]+\/databases\/\(default\)\/documents\/seoTasks\/[A-Za-z0-9_-]{1,100}$/.test(s.name)||
    !s.name.endsWith('/'+s.task.id)||!Number.isFinite(Date.parse(s.updateTime))||
    !Number.isSafeInteger(s.task.revision)||s.task.revision<1)
    throw Error('Invalid exact existing Task snapshot');
}
export function ordinaryRecoveryMutationBlocked(task:StoredTask):boolean {
  // Even unknown/malformed persisted recovery states fail closed.
  return task.directRecovery!==undefined&&task.directRecovery!==null;
}
function plan(s:TaskSnapshot,record:RecoveryRecord,now:number):RecoveryCommit {
  validSnapshot(s);
  if(!Number.isFinite(now)||now<Date.parse(s.updateTime))throw Error('Invalid recovery clock');
  const patch={directRecovery:record,revision:s.task.revision+1,updatedAt:new Date(now).toISOString()};
  const next=structuredClone({...s.task,...patch});
  return {expectedUpdateTime:s.updateTime,next,write:{
    update:{name:s.name,fields:Object.fromEntries(Object.entries(patch).map(([key,v])=>[key,field(v)]))},
    updateMask:{fieldPaths:Object.keys(patch)},currentDocument:{updateTime:s.updateTime}
  }};
}
export function reserveRecoveryCommit(s:TaskSnapshot,observation:Observation,decision:RecoveryDecision,proof:BuildEvidence,now:number) {
  validSnapshot(s);
  if(ordinaryRecoveryMutationBlocked(s.task))throw Error('Task already has a recovery record');
  return plan(s,reserveNonAppliedRecovery(s.task,observation,decision,proof,now,null),now);
}
function originalView(s:TaskSnapshot):SeoTaskRecord {
  validSnapshot(s);
  const r=s.task.directRecovery;
  if(!r||!Number.isSafeInteger(r.version)||r.version<1||s.task.revision!==r.original.revision+r.version||
      r.original.id!==s.task.id||r.operationId!=='direct-recovery:'+s.task.id+':'+r.original.revision||
      s.task.status!=='in_progress'||s.task.resultCommitSha!=null||
      !isDeepStrictEqual(s.task.gitOperationCheckpoint,r.original.checkpoint)||
      !isDeepStrictEqual(s.task.executionClaim,r.original.claim)||
      !isDeepStrictEqual(s.task.history,r.original.history)||
      !isDeepStrictEqual(s.task.deliveryHandoff,r.original.handoff))
    throw Error('Original Task receipt changed or invalid recovery record');
  const {directRecovery:_,...task}=s.task;
  return {...task,revision:r.original.revision};
}
export function consumeRecoveryCommit(s:TaskSnapshot,expectedVersion:number,observation:Observation,now:number) {
  const task=originalView(s);
  return plan(s,beginRecoveryWrite(s.task.directRecovery!,expectedVersion,task,observation,now),now);
}
export function observeRecoveryCommit(s:TaskSnapshot,expectedVersion:number,readback:MergeReadback|null,now:number) {
  originalView(s);
  // This only records the observation. It cannot mark the Task completed.
  return plan(s,recordRecoveryOutcome(s.task.directRecovery!,expectedVersion,readback),now);
}
