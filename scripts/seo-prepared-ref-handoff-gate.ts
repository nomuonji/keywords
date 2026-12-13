import { centralTargetVerifierRetry } from './seo-delivery-throughput.js';
import { preparedRefHandoffScopeError } from '../packages/commands/src/seo-handoff-admission.js';
import { hasRecordedSeoTaskRefusal } from '../packages/commands/src/seo-task-refusal.js';
import { createHash } from 'node:crypto';
import type { SeoTaskRecord, SiteRecord } from '../packages/db/src/site-operations-schema.js';

/**
 * Release gate for the shared SEO Worker prepared-commit Actions transport.
 * No runtime authorization is inferred from the self-reported actor/marker alone.
 * The controller must opt in with a post-review cutoff; historic rejected work
 * must not become eligible just because someone rewrites a checkpoint.
 */
// New assignments use one shared commit-object -> Actions ref handoff. Legacy
// already-running deliveries are allowed to drain; this is not retrospective
// authorization for old or previously rejected task content.
export const PREPARED_REF_CUTOVER_UTC = '2026-10-13T05:50:00.000Z';

export function preparedHandoffRequired(task: Pick<SeoTaskRecord, 'createdAt'>): boolean {
  const created = Date.parse(task.createdAt);
  return !Number.isFinite(created) || created >= Date.parse(PREPARED_REF_CUTOVER_UTC);
}

/**
 * Verify the base for either a first prepared branch or a CI-corrective fast-forward.
 * A corrective commit may start from the existing task branch ONLY after a
 * recorded CI delivery failure; arbitrary stale-base branches fail closed.
 */
export function preparedRefBaseError(
  task: Pick<SeoTaskRecord, 'history'>,
  existingSha: string | null,
  defaultHead: string,
  baseSha: string
): string | null {
  if (existingSha === null && defaultHead !== baseSha) return 'default branch has advanced; Worker rebase required';
  if (existingSha === baseSha && defaultHead !== baseSha
      && !task.history?.some(event => event.event === 'delivery_failed' || event.event === 'implementation_blocked')) {
    return 'non-default base is allowed only for a recorded failed implementation or delivery';
  }
  return null;
}

/**
 * Existing broken task branches can only be corrected by a single-parent,
 * non-force fast-forward from their exact current HEAD. After reconciliation,
 * compare the FINAL tree against live main and require a new corrective Worker
 * handoff after the recorded failure. Old multi-commit branch histories alone
 * are never accepted as new clean handoffs.
 */
export function verifiedCorrectiveMainNetDiff(
  task: Pick<SeoTaskRecord, 'id' | 'history' | 'deliveryHandoff'>,
  currentMainSha: string,
  comparison: {
    status: string; ahead_by: number; behind_by: number;
    merge_base_commit?: { sha: string } | null;
    files?: readonly { filename: string }[];
  }
): boolean {
  const events = task.history ?? [];
  const lastFailure = events.reduce((index, event, i) =>
    event.event === 'delivery_failed' || event.event === 'implementation_blocked' ? i : index, -1
  );
  const lastCorrection = events.reduce((index, event, i) =>
    (event.event === 'delivery_push_pending' || (event.event === 'delivery_branch_push_pending'
      && !!task.deliveryHandoff?.branch && !!task.deliveryHandoff?.headSha
      && events.some((receipt, j) => j > i
        && receipt.event === 'delivery_push_reconciled'
        && receipt.actor === 'seo_delivery_controller'
        && receipt.detail === `Exact remote HEAD matched write-ahead checkpoint; promoted push_pending -> branch_ready for ${task.deliveryHandoff!.branch}@${task.deliveryHandoff!.headSha}.`)))
    && (event.actor === 'seo_worker' || event.actor === 'chatgpt_seo_worker') ? i : index, -1
  );
  const lastRunnerRetry = events.reduce((index, event, i) =>
    event.event === 'central_ci_og_permission_retry'
    || event.event === 'central_ci_checkout_permission_retry'
    || event.event === 'central_ci_lockless_npm_retry' ? i : index, -1
  );
  const files = comparison.files ?? [];
  return task.deliveryHandoff?.validationSummary.startsWith('Action-Ref-Handoff: v1\n') === true
    && !preparedHandoffHasRecordedRefusal(task)
    && lastFailure >= 0
    && (lastCorrection > lastFailure
      || (lastCorrection >= 0 && lastRunnerRetry > lastFailure))
    && /^[a-f0-9]{40}$/.test(currentMainSha)
    && comparison.status === 'ahead'
    && comparison.ahead_by >= 1 && comparison.ahead_by <= 10
    && comparison.behind_by === 0
    && comparison.merge_base_commit?.sha === currentMainSha
    && files.length > 0 && files.length <= 50
    && preparedRefHandoffScopeError(files.map(file => file.filename)) === null;
}

/**
 * Previously verified corrective PRs may become stale when ANOTHER SEO PR
 * lands first. Such a PR can only proceed if the current default branch and
 * task HEAD have a shared, proven main ancestor and the changed paths are
 * strictly disjoint. This does NOT replace testing the combined working tree
 * before merge; the controller must build that exact preview separately.
 */
