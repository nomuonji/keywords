/**
 * Offline contract fixture only. This module never verifies a JWT signature, calls GitHub,
 * authorizes work, or connects to a route. Future callers must pass only claims returned by
 * the internal OIDC verifier, a fixed server-side policy, and fixed-origin GitHub REST reads.
 */
import { createHash } from 'node:crypto';

export const PROOF_ISSUER = 'https://token.actions.githubusercontent.com';
export const PROOF_AUD_PREFIX = 'keywords-issue-comment-proof:v1:';
export const PROOF_ACTION = 'read-only-proof' as const;

export type FixedPolicy = Readonly<{
  repository: string; repositoryId: string; owner: string; ownerId: string; ownerActorId: string;
  issueNumber: number; workflowPath: string; workflowSha: string; expectedSourceSha: string;
  expectedCommitment: string; branch: 'main'; maxLifetimeSeconds: number;
}>;
export type VerifiedClaims = Readonly<{
  iss: string; aud: string | readonly string[];
  repository: string; repository_id: string; repository_owner: string; repository_owner_id: string;
  actor: string; actor_id: string; workflow_ref: string; workflow_sha: string; sha: string;
  ref: string; sub: string; event_name: string; run_id: string; run_attempt: string; iat: number; exp: number;
}>;
export type Comment = Readonly<{ id: number; issue_url: string; body: string | null; user: { id: number }; created_at: string; updated_at: string }>;
export type Issue = Readonly<{ number: number; url: string; user: { id: number }; pull_request?: Readonly<Record<string, unknown>> }>;
export type WorkflowRun = Readonly<{
  id: number; run_attempt: number; event: string; actor: { id: number };
  repository: { id: number; full_name: string }; head_repository: { id: number; full_name: string };
  path: string; head_branch: string; head_sha: string; created_at: string; run_started_at: string | null;
}>;
export type Evidence = Readonly<{ comment: Comment; issue: Issue; run: WorkflowRun }>;
export type Result = Readonly<{ ok: true; audience: string; action: typeof PROOF_ACTION }> |
  Readonly<{ ok: false; reason: string }>;

const DEC = /^[1-9][0-9]{0,19}$/;
const SHA40 = /^[a-f0-9]{40}$/;
const SHA64 = /^[a-f0-9]{64}$/;
const BODY = /^KEYWORDS-SITES-PROOF\/1\nrequest=([a-z0-9][a-z0-9_-]{7,63})\ncommitment=([a-f0-9]{64})\nexpires=([1-9][0-9]{9})\naction=read-only-proof$/;
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const dec = (s: unknown): s is string => typeof s === 'string' && DEC.test(s);
const time = (s: unknown): number | null => typeof s === 'string' && s.length <= 40 && Number.isFinite(Date.parse(s)) ? Math.floor(Date.parse(s as string) / 1000) : null;

function validPolicy(p: FixedPolicy): boolean {
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(p.repository) && p.repository.split('/')[0] === p.owner &&
    dec(p.repositoryId) && dec(p.ownerId) && dec(p.ownerActorId) &&
    /^[A-Za-z0-9-]{1,39}$/.test(p.owner) && positive(p.issueNumber) &&
    /^\.github\/workflows\/[A-Za-z0-9_.-]+\.ya?ml$/.test(p.workflowPath) &&
    SHA40.test(p.workflowSha) && SHA40.test(p.expectedSourceSha) && SHA64.test(p.expectedCommitment) && p.branch === 'main' &&
    Number.isSafeInteger(p.maxLifetimeSeconds) && p.maxLifetimeSeconds >= 30 && p.maxLifetimeSeconds <= 300;
}
function expectedIssueUrl(p: FixedPolicy): string {
  return 'https://api.github.com/repos/' + p.repository + '/issues/' + p.issueNumber;
}
function workflowRef(p: FixedPolicy): string {
  return p.repository + '/' + p.workflowPath + '@refs/heads/' + p.branch;
}
function parsedBody(body: unknown): { id: string; commitment: string; expires: number } | null {
  if (typeof body !== 'string' || body.length > 256) return null;
  const m = BODY.exec(body);
  if (!m) return null;
  const expires = Number(m[3]);
  return Number.isSafeInteger(expires) ? { id: m[1], commitment: m[2], expires } : null;
}

/** Fixed-position JSON array, with one explicit version and no delimiter-based composition. */
export function makeDynamicAudience(x: Readonly<{
  repositoryId: string; ownerId: string; issueNumber: number; commentId: number;
  requestId: string; commitment: string; action: typeof PROOF_ACTION; expires: number;
  runId: string; runAttempt: string; workflowSha: string; expectedSourceSha: string; workflowRef: string;
}>): string {
  if (!dec(x.repositoryId) || !dec(x.ownerId) || !positive(x.issueNumber) || !positive(x.commentId) ||
      !/^[a-z0-9][a-z0-9_-]{7,63}$/.test(x.requestId) || !SHA64.test(x.commitment) ||
      x.action !== PROOF_ACTION || !Number.isSafeInteger(x.expires) || x.expires <= 0 ||
      !dec(x.runId) || !dec(x.runAttempt) || !SHA40.test(x.workflowSha) || !SHA40.test(x.expectedSourceSha) ||
      typeof x.workflowRef !== 'string' || x.workflowRef.length < 1 || x.workflowRef.length > 300) {
    throw new TypeError('invalid audience tuple');
  }
  const tuple = ['keywords-issue-comment-proof', 1, x.repositoryId, x.ownerId, x.issueNumber, x.commentId,
    x.requestId, x.commitment, x.action, x.expires, x.runId, x.runAttempt, x.workflowSha, x.expectedSourceSha, x.workflowRef];
  return PROOF_AUD_PREFIX + createHash('sha256').update(JSON.stringify(tuple), 'utf8').digest('hex');
}

