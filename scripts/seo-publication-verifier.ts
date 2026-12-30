import { completeDescendantPaths, descendantScopeUnchanged, descendantPrScope, descendantCandidate, descendantDigest, exactImprovHistoricalCandidate, improvHistoricalRowProof, witnessedDescendantPublication, type DescendantObservation, exactJobWorldNoEditCandidate, JOBWORLD_NO_EDIT_SHA, JOBWORLD_NO_EDIT_DEPLOYMENT, JOBWORLD_NO_EDIT_DEPLOYED_AT, witnessedJobWorldNoEdit, type NoEditObservation } from '../packages/commands/src/seo-descendant-publication.js';
import { linkIdentity, generatedAnchorDestinations } from './seo-anchor-evidence.js';
import { createHash } from 'node:crypto';
import { jobWorldProfileText } from '../packages/commands/src/editorial-job-profile.js';
import { requiredPublicExtractorVersion } from '../packages/commands/src/editorial-repair-queue.js';
import { JOBWORLD_J82_RECOVERY_ID, type JobWorldJ82PublicEvidence } from '../packages/commands/src/seo-miai-merged-recovery.js';
import { FREE_CONSULT_WORKER, freeConsultWorkerProduction } from './seo-worker-publication-evidence.js';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  seoTaskList, seoTaskGet, seoTaskUpdate, siteRegistryGet, siteRegistryList,
  optimizationEventList, optimizationEventUpdate
} from '../packages/commands/src/remote-site-operations.js';
import { verifiedLegacyPagesTargets, type LegacyPagesAliasBinding } from '../packages/commands/src/editorial-legacy-pages-binding.js';
import { hasRecordedSeoTaskRefusal } from '../packages/commands/src/seo-task-refusal.js';
import type { SeoTaskRecord } from '../packages/db/src/site-operations-schema.js';
import { reportFirestoreQuota } from './seo-delivery-throughput.js';
import { isSitemapTarget, sitemapXmlContentType, verifySitemapTarget, verifySitemapCompanions, robotsNoindex } from './seo-sitemap-evidence.js';

const publicationQuotaBlocked = (error: unknown) => reportFirestoreQuota(error, line => {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
});
import {
  activePublicationTasks, boundLiteralFailureDetail, unchangedSettledLiteralFailure, settledLiteralFailureAge, LITERAL_FAILURE_MAX_SKIP_MS, boundGitHubPagesProject, boundLegacyPagesOrigin, completedProductionPagesDeployment, duePublicationBatch, exactGitHubPagesProduction,
  exactUtcInstant, sameDescendantPagesDeployment, legacyPagesHtmlTarget, publicationAttemptStillCurrent, needsLegacyPagesBinding, aliasEnrichmentStillCurrent, publicationDispatchTarget, publicationTargetIds, publicationWaitBudget, type PagesProject, type ProductionProof
} from './seo-publication-evidence.js';

const token = process.env.SEO_DELIVERY_GITHUB_TOKEN?.trim() ?? '';
const proofToken = process.env.SEO_PUBLICATION_GITHUB_TOKEN?.trim() || token;
const api = (repo: string, path: string) => `https://api.github.com/repos/${repo}${path}`;
const headers = { accept: 'application/vnd.github+json', authorization: `Bearer ${proofToken}`, 'x-github-api-version': '2022-11-28' };

