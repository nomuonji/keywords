import { SaxesParser } from 'saxes';

const NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const MAX_DOCUMENT = 10 * 1024 * 1024;
const MAX_CHILDREN = 50;
const MAX_PAGES = 100_000;
type Check = { url: string; containsText: string; internalLinks: readonly string[] };

export function isSitemapTarget(raw: string): boolean {
  const url = new URL(raw);
  return /\/(?:[a-z0-9_-]+-)?sitemap(?:[-_.][a-z0-9_-]+)*\.xml$/i.test(url.pathname);
}

export function sitemapFileSegments(url: URL): string[] {
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
      || !url.pathname.endsWith('.xml')) throw Error('Invalid sitemap target URL');
  const segments = url.pathname.slice(1).split('/').map(segment => decodeURIComponent(segment));
  if (segments.some(segment => !segment || segment === '.' || segment === '..' || /[/\\\0\r\n]/.test(segment))) {
    throw Error('Unsafe sitemap output path');
  }
  return segments;
}

function pageIdentity(raw: string): string {
  const url = new URL(raw);
  if (url.pathname.length > 1 && url.pathname.endsWith('/') && !url.pathname.endsWith('//')) {
    url.pathname = url.pathname.slice(0, -1);
  }
  url.pathname = url.pathname.replace(/%[a-f0-9]{2}/gi, s => s.toUpperCase());
  return url.href;
}

// Strict XML parse (no DTD/entity expansion), direct namespace-qualified loc
// children only. Reject malformed, empty, duplicate or off-site documents.
export function parseDeliverySitemap(xml: string, origin: string): { isIndex: boolean; entries: string[] } {
  if (Buffer.byteLength(xml, 'utf8') > MAX_DOCUMENT) throw Error('Sitemap exceeds verification byte limit');
  const parser = new SaxesParser({ xmlns: true });
  let root = '';
  let depth = 0;
  let entry = false;
  let loc = false;
  let locSeen = false;
  let value = '';
  const entries = new Set<string>();
  parser.on('error', error => { throw error; });
  parser.on('doctype', () => { throw Error('Sitemap DOCTYPE is not permitted'); });
  parser.on('opentag', tag => {
    depth++;
    if (depth === 1) {
      if (tag.uri !== NS || !['urlset', 'sitemapindex'].includes(tag.local)) throw Error('Invalid sitemap XML root');
      root = tag.local;
    } else if (depth === 2) {
      if (tag.uri !== NS || tag.local !== (root === 'urlset' ? 'url' : 'sitemap')) throw Error('Invalid sitemap entry');
      entry = true;
      locSeen = false;
    } else if (loc) {
      throw Error('Nested markup in sitemap loc');
    } else if (depth === 3 && entry && tag.uri === NS && tag.local === 'loc') {
      if (locSeen) throw Error('Duplicate loc in sitemap entry');
      locSeen = true;
      loc = true;
      value = '';
    }
  });
  const onText = (text: string) => { if (loc) value += text; };
  parser.on('text', onText);
  parser.on('cdata', onText);
  parser.on('closetag', () => {
    if (depth === 3 && loc) {
      const raw = value.trim();
      if (!raw || /\s/.test(raw)) throw Error('Invalid sitemap loc');
      const url = new URL(raw);
      if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password || url.href.includes('#')) {
        throw Error('Sitemap loc outside registered site');
      }
      if (root === 'sitemapindex') sitemapFileSegments(url);
      if (entries.has(url.href)) throw Error('Duplicate sitemap loc');
      entries.add(url.href);
      if (entries.size > (root === 'sitemapindex' ? MAX_CHILDREN : 50_000)) throw Error('Sitemap entry limit exceeded');
      loc = false;
    }
    if (depth === 2) {
      if (!locSeen) throw Error('Missing sitemap loc');
      entry = false;
    }
    depth--;
  });
  parser.write(xml).close();
  if (!root || depth !== 0 || !entries.size) throw Error('Empty sitemap');
  return { isIndex: root === 'sitemapindex', entries: [...entries] };
}