export function verifiedDisjointCorrectiveDrift(
  task: Pick<SeoTaskRecord, 'id' | 'history' | 'deliveryHandoff'>,
  forkSha: string,
  taskDelta: {
    status: string; ahead_by: number; behind_by: number;
    merge_base_commit?: { sha: string } | null;
    files?: readonly { filename: string }[];
  },
  mainDelta: {
    status: string; ahead_by: number; behind_by: number;
    merge_base_commit?: { sha: string } | null;
    files?: readonly { filename: string }[];
  }
): boolean {
  const sourcePaths = (taskDelta.files ?? []).map(f => f.filename);
  const mainPaths = (mainDelta.files ?? []).map(f => f.filename);
  const sourceSet = new Set(sourcePaths);
  return verifiedCorrectiveMainNetDiff(task, forkSha, taskDelta)
    && /^[a-f0-9]{40}$/.test(forkSha)
    && mainDelta.status === 'ahead'
    && mainDelta.ahead_by >= 1 && mainDelta.ahead_by <= 10
    && mainDelta.behind_by === 0
    && mainDelta.merge_base_commit?.sha === forkSha
    && mainPaths.length > 0 && mainPaths.length <= 10
    && new Set(mainPaths).size === mainPaths.length
    && preparedRefHandoffScopeError(mainPaths) === null
    && mainPaths.every(path => !sourceSet.has(path));
}


type ContentDelta = {
  status: string; ahead_by: number; behind_by: number;
  merge_base_commit?: {sha: string} | null;
  files?: readonly {filename: string; status?: string; previous_filename?: string | null}[];
};



/** A recorded retry of an actual central verifier defect is not a new Worker
 * authorization. Reconstruct only the existing exact retry decision from its
 * preceding failure and immutable central reconciliation, without changing
 * or replaying the Task. This receipt may only release that same open PR. */
export function verifiedTargetVerifierRetryReceipt(task: SeoTaskRecord): boolean {
  const h = task.deliveryHandoff, c = task.gitOperationCheckpoint;
  if (task.status !== 'in_progress' || task.executionClaim !== null
      || h?.state !== 'pr_open' || h.lastError || !h.prNumber
      || h.prUrl !== 'https://github.com/' + task.repo + '/pull/' + h.prNumber
      || !h.validationSummary.startsWith('Action-Ref-Handoff: v1\n')
      || !task.gitOperationCheckpointRequired || c?.transport !== 'prepared'
      || gitOperationHandoffError(task) || preparedHandoffHasRecordedRefusal(task)
      || task.repo === 'nomuonji/moteru-lab') return false;
  const events = task.history ?? [];
  if (events.some(e => /(?:refus|denied|reject|transport_error|review_required|implementation_blocked)/i.test(e.event))) return false;
  const retries = events.map((e,i) => e.event === 'central_ci_target_verifier_retry' ? i : -1).filter(i => i >= 0);
  if (retries.length !== 1) return false;
  const retry = retries[0], entry = events[retry];
  if (entry.actor !== 'seo_delivery_controller'
      || entry.detail !== 'Retrying PR #' + h.prNumber + ' at exact ' + h.headSha
        + ' once after the recorded central validator or isolated build defect was corrected; no Worker ref/source write.'
      || events.slice(retry+1).some(e => /(?:failed|blocked|error|worker_claimed|worker_reclaimed|git_checkpoint|delivery_push_pending|delivery_branch_push_pending)/i.test(e.event))) return false;
  const failure = events.reduce((i,e,j) => j < retry && e.event === 'delivery_failed' ? j : i, -1);
  if (failure < 0 || events[failure].actor !== 'seo_delivery_controller'
      || !centralTargetVerifierRetry({...task, deliveryHandoff:{...h,lastError:events[failure].detail},history:events.slice(0,retry)})) return false;
  const reconciled = events.reduce((i,e,j) => j < failure && e.actor === 'seo_delivery_controller'
    && e.event === 'delivery_push_reconciled'
    && e.detail === 'Exact remote HEAD matched write-ahead checkpoint; promoted push_pending -> branch_ready for ' + h.branch + '@' + h.headSha + '.' ? j : i,-1);
  return reconciled >= 0 && events.some((e,i) => i > reconciled && i < failure
    && e.actor === 'seo_delivery_controller' && e.event === 'delivery_pr_opened'
    && e.detail.startsWith('PR #' + h.prNumber + ' opened for ' + h.branch + ' -> '));
}

/** A previously authorized verifier retry must still prove the ENTIRE net
 * scope from the common ancestor, not just its last corrective commit. */
export function verifiedTargetVerifierCorrectiveDrift(
  task: SeoTaskRecord, forkSha: string, sourceDelta: ContentDelta, mainDelta: ContentDelta
): boolean {
  if (!verifiedTargetVerifierRetryReceipt(task) || !/^[a-f0-9]{40}$/.test(forkSha)) return false;
  const bounded = (d: ContentDelta) => d.status === 'ahead'
    && d.ahead_by >= 1 && d.ahead_by <= 10 && d.behind_by === 0
    && d.merge_base_commit?.sha === forkSha
    && (d.files?.length ?? 0) > 0 && (d.files?.length ?? 0) <= 10;
  if (!bounded(sourceDelta) || !bounded(mainDelta)) return false;
  const source = sourceDelta.files!, main = mainDelta.files!;
  const paths = source.map(f=>f.filename), mainPaths=main.map(f=>f.filename);
  const article = (f: NonNullable<ContentDelta['files']>[number]) =>
    f.status === 'modified' && !f.previous_filename && /^docs\/.+\.mdx?$/.test(f.filename);
  return source.every(article) && main.every(article)
    && preparedRefHandoffScopeError(paths) === null && preparedRefHandoffScopeError(mainPaths) === null
    && gitOperationPathsError(task,paths) === null && mainPaths.every(p=>!paths.includes(p));
}


