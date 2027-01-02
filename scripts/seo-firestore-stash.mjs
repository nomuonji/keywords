import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const schemas = new Set(['my46-reconciliation-v1', 'my46-technical-verification-v1']);
const statuses = ['proposed', 'ready', 'issued', 'in_progress', 'completed', 'cancelled', 'superseded'];
const sha40 = x => typeof x === 'string' && /^[a-f0-9]{40}$/.test(x);
const sha64 = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const risk = x => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1;
const digest = x => createHash('sha256').update(x).digest('hex');
const canonical = x => Array.isArray(x) ? x.map(canonical) : x && typeof x === 'object'
  ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canonical(x[k])])) : x;
const encoded = x => JSON.stringify(canonical(x));
const fail = message => { throw Error(message); };
const urlsOf = r => r.schema === 'my46-technical-verification-v1' ? r.affected.map(a => a.url) : [r.url];

function publicUrl(raw) {
  try {
    const u = new URL(raw);
    return u.href === raw && u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash;
  } catch { return false; }
}
function noSecrets(x) {
  if (Array.isArray(x)) return x.forEach(noSecrets);
  if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) {
      if (/(?:password|secret|credential|authorization|access.?token|api.?key)/i.test(k)) fail('Sensitive field in stash');
      noSecrets(v);
    }
  } else if (typeof x === 'string' && /(?:Bearer\s+[A-Za-z0-9_.-]{12,}|gh[pousr]_[A-Za-z0-9_]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i.test(x)) {
    fail('Sensitive value in stash');
  }
}
export function validateRecords(input) {
  const records = Array.isArray(input) ? input : [input];
  if (!records.length) fail('Empty stash');
  noSecrets(records);
  for (const r of records) {
    if (!r || !schemas.has(r.schema)) fail('Unsupported record schema');
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r.repository || '') ||
        !Number.isSafeInteger(r.pr) || r.pr < 1 || !sha40(r.head) || !sha40(r.mergeCommit)) fail('Invalid PR identity');
    if (r.ledger !== 'pending') fail('Only pending records may be captured');
    if (r.schema === 'my46-reconciliation-v1') {
      if (!publicUrl(r.url) || !r.path || !sha40(r.newBlob) || !sha64(r.fullSha) || !risk(r.valueRisk) ||
          (r.claimRisk != null && !risk(r.claimRisk))) fail('Invalid article evidence');
    } else {
      if (!Array.isArray(r.files) || !r.files.length || !Array.isArray(r.affected) || !r.affected.length) fail('Invalid technical scope');
      for (const f of r.files) if (!f.path || !sha40(f.newBlob)) fail('Invalid technical file');
      for (const a of r.affected) if (!publicUrl(a.url) || !sha40(a.sourceBlob) || !sha64(a.fullSha)) fail('Invalid affected article');
    }
    if (r.renderingRevision && (!Number.isSafeInteger(r.renderingRevision.pr) || !sha40(r.renderingRevision.mergeCommit))) fail('Invalid rendering revision');
  }
  return records;
}

export function capture(input, directory) {
  const records = validateRecords(input);
  const hash = digest(encoded(records));
  const envelope = { format: 'my46-stash-v1', digest: hash, records };
  const bytes = encoded(envelope) + '\n';
  const dir = resolve(directory);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = join(dir, hash + '.json'), tmp = join(dir, '.' + randomUUID() + '.tmp');
  let fd;
  try {
    fd = openSync(tmp, 'wx', 0o600);
    writeFileSync(fd, bytes);
    fsyncSync(fd);
    closeSync(fd); fd = undefined;
    try { linkSync(tmp, target); }
    catch (e) {
      if (e.code !== 'EEXIST' || readFileSync(target, 'utf8') !== bytes) throw e;
    }
    const d = openSync(dir, 'r');
    try { fsyncSync(d); } finally { closeSync(d); }
    return target;
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (existsSync(tmp)) unlinkSync(tmp);
  }
}
export function readStash(path) {
  const value = JSON.parse(readFileSync(path, 'utf8'));
  if (value.format !== 'my46-stash-v1' || !sha64(value.digest) ||
      digest(encoded(value.records)) !== value.digest) fail('Stash digest mismatch');
  validateRecords(value.records);
  return value;
}

