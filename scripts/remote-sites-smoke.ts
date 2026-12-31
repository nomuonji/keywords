import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { field } from '../packages/db/src/firestore.js';

// Deterministic Firestore double. Never loads .env or touches production data.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'test@example.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), project_id: 'test' });
process.env.FIREBASE_PROJECT_ID = 'test';
const root = 'projects/test/databases/(default)/documents/';
const docs = new Map<string, any>();
const originalFetch = globalThis.fetch;

docs.set(`${root}sites/site-r`, {
  name: `${root}sites/site-r`,
  fields: {
    id: field('site-r'), localProjectId: field(null), name: field('Site R'), repository: field('nomuonji/site-r'),
    productionUrl: field('https://example.com'), deploymentProvider: field('other'),
    ga4PropertyId: field(null), searchConsoleProperty: field(null),
    status: field('active'), revision: field(1), createdAt: field('2026-09-01T00:00:00.000Z'), updatedAt: field('2026-09-01T00:00:00.000Z'),
  },
  updateTime: 'seed-1',
});
docs.set(`${root}seoPlanningDigests/site-r`, {
  name: `${root}seoPlanningDigests/site-r`,
  fields: {
    siteId: field('site-r'), repository: field('nomuonji/site-r'), productionUrl: field('https://example.com/'),
    generatedAt: field('2026-09-18T00:00:00.000Z'), measurementEnd: field('2026-09-15'), inventoryCount: field(7),
    selectedCount: field(5), notObservedInComplete90dGscCount: field(2), statuses: field({ gsc90: 'complete' }), bing: field({status:'succeeded', capturedAt:'2026-09-18T00:00:00Z', rank:{data:{lastDate:'2026-09-15',windows:{current28:{status:'complete',start:'2026-08-19',end:'2026-09-15',observedDays:28,expectedDays:28,metrics:{clicks:42,impressions:300,ctr:.14}}}}},queries:{data:{rows:[{query:'private-query-sentinel'}]}}})
  },
  updateTime: 'seed-2',
});


const urlRows = [
  { id: 'one', siteId: 'site-r', url: 'https://example.com/a', inventoryState: 'current', indexable: true, lastInspectedAt: '2026-10-01T00:00:00Z', observedIndexState: 'indexed', pageFamily: '/articles/*', nextInspectionAt: null },
  { id: 'two', siteId: 'site-r', url: 'https://example.com/b', inventoryState: 'current', indexable: true, lastInspectedAt: '2026-10-01T00:00:00Z', observedIndexState: 'not_indexed', pageFamily: '/articles/*', nextInspectionAt: null }
];
docs.set(`${root}sites/site-r/indexationBundle/current`, {
  name: `${root}sites/site-r/indexationBundle/current`,
  fields: { format: field('single'), data: field(gzipSync(Buffer.from(JSON.stringify(urlRows)), { level: 6 }).toString('base64')) },
  updateTime: 'seed-indexation'
});
const thisMonday = new Date();
thisMonday.setUTCHours(0, 0, 0, 0);
thisMonday.setUTCDate(thisMonday.getUTCDate() - (thisMonday.getUTCDay() + 6) % 7);
for (let offset = 1; offset >= 0; offset--) {
  const week = new Date(thisMonday);
  week.setUTCDate(week.getUTCDate() - offset * 7);
  const weekStart = week.toISOString().slice(0, 10);
  const id = createHash('sha256').update(JSON.stringify({ siteId: 'site-r', weekStart })).digest('hex').slice(0, 40);
  docs.set(`${root}indexationSnapshots/${id}`, {
    name: `${root}indexationSnapshots/${id}`,
    fields: {
      id: field(id), siteId: field('site-r'), weekStart: field(weekStart),
      capturedAt: field(week.toISOString()),
      summary: field({
        indexedObservedCount: offset ? 0 : 1,
        notIndexedObservedCount: offset ? 2 : 1,
        inspectedCount: 2, indexableCount: 2,
        observedIndexationRate: offset ? 0 : .5,
        byPageFamily: {}
      })
    }
  });
}

globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'test-access-token', expires_in: 3600 });
  assert.ok(url.startsWith('https://firestore.googleapis.com/'), `Unexpected network: ${url}`);
  const parsed = new URL(url);
  const path = parsed.pathname.replace('/v1/', '');
  if (path === 'projects/test/databases/(default)/documents/sites' || path === 'projects/test/databases/(default)/documents/seoPlanningDigests') {
    const collection = path.split('/').at(-1)!;
    const all = [...docs.values()].filter(doc => { const prefix = `${root}${collection}/`; return doc.name.startsWith(prefix) && !doc.name.slice(prefix.length).includes('/'); });
    return Response.json({ documents: all.slice(0, Number(parsed.searchParams.get('pageSize') ?? 50)) });
  }
  if (path === 'projects/test/databases/(default)/documents:batchGet') {
    assert.equal(init?.method, 'POST');
    const body = JSON.parse(String(init?.body)) as { documents: string[] };
    assert.ok(body.documents.length === 16 || body.documents.length === 1, 'only the selected history or one site bundle is read');
    return Response.json(body.documents.map(name => docs.has(name) ? { found: docs.get(name) } : { missing: name }));
  }
  return docs.has(path) ? Response.json(docs.get(path)) : Response.json({}, { status: 404 });
};

try {
  const { default: app } = await import('../api/remote-sites.js');
  const response = await app.request('/api/remote-sites');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  assert.equal(response.headers.get('vercel-cdn-cache-control'), 'max-age=120, stale-while-revalidate=60');
  const body = await response.json() as { generatedAt: string; sites: Array<Record<string, unknown>> };
  assert.equal(body.sites.length, 1);
  const site = body.sites[0];
  assert.equal(site.id, 'site-r');
  assert.equal(site.name, 'Site R');
  assert.equal((site.planningDigest as { inventoryCount: number }).inventoryCount, 7);
  assert.equal((site.planningDigest as { selectedCount: number }).selectedCount, 5);
  assert.equal((site.planningDigest as any).bing.windows.current28.metrics.clicks, 42);
  assert.doesNotMatch(JSON.stringify(site.planningDigest), /private-query-sentinel/);
  assert.equal((site.planningDigest as any).bing.windows.current28.observedDays, 28);
  assert.deepEqual(
    Object.fromEntries(['status', 'indexableCount', 'inspectedCount', 'indexedObservedCount', 'notIndexedObservedCount']
      .map(key => [key, (site.indexation as Record<string, unknown>)[key]])),
    { status: 'ready', indexableCount: 2, inspectedCount: 2, indexedObservedCount: 1, notIndexedObservedCount: 1 }
  );
  assert.equal((body as { indexationUnavailable?: boolean }).indexationUnavailable, false);

  assert.ok(!JSON.stringify(body).includes('test-access-token'), 'no credentials in response');

  const historyResponse = await app.request('/api/remote-sites?__view=indexation&siteId=site-r');
  assert.equal(historyResponse.status, 200);
  const history = await historyResponse.json() as {
    current: { indexedObservedCount: number; notIndexedObservedCount: number };
    snapshots: Array<{ weekStart: string; summary: { indexedObservedCount: number } }>;
    requestedWeeks: number;
  };
  assert.equal(history.requestedWeeks, 16);
  assert.equal(history.current.indexedObservedCount, 1);
  assert.equal(history.current.notIndexedObservedCount, 1);
  assert.equal(history.snapshots.length, 2);
  assert.ok(history.snapshots[0].weekStart < history.snapshots[1].weekStart);
  assert.deepEqual(history.snapshots.map(item => item.summary.indexedObservedCount), [0, 1]);
  assert.equal((await app.request('/api/remote-sites?__view=indexation&siteId=bad.site')).status, 400);

  // SEO Manager context regression: acquisition choices must not be reduced to edit throughput.
  const { seoAgentContext } = await import('../packages/commands/src/seo-agent-policy.js');
  const manager = seoAgentContext({ role: 'planner' }) as any;
  assert.equal(manager.policyVersion, '1.34.6');
  // MCP bootstrap already supplies the live policy/recovery through its two
  // existing point reads (verified in site-operations-smoke). Ensure the
  // planner contract no longer mandates duplicate reads, but preserves
  // fallback, active-recovery site clearance, and mutation safety.
  const discipline = manager.runContract.startupReadDiscipline;
  assert.match(discipline.snapshotScope, /never a cross-run cache/);
  assert.deepEqual(discipline.bootstrap, ['seo_agent_context.macroPolicy.policy', 'seo_agent_context.recovery.portfolio', 'seo_agent_context.recovery.effectivePolicy']);
  assert.match(discipline.allocationRevisionCheck, /policyRevision.*policy.revision.*macroPolicyRevision/);
  assert.match(discipline.readPolicyAgain, /missing, inconsistent, changed or stale/);
  assert.match(discipline.readRecoveryAgain, /site details are omitted.*active recovery clearance.*seo_recovery_status\(siteId\).*portfolio-wide recovery review/);
  assert.match(discipline.normalMode, /initial normal-mode gate.*Do not scan all recovery sites/);
  assert.match(discipline.siteScope, /exact registered site.*site_registry_get.*seo_planning_digest_get\(siteId\).*portfolio selection.*pagination/);
  assert.match(discipline.enforcement, /ownership.*refusal.*incident.*clearance.*revision.*authorization/);
  assert.ok(!manager.runContract.start.includes('seo_portfolio_policy_get and seo_portfolio_allocation_status'));
  assert.ok(!manager.runContract.start.includes('seo_recovery_status (mandatory mode gate)'));
  assert.ok(manager.runContract.start.some((s: string) => /mandatory initial mode gate/.test(s)));
  assert.ok(manager.runContract.start.some((s: string) => /compare policyRevision/.test(s)));
  assert.ok(!manager.runContract.start.includes('site_registry_list(status=active)'));
  assert.ok(!manager.runContract.start.includes('seo_planning_digest_list'));
  assert.ok(manager.runContract.start.some((s: string) => /Known exact registered site: site_registry_get.*seo_planning_digest_get.*genuine portfolio selection only.*site_registry_list.*seo_planning_digest_list once each/.test(s)));
  assert.match(manager.contentQualityAudit.proactiveSourceMaintenance ?? JSON.stringify(manager), /exact registered site.*seo_planning_digest_get\(siteId\).*without a portfolio digest list/);
  assert.ok(manager.instructions.some((s: string) => s.includes('CONTINUOUS IMPROVEMENT LOOP:') && s.includes('next resumption condition')));
  assert.match(manager.acquisitionReview.requiredDiagnosis, /previous 28d/);
  assert.match(manager.indexation.requiredDecisionCheck, /each site/i);
  assert.match(manager.indexation.credentialBoundary, /GitHub Actions/);
  assert.ok(manager.runContract.start.some((x: string) => x.includes('site_indexation_summary(siteId)')));
  assert.ok(manager.instructions.some((x: string) => x.includes('EVERY site being considered')));
  assert.match(manager.acquisitionReview.publicationOutcomeGate, /production/);
  assert.match(manager.contentQualityAudit.managerAudit, /competitor page bodies/);
  assert.match(manager.contentQualityAudit.triage.join(' '), /lastCrawlTime/);
  assert.match(manager.contentQualityAudit.taskPacket, /seo_task_create/);
  assert.match(manager.contentQualityAudit.persistence, /No per-URL audit DB/);
  assert.match(manager.contentQualityAudit.editorialFeedback, /supported, contradicted or inconclusive/);
  assert.match(manager.contentQualityAudit.editorialFeedback, /optimization_event/);
  assert.ok(manager.instructions.some((x: string) => x.includes('EDITORIAL FEEDBACK:')));
  assert.ok(manager.instructions.some((s: string) => s.includes('CONTENT QUALITY AUDIT TASK')));
  assert.ok(manager.runContract.start.some((s: string) => s.includes('source-backed current-body')));

  assert.match(manager.acquisitionReview.scopeBoundary, /cannot own social/);
  assert.equal(manager.runContract.acquisitionReview.activeObjectiveBoundary.includes('Only GSC Search acquisition'), true);
  const worker = seoAgentContext({ role: 'executor' }) as any;
  assert.equal(worker.acquisitionReview, undefined, 'Worker remains execution-only and does not choose portfolio policy');
  assert.match(worker.contentQualityExecution.gate, /rewrite and recheck/);
  assert.match(worker.contentQualityExecution.decisionTrace, /original reader question/);
  assert.match(worker.contentQualityExecution.decisionTrace, /Worker does not update/);
  assert.ok(worker.instructions.some((s: string) => s.includes('Managers specific user-job')));
  const coverage = worker.instructions.find((s: string) => s.startsWith('FINAL ARTIFACT CLEF COVERAGE:'));
  assert.match(coverage, /final Git blob\/commit identity/);
  assert.match(coverage, /checked\/stale\/unavailable\/not_applicable/);
  assert.match(coverage, /Task-level score is not proof of all pages/);
  assert.match(coverage, /unavailable is not passed/);
  assert.ok(worker.instructions.some((s: string) => s.includes('WORKER ITERATION:') && s.includes('next resumption condition')));
  assert.equal(worker.contentQualityAudit, undefined, 'Worker cannot run portfolio audits');

  console.log('remote sites smoke passed: registry, digests, batched current indexation, scheduled snapshots, read-only and no secrets');
} finally {
  globalThis.fetch = originalFetch;
}

