import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyGeneratedPage, vinextBuildCommand } from './seo-site-ci.js';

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
console.log('Central generated-page route/canonical smoke passed (optional assertions)');

const vinext = 'https://vinext.example/articles/example-article';
const task = {repo:'owner/example-site',siteId:'test-vinext',targetUrls:[vinext]};
const profile = JSON.stringify({repo:task.repo,siteId:task.siteId,origin:'https://vinext.example'});
const buildCommand = (t: Parameters<typeof vinextBuildCommand>[0], p: Parameters<typeof vinextBuildCommand>[1], locked: boolean) =>
  vinextBuildCommand(t, p, locked, profile);
const manifest = {
  devDependencies:{vinext:'1.0.0-beta.2','@cloudflare/vite-plugin':'1.37.1'},
  scripts:{build:'npm run editorial:check && vinext build','editorial:check':'node scripts/editorial-gate.mjs'}
};
const args = buildCommand(task, manifest, true);
assert.throws(() => vinextBuildCommand(task, manifest, true), /No approved/);
for (const invalid of ['invalid-json', 'null', JSON.stringify({repo:task.repo,siteId:task.siteId,origin:'http://vinext.example'}),
  JSON.stringify({repo:task.repo,siteId:task.siteId,origin:'https://vinext.example/path'})]) {
  assert.throws(() => vinextBuildCommand(task, manifest, true, invalid), /No approved/);
}
assert.ok(args);
assert.deepEqual(args.slice(0, 2), ['sh', '-lc']);
assert.match(args[2], /npm ci --no-audit --no-fund && npm run build/);
assert.match(args[2], /"\$1" "\$2"$/);
assert.equal(args[5], JSON.stringify([vinext]));
assert.throws(() => buildCommand({...task, repo:'someone/site'}, manifest, true), /No approved/);
assert.throws(() => buildCommand({...task, siteId:'incorrect'}, manifest, true), /No approved/);
assert.throws(() => buildCommand(task, manifest, false), /No approved/);
assert.throws(() => buildCommand(task, {...manifest, scripts:{build:'vinext build'}}, true), /No approved/);
assert.throws(() => buildCommand(task, { ...manifest, devDependencies:{vinext:'1'} }, true), /No approved/);
assert.equal(vinextBuildCommand(task, {dependencies:{astro:'5'}}, true), null);
for (const bad of ['https://outside.example/articles/example-article', vinext + '?x=$(echo bad)',
  vinext.replace('https://', 'https://user:pass@'), vinext + '#bad', 'https://vinext.example/%00']) {
  assert.throws(() => buildCommand({...task, targetUrls:[bad]}, manifest, true));
}

const work = mkdtempSync(join(tmpdir(), 'vinext-ci-smoke-'));
try {
  mkdirSync(join(work, 'dist/server'), {recursive:true});
  writeFileSync(join(work, 'package.json'), '{"type":"module"}');
  writeFileSync(join(work, 'dist/server/index.js'), `
export default {
  async fetch(req, env, ctx) {
    if (req.url !== 'https://vinext.example/articles/example-article' ||
        req.headers.get('accept') !== 'text/html') return new Response('wrong route', {status:404});
    if (Object.keys(env).join() !== 'ASSETS' ||
        (await env.ASSETS.fetch(req)).status !== 404 ||
        process.env.SEO_DELIVERY_GITHUB_TOKEN ||
        process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
        process.env.CLOUDFLARE_API_TOKEN || process.env.SEO_VINEXT_BUILD_PROFILE) throw Error('unexpected credential or real binding');
    ctx.waitUntil(Promise.resolve());
    const mode = process.env.FIXTURE;
    const canonical = mode === 'bad-canonical' ? req.url + '-wrong' : req.url;
    const type = mode === 'nonhtml' ? 'text/plain' : 'text/html; charset=utf-8';
    const body = mode === 'malformed' ? '<html><head></head></html>' :
      mode === 'oversize' ? 'x'.repeat(1024 * 1024 + 1) :
      '<html><head><link rel="canonical" href="' + canonical + '"></head>' +
      '<body><main>Corrected article <a href="/articles/another-example">Related</a></main></body></html>';
    return new Response(body, {status:mode === '404' ? 404 : 200, headers:{'content-type':type}});
  }
};
`);
  const output = join(work, '.seo-vinext-html');
  const assertions = [{url:vinext, containsText:'Corrected article',
    internalLinks:['https://vinext.example/articles/another-example']}];
  const run = (mode: string, raw = vinext) => {
    rmSync(output, {recursive:true, force:true});
    // Run the exact Node payload passed to Docker. Give the Worker a fresh,
    // credential-free environment; no host credentials or live bindings.
    return spawnSync(process.execPath, ['--input-type=module', '-e', args[4], JSON.stringify([raw])],
      {cwd:work, env:{FIXTURE:mode}, encoding:'utf8', timeout:5_000});
  };
  assert.equal(run('valid').status, 0);
  assert.doesNotThrow(() => verifyGeneratedPage(readFileSync(join(output,'0.html'),'utf8'),vinext,assertions));
  assert.equal(run('bad-canonical').status, 0);
  assert.throws(() => verifyGeneratedPage(readFileSync(join(output,'0.html'),'utf8'),vinext,assertions), /Canonical mismatch/);
  assert.equal(run('malformed').status, 0);
  assert.throws(() => verifyGeneratedPage(readFileSync(join(output,'0.html'),'utf8'),vinext,assertions), /body missing/);
  for (const result of [run('404'), run('nonhtml'), run('valid', vinext + '-wrong')]) {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /did not return HTTP 200 HTML/);
  }
  const huge = run('oversize');
  assert.notEqual(huge.status, 0);
  assert.match(huge.stderr, /per-route size limit/);
} finally {
  rmSync(work, {recursive:true, force:true});
}
console.log('Opt-in Vinext built-response profile smoke passed');
