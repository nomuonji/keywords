import { hasRecordedSeoTaskRefusal } from './seo-task-refusal.js';

type HoldTask = {
  siteId: string;
  targetUrls: string[];
  history?: readonly { event: string }[];
  gitOperationCheckpoint?: { phase: string } | null;
};

/** Preserve refusal/review holds from any Task status, including cancelled/failed rows. */
export function addRecordedSeoTaskHolds(
  target: Map<string, Set<string>>,
  tasks: readonly HoldTask[],
  canonicalKey: (url: string) => string | null,
): void {
  for (const task of tasks) {
    if (!hasRecordedSeoTaskRefusal(task) && task.gitOperationCheckpoint?.phase !== 'review_required') continue;
    const keys = target.get(task.siteId) ?? new Set<string>();
    for (const url of task.targetUrls) {
      const key = canonicalKey(url);
      if (key) keys.add(key);
    }
    target.set(task.siteId, keys);
  }
}

/** A 100-row mixed-status feed cannot prove it covered all recent manual holds. */
export function manualHoldCoverageComplete(activeTaskSourcesComplete: boolean, mixedTaskFeedCount: number, cap = 100): boolean {
  return activeTaskSourcesComplete && Number.isInteger(mixedTaskFeedCount) && mixedTaskFeedCount >= 0 && mixedTaskFeedCount < cap;
}
