import { linkIdentity, generatedAnchorDestinations } from './seo-anchor-evidence.js';
import { FREE_CONSULT_WORKER, freeConsultWorkerProduction } from './seo-worker-publication-evidence.js';
import { appendFileSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import {
  seoTaskList, seoTaskGet, seoTaskUpdate, siteRegistryGet, siteRegistryList,
  optimizationEventList, optimizationEventUpdate
} from '../packages/commands/src/remote-site-operations.js';
import { verifiedLegacyPagesTargets, needsLegacyPagesScopeBinding, validateLegacyPagesScopeBinding, type LegacyPagesAliasBinding, type LegacyPagesScopeBinding } from '../packages/commands/src/editorial-legacy-pages-binding.js';
import { hasRecordedSeoTaskRefusal } from '../packages/commands/src/seo-task-refusal.js';
import type { SeoTaskRecord, SiteRecord } from '../packages/db/src/site-operations-schema.js';
import { reportFirestoreQuota } from './seo-delivery-throughput.js';
import { isSitemapTarget, sitemapXmlContentType, verifySitemapTarget, verifySitemapCompanions, robotsNoindex } from './seo-sitemap-evidence.js';

const publicationQuotaBlocked = (error: unknown) => reportFirestoreQuota(error, line => {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
});
import {
  activePublicationTasks, boundGitHubPagesProject, boundLegacyPagesOrigin, boundPendingScopePagesOrigin, completeScopeDomains, completedProductionPagesDeployment, duePublicationBatch, exactGitHubPagesProduction,
  legacyPagesHtmlTarget, scopeOnlyCanonicalPair, publicationAttemptStillCurrent, needsLegacyPagesBinding, aliasEnrichmentStillCurrent, publicationDispatchTarget, publicationTargetIds, publicationWaitBudget, type PagesProject, type ProductionProof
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
): Promise<{ status: string }> {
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
      && result.ahead_by! > 0 && result.behind_by === 0) return { status: 'ahead' };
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
async function livePagesIdentity(repository:string,productionUrl:string,requireMain=false):Promise<ProductionProof|null>{
  if(!cloudflareAccountId||!cloudflareApiToken)return null;
  const hostname=new URL(productionUrl).hostname;
  const projects=await listPagesProjects();
  if(requireMain&&!completeScopeDomains(projects))return null;
  const candidate=boundGitHubPagesProject(projects,repository,hostname);
  if(!candidate)return null;
  const current=await cloudflare<PagesProject>(`/projects/${encodeURIComponent(candidate.name)}`);
  if(current.name!==candidate.name||!boundGitHubPagesProject([current],repository,hostname)||(requireMain&&(current.production_branch!=='main'||!completeScopeDomains([current]))))return null;
  const sha=current.canonical_deployment&&completedProductionPagesDeployment(current.canonical_deployment);
  if(!sha)return null;
  const proof=exactGitHubPagesProduction(current,sha);
  if(!proof)return null;
  const legacyPagesOrigin=requireMain?boundPendingScopePagesOrigin(projects,current,repository,productionUrl):boundLegacyPagesOrigin(projects,current,repository,productionUrl);
  return legacyPagesOrigin?{...proof,legacyPagesOrigin}:proof;
}
async function successfulPagesDeployment(task: Pick<SeoTaskRecord, 'repo' | 'resultCommitSha'>, productionUrl: string): Promise<ProductionProof | null> {
  if(!task.resultCommitSha||!/^[a-f0-9]{40}$/.test(task.resultCommitSha))return null;
  const proof=await livePagesIdentity(task.repo,productionUrl);
  if(!proof)return null;
  if(proof.sha!==task.resultCommitSha){
    const relation=await comparePublicationCommits(task.repo,task.resultCommitSha,proof.sha);
    if(relation.status!=='ahead')return null;
  }
  return proof;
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
  site: { deploymentProvider: string; productionUrl: string }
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
      return await successfulPagesDeployment(task, site.productionUrl);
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

export async function publicEvidence(task: Pick<SeoTaskRecord, 'acceptanceChecks' | 'targetUrls'> & Partial<Pick<SeoTaskRecord, 'id' | 'repo' | 'siteId'>>, productionUrl: string, legacyPagesOrigin?: string, observedAliases?: {sourceUrl:string;targetUrl:string}[]): Promise<string> {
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
    const html = (await response.text()).slice(0, 2_000_000);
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
  }
  if (sitemapCount) verifySitemapCompanions(sitemapPages, companions, task);
  observedAliases?.push(...exactMappings);
  const aliasReceipt = mapped.length ? '; bound legacy Pages HTML targets: ' + mapped.join(', ') : '';
  return `public HTTP/body/canonical passed for ${companions.length} HTML target(s); ${sitemapCount} sitemap XML target(s) checked; ${checks.length ? 'explicit text/link acceptance checked' : 'no manager text assertions configured'}` + aliasReceipt;
}

// Explicit exact-verification dispatch only. The actual provider/HTML proof
// identifies the old pending target's canonical hold, not article bytes,
// grades, a release or permission to start the Task.
async function verifyPendingPagesScope(task:SeoTaskRecord,site:SiteRecord){
  if(!needsLegacyPagesScopeBinding(task)||site.id!==task.siteId||site.status!=='active'||
    site.repository!==task.repo||site.deploymentProvider!=='cloudflare_pages')throw Error('Pending Pages scope is not eligible');
  const origin=new URL(site.productionUrl).origin;
  const foreign=task.targetUrls.filter(raw=>new URL(raw).origin!==origin);
  const foreignOrigins=new Set(foreign.map(raw=>new URL(raw).origin));
  if((site.productionUrl!==origin&&site.productionUrl!==origin+'/')||!foreign.length||foreign.length>4||
    foreignOrigins.size!==1||!/^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pages\.dev$/.test([...foreignOrigins][0]))
    throw Error('Pending Pages scope target origin/count outside exact bound');
  const deployed=await livePagesIdentity(task.repo,site.productionUrl,true);
  if(!deployed?.legacyPagesOrigin||!foreignOrigins.has(deployed.legacyPagesOrigin))
    throw Error('Pending Pages scope has no unique live production alias');
  const mappings:{raw:string;source:URL;mapped:URL}[]=[];
  for(const raw of task.targetUrls){
    const source=new URL(raw);
    if(source.origin===origin)continue;
    const mapped=legacyPagesHtmlTarget(raw,site.productionUrl,deployed.legacyPagesOrigin,false);
    if(!mapped||mapped.origin!==origin||mapped.pathname!==source.pathname)throw Error('Pending Pages scope target mismatch');
    mappings.push({raw,source,mapped});
  }
  if(!mappings.length||mappings.length>4)throw Error('Pending Pages scope target count outside explicit bound');
  const targets:LegacyPagesScopeBinding['targets']=[];
  for(const {raw,source,mapped} of mappings){
    const oldPage=await fetchPublicTarget(source);
    const currentPage=await fetchPublicTarget(mapped);
    for(const page of [oldPage,currentPage])if(page.response.status!==200||!page.response.headers.get('content-type')?.includes('text/html'))
      throw Error('Pending Pages scope public HTML unavailable');
    const oldHtml=await oldPage.response.text(),currentHtml=await currentPage.response.text();
    const targetCanonical=scopeOnlyCanonicalPair(oldHtml,currentHtml,currentPage.finalUrl.href);
    if(!targetCanonical||oldPage.finalUrl.origin!==deployed.legacyPagesOrigin)
      throw Error('Pending Pages scope public canonical mismatch');
    targets.push({sourceUrl:raw,targetUrl:mapped.href,canonicalUrl:targetCanonical});
  }
  const binding:LegacyPagesScopeBinding={version:2,mode:'scope_only',taskId:task.id,sourceTaskRevision:task.revision,
    siteId:task.siteId,repository:task.repo,productionUrl:site.productionUrl,observedDeploymentSha:deployed.sha,
    observedDeploymentAt:new Date(Date.parse(deployed.at)).toISOString(),observedAt:new Date().toISOString(),
    aliasOrigin:deployed.legacyPagesOrigin,targets};
  validateLegacyPagesScopeBinding(task,binding,site.id,site.repository,site.productionUrl,Date.now(),true);
  // The existing internal writer checks the actual stored Task revision and
  // proof again inside its normal CAS. No extra article registry read/write.
  await seoTaskUpdate({id:task.id,expectedRevision:task.revision},binding);
}
export function pendingPagesScopeReadback(initial:SeoTaskRecord,current:SeoTaskRecord,site:SiteRecord):boolean{
  const {revision:a,updatedAt:_a,deploymentVerification:av,...ar}=initial;
  const {revision:b,updatedAt:_b,deploymentVerification:bv,...br}=current;
  const {legacyPagesAliasBinding:_old,...oldV}=av,{legacyPagesAliasBinding:newBinding,...newV}=bv;
  if(b!==a+1||newBinding?.mode!=='scope_only'||!isDeepStrictEqual(ar,br)||!isDeepStrictEqual(oldV,newV))return false;
  try{return verifiedLegacyPagesTargets(current,site.id,site.repository,site.productionUrl).mode==='identity_only';}
  catch{return false;}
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

type PublicationResult = 'verified' | 'identity_only' | 'pending' | 'failed' | 'skipped';
async function verify(task: SeoTaskRecord, immediate = false, enrichAlias = false): Promise<PublicationResult> {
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
    if (current.deploymentVerification.status !== nextStatus || current.deploymentVerification.detail !== detail) {
      await seoTaskUpdate({ id: task.id, expectedRevision: current.revision,
        deploymentVerification: { status: nextStatus, checkedAt: new Date().toISOString(), productionUrl: site.productionUrl, deployedCommitSha: deployed.sha, detail }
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
  await seoTaskUpdate({id:task.id,expectedRevision:current.revision,deploymentVerification}, binding);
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

if (process.env.SEO_PUBLICATION_EXACT_DISPATCH === '1') {
  if (!token) throw Error('Publication verifier credentials are unavailable');
  const id = publicationDispatchTarget(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf-8')));
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::add-mask::${id}`);
  const task = await seoTaskGet({ id });
  if(task.status!=='completed'){
    // This exact dispatch may establish a hold for an unstarted pending
    // legacy Pages target. It cannot verify a release or enter execution.
    const site=await siteRegistryGet({id:task.siteId});
    if(site.id!==task.siteId||site.repository!==task.repo||site.status!=='active'||site.deploymentProvider!=='cloudflare_pages')
      throw Error('Selected pending Pages scope does not match the active registry');
    if(task.deploymentVerification.legacyPagesAliasBinding?.mode==='scope_only'){
      if(verifiedLegacyPagesTargets(task,site.id,site.repository,site.productionUrl).mode!=='identity_only')
        throw Error('Selected pending Pages scope binding is not verified');
      console.log('Selected Task retains its pending scope-only hold; no publication verification claimed.');
    }else{
      await verifyPendingPagesScope(task,site);
      const current=await seoTaskGet({id});
      if(!pendingPagesScopeReadback(task,current,site))throw Error('Selected pending Pages scope readback mismatch');
      console.log('Selected Task pending scope-only hold recorded; no publication verification or editorial grade claimed.');
    }
  }else{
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
  }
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
      try { await verify(task); }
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
