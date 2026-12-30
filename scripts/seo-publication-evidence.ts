import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
export type PagesProject = {
  name: string;
  subdomain?: string;
  domains?: string[];
  source?: { type?: string; config?: { owner?: string; repo_name?: string } };
  production_branch?: string;
  canonical_deployment?: PagesDeployment | null;
};

export type PagesDeployment = {
  id?: string;
  environment?: string;
  skipped?: boolean;
  is_skipped?: boolean;
  created_on?: string;
  latest_stage?: { name?: string; status?: string; ended_on?: string };
  deployment_trigger?: {
    type?: string;
    metadata?: { commit_hash?: string; branch?: string; commit_dirty?: boolean };
  };
};

// Retain the existing API name, but never accept a single-sided match.
export function matchingPagesProject(projects: PagesProject[], repository: string, hostname: string): PagesProject | null {
  return boundGitHubPagesProject(projects, repository, hostname);
}

export function completedProductionPagesDeployment(deploy: PagesDeployment): string | null {
  if (deploy.environment !== 'production' || deploy.is_skipped || deploy.skipped
      || deploy.latest_stage?.name !== 'deploy'
      || deploy.latest_stage.status !== 'success') return null;
  const sha = deploy.deployment_trigger?.metadata?.commit_hash ?? '';
  return /^[a-f0-9]{40}$/.test(sha) ? sha : null;
}

export function boundGitHubPagesProject(projects: PagesProject[], repository: string, hostname: string): PagesProject | null {
  const candidates = projects.filter(project =>
    project.domains?.some(domain => domain.toLowerCase() === hostname.toLowerCase()));
  if (candidates.length > 1) throw Error('Cloudflare Pages production hostname is ambiguous');
  const [project] = candidates;
  if (!project) return null;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) || repository.split('/').some(part => part === '.' || part === '..')) return null;
  const [owner, name] = repository.toLowerCase().split('/');
  return project.source?.type === 'github'
    && project.source.config?.owner?.toLowerCase() === owner
    && project.source.config?.repo_name?.toLowerCase() === name ? project : null;
}

export function exactGitHubPagesProduction(project: PagesProject, expectedSha: string): { sha: string; at: string } | null {
  const deployment = project.canonical_deployment;
  if (!deployment || completedProductionPagesDeployment(deployment) !== expectedSha) return null;
  const trigger = deployment.deployment_trigger;
  const at = deployment.latest_stage?.ended_on ?? deployment.created_on;
  if (trigger?.type !== 'github:push' || trigger.metadata?.commit_dirty !== false
      || !project.production_branch || trigger.metadata?.branch !== project.production_branch
      || !at || !Number.isFinite(Date.parse(at))) return null;
  return { sha: expectedSha, at };
}

// A legacy bare Pages domain is admissible only when the live project and
// the complete listing both identify that exact production project/repository.
// Preview deployment hosts and unrelated custom domains are never aliases.
export function boundLegacyPagesOrigin(projects: PagesProject[], current: PagesProject, repository: string, productionUrl: string): string | undefined {
  const production = new URL(productionUrl);
  const alias = current.subdomain;
  if (production.protocol !== 'https:' || production.host !== production.hostname
      || production.username || production.password || !alias
      || alias !== current.name + '.pages.dev' || alias === production.hostname
      || !boundGitHubPagesProject([current], repository, production.hostname)
      || !boundGitHubPagesProject([current], repository, alias)) return undefined;
  const matching = projects.filter(project => project.domains?.includes(alias));
  if (matching.length !== 1 || matching[0].name !== current.name
      || !boundGitHubPagesProject(matching, repository, alias)) return undefined;
  return 'https://' + alias;
}

export type ProductionProof = {sha: string; at: string; legacyPagesOrigin?: string; providerDetail?: string; pagesDeploymentId?: string; pagesCompletedAt?: string; pagesProjectName?:string; pagesBranch?:string; descendantChangedPaths?:string[]; descendantChangedDigest?:string};
export function sameDescendantPagesDeployment(project:PagesProject,repository:string,origin:string,proof:ProductionProof):boolean{
  try{
    const current=exactGitHubPagesProduction(project,proof.sha);
    return !!current&&!!proof.pagesProjectName&&!!proof.pagesBranch&&!!proof.pagesDeploymentId&&!!proof.pagesCompletedAt&&
      project.name===proof.pagesProjectName&&project.production_branch===proof.pagesBranch&&
      !!boundGitHubPagesProject([project],repository,new URL(origin).hostname)&&
      project.canonical_deployment?.id===proof.pagesDeploymentId&&
      exactUtcInstant(project.canonical_deployment?.latest_stage?.ended_on)!==null&&
      project.canonical_deployment?.latest_stage?.ended_on===proof.pagesCompletedAt&&current.at===proof.pagesCompletedAt;
  }catch{return false;}
}

