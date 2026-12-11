import assert from 'node:assert/strict';
import { isSitemapTarget, parseDeliverySitemap, verifySitemapTarget, verifySitemapCompanions, robotsNoindex, sitemapFileSegments } from './seo-sitemap-evidence.js';
import { verifyGeneratedPage } from './seo-site-ci.js';
import { approvedStaticNodeProfile, YOHaku_BUILD } from './seo-static-node-profile.js';

const url = 'https://example.com/guides/a/';
const check = [{ url, containsText: 'Evidence-based article correction', internalLinks: ['https://example.com/guides/b/'] }];
const page = `<!doctype html><html><head><link rel="canonical" href="${url}"></head><body><main>Evidence-based article correction <a href="/guides/b/">Related</a></main></body></html>`;
assert.doesNotThrow(() => verifyGeneratedPage(page, url, check));
assert.throws(() => verifyGeneratedPage(page.replace('Evidence-based article correction', 'Old text'), url, check), /text missing/);
assert.throws(() => verifyGeneratedPage(page.replace('/guides/b/', '/other/'), url, check), /internal link missing/);
assert.throws(() => verifyGeneratedPage(page.replace(url, 'https://example.com/other/'), url, check), /Canonical mismatch/);
// No exact-string assertions is normal; generated page and canonical must still be valid.
assert.doesNotThrow(() => verifyGeneratedPage(page, url, []));
assert.doesNotThrow(() => verifyGeneratedPage(page, url.slice(0, -1), []));
assert.throws(() => verifyGeneratedPage(page, 'https://another.example/guides/a', []), /Canonical mismatch/);
assert.throws(() => verifyGeneratedPage(page.replace(url, 'https://example.com/other/'), url, []), /Canonical mismatch/);
assert.throws(() => verifyGeneratedPage('<html><head></head></html>', url, []), /body missing/);

// Regression: the Kampo category href can be literal Unicode, encoded UTF-8,
// or rendered without the final slash. A different host/path or text is not a link.
const category = '/category/%E7%94%9F%E8%96%AC%E8%BE%9E%E5%85%B8/';
const categoryChecks = [{ ...check[0], internalLinks: ['https://example.com' + category] }];
for (const href of ['/category/生薬辞典', category.toLowerCase(), 'https://example.com' + category]) {
  assert.doesNotThrow(() => verifyGeneratedPage(page.replace('/guides/b/', href), url, categoryChecks));
}
for (const href of ['https://evil.example' + category, category + 'extra', category + '?x=1', '/category/生薬辞典%2F']) {
  assert.throws(() => verifyGeneratedPage(page.replace('/guides/b/', href), url, categoryChecks), /internal link missing/);
}
for (const fake of [
  '<span>' + category + '</span>',
  '<a-card href="' + category + '">fake</a-card>',
  '<template><a href="' + category + '">fake</a></template>',
  '<!-- <a href="' + category + '">fake</a> -->',
  '<script>const x = \'<a href="' + category + '">fake</a>\';</script>',
  '<a data-href="' + category + '" href="/other/">fake</a>',
  '<a title=\'href="' + category + '"\' href="/other/">fake</a>',
]) {
  assert.throws(() => verifyGeneratedPage(page.replace('<a href="/guides/b/">Related</a>', fake), url, categoryChecks), /internal link missing/);
}
const queryChecks = [{ ...check[0], internalLinks: ['https://example.com/guides/b/?a=1&b=2'] }];
assert.doesNotThrow(() => verifyGeneratedPage(page.replace('/guides/b/', '/guides/b/?a=1&amp;b=2'), url, queryChecks));

console.log('Central generated-page route/canonical smoke passed (optional assertions)');