// The caller supplies the normal Sites Operator list command. An error stops the
// scan. No retry or partial completeness claim is made.
export async function collectSnapshot(readList, sites, clock = () => new Date()) {
  const tasks = new Map(), complete = [];
  for (const site of sites) {
    if (!site.siteId || !site.repo) fail('Invalid site');
    const page = await readList({ siteId: site.siteId, repo:site.repo });
    if (!Array.isArray(page?.items) || page.items.length >= statuses.length * 100) fail('Incomplete task list');
    const byStatus = new Map(statuses.map(status=>[status,[]]));
    const seen = new Set();
    for (const task of page.items) {
      if (task.siteId !== site.siteId || task.repo !== site.repo || !task.id || !byStatus.has(task.status)) fail('Task identity mismatch');
      if (seen.has(task.id)) fail('Task changed during scan');
      seen.add(task.id);
      byStatus.get(task.status).push(task);
    }
    // Preserve the old status group order and each group's descending
    // updatedAt ordering. The reader already sorted the whole site by updatedAt.
    for (const status of statuses) {
      const rows=byStatus.get(status);
      if (rows.length >= 100) fail('Incomplete task list');
      for (const task of rows) {
        const previous = tasks.get(task.id);
        if (previous && (previous.revision !== task.revision || previous.status !== task.status)) fail('Task changed during scan');
        tasks.set(task.id, task);
      }
    }
    complete.push({ siteId: site.siteId, repo: site.repo, complete: true });
  }
  return { checkedAt: clock().toISOString(), sites: complete, tasks: [...tasks.values()] };
}

function groups(records) {
  const parent = records.map((_, i) => i), seen = new Map();
  const root = i => parent[i] === i ? i : (parent[i] = root(parent[i]));
  records.forEach((r, i) => {
    for (const key of [r.repository + '#' + r.pr, r.taskId && 'task:' + r.taskId].filter(Boolean)) {
      if (seen.has(key)) parent[root(i)] = root(seen.get(key)); else seen.set(key, i);
    }
  });
  const out = new Map();
  records.forEach((r, i) => { const k = root(i); if (!out.has(k)) out.set(k, []); out.get(k).push(r); });
  return [...out.values()];
}
function refused(t) {
  return ['cancelled', 'superseded'].includes(t.status) ||
    ['refused', 'review_required'].includes(t.gitOperationCheckpoint?.phase) ||
    (t.history || t.refusals || []).some(h => /refus|reject|cancel|review_required/i.test(h.event || ''));
}

