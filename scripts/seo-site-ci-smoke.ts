import assert from 'node:assert/strict';
import { chmod, lstat, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isSitemapTarget, parseDeliverySitemap, verifySitemapTarget, verifySitemapCompanions, robotsNoindex, sitemapFileSegments } from './seo-sitemap-evidence.js';
import { verifyGeneratedPage, nextGeneratedDirectory, prepareCheckoutPermissions } from './seo-site-ci.js';
import { approvedStaticNodeProfile, YOHaku_BUILD, KAERIMICHI_BUILD } from './seo-static-node-profile.js';
import { centralTargetVerifierRetry } from './seo-delivery-throughput.js';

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

const kaerimichiTask = { repo: 'nomuonji/kaerimichi-blog', siteId: 'kaerimichi', targetUrls: ['https://kaerimichi.antonbase.com/situations/', 'https://kaerimichi.antonbase.com/'] };
const kaerimichiPkg = { name: 'kaerimichi', scripts: { build: 'node scripts/check-content-scope.mjs && node scripts/check-situations.mjs && node scripts/check-guides.mjs && node scripts/prepare-lp-photos.mjs && node build.mjs && node scripts/check-affiliate-lps.mjs' } };
assert.equal(KAERIMICHI_BUILD, kaerimichiPkg.scripts.build);
assert.equal(approvedStaticNodeProfile(kaerimichiTask, kaerimichiPkg), true);
for (const task of [
  { ...kaerimichiTask, repo: 'other/kaerimichi-blog' },
  { ...kaerimichiTask, siteId: 'other' },
  { ...kaerimichiTask, targetUrls: [] },
  ...['http://kaerimichi.antonbase.com/', 'https://kaerimichi.antonbase.com.evil.example/', 'https://user@kaerimichi.antonbase.com/', 'https://kaerimichi.antonbase.com/?q=private', 'https://kaerimichi.antonbase.com/#find?q=private', 'https://yohaku.antonbase.com/'].map(url => ({ ...kaerimichiTask, targetUrls: [url] }))
]) assert.equal(approvedStaticNodeProfile(task, kaerimichiPkg), false);
for (const pkg of [
  { ...kaerimichiPkg, name: 'yohaku' },
  { ...kaerimichiPkg, scripts: { build: YOHaku_BUILD } },
  { ...kaerimichiPkg, scripts: { ...kaerimichiPkg.scripts, prebuild: 'node extra.js' } },
  { ...kaerimichiPkg, scripts: { ...kaerimichiPkg.scripts, postbuild: 'node extra.js' } },
  { ...kaerimichiPkg, dependencies: { x: '1' } },
  { ...kaerimichiPkg, devDependencies: { x: '1' } },
  { ...kaerimichiPkg, optionalDependencies: { x: '1' } },
  { ...kaerimichiPkg, peerDependencies: { x: '1' } },
  { ...kaerimichiPkg, workspaces: [] },
]) assert.equal(approvedStaticNodeProfile(kaerimichiTask, pkg), false);
assert.equal(approvedStaticNodeProfile(yohakuTask, kaerimichiPkg), false);
assert.equal(approvedStaticNodeProfile(kaerimichiTask, yohakuPkg), false);
const kaerimichiRetry = { ...kaerimichiTask, id: 'seo-kaerimichi-share-search-20261212', deliveryHandoff: {
  lastError: 'Central site CI: No approved site build profile for this repository',
  headSha: '123599fbd057d0e5064f136de4a7ca554d26aeb4'
}, history: [] };
assert.equal(centralTargetVerifierRetry(kaerimichiRetry), true);
for (const task of [
  { ...kaerimichiRetry, id: 'other-task' },
  { ...kaerimichiRetry, repo: 'other/kaerimichi-blog' },
  { ...kaerimichiRetry, targetUrls: ['https://kaerimichi.antonbase.com/'] },
  { ...kaerimichiRetry, deliveryHandoff: { ...kaerimichiRetry.deliveryHandoff, headSha: 'a'.repeat(40) } },
  { ...kaerimichiRetry, deliveryHandoff: { ...kaerimichiRetry.deliveryHandoff, lastError: 'Central site CI: actual build failed' } },
  { ...kaerimichiRetry, history: [{ event: 'central_ci_target_verifier_retry', detail: 'already retried' }] },
]) assert.equal(centralTargetVerifierRetry(task), false);
assert.doesNotThrow(() => verifyGeneratedPage('<html><head><link rel="canonical" href="https://kaerimichi.antonbase.com/situations/"></head><body><main>場面</main></body></html>', kaerimichiTask.targetUrls[0], []));
assert.throws(() => verifyGeneratedPage('<html><head><link rel="canonical" href="https://kaerimichi.antonbase.com/"></head><body><main>場面</main></body></html>', kaerimichiTask.targetUrls[0], []), /Canonical mismatch/);
console.log('Kaerimichi static Node profile, canonical and exact single retry smoke passed');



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

