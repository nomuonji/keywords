export type PagesProject = {
  name: string;
  subdomain?: string;
  domains?: string[];
  source?: { type?: string; config?: { owner?: string; repo_name?: string } };
  production_branch?: string;
  canonical_deployment?: PagesDeployment | null;
};

export type PagesDeployment = {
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

export type ProductionProof = {sha: string; at: string; legacyPagesOrigin?: string; providerDetail?: string};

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
    &&JSON.stringify(initial.deploymentVerification)===JSON.stringify(current.deploymentVerification);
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
