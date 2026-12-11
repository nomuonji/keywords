/** Stable refusal events only. Diagnostic reclaims and ambiguous transport
 * failures are not proof of a refusal, and free-form prose is never parsed.
 * A cancelled task with a preserved refusal must not be silently recreated.
 */
export function hasRecordedSeoTaskRefusal(task: {
  history?: readonly {event: string}[];
  gitOperationCheckpoint?: {phase: string} | null;
}): boolean {
  return task.gitOperationCheckpoint?.phase === 'refused'
    || (task.history ?? []).some(({event}) =>
      event === 'worker_operation_refused'
      || event === 'confirmed_refused_execution_cancelled'
      || /^(?:safety|authorization|permission|authz|tool_safety|worker_safety)(?:_[a-z0-9]+)*_(?:rejected|rejection|refused|refusal|denied|blocked)(?:_[a-z0-9]+)*$/i.test(event)
    );
}
