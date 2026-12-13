/**
 * Bounded, shared delivery-controller throughput policy.
 * Keep permission/safety failures terminal; only recognized transport outages
 * should be retried automatically. This module is independent of Worker identity.
 */
export function transientDeliveryError(message: string): boolean {
  return /\bGitHub (?:408|409|429|5\d\d)\b|\b(?:ETIMEDOUT|ECONNRESET|EAI_AGAIN|ENOTFOUND|ECONNABORTED)\b|\b(?:fetch failed|socket hang up|network timeout)\b|GitHub 403[^\n]*(?:rate limit exceeded|secondary rate limit)/i.test(message);
}

/** GitHub computes PR mergeability asynchronously; false is a decision, null is not. */
export function retryMergeability(mergeable: boolean | null | undefined, attempt: number, limit = 3): boolean {
  return mergeable == null && attempt < limit;
}

/** Routine runs do not rescan 100 completed tasks and retry deleting old refs. */
export function cleanupSweepLimit(value: string | undefined): number {
  const n = Number(value ?? '0');
  return Number.isFinite(n) ? Math.max(0, Math.min(10, Math.trunc(n))) : 0;
}

/** Rate-limit circuit breaker: do not amplify a 429 with error-history writes. */
export function firestoreRateLimited(error: unknown): boolean {
  if (error && typeof error === 'object' && 'status' in error
      && (error as { status?: number }).status === 429) return true;
  return /Firestore request failed \(429\)/.test(String(error));
}

/** Signal a confirmed Firestore throttle to later steps of the SAME run. */
export function reportFirestoreQuota(error: unknown, write: (line: string) => void): boolean {
  if (!firestoreRateLimited(error)) return false;
  write('firestore_quota_blocked=true\n');
  return true;
}

/**
 * The recovery sweep runs every two hours and normally attempts two tasks.
 * A fixed prefix of a newest-first result can starve every older ready PR
 * when the prefix is waiting for review. Rotate a stable ID ordering using
 * the UTC recovery slot; no new database, cursor write or API read.
 * For an unchanged queue, consecutive slots cover every candidate within
 * ceil(queue length / limit) sweeps. Churn can change the order; exact task
 * wakeups remain independent. Never select more than the supplied probe budget.
 */
export function recoverySweepCandidates<T extends { id: string }>(
  candidates: readonly T[], limit: number, nowMs: number = Date.now()
): T[] {
  if (!Number.isFinite(limit) || limit < 1 || !Number.isFinite(nowMs) || nowMs < 0) return [];
  const budget = Math.trunc(limit);
  const ordered = [...candidates].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (ordered.length <= budget) return ordered;
  const slot = Math.floor(nowMs / (2 * 60 * 60 * 1000));
  const start = ((slot % ordered.length) * (budget % ordered.length)) % ordered.length;
  return Array.from({ length: budget }, (_, i) => ordered[(start + i) % ordered.length]!);
}

// Separate cheap PR eligibility probes from costly build/merge attempts.
// No extra schedule or build allowance. The four-minute start window leaves
// the existing 20-minute workflow room for an isolated site build and checks.
export function recoveryAttemptBudget(maxAttempts:number, startedMs:number) {
  const limit=Number.isFinite(maxAttempts)?Math.max(0,Math.min(100,Math.trunc(maxAttempts))):0;
  // The production queue on 2026-12-10 contained 15 candidates; six
  // rejected preflight probes consumed only 18 seconds yet starved ready PRs.
  // Cover that queue in one bounded pass while leaving the costly attempt
  // allowance, four-minute start window and fairness rotation unchanged.
  const probeLimit=Math.min(100,limit*8);
  let used=0;
  const canProbe=(nowMs:number)=>used<limit&&Number.isFinite(nowMs)&&Number.isFinite(startedMs)&&nowMs>=startedMs&&nowMs-startedMs<4*60_000;
  return {
    probeLimit,
    canProbe,
    take(nowMs:number):boolean{
      if(!canProbe(nowMs))return false;
      used+=1;return true;
    },
    used:()=>used
  };
}


// These exact failures were recorded before controller-side validator/profile fixes.
// Retry the same existing PR once, not a Worker mutation or a bypass. The
// caller still verifies active site, exact head, ref, PR and refusal history.
export function centralTargetVerifierRetry(task: {
  id: string; repo: string; targetUrls: readonly string[];
  deliveryHandoff?: { lastError?: string; headSha?: string | null };
  history?: readonly { event: string; detail: string }[];
}): boolean {
  const affected = [
    ['a2a889c8-fbad-4f3c-8d10-fda6bdb5da2a','nomuonji/job-world','Central site CI: chmod failed (1): chmod: No such file or directory\n','https://job.antonbase.com/jobs/museum-curator','7dc7c22ec2a1fb35a9faa320b1d6d813c1c7c628'],
    ['seo-books-sf-first-book-current-master-20261214','nomuonji/book-discovery','Central site CI: Missing generated sitemap XML at /sitemap.xml','https://books.antonbase.com/sitemap.xml','a6be4c6781f7147bb741178d55bbc5f16868ae45'],
    ['d0355492-ba55-4d8f-8773-b7d75cc08977','nomuonji/kampo-wiki','Central site CI: Required internal link missing at /kampo-basics/what-is-kampo/','https://kampo.antonbase.com/kampo-basics/what-is-kampo/','4bec383e304de3023d34dcb3b11ae6a1c7ce1192'],
    ['72fb7b13-26a8-4f07-901e-eea740ae2004','nomuonji/bloom-life','Central site CI: No generated HTML for target /sitemap-index.xml','https://bloom.antonbase.com/sitemap-index.xml','e9b7a04833b03e399b2653e00678a9797f8ad8c6'],
    ['011bea99-1feb-45b1-ba25-08a3ff34acc2','nomuonji/kaisha-compass','Central site CI: No generated HTML for target /sitemap.xml','https://kaisha-compass.antonbase.com/sitemap.xml','7dc86df79518c9d75994f38dad578138c764da2a'],
    ['seo-kaerimichi-share-search-20261212','nomuonji/kaerimichi-blog','Central site CI: No approved site build profile for this repository','https://kaerimichi.antonbase.com/situations/','123599fbd057d0e5064f136de4a7ca554d26aeb4']
  ];
  return affected.some(([id,repo,error,target,head]) => task.id===id && task.repo===repo
    && (task.deliveryHandoff?.lastError===error
      // The API trims appendHistory.detail, but not deliveryHandoff.lastError.
      // Only the exact observed chmod error may have this one trailing LF.
      || (id==='a2a889c8-fbad-4f3c-8d10-fda6bdb5da2a' && task.deliveryHandoff?.lastError===error.slice(0,-1)))
    && task.deliveryHandoff?.headSha===head && task.targetUrls.includes(target))
    && !task.history?.some(e => e.event === 'central_ci_target_verifier_retry');
}
