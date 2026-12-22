import { Hono } from 'hono';
import { createRemoteJWKSet } from 'jose';
import { registerOidcProofPost } from '../src/oidc-proof.js';
import { siteRegistryList, siteArticleList } from '../packages/commands/src/remote-site-operations.js';
import { seoPlanningDigestList } from '../packages/commands/src/seo-planning-digest.js';
import { siteIndexationHistory } from '../packages/commands/src/site-indexation.js';
import { siteIndexationPortfolioOverview } from '../packages/commands/src/site-indexation-overview.js';
import { publicReadCacheHeaders } from '../server/public-read-cache.js';

// Public read-only browser endpoint for agent-managed Sites Operator sites.
// Keep this view cheap: one registry read + one compact planning-digest list.
// Full analytics detail stays behind the authenticated MCP and no per-site N+1
// Firestore reads are performed here.
const app = new Hono();

// Consolidated read-only route to stay within Vercel Hobby's function limit.
// The public /api/remote-articles URL is preserved by vercel.json rewrite;
// handle both the original path and the rewritten request shape.
const articleListHandler = async (c: any) => {
  const siteId = c.req.query('siteId') ?? '';
  if (!siteId) return c.json({ error: 'siteId is required' }, 400);
  const limit = Math.max(1, Math.min(Number(c.req.query('limit') ?? 50), 100));
  const items = await siteArticleList({ siteId, status: c.req.query('status') || undefined, limit });
  return c.json({ siteId, items: items.items }, 200, publicReadCacheHeaders);
};
app.get('/api/remote-articles', articleListHandler);
app.get('/api/remote-sites', async c => {
  if (c.req.query('__view') === 'articles') return articleListHandler(c);
  if (c.req.query('__view') === 'indexation') {
    const siteId = c.req.query('siteId') ?? '';
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(siteId)) return c.json({ error: 'Valid siteId is required' }, 400);
    const history = await siteIndexationHistory({ siteId, weeks: 16 });
    return c.json(history, 200, publicReadCacheHeaders);
  }
  const limit = Math.max(1, Math.min(Number(c.req.query('limit') ?? 50), 100));
  const registry = await siteRegistryList({ limit });
  let planning: { items: Array<Record<string, unknown>> } = { items: [] };
  try {
    planning = await seoPlanningDigestList({ limit }) as { items: Array<Record<string, unknown>> };
  } catch (error: any) {
    if (Number(error?.status) !== 404) throw error;
  }
  const digestBySite = new Map(planning.items.map(item => [String(item.siteId), item]));
  let indexation: Awaited<ReturnType<typeof siteIndexationPortfolioOverview>> = {};
  let indexationUnavailable = false;
  try {
    indexation = await siteIndexationPortfolioOverview(registry.items.map(item => String(item.id)));
  } catch (error) {
    // Keep the site list usable if Firestore throttles this optional projection.
    console.warn('Site indexation overview temporarily unavailable', error instanceof Error ? error.message : 'unknown');
    indexationUnavailable = true;
  }
  const sites = (registry.items as Array<Record<string, unknown>>).map(site => ({
    id: site.id,
    name: site.name,
    repository: site.repository,
    productionUrl: site.productionUrl,
    deploymentProvider: site.deploymentProvider,
    status: site.status,
    ga4PropertyId: site.ga4PropertyId ?? null,
    searchConsoleProperty: site.searchConsoleProperty ?? null,
    localProjectId: site.localProjectId ?? null,
    planningDigest: digestBySite.get(String(site.id)) ?? null,
    indexation: indexation[String(site.id)] ?? null
  }));
  return c.json({
    generatedAt: new Date().toISOString(),
    indexationUnavailable,
    semantics: {
      scope: 'Sites Operator registry = agent-managed production sites',
      siteMonitor: 'Human-only portfolio dashboard; not an agent planning source',
      analytics: 'Planning digests are externally refreshed; this endpoint never calls Google',
      indexation: 'Latest inspected URL counts from the scheduled indexation cache; not Search Console total indexable pages'
    },
    sites
  }, 200, indexationUnavailable ? { 'cache-control': 'no-store' } : publicReadCacheHeaders);
});
// Preview-only bodyless OIDC proof on this existing function. Disabled by default;
// the verifier denies unless preview and a short-lived server-side allowlist are present.
const githubOidcKeys=createRemoteJWKSet(new URL('https://token.actions.githubusercontent.com/.well-known/jwks'),{timeoutDuration:5000});
registerOidcProofPost(app,'/api/remote-sites',process.env,githubOidcKeys);

export default app;
