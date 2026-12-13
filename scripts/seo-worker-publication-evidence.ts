import type { ProductionProof } from './seo-publication-evidence.js';

// Free Consult is a combined Astro + Worker application, not a Pages project.
// The exact repository/domain binding is established by its wrangler.toml and
// the live Cloudflare custom-domain/production-build APIs. Do not infer this
// provider for an arbitrary registry "other" site.
export const FREE_CONSULT_WORKER = {
  repo: 'nomuonji/free-consult-blog',
  origin: 'https://consult.antonbase.com/',
  hostname: 'consult.antonbase.com',
  script: 'free-consult-blog'
} as const;
type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Obj : {};
const arr = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const sha = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const timestamp = (value: unknown): number => typeof value === 'string' ? Date.parse(value) : NaN;

function domainMatches(response: unknown): boolean {
  const data = obj(response), info = obj(data.result_info), domains = arr(data.result);
  const domain = obj(domains[0]);
  return data.success === true && info.page === 1 && info.count === 1
    && info.total_count === 1 && domains.length === 1
    && domain.hostname === FREE_CONSULT_WORKER.hostname && domain.enabled === true
    && domain.environment === 'production' && domain.service === FREE_CONSULT_WORKER.script;
}

function currentDeployment(response: unknown): {id:string; version:string; created:string} | null {
  const data = obj(response), info = obj(data.result_info), rows = arr(obj(data.result).deployments);
  if (data.success !== true || info.page !== 1 || info.per_page !== 2
      || info.count !== rows.length || !Number.isSafeInteger(info.total_count)
      || Number(info.total_count) < 1 || rows.length !== Math.min(2, Number(info.total_count))) return null;
  const latest = obj(rows[0]), version = obj(arr(latest.versions)[0]);
  const date = timestamp(latest.created_on);
  // Cloudflare returns latest deployments first. Reject ambiguous, malformed,
  // or unexpectedly ordered results rather than selecting a historical success.
  if (!uuid(latest.id) || typeof latest.created_on !== 'string' || !Number.isFinite(date)
      || (rows.length === 2 && !(timestamp(obj(rows[1]).created_on) < date))
      || latest.strategy !== 'percentage' || arr(latest.versions).length !== 1
      || version.percentage !== 100 || !uuid(version.version_id)) return null;
  return {id:latest.id, version:version.version_id, created:latest.created_on};
}

/** Read the currently serving version, then the provider build keyed by that
 * version. A build alone, historical successful version, split rollout or
 * unbound/preview build is not proof. The existing token is read-only here. */
export async function freeConsultWorkerProduction(
  task: {repo:string; resultCommitSha:string|null},
  read: (path:string)=>Promise<unknown>,
  compare: (repository:string, base:string, head:string)=>Promise<{status:string}>
): Promise<ProductionProof | null> {
  const worker = FREE_CONSULT_WORKER;
  if (task.repo !== worker.repo || !sha(task.resultCommitSha)) return null;
  const domainPath = '/workers/domains?hostname=' + encodeURIComponent(worker.hostname);
  const deploymentPath = '/workers/scripts/' + worker.script + '/deployments?page=1&per_page=2';
  if (!domainMatches(await read(domainPath))) return null;
  const deployment = currentDeployment(await read(deploymentPath));
  if (!deployment) return null;
  const response = obj(await read('/builds/builds?version_ids=' + deployment.version));
  const builds = obj(obj(response.result).builds);
  if (response.success !== true || Object.keys(builds).length !== 1) return null;
  const build = obj(builds[deployment.version]), metadata = obj(build.build_trigger_metadata);
  const trigger = obj(build.trigger), connection = obj(trigger.repo_connection);
  const repoMatches = (record:Obj) => record.provider_type === 'github'
    && record.provider_account_name === 'nomuonji' && record.repo_name === 'free-consult-blog';
  if (build.status !== 'stopped' || build.build_outcome !== 'success' || !uuid(build.build_uuid)
      || build.preview_url || build.pull_request || !repoMatches(metadata) || !repoMatches(connection)
      || trigger.deleted_on || connection.deleted_on
      || metadata.branch !== 'main' || !['push','push_event'].includes(String(metadata.build_trigger_source))
      || !sha(metadata.commit_hash) || !Number.isFinite(timestamp(build.created_on))
      || typeof build.stopped_on !== 'string' || !Number.isFinite(timestamp(build.stopped_on))
      || timestamp(build.created_on) > timestamp(deployment.created)
      || timestamp(build.stopped_on) < timestamp(deployment.created)) return null;
  const commit = metadata.commit_hash;
  if (commit !== task.resultCommitSha
      && (await compare(task.repo,task.resultCommitSha,commit)).status !== 'ahead') return null;
  // Detect route changes / rollbacks during the proof collection.
  if (!domainMatches(await read(domainPath))) return null;
  const finalDeployment = currentDeployment(await read(deploymentPath));
  if (!finalDeployment || finalDeployment.id !== deployment.id
      || finalDeployment.version !== deployment.version || finalDeployment.created !== deployment.created) return null;
  return {sha:commit,at:build.stopped_on,
    providerDetail:'Cloudflare Workers deployment='+deployment.id+'; version='+deployment.version+'; build='+build.build_uuid};
}
