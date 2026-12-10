import { createHash } from 'node:crypto';

// Keep the exact sitemap URL (including trailing slash) in the manifest.
export function sitemapInventoryFingerprint(urls: string[], lastmods: Record<string, string>): string {
  const entries = urls.map(url => [url, lastmods[url] ?? null]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

type Previous = { lastChangedAt?: string | null; lastCrawlTime?: string | null; lastInspectedAt?: string | null };

// A partial sitemap, missing/conflicting date or backwards correction must
// never erase a newer observation. Do not enqueue old historical lastmod dates
// merely because the cache was migrated to this manifest format.
export function sitemapLastmodPatch(previous: Previous | undefined, date: string | undefined, complete: boolean): { lastChangedAt?: string } {
  if (!complete || !date) return {};
  const millis = Date.parse(date);
  if (!Number.isFinite(millis) || millis > Date.now() || new Date(millis).toISOString() !== date) return {};
  const previousChanged = Date.parse(previous?.lastChangedAt ?? '');
  if (Number.isFinite(previousChanged) && millis <= previousChanged) return {};
  // A crawl is stronger evidence than the inspection timestamp. For URLs
  // without a recorded crawl, only a change after the last inspection is new.
  const crawl = Date.parse(previous?.lastCrawlTime ?? '');
  const inspected = Date.parse(previous?.lastInspectedAt ?? '');
  const observed = Number.isFinite(crawl) ? crawl : inspected;
  if (Number.isFinite(observed) && millis <= observed) return {};
  return { lastChangedAt: date };
}
