// Read-only Bing Webmaster JSON/REST integration. No private site data is
// exposed through the public keyword-demand proxy; only a bounded site digest.
type Row = Record<string, unknown>;
type Periods = Record<string, { start: string; end: string }>;
type Method = 'GetUserSites' | 'GetRankAndTrafficStats' | 'GetQueryStats' | 'GetPageStats' | 'GetCrawlStats';
type Fetcher = typeof fetch;
const BASE = 'https://ssl.bing.com/webmaster/api.svc/json/';
const DAY = 86400000;
function date(value: unknown): string {
  if (typeof value !== 'string') throw new Error('invalid_bing_date');
  const m = /^\/Date\((-?\d+)([+-])?(\d{2})?(\d{2})?\)\/$/.exec(value);
  let d: string;
  if (m) {
    const offset = m[2] ? (Number(m[3]) * 60 + Number(m[4])) * (m[2] === '-' ? -1 : 1) : 0;
    d = new Date(Number(m[1]) + offset * 60000).toISOString().slice(0, 10);
  } else if (/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value)) {
    d = value.slice(0, 10);
  } else throw new Error('invalid_bing_date');
  if (new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) !== d) throw new Error('invalid_bing_date');
  return d;
}
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('invalid_bing_count');
  return value;
}
function position(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}
function siteIdentity(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const u = new URL(value);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.search || u.hash) return null;
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch { return null; }
}
async function request(key: string, method: Method, fetcher: Fetcher, siteUrl?: string): Promise<Row[]> {
  const url = new URL(method, BASE);
  url.searchParams.set('apikey', key);
  if (siteUrl) url.searchParams.set('siteUrl', siteUrl);
  // Never propagate provider URLs, exception bodies, verification codes or credentials.
  let res: Response;
  try { res = await fetcher(url, { signal: AbortSignal.timeout(20000), redirect: 'error', headers: { Accept: 'application/json' } }); }
  catch { throw new Error('bing_network_error'); }
  if (!res.ok) throw new Error('bing_http_' + res.status);
  let body: any;
  try { body = await res.json(); } catch { throw new Error('bing_invalid_json'); }
  if (!Array.isArray(body?.d) || body.d.some((r: unknown) => !r || typeof r !== 'object' || Array.isArray(r))) throw new Error('bing_invalid_response');
  return body.d;
}
async function mutateSite(key: string, method: 'AddSite'|'VerifySite', siteUrl: string, fetcher: Fetcher) {
  const url = new URL(method, BASE);
  url.searchParams.set('apikey', key);
  let res: Response;
  try { res = await fetcher(url, { method:'POST', body: JSON.stringify({siteUrl}), headers:{'content-type':'application/json; charset=utf-8'}, signal:AbortSignal.timeout(30000), redirect:'error' }); }
  catch { throw new Error('bing_network_error'); }
  if (!res.ok) throw new Error('bing_http_' + res.status);
  let body: any;
  try { body = await res.json(); } catch { throw new Error('bing_invalid_json'); }
  if (method === 'VerifySite' && typeof body?.d !== 'boolean') throw new Error('bing_invalid_response');
  if (method === 'AddSite' && body?.d !== null) throw new Error('bing_invalid_response');
  return body.d;
}
// Only owner-authorized active registry URLs on the verified Antonbase root.
// Never infer ownership from a suffix alone or enroll unrelated sites.
function mayEnroll(identity: string|null, registered: Row[]) {
  if (!identity) return false;
  const u=new URL(identity);
  return u.protocol==='https:' && u.pathname==='/' && u.port==='' && u.hostname.endsWith('.antonbase.com') &&
    registered.some(r=>r.IsVerified===true && siteIdentity(r.Url)==='https://antonbase.com');
}
function crawlStats(rows: Row[]) {
  const recent = rows.map(r=>({date:date(r.Date), inIndex:count(r.InIndex), crawledPages:count(r.CrawledPages), crawlErrors:count(r.CrawlErrors), blockedByRobots:count(r.BlockedByRobotsTxt)})).sort((a,b)=>a.date.localeCompare(b.date)).slice(-90);
  return {latest:recent.at(-1)??null, daily:recent, scope:'exact_verified_bing_property'};
}
function safeReason(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  return /^(?:bing_http_\d{3}|bing_network_error|bing_invalid_json|bing_invalid_response|invalid_bing_date|invalid_bing_count|invalid_bing_dimension|duplicate_bing_day)$/.test(message) ? message : 'bing_collection_failed';
}
function summary(clicks: number, impressions: number) {
  return { clicks, impressions, ctr: impressions ? clicks / impressions : null };
}
function traffic(rows: Row[], periods: Periods) {
  const byDate = new Map<string, { date: string; clicks: number; impressions: number }>();
  for (const row of rows) {
    const d = date(row.Date);
    if (byDate.has(d)) throw new Error('duplicate_bing_day');
    byDate.set(d, { date: d, clicks: count(row.Clicks), impressions: count(row.Impressions) });
  }
  const all = [...byDate.values()].sort((a,b) => a.date.localeCompare(b.date));
  const windows = Object.fromEntries(Object.entries(periods).map(([name,p]) => {
    const items = all.filter(r => r.date >= p.start && r.date <= p.end);
    const expectedDays = Math.round((Date.parse(p.end) - Date.parse(p.start)) / DAY) + 1;
    const coverage = { start: p.start, end: p.end, observedDays: items.length, expectedDays };
    if (!items.length) return [name, { status: 'no_rows', ...coverage, metrics: null }];
    return [name, { status: items.length === expectedDays ? 'complete' : 'partial', ...coverage,
      metrics: summary(items.reduce((s,r) => s+r.clicks,0),items.reduce((s,r) => s+r.impressions,0)) }];
  }));
  return { scope: 'all_verticals_including_chat', granularity: 'daily', firstDate: all[0]?.date ?? null,
    lastDate: all.at(-1)?.date ?? null, windows, daily: all.filter(r=>r.date<=periods.trailing90.end).slice(-90) };
}
function dimension(rows: Row[], end: string, kind: 'query'|'page') {
  // Bing returns weekly buckets, not arbitrary date ranges. Preserve their
  // native date labels; never present these as exact 28-day aggregates.
  const normalized = rows.map(row => {
    if (typeof row.Query !== 'string' || !row.Query.trim()) throw new Error('invalid_bing_dimension');
    return { date: date(row.Date), value: row.Query, clicks: count(row.Clicks), impressions: count(row.Impressions),
      averagePosition: position(row.AvgImpressionPosition) };
  });
  const dates = [...new Set(normalized.map(r=>r.date).filter(d=>d<=end))].sort().slice(-4);
  const selected = normalized.filter(r=>dates.includes(r.date));
  const grouped = new Map<string,{clicks:number;impressions:number;weight:number;positioned:number}>();
  for (const r of selected) {
    const a = grouped.get(r.value) ?? {clicks:0,impressions:0,weight:0,positioned:0};
    a.clicks+=r.clicks; a.impressions+=r.impressions;
    if(r.averagePosition !== null) {a.weight+=r.averagePosition*r.impressions;a.positioned+=r.impressions;}
    grouped.set(r.value,a);
  }
  const ranked = [...grouped].map(([value,a])=>({ [kind]: value.slice(0,kind==='query'?220:1200),
    ...summary(a.clicks,a.impressions), averagePosition:a.positioned?a.weight/a.positioned:null }));
  ranked.sort((a,b)=>b.clicks-a.clicks||b.impressions-a.impressions);
  return { scope:'provider_top_rows_only', granularity:'weekly', bucketDates:dates, sourceRowCount:selected.length,
    distinctCount: ranked.length, truncated: ranked.length>50, rows:ranked.slice(0,50) };
}
async function capture<T>(action:()=>Promise<T>) {
  try { const data=await action(); return { status:'succeeded' as const, data }; }
  catch(error) {return {status:'failed' as const, reason:safeReason(error), data:null};}
}
export function createBingWebmasterCollector(apiKey = process.env.BING_WEBMASTER_API_KEY, fetcher: Fetcher = fetch, options: { enrollAntonbase?: boolean; publishDnsProof?: (property:string,code:unknown)=>Promise<string> } = {}) {
  const key = apiKey?.trim();
  // One account lookup per batch, with exact verified-property matching.
  let sites: Promise<Row[]> | undefined;
  return async (productionUrl: string, periods: Periods) => {
    const capturedAt=new Date().toISOString();
    if(!key) return {status:'skipped',reason:'bing_credentials_not_configured',capturedAt};
    let registered:Row[];
    try {registered=await (sites ??= request(key,'GetUserSites',fetcher));}
    catch(error) {return {status:'failed',reason:safeReason(error),capturedAt};}
    const identity=siteIdentity(productionUrl);
    let match=identity ? registered.find(r=>r.IsVerified===true && siteIdentity(r.Url)===identity) : undefined;
    let dnsProof: string | null = null;
    let enrollment: 'already_verified'|'verified_now'|'not_registered'|'verification_required'|'failed' = match?'already_verified':'not_registered';
    if (!match && options.enrollAntonbase && mayEnroll(identity,registered)) {
      try {
        const exact=registered.find(r=>siteIdentity(r.Url)===identity);
        const target=typeof exact?.Url==='string'?exact.Url:new URL(productionUrl).origin+'/';
        if(!exact) await mutateSite(key,'AddSite',target,fetcher);
        registered=await (sites=request(key,'GetUserSites',fetcher));
        match=registered.find(r=>r.IsVerified===true && siteIdentity(r.Url)===identity);
        if (!match) {
          await mutateSite(key,'VerifySite',target,fetcher);
          registered=await (sites=request(key,'GetUserSites',fetcher));
          match=registered.find(r=>r.IsVerified===true && siteIdentity(r.Url)===identity);
        }
        if(!match && options.publishDnsProof) {
          const pending=registered.find(r=>siteIdentity(r.Url)===identity);
          if(pending) {
            dnsProof=await options.publishDnsProof(target,pending.DnsVerificationCode);
            if(dnsProof==='dns_proof_created'||dnsProof==='dns_proof_exists') {
              await mutateSite(key,'VerifySite',target,fetcher);
              registered=await (sites=request(key,'GetUserSites',fetcher));
              match=registered.find(r=>r.IsVerified===true && siteIdentity(r.Url)===identity);
            }
          }
        }
        enrollment=match?'verified_now':'verification_required';
      } catch(error) { sites=undefined; return {status:'failed',reason:safeReason(error),capturedAt,enrollment:'failed' as const,dnsProof}; }
    } else if (!match && registered.some(r=>siteIdentity(r.Url)===identity)) enrollment='verification_required';
    if(!match || typeof match.Url!=='string') return {status:'skipped',reason:enrollment==='verification_required'?'bing_property_verification_required':'bing_exact_verified_property_not_found',capturedAt,enrollment,dnsProof};
    const property=match.Url;
    const rank=await capture(async()=>traffic(await request(key,'GetRankAndTrafficStats',fetcher,property),periods));
    const queries=await capture(async()=>dimension(await request(key,'GetQueryStats',fetcher,property),periods.current28.end,'query'));
    const pages=await capture(async()=>dimension(await request(key,'GetPageStats',fetcher,property),periods.current28.end,'page'));
    const crawl=await capture(async()=>crawlStats(await request(key,'GetCrawlStats',fetcher,property)));
    const successes=[rank,queries,pages,crawl].filter(x=>x.status==='succeeded').length;
    return {status:successes===4?'succeeded':successes?'partial':'failed',capturedAt,property,enrollment,dnsProof,rank,queries,pages,crawl};
  };
}
export type BingWebmasterDigest = Awaited<ReturnType<ReturnType<typeof createBingWebmasterCollector>>>;
