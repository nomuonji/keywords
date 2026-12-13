import { linkIdentity, generatedAnchorDestinations } from './seo-anchor-evidence.js';
import { spawn } from 'node:child_process';
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { SeoTaskRecord } from '../packages/db/src/site-operations-schema.js';
import { approvedStaticNodeProfile } from './seo-static-node-profile.js';
import { isSitemapTarget, sitemapFileSegments, verifySitemapTarget, verifySitemapCompanions, robotsNoindex } from './seo-sitemap-evidence.js';

const SAFE_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SHA = /^[a-f0-9]{40}$/;
const MAX_OUTPUT = 16_000;

async function command(bin: string, argv: string[], cwd: string, timeoutMs: number, extraEnv: Record<string, string> = {}): Promise<string> {
  return new Promise((fulfill, reject) => {
    const child = spawn(bin, argv, { cwd, shell: false, env: { ...process.env, CI: '1', ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const append = (chunk: Buffer) => { output = (output + chunk.toString('utf8')).slice(-MAX_OUTPUT); };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      code === 0 ? fulfill(output) : reject(Error(`${bin} failed (${signal ?? code}): ${output.slice(-3000)}`));
    });
  });
}

// Match a+rwX for the private temporary checkout using Node's filesystem
// primitives. Do not follow symlinks or chmod their targets. Fail closed on
// missing/unreadable paths rather than masking an incomplete checkout.
export async function prepareCheckoutPermissions(path: string): Promise<void> {
  const info = await lstat(path);
  if (info.isSymbolicLink()) return;
  if (!info.isDirectory() && !info.isFile()) throw Error('Unexpected special file in isolated checkout');
  await chmod(path, (info.mode & 0o7777) | 0o666 | (info.isDirectory() || (info.mode & 0o111) ? 0o111 : 0));
  if (info.isDirectory()) {
    for (const entry of await readdir(path)) await prepareCheckoutPermissions(join(path, entry));
  }
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true, () => false);
}

function htmlPath(root: string, pathname: string): string[] {
  const path = decodeURIComponent(pathname);
  if (path.includes('\\') || path.split('/').includes('..') || /[\0\r\n]/.test(path)) throw Error('Unsafe target URL path');
  const slug = path.replace(/^\/+|\/+$/g, '');
  const candidates = slug
    ? [join(root, slug, 'index.html'), join(root, slug + '.html')]
    : [join(root, 'index.html')];
  return candidates.filter(candidate => resolve(candidate).startsWith(resolve(root) + '/'));
}