/** Resolve only historical HTML targets with no Manager assertions. Never
 * rewrite sitemap, query, path, links or stored Task target identity. */
export function legacyPagesHtmlTarget(raw: string, productionUrl: string, legacyPagesOrigin: string | undefined, hasAssertions: boolean): URL | null {
  if (!legacyPagesOrigin || hasAssertions) return null;
  const url = new URL(raw);
  const production = new URL(productionUrl);
  if (url.protocol !== 'https:' || url.origin !== legacyPagesOrigin
      || url.host !== url.hostname || url.username || url.password || /[?#]/.test(raw)
      || url.pathname.startsWith('//') || /\.xml(?:\.gz)?\/?$/i.test(url.pathname)) return null;
  const mapped = new URL(production.origin);
  mapped.pathname = url.pathname;
  return mapped;
}


// Routine retry suppression is not publication evidence. The old failure
// remains failed. Only a real new check can write this exact deployment-bound
// detail, using the existing receipt/CAS; older unbound details still recheck.
const LITERAL_FAILURE = 'public_acceptance_text_missing';
const pagesId = (v:unknown):v is string => typeof v==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function exactUtcInstant(raw:unknown):string|null{
  if(typeof raw!=='string')return null;
  const m=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(?:Z|\+00:00)$/.exec(raw);
  if(!m)return null;
  const iso=new Date(m[1]+'.'+(m[2]??'').padEnd(3,'0').slice(0,3)+'Z');
  if(!Number.isFinite(iso.getTime())||iso.toISOString().slice(0,19)!==m[1])return null;
  return m[1]+'.'+(m[2]??'').padEnd(9,'0')+'Z';
}
type LiteralFailureTask = {
  id:string; siteId:string; repo:string; status:string; completedAt?:string|null; resultCommitSha:string|null;
  executionClaim?:unknown; gitOperationCheckpoint?:{phase:string}|null; deliveryHandoff?:{state:string};
  targetUrls:readonly string[]; acceptanceChecks?:readonly {url:string;containsText:string;internalLinks:readonly string[]}[];
  deploymentVerification:{status:string;checkedAt?:string|null;productionUrl?:string|null;deployedCommitSha?:string|null;detail:string;legacyPagesAliasBinding?:unknown};
};
type LiteralFailureSite = {id:string;status:string;repository:string;productionUrl:string;deploymentProvider:string};
export function boundLiteralFailureDetail(task:LiteralFailureTask,site:LiteralFailureSite,deployed:ProductionProof):string|null{
  if(task.status!=='completed'||!task.id||task.siteId!==site.id||site.status!=='active'||site.repository!==task.repo||
     site.deploymentProvider!=='cloudflare_pages'||task.executionClaim!==null||task.deliveryHandoff?.state!=='merged'||
     (task.gitOperationCheckpoint!==null&&task.gitOperationCheckpoint?.phase!=='handed_off')||
     !exactUtcInstant(task.completedAt)||!(/^[a-f0-9]{40}$/.test(task.resultCommitSha??''))||
     !/^[a-f0-9]{40}$/.test(deployed.sha)||!pagesId(deployed.pagesDeploymentId)||
     task.deploymentVerification.legacyPagesAliasBinding!=null||
     !Array.isArray(task.targetUrls)||task.targetUrls.length!==1||!Array.isArray(task.acceptanceChecks)||!task.acceptanceChecks.length)return null;
  const deployedAt=exactUtcInstant(deployed.at);
  if(!deployedAt)return null;
  try{
    const raw=task.targetUrls[0],u=new URL(raw),origin=new URL(site.productionUrl);
    if(u.href!==raw||u.protocol!=='https:'||u.origin!==origin.origin||u.host!==u.hostname||u.username||u.password||
       u.search||u.hash||/[?#]/.test(raw)||u.pathname==='/'||u.pathname.startsWith('//')||/\.xml(?:\.gz)?\/?$/i.test(u.pathname)||
       origin.protocol!=='https:'||origin.host!==origin.hostname||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||
       !task.acceptanceChecks.every(c=>c&&c.url===raw&&typeof c.containsText==='string'&&c.containsText.trim()&&
         Array.isArray(c.internalLinks)&&c.internalLinks.every((l:unknown)=>typeof l==='string')))return null;
    const scope=createHash('sha256').update(JSON.stringify([task.id,task.siteId,task.repo,task.resultCommitSha,task.completedAt,site.productionUrl,
      raw,task.acceptanceChecks.map(c=>[c.url,c.containsText,c.internalLinks])])).digest('hex');
    return LITERAL_FAILURE+'; pagesDeployment='+deployed.pagesDeploymentId+'; deployedAt='+deployedAt+'; scope='+scope;
  }catch{return null;}
}
export const LITERAL_FAILURE_MAX_SKIP_MS = 48 * 60 * 60 * 1000;
export function settledLiteralFailureAge(task:LiteralFailureTask,site:LiteralFailureSite,deployed:ProductionProof,now:number):number|null{
  const receipt=task.deploymentVerification;
  if(receipt.status!=='failed'||receipt.productionUrl!==site.productionUrl||
     receipt.deployedCommitSha!==deployed.sha||!Number.isFinite(now))return null;
  const checked=exactUtcInstant(receipt.checkedAt),at=exactUtcInstant(deployed.at);
  if(!checked||!at||at>checked||Date.parse(checked)>now)return null;
  const expected=boundLiteralFailureDetail(task,site,deployed);
  return expected!==null&&receipt.detail===expected?now-Date.parse(checked):null;
}
export function unchangedSettledLiteralFailure(task:LiteralFailureTask,site:LiteralFailureSite,deployed:ProductionProof,now:number):boolean{
  const age=settledLiteralFailureAge(task,site,deployed,now);
  // A daily fixed slot can miss the same half of a rotating backlog forever.
  // Do not suppress any selected task once its last real check is 48h old.
  return age!==null&&age<LITERAL_FAILURE_MAX_SKIP_MS;
}

type PublicationAttemptIdentity = {
  id: string;
  revision: number;
  repo: string;
  siteId: string;
  status: string;
  resultCommitSha: string | null;
  deploymentVerification: { status: string };
};

/** A probe is evidence for its exact Task snapshot, not a later revision. */
export function publicationAttemptStillCurrent(initial: PublicationAttemptIdentity, current: PublicationAttemptIdentity): boolean {
  return initial.status === 'completed'
    && initial.deploymentVerification.status !== 'verified'
    && current.status === 'completed'
    && current.deploymentVerification.status !== 'verified'
    && current.id === initial.id
    && current.repo === initial.repo
    && current.siteId === initial.siteId
    && current.resultCommitSha === initial.resultCommitSha
    && current.revision === initial.revision;
}

/** A verified receipt may be enriched only by one explicitly requested exact
 * publication check, never by routine backlog polling. Do not infer bindings
 * from the legacy display detail. */
export function needsLegacyPagesBinding(task:{
  status:string;targetUrls:string[];acceptanceChecks?:unknown[];
  deploymentVerification:{status:string;checkedAt?:string|null;productionUrl?:string|null;
    deployedCommitSha?:string|null;legacyPagesAliasBinding?:unknown}
}):boolean {
  const v=task.deploymentVerification;
  if(task.status!=='completed'||v.status!=='verified'||v.legacyPagesAliasBinding!=null
      ||!v.checkedAt||!Number.isFinite(Date.parse(v.checkedAt))
      ||!v.productionUrl||!/^[a-f0-9]{40}$/.test(v.deployedCommitSha??'')
      ||task.acceptanceChecks?.length) return false;
  try{
    const origin=new URL(v.productionUrl).origin;
    const foreign=task.targetUrls.filter(raw=>new URL(raw).origin!==origin);
    return foreign.length>0&&foreign.every(raw=>{
      const u=new URL(raw);
      return /^https:\/\/[a-z0-9-]+\.pages\.dev$/.test(u.origin)
        &&legacyPagesHtmlTarget(raw,v.productionUrl!,u.origin,false)!==null;
    });
  }catch{return false;}
}
export function aliasEnrichmentStillCurrent(initial:PublicationAttemptIdentity & {
  targetUrls:string[]; acceptanceChecks?:unknown[];
  deploymentVerification:{status:string;checkedAt?:string|null;productionUrl?:string|null;deployedCommitSha?:string|null;legacyPagesAliasBinding?:unknown}
}, current:typeof initial):boolean{
  return needsLegacyPagesBinding(initial)&&needsLegacyPagesBinding(current)
    &&initial.id===current.id&&initial.revision===current.revision&&initial.siteId===current.siteId
    &&initial.repo===current.repo&&initial.resultCommitSha===current.resultCommitSha
    &&JSON.stringify(initial.targetUrls)===JSON.stringify(current.targetUrls)
    // Firestore map field order is not stable between reads. Preserve exact
    // semantic equality, including every field/value/type and array order.
    &&isDeepStrictEqual(initial.deploymentVerification,current.deploymentVerification);
}

/** A paused or rebound site is not an eligible scheduled publication target.
 * Keep its pending receipt intact; if reactivated it becomes eligible again.
 * Duplicate registry identity is ambiguous and must not be accepted.
 */
export function activePublicationTasks<T extends {siteId:string; repo:string}>(
  tasks: readonly T[], sites: readonly {id:string; repository:string; status:string}[]
): T[] {
  const byId = new Map<string, (typeof sites)[number] | null>();
  for (const site of sites) byId.set(site.id, byId.has(site.id) ? null : site);
  return tasks.filter(task => {
    const site = byId.get(task.siteId);
    return site?.status === 'active' && site.repository === task.repo;
  });
}

// Rotate across the same durable pending/failed queue rather than repeatedly
// retrying the oldest failed proofs. No extra Firestore cursor/write is needed.
export function duePublicationBatch<T extends { id: string; completedAt?: string | null; deploymentVerification: { checkedAt?: string | null } }>(
  tasks: T[], now: number, limit: number, intervalMs = 2 * 60 * 60 * 1000
): T[] {
  const due = tasks.filter(task => {
    const checkedAt = task.deploymentVerification.checkedAt;
    return !checkedAt || !Number.isFinite(Date.parse(checkedAt))
      || now - Date.parse(checkedAt) >= 86_400_000;
  }).sort((a, b) => String(a.completedAt ?? '').localeCompare(String(b.completedAt ?? '')) || a.id.localeCompare(b.id));
  const count = Math.min(due.length, Math.max(0, Math.floor(limit)));
  if (!count) return [];
  const offset = (Math.floor(now / intervalMs) * count) % due.length;
  return Array.from({ length: count }, (_, i) => due[(offset + i) % due.length]);
}

/** Restrict immediate checks to exact Task IDs emitted by the merge controller. */
export function publicationTargetIds(input: string | undefined, limit = 10): string[] {
  if (!input?.trim()) return [];
  const values = input.split(',').map(value => value.trim());
  if (values.length > limit || values.some(value => !/^[a-zA-Z0-9_-]{1,100}$/.test(value))) {
    throw Error('Invalid immediate publication Task IDs');
  }
  return [...new Set(values)];
}

export function isExactPublicationDispatch(eventName: string, eventInputs: unknown): boolean {
  const inputs = eventInputs as { verification_only?: unknown; task_id?: unknown } | null;
  return eventName === 'workflow_dispatch'
    && (inputs?.verification_only === true || inputs?.verification_only === 'true')
    && typeof inputs.task_id === 'string' && inputs.task_id.trim() !== '';
}

/** Validate the workflow_dispatch payload before taking the one-Task path. */
export function publicationDispatchTarget(event: unknown): string {
  const inputs = (event as { inputs?: { verification_only?: unknown; task_id?: unknown } } | null)?.inputs;
  if ((inputs?.verification_only !== 'true' && inputs?.verification_only !== true) || typeof inputs.task_id !== 'string') {
    throw Error('Expected a verification-only dispatch with one SEO Task ID');
  }
  const [id] = publicationTargetIds(inputs.task_id, 1);
  if (!id) throw Error('Expected a verification-only dispatch with one SEO Task ID');
  return id;
}

/** A bounded wait; even an accidentally huge configuration cannot hold Actions indefinitely. */
export function publicationWaitBudget(value: string | undefined): number {
  const duration = Number(value ?? '240000');
  if (!Number.isFinite(duration) || duration < 0) throw Error('Invalid publication wait budget');
  return Math.min(240_000, Math.trunc(duration));
}