/** A cleanly handed-off existing PR can have a real conflict after main
 * advances. Release only that known central ownership for a fresh Worker
 * correction; the old PR and all adverse reviews remain intact. */
export const CORRECTIVE_MAIN_MERGE_MARKER = 'Corrective-Main-Merge: v1\n';
type CorrectivePull = {number:number;html_url:string;state:string;merged?:boolean;merged_at?:string|null;
  mergeable?:boolean|null;mergeable_state?:string;head:{sha:string;ref:string};base:{ref:string}};
const correctiveRefusal = (task: SeoTaskRecord) => preparedHandoffHasRecordedRefusal(task)
  || (task.history ?? []).some(e => /(?:refus|denied|reject|transport_error|review_required)/i.test(e.event));
const sha40 = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
function exactCorrectivePull(task: SeoTaskRecord, pr: CorrectivePull, base: string, head: string): boolean {
  const h=task.deliveryHandoff;
  return pr.state==='open' && !pr.merged && !pr.merged_at && pr.number===h.prNumber
    && pr.html_url===h.prUrl && pr.html_url==='https://github.com/'+task.repo+'/pull/'+pr.number
    && pr.head.ref===h.branch && pr.head.sha===head && pr.base.ref===base;
}
export function correctiveConflictReceipt(task: SeoTaskRecord, pr: CorrectivePull, defaultBranch:string, main:string, originalFiles: NonNullable<ContentDelta['files']>): string|null {
  const h=task.deliveryHandoff, c=task.gitOperationCheckpoint;
  if (task.status!=='in_progress' || task.executionClaim!==null || h.state!=='pr_open'
      || h.lastError || !h.validationSummary.startsWith('Action-Ref-Handoff: v1\n')
      || task.repo==='nomuonji/moteru-lab' || correctiveRefusal(task)
      || !sha40(main) || !sha40(h.headSha) || main===h.headSha || h.branch!=='seo/'+task.id
      || gitOperationHandoffError(task)
      || (c && (c.phase!=='handed_off' || c.headSha!==h.headSha || c.baseSha!==h.baseSha || c.branch!==h.branch))
      || pr.mergeable!==false || pr.mergeable_state!=='dirty'
      || !exactCorrectivePull(task,pr,defaultBranch,h.headSha)) return null;
  const paths=originalFiles.map(f=>f.filename);
  if(!paths.length || paths.length>50 || new Set(paths).size!==paths.length
      || originalFiles.some(f=>f.status!=='modified'||f.previous_filename)
      || preparedRefHandoffScopeError(paths) || gitOperationPathsError(task,paths)) return null;
  const history=task.history??[];
  const reconciled=history.findIndex(e=>e.actor==='seo_delivery_controller' && e.event==='delivery_push_reconciled'
    && e.detail==='Exact remote HEAD matched write-ahead checkpoint; promoted push_pending -> branch_ready for '+h.branch+'@'+h.headSha+'.');
  if(reconciled<0 || !history.some((e,i)=>i>reconciled && e.actor==='seo_delivery_controller' && e.event==='delivery_pr_opened'
      && e.detail.startsWith('PR #'+pr.number+' opened for '+h.branch+' -> '))) return null;
  return CORRECTIVE_MAIN_MERGE_MARKER+JSON.stringify({branch:h.branch,previousHead:h.headSha,mainAtConflict:main,prNumber:pr.number,prUrl:pr.html_url,paths:[...paths].sort()});
}
export function isCorrectiveMainMerge(task: SeoTaskRecord): boolean {
  return task.deliveryHandoff.validationSummary.startsWith('Action-Ref-Handoff: v1\n'+CORRECTIVE_MAIN_MERGE_MARKER);
}
/** The old PR remains the only delivery target. The two-parent correction
 * must contain exact live main and fast-forward the old task branch. Scope
 * is measured against main, not against the obsolete PR's first parent. */