// Proofs are observations supplied by the operator after checking GitHub,
// Cloudflare, public HTML and the original score. This function never writes.
export function plan(records, snapshot, proofs, now = new Date()) {
  validateRecords(records);
  if (!Array.isArray(snapshot?.sites) || !Array.isArray(snapshot.tasks) || !Array.isArray(proofs)) fail('Invalid review inputs');
  const age = now.getTime() - Date.parse(snapshot.checkedAt);
  if (!Number.isFinite(age) || age < 0 || age > 15 * 60 * 1000) fail('Refresh the Sites Operator snapshot');
  return groups(records).map(group => {
    const reasons = new Set(), urls = [...new Set(group.flatMap(urlsOf))];
    const repos = [...new Set(group.map(r => r.repository))];
    if (repos.length !== 1) reasons.add('mixed_repositories');
    const types = new Set(group.map(r => r.schema));
    if (types.size !== 1) reasons.add('mixed_record_types');
    const repo = repos[0];
    let siteId;
    for (const r of group) for (const url of urlsOf(r)) {
      const matches = proofs.filter(p => p.repository === r.repository && p.pr === r.pr && p.url === url);
      if (matches.length !== 1) { reasons.add('missing_or_ambiguous_proof'); continue; }
      const p = matches[0], a = r.affected?.find(x => x.url === url);
      if (siteId && siteId !== p.siteId) reasons.add('mixed_sites');
      siteId = p.siteId;
      if (!p.siteId || !snapshot.sites.some(s => s.siteId === p.siteId && s.repo === r.repository && s.complete === true)) reasons.add('incomplete_site_search');
      if (p.prMerged !== true || p.mainContainsMerge !== true || !sha40(p.productionCommit) ||
          p.productionStatus !== 'success' || p.canonical !== url || p.indexable !== true ||
          p.sourceMatches !== true || !sha40(p.sourceBlob) || p.fullSha !== (a?.fullSha || r.fullSha)) reasons.add('production_proof_mismatch');
      if (a) {
        if (p.technicalFilesVerified !== true || p.sourceBlob !== a.sourceBlob ||
            (a.browserTableVisible === true && p.tableVerified !== true)) reasons.add('technical_source_or_table_mismatch');
      } else {
        if (p.originalSourceBlob !== r.newBlob || p.scoreFullSha !== r.fullSha ||
            p.valueRisk !== r.valueRisk || (p.claimRisk ?? null) !== (r.claimRisk ?? null)) reasons.add('score_or_source_mismatch');
        if (r.renderingRevision && (p.renderingMerged !== true || p.renderingPr !== r.renderingRevision.pr ||
            p.renderingMerge !== r.renderingRevision.mergeCommit || !sha40(p.sourceBlob) ||
            (r.renderingRevision.sourceBlob && p.sourceBlob !== r.renderingRevision.sourceBlob))) reasons.add('rendering_revision_unverified');
      }
    }
    const candidates = snapshot.tasks.filter(t => t.repo === repo &&
      (group.some(r => r.taskId && r.taskId === t.id) || (t.targetUrls || []).some(u => urls.includes(u))));
    const base = { repository: repo, prs: [...new Set(group.map(r => r.pr))], urls, taskIds: candidates.map(t => t.id) };
    if (reasons.size) return { ...base, action: 'hold', reasons: [...reasons] };
    if (candidates.length > 1) return { ...base, action: 'hold', reasons: ['multiple_existing_tasks'] };
    if (candidates.length === 1) {
      const t = candidates[0];
      const exactScope = (t.targetUrls || []).length === urls.length && urls.every(u => t.targetUrls.includes(u));
      const bound = group.every(r => (!r.taskId || r.taskId === t.id) &&
        (t.resultCommitSha === r.mergeCommit || t.deliveryHandoff?.prNumber === r.pr ||
          proofs.some(p => p.repository === r.repository && p.pr === r.pr &&
            p.verifiedTaskId === t.id && p.verifiedTaskRevision === t.revision)));
      if (!exactScope || !bound || refused(t) || t.siteId !== siteId ||
          (types.has('my46-technical-verification-v1') && t.taskType !== 'technical'))
        return { ...base, action: 'hold', reasons: ['scope_binding_or_refusal'] };
      const commits = [...new Set(proofs.filter(p => p.repository === repo && urls.includes(p.url)).map(p => p.productionCommit))];
      if (t.status === 'completed' && !t.executionClaim && t.deploymentVerification?.status === 'verified' &&
          commits.length === 1 && t.deploymentVerification.deployedCommitSha === commits[0]) {
        return { ...base, action: 'already_verified', receipt: { taskId: t.id, revision: t.revision, status: t.status,
          deploymentVerification: 'verified', deployedCommitSha: commits[0], checkedAt: t.deploymentVerification.checkedAt } };
      }
      if (t.executionClaim || !['ready', 'issued'].includes(t.status) || !group.every(r => r.taskId === t.id))
        return { ...base, action: 'hold', reasons: ['existing_task_state_or_owner'] };
      return { ...base, action: 'review_claim', expectedRevision: t.revision };
    }
    const allowed = proofs.filter(p => p.repository === repo && urls.includes(p.url))
      .every(p => p.contractAllowsPostPublicationVerification === true);
    if (group.some(r => r.taskId) || !allowed) return { ...base, action: 'hold', reasons: ['creation_not_authorized'] };
    return { ...base, action: 'review_create' };
  });
}

async function main(args) {
  const [command, a, b, c] = args;
  const json = p => JSON.parse(readFileSync(p, 'utf8'));
  if (command === 'capture' && a && b) console.log(capture(json(a), b));
  else if (command === 'export' && a) console.log(JSON.stringify(readStash(a).records, null, 2));
  else if (command === 'list' && a) {
    for (const name of readdirSync(a).filter(n => /^[a-f0-9]{64}\.json$/.test(n))) {
      const v = readStash(join(a, name)); console.log(JSON.stringify({ file: name, records: v.records.length }));
    }
  } else if (command === 'plan' && a && b && c) console.log(JSON.stringify(plan(readStash(a).records, json(b), json(c)), null, 2));
  else fail('Usage: capture input.json dir | export stash.json | list dir | plan stash.json snapshot.json proofs.json');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
}