const bookTask = { repo:'nomuonji/book-discovery', siteId:'wiki-book-discovery' };
const bookConfig = 'const nextConfig = {\n  output: "export",\n  trailingSlash: true,\n};';
assert.equal(nextGeneratedDirectory(bookTask, bookConfig), 'out');
assert.equal(nextGeneratedDirectory({ ...bookTask, repo:'nomuonji/job-world' }, bookConfig), '.next/server/app');
assert.equal(nextGeneratedDirectory({ ...bookTask, siteId:'wrong-site' }, bookConfig), '.next/server/app');
assert.throws(() => nextGeneratedDirectory(bookTask, 'const nextConfig = {\n  // output: "export",\n};'), /static export config missing/);
assert.throws(() => nextGeneratedDirectory(bookTask, 'const nextConfig = {\n  output: "standalone",\n};'), /static export config missing/);
const bookRetry = { ...bookTask, id:'seo-books-sf-first-book-current-master-20261214', targetUrls:['https://books.antonbase.com/sitemap.xml'], deliveryHandoff:{lastError:'Central site CI: Missing generated sitemap XML at /sitemap.xml',headSha:'a6be4c6781f7147bb741178d55bbc5f16868ae45'},history:[] };
assert.equal(centralTargetVerifierRetry(bookRetry), true);
assert.equal(centralTargetVerifierRetry({...bookRetry,deliveryHandoff:{...bookRetry.deliveryHandoff,headSha:'b'.repeat(40)}}), false);
assert.equal(centralTargetVerifierRetry({...bookRetry,deliveryHandoff:{...bookRetry.deliveryHandoff,lastError:'Central site CI: actual build failed'}}), false);
assert.equal(centralTargetVerifierRetry({...bookRetry,history:[{event:'central_ci_target_verifier_retry',detail:'already retried'}]}), false);
console.log('Book Discovery exact export output and one-shot verifier repair smoke passed');

// Regression: isolated build no longer needs an external chmod executable.
// Preserve executable bits and never chmod a symlink target outside the checkout.
const permissionFixture = await mkdtemp(join(tmpdir(), 'seo-mode-test-'));
try {
  const checkout = join(permissionFixture, 'checkout');
  const outside = join(permissionFixture, 'outside');
  const nested = join(checkout, 'nested');
  await mkdir(nested, { recursive: true });
  await writeFile(join(nested, 'data'), 'content');
  await writeFile(join(nested, 'run'), '#!/bin/sh');
  await writeFile(outside, 'private');
  await chmod(join(nested, 'data'), 0o400);
  await chmod(join(nested, 'run'), 0o500);
  await chmod(outside, 0o600);
  await chmod(nested, 0o500);
  await chmod(checkout, 0o500);
  // Create the link before restricting the parent is unnecessary on root,
  // but on a normal runner we must restore write access just for the fixture.
  await chmod(checkout, 0o700);
  await symlink(outside, join(checkout, 'external'));
  await chmod(checkout, 0o500);
  await prepareCheckoutPermissions(checkout);
  assert.equal((await lstat(checkout)).mode & 0o777, 0o777);
  assert.equal((await lstat(nested)).mode & 0o777, 0o777);
  assert.equal((await lstat(join(nested, 'data'))).mode & 0o777, 0o666);
  assert.equal((await lstat(join(nested, 'run'))).mode & 0o777, 0o777);
  assert.equal((await lstat(outside)).mode & 0o777, 0o600);
  assert.ok((await lstat(join(checkout, 'external'))).isSymbolicLink());
  await assert.rejects(prepareCheckoutPermissions(join(checkout, 'absent')), /ENOENT/);
} finally { await rm(permissionFixture, { recursive: true, force: true }); }
const museumRetry = { id:'a2a889c8-fbad-4f3c-8d10-fda6bdb5da2a', repo:'nomuonji/job-world', targetUrls:['https://job.antonbase.com/jobs/museum-curator'], deliveryHandoff:{lastError:'Central site CI: chmod failed (1): chmod: No such file or directory\n',headSha:'7dc7c22ec2a1fb35a9faa320b1d6d813c1c7c628'},history:[] };
assert.equal(centralTargetVerifierRetry(museumRetry), true);
assert.equal(centralTargetVerifierRetry({...museumRetry,deliveryHandoff:{...museumRetry.deliveryHandoff,lastError:'Central site CI: docker failed (1): build failed'}}), false);
assert.equal(centralTargetVerifierRetry({...museumRetry,deliveryHandoff:{...museumRetry.deliveryHandoff,headSha:'0'.repeat(40)}}), false);
assert.equal(centralTargetVerifierRetry({...museumRetry,history:[{event:'central_ci_target_verifier_retry',detail:'already retried'}]}), false);
console.log('Checkout permissions and exact museum build-environment retry regression passed');