function canonicalOf(html: string): string | null {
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

// Book Discovery deploys Next's static export directory, not the server build's
// intermediate .next/server/app tree. Keep the approved profile narrow; other
// Next sites keep their existing output contract.
export function nextGeneratedDirectory(task: Pick<SeoTaskRecord, 'repo' | 'siteId'>, config: string): 'out' | '.next/server/app' {
  if (task.repo !== 'nomuonji/book-discovery' || task.siteId !== 'wiki-book-discovery') return '.next/server/app';
  if (!/^\s*output:\s*["']export["']\s*,\s*$/m.test(config)) {
    throw Error('Book Discovery static export config missing');
  }
  return 'out';
}

type SiteBuildManifest = {
  name?: string;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  workspaces?: unknown;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
};

function vinextProfile(raw: string | undefined): {repo: string; siteId: string; origin: string} | null {
  if (!raw || raw.length > 512) return null;
  try {
    const p = JSON.parse(raw) as Record<string, unknown>;
    if (!p || Array.isArray(p) || Object.keys(p).length !== 3 ||
        typeof p.repo !== 'string' || !SAFE_REPO.test(p.repo) ||
        typeof p.siteId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(p.siteId) ||
        typeof p.origin !== 'string') return null;
    const url = new URL(p.origin);
    if (url.protocol !== 'https:' || url.origin !== p.origin) return null;
    return {repo:p.repo, siteId:p.siteId, origin:p.origin};
  } catch {
    return null; // Never print the runner's configured mapping.
  }
}
const VINEXT_MAX_BYTES = 1024 * 1024;
const VINEXT_MAX_TARGETS = 16;
const VINEXT_MAX_URL_BYTES = 512;
const VINEXT_FRAME_OVERHEAD = 1024;

function vinextMediaType(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 256 &&
    value.split(';', 1)[0].trim().toLowerCase() === 'text/html';
}

// Central-owned code; runs only in the second Docker container, with no
// network, no host mounts, and no deployed services, bindings, or tokens.
// Rendered pages travel as one bounded protocol frame, not filesystem paths.
const VINEXT_RENDER = String.raw`
const targets = JSON.parse(process.argv[1]);
console.log = console.info = console.debug = console.error.bind(console);
const { default: worker } = await import('./dist/server/index.js');
if (typeof worker?.fetch !== 'function') throw Error('Built Vinext Worker has no fetch handler');
const results = [];
for (const raw of targets) {
  const req = new Request(raw, {headers:{accept:'text/html'}});
  const pending = [];
  const res = await worker.fetch(req, {
    ASSETS: {fetch: async () => new Response('Not found', {status:404})}
  }, {
    waitUntil(promise) { pending.push(Promise.resolve(promise)); },
    passThroughOnException() {}
  });
  const media = res?.headers?.get('content-type');
  if (res?.status !== 200 || !media || media.length > 256 ||
      media.split(';', 1)[0].trim().toLowerCase() !== 'text/html') {
    throw Error('Built Vinext target did not return HTTP 200 HTML');
  }
  const reader = res.body?.getReader();
  if (!reader) throw Error('Built Vinext response has no body');
  const chunks = [];
  let bytes = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 1024 * 1024) {
      await reader.cancel();
      throw Error('Built Vinext HTML exceeds the per-route size limit');
    }
    chunks.push(value);
  }
  await Promise.all(pending);
  results.push({url:raw,status:res.status,media,body:Buffer.concat(chunks).toString('base64')});
}
process.stdout.write(JSON.stringify(results));
`;

type VinextBuildProfile = {name: 'Vinext Cloudflare'; renderer: string[]};

export function vinextBuildProfile(
  task: Pick<SeoTaskRecord, 'repo' | 'siteId' | 'targetUrls'>,
  pkg: SiteBuildManifest,
  locked: boolean,
  configuredProfile?: string
): VinextBuildProfile {
  if (!pkg.scripts?.build) throw Error('Approved site profile lacks a build script');
  // This isolated opt-in branch must not change an already-approved static
  // profile, including Next export and either allowlisted static Node site.
  if (pkg.dependencies?.astro || pkg.dependencies?.['@docusaurus/core'] || pkg.dependencies?.next || approvedStaticNodeProfile(task,pkg)) {
    throw Error('Static profile must use the existing static verifier');
  }
  const vinext = pkg.devDependencies?.vinext ?? pkg.dependencies?.vinext;
  if (!vinext) throw Error('No approved site build profile for this repository');
  const cloudflare = pkg.devDependencies?.['@cloudflare/vite-plugin'] ?? pkg.dependencies?.['@cloudflare/vite-plugin'];
  const profile = vinextProfile(configuredProfile);
  if (!profile || task.repo !== profile.repo || task.siteId !== profile.siteId || !cloudflare ||
      pkg.scripts.build !== 'npm run editorial:check && vinext build' ||
      pkg.scripts['editorial:check'] !== 'node scripts/editorial-gate.mjs' || !locked) {
    throw Error('No approved locked Vinext Cloudflare profile for this repository');
  }
  if (!task.targetUrls.length || task.targetUrls.length > VINEXT_MAX_TARGETS ||
      new Set(task.targetUrls).size !== task.targetUrls.length) throw Error('Invalid Vinext target count');
  for (const raw of task.targetUrls) {
    if (!URL.canParse(raw)) throw Error('Invalid Vinext target URL');
    const url = new URL(raw);
    // This narrowly scoped profile accepts root or plain, ASCII slug routes.
    // Comparing before using WHATWG-normalized paths rejects encoded paths,
    // dot traversal, backslashes, noncanonical authority and empty ?/# suffixes.
    if (isSitemapTarget(raw) || raw.length > VINEXT_MAX_URL_BYTES || raw !== profile.origin + url.pathname ||
        url.origin !== profile.origin || !/^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?)?$/.test(url.pathname)) {
      throw Error('Vinext target must be a canonical HTTPS URL on its registered origin');
    }
  }
  return {name:'Vinext Cloudflare',
    renderer:['node','--input-type=module','-e',VINEXT_RENDER,JSON.stringify(task.targetUrls)]};
}

export async function readBoundedVinextCapture(stdout: AsyncIterable<Uint8Array>, targetCount: number): Promise<string> {
  if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > VINEXT_MAX_TARGETS) {
    throw Error('Invalid Vinext capture count');
  }
  const max = 2 + targetCount * (4 * Math.ceil(VINEXT_MAX_BYTES / 3) + VINEXT_FRAME_OVERHEAD);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stdout) {
    size += chunk.byteLength;
    if (size > max) throw Error('Vinext capture exceeded its transport byte limit');
    chunks.push(chunk);
  }
  return new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks));
}