export function verifiedCorrectiveMainMerge(
  task: SeoTaskRecord, main: string, actualBranch: string|null, pr: CorrectivePull, defaultBranch: string,
  commit: {message?:string;parents?:readonly {sha:string}[]}, net:ContentDelta
): boolean {
  const h=task.deliveryHandoff,c=task.gitOperationCheckpoint;
  if (task.status!=='in_progress' || !['push_pending','branch_ready','pr_open'].includes(h.state)
      || !isCorrectiveMainMerge(task) || h.lastError || correctiveRefusal(task)
      || task.repo==='nomuonji/moteru-lab'
      || !sha40(main) || !sha40(h.baseSha) || !sha40(h.headSha) || main===h.baseSha
      || (actualBranch!==h.baseSha && actualBranch!==h.headSha)
      || h.branch!=='seo/'+task.id || !c || c.phase!=='handed_off' || c.transport!=='prepared'
      || c.branch!==h.branch || c.baseSha!==h.baseSha || c.headSha!==h.headSha
      || !c.detail.startsWith(CORRECTIVE_MAIN_MERGE_MARKER)
      || (h.state==='push_pending' ? c.runId!==task.executionClaim?.runId : task.executionClaim!==null)
      || !exactCorrectivePull(task,pr,defaultBranch,actualBranch!)
      || !commit.message?.startsWith('[CF-Pages-Skip]') || commit.parents?.length!==2
      || commit.parents[0].sha!==h.baseSha || commit.parents[1].sha!==main) return false;
  const history=task.history??[];
  let failure=history.reduce((i,e,j)=>e.event==='delivery_failed'||e.event==='implementation_blocked'?j:i,-1);
  // An exact, already authorized controller-only verifier retry does not
  // erase the earlier corrective-main scope receipt. Never skip a generic
  // failure, a new Worker attempt, or an unrecorded retry.
  if (failure>=0 && !history[failure].detail.startsWith(CORRECTIVE_MAIN_MERGE_MARKER)
      && verifiedTargetVerifierRetryReceipt(task)) {
    const retryFailure=failure;
    const original=history.reduce((i,e,j)=>j<retryFailure && (e.event==='delivery_failed'||e.event==='implementation_blocked')?j:i,-1);
    if(original<0 || !history[original].detail.startsWith(CORRECTIVE_MAIN_MERGE_MARKER)
      || history.slice(original+1,retryFailure).filter(e=>e.event==='delivery_push_pending').length!==1
      || !history.slice(original+1,retryFailure).some(e=>e.actor==='seo_delivery_controller'
        && e.event==='delivery_push_reconciled'
        && e.detail==='Exact remote HEAD matched write-ahead checkpoint; promoted push_pending -> branch_ready for '+h.branch+'@'+h.headSha+'.'))
      return false;
    failure=original;
  }
  if(failure<0 || history[failure].actor!=='seo_delivery_controller'
      || !history[failure].detail.startsWith(CORRECTIVE_MAIN_MERGE_MARKER))return false;
  let released:{branch?:string;previousHead?:string;mainAtConflict?:string;prNumber?:number;prUrl?:string;paths?:string[]};
  try{released=JSON.parse(history[failure].detail.slice(CORRECTIVE_MAIN_MERGE_MARKER.length));}catch{return false;}
  if(!released || released.branch!==h.branch || released.previousHead!==h.baseSha
      || !sha40(released.mainAtConflict) || released.prNumber!==h.prNumber || released.prUrl!==h.prUrl
      || !Array.isArray(released.paths) || !released.paths.length || released.paths.length>50
      || !released.paths.every(p=>typeof p==='string') || new Set(released.paths).size!==released.paths.length
      || preparedRefHandoffScopeError(released.paths)
      || !history.slice(failure+1).some(e=>e.event==='delivery_push_pending'
        && (e.actor==='seo_worker'||e.actor==='chatgpt_seo_worker'))
      || history.slice(failure+1).some(e=>e.event==='delivery_controller_error')) return false;
  const files=net.files??[], paths=files.map(f=>f.filename);
  return net.status==='ahead' && net.ahead_by>=1 && net.ahead_by<=10 && net.behind_by===0
    && net.merge_base_commit?.sha===main && files.length>0 && files.length<=50
    && files.every(f=>f.status==='modified' && !f.previous_filename)
    && paths.every(p=>released.paths!.includes(p))
    && preparedRefHandoffScopeError(paths)===null
    && gitOperationPathsError({...task,gitOperationCheckpointRequired:true},paths)===null;
}

/** A previously reconciled corrective PR can survive subsequent disjoint
 * main changes without rewriting the PR or weakening its original receipt.
 * This is a release-only proof; never use it for prepared ref admission.
 * Current-main editorial review and combined-tree CI are still required. */
export function verifiedCorrectiveReleaseDrift(
  task: SeoTaskRecord, liveMain: string, actualBranch: string|null, pr: CorrectivePull,
  defaultBranch: string, commit: {message?:string;parents?:readonly {sha:string}[]},
  correctedNet: ContentDelta, mainDelta: ContentDelta
): boolean {
  const integratedMain=commit.parents?.[1]?.sha;
  const h=task.deliveryHandoff;
  if (!sha40(integratedMain) || !sha40(liveMain) || integratedMain===liveMain
      || h.state!=='pr_open' || task.executionClaim!==null || actualBranch!==h.headSha
      || pr.mergeable!==true
      || !verifiedCorrectiveMainMerge(task,integratedMain,actualBranch,pr,defaultBranch,commit,correctedNet)) return false;
  const sourceFiles=correctedNet.files??[], mainFiles=mainDelta.files??[];
  const sourcePaths=new Set(sourceFiles.map(f=>f.filename));
  if (mainDelta.status!=='ahead' || mainDelta.behind_by!==0
      || mainDelta.ahead_by<1 || mainDelta.ahead_by>10
      || mainDelta.merge_base_commit?.sha!==integratedMain
      || !mainFiles.length || mainFiles.length>50
      || new Set(mainFiles.map(f=>f.filename)).size!==mainFiles.length
      || mainFiles.some(f=>f.status!=='modified'||f.previous_filename||sourcePaths.has(f.filename))) return false;
  if (ownedDisjointSourceScope(task,sourceFiles,mainFiles)) return true;
  // Exact existing static search route, with an unrelated static DV guide edit.
  if (task.repo==='nomuonji/bloom-life' && task.siteId==='bloom-life' && task.taskType==='technical') {
    return sourceFiles.length===1 && sourceFiles[0].filename==='src/pages/search.astro'
      && mainFiles.every(f=>f.filename==='src/pages/soudan-guide.astro');
  }
  // Job World has an existing approved Next build; a stats refresh caused by
  // another collection's edit is checked in the combined tree, not replayed.
  if (task.repo==='nomuonji/job-world' && task.siteId==='wiki-job-world' && task.taskType==='revise') {
    return sourceFiles.length===1 && /^src\/data\/jobs\/[a-z0-9-]+\.json$/.test(sourceFiles[0].filename)
      && mainFiles.every(f=>/^src\/data\/jobs\/[a-z0-9-]+\.json$/.test(f.filename)
        || /^sns-bot\/[A-Za-z0-9_-]+_state\.json$/.test(f.filename)
        || f.filename==='src/data/generated/stats.json');
  }
  return false;
}

