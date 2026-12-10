import type { SeoTaskRecord, SeoTaskDeliveryHandoff } from '../../db/src/site-operations-schema.js';

/**
 * A terminal observation may add an error to the existing immutable prepared
 * handoff, but may not change its identity, state, receipt or ownership.
 * This grants no authorization to deliver or reclaim the blocked checkpoint.
 * The caller must still pass the normal Task revision and claim checks.
 */
export function preparedHandoffErrorAmendment(
  current: Pick<SeoTaskRecord, 'id' | 'status' | 'executionClaim' | 'deliveryHandoff' | 'gitOperationCheckpoint' | 'gitOperationCheckpointRequired'>,
  next: (Partial<SeoTaskDeliveryHandoff> & Pick<SeoTaskDeliveryHandoff, 'state' | 'validationSummary' | 'lastError'>) | undefined,
  claimRunId: string | undefined,
  event: { actor: string; event: string; detail: string } | undefined,
  hasOtherPatch: boolean
): boolean {
  const h = current.deliveryHandoff, c = current.gitOperationCheckpoint;
  return !hasOtherPatch && current.status === 'in_progress'
    && current.gitOperationCheckpointRequired === true
    && h.state === 'push_pending' && next?.state === 'push_pending'
    && h.validationSummary.startsWith('Action-Ref-Handoff: v1\n')
    && h.branch === `seo/${current.id}` && !!h.baseSha && !!h.headSha
    && /^[a-f0-9]{40}$/.test(h.baseSha) && /^[a-f0-9]{40}$/.test(h.headSha)
    && h.baseSha !== h.headSha
    && c?.phase === 'handed_off' && c.transport === 'prepared'
    && c.branch === h.branch && c.baseSha === h.baseSha && c.headSha === h.headSha
    && !!claimRunId && current.executionClaim?.runId === claimRunId && c.runId === claimRunId
    && next.branch === h.branch && next.baseSha === h.baseSha && next.headSha === h.headSha
    && next.validationSummary === h.validationSummary && next.handedOffAt === h.handedOffAt
    && next.prNumber === h.prNumber && next.prUrl === h.prUrl
    && !!next.lastError.trim() && (!h.lastError || next.lastError === h.lastError)
    && event?.actor === 'seo_delivery_controller' && event.event === 'delivery_controller_error'
    && event.detail === next.lastError;
}