export function verifyVinextCapture(
  frame: string, targets: readonly string[],
  checks: readonly {url: string; containsText: string; internalLinks: readonly string[]}[]
): void {
  let rows: unknown;
  try { rows = JSON.parse(frame); }
  catch { throw Error('Invalid Vinext capture frame'); }
  if (!Array.isArray(rows) || rows.length !== targets.length || JSON.stringify(rows) !== frame) {
    throw Error('Vinext capture did not contain exactly the requested targets');
  }
  targets.forEach((raw,index) => {
    const row = rows[index];
    if (!row || Object.keys(row).length !== 4 || row.url !== raw || row.status !== 200 ||
        !vinextMediaType(row.media) || typeof row.body !== 'string' || !row.body ||
        row.body.length > 4 * Math.ceil(VINEXT_MAX_BYTES / 3)) {
      throw Error('Vinext capture contained an invalid target response');
    }
    const bytes = Buffer.from(row.body, 'base64');
    if (bytes.length === 0 || bytes.length > VINEXT_MAX_BYTES || bytes.toString('base64') !== row.body) {
      throw Error('Vinext capture contained invalid HTML bytes');
    }
    const html = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
    if (canonicalOf(html) !== raw) throw Error('Vinext capture canonical did not exactly match the target');
    try { verifyGeneratedPage(html, raw, checks.filter(check => check.url === raw)); }
    catch { throw Error('Vinext target did not pass generated HTML checks'); }
  });
}

