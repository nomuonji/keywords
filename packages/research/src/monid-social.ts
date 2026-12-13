// Monid is supplemental read-only social evidence, not a general paid tool gateway.
const BASE = 'https://api.monid.ai';
export const MONID_SOCIAL_PROVIDERS = ['reddit', 'tiktok', 'youtube'] as const;
export type MonidSocialProvider = typeof MONID_SOCIAL_PROVIDERS[number];
type Obj = Record<string, any>;
const obj = (v: unknown): Obj | null => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null;
export function monidConfiguration() {
  return { configured: Boolean(process.env.MONID_API_KEY?.trim()), providers: MONID_SOCIAL_PROVIDERS,
    executionPolicy: 'explicit_zero_price_only', hourlyLimit: 45, dailyLimit: 180,
    automaticPaidFallback: false, persistsSocialContent: false };
}
export function isSocialReadEndpoint(provider: string, endpoint: string) {
  return (MONID_SOCIAL_PROVIDERS as readonly string[]).includes(provider)
    && /^\/[a-zA-Z0-9_./{}-]{1,240}$/.test(endpoint)
    && !endpoint.includes('..')
    && /(?:search|comments?|posts?|videos?|channels?|transcripts?|profiles?|subreddit|user|feed|trending|detail|info)/i.test(endpoint)
    && !/(?:create|update|delete|upload|publish|send|follow|login|auth|password|token|message|vote|download|like|subscribe|write)/i.test(endpoint);
}
// Require positive evidence of a zero USD price. Promotional labels alone are insufficient.
export function explicitlyZeroPrice(value: unknown) {
  const p = obj(value);
  return p !== null && p.currency === 'USD' && ['PER_CALL', 'PER_RESULT'].includes(p.type)
    && p.amount === 0 && (p.flatFee === undefined || p.flatFee === null || p.flatFee === 0);
}
export function nextReservation(history: number[], now: number) {
  if (!Number.isFinite(now) || !Array.isArray(history) || history.some(n => !Number.isSafeInteger(n) || n > now)) throw new Error('Monid quota state invalid');
  const day = new Date(now).toISOString().slice(0, 10);
  const recent = history.filter(n => new Date(n).toISOString().slice(0, 10) === day || n > now - 3600000);
  if (recent.filter(n => n > now - 3600000).length >= 45 || recent.filter(n => new Date(n).toISOString().slice(0, 10) === day).length >= 180) throw new Error('Monid shared free quota reached');
  return [...recent, now];
}
type Dependencies = { fetcher?: typeof fetch; reserve?: () => Promise<void>; key?: string; delay?: (ms: number) => Promise<void> };
export function createMonidSocialClient(deps: Dependencies = {}) {
  const fetcher = deps.fetcher ?? fetch;
  const delay = deps.delay ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  async function request(path: string, body?: Obj): Promise<Obj> {
    const key = (deps.key ?? process.env.MONID_API_KEY ?? '').trim();
    if (!key) throw new Error('MONID_API_KEY is not configured');
    const res = await fetcher(BASE + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined, redirect: 'error', signal: AbortSignal.timeout(12000)
    }).catch(() => { throw new Error('Monid transport failed; do not automatically retry execution'); });
    if (!res.ok) throw new Error('Monid HTTP ' + res.status + '; no paid fallback or automatic retry');
    const json = obj(await res.json().catch(() => null));
    if (!json) throw new Error('Monid response is not a JSON object');
    return json;
  }
  function allowed(provider: string, endpoint: string) {
    if (!isSocialReadEndpoint(provider, endpoint)) throw new Error('Monid endpoint is outside the approved read-only social scope');
  }
  async function discover(provider: MonidSocialProvider, query: string) {
    if (!(MONID_SOCIAL_PROVIDERS as readonly string[]).includes(provider)) throw new Error('Unsupported Monid provider');
    const result = await request('/v1/discover', { query: provider + ' public social data ' + query, limit: 20 });
    if (!Array.isArray(result.results)) throw new Error('Unexpected Monid catalog schema');
    return { provider, results: result.results.filter((r: Obj) => r && r.provider === provider && typeof r.endpoint === 'string' && isSocialReadEndpoint(r.provider, r.endpoint)).map((r: Obj) => ({
      provider: r.provider, endpoint: r.endpoint, description: r.description, price: r.price, zeroPrice: explicitlyZeroPrice(r.price)
    })), note: 'Only explicit zero USD prices are eligible; inspect before executing. Catalog is not social observation.' };
  }
  async function inspect(provider: MonidSocialProvider, endpoint: string) {
    allowed(provider, endpoint);
    const result = await request('/v1/inspect', { provider, endpoint });
    if (result.provider !== provider || result.endpoint !== endpoint) throw new Error('Monid inspect identity mismatch');
    return { provider, endpoint, description: result.description, inputSchema: result.inputSchema ?? result.input ?? null, price: result.price, zeroPrice: explicitlyZeroPrice(result.price) };
  }
  async function run(provider: MonidSocialProvider, endpoint: string, input: Obj) {
    allowed(provider, endpoint);
    if (!obj(input) || JSON.stringify(input).length > 8000) throw new Error('Invalid or oversized Monid input');
    const metadata = await inspect(provider, endpoint);
    if (!metadata.zeroPrice) throw new Error('Monid execution blocked: catalog does not explicitly quote zero USD');
    if (!deps.reserve) throw new Error('Monid execution blocked: shared quota unavailable');
    await deps.reserve();
    let result = await request('/v1/run', { provider, endpoint, input });
    const startedAt = Date.now();
    for (let i = 0; ['READY', 'RUNNING'].includes(result.status) && i < 3 && Date.now() - startedAt < 15000; i++) {
      if (typeof result.runId !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(result.runId)) throw new Error('Invalid Monid run ID');
      await delay(1200);
      result = await request('/v1/runs/' + encodeURIComponent(result.runId));
    }
    const actual = obj(obj(result.billing)?.actualCost);
    const charged = actual && actual.value !== undefined ? Number(actual.value) : null;
    if (charged !== null && (!Number.isFinite(charged) || charged !== 0)) throw new Error('Monid reported nonzero or invalid actual cost; stop use and review billing');
    if (result.status !== 'COMPLETED') return { provider, endpoint, status: result.status ?? 'unknown', runId: result.runId ?? null, observed: false, note: 'No completed observation; do not repeat a pending run automatically' };
    const http = obj(result.providerResponse)?.httpStatus;
    if (typeof http !== 'number' || http < 200 || http >= 300) return { provider, endpoint, status: 'provider_error', providerHttpStatus: http ?? null, observed: false };
    return { source: 'monid', provider, endpoint, status: 'COMPLETED', fetchedAt: new Date().toISOString(), resultCount: result.resultCount ?? null, billingActualCost: actual ?? null, runId: result.runId ?? null, observed: result.output !== null && result.output !== undefined, output: result.output ?? null };
  }
  return { discover, inspect, run };
}
