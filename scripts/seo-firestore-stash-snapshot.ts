import { readFileSync } from 'node:fs';
import { collectSnapshot } from './seo-firestore-stash.mjs';

// Use the existing site equality query in the canonical command module. Never
// retry a quota error in this one-off reconciliation scan.
process.env.KEYWORDS_FIRESTORE_RETRY_ATTEMPTS = '0';
try {
  const sites = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { siteId: string; repo: string }[];
  if (!Array.isArray(sites) || !sites.length) throw Error('Provide a nonempty site list');
  const { seoTaskStashSnapshotRead } = await import('../packages/commands/src/remote-site-operations.js');
  const snapshot = await collectSnapshot(seoTaskStashSnapshotRead, sites);
  snapshot.tasks = snapshot.tasks.map(t => ({
    id: t.id, siteId: t.siteId, repo: t.repo, revision: t.revision, status: t.status,
    taskType: t.taskType, targetUrls: t.targetUrls, resultCommitSha: t.resultCommitSha,
    executionClaim: t.executionClaim, deliveryHandoff: t.deliveryHandoff,
    deploymentVerification: t.deploymentVerification,
    gitOperationCheckpoint: t.gitOperationCheckpoint && { phase: t.gitOperationCheckpoint.phase },
    history: (t.history || []).filter((h: { event: string }) => /refus|reject|cancel|review_required/i.test(h.event))
      .map((h: { event: string }) => ({ event: h.event }))
  }));
  console.log(JSON.stringify(snapshot, null, 2));
} catch (error) {
  console.error('Snapshot stopped. Wait for the next cycle after quota or unknown errors.');
  process.exitCode = 1;
}