/**
 * Pure offline binding check. The OIDC signature/issuer/standard expiry checks and REST
 * fetching are intentionally outside this module; callers must not trust arbitrary claims
 * or URLs. `expectedCommitment` must come from the server-side private request record after
 * its canonical payload+salt commitment is independently validated. This module does not
 * inspect or verify private payload bytes or salt. A true result is a read-only proof signal,
 * never a task grant or replay guard. It checks only a current REST snapshot; equal raw
 * `created_at`/`updated_at` is not proof of historical edit absence at GitHub timestamp precision.
 */
export function verifyCommentRunBinding(
  claims: VerifiedClaims, policy: FixedPolicy, evidence: Evidence, now: number,
): Result {
  if (!validPolicy(policy) || !Number.isSafeInteger(now) || now <= 0) return { ok: false, reason: 'policy_or_clock' };
  const { comment: c, issue: i, run: r } = evidence;
  if (!c || !i || !r || !positive(c.id) || !positive(i.number) || !positive(r.id) ||
      !positive(r.run_attempt) || r.run_attempt !== 1 || !positive(c.user?.id) || !positive(i.user?.id) || !positive(r.actor?.id) ||
      !positive(r.repository?.id) || !positive(r.head_repository?.id)) return { ok: false, reason: 'malformed_evidence' };
  const body = parsedBody(c.body), created = time(c.created_at), updated = time(c.updated_at);
  const runCreated = time(r.created_at), runStarted = time(r.run_started_at);
  const ref = 'refs/heads/' + policy.branch, wfRef = workflowRef(policy), issueUrl = expectedIssueUrl(policy);
  if (!body || i.number !== policy.issueNumber || i.url !== issueUrl || c.issue_url !== issueUrl ||
      Object.hasOwn(i, 'pull_request') || i.user.id.toString() !== policy.ownerId ||
      c.user.id.toString() !== policy.ownerActorId) return { ok: false, reason: 'control_comment' };
  if (created === null || updated !== created || c.created_at !== c.updated_at ||
      body.commitment !== policy.expectedCommitment || body.expires <= now ||
      body.expires - created > policy.maxLifetimeSeconds || body.expires > now + policy.maxLifetimeSeconds ||
      created > now + 5) return { ok: false, reason: 'edited_or_expired_comment' };
  if (runCreated === null || runStarted === null || r.id.toString() !== claims.run_id ||
      r.run_attempt.toString() !== claims.run_attempt || r.event !== 'issue_comment' ||
      r.actor.id.toString() !== policy.ownerActorId || r.repository.id.toString() !== policy.repositoryId ||
      r.repository.full_name !== policy.repository || r.head_repository.id.toString() !== policy.repositoryId ||
      r.head_repository.full_name !== policy.repository || r.path !== policy.workflowPath + '@refs/heads/' + policy.branch ||
      r.head_branch !== policy.branch || !SHA40.test(r.head_sha) || r.head_sha !== claims.sha || r.head_sha !== policy.expectedSourceSha ||
      runCreated < created || runStarted < runCreated || runStarted > body.expires || runCreated > body.expires) {
    return { ok: false, reason: 'run_mismatch' };
  }
  if (claims.iss !== PROOF_ISSUER || claims.repository !== policy.repository ||
      claims.repository_id !== policy.repositoryId || claims.repository_owner !== policy.owner ||
      claims.repository_owner_id !== policy.ownerId || claims.actor !== policy.owner ||
      claims.actor_id !== policy.ownerActorId || claims.event_name !== 'issue_comment' ||
      claims.workflow_ref !== wfRef || claims.workflow_sha !== policy.workflowSha || claims.ref !== ref ||
      claims.sub !== 'repo:' + policy.repository + ':ref:' + ref ||
      !dec(claims.run_id) || claims.run_attempt !== '1' || !Number.isSafeInteger(claims.iat) ||
      !Number.isSafeInteger(claims.exp) || claims.iat < created - 5 || claims.iat > now + 30 || claims.iat > body.expires ||
      claims.exp <= now || now > body.expires) {
    return { ok: false, reason: 'claims_mismatch' };
  }
  const audience = makeDynamicAudience({
    repositoryId: policy.repositoryId, ownerId: policy.ownerId, issueNumber: i.number, commentId: c.id,
    requestId: body.id, commitment: body.commitment, action: PROOF_ACTION, expires: body.expires,
    runId: r.id.toString(), runAttempt: r.run_attempt.toString(), workflowSha: claims.workflow_sha, expectedSourceSha: policy.expectedSourceSha, workflowRef: wfRef,
  });
  return typeof claims.aud === 'string' && claims.aud === audience
    ? { ok: true, audience, action: PROOF_ACTION }
    : { ok: false, reason: 'audience_mismatch' };
}