const yohakuTask = { repo: 'nomuonji/yohaku-blog', siteId: 'yohaku', targetUrls: ['https://yohaku.antonbase.com/c/work/'] };
const yohakuPkg = { name: 'yohaku', scripts: { build: 'node scripts/check-content-scope.mjs && node scripts/prepare-og-photos.mjs && node build.mjs && node scripts/check-landing-focus.mjs' } };
assert.equal(YOHaku_BUILD, yohakuPkg.scripts.build);
assert.equal(approvedStaticNodeProfile(yohakuTask, yohakuPkg), true);
for (const task of [
  { ...yohakuTask, repo: 'other/yohaku-blog' },
  { ...yohakuTask, siteId: 'other' },
  { ...yohakuTask, targetUrls: [] },
  ...['http://yohaku.antonbase.com/', 'https://yohaku.antonbase.com.evil.example/', 'https://user@yohaku.antonbase.com/', 'https://yohaku.antonbase.com/?x=1', 'https://yohaku.antonbase.com/#x', 'bad'].map(url => ({ ...yohakuTask, targetUrls: [url] })),
]) assert.equal(approvedStaticNodeProfile(task, yohakuPkg), false);
for (const pkg of [
  { ...yohakuPkg, name: 'other' },
  { ...yohakuPkg, scripts: { build: 'node build.mjs' } },
  { ...yohakuPkg, scripts: { ...yohakuPkg.scripts, prebuild: 'node extra.js' } },
  { ...yohakuPkg, scripts: { ...yohakuPkg.scripts, postbuild: 'node extra.js' } },
  { ...yohakuPkg, dependencies: { x: '1' } },
  { ...yohakuPkg, devDependencies: { x: '1' } },
  { ...yohakuPkg, optionalDependencies: { x: '1' } },
  { ...yohakuPkg, peerDependencies: { x: '1' } },
  { ...yohakuPkg, workspaces: [] },
]) assert.equal(approvedStaticNodeProfile(yohakuTask, pkg), false);
assert.doesNotThrow(() => verifyGeneratedPage('<html><head><link rel="canonical" href="https://yohaku.antonbase.com/c/work/"></head><body><main>仕事</main></body></html>', yohakuTask.targetUrls[0], []));
assert.throws(() => verifyGeneratedPage('<html><head><link rel="canonical" href="https://yohaku.antonbase.com/"></head><body><main>仕事</main></body></html>', yohakuTask.targetUrls[0], []), /Canonical mismatch/);
console.log('Yohaku static Node allowlist and canonical rejection smoke passed');


const smOrigin = 'https://example.com';
const smRoot = smOrigin + '/sitemap-index.xml';
const smChild = smOrigin + '/sitemap-0.xml';
const namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const urlset = (urls: string[]) => '<urlset xmlns="' + namespace + '">' + urls.map(u => '<url><loc>' + u + '</loc></url>').join('') + '</urlset>';
const index = '<sitemapindex xmlns="' + namespace + '"><sitemap><loc>' + smChild + '</loc></sitemap></sitemapindex>';
const body = urlset([smOrigin + '/guides/a/', smOrigin + '/guides/b/?a=1&amp;b=2']);
assert.equal(isSitemapTarget(smRoot), true);
assert.equal(isSitemapTarget(smOrigin + '/guides/a/'), false);
assert.deepEqual(sitemapFileSegments(new URL(smChild)), ['sitemap-0.xml']);
assert.throws(() => sitemapFileSegments(new URL(smOrigin + '/%2f/sitemap.xml')), /Unsafe/);
assert.deepEqual(parseDeliverySitemap(body, smOrigin).entries, [smOrigin + '/guides/a/', smOrigin + '/guides/b/?a=1&b=2']);
for (const invalid of [
  '<html><body>wrong</body></html>',
  '<urlset/>',
  '<!DOCTYPE urlset [<!ENTITY x SYSTEM "file:///etc/passwd">]>' + body,
  body.replace('</urlset>', ''),
  urlset([]),
  urlset([smOrigin + '/a', smOrigin + '/a']),
  urlset(['https://elsewhere.example/a']),
  urlset([smOrigin + '/a#frag']),
  body.replace('<loc>', '<loc><b/>'),
]) assert.throws(() => parseDeliverySitemap(invalid, smOrigin));
const loaded: string[] = [];
const pages = await verifySitemapTarget(smRoot, async child => {
  loaded.push(child.href);
  return child.href === smRoot ? index : body;
}, [{url:smRoot, containsText:'sitemapindex', internalLinks:[smOrigin + '/guides/a/']}]);
assert.deepEqual(loaded, [smRoot,smChild]);
assert.ok(pages.has(smOrigin + '/guides/a'));
await assert.rejects(verifySitemapTarget(smRoot, async child => child.href === smRoot ? index : '<html/>', []));
await assert.rejects(verifySitemapTarget(smRoot, async () => index, []), /Nested/);
assert.doesNotThrow(() => verifySitemapCompanions(pages, [
  {raw:smOrigin + '/guides/a/', noindex:false},
  {raw:smOrigin + '/search/', noindex:true}
]));
assert.throws(() => verifySitemapCompanions(pages, [{raw:smOrigin + '/guides/a/', noindex:true}]), /indexability mismatch/);
assert.throws(() => verifySitemapCompanions(pages, [{raw:smOrigin + '/missing/', noindex:false}]), /indexability mismatch/);
assert.equal(robotsNoindex('<meta content="noindex, follow" name="robots">'),true);
assert.equal(robotsNoindex('<meta name="description" content="noindex">'),false);
assert.throws(() => verifySitemapCompanions(new Set(), [], {id:'72fb7b13-26a8-4f07-901e-eea740ae2004',repo:'nomuonji/bloom-life',siteId:'bloom-life'}), /requires noindex/);
assert.throws(() => verifySitemapCompanions(new Set(), [], {id:'011bea99-1feb-45b1-ba25-08a3ff34acc2',repo:'nomuonji/kaisha-compass',siteId:'kaisha-compass'}), /route family missing/);
console.log('Sitemap target XML/index/companion regression passed');