/**
 * Recognize bounded source-only scope profiles for centrally owned PRs.
 * This is called only inside the full ownership/ancestor/receipt gate.
 * Do not admit generic code changes, config, dependency, workflow, generated
 * output or new data files. Technical scopes reflect existing reviewed build
 * contracts: BUNGU's build runs check-affiliate-cards, Yohaku has its fixed
 * dependency-free profile, and Job World has its existing SEO/Next build.
 */
export function ownedDisjointSourceScope(
  task: Pick<SeoTaskRecord,'repo'|'siteId'|'taskType'>,
  workerFiles: NonNullable<ContentDelta['files']>,
  mainFiles: NonNullable<ContentDelta['files']>
): boolean {
  const markdown = /^(?:src\/content\/|content\/posts\/|docs\/).+\.(?:md|mdx)$/;
  const landing = /^content\/landing\/[^/]+\.json$/;
  const modified = (f: {status?: string; previous_filename?: string | null}) =>
    f.status === 'modified' && !f.previous_filename;
  const contentMain = mainFiles.every(f => modified(f) && (markdown.test(f.filename) || landing.test(f.filename)));
  if (contentMain && workerFiles.every(f => modified(f) && markdown.test(f.filename))) return true;
  if (task.repo === 'nomuonji/bungu-blog' && task.siteId === 'wiki-bungu' && task.taskType === 'technical') {
    const expected = new Map([
      ['scripts/check-affiliate-cards.mjs','modified'],
      ['src/components/AffiliateBox.astro','modified'],
      ['src/lib/purchase-link-label.mjs','added']
    ]);
    return contentMain && workerFiles.length === expected.size
      && workerFiles.every(f => !f.previous_filename && expected.get(f.filename) === f.status);
  }
  if (task.repo === 'nomuonji/yohaku-blog' && task.siteId === 'yohaku' && task.taskType === 'technical') {
    return contentMain && workerFiles.length === 1 && workerFiles[0].filename === 'build.mjs' && modified(workerFiles[0]);
  }
  if (task.repo === 'nomuonji/job-world' && task.siteId === 'wiki-job-world' && task.taskType === 'revise') {
    const jobs = /^src\/data\/jobs\/[a-z0-9-]+\.json$/;
    const botState = /^sns-bot\/[A-Za-z0-9_-]+_state\.json$/;
    return workerFiles.length === 1 && modified(workerFiles[0]) && jobs.test(workerFiles[0].filename)
      && mainFiles.every(f => modified(f) && (jobs.test(f.filename) || botState.test(f.filename)));
  }
  return false;
}

/**
 * An initial prepared PR that the central controller already accepted from
 * main must not become undeliverable just because another unrelated article
 * landed. This is NOT a ref-write/recovery authority. Only the existing
 * centrally owned open PR with the full handed_off receipt can qualify.
 * Restrict to bounded approved source profiles, a proven original main ancestor,
 * one exact task commit, no prior failed/refused operation, no overlap, and
 * independently build the combined current-main tree before merge.
 */