export function sitemapXmlContentType(value: string | null): boolean {
  const media = value?.split(';', 1)[0].trim().toLowerCase();
  return media === 'application/xml' || media === 'text/xml';
}

export async function verifySitemapTarget(raw: string, read: (url: URL) => Promise<string>, checks: readonly Check[]): Promise<Set<string>> {
  const url = new URL(raw);
  sitemapFileSegments(url);
  const xml = await read(url);
  const root = parseDeliverySitemap(xml, url.origin);
  const pages = new Set<string>();
  const add = (entries: string[]) => {
    for (const entry of entries) {
      const key = pageIdentity(entry);
      if (pages.has(key)) throw Error('Duplicate sitemap page across URL variants or children');
      pages.add(key);
      if (pages.size > MAX_PAGES) throw Error('Sitemap verification page limit exceeded');
    }
  };
  if (root.isIndex) {
    for (const child of root.entries) {
      if (child === url.href) throw Error('Sitemap index references itself');
      const parsed = parseDeliverySitemap(await read(new URL(child)), url.origin);
      if (parsed.isIndex) throw Error('Nested sitemap index is not supported');
      add(parsed.entries);
    }
  } else add(root.entries);
  const locations = new Set([...root.entries.map(pageIdentity), ...pages]);
  for (const check of checks) {
    if (check.url !== raw || !xml.includes(check.containsText)) throw Error('Required sitemap text missing');
    for (const link of check.internalLinks) {
      if (!locations.has(pageIdentity(link))) throw Error('Required sitemap loc missing');
    }
  }
  return pages;
}

export function robotsNoindex(html: string): boolean {
  for (const tag of html.matchAll(/<meta(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)) {
    const attrs = new Map<string,string>();
    for (const a of tag[0].slice(5,-1).matchAll(/([^\s=/"'<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g)) {
      const key = a[1].toLowerCase();
      if (!attrs.has(key)) attrs.set(key, (a[2] ?? a[3] ?? a[4]).toLowerCase());
    }
    if (attrs.get('name') === 'robots' && /(?:^|[\s,])(?:noindex|none)(?:$|[\s,])/.test(attrs.get('content') ?? '')) return true;
  }
  return false;
}

// An explicitly targeted sitemap and companion page are verified together:
// a noindex companion must be omitted, and an indexable companion included.
// The two historical recovery tasks have additional owner-defined requirements
// that were recorded as prose before structured assertions existed.
export function verifySitemapCompanions(
  pages: ReadonlySet<string>, companions: readonly { raw: string; noindex: boolean }[],
  task?: { id?: string; repo?: string; siteId?: string }
): void {
  for (const page of companions) {
    const listed = pages.has(pageIdentity(page.raw));
    if (listed === page.noindex) throw Error('Sitemap companion indexability mismatch: ' + new URL(page.raw).pathname);
  }
  if (task?.id === '72fb7b13-26a8-4f07-901e-eea740ae2004' && task.repo === 'nomuonji/bloom-life' && task.siteId === 'bloom-life') {
    if (!companions.some(p => new URL(p.raw).pathname.replace(/\/$/, '') === '/search' && p.noindex)) {
      throw Error('Bloom search page requires noindex');
    }
  }
  if (task?.id === '011bea99-1feb-45b1-ba25-08a3ff34acc2' && task.repo === 'nomuonji/kaisha-compass' && task.siteId === 'kaisha-compass') {
    for (const family of ['/company-law/', '/practice/']) {
      if (!companions.some(p => new URL(p.raw).pathname === family && !p.noindex)
          || ![...pages].some(p => new URL(p).pathname.startsWith(family) && new URL(p).pathname.length > family.length)) {
        throw Error('Required sitemap route family missing: ' + family);
      }
    }
  }
}
