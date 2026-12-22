/**
 * Complete, bounded evidence lookup for production releases known to Sites Operator.
 *
 * Only a completed SEO Task whose deployment verifier recorded a verified
 * production deployment is a release receipt. Merge/checkpoint state alone is
 * not production evidence. A full result cap or malformed receipt remains
 * incomplete and must never clear an editorial recheck.
 */
export const VERIFIED_RELEASE_LOOKUP_LIMIT = 200;

export type VerifiedReleaseTask = {
  status?: unknown;
  siteId?: unknown;
  targetUrls?: unknown;
  deploymentVerification?: {
    status?: unknown;
    checkedAt?: unknown;
    productionUrl?: unknown;
    deployedCommitSha?: unknown;
  } | null;
};

export function verifiedReleaseQueryBody() {
  // Equality-only filters use Firestore index merging; the hard limit keeps
  // the lookup bounded without a new composite index or pagination.
  return {
    structuredQuery: {
      from: [{ collectionId: 'seoTasks' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'completed' } } },
            { fieldFilter: { field: { fieldPath: 'deploymentVerification.status' }, op: 'EQUAL', value: { stringValue: 'verified' } } },
          ],
        },
      },
      limit: VERIFIED_RELEASE_LOOKUP_LIMIT,
    },
  };
}

function validHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

function validIsoTime(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value));
}

/**
 * Strictly decode the REST RunQueryResponse stream. Firestore documents a
 * readTime-only response for a successful query with no matches. Any other
 * non-document row or malformed envelope fails closed instead of being dropped.
 */
export function extractVerifiedReleaseDocuments(result: unknown): Record<string, unknown>[] {
  if (!Array.isArray(result) || result.length === 0) throw new Error('verified_release_lookup_invalid_result');
  if (result.length === 1) {
    const row = result[0];
    if (row && typeof row === 'object' && !Array.isArray(row) && !('document' in row)) {
      const value = row as Record<string, unknown>;
      const keys = Object.keys(value);
      const allowedEmptyKeys = new Set(['readTime', 'done']);
      if (keys.includes('readTime') && keys.every(key => allowedEmptyKeys.has(key))
        && validIsoTime(value.readTime) && (value.done === undefined || value.done === true)) return [];
      throw new Error('verified_release_lookup_invalid_result');
    }
  }
  const allowed = new Set(['document', 'readTime', 'skippedResults', 'done']);
  return result.map((row: unknown) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('verified_release_lookup_invalid_result');
    const value = row as Record<string, unknown>;
    if (Object.keys(value).some(key => !allowed.has(key))
      || !value.document || typeof value.document !== 'object' || Array.isArray(value.document)
      || !validIsoTime(value.readTime)
      || (value.skippedResults !== undefined && value.skippedResults !== 0)
      || (value.done !== undefined && typeof value.done !== 'boolean')) {
      throw new Error('verified_release_lookup_invalid_result');
    }
    return value.document as Record<string, unknown>;
  });
}

/**
 * A Firestore query returning exactly the cap is ambiguous (possibly truncated).
 * Validate every positive receipt so malformed legacy records fail closed.
 */
export function validateVerifiedReleaseTasks<T extends VerifiedReleaseTask>(
  records: T[],
  now = Date.now(),
): T[] {
  if (!Array.isArray(records)) throw new Error('verified_release_lookup_invalid_result');
  if (records.length >= VERIFIED_RELEASE_LOOKUP_LIMIT) throw new Error('verified_release_lookup_cap');
  for (const task of records) {
    const verification = task?.deploymentVerification;
    if (task?.status !== 'completed' || verification?.status !== 'verified'
      || typeof task.siteId !== 'string' || !task.siteId.trim()
      || !Array.isArray(task.targetUrls) || task.targetUrls.length === 0
      || task.targetUrls.some(url => !validHttpsUrl(url))
      || !validIsoTime(verification.checkedAt) || Date.parse(verification.checkedAt) > now
      || !validHttpsUrl(verification.productionUrl)
      || typeof verification.deployedCommitSha !== 'string'
      || !/^[a-f0-9]{40}$/.test(verification.deployedCommitSha)) {
      throw new Error('verified_release_lookup_invalid_receipt');
    }
  }
  return records;
}

export type VerifiedReleaseQuery = ReturnType<typeof verifiedReleaseQueryBody>;
export function createVerifiedReleaseLookup<T extends VerifiedReleaseTask>(
  read: (query: VerifiedReleaseQuery) => Promise<T[]>,
) {
  return async (now = Date.now()) => {
    const items = validateVerifiedReleaseTasks(await read(verifiedReleaseQueryBody()), now);
    return { items, documentCount: items.length };
  };
}
