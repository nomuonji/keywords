// Compare actual anchor destinations, not arbitrary HTML substrings. URL
// serialization normalizes literal Unicode to UTF-8 percent encoding. Retain
// encoded separators, origin, query and fragment; allow one trailing slash.
export function linkIdentity(value: string, base: string): string | null {
  try {
    const url = new URL(value, base);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    url.pathname = (url.pathname.replace(/\/$/, '') || '/').replace(/%[a-f0-9]{2}/gi, s => s.toUpperCase());
    return url.href;
  } catch { return null; }
}

export function generatedAnchorDestinations(html: string, base: string): Set<string> {
  const destinations = new Set<string>();
  // Match complete tags respecting quoted attributes; skip comments and
  // raw-text elements so markup-shaped strings are not treated as links.
  const tags = /<!--[\s\S]*?-->|<(script|style|textarea|title|template)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1\s*>|<a(?=[\s/>])((?:[^"'<>]|"[^"]*"|'[^']*')*)>|<(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  for (const tag of html.matchAll(tags)) {
    if (tag[2] === undefined) continue;
    const attrs = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g;
    for (const attr of tag[2].matchAll(attrs)) {
      if (attr[1].toLowerCase() !== 'href') continue;
      const raw = attr[2] ?? attr[3] ?? attr[4];
      if (raw !== undefined) {
        const value = raw.replace(/&amp;|&#(?:x([0-9a-f]+)|([0-9]+));/gi, (entity, hex, dec) => {
          if (entity.toLowerCase() === '&amp;') return '&';
          const code = hex ? parseInt(hex, 16) : Number(dec);
          return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
        });
        const identity = linkIdentity(value, base);
        if (identity) destinations.add(identity);
      }
      break; // HTML uses the first occurrence of a duplicate attribute.
    }
  }
  return destinations;
}

