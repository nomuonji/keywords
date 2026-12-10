import assert from 'node:assert/strict';
import { approvedStaticNodeProfile, YOHaku_BUILD } from './seo-static-node-profile.js';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { readBoundedVinextCapture, siteBuildProfile, verifyGeneratedPage, verifyVinextCapture } from './seo-site-ci.js';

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
const manifest = {
  devDependencies:{vinext:'1.0.0-beta.2','@cloudflare/vite-plugin':'1.37.1'},
  scripts:{build:'npm run editorial:check && vinext build','editorial:check':'node scripts/editorial-gate.mjs'}
};
const select = (t: Parameters<typeof siteBuildProfile>[0], p: Parameters<typeof siteBuildProfile>[1], locked: boolean) =>
  siteBuildProfile(t, p, locked, profile);
const renderer = select(task, manifest, true).renderer;
assert.ok(renderer);
assert.deepEqual(renderer.slice(0,3), ['node','--input-type=module','-e']);
assert.equal(renderer[4], JSON.stringify([vinext]));
assert.throws(() => siteBuildProfile(task, manifest, true), /No approved/);
for (const invalid of ['invalid-json', 'null', JSON.stringify({repo:task.repo,siteId:task.siteId,origin:'http://vinext.example'}),
  JSON.stringify({repo:task.repo,siteId:task.siteId,origin:'https://vinext.example/path'})]) {
  assert.throws(() => siteBuildProfile(task, manifest, true, invalid), /No approved/);
}
assert.throws(() => select({...task,repo:'someone/site'},manifest,true), /No approved/);
assert.throws(() => select({...task,siteId:'incorrect'},manifest,true), /No approved/);
assert.throws(() => select(task,manifest,false), /No approved/);
assert.throws(() => select(task,{...manifest,scripts:{build:'vinext build'}},true), /No approved/);
assert.throws(() => select(task,{...manifest,devDependencies:{vinext:'1'}},true), /No approved/);
for (const [dep,name,generated] of [['astro','Astro','dist'],['@docusaurus/core','Docusaurus','build'],['next','Next','.next/server/app']]) {
  assert.deepEqual(select({...task,repo:'other/known'}, {...manifest,dependencies:{[dep]:'1'}}, false),
    {name,generated,renderer:null});
}
for (const bad of ['https://outside.example/articles/example-article', vinext + '?x=$(echo bad)',
  vinext + '?', vinext + '#', vinext.replace('https://', 'https://user:pass@'),
  vinext.replace('.example/', '.example:443/'), vinext.replace('.example/', '.example/./'),
  vinext.replace('.example/', '.example/x/../'), vinext.replace('.example/', '.example/%2e%2e/'),
  vinext.replace('.example/', '.example\\'), 'https://vinext.example/%00', 'https://vinext.example/a//b']) {
  assert.throws(() => select({...task,targetUrls:[bad]},manifest,true));
}
assert.throws(() => select({...task,targetUrls:[vinext,vinext]},manifest,true), /target count/);

