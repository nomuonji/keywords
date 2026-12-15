import { isDeepStrictEqual } from 'node:util';
import type { SeoTaskRecord } from '../packages/db/src/site-operations-schema.js';

type Read = (path: string) => Promise<unknown>;
type Site = { id: string; status: string; repository: string };
const obj = (v: unknown): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const sha = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const statePath = /^sns-bot\/[A-Za-z0-9_-]+_state\.json$/;

/** Diagnosis only. Never grants authority to promote, retire, replay or write. */
export async function preparedHandoffObservation(task: SeoTaskRecord, site: Site, read: Read,
  readTask: () => Promise<SeoTaskRecord>, readSite: () => Promise<Site>, clock: number) {
  const cp = task.gitOperationCheckpoint, h = task.deliveryHandoff, claim = task.executionClaim;
  const blocked = (reason: string) => ({ kind: 'blocked' as const, id: task.id, revision: task.revision, reason });
  if (task.status !== 'in_progress' || site.status !== 'active' || site.id !== task.siteId || site.repository !== task.repo
    || !/^nomuonji\/[A-Za-z0-9_.-]+$/.test(task.repo) || task.repo === 'nomuonji/moteru-lab'
    || !/^[A-Za-z0-9_-]{1,100}$/.test(task.id) || task.gitOperationCheckpointRequired !== true
    || !cp || cp.phase !== 'handed_off' || cp.transport !== 'prepared' || !claim || claim.actor !== 'chatgpt_seo_worker'
    || claim.runId !== cp.runId || !Number.isFinite(clock) || !Number.isFinite(Date.parse(claim.expiresAt)) || Date.parse(claim.expiresAt) >= clock
    || h.state !== 'push_pending' || h.branch !== 'seo/' + task.id || cp.branch !== h.branch || cp.baseSha !== h.baseSha || cp.headSha !== h.headSha
    || !sha(h.baseSha) || !sha(h.headSha) || h.baseSha === h.headSha || h.prNumber || h.prUrl
    || !h.validationSummary.startsWith('Action-Ref-Handoff: v1\n') || !cp.paths.length || cp.paths.length > 10
    || new Set(cp.paths).size !== cp.paths.length || cp.paths.some(p => !/^(?:docs|src\/content)\/[A-Za-z0-9_/-]+\.(?:md|mdx|json)$/.test(p))) return blocked('ineligible task, scope, or active claim');
  const events = task.history, signature = events.map(e => e.event).join(',');
  const original = 'ready,worker_claimed,git_operation_started,git_handoff_intent,delivery_push_pending';
  const missing = h.lastError === '' && signature === original;
  const readback = h.lastError === 'GitHub 404 Not Found: Not Found' && signature === original + ',delivery_controller_error'
    && events[5].actor === 'seo_delivery_controller' && events[5].detail === h.lastError;
  if ((!missing && !readback) || events[0].actor !== 'chatgpt-seo-planner'
    || events.slice(1, 5).some(e => e.actor !== claim.actor) || !events[1].detail.includes('run ' + cp.runId + ';')
    || events.some((e, i) => !Number.isFinite(Date.parse(e.at)) || (i > 0 && Date.parse(e.at) < Date.parse(events[i-1].at)))
    || events[1].at !== claim.claimedAt || events[4].at !== claim.heartbeatAt) return blocked('unknown, adverse or changed history');
  const prefix = '/repos/' + task.repo;
  const info = obj(await read(prefix));
  if (info.full_name !== task.repo || info.archived === true || !['main','master'].includes(info.default_branch)) return blocked('repository mismatch');
  const branch = info.default_branch;
  const getMain = async () => { const v = obj(await read(prefix + '/git/ref/heads/' + branch)); return v.ref === 'refs/heads/' + branch && sha(obj(v.object).sha) ? obj(v.object).sha : null; };
  const exactRemote = async () => {
    const refs = await read(prefix + '/git/matching-refs/heads/' + h.branch);
    const prs = await read(prefix + '/pulls?state=all&head=' + encodeURIComponent('nomuonji:' + h.branch) + '&per_page=100');
    return Array.isArray(refs) && Array.isArray(prs) && prs.length === 0 && (missing ? refs.length === 0 : refs.length === 1
      && obj(refs[0]).ref === 'refs/heads/' + h.branch && obj(obj(refs[0]).object).sha === h.headSha);
  };
  const main = await getMain();
  if (!main || (missing ? main === h.baseSha || main === h.headSha : main !== h.baseSha) || !await exactRemote()) return blocked('main, ref or all-state PR evidence differs');
  const commit = obj(await read(prefix + '/git/commits/' + h.headSha));
  const delta = obj(await read(prefix + '/compare/' + h.baseSha + '...' + h.headSha));
  const forward = (v: Record<string, any>, max: number) => v.status === 'ahead' && v.behind_by === 0 && Number.isInteger(v.ahead_by)
    && v.ahead_by >= 1 && v.ahead_by <= max && obj(v.merge_base_commit).sha === h.baseSha && Array.isArray(v.files) && v.files.length > 0 && v.files.length <= 10;
  if (commit.sha !== h.headSha || typeof commit.message !== 'string' || !commit.message.startsWith('[CF-Pages-Skip]') || !Array.isArray(commit.parents)
    || commit.parents.length !== 1 || obj(commit.parents[0]).sha !== h.baseSha || !forward(delta, 1)
    || !isDeepStrictEqual(delta.files.map((f: any) => f.filename).sort(), [...cp.paths].sort())
    || delta.files.some((f: any) => f.status !== 'modified' || f.previous_filename || !sha(f.sha))) return blocked('prepared commit provenance or complete scope mismatch');
  const drift = missing ? obj(await read(prefix + '/compare/' + h.baseSha + '...' + main)) : null;
  if (drift && (!forward(drift, 10) || new Set(drift.files.map((f: any) => f.filename)).size !== drift.files.length
    || drift.files.some((f: any) => f.status !== 'modified' || f.previous_filename || !statePath.test(f.filename) || cp.paths.includes(f.filename)))) return blocked('non-state, overlapping or divergent drift');
  const fingerprints = [];
  for (const f of delta.files) {
    const readBlob = async (at: string) => { const v = obj(await read(prefix + '/contents/' + f.filename + '?ref=' + at)); return v.type === 'file' && v.path === f.filename && sha(v.sha) ? v.sha : null; };
    const before = await readBlob(h.baseSha), current = await readBlob(main), prepared = await readBlob(h.headSha);
    if (!before || before !== current || prepared !== f.sha || prepared === before) return blocked('target blob mismatch');
    fingerprints.push({ path: f.filename, before, current, prepared });
  }
  const latestTask = await readTask(), latestSite = await readSite();
  if (!isDeepStrictEqual(latestTask, task) || !isDeepStrictEqual(latestSite, site) || await getMain() !== main || !await exactRemote()) return blocked('state changed during observation');
  return { kind: 'prepared_handoff_observation' as const, id: task.id, revision: task.revision,
    disposition: missing ? 'unreferenced_state_only_drift' : 'recorded_404_exact_ref_present', originalBase: h.baseSha, head: h.headSha, currentMain: main,
    paths: fingerprints, driftPaths: drift?.files.map((f: any) => f.filename) ?? [], originalError: h.lastError,
    limitations: 'Read-only evidence, not proof of historical write causality or authorization. No ref, PR, Task, claim or error change. Explicit recovery disposition required.' };
}