async function gh<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw Error(`GitHub deployment evidence HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

// GITHUB_TOKEN is scoped to the central repository, not managed private
// repositories. The existing delivery credential already performs the same
// GitHub Contents comparison for those repositories in the controller.
// Use it only for this fixed read endpoint, never as a retry after a denial.
export async function comparePublicationCommits(
  repository: string, base: string, head: string,
  repositoryToken: string = token || proofToken
): Promise<{ status: string; changedPaths?:string[]; changedDigest?:string }> {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)
      || repository.split('/').some(part => part === '.' || part === '..')
      || !/^[a-f0-9]{40}$/.test(base) || !/^[a-f0-9]{40}$/.test(head)) {
    throw Error('Invalid publication comparison identity');
  }
  if (!repositoryToken) throw Error('Publication comparison credential is unavailable');
  const response = await fetch(api(repository, `/compare/${base}...${head}`), {
    method: 'GET', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { ...headers, authorization: `Bearer ${repositoryToken}` }
  });
  if (!response.ok) throw Error(`GitHub commit comparison HTTP ${response.status}`);
  const result = await response.json() as { status?: string; ahead_by?: number; behind_by?: number };
  // An ancestry proof requires both relation and the expected numeric shape.
  if (result.status === 'ahead' && Number.isSafeInteger(result.ahead_by)
      && result.ahead_by! > 0 && result.behind_by === 0) {
    const paths=response.headers.get('link')?.includes('rel="next"')?null:completeDescendantPaths(result,base,head);
    return {status:'ahead',...(paths!==null?{changedPaths:paths,changedDigest:descendantDigest((result as any).files.map((f:any)=>({filename:f.filename,status:f.status,sha:f.sha})).sort((a:any,b:any)=>a.filename<b.filename?-1:a.filename>b.filename?1:0))}:{})};
  }
  if (result.status === 'identical' && result.ahead_by === 0 && result.behind_by === 0) return { status: 'identical' };
  return { status: 'unproven' };
}

async function successfulDeployment(task: Pick<SeoTaskRecord, 'repo' | 'resultCommitSha'>): Promise<{ sha: string; at: string } | null> {
  if (!task.resultCommitSha || !/^[a-f0-9]{40}$/.test(task.resultCommitSha)) return null;
  const deployments = await gh<Array<{ id: number; sha: string; environment: string; created_at: string }>>(
    api(task.repo, '/deployments?environment=production&per_page=20')
  );
  for (const item of deployments) {
    if (!/^[a-f0-9]{40}$/.test(item.sha)) continue;
    const relation = item.sha === task.resultCommitSha ? 'identical'
      : (await comparePublicationCommits(task.repo, task.resultCommitSha, item.sha)).status;
    if (relation !== 'identical' && relation !== 'ahead') continue;
    const statuses = await gh<Array<{ state: string; created_at: string }>>(
      api(task.repo, `/deployments/${item.id}/statuses?per_page=1`)
    );
    if (statuses[0]?.state === 'success') return { sha: item.sha, at: statuses[0].created_at };
  }
  return null;
}


// Cloudflare Pages is the actual deployment provider for most managed sites.
// GitHub Deployments is not populated by every Pages integration, so checking
// only GitHub leaves otherwise published Tasks pending indefinitely.
const cloudflareAccountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
const cloudflareApiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
const pagesApi = (path: string) => `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccountId}/pages${path}`;

import { readCompletePagesProjects, type PagesResultInfo } from '../packages/commands/src/cloudflare-pages-pagination.js';

async function cloudflareResponse<T>(path: string): Promise<{ result: T; result_info?: PagesResultInfo }> {
  const response = await fetch(pagesApi(path), {
    headers: { authorization: `Bearer ${cloudflareApiToken}`, accept: 'application/json' },
    redirect: 'error', signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) {
    // Include only Cloudflare numeric error codes in Actions logs, never
    // request headers, credentials, account IDs or arbitrary API error text.
    const failure = await response.json().catch(() => null) as { errors?: Array<{ code?: number }> } | null;
    const codes = (failure?.errors ?? []).map(error => error.code).filter(code => typeof code === 'number');
    throw Error(`Cloudflare Pages HTTP ${response.status}${codes.length ? ` codes=${codes.join(',')}` : ''}`);
  }
  const data = await response.json() as { success: boolean; result: T; result_info?: PagesResultInfo };
  if (!data.success || data.result === undefined) throw Error('Cloudflare Pages reported an unsuccessful response');
  return data;
}

async function cloudflare<T>(path: string): Promise<T> {
  return (await cloudflareResponse<T>(path)).result;
}

async function readPagesProjects(): Promise<PagesProject[]> {
  return readCompletePagesProjects<PagesProject>((page, perPage) =>
    cloudflareResponse<PagesProject[]>(`/projects?page=${page}&per_page=${perPage}`));
}

let pagesProjects: Promise<PagesProject[]> | undefined;
function listPagesProjects(): Promise<PagesProject[]> {
  pagesProjects ??= readPagesProjects().catch(error => {
    pagesProjects = undefined;
    throw error;
  });
  return pagesProjects;
}

// Use only the currently canonical deployment of a uniquely bound GitHub
// Pages project. A historical successful deploy cannot prove the live origin.
async function successfulPagesDeployment(task: Pick<SeoTaskRecord, 'repo' | 'resultCommitSha'>, productionUrl: string, explicitCompletionOnly=false): Promise<ProductionProof | null> {
  if (!cloudflareAccountId || !cloudflareApiToken || !task.resultCommitSha || !/^[a-f0-9]{40}$/.test(task.resultCommitSha)) return null;
  const hostname = new URL(productionUrl).hostname;
  const projects = await listPagesProjects();
  const candidate = boundGitHubPagesProject(projects, task.repo, hostname);
  if (!candidate) return null;
  const current = await cloudflare<PagesProject>(`/projects/${encodeURIComponent(candidate.name)}`);
  if (current.name !== candidate.name || !boundGitHubPagesProject([current], task.repo, hostname)) return null;
  const sha = current.canonical_deployment && completedProductionPagesDeployment(current.canonical_deployment);
  if (!sha) return null;
  const proof = exactGitHubPagesProduction(current, sha);
  if (!proof) return null;
  let changedPaths:string[]|undefined,changedDigest:string|undefined;
  if (sha !== task.resultCommitSha) {
    const relation = await comparePublicationCommits(task.repo, task.resultCommitSha, sha);
    if (relation.status !== 'ahead') return null;
    changedPaths=relation.changedPaths;
    changedDigest=relation.changedDigest;
  }
  const legacyPagesOrigin = boundLegacyPagesOrigin(projects, current, task.repo, productionUrl);
  const pagesDeploymentId=current.canonical_deployment?.id;
  const completedAt=current.canonical_deployment?.latest_stage?.ended_on;
  if(explicitCompletionOnly&&(!exactUtcInstant(completedAt)||completedAt!==proof.at))return null;
  const explicit=exactUtcInstant(completedAt)!==null&&completedAt===proof.at;
  const descendant=changedPaths!==undefined&&changedDigest!==undefined&&explicit&&!!current.production_branch;
  return {...proof,...(typeof pagesDeploymentId==='string'?{pagesDeploymentId}:{}),...(legacyPagesOrigin?{legacyPagesOrigin}:{}),
    ...((explicitCompletionOnly||descendant)&&completedAt?{pagesCompletedAt:completedAt}:{}),
    ...(descendant?{descendantChangedPaths:changedPaths,descendantChangedDigest:changedDigest,pagesProjectName:current.name,pagesBranch:current.production_branch}:{})};
}

async function readWorkersProof(path: string): Promise<unknown> {
  // Only the fixed read paths in freeConsultWorkerProduction are used. Never
  // pass the token to a public origin or alternate credential after denial.
  const response = await fetch('https://api.cloudflare.com/client/v4/accounts/'+cloudflareAccountId+path, {
    headers: { authorization: 'Bearer '+cloudflareApiToken, accept:'application/json' },
    redirect:'error', signal:AbortSignal.timeout(12_000)
  });
  if (!response.ok) throw Error('Cloudflare Workers evidence HTTP '+response.status);
  return response.json();
}

export async function productionDeployment(
  task: Pick<SeoTaskRecord, 'id' | 'repo' | 'resultCommitSha'>,
  site: { deploymentProvider: string; productionUrl: string }, explicitCompletionOnly=false
): Promise<ProductionProof | null> {
  try {
    if (task.repo === FREE_CONSULT_WORKER.repo || site.productionUrl === FREE_CONSULT_WORKER.origin) {
      if (task.repo !== FREE_CONSULT_WORKER.repo || site.productionUrl !== FREE_CONSULT_WORKER.origin
          || site.deploymentProvider !== 'other' || !cloudflareAccountId || !cloudflareApiToken) return null;
      return await freeConsultWorkerProduction(task, readWorkersProof, comparePublicationCommits);
    }
    if (site.deploymentProvider === 'cloudflare_pages') {
      // An explicitly registered Pages origin cannot be verified by an
      // unrelated GitHub deployment if Pages binding or proof is missing.
      return await successfulPagesDeployment(task, site.productionUrl, explicitCompletionOnly);
    } else if (site.deploymentProvider === 'other' && task.resultCommitSha && cloudflareAccountId && cloudflareApiToken) {
      const hostname = new URL(site.productionUrl).hostname;
      const repository = task.repo;
      const candidate = boundGitHubPagesProject(await listPagesProjects(), repository, hostname);
      if (candidate) {
        // Read the live project again on every poll: the cached project list can
        // predate the deployment that the immediate verification is waiting for.
        const current = await cloudflare<PagesProject>(`/projects/${encodeURIComponent(candidate.name)}`);
        return current.name === candidate.name && boundGitHubPagesProject([current], repository, hostname)
          ? exactGitHubPagesProduction(current, task.resultCommitSha) : null;
      }
    }
  } catch (error) {
    if (site.deploymentProvider === 'other' || site.deploymentProvider === 'cloudflare_pages') {
      console.warn(`${task.id}: Cloudflare evidence unavailable: ${String(error)}; keeping pending.`);
      return null;
    }
    console.warn(`${task.id}: Cloudflare evidence unavailable: ${String(error)}; trying GitHub deployments.`);
  }
  return successfulDeployment(task);
}

function canonical(html: string): string | null {
  const tag = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map(match => match[0])
    .find(value => /\brel=["']canonical["']/i.test(value));
  return tag?.match(/\bhref=["']([^"']+)["']/i)?.[1] ?? null;
}

function withoutTrailingSlash(path: string): string {
  return path.length > 1 && path.endsWith('/') && !path.endsWith('//') ? path.slice(0, -1) : path;
}

function exactQuery(url: URL): string {
  return url.search || (url.href.endsWith('?') ? '?' : '');
}

async function fetchPublicTarget(target: URL): Promise<{ response: Response; finalUrl: URL }> {
  const visited = new Set<string>();
  const signal = AbortSignal.timeout(10_000);
  const maxRedirects = 3;
  let current = target;
  for (let redirects = 0; ; redirects++) {
    if (visited.has(current.href)) throw Error('public_redirect_loop');
    visited.add(current.href);
    const response = await fetch(current, { redirect: 'manual', signal });
    if (![301, 302, 303, 307, 308].includes(response.status)) {
      if (response.redirected || response.url !== current.href) throw Error('public_response_url_mismatch');
      return { response, finalUrl: current };
    }
    const location = response.headers.get('location');
    if (redirects === maxRedirects || !location) throw Error('public_redirect_limit_or_missing_location');
    const next = new URL(location, current);
    if (next.origin !== target.origin || next.username || next.password || next.href.includes('#')) {
      throw Error('public_redirect_outside_site');
    }
    if (withoutTrailingSlash(next.pathname) !== withoutTrailingSlash(target.pathname) || exactQuery(next) !== exactQuery(target)) {
      throw Error('public_redirect_target_mismatch');
    }
    current = next;
  }
}

export async function hasCompleteVerifiedReceipt(
  requestedId: string,
  task: Pick<SeoTaskRecord, 'id' | 'repo' | 'status' | 'resultCommitSha' | 'deploymentVerification'>,
  registeredSite: { status: string; repository: string; productionUrl: string },
  expectedSiteId: string,
  actualSiteId: string,
  compareCommits: (repository: string, base: string, head: string) => Promise<{ status?: string }> = comparePublicationCommits
): Promise<boolean> {
  const receipt = task.deploymentVerification;
  if (task.id !== requestedId || task.status !== 'completed'
      || task.repo !== registeredSite.repository
      || registeredSite.status !== 'active' || actualSiteId !== expectedSiteId
      || receipt.status !== 'verified'
      || !/^[a-f0-9]{40}$/.test(task.resultCommitSha ?? '')
      || !/^[a-f0-9]{40}$/.test(receipt.deployedCommitSha ?? '')
      || !receipt.checkedAt || !Number.isFinite(Date.parse(receipt.checkedAt))
      || receipt.productionUrl !== registeredSite.productionUrl
      || !receipt.detail.includes(`deployment=${receipt.deployedCommitSha}`)) return false;
  if (receipt.deployedCommitSha === task.resultCommitSha) return true;
  try {
    const relation = await compareCommits(task.repo, task.resultCommitSha!, receipt.deployedCommitSha!);
    return relation.status === 'ahead';
  } catch {
    return false;
  }
}

type PublicHtmlObserver=(target:string,html:string,finalUrl:URL,response:Response)=>void;
// Optional internal observer consumes the SAME actual public response; none
// of the existing callers opt in. The J82 wrapper alone requests it.
export async function publicEvidence(task: Pick<SeoTaskRecord, 'acceptanceChecks' | 'targetUrls'> & Partial<Pick<SeoTaskRecord, 'id' | 'repo' | 'siteId'>>, productionUrl: string, legacyPagesOrigin?: string, observedAliases?: {sourceUrl:string;targetUrl:string}[], observeHtml?: PublicHtmlObserver): Promise<string> {
  const checks = task.acceptanceChecks ?? [];
  if (!task.targetUrls.length) throw Error('missing_target_urls');
  const origin = new URL(productionUrl).origin;
  const sitemapPages = new Set<string>();
  const companions: {raw:string; noindex:boolean}[] = [];
  let sitemapCount = 0;
  const mapped: string[] = [];
  const exactMappings: {sourceUrl:string;targetUrl:string}[] = [];
  for (const raw of task.targetUrls) {
    let url = new URL(raw);
    if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password || url.href.includes('#')) {
      const replacement = !isSitemapTarget(raw) && legacyPagesHtmlTarget(raw, productionUrl, legacyPagesOrigin, checks.length > 0);
      if (!replacement || replacement.origin !== origin || replacement.pathname !== url.pathname) throw Error('target_outside_registered_site');
      mapped.push(raw + ' -> ' + replacement.href);
      exactMappings.push({sourceUrl:raw,targetUrl:replacement.href});
      url = replacement;
    }
    const accepted = checks.filter(check => check.url === raw);
    if (isSitemapTarget(raw)) {
      const pages = await verifySitemapTarget(raw, async child => {
        const {response} = await fetchPublicTarget(child);
        if (!response.ok || !sitemapXmlContentType(response.headers.get('content-type'))) throw Error(`public_sitemap_http_or_content_type_${response.status}`);
        return response.text();
      }, accepted);
      pages.forEach(page => sitemapPages.add(page));
      sitemapCount++;
      continue;
    }
    // Legacy tasks may have no Manager text assertions. Verify actual live HTML
    // and canonical anyway; optional text/link assertions run when provided.
    const { response, finalUrl } = await fetchPublicTarget(url);
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) throw Error(`public_http_${response.status}`);
    const fullHtml = await response.text();
    const html = fullHtml.slice(0, 2_000_000);
    if(observeHtml&&fullHtml.length!==html.length)throw Error('historical_full_public_body_truncated');
    if (html.length < 300 || !/<(?:main|article|body)\b/i.test(html)) throw Error('public_body_missing');
    const actual = canonical(html);
    if (!actual || new URL(actual, finalUrl).href !== finalUrl.href) throw Error('public_canonical_mismatch');
    companions.push({raw, noindex: robotsNoindex(html) || /(?:^|[\s,])(?:noindex|none)(?:$|[\s,])/i.test(response.headers.get('x-robots-tag') ?? '')});
    const destinations = generatedAnchorDestinations(html, finalUrl.href);
    for (const check of accepted) {
      if (!html.includes(check.containsText)) throw Error('public_acceptance_text_missing');
      for (const link of check.internalLinks) {
        const expected = linkIdentity(link, finalUrl.href);
        if (!expected || !destinations.has(expected)) throw Error('public_internal_link_missing');
      }
    }
    observeHtml?.(raw,html,finalUrl,response);
  }
  if (sitemapCount) verifySitemapCompanions(sitemapPages, companions, task);
  observedAliases?.push(...exactMappings);
  const aliasReceipt = mapped.length ? '; bound legacy Pages HTML targets: ' + mapped.join(', ') : '';
  return `public HTTP/body/canonical passed for ${companions.length} HTML target(s); ${sitemapCount} sitemap XML target(s) checked; ${checks.length ? 'explicit text/link acceptance checked' : 'no manager text assertions configured'}` + aliasReceipt;
}
/** Exact two-profile delivery identity; never scores, and captures each
 * canonical body from the same one HTTP read used for acceptance. */
export async function jobWorldJ82PublicEvidence(task:SeoTaskRecord,origin:string):Promise<JobWorldJ82PublicEvidence>{
  const urls=['https://job.antonbase.com/jobs/rope-access-technician','https://job.antonbase.com/jobs/sewer-pipe-inspector'];
  if(task.id!==JOBWORLD_J82_RECOVERY_ID||task.siteId!=='wiki-job-world'||task.repo!=='nomuonji/job-world'||
    origin!=='https://job.antonbase.com/'||JSON.stringify(task.targetUrls)!==JSON.stringify(urls))
    throw Error('historical_public_scope_mismatch');
  const bodyHashes:Record<string,string>={};
  const detail=await publicEvidence(task,origin,undefined,undefined,(raw,html,finalUrl,response)=>{
    if(!urls.includes(raw)||Object.hasOwn(bodyHashes,raw)||finalUrl.href!==raw||response.status!==200||
      robotsNoindex(html)||/(?:^|[\s,;:])(?:noindex|none)(?:$|[\s,;:])/i.test(response.headers.get('x-robots-tag')??'')||
      requiredPublicExtractorVersion(raw)!=='job-world-profile-v1')throw Error('historical_public_identity_mismatch');
    const text=jobWorldProfileText(html,raw);
    if(!text)throw Error('historical_public_reading_body_unproven');
    bodyHashes[raw]=createHash('sha256').update(text).digest('hex');
  });
  if(!urls.every(u=>Object.hasOwn(bodyHashes,u)))throw Error('historical_public_body_missing');
  return {detail,bodyHashes,bodyExtractorVersion:'job-world-profile-v1'};
}


async function connectEvent(task: SeoTaskRecord, publishedAt: string) {
  for (const articleId of task.articleIds.slice(0, 5)) {
    const events = (await optimizationEventList({ siteId: task.siteId, articleId, phase: 'proposed', limit: 20 })).items;
    const matches = events.filter(event => event.afterCommit === task.resultCommitSha || event.afterCommit === task.deliveryHandoff.headSha);
    if (matches.length !== 1) continue; // do not guess a relation from article ID alone
    const event = matches[0];
    await optimizationEventUpdate({
      id: event.id, expectedRevision: event.revision, phase: 'implemented',
      changedAt: publishedAt,
      evaluateAfter: new Date(Date.parse(publishedAt) + 14 * 86_400_000).toISOString()
    });
  }
}

// Only the already-authenticated managed repository read credential, with the
// same fixed GET/redirect semantics as the existing comparison. No retries
// or alternate transport after a denial.
async function descendantGit<T>(repository:string,suffix:string):Promise<T|null>{
 const repositoryToken=token||proofToken;
 if(!repositoryToken||!/^[-.\w]+\/[-.\w]+$/.test(repository))return null;
 const r=await fetch(api(repository,suffix),{method:'GET',headers:{...headers,authorization:'Bearer '+repositoryToken},redirect:'error',signal:AbortSignal.timeout(10_000)});
 if(!r.ok||r.headers.get('link')?.includes('rel="next"'))return null;
 return r.json() as Promise<T>;
}
type DescendantFacts={sourceDigest:string;sourceScope:'unchanged_paths'|'improv_day_row'};
async function actualDescendantPr(task:SeoTaskRecord,proof:ProductionProof):Promise<{pr:any;files:any[]}|null>{
 const n=task.deliveryHandoff.prNumber;
 if(!n||!proof.pagesBranch)return null;
 const pr=await descendantGit<any>(task.repo,'/pulls/'+n);
 if(!pr||pr.changed_files!==task.gitOperationCheckpoint?.paths.length)return null;
 const files=await descendantGit<any[]>(task.repo,'/pulls/'+n+'/files?per_page=100');
 return files&&descendantPrScope(task,pr,files,proof.pagesBranch)?{pr,files}:null;
}
async function canonicalDescendantStillCurrent(task:SeoTaskRecord,productionUrl:string,proof:ProductionProof):Promise<boolean>{
 if(!proof.pagesProjectName)return false;
 const current=await cloudflare<PagesProject>('/projects/'+encodeURIComponent(proof.pagesProjectName));
 return sameDescendantPagesDeployment(current,task.repo,productionUrl,proof);
}
async function observeGenericDescendant(task:SeoTaskRecord,productionUrl:string,deployed:ProductionProof):Promise<DescendantFacts|'changed'|null>{
 // Most releases are the exact SHA. Do not make extra requests on those, on
 // ambiguous compare responses, changed touched paths, or noneligible Tasks.
 if(!descendantCandidate(task,productionUrl)||deployed.sha===task.resultCommitSha||!deployed.pagesCompletedAt||
  !deployed.pagesDeploymentId||!deployed.descendantChangedDigest||!descendantScopeUnchanged(task.gitOperationCheckpoint?.paths,deployed.descendantChangedPaths))return null;
 const pr=await actualDescendantPr(task,deployed);
 if(!pr)return null;
 if(!await canonicalDescendantStillCurrent(task,productionUrl,deployed))return 'changed';
 return {sourceScope:'unchanged_paths',sourceDigest:descendantDigest({result:task.resultCommitSha,deployed:deployed.sha,
  paths:task.gitOperationCheckpoint!.paths,changes:deployed.descendantChangedPaths,changedDigest:deployed.descendantChangedDigest,pr:pr.pr.number,files:pr.files.map(f=>({filename:f.filename,status:f.status,sha:f.sha}))})};
}
function descendantObservation(facts:DescendantFacts,proof:ProductionProof,mode:DescendantObservation['mode'],observedAt:string):DescendantObservation{
 return {version:1,mode,observedAt,observedDeploymentSha:proof.sha,pagesDeploymentId:proof.pagesDeploymentId!,deployedAt:proof.pagesCompletedAt!,...facts};
}

// One explicitly reviewed old *completed* task, not a generic backfill.
// Its historic release was already verified. Only enrich its existing
// ownership proof; never write a new release timestamp or a native score.
export async function enrichExactImprovHistoricalOwnership(task:SeoTaskRecord):Promise<boolean>{
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='nomuonji/keywords'||
  process.env.GITHUB_REF!=='refs/heads/main'||process.env.GITHUB_EVENT_NAME!=='push'||process.env.GITHUB_WORKFLOW!=='seo-delivery-controller'||process.env.SEO_DELIVERY_DRY_RUN==='1'||
  !exactImprovHistoricalCandidate(task))return false;
 const site=await siteRegistryGet({id:task.siteId});
 if(site.status!=='active'||site.repository!==task.repo||site.productionUrl!=='https://miai.antonbase.com/'||site.deploymentProvider!=='cloudflare_pages')return false;
 const old=task.deploymentVerification,proof=await productionDeployment(task,site,true);
 if(!proof||proof.sha!=='979e725714a5179a6b6068b6f2f28ddfac103a0e'||!proof.pagesCompletedAt||!proof.pagesDeploymentId||
  !proof.descendantChangedPaths)return false;
 // Historical and current deployments must each be real descendants. The
 // reviewed renderer and data-loader have not changed; shared data siblings
 // may differ, so independently compare only the exact target record below.
 const routePaths=['src/pages/deai-wa-saiaku/[id].astro','src/lib/offlineEncounters.ts'];
 const past=await comparePublicationCommits(task.repo,task.resultCommitSha!,old.deployedCommitSha!);
 if(past.status!=='ahead'||!descendantScopeUnchanged(routePaths,past.changedPaths)||
  !descendantScopeUnchanged(routePaths,proof.descendantChangedPaths))return false;
 const pr=await actualDescendantPr(task,proof);
 if(!pr)return false;
 const files=[];
 for(const ref of [task.resultCommitSha!,old.deployedCommitSha!,proof.sha]){
  const f=await descendantGit<any>(task.repo,'/contents/src/data/worstEncounters.json?ref='+ref);
  if(!f)return false;files.push(f);
 }
 const sourceDigest=improvHistoricalRowProof(files);
 if(!sourceDigest)return false;
 const aliases:{sourceUrl:string;targetUrl:string}[]=[];
 await publicEvidence(task,site.productionUrl,undefined,aliases);
 if(aliases.length||!await canonicalDescendantStillCurrent(task,site.productionUrl,proof))return false;
 const observation=descendantObservation({sourceScope:'improv_day_row',sourceDigest},proof,'historical_ownership_only',new Date().toISOString());
 const unchanged={status:old.status,checkedAt:old.checkedAt,productionUrl:old.productionUrl,deployedCommitSha:old.deployedCommitSha,detail:old.detail};
 const saved=await seoTaskUpdate({id:task.id,expectedRevision:task.revision,deploymentVerification:unchanged},undefined,observation);
 return witnessedDescendantPublication(saved)&&saved.deploymentVerification.checkedAt===old.checkedAt&&saved.deploymentVerification.deployedCommitSha===old.deployedCommitSha;
}

// One independently reviewed existing post-publication audit. Its Task
// scope/evidence is pinned, the actual canonical deployment predates the
// Task, and the existing managed Git credential must confirm the exact
// default branch still points to that commit. No article/native/DB scan.
export async function enrichExactJobWorldNoEditOwnership(task:SeoTaskRecord):Promise<boolean>{
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='nomuonji/keywords'||
  process.env.GITHUB_REF!=='refs/heads/main'||process.env.GITHUB_EVENT_NAME!=='push'||process.env.GITHUB_WORKFLOW!=='seo-delivery-controller'||process.env.SEO_DELIVERY_DRY_RUN==='1'||
  !exactJobWorldNoEditCandidate(task)||!cloudflareAccountId||!cloudflareApiToken)return false;
 const origin='https://job.antonbase.com/',projects=await listPagesProjects();
 const selected=boundGitHubPagesProject(projects,task.repo,new URL(origin).hostname);
 if(!selected)return false;
 const project=await cloudflare<PagesProject>('/projects/'+encodeURIComponent(selected.name));
 const deployed=exactGitHubPagesProduction(project,JOBWORLD_NO_EDIT_SHA);
 if(project.name!==selected.name||!boundGitHubPagesProject([project],task.repo,new URL(origin).hostname)||
   project.production_branch!=='main'||project.canonical_deployment?.id!==JOBWORLD_NO_EDIT_DEPLOYMENT||
   project.canonical_deployment?.latest_stage?.ended_on!==JOBWORLD_NO_EDIT_DEPLOYED_AT||
   !deployed||deployed.at!==JOBWORLD_NO_EDIT_DEPLOYED_AT||!exactUtcInstant(deployed.at)||
   !(Date.parse(deployed.at)<Date.parse(task.createdAt)))return false;
 const gitRepo=await descendantGit<any>(task.repo,'');
 if(gitRepo?.full_name!==task.repo||gitRepo.default_branch!=='main')return false;
 const head=await descendantGit<any>(task.repo,'/git/ref/heads/main');
 if(head?.ref!=='refs/heads/main'||head.object?.type!=='commit'||head.object.sha!==JOBWORLD_NO_EDIT_SHA)return false;
 // Preserve any actual task-bound reference or PR even though the stored
 // audit did not record Git work. Exact empty successful replies only.
 const refs=await descendantGit<unknown[]>(task.repo,'/git/matching-refs/heads/seo/'+encodeURIComponent(task.id));
 if(!Array.isArray(refs)||refs.length!==0)return false;
 const prs=await descendantGit<unknown[]>(task.repo,'/pulls?state=all&per_page=100&head='+encodeURIComponent('nomuonji:seo/'+task.id));
 if(!Array.isArray(prs)||prs.length!==0)return false;
 const proof:ProductionProof={...deployed,pagesDeploymentId:JOBWORLD_NO_EDIT_DEPLOYMENT,pagesCompletedAt:JOBWORLD_NO_EDIT_DEPLOYED_AT,
  pagesProjectName:project.name,pagesBranch:'main'};
 if(!await canonicalDescendantStillCurrent(task,origin,proof))return false;
 const observation:NoEditObservation={version:1,mode:'reviewed_no_edit_ownership',observedAt:new Date().toISOString(),
  observedDeploymentSha:JOBWORLD_NO_EDIT_SHA,pagesDeploymentId:JOBWORLD_NO_EDIT_DEPLOYMENT,deployedAt:JOBWORLD_NO_EDIT_DEPLOYED_AT,
  defaultBranch:'main',defaultHeadSha:JOBWORLD_NO_EDIT_SHA};
 const old=task.deploymentVerification;
 const unchanged={status:old.status,checkedAt:old.checkedAt,productionUrl:old.productionUrl,deployedCommitSha:old.deployedCommitSha,detail:old.detail};
 const saved=await seoTaskUpdate({id:task.id,expectedRevision:task.revision,deploymentVerification:unchanged},undefined,undefined,observation);
 return !!witnessedJobWorldNoEdit(saved)&&saved.deploymentVerification.checkedAt===old.checkedAt&&saved.deploymentVerification.deployedCommitSha===old.deployedCommitSha;
}

type PublicationResult = 'verified' | 'identity_only' | 'pending' | 'failed' | 'skipped';
export async function verify(task: SeoTaskRecord, immediate = false, enrichAlias = false, deferUnchangedFailure = false): Promise<PublicationResult> {
  if (task.status !== 'completed' || (task.deploymentVerification.status === 'verified' && !(enrichAlias&&needsLegacyPagesBinding(task)))) return 'skipped';
  // Enrichment is confined to the explicitly requested immutable previous release.
  if(enrichAlias&&(!needsLegacyPagesBinding(task)||hasRecordedSeoTaskRefusal(task)||task.gitOperationCheckpoint?.phase==='review_required'))return 'skipped';
  const site = await siteRegistryGet({ id: task.siteId });
  if (site.status !== 'active' || site.repository !== task.repo) {
    console.log(`${task.id}: inactive site or repository mismatch; pending.`);
    return 'pending';
  }
  const deployed = await productionDeployment(task, site);
  if (!deployed) {
    console.log(`${task.id}: no successful production deployment with matching/descendant SHA; pending.`);
    return 'pending';
  }
  // Skip only redundant routine probes of a *proved* identical release.
  // The existing daily sweep, exact manual verification, immediate path and
  // a selected task whose actual receipt reached the 48h max skip age
  // always retain ordinary checking, including same-release catch-up.
  const canBindLiteralFailure = (candidate:SeoTaskRecord) => Array.isArray(candidate.history)
    && candidate.history.every(h=>h&&typeof h.event==='string')
    && !hasRecordedSeoTaskRefusal(candidate) && candidate.gitOperationCheckpoint?.phase!=='review_required';
  if(deferUnchangedFailure&&!immediate&&!enrichAlias&&canBindLiteralFailure(task)&&unchangedSettledLiteralFailure(task,site,deployed,Date.now())){
    console.log(`${task.id}: unchanged production deployment; prior literal acceptance failure retained for daily/exact recheck.`);
    return 'skipped';
  }
  if(enrichAlias&&(site.productionUrl!==task.deploymentVerification.productionUrl||!deployed.legacyPagesOrigin)){
    console.log(`${task.id}: existing production origin/alias no longer exact; preserving historical receipt.`);
    return 'skipped';
  }
  // On explicit exact dispatch only, a newer canonical deployment can prove
  // the current Cloudflare project/repository/alias identity, NOT the old
  // article or release. Keep the old verification unchanged and mark the
  // matched paths as identity-only so the reader holds them conservatively.
  if(enrichAlias&&deployed.sha!==task.deploymentVerification.deployedCommitSha){
    const origin=new URL(site.productionUrl).origin;
    const targets:{sourceUrl:string;targetUrl:string}[]=[];
    for(const raw of task.targetUrls){
      if(new URL(raw).origin===origin)continue;
      const mapped=legacyPagesHtmlTarget(raw,site.productionUrl,deployed.legacyPagesOrigin,false);
      if(!mapped||mapped.origin!==origin||mapped.pathname!==new URL(raw).pathname)return 'skipped';
      targets.push({sourceUrl:raw,targetUrl:mapped.href});
    }
    if(!targets.length||!task.resultCommitSha)return 'skipped';
    const current=await seoTaskGet({id:task.id});
    if(!aliasEnrichmentStillCurrent(task,current))return 'skipped';
    const old=task.deploymentVerification;
    const binding:LegacyPagesAliasBinding={version:1,mode:'identity_only',siteId:task.siteId,
      repository:task.repo,resultCommitSha:task.resultCommitSha,deployedCommitSha:old.deployedCommitSha!,
      observedDeploymentSha:deployed.sha,productionUrl:site.productionUrl,checkedAt:old.checkedAt!,
      observedAt:new Date().toISOString(),aliasOrigin:deployed.legacyPagesOrigin!,targets};
    const unchangedVerification={status:old.status,checkedAt:old.checkedAt,productionUrl:old.productionUrl,
      deployedCommitSha:old.deployedCommitSha,detail:old.detail};
    try{
      verifiedLegacyPagesTargets({...task,deploymentVerification:{...unchangedVerification,legacyPagesAliasBinding:binding}},
        task.siteId,task.repo,site.productionUrl);
    }catch{return 'skipped';}
    await seoTaskUpdate({id:task.id,expectedRevision:current.revision,deploymentVerification:unchangedVerification},binding);
    console.log(`${task.id}: verified alias identity only; preserving old release and holding mapped target(s).`);
    return 'identity_only';
  }
  let detail: string;
  const observedAliases: {sourceUrl:string;targetUrl:string}[] = [];
  try {
    detail = await publicEvidence(task, site.productionUrl, deployed.legacyPagesOrigin, observedAliases);
  } catch (error) {
    detail = error instanceof Error ? error.message : String(error);
    if(enrichAlias){
      console.log(`${task.id}: alias proof unavailable; preserving existing verified receipt: ${detail}`);
      return 'skipped';
    }
    const current = await seoTaskGet({ id: task.id });
    // A scheduled failure must not downgrade a verified receipt or write
    // evidence collected for an older result/revision into a newer Task.
    if (!publicationAttemptStillCurrent(task, current)) {
      console.log(`${task.id}: Task changed during publication probe; ignoring stale failure evidence.`);
      return 'skipped';
    }
    const unverifiable = /^(?:missing_|target_outside_registered_site|public_http_(?:429|5\d\d)|fetch failed|this operation was aborted|timeout)/i.test(detail);
    const nextStatus = unverifiable ? 'pending' : 'failed';
    if (immediate) {
      // Pages can report deploy success before the custom-domain body catches
      // up. Don't persist a false failure during the immediate poll window.
      // Scheduled recovery will record a persistent mismatch if it remains.
      console.log(`${task.id}: immediate page evidence not ready (${detail}); keeping pending.`);
      return 'pending';
    }
    const boundFailure = detail==='public_acceptance_text_missing' && nextStatus==='failed' && canBindLiteralFailure(task) && canBindLiteralFailure(current)
      ? boundLiteralFailureDetail(current,site,deployed) : null;
    const persistedDetail = boundFailure ?? detail;
    const checkedAt = new Date().toISOString();
    const age = boundFailure!==null ? settledLiteralFailureAge(current,site,deployed,Date.parse(checkedAt)) : null;
    // Only an actual fresh failed probe renews an otherwise identical receipt
    // after the hard skip deadline. Daily checks before that do not add writes.
    const renewSettled = age!==null&&age>=LITERAL_FAILURE_MAX_SKIP_MS;
    if (renewSettled || current.deploymentVerification.status !== nextStatus || current.deploymentVerification.detail !== persistedDetail
      || (boundFailure!==null&&(current.deploymentVerification.deployedCommitSha!==deployed.sha||current.deploymentVerification.productionUrl!==site.productionUrl))) {
      await seoTaskUpdate({ id: task.id, expectedRevision: current.revision,
        deploymentVerification: { status: nextStatus, checkedAt, productionUrl: site.productionUrl, deployedCommitSha: deployed.sha, detail: persistedDetail }
      });
    }
    console.log(`${task.id}: deployment exists but publication check failed: ${detail}`);
    return nextStatus;
  }
  const current = await seoTaskGet({ id: task.id });
  if (enrichAlias ? !aliasEnrichmentStillCurrent(task,current) : !publicationAttemptStillCurrent(task, current)) {
    console.log(`${task.id}: Task changed during publication probe; ignoring stale success evidence.`);
    return 'skipped';
  }
  if(enrichAlias&&!observedAliases.length)return 'skipped';
  let descendantFacts:DescendantFacts|'changed'|null=null;
  if(!enrichAlias&&!observedAliases.length){
    try{descendantFacts=await observeGenericDescendant(current,site.productionUrl,deployed);}
    catch{console.warn(`${task.id}: exact descendant ownership proof unavailable; no binding.`);}
    if(descendantFacts==='changed'){
      console.log(`${task.id}: canonical deployment changed during verification; stale evidence ignored.`);
      return 'skipped';
    }
  }
  const observedAt=new Date().toISOString();
  const checkedAt=enrichAlias?task.deploymentVerification.checkedAt!:observedAt;
  const deploymentVerification = { status: 'verified' as const, checkedAt,
    productionUrl: site.productionUrl, deployedCommitSha: deployed.sha,
    detail: enrichAlias?task.deploymentVerification.detail:`${detail}; deployment=${deployed.sha}` + (deployed.providerDetail ? '; '+deployed.providerDetail : '') };
  let binding: LegacyPagesAliasBinding|undefined;
  if(observedAliases.length&&deployed.legacyPagesOrigin&&task.resultCommitSha){
    const candidate: LegacyPagesAliasBinding={
      version:1,mode:'release_verified',siteId:task.siteId,repository:task.repo,resultCommitSha:task.resultCommitSha,
      deployedCommitSha:deployed.sha,observedDeploymentSha:deployed.sha,productionUrl:site.productionUrl,checkedAt,observedAt,
      aliasOrigin:deployed.legacyPagesOrigin,targets:observedAliases
    };
    try{
      verifiedLegacyPagesTargets({...task,deploymentVerification:{...deploymentVerification,legacyPagesAliasBinding:candidate}},
        task.siteId,task.repo,site.productionUrl);
      if(!hasRecordedSeoTaskRefusal(task)&&task.gitOperationCheckpoint?.phase!=='review_required')binding=candidate;
    }catch{
      console.warn(`${task.id}: public receipt is valid but exact structured alias binding unavailable.`);
    }
  }
  if(enrichAlias&&!binding)return 'skipped';
  const descendant=descendantFacts&&typeof descendantFacts==='object'?descendantObservation(descendantFacts,deployed,'release_verified',observedAt):undefined;
  await seoTaskUpdate({id:task.id,expectedRevision:current.revision,deploymentVerification}, binding, descendant);
  if(!enrichAlias)await connectEvent(task, deployed.at);
  console.log(`${task.id}: verified ${deployed.sha}; optimization window linked where uniquely matched.`);
  return 'verified';
}


async function verifyNewlyCompletedTasks(ids: string[]) {
  const deadline = Date.now() + publicationWaitBudget(process.env.SEO_PUBLICATION_WAIT_MS);
  const outstanding = new Set(ids);
  const pollInterval = 20_000;
  console.log(`Immediate publication verification for ${outstanding.size} newly merged Task(s).`);
  do {
    for (const id of [...outstanding]) {
      try {
        const task = await seoTaskGet({ id });
        if (task.status !== 'completed' || task.deploymentVerification.status === 'verified') {
          outstanding.delete(id);
          continue;
        }
        const result = await verify(task, true);
        if (result === 'verified' || result === 'skipped' || result === 'failed') outstanding.delete(id);
      } catch (error) {
        if (publicationQuotaBlocked(error)) {
          console.warn('Firestore 429: defer immediate publication checks to scheduled recovery.');
          return;
        }
        console.warn(`${id}: immediate publication evidence unavailable: ${String(error)}`);
        // Missing repository deployment records do not appear by retrying
        // with the same credentials; let scheduled recovery handle this case.
        if (/GitHub deployment evidence HTTP (?:403|404)/.test(String(error))) outstanding.delete(id);
      }
    }
    if (!outstanding.size || Date.now() >= deadline) break;
    const wait = Math.min(pollInterval, Math.max(0, deadline - Date.now()));
    if (!wait) break;
    await new Promise(resolve => setTimeout(resolve, wait));
  } while (outstanding.size);
  if (outstanding.size) {
    console.log(`Immediate publication timeout: ${[...outstanding].join(',')}; left pending for scheduled recovery.`);
  } else {
    console.log('Immediate publication checks complete; no pending poll targets.');
  }
}

async function main() {
if (process.env.SEO_PUBLICATION_EXACT_DISPATCH === '1') {
  if (!token) throw Error('Publication verifier credentials are unavailable');
  const id = publicationDispatchTarget(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf-8')));
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::add-mask::${id}`);
  const task = await seoTaskGet({ id });
  if (task.status !== 'completed') throw Error('Selected SEO Task has not completed');
  const initialIdentity = {
    id: task.id,
    repo: task.repo,
    siteId: task.siteId,
    resultCommitSha: task.resultCommitSha
  };
  if (task.deploymentVerification.status !== 'verified') await verify(task, true);
  else if(needsLegacyPagesBinding(task)){
    const outcome=await verify(task,true,true);
    if(outcome==='identity_only')console.log('Alias identity-only binding recorded; no current publication verification claimed.');
    else if(outcome!=='verified')console.warn('Legacy Pages binding not enriched; existing verified receipt unchanged.');
  }
  const current = await seoTaskGet({ id });
  const site = await siteRegistryGet({ id: current.siteId });
  if (current.id !== initialIdentity.id || current.repo !== initialIdentity.repo
      || current.siteId !== initialIdentity.siteId || current.resultCommitSha !== initialIdentity.resultCommitSha
      || !await hasCompleteVerifiedReceipt(id, current, site, initialIdentity.siteId, current.siteId)) {
    throw Error('Selected SEO Task has an incomplete, changed, or mismatched verified publication receipt');
  }
  if(current.deploymentVerification.legacyPagesAliasBinding?.mode==='identity_only')
    console.log('Selected Task retains its prior verified production receipt. Mapped legacy targets are held; current publication was not re-verified.');
  else console.log('Selected SEO Task has verified production evidence.');
} else if (token) {
  if (!cloudflareAccountId || !cloudflareApiToken) {
    console.error('::error::Publication verifier is missing CLOUDFLARE_ACCOUNT_ID and/or CLOUDFLARE_API_TOKEN in the keywords Actions environment. Most sites publish via Cloudflare Pages; configure the repository variable and read-only repository secret to enable provider-specific production proof. GitHub deployments alone are not sufficient for these sites.');
    // Do not report a healthy green publication run when its provider cannot
    // be queried. Continue bounded GitHub fallback work, but surface the blocker.
    process.exitCode = 1;
  }
  try {
    const immediateIds = publicationTargetIds(process.env.SEO_PUBLICATION_TARGET_TASK_IDS);
    if (immediateIds.length) {
      await verifyNewlyCompletedTasks(immediateIds);
    } else {
    // Do not start the second query while the first may be quota-blocked.
    const pending = await seoTaskList({ status: 'completed', deploymentVerificationStatus: 'pending', limit: 100 });
    const failed = await seoTaskList({ status: 'completed', deploymentVerificationStatus: 'failed', limit: 100 });
    // Sweep different due Tasks every 2h even when a blocked Task cannot
    // produce fresh evidence (and therefore must not be rewritten to Firestore).
    const backlog = [...pending.items, ...failed.items];
    // Do not let paused or rebound repositories consume the bounded batch.
    // Re-read the exact site inside verify() before any proof or write.
    const registry = backlog.length ? await siteRegistryList({ status: 'active', limit: 100 }) : { items: [] };
    if (registry.items.length >= 100) throw Error('Active site registry selection may be incomplete');
    const eligible = activePublicationTasks(backlog, registry.items);
    console.log(`Publication backlog: ${eligible.length} active-site task(s); ${backlog.length - eligible.length} inactive/unbound task(s) left unchanged.`);
    const due = duePublicationBatch(eligible, Date.now(), 12);
    let quotaStopped = false;
    for (const task of due) {
      try { await verify(task,false,false,process.env.SEO_PUBLICATION_DEFER_UNCHANGED_FAILURE==='true'); }
      catch (error) {
        if (publicationQuotaBlocked(error)) { console.warn('Firestore 429: publication batch stopped.'); quotaStopped = true; break; }
        console.error(`${task.id}: publication evidence unavailable: ${String(error)}`);
      }
    }
    // A Task verification and its Optimization Event update are separate
    // documents. Reconcile recent verified Tasks after a transient event write
    // failure; connectEvent itself only advances a unique proposed match.
    if (!quotaStopped) {
    const verified = await seoTaskList({ status: 'completed', deploymentVerificationStatus: 'verified', limit: 100 });
    for (const task of verified.items
      .filter(item => item.articleIds.length && item.deploymentVerification.checkedAt
        && Date.now() - Date.parse(item.deploymentVerification.checkedAt) < 30 * 86_400_000)
      .slice(0, 4)) {
      try { await connectEvent(task, task.deploymentVerification.checkedAt!); }
      catch (error) {
        if (publicationQuotaBlocked(error)) { console.warn('Firestore 429: event reconciliation stopped.'); break; }
        console.error(`${task.id}: event reconciliation unavailable: ${String(error)}`);
      }
    }
    }
    console.log(`Publication verifier considered ${due.length} due Task(s).`);
    }
  } catch (error) {
    if (publicationQuotaBlocked(error)) console.warn('Firestore 429: publication batch skipped.');
    else throw error;
  }
} else {
  console.warn('SEO_DELIVERY_GITHUB_TOKEN missing; publication verifier idle.');
}

}
// Importing the existing evidence helpers must not run a publication sweep.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) await main();
