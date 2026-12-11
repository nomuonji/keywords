import assert from 'node:assert/strict';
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