/* Pages aliases may live beyond the first page. Exercise the public diagnostic
 * with realistic API responses, not a string check or a production request. */
{
  const { cloudflarePagesSiteStatus } = await import('../packages/commands/src/cloudflare-pages.js');
  const oldAccount = process.env.CLOUDFLARE_ACCOUNT_ID;
  const oldToken = process.env.CLOUDFLARE_API_TOKEN;
  process.env.CLOUDFLARE_ACCOUNT_ID = 'test-pages-account';
  process.env.CLOUDFLARE_API_TOKEN = 'test-pages-token';
  const site = {
    id: 'wiki-shikaku-wiki', repository: 'nomuonji/shikaku-wiki',
    productionUrl: 'https://shikaku.antonbase.com/', deploymentProvider: 'cloudflare_pages'
  };
  const alias = {
    name: 'shikaku-catalog', domains: ['shikaku.antonbase.com'],
    source: { type: 'github', config: { owner: 'nomuonji', repo_name: 'shikaku-wiki' } }
  };
  const fillers = Array.from({ length: 10 }, (_, i) => ({ name: 'other-' + i }));
  let mode: 'unique' | 'ambiguous' | 'partial' | 'repeat' = 'unique';
  let pages: number[] = [];
  let deploymentReads = 0;
  try {
    globalThis.fetch = async (input, init) => {
      assert.equal(init?.method ?? 'GET', 'GET');
      const url = new URL(String(input));
      assert.equal(url.hostname, 'api.cloudflare.com');
      const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
        status, headers: { 'content-type': 'application/json' }
      });
      if (url.pathname.endsWith('/pages/projects/shikaku-wiki')) {
        return json({ success: false, errors: [{ code: 8000007, message: 'Project not found' }] }, 404);
      }
      if (url.pathname.endsWith('/pages/projects')) {
        const page = Number(url.searchParams.get('page') ?? '1');
        assert.equal(url.searchParams.get('per_page'), '10');
        pages.push(page);
        const first = mode === 'ambiguous' ? [alias, ...fillers.slice(1)] : fillers;
        const second = mode === 'ambiguous' ? [{ ...alias, name: 'another-alias' }]
          : mode === 'repeat' ? [fillers[0]] : mode === 'partial' ? [] : [alias];
        const result = page === 1 ? first : second;
        return json({ success: true, result, result_info: {
          page, per_page: 10, count: result.length, total_count: 11, total_pages: 2
        } });
      }
      if (url.pathname.endsWith('/pages/projects/shikaku-catalog/deployments')) {
        deploymentReads++;
        return json({ success: true, result: [{ id: 'production-receipt', environment: 'production' }] });
      }
      throw Error('Unexpected diagnostic request: ' + url.pathname);
    };
    const args = { siteId: site.id, environment: 'production', limit: 2 };
    const resolved = await cloudflarePagesSiteStatus(args, site, []);
    assert.equal(resolved.cloudflare.projectResolution, 'repository_list_exact');
    assert.equal(resolved.cloudflare.project?.name, 'shikaku-catalog');
    assert.deepEqual(pages, [1, 2]);
    assert.equal(deploymentReads, 1);
    for (const bad of ['ambiguous', 'partial', 'repeat'] as const) {
      mode = bad;
      pages = [];
      await assert.rejects(() => cloudflarePagesSiteStatus(args, site, []),
        bad === 'ambiguous' ? /ambiguous diagnostic lookup/ : bad === 'partial' ? /pagination is incomplete/ : /duplicate project/);
      assert.deepEqual(pages, [1, 2]);
      assert.equal(deploymentReads, 1, 'unsafe inventory must not proceed to deployment reads');
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (oldAccount === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
    else process.env.CLOUDFLARE_ACCOUNT_ID = oldAccount;
    if (oldToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN;
    else process.env.CLOUDFLARE_API_TOKEN = oldToken;
  }
  console.log('Cloudflare Pages alias pagination: late match, ambiguous match, incomplete and duplicate pages');
}

/* One repository can deploy several independent Pages projects. A repository
 * name matching one project must never override the registered production host. */
{
  const { cloudflarePagesSiteStatus, cloudflarePagesSetPreviewBranchExclusions } =
    await import('../packages/commands/src/cloudflare-pages.js');
  const oldAccount = process.env.CLOUDFLARE_ACCOUNT_ID;
  const oldToken = process.env.CLOUDFLARE_API_TOKEN;
  process.env.CLOUDFLARE_ACCOUNT_ID = 'test-pages-account';
  process.env.CLOUDFLARE_API_TOKEN = 'test-pages-token';
  const projects = [
    ['chonmage-zh', 'zh-tw.chon-mage.com'],
    ['chonmage-zh-cn', 'zh-cn.chon-mage.com'],
    ['chonmage-zh-hk', 'zh-hk.chon-mage.com']
  ].map(([name, host]) => ({
    name, subdomain: name + '.pages.dev', domains: [host],
    source: { type: 'github', config: {
      owner: 'nomuonji', repo_name: 'chonmage-zh', preview_deployment_setting: 'all'
    } }
  }));
  let inventory = projects;
  const writes: string[] = [];
  try {
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.hostname, 'api.cloudflare.com');
      const path = url.pathname;
      const method = init?.method ?? 'GET';
      if (path.endsWith('/pages/projects') && method === 'GET') {
        return Response.json({ success: true, result: inventory, result_info: {
          page: 1, per_page: 10, count: inventory.length, total_count: inventory.length, total_pages: 1
        } });
      }
      const match = path.match(/\/pages\/projects\/([^/]+)(\/deployments)?$/);
      assert.ok(match, `Unexpected request: ${method} ${path}`);
      const project = inventory.find(p => p.name === match[1]);
      if (!project) return Response.json({ success: false }, { status: 404 });
      if (match[2] && method === 'GET') return Response.json({ success: true, result: [] });
      if (method === 'GET') return Response.json({ success: true, result: project });
      assert.equal(method, 'PATCH');
      writes.push(project.name);
      const body = JSON.parse(String(init?.body));
      return Response.json({ success: true, result: {
        ...project, source: { ...project.source, config: { ...project.source.config, ...body.source.config } }
      } });
    };
    const siteFor = (region: string) => ({
      id: 'chonmage-zh-' + region, repository: 'nomuonji/chonmage-zh',
      productionUrl: `https://zh-${region}.chon-mage.com/`, deploymentProvider: 'cloudflare_pages'
    });
    for (const region of ['cn', 'tw', 'hk']) {
      const site = siteFor(region);
      const name = region === 'tw' ? 'chonmage-zh' : 'chonmage-zh-' + region;
      const status = await cloudflarePagesSiteStatus({ siteId: site.id }, site, []);
      assert.equal(status.cloudflare.project?.name, name);
      assert.equal(status.cloudflare.projectResolution,
        region === 'tw' ? 'repository_project_name_exact' : 'repository_list_exact');
      await cloudflarePagesSetPreviewBranchExclusions({ siteId: site.id }, site);
      assert.equal(writes.at(-1), name, 'preview configuration must target only the bound project');
    }
    const normalizedProject = {
      ...projects[1], source: {
        ...projects[1].source, config: { ...projects[1].source.config, repo_name: 'chonmage_zh_cn' }
      }
    };
    inventory = [normalizedProject];
    const normalizedSite = { ...siteFor('cn'), repository: 'nomuonji/chonmage_zh_cn' };
    const normalizedStatus = await cloudflarePagesSiteStatus({ siteId: normalizedSite.id }, normalizedSite, []);
    assert.equal(normalizedStatus.cloudflare.project?.name, 'chonmage-zh-cn');
    assert.equal(normalizedStatus.cloudflare.projectResolution, 'repository_normalized_project_name_exact');
    inventory = projects;
    const before = writes.length;
    const cn = siteFor('cn');
    for (const badSite of [
      { ...cn, productionUrl: 'https://unknown.chon-mage.com/' },
      { ...cn, repository: 'other/chonmage-zh' },
      { ...cn, productionUrl: null }
    ]) {
      await assert.rejects(() => cloudflarePagesSetPreviewBranchExclusions({ siteId: badSite.id }, badSite));
    }
    inventory = [...projects, { ...projects[1], name: 'duplicate-cn' }];
    await assert.rejects(() => cloudflarePagesSetPreviewBranchExclusions({ siteId: cn.id }, cn), /ambiguous/);
    assert.equal(writes.length, before, 'unbound or ambiguous projects must never be patched');
  } finally {
    globalThis.fetch = originalFetch;
    if (oldAccount === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
    else process.env.CLOUDFLARE_ACCOUNT_ID = oldAccount;
    if (oldToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN;
    else process.env.CLOUDFLARE_API_TOKEN = oldToken;
  }
  console.log('Cloudflare Pages shared repository: production host and repository bound for diagnostics and writes');
}
