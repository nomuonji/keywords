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

// A successful build and durable receipt are separate operations. Transport
// uncertainty must never be misclassified as a failed build.
export type CentralCiReceiptState = 'recorded' | 'deferred' | 'changed';

export function recoverableCiReceiptError(error: unknown) {
  if (firestoreRateLimited(error)) return false;
  const message = error instanceof Error ? error.message : String(error);
  return transientDeliveryError(message) || /^Revision conflict:/.test(message);
}

export async function persistCentralCiReceipt<T>(read: () => Promise<T>, write: (current: T) => Promise<T>, matches: (current: T) => boolean, hasReceipt: (current: T) => boolean): Promise<CentralCiReceiptState> {
  let current;
  try {
    current = await read();
  } catch (error) {
    if (recoverableCiReceiptError(error)) return 'deferred';
    throw error;
  }
  if (!matches(current)) return 'changed';
  if (hasReceipt(current)) return 'recorded';
  try {
    const written = await write(current);
    if (!matches(written)) return 'changed';
    return hasReceipt(written) ? 'recorded' : 'deferred';
  } catch (error) {
    if (!recoverableCiReceiptError(error)) throw error;
    // An acknowledged transport failure can follow a committed write. Read
    // once; never issue another mutation on an ambiguous response.
    try {
      current = await read();
    } catch (readError) {
      if (recoverableCiReceiptError(readError)) return 'deferred';
      throw readError;
    }
    if (!matches(current)) return 'changed';
    return hasReceipt(current) ? 'recorded' : 'deferred';
  }
}

export async function runCentralCiWithReceipt(build: () => Promise<string>, persist: ((summary: string) => Promise<CentralCiReceiptState>) | null): Promise<{ state: CentralCiReceiptState } | { state: 'build_failed'; reason: string }> {
  let summary;
  try {
    summary = await build();
  } catch (error) {
    return { state: 'build_failed', reason: error instanceof Error ? error.message : String(error) };
  }
  return { state: persist ? await persist(summary) : 'recorded' };
}