export function verifiedOwnedContentMainDrift(
  task: SeoTaskRecord, currentMainSha: string,
  commit: {message?: string; parents?: readonly {sha: string}[]},
  workerDelta: ContentDelta, mainDelta: ContentDelta
): boolean {
  const h = task.deliveryHandoff, c = task.gitOperationCheckpoint;
  if (task.status !== 'in_progress' || task.executionClaim !== null
      || h?.state !== 'pr_open' || h.lastError || !h.prNumber || !h.prUrl
      || h.prUrl !== 'https://github.com/' + task.repo + '/pull/' + h.prNumber
      || !h.validationSummary.startsWith('Action-Ref-Handoff: v1\n')
      || task.repo === 'nomuonji/moteru-lab'
      || !task.gitOperationCheckpointRequired || c?.transport !== 'prepared'
      || gitOperationHandoffError(task) || preparedHandoffHasRecordedRefusal(task)
      || !h.baseSha || !h.headSha || !/^[a-f0-9]{40}$/.test(currentMainSha)
      || currentMainSha === h.baseSha
      || !commit.message?.startsWith('[CF-Pages-Skip]')
      || commit.parents?.length !== 1 || commit.parents[0].sha !== h.baseSha) return false;
  const events = task.history ?? [];
  if (events.some(e => /(?:failed|blocked|refus|denied|reject|transport_error|review_required)/i.test(e.event))) return false;
  const reconciled = events.findIndex(e => e.actor === 'seo_delivery_controller'
    && e.event === 'delivery_push_reconciled'
    && e.detail === 'Exact remote HEAD matched write-ahead checkpoint; promoted push_pending -> branch_ready for ' + h.branch + '@' + h.headSha + '.');
  const opened = events.findIndex((e,i) => i > reconciled && e.actor === 'seo_delivery_controller'
    && e.event === 'delivery_pr_opened' && e.detail.startsWith('PR #' + h.prNumber + ' opened for ' + h.branch + ' -> '));
  if (reconciled < 0 || opened <= reconciled) return false;
  if (workerDelta.status !== 'ahead' || workerDelta.ahead_by !== 1 || workerDelta.behind_by !== 0
      || workerDelta.merge_base_commit?.sha !== h.baseSha
      || mainDelta.status !== 'ahead' || mainDelta.ahead_by < 1 || mainDelta.ahead_by > 10
      || mainDelta.behind_by !== 0 || mainDelta.merge_base_commit?.sha !== h.baseSha) return false;
  const workerFiles = workerDelta.files ?? [], mainFiles = mainDelta.files ?? [];
  const workerPaths = workerFiles.map(f => f.filename), mainPaths = mainFiles.map(f => f.filename);
  // No dependency/config/workflow changes, rename/delete, unknown scope or
  // incomplete comparison. Approved technical profiles still require the
  // same full ownership, ancestor and exact combined-build evidence.
  return workerPaths.length > 0 && workerPaths.length <= 10
    && mainPaths.length > 0 && mainPaths.length <= 10
    && preparedRefHandoffScopeError(workerPaths) === null
    && preparedRefHandoffScopeError(mainPaths) === null
    && gitOperationPathsError(task, workerPaths) === null
    && ownedDisjointSourceScope(task, workerFiles, mainFiles)
    && mainPaths.every(path => !workerPaths.includes(path));
}


/** The live branch ref, not the PR's historical base SHA field, identifies
 * the main tree used by the combined build. A stale PR base SHA was observed
 * on two otherwise clean PRs after an exact combined build (2026-12-12).
 * Keep the PR number, URL, named base, head and actual live base pinned. */
export function ownedContentReleaseIdentity(
  task: Pick<SeoTaskRecord,'deliveryHandoff'>,
  pr: {number:number; html_url:string; state:string; merged?:boolean; merged_at?:string|null;
    mergeable?:boolean|null; head:{sha:string;ref:string};base:{ref:string;sha?:string}},
  defaultBranch: string, builtMainSha: string, liveMainSha: string
): boolean {
  const h = task.deliveryHandoff;
  return !!h.prNumber && pr.number === h.prNumber && pr.html_url === h.prUrl
    && pr.state === 'open' && !pr.merged && !pr.merged_at && pr.mergeable === true
    && pr.head.sha === h.headSha && pr.head.ref === h.branch
    && pr.base.ref === defaultBranch
    && /^[a-f0-9]{40}$/.test(builtMainSha) && liveMainSha === builtMainSha;
}


/** Firestore map property order is not stable between reads. Compare the
 * typed acceptance contract by value, not JSON object's insertion order.
 * Keep array order and all three schema fields, including link assertions. */
export function acceptanceContract(task: Pick<SeoTaskRecord,'targetUrls'|'acceptanceChecks'>): string {
  return JSON.stringify([task.targetUrls, (task.acceptanceChecks ?? []).map(check =>
    [check.url, check.containsText, check.internalLinks])]);
}

/** Bind new nonempty acceptance receipts to the exact checked assertions.
 * Legacy empty-check receipts retain their previous identity. */
export function deliveryBuildReceipt(
  task: Pick<SeoTaskRecord,'targetUrls'|'acceptanceChecks'>,
  head: string, combinedMain?: string
): string {
  const scope = (task.acceptanceChecks?.length ?? 0) > 0
    ? ';acceptanceSha256=' + createHash('sha256').update(acceptanceContract(task)).digest('hex') : '';
  return 'head=' + head + ';' + (combinedMain ? 'combinedMain=' + combinedMain + ';' : '')
    + 'urls=' + task.targetUrls.join('|') + scope;
}

/**
 * Historical refusals belong to structured Sites Operator Task history.
 * The two 2026-10-15 Book Discovery incidents were migrated on 2026-10-16
 * to safety_write_rejected_task_cancelled and the Tasks were cancelled.
 * Never use hard-coded task IDs as a hidden authorization or retry policy.
 * A refused write still may not be replayed via a different transport.
 *
 * If the refusal itself prevented history persistence, stop and report the
 * incident for separately authorized migration. Do not infer clearance from
 * a missing event until the incident is reconciled.
 */
/**
 * Only stable event identifiers can attest to a refusal. Free-form history
 * details include negated phrases such as "No safety refusal" and must never
 * be parsed as an authorization decision.
 */
