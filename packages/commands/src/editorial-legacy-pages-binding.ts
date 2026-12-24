import type { SeoTaskLegacyPagesAliasBinding } from '../../db/src/site-operations-schema.js';
import { validateVerifiedReleaseTasks } from './editorial-release-lookup.js';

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

/** This structured field is emitted only by the internal publication verifier, after
 * its existing Cloudflare repository/alias/production and public-body proof.
 * Never parse a human-readable detail string or infer an alias from a repository name.
 * Any inconsistent proof leaves worklist routing incomplete. */
export function verifiedLegacyPagesTargets(task: {
  siteId?:unknown; repo?:unknown; status?:unknown; targetUrls?:unknown; resultCommitSha?:unknown;
  deploymentVerification?:any;
}, siteId:string, repository:string, productionUrl:string, now=Date.now()): {mode:'release_verified'|'identity_only';targets:Map<string,string>} {
  validateVerifiedReleaseTasks([task],now);
  const v=task.deploymentVerification, raw=v.legacyPagesAliasBinding;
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
