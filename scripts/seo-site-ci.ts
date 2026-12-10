import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { SeoTaskRecord } from '../packages/db/src/site-operations-schema.js';
import { approvedStaticNodeProfile } from './seo-static-node-profile.js';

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
  for (const check of checks) {
    if (check.url !== raw || !html.includes(check.containsText)) throw Error(`Required page text missing at ${url.pathname}`);
    for (const link of check.internalLinks) {
      if (!html.includes(link) && !html.includes(new URL(link).pathname)) {
        throw Error(`Required internal link missing at ${url.pathname}`);
      }
    }
  }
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

type SiteBuildProfile = {generated: string; name: string; renderer: string[] | null};

export function siteBuildProfile(
  task: Pick<SeoTaskRecord, 'repo' | 'siteId' | 'targetUrls'>,
  pkg: SiteBuildManifest,
  locked: boolean,
  configuredProfile?: string
): SiteBuildProfile {
  if (!pkg.scripts?.build) throw Error('Approved site profile lacks a build script');
  if (pkg.dependencies?.astro) return {generated:'dist',name:'Astro',renderer:null};
  if (pkg.dependencies?.['@docusaurus/core']) return {generated:'build',name:'Docusaurus',renderer:null};
  if (pkg.dependencies?.next) return {generated:'.next/server/app',name:'Next',renderer:null};
  if (approvedStaticNodeProfile(task,pkg)) return {generated:'dist',name:'Yohaku static Node',renderer:null};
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
    if (raw.length > VINEXT_MAX_URL_BYTES || raw !== profile.origin + url.pathname ||
        url.origin !== profile.origin || !/^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?)?$/.test(url.pathname)) {
      throw Error('Vinext target must be a canonical HTTPS URL on its registered origin');
    }
  }
  return {generated:'',name:'Vinext Cloudflare',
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
    const locked = await exists(join(root, 'package-lock.json'));
    // The runner-supplied mapping is never forwarded into either container.
    const profile = siteBuildProfile(task, pkg, locked, process.env.SEO_VINEXT_BUILD_PROFILE);
    const installCommand = locked ? 'npm ci --no-audit --no-fund' : 'npm install --no-audit --no-fund --package-lock=false';
    // Build untrusted site source without forwarding controller credentials.
    // Docker daemons behind hosted Actions runners may not share the runner's
    // filesystem: docker cp streams the checkout instead of relying on a bind
    // mount that silently exposes an empty /work.
    // The container deliberately drops CAP_FOWNER/DAC_OVERRIDE: chmod *inside*
    // Docker cannot modify host-owned files copied via docker cp. Fix the mode
    // of this temporary, private (mkdtemp 0700) checkout on the runner first;
    // the contents copied to Docker remain credential-free and writable for
    // generated OG images and static outputs.
    await command('chmod', ['-R', 'a+rwX', root], root, 120_000);
    const output = join(root, profile.generated);
    let builder = '';
    let renderer = '';
    let snapshot = '';
    const dockerOptions = [
      '--security-opt=no-new-privileges', '--cap-drop=ALL',
      '--pids-limit=256', '--memory=4g', '--cpus=2', '-w', '/work',
    ];
    const containerId = (v: string) => v.split(/\r?\n/).map(line => line.trim()).filter(line => /^[a-f0-9]{64}$/.test(line)).pop() ?? '';
    try {
      builder = containerId(await command('docker', [
        'create', ...dockerOptions, 'node:22-bookworm', 'sh', '-lc', profile.name === 'Yohaku static Node' ? 'npm run build' : `${installCommand} && npm run build`
      ], root, 120_000));
      if (!builder) throw Error('Docker create returned no build container ID');
      if (profile.renderer) {
        // docker commit would omit bind-mounted and volume-backed files. The
        // build input is copied into the container layer, never mounted.
        const mounts = (await command('docker', ['inspect','-f','{{json .Mounts}}',builder], root, 20_000)).trim();
        if (mounts !== '[]' && mounts !== 'null') throw Error('Vinext build container must not use external mounts');
      }
      await command('docker', ['cp', `${root}/.`, `${builder}:/work`], root, 120_000);
      try { await command('docker', ['start', '-a', builder], root, 780_000); }
      catch (error) {
        // A build error includes untrusted site output. On the opt-in SSR
        // profile do not emit its private source or output to public CI logs.
        if (profile.renderer) throw Error('Isolated locked Vinext build failed');
        throw error;
      }
      const exitCode = (await command('docker', ['inspect', '-f', '{{.State.ExitCode}}', builder], root, 20_000)).trim();
      if (exitCode !== '0') throw Error(`Isolated site build failed (${exitCode})`);
      if (profile.renderer) {
        // Retain the build and its locked dependencies entirely inside the
        // daemon. No untrusted output tree is copied or extracted on the host.
        const result = (await command('docker', ['commit', builder], root, 120_000)).trim();
        if (!/^sha256:[a-f0-9]{64}$/.test(result)) throw Error('Docker commit returned no build snapshot ID');
        snapshot = result;
        renderer = containerId(await command('docker', [
          'create', ...dockerOptions, '--network=none', '--read-only',
          '--tmpfs', '/tmp:rw,nosuid,nodev,noexec,size=16m', snapshot, ...profile.renderer
        ], root, 120_000));
        if (!renderer) throw Error('Docker create returned no render container ID');
        const confinement = (await command('docker', ['inspect','-f','{{.HostConfig.NetworkMode}} {{.HostConfig.ReadonlyRootfs}}',renderer], root, 20_000)).trim();
        if (confinement !== 'none true') throw Error('Vinext renderer requires no network and a read-only filesystem');
        const capture = await runVinextCapture(renderer, root, task.targetUrls.length);
        verifyVinextCapture(capture, task.targetUrls, task.acceptanceChecks ?? []);
      } else {
        await mkdir(dirname(output), { recursive: true });
        await command('docker', ['cp', `${builder}:/work/${profile.generated}`, output], root, 120_000);
      }
    } finally {
      for (const id of [renderer, builder].filter(Boolean)) {
        try { await command('docker', ['rm', '-f', id], root, 20_000); }
        catch (error) { console.warn(`Docker container cleanup failed: ${String(error)}`); }
      }
      if (snapshot) {
        try { await command('docker', ['image', 'rm', snapshot], root, 20_000); }
        catch (error) { console.warn(`Docker snapshot cleanup failed: ${String(error)}`); }
      }
    }
    if (!profile.renderer) {
      if (!(await exists(output))) throw Error('Build succeeded without the expected generated HTML directory');
      for (const raw of task.targetUrls) {
        const url = new URL(raw);
        if (url.protocol !== 'https:') throw Error('Target URL must use HTTPS');
        const candidates = htmlPath(output, url.pathname);
        const file = (await Promise.all(candidates.map(exists))).findIndex(Boolean);
        if (file < 0) throw Error(`No generated HTML for target ${url.pathname}`);
        const html = await readFile(candidates[file], 'utf8');
        // Optional text/link assertions supplement real build, route and canonical checks.
        verifyGeneratedPage(html, raw, (task.acceptanceChecks ?? []).filter(check => check.url === raw));
      }
    }
    return `Central CI passed at exact ${head}${combineMainSha ? ` combined with disjoint current main ${combineMainSha}` : ''}: approved ${profile.name} build and ${task.targetUrls.length} generated target/canonical checks.`;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