const work = mkdtempSync(join(tmpdir(), 'vinext-ci-smoke-'));
try {
  mkdirSync(join(work,'dist/server'),{recursive:true});
  writeFileSync(join(work,'package.json'),'{"type":"module"}');
  const injected = join(work,'.seo-vinext-html');
  symlinkSync('/vinext-fixture/should-not-be-read',injected); // A site-created output path is never consumed.
  writeFileSync(join(work,'dist/server/index.js'),`
export default {
  async fetch(req, env, ctx) {
    if (req.url !== 'https://vinext.example/articles/example-article' ||
        req.headers.get('accept') !== 'text/html') return new Response('wrong route', {status:404});
    if (Object.keys(env).join() !== 'ASSETS' || (await env.ASSETS.fetch(req)).status !== 404 ||
        process.env.SEO_DELIVERY_GITHUB_TOKEN || process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
        process.env.CLOUDFLARE_API_TOKEN || process.env.SEO_VINEXT_BUILD_PROFILE) {
      throw Error('unexpected credential or real binding');
    }
    ctx.waitUntil(Promise.resolve());
    const mode = process.env.FIXTURE;
    if (mode === 'extra') process.stdout.write('unexpected output');
    const canonical = mode === 'bad-canonical' ? req.url + '-wrong' :
      mode === 'slash-canonical' ? req.url + '/' : req.url;
    const type = mode === 'nonhtml' ? 'text/htmlish; charset=utf-8' : 'text/html; charset=utf-8';
    const head = '<html><head><link rel="canonical" href="' + canonical + '"></head>';
    const body = mode === 'malformed' ? head + '</html>' : mode === 'oversize' ? 'x'.repeat(1024 * 1024 + 1) :
      head + '<body><main>Corrected article <a href="/articles/another-example">Related</a></main></body></html>';
    return new Response(body,{status:mode === '404' ? 404 : 200,headers:{'content-type':type}});
  }
};
`);
  const assertions = [{url:vinext,containsText:'Corrected article',
    internalLinks:['https://vinext.example/articles/another-example']}];
  const run = (mode: string, raw = vinext) =>
    spawnSync(process.execPath,[...renderer.slice(1,4),JSON.stringify([raw])],
      {cwd:work,env:{FIXTURE:mode},encoding:'utf8',timeout:5_000});
  const good = run('valid');
  assert.equal(good.status,0);
  assert.doesNotThrow(() => verifyVinextCapture(good.stdout,[vinext],assertions));
  assert.equal(readlinkSync(injected),'/vinext-fixture/should-not-be-read');
  for (const mode of ['bad-canonical','slash-canonical']) {
    const result = run(mode);
    assert.equal(result.status,0);
    assert.throws(() => verifyVinextCapture(result.stdout,[vinext],assertions), /exactly match/);
  }
  const malformed = run('malformed');
  assert.equal(malformed.status,0);
  assert.throws(() => verifyVinextCapture(malformed.stdout,[vinext],assertions), /generated HTML checks/);
  assert.throws(() => verifyVinextCapture(run('extra').stdout,[vinext],assertions), /Invalid Vinext capture frame/);
  const [row] = JSON.parse(good.stdout);
  assert.throws(() => verifyVinextCapture(JSON.stringify([row,row]),[vinext],assertions), /exactly the requested/);
  assert.throws(() => verifyVinextCapture(JSON.stringify([{...row,path:'/absolute/file'}]),[vinext],assertions), /invalid target/);
  assert.throws(() => verifyVinextCapture(JSON.stringify([{...row,body:Buffer.alloc(1024*1024+1).toString('base64')}]),[vinext],assertions), /invalid/);
  for (const result of [run('404'),run('nonhtml'),run('valid',vinext+'-wrong')]) {
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/did not return HTTP 200 HTML/);
  }
  const huge = run('oversize');
  assert.notEqual(huge.status,0);
  assert.match(huge.stderr,/per-route size limit/);
  assert.equal(await readBoundedVinextCapture(Readable.from([Buffer.from(good.stdout)]),1),good.stdout);
  await assert.rejects(readBoundedVinextCapture(Readable.from([Buffer.alloc(800_000),Buffer.alloc(800_000)]),1),
    /transport byte limit/);
} finally {
  rmSync(work,{recursive:true,force:true});
}
console.log('Opt-in Vinext built-response profile smoke passed');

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

assert.deepEqual(siteBuildProfile(yohakuTask,yohakuPkg,false),{generated:'dist',name:'Yohaku static Node',renderer:null});
assert.throws(()=>siteBuildProfile({...yohakuTask,repo:'other/yohaku-blog'},yohakuPkg,false),/No approved/);
assert.throws(()=>siteBuildProfile(yohakuTask,{...yohakuPkg,scripts:{build:'node build.mjs'}},false),/No approved/);
assert.throws(()=>siteBuildProfile(yohakuTask,{...yohakuPkg,devDependencies:{vinext:'1'}},false),/No approved/);
console.log('Integrated Yohaku and Vinext profile selection passed');
