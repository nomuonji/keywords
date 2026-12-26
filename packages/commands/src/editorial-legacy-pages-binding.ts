import type { SeoTaskLegacyPagesAliasBinding, SeoTaskLegacyPagesScopeBinding } from '../../db/src/site-operations-schema.js';
import { validateVerifiedReleaseTasks } from './editorial-release-lookup.js';
import { hasRecordedSeoTaskRefusal } from './seo-task-refusal.js';

const exactKeys=(input:unknown, keys:string[]): input is Record<string,unknown> =>
  !!input && typeof input==='object' && !Array.isArray(input)
  && Object.keys(input).length===keys.length && keys.every(k=>Object.hasOwn(input,k));
const fullSha=(x:unknown): x is string=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
function https(value:unknown): URL {
  if(typeof value!=='string'||/[?#]/.test(value)) throw Error('invalid alias URL');
  const u=new URL(value);
  if(u.protocol!=='https:'||u.host!==u.hostname||u.username||u.password||u.pathname.startsWith('//')
    ||u.href!==value) throw Error('non-exact alias URL');
  return u;
}

// An identity-only binding for an unstarted ticket must not manufacture a
// release SHA, completed publication or owner. Its source revision is the
// exact pending task read by the explicit internal verifier; the one normal
// CAS saves it as sourceRevision + 1.
type AliasTask = {id?:unknown;revision?:unknown;siteId?:unknown;repo?:unknown;status?:unknown;
  targetUrls?:unknown;resultCommitSha?:unknown;completedAt?:unknown;acceptanceChecks?:unknown;
  executionClaim?:unknown;gitOperationCheckpoint?:unknown;deliveryHandoff?:unknown;history?:unknown;
  deploymentVerification?:any};
const entity=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x);
const iso=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(x)&&Number.isFinite(Date.parse(x));
const barePages=(s:unknown):s is string=>typeof s==='string'&&/^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pages\.dev$/.test(s);
const pathIdentity=(u:URL):string=>{
  // Restrict the scope-only proof to unambiguous ASCII reading paths. No
  // percent/decoded aliases, root, utility suffix, backslash or double slash.
  if(!/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\/?$/.test(u.pathname))throw Error('ambiguous scope path');
  return u.pathname.replace(/\/$/,'');
};
function rootOrigin(raw:string):string {
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.host!==u.hostname||u.username||u.password||u.hostname.endsWith('.')||
    (raw!==u.origin&&raw!==u.origin+'/'))throw Error('invalid registered scope origin');
  return u.origin;
}
const preExecutionEvents=new Set(['ready','proposed','skipped_cooldown','cooldown_deferred','allocation_classified']);
function unstartedScopeTask(task:AliasTask,now:number):boolean {
  const v=task.deploymentVerification,h=task.deliveryHandoff,history=task.history;
  if(!entity(task.id)||!Number.isSafeInteger(task.revision)||Number(task.revision)<1||
    !entity(task.siteId)||typeof task.repo!=='string'||!/^[-_.a-zA-Z0-9]+\/[-_.a-zA-Z0-9]+$/.test(task.repo)||task.repo.split('/').some(x=>x==='.'||x==='..')||
    (task.status!=='proposed'&&task.status!=='ready')||task.executionClaim!==null||task.gitOperationCheckpoint!==null||
    task.resultCommitSha!==null||task.completedAt!==null||!Array.isArray(task.acceptanceChecks)||task.acceptanceChecks.length||
    !Array.isArray(task.targetUrls)||task.targetUrls.length<1||task.targetUrls.length>20||
    !Array.isArray(history)||!history.length||history.length>100||
    !exactKeys(h,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'])||
    h.state!=='none'||h.validationSummary!==''||h.lastError!==''||
    ['updatedAt','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'].some(k=>h[k]!==null)||
    (!exactKeys(v,['status','checkedAt','productionUrl','deployedCommitSha','detail'])&&!exactKeys(v,['status','checkedAt','productionUrl','deployedCommitSha','detail','legacyPagesAliasBinding']))||
    v.status!=='pending'||v.checkedAt!==null||v.deployedCommitSha!==null||typeof v.detail!=='string'||
    typeof v.productionUrl!=='string'||!task.targetUrls.includes(v.productionUrl))return false;
  if(history.some((item:any,i:number)=>!exactKeys(item,['event','at','actor','detail'])||
    typeof item.event!=='string'||!preExecutionEvents.has(item.event)||!iso(item.at)||Date.parse(item.at)>now||
    i>0&&Date.parse(item.at)<Date.parse(history[i-1].at)||typeof item.actor!=='string'||!item.actor.trim()||
    typeof item.detail!=='string'||!item.detail.trim())||hasRecordedSeoTaskRefusal(task as any))return false;
  try{
    const seen=new Set<string>();
    for(const raw of task.targetUrls){const u=https(raw),key=pathIdentity(u);if(seen.has(key))return false;seen.add(key);}
  }catch{return false;}
  return true;
}
export function needsLegacyPagesScopeBinding(task:AliasTask,now=Date.now()):boolean {
  if(!unstartedScopeTask(task,now)||task.deploymentVerification.legacyPagesAliasBinding!=null)return false;
  // Registry and same-project provider identity are still required later.
  return (task.targetUrls as string[]).some(raw=>barePages(new URL(raw).origin));
}

export function validateLegacyPagesScopeBinding(task:AliasTask,raw:unknown,siteId:string,repository:string,productionUrl:string,now=Date.now(),writing=false):Map<string,string>{
  if(!exactKeys(raw,['version','mode','taskId','sourceTaskRevision','siteId','repository','productionUrl','observedDeploymentSha','observedDeploymentAt','observedAt','aliasOrigin','targets'])||
    raw.version!==2||raw.mode!=='scope_only'||!unstartedScopeTask(task,now)||
    !entity(raw.taskId)||raw.taskId!==task.id||!Number.isSafeInteger(raw.sourceTaskRevision)||Number(raw.sourceTaskRevision)<1||
    Number(raw.sourceTaskRevision)+(writing?0:1)!==task.revision||
    (writing&&task.deploymentVerification.legacyPagesAliasBinding!=null)||
    !repository||task.repo!==repository||raw.repository!==repository||task.siteId!==siteId||raw.siteId!==siteId||
    raw.productionUrl!==productionUrl||!fullSha(raw.observedDeploymentSha)||
    !iso(raw.observedDeploymentAt)||!iso(raw.observedAt)||Date.parse(raw.observedDeploymentAt)>Date.parse(raw.observedAt)||
    Date.parse(raw.observedAt)>now||(writing&&now-Date.parse(raw.observedAt)>10*60_000)||
    !barePages(raw.aliasOrigin)||!Array.isArray(raw.targets)||!raw.targets.length||raw.targets.length>4)
    throw Error('incomplete pending Pages scope binding');
  const origin=rootOrigin(productionUrl);
  if(origin===raw.aliasOrigin)throw Error('scope alias equals production');
  const taskTargets=task.targetUrls as string[],foreign=taskTargets.filter(s=>new URL(s).origin!==origin);
  const out=new Map<string,string>(),seen=new Set<string>();
  for(const item of raw.targets){
    if(!exactKeys(item,['sourceUrl','targetUrl','canonicalUrl']))throw Error('invalid scope target proof');
    const source=https(item.sourceUrl),target=https(item.targetUrl),canonical=https(item.canonicalUrl);
    const key=pathIdentity(source);
    if(source.origin!==raw.aliasOrigin||target.origin!==origin||canonical.origin!==origin||
      source.pathname!==target.pathname||pathIdentity(target)!==key||pathIdentity(canonical)!==key||
      !foreign.includes(source.href)||out.has(source.href)||seen.has(key))throw Error('scope target mismatch');
    out.set(source.href,target.href);seen.add(key);
  }
  if(foreign.length!==out.size||foreign.some(s=>!out.has(s)))throw Error('unproved pending Pages scope target');
  return out;
}

/** This structured field is emitted only by the internal publication verifier, after
 * its existing Cloudflare repository/alias/production and public-body proof.
 * Never parse a human-readable detail string or infer an alias from a repository name.
 * Any inconsistent proof leaves worklist routing incomplete. */
export function verifiedLegacyPagesTargets(task: AliasTask, siteId:string, repository:string, productionUrl:string, now=Date.now()): {mode:'release_verified'|'identity_only';targets:Map<string,string>} {
  const v=task.deploymentVerification, raw=v?.legacyPagesAliasBinding;
  if(raw?.mode==='scope_only')return {mode:'identity_only',targets:validateLegacyPagesScopeBinding(task,raw,siteId,repository,productionUrl,now)};
  validateVerifiedReleaseTasks([task],now);
  const keys=['version','mode','siteId','repository','resultCommitSha','deployedCommitSha','observedDeploymentSha','productionUrl','checkedAt','observedAt','aliasOrigin','targets'];
  if(!exactKeys(raw,keys)||raw.version!==1||!repository||task.repo!==repository||raw.repository!==repository
    ||task.siteId!==siteId||raw.siteId!==siteId
    ||!fullSha(task.resultCommitSha)||raw.resultCommitSha!==task.resultCommitSha
    ||!fullSha(v.deployedCommitSha)||raw.deployedCommitSha!==v.deployedCommitSha
    ||!fullSha(raw.observedDeploymentSha)||(raw.mode!=='release_verified'&&raw.mode!=='identity_only')
    ||(raw.mode==='release_verified' ? raw.observedDeploymentSha!==v.deployedCommitSha : raw.observedDeploymentSha===v.deployedCommitSha)
    ||raw.productionUrl!==productionUrl||v.productionUrl!==productionUrl||raw.checkedAt!==v.checkedAt
    ||typeof raw.observedAt!=='string'||!Number.isFinite(Date.parse(raw.observedAt))
    ||Date.parse(raw.observedAt)<Date.parse(v.checkedAt)||Date.parse(raw.observedAt)>now)
    throw Error('incomplete legacy Pages binding');
  const prodUrl=new URL(productionUrl);
  if(prodUrl.protocol!=='https:'||prodUrl.host!==prodUrl.hostname||prodUrl.username||prodUrl.password
    ||/[?#]/.test(productionUrl))throw Error('invalid registered production URL');
  const origin=prodUrl.origin;
  if(typeof raw.aliasOrigin!=='string'||!/^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pages\.dev$/.test(raw.aliasOrigin)
    ||raw.aliasOrigin===origin||!Array.isArray(raw.targets)||!raw.targets.length) throw Error('invalid Pages alias origin');
  const targets=task.targetUrls as string[];
  const out=new Map<string,string>();
  for(const item of raw.targets){
    if(!exactKeys(item,['sourceUrl','targetUrl']))throw Error('invalid alias target');
    const source=https(item.sourceUrl), target=https(item.targetUrl);
    if(source.origin!==raw.aliasOrigin||target.origin!==origin||source.pathname!==target.pathname
      ||/\.xml(?:\.gz)?\/?$/i.test(source.pathname)||!targets.includes(source.href)
      ||out.has(source.href))throw Error('alias target mismatch');
    out.set(source.href,target.href);
  }
  const foreign=targets.filter(t=>new URL(t).origin!==origin);
  if(foreign.length!==out.size||foreign.some(t=>!out.has(t)))throw Error('unproved alias target');
  return {mode:raw.mode,targets:out};
}

export type LegacyPagesAliasBinding = SeoTaskLegacyPagesAliasBinding;
export type LegacyPagesScopeBinding = SeoTaskLegacyPagesScopeBinding;