async function runVinextCapture(containerId: string, cwd: string, targetCount: number): Promise<string> {
  // Docker itself is the boundary: no controller env or files are passed to
  // the renderer. Ignore untrusted stderr rather than putting it in CI logs.
  const child = spawn('docker', ['start','-a',containerId], {cwd, shell:false, stdio:['ignore','pipe','ignore']});
  const exited = new Promise<number | null>((fulfill,reject) => {
    child.once('error',reject);
    child.once('close',fulfill);
  });
  const timer = setTimeout(() => child.kill('SIGKILL'), 180_000);
  try {
    if (!child.stdout) throw Error('Isolated Vinext renderer stdout unavailable');
    const [frame,exit] = await Promise.all([readBoundedVinextCapture(child.stdout,targetCount),exited]);
    if (exit !== 0) throw Error('Isolated Vinext renderer failed or timed out');
    return frame;
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
}

async function verifyIsolatedVinextBuild(task: SeoTaskRecord, root: string, profile: VinextBuildProfile): Promise<void> {
  // A checked-in built Worker must not masquerade as actual build output.
  if (await exists(join(root,'dist/server'))) throw Error('Vinext server output already exists before build');
  // The source tree is sufficient; no repository history enters the containers.
  await rm(join(root,'.git'),{recursive:true,force:true});
  await prepareCheckoutPermissions(root);
  let builder='', renderer='', snapshot='';
  const options=['--security-opt=no-new-privileges','--cap-drop=ALL','--pids-limit=256','--memory=4g','--cpus=2','-w','/work'];
  const containerId=(v:string)=>v.split(/\r?\n/).map(line=>line.trim()).filter(line=>/^[a-f0-9]{64}$/.test(line)).pop()??'';
  try {
    builder=containerId(await command('docker',['create',...options,'node:22-bookworm','sh','-lc','npm ci --no-audit --no-fund && npm run build'],root,120_000));
    if(!builder)throw Error('Vinext builder ID missing');
    const mounts=(await command('docker',['inspect','-f','{{json .Mounts}}',builder],root,20_000)).trim();
    if(mounts!=='[]'&&mounts!=='null')throw Error('Vinext builder external mounts prohibited');
    await command('docker',['cp',root+'/.',builder+':/work'],root,120_000);
    await command('docker',['start','-a',builder],root,780_000);
    if((await command('docker',['inspect','-f','{{.State.ExitCode}}',builder],root,20_000)).trim()!=='0')throw Error('Vinext builder failed');
    snapshot=(await command('docker',['commit',builder],root,120_000)).trim();
    if(!/^sha256:[a-f0-9]{64}$/.test(snapshot))throw Error('Vinext snapshot ID missing');
    renderer=containerId(await command('docker',['create',...options,'--network=none','--read-only','--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=16m',snapshot,...profile.renderer],root,120_000));
    if(!renderer)throw Error('Vinext renderer ID missing');
    const confinement=(await command('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.HostConfig.ReadonlyRootfs}}',renderer],root,20_000)).trim();
    if(confinement!=='none true')throw Error('Vinext renderer confinement missing');
    const renderMounts=(await command('docker',['inspect','-f','{{json .Mounts}}',renderer],root,20_000)).trim();
    if(renderMounts!=='[]'&&renderMounts!=='null')throw Error('Vinext renderer external mounts prohibited');
    verifyVinextCapture(await runVinextCapture(renderer,root,task.targetUrls.length),task.targetUrls,task.acceptanceChecks??[]);
  } catch {
    // Never publish private site build output, Docker output, or HTML in logs.
    throw Error('Isolated Vinext build or target verification failed');
  } finally {
    for(const id of [renderer,builder].filter(Boolean)) {
      try{await command('docker',['rm','-f',id],root,20_000);}catch{console.warn('Vinext container cleanup failed');}
    }
    if(/^sha256:[a-f0-9]{64}$/.test(snapshot)){
      try{await command('docker',['image','rm',snapshot],root,20_000);}catch{console.warn('Vinext snapshot cleanup failed');}
    }
  }
}

