/** Shared source-scope contract for central delivery. Validate before Git writes and again before creating a ref. */
export function preparedRefHandoffScopeError(files: readonly string[]): string | null {
  if (!files.length || files.length > 50) return 'Prepared commit has no files or exceeds 50 changed files';
  const seen = new Set<string>();
  for (const path of files) {
    if (!path || seen.has(path) || path.length > 240 || path.startsWith('/')
        || path.includes('\\') || path.split('/').some(segment => !segment || segment === '.' || segment === '..')) {
      return `Unsafe or duplicate changed path: ${path}`;
    }
    seen.add(path);
    if (path.startsWith('.github/') || /(^|\/)\./.test(path)
        || /(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|wrangler\..*|Dockerfile|\.env.*)$/i.test(path)
        || /(^|\/)(secrets?|credentials?|tokens?)(\/|\.)/i.test(path)
        || path === 'docs/sites-operator-worker-manual.md') {
      return `Changed path requires an independent authorized review: ${path}`;
    }
  }
  return null;
}

const fullSha = (v: string | null | undefined): boolean => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const canonicalWorker = (actor: string | undefined): boolean => actor === 'seo_worker' || actor === 'chatgpt_seo_worker';

export function centralCheckpointAdmissionError(checkpoint: { phase: string; baseSha: string; headSha: string | null; paths: readonly string[]; detail: string }, actor: string | undefined): string | null {
  if (checkpoint.phase !== 'started' && checkpoint.phase !== 'handoff_intent') return null;
  if (!fullSha(checkpoint.baseSha) || (checkpoint.phase === 'handoff_intent' && (!fullSha(checkpoint.headSha) || checkpoint.baseSha === checkpoint.headSha))) {
    return 'Git checkpoint requires distinct full lowercase base/head SHAs';
  }
  // Direct batches have separate same-run ownership and validation rules. Do not impose central fallback-only path rules on them.
  if (checkpoint.detail.startsWith('Direct-Repo-Batch: v1\n')) return null;
  if (!canonicalWorker(actor)) return 'Central fallback requires a canonical SEO Worker claim before Git mutation';
  return preparedRefHandoffScopeError(checkpoint.paths);
}

export function centralHandoffAdmissionError(checkpoint: { transport: string; baseSha: string; headSha: string | null; paths: readonly string[] }, handoff: { validationSummary: string; lastError: string }, actor: string | undefined, event?: { actor: string; event: string }): string | null {
  if (!canonicalWorker(actor)) return 'Central fallback requires a canonical SEO Worker claim';
  if (!fullSha(checkpoint.baseSha) || !fullSha(checkpoint.headSha) || checkpoint.baseSha === checkpoint.headSha) return 'Git checkpoint requires distinct full lowercase base/head SHAs';
  const scope = preparedRefHandoffScopeError(checkpoint.paths);
  if (scope) return scope;
  if (handoff.lastError) return 'New central handoff cannot carry an unresolved error';
  const marker = checkpoint.transport === 'prepared' ? 'Action-Ref-Handoff: v1\n' : checkpoint.transport === 'verified_branch' ? 'Action-Branch-Handoff: v1\n' : null;
  if (!marker || !handoff.validationSummary.startsWith(marker)) return 'Central handoff requires the exact transport marker';
  if (checkpoint.transport === 'verified_branch' && (event?.actor !== actor || event.event !== 'delivery_branch_push_pending')) return 'Verified branch handoff requires a structured receipt matching the Worker claim actor';
  return null;
}
