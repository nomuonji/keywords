import { spawn } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { SeoTaskRecord } from '../packages/db/src/site-operations-schema.js';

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
const VINEXT_OUTPUT = '.seo-vinext-html';
const VINEXT_MAX_BYTES = 1024 * 1024;

// This script is supplied by the central controller, not discovered in the
// site checkout. It runs only inside the same credential-free Docker container
// as the build and uses no deployed services, bindings or tokens.
const VINEXT_RENDER = String.raw`
import {mkdir, writeFile} from 'node:fs/promises';
const targets = JSON.parse(process.argv[1]);
const { default: worker } = await import('./dist/server/index.js');
if (typeof worker?.fetch !== 'function') throw Error('Built Vinext Worker has no fetch handler');
await mkdir('.seo-vinext-html');
for (const [index, raw] of targets.entries()) {
  const req = new Request(raw, {headers:{accept:'text/html'}});
  const pending = [];
  const res = await worker.fetch(req, {
    ASSETS: {fetch: async () => new Response('Not found', {status:404})}
  }, {
    waitUntil(promise) { pending.push(Promise.resolve(promise)); },
    passThroughOnException() {}
  });
  if (res?.status !== 200 || !/^text\/html\b/i.test(res.headers.get('content-type') ?? '')) {
    throw Error('Built Vinext target did not return HTTP 200 HTML: ' + new URL(raw).pathname);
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
  await writeFile('.seo-vinext-html/' + index + '.html', Buffer.concat(chunks), {flag:'wx'});
}
`;

export function vinextBuildCommand(
  task: Pick<SeoTaskRecord, 'repo' | 'siteId' | 'targetUrls'>,
  pkg: SiteBuildManifest,
  locked: boolean,
  configuredProfile?: string
): string[] | null {
  const vinext = pkg.devDependencies?.vinext ?? pkg.dependencies?.vinext;
  if (!vinext) return null;
  const cloudflare = pkg.devDependencies?.['@cloudflare/vite-plugin'] ?? pkg.dependencies?.['@cloudflare/vite-plugin'];
  const profile = vinextProfile(configuredProfile);
  if (!profile || task.repo !== profile.repo || task.siteId !== profile.siteId || !cloudflare ||
      pkg.scripts?.build !== 'npm run editorial:check && vinext build' ||
      pkg.scripts?.['editorial:check'] !== 'node scripts/editorial-gate.mjs' || !locked) {
    throw Error('No approved locked Vinext Cloudflare profile for this repository');
  }
  if (!task.targetUrls.length || task.targetUrls.length > 16) throw Error('Invalid Vinext target count');
  for (const raw of task.targetUrls) {
    const url = new URL(raw);
    if (url.origin !== profile.origin || url.username || url.password || url.search || url.hash) {
      throw Error('Vinext target must use the registered production origin and a clean path');
    }
    htmlPath('/work', url.pathname); // same path validation as the static output profiles
  }
  // Pass code and URLs as separate argv entries; no URL or source is
  // interpolated into the shell, and no credential flags are used.
  return [
    'sh', '-lc',
    'npm ci --no-audit --no-fund && npm run build && node --input-type=module -e "$1" "$2"',
    'seo-vinext-render', VINEXT_RENDER, JSON.stringify(task.targetUrls),
  ];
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
    // The runner-supplied mapping is trusted here and never forwarded into Docker.
    const vinext = vinextBuildCommand(task, pkg, locked, process.env.SEO_VINEXT_BUILD_PROFILE);
    const astro = Boolean(pkg.dependencies?.astro);
    const docusaurus = Boolean(pkg.dependencies?.['@docusaurus/core']);
    const next = Boolean(pkg.dependencies?.next);
    if (!astro && !docusaurus && !next && !vinext) throw Error('No approved site build profile for this repository');
    if (!pkg.scripts?.build) throw Error('Approved site profile lacks a build script');
    // A committed npm lockfile gets reproducible npm ci. Several existing
    // Astro repos legitimately use npm without a committed lockfile; run the
    // real build with npm install instead of rejecting them before testing.
    const installCommand = locked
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
    await command('chmod', ['-R', 'a+rwX', root], root, 120_000);
    const generated = vinext ? VINEXT_OUTPUT : astro ? 'dist' : docusaurus ? 'build' : '.next/server/app';
    const output = join(root, generated);
    let containerId = '';
    try {
      const createOutput = await command('docker', [
        'create', '--security-opt=no-new-privileges', '--cap-drop=ALL',
        '--pids-limit=256', '--memory=4g', '--cpus=2',
        '-w', '/work', 'node:22-bookworm',
        ...(vinext ?? ['sh', '-lc', `${installCommand} && npm run build`])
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

    if (vinext && !(await lstat(output)).isDirectory()) throw Error('Vinext output is not a regular directory');
    for (const [index, raw] of task.targetUrls.entries()) {
      const url = new URL(raw);
      if (url.protocol !== 'https:') throw Error('Target URL must use HTTPS');
      const candidates = vinext ? [join(output, `${index}.html`)] : htmlPath(output, url.pathname);
      const file = (await Promise.all(candidates.map(exists))).findIndex(Boolean);
      if (file < 0) throw Error(`No generated HTML for target ${url.pathname}`);
      if (vinext) {
        const info = await lstat(candidates[file]);
        if (!info.isFile() || info.size === 0 || info.size > VINEXT_MAX_BYTES) {
          throw Error(`Invalid Vinext HTML artifact for target ${url.pathname}`);
        }
      }
      const html = await readFile(candidates[file], 'utf8');
      // Optional text/link assertions supplement real build, route and canonical checks.
      verifyGeneratedPage(html, raw, (task.acceptanceChecks ?? []).filter(check => check.url === raw));
    }
    return `Central CI passed at exact ${head}${combineMainSha ? ` combined with disjoint current main ${combineMainSha}` : ''}: approved ${vinext ? 'Vinext Cloudflare' : astro ? 'Astro' : docusaurus ? 'Docusaurus' : 'Next'} build and ${task.targetUrls.length} generated target/canonical checks.`;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
