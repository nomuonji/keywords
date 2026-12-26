import { linkIdentity, generatedAnchorDestinations } from './seo-anchor-evidence.js';

export function canonicalOf(html: string): string | null {
  const tag = html.match(/<link\b[^>]*\brel=["']canonical["'][^>]*>/i)?.[0]
    ?? html.match(/<link\b[^>]*\bhref=["'][^"']+["'][^>]*\brel=["']canonical["'][^>]*>/i)?.[0];
  return tag?.match(/\bhref=["']([^"']+)["']/i)?.[1] ?? null;
}

export function verifyGeneratedPage(
  html: string, raw: string,
  checks: readonly { url: string; containsText: string; internalLinks: readonly string[] }[]
): void {
  const url = new URL(raw);
  if (!/<(?:main|article|body)\b/i.test(html)) throw Error(`Generated HTML body missing at ${url.pathname}`);
  const canonical = canonicalOf(html);
  // Static site generators routinely canonicalize the same page to a final
  // slash. Preserve origin, path segments, query and scheme verification.
  const normalized = (value: string) => {
    const parsed = new URL(value, raw);
    parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return parsed.href;
  };
  if (!canonical || normalized(canonical) !== normalized(raw)) {
    throw Error(`Canonical mismatch at ${url.pathname}: ${canonical ?? 'absent'}`);
  }
  const destinations = generatedAnchorDestinations(html, raw);
  for (const check of checks) {
    if (check.url !== raw || !html.includes(check.containsText)) throw Error(`Required page text missing at ${url.pathname}`);
    for (const link of check.internalLinks) {
      const expected = linkIdentity(link, raw);
      if (!expected || !destinations.has(expected)) {
        throw Error(`Required internal link missing at ${url.pathname}`);
      }
    }
  }
}