export async function verifySeoSiteBuild(task: SeoTaskRecord, sha: string, combineMainSha?: string): Promise<string> {
  if (!SAFE_REPO.test(task.repo) || !SHA.test(sha) || (combineMainSha !== undefined && !SHA.test(combineMainSha)) || task.targetUrls.length === 0) {
    throw Error('Central CI needs a valid repository, exact commit SHA and target URLs');
  }
  // Hosted Actions may run the Docker daemon outside the runner's /tmp mount.
  // Place the isolated source below GITHUB_WORKSPACE so its bind mount is visible.
  const root = await mkdtemp(join(process.env.GITHUB_WORKSPACE ?? tmpdir(), '.seo-site-ci-'));
  try {
    await command('git', ['init', '--quiet'], root, 20_000);
    await command('git', ['remote', 'add', 'origin', `https://github.com/${task.repo}.git`], root, 20_000);
    // Managed site repositories can be private. Authorize *only* the Git fetch
    // with the existing delivery token. Keep the remote URL/token out of logs
    // and never forward these Git credential variables into the Docker build.
    const gitToken = process.env.SEO_DELIVERY_GITHUB_TOKEN?.trim();
    const fetchEnv = gitToken ? {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${gitToken}`).toString('base64')}`
    } : {};
    await command('git', ['fetch', '--quiet', combineMainSha ? '--depth=50' : '--depth=1', 'origin', sha], root, 120_000, fetchEnv);
    await command('git', ['checkout', '--quiet', '--detach', 'FETCH_HEAD'], root, 20_000);
    const head = (await command('git', ['rev-parse', 'HEAD'], root, 20_000)).trim();
    if (head !== sha) throw Error('Central CI checked out a different commit');
    if (combineMainSha) {
      // Reconstruct the would-be PR merge as a temporary, uncommitted checkout.
      // Never write to GitHub here. Build this combined tree, not a stale branch
      // in isolation, when independently checked main changes are disjoint.
      await command('git', ['fetch', '--quiet', '--depth=50', 'origin', combineMainSha], root, 120_000, fetchEnv);
      const fetched = (await command('git', ['rev-parse', 'FETCH_HEAD'], root, 20_000)).trim();
      if (fetched !== combineMainSha) throw Error('Central CI fetched an unexpected default branch commit');
      await command('git', ['-c', 'user.email=seo-ci@invalid.example', '-c', 'user.name=SEO CI', 'merge', '--no-commit', '--no-ff', 'FETCH_HEAD'], root, 120_000);
      const unmerged = (await command('git', ['ls-files', '-u'], root, 20_000)).trim();
      if (unmerged) throw Error('Central CI detected an unresolved temporary main+PR merge');
      const retained = (await command('git', ['rev-parse', 'HEAD'], root, 20_000)).trim();
      if (retained !== sha) throw Error('Temporary preview unexpectedly changed source HEAD');
    }

    const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as SiteBuildManifest;
    const astro = Boolean(pkg.dependencies?.astro);
    const docusaurus = Boolean(pkg.dependencies?.['@docusaurus/core']);
    const next = Boolean(pkg.dependencies?.next);
    const staticNode = !astro && !docusaurus && !next && approvedStaticNodeProfile(task, pkg);
    if (!astro && !docusaurus && !next && !staticNode) {
      const profile=vinextBuildProfile(task,pkg,await exists(join(root,'package-lock.json')),process.env.SEO_VINEXT_BUILD_PROFILE);
      await verifyIsolatedVinextBuild(task,root,profile);
      return `Central CI passed at exact ${head}${combineMainSha ? ` combined with disjoint current main ${combineMainSha}` : ''}: approved ${profile.name} build and ${task.targetUrls.length} generated target checks (HTML/canonical and 0 sitemap XML).`;
    }
    if (!pkg.scripts?.build) throw Error('Approved site profile lacks a build script');
    // A committed npm lockfile gets reproducible npm ci. Several existing
    // Astro repos legitimately use npm without a committed lockfile; run the
    // real build with npm install instead of rejecting them before testing.
    const installCommand = await exists(join(root, 'package-lock.json'))
      ? 'npm ci --no-audit --no-fund'
      : 'npm install --no-audit --no-fund --package-lock=false';
    // Build untrusted site source without forwarding controller credentials.
    // Docker daemons behind hosted Actions runners may not share the runner's
    // filesystem: docker cp streams the checkout instead of relying on a bind
    // mount that silently exposes an empty /work.
    // The container deliberately drops CAP_FOWNER/DAC_OVERRIDE: chmod *inside*
    // Docker cannot modify host-owned files copied via docker cp. Fix the mode
    // of this temporary, private (mkdtemp 0700) checkout on the runner first;
    // the contents copied to Docker remain credential-free and writable for
    // generated OG images and static outputs.
    await prepareCheckoutPermissions(root);
    const bookExport = next && task.repo === 'nomuonji/book-discovery' && task.siteId === 'wiki-book-discovery';
    const generated = astro || staticNode ? 'dist' : docusaurus ? 'build' : nextGeneratedDirectory(task, bookExport ? await readFile(join(root, 'next.config.ts'), 'utf8') : '');
    // A generated directory must not be a checked-in artifact masquerading as
    // the actual build. This explicit export profile starts with no out tree.
    if (generated === 'out' && await exists(join(root, generated))) throw Error('Static export output already exists before build');
    const output = join(root, generated);
    let containerId = '';
    try {
      const createOutput = await command('docker', [
        'create', '--security-opt=no-new-privileges', '--cap-drop=ALL',
        '--pids-limit=256', '--memory=4g', '--cpus=2',
        '-w', '/work', 'node:22-bookworm',
        'sh', '-lc', staticNode ? 'npm run build' : `${installCommand} && npm run build`
      ], root, 120_000);
      // docker create may emit image-pull logs before its 64-hex container ID.
      containerId = createOutput.split(/\r?\n/).map(line => line.trim()).filter(line => /^[a-f0-9]{64}$/.test(line)).pop() ?? '';
      if (!containerId) throw Error(`Docker create returned no container ID: ${createOutput.slice(-400)}`);
      // The '/.' copies the contents, not an extra nested source directory.
      await command('docker', ['cp', `${root}/.`, `${containerId}:/work`], root, 120_000);
      const buildLog = await command('docker', ['start', '-a', containerId], root, 780_000);
      const exitCode = (await command('docker', ['inspect', '-f', '{{.State.ExitCode}}', containerId], root, 20_000)).trim();
      if (exitCode !== '0') throw Error(`Isolated site build failed (${exitCode}): ${buildLog.slice(-3000)}`);
      await mkdir(dirname(output), { recursive: true });
      await command('docker', ['cp', `${containerId}:/work/${generated}`, output], root, 120_000);
    } finally {
      if (containerId) {
        try { await command('docker', ['rm', '-f', containerId], root, 20_000); }
        catch (error) { console.warn(`Docker container cleanup failed: ${String(error)}`); }
      }
    }
    if (!(await exists(output))) throw Error('Build succeeded without the expected generated HTML directory');

    const sitemapPages = new Set<string>();
    const companions: {raw:string; noindex:boolean}[] = [];
    let sitemapCount = 0;
    for (const raw of task.targetUrls) {
      const url = new URL(raw);
      if (url.protocol !== 'https:') throw Error('Target URL must use HTTPS');
      if (isSitemapTarget(raw)) {
        const pages = await verifySitemapTarget(raw, async child => {
          const file = join(output, ...sitemapFileSegments(child));
          if (!resolve(file).startsWith(resolve(output) + '/') || !(await stat(file)).isFile()) {
            throw Error('Missing generated sitemap XML at ' + child.pathname);
          }
          return readFile(file, 'utf8');
        }, (task.acceptanceChecks ?? []).filter(check => check.url === raw));
        pages.forEach(page => sitemapPages.add(page));
        sitemapCount++;
        continue;
      }
      const candidates = htmlPath(output, url.pathname);
      const file = (await Promise.all(candidates.map(exists))).findIndex(Boolean);
      if (file < 0) throw Error(`No generated HTML for target ${url.pathname}`);
      const html = await readFile(candidates[file], 'utf8');
      // Optional text/link assertions supplement real build, route and canonical checks.
      verifyGeneratedPage(html, raw, (task.acceptanceChecks ?? []).filter(check => check.url === raw));
      companions.push({raw, noindex: robotsNoindex(html)});
    }
    if (sitemapCount) verifySitemapCompanions(sitemapPages, companions, task);
    return `Central CI passed at exact ${head}${combineMainSha ? ` combined with disjoint current main ${combineMainSha}` : ''}: approved ${staticNode ? 'static Node' : astro ? 'Astro' : docusaurus ? 'Docusaurus' : 'Next'} build and ${task.targetUrls.length} generated target checks (HTML/canonical and ${sitemapCount} sitemap XML).`;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