/** Central release must match the prior durable three-phase write-ahead receipt. */
export function gitOperationHandoffError(task: SeoTaskRecord): string | null {
  if (!task.gitOperationCheckpointRequired) return null;
  const c = task.gitOperationCheckpoint, h = task.deliveryHandoff;
  if (!c || c.phase !== 'handed_off' || c.branch !== h.branch
      || c.baseSha !== h.baseSha || c.headSha !== h.headSha
      || !c.headSha || c.branch !== `seo/${task.id}`) {
    return 'Missing or mismatched durable Git operation checkpoint';
  }
  return null;
}

export function gitOperationPathsError(task: SeoTaskRecord, changed: readonly string[]): string | null {
  if (!task.gitOperationCheckpointRequired) return null;
  const recorded = task.gitOperationCheckpoint?.paths ?? [];
  const a = [...new Set(recorded)].sort(), b = [...new Set(changed)].sort();
  return recorded.length === a.length && changed.length === b.length
    && JSON.stringify(a) === JSON.stringify(b) ? null
    : 'Git diff paths differ from the durable operation checkpoint';
}

export function preparedHandoffHasRecordedRefusal(
  task: Pick<SeoTaskRecord, 'id' | 'history'> & Partial<Pick<SeoTaskRecord, 'gitOperationCheckpoint'>>
): boolean {
  return hasRecordedSeoTaskRefusal(task);
}

export function preparedRefHandoffPreflight(
  task: SeoTaskRecord,
  activeSites: readonly Pick<SiteRecord, 'id' | 'repository' | 'status'>[],
  enabled: string | undefined,
  notBefore: string | undefined
): string | null {
  if (enabled !== '1') return 'Prepared-commit Actions ref handoff has not been enabled for production';
  const cutoff = Date.parse(notBefore ?? '');
  if (!notBefore || !Number.isFinite(cutoff) || new Date(cutoff).toISOString() !== notBefore) {
    return 'Prepared-commit Actions handoff requires an explicit ISO UTC rollout cutoff';
  }
  const created = Date.parse(task.createdAt);
  if (!Number.isFinite(created) || created < Math.max(cutoff, Date.parse(PREPARED_REF_CUTOVER_UTC))) {
    return 'Task predates the explicitly authorized rollout; historical work is not eligible';
  }
  const site = activeSites.find(row => row.id === task.siteId && row.status === 'active');
  if (!site || site.repository !== task.repo) {
    return 'Task repository does not match its active Sites Operator site registry entry';
  }
  const handoff = task.deliveryHandoff;
  if (task.status !== 'in_progress' || !handoff
      || !['push_pending', 'branch_ready', 'pr_open'].includes(handoff.state)
      || (handoff.state === 'push_pending'
          && !['seo_worker', 'chatgpt_seo_worker'].includes(task.executionClaim?.actor ?? ''))
      || !handoff.validationSummary.startsWith('Action-Ref-Handoff: v1\n')) {
    return 'Checkpoint is not an explicitly opted-in SEO Worker prepared-commit handoff';
  }
  if (handoff.branch !== `seo/${task.id}` || !/^seo\/[a-zA-Z0-9_-]{1,100}$/.test(handoff.branch)) {
    return 'Branch is not the exact task-bound seo/<task-id> ref';
  }
  if (!handoff.baseSha || !handoff.headSha
      || !/^[a-f0-9]{40}$/.test(handoff.baseSha)
      || !/^[a-f0-9]{40}$/.test(handoff.headSha)
      || handoff.baseSha === handoff.headSha) {
    return 'Invalid base/head SHA in prepared-commit checkpoint';
  }
  if (preparedHandoffHasRecordedRefusal(task)) {
    return 'Task has an explicit safety/authorization refusal event; independent review required, no delegated retry';
  }
  const checkpointError = gitOperationHandoffError(task);
  if (checkpointError) return checkpointError;
  if (handoff.lastError) return 'Checkpoint has an unresolved error; no delegated retry is authorized';
  return null;
}

/**
 * Capability-based fallback for a Worker without Git-object creation APIs.
 * Both supported executor claim identities may provide an already-pushed
 * task-bound branch. The marker identifies the transport, not the model.
 * The controller independently verifies commit provenance, safe paths, ref
 * and Task before promotion; this cannot retry a safety-refused operation.
 */
export const BRANCH_HANDOFF_MARKER = 'Action-Branch-Handoff: v1\n';
/**
 * Decide the transport BEFORE claiming a Task. Missing tool exposure is a
 * capability gap; a denied write is never a reason to try another route.
 * Actor/model identities are intentionally absent from this decision.
 */
export function selectSeoGitTransport(capabilities: {
  preparedWriters: boolean;
  branchWriters: boolean;
  commitTreeSourceReadback: boolean;
  branchRefAndDiffReadback: boolean;
  hasSafetyOrAuthorizationRefusal: boolean;
}): 'prepared' | 'verified_branch' | null {
  if (capabilities.hasSafetyOrAuthorizationRefusal
      || !capabilities.commitTreeSourceReadback) return null;
  if (capabilities.preparedWriters) return 'prepared';
  return capabilities.branchWriters && capabilities.branchRefAndDiffReadback
    ? 'verified_branch'
    : null;
}



