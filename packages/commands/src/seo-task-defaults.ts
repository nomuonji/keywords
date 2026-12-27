import type { SeoTaskRecord } from '../../db/src/site-operations-schema.js';

// Shared persisted-task defaults. A read-only alias candidate may use these
// only for definitely absent raw fields; malformed/present values are never
// silently replaced there. The ordinary task normalization contract is unchanged.
export const defaultDeploymentVerification = (task: Partial<SeoTaskRecord>) => ({
  // The absence of a URL is not evidence that a public check is unnecessary.
  // An explicit human decision must set not_required.
  status: 'pending' as const,
  checkedAt: null,
  productionUrl: task.targetUrls?.[0] ?? null,
  deployedCommitSha: null,
  detail: 'Production verification has not been recorded yet.'
});

export const defaultDeliveryHandoff = () => ({
  state: 'none' as const,
  branch: null,
  headSha: null,
  baseSha: null,
  validationSummary: '',
  handedOffAt: null,
  prNumber: null,
  prUrl: null,
  lastError: '',
  updatedAt: null
});