export function verifiedBranchHandoffPreflight(
  task: SeoTaskRecord,
  activeSites: readonly Pick<SiteRecord, 'id' | 'repository' | 'status'>[],
  enabled: string | undefined,
  notBefore: string | undefined
): string | null {
  const handoff = task.deliveryHandoff;
  if (!handoff?.validationSummary.startsWith(BRANCH_HANDOFF_MARKER)) {
    return 'Verified branch fallback requires its exact transport marker';
  }
  // Preserve existing claim identities for backward compatibility; never
  // grant fallback access based on a Worker/model name or a self-claimed label.
  const recognizedActors = ['seo_worker', 'chatgpt_seo_worker'];
  const activeActor = task.executionClaim?.actor ?? '';
  if (handoff.state === 'push_pending' && !recognizedActors.includes(activeActor)) {
    return 'Verified branch fallback requires an active authorized SEO Worker claim';
  }
  if (!(task.history ?? []).some(event =>
    event.event === 'delivery_branch_push_pending'
    && recognizedActors.includes(event.actor)
    && (handoff.state !== 'push_pending' || event.actor === activeActor))) {
    return 'Verified branch fallback requires a structured receipt matching the Worker claim actor';
  }
  const preparedEquivalent = {
    ...task,
    deliveryHandoff: {
      ...handoff,
      validationSummary: 'Action-Ref-Handoff: v1\n' + handoff.validationSummary.slice(BRANCH_HANDOFF_MARKER.length)
    }
  } as SeoTaskRecord;
  return preparedRefHandoffPreflight(preparedEquivalent, activeSites, enabled, notBefore);
}

/** Conservative content-only scope for unattended initial rollout. */
export { preparedRefHandoffScopeError } from '../packages/commands/src/seo-handoff-admission.js';

/**
 * A neutral/skipped preview or an unrelated push workflow must not authorize
 * a prepared-commit delivery merge. Require a successful PR-triggered Actions run that
 * actually references the specific PR under delivery.
 */
export function preparedHandoffHasPassedPrCi(
  runs: readonly {
    event?: string;
    status?: string;
    conclusion?: string | null;
    pull_requests?: readonly { number?: number }[];
  }[],
  prNumber: number
): boolean {
  return runs.some(run =>
    run.event === 'pull_request'
    && run.status === 'completed'
    && run.conclusion === 'success'
    && run.pull_requests?.some(pr => pr.number === prNumber) === true
  );
}

/**
 * Allow central branch-fallback delivery past a strictly unrelated bot-state
 * update, without rewriting the Worker commit or weakening refusal gates.
 * Source/config/unknown default-branch changes still require fresh validation.
 */
export function verifiedBranchMainDriftIsNonInterfering(
  baseSha: string,
  comparison: {
    status: string;
    ahead_by: number;
    behind_by: number;
    merge_base_commit?: { sha: string } | null;
    files?: readonly { filename: string }[];
  },
  workerChangedPaths: readonly string[]
): boolean {
  const files = comparison.files ?? [];
  return comparison.status === 'ahead'
    && comparison.behind_by === 0
    && comparison.ahead_by >= 1
    && comparison.ahead_by <= 10
    && comparison.merge_base_commit?.sha === baseSha
    && files.length > 0
    && files.length <= 10
    && workerChangedPaths.length > 0
    && files.every(({ filename }) =>
      /^sns-bot\/[A-Za-z0-9_-]+_state\.json$/.test(filename)
      && !workerChangedPaths.includes(filename)
    );
}

/**
 * A misplaced preview-skip marker is a deterministic, pre-ref validation
 * failure, not a permission failure. Release only a verified, unreferenced
 * first handoff for correction; never authorize the malformed commit to push.
 */
// A prior recovery sweep may have already recorded the old controller's
// generic error. Only the exact controller event for this Task can enter the
// read-only subject-failure reconciliation path. No Git push is allowed from
// any checkpoint with lastError, even if its commit otherwise looks valid.
export function recordedPreparedSubjectProbe(task: SeoTaskRecord): boolean {
  const detail = `Invalid prepared commit ${task.id}`;
  return task.deliveryHandoff?.lastError === detail
    && (task.history ?? []).some(event => event.actor === 'seo_delivery_controller'
      && event.event === 'delivery_controller_error' && event.detail === detail)
    && !preparedHandoffHasRecordedRefusal(task);
}

export function recoverablePreparedSubjectError(
  task: SeoTaskRecord,
  existingSha: string | null,
  defaultHead: string,
  commit: { message?: string; parents?: readonly { sha: string }[] }
): boolean {
  const h = task.deliveryHandoff;
  return task.status === 'in_progress'
    && h?.state === 'push_pending' && (!h.lastError || recordedPreparedSubjectProbe(task))
    && h.validationSummary.startsWith('Action-Ref-Handoff: v1\n')
    && task.gitOperationCheckpointRequired === true
    && gitOperationHandoffError(task) === null
    && task.gitOperationCheckpoint?.transport === 'prepared'
    && !preparedHandoffHasRecordedRefusal(task)
    && !h.prNumber && !h.prUrl && existingSha === null
    && defaultHead === h.baseSha
    && commit.parents?.length === 1 && commit.parents[0].sha === h.baseSha
    && typeof commit.message === 'string'
    && !commit.message.startsWith('[CF-Pages-Skip]')
    && commit.message.split('\n')[0].endsWith(' [CF-Pages-Skip]');
}
