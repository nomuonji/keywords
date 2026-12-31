import assert from 'node:assert/strict';
import {
  makeDynamicAudience, verifyCommentRunBinding, PROOF_ACTION, PROOF_ISSUER,
  type FixedPolicy, type Evidence, type VerifiedClaims,
} from '../packages/commands/src/oidc-comment-audience-binding.js';

const now = 1_797_940_800;
const policy: FixedPolicy = {
  repository: 'nomuonji/keywords', repositoryId: '1082746444', owner: 'nomuonji',
  ownerId: '63096515', ownerActorId: '63096515', issueNumber: 999,
  workflowPath: '.github/workflows/keywords-comment-proof.yml', workflowSha: 'a'.repeat(40),
  expectedSourceSha: 'c'.repeat(40), expectedCommitment: 'b'.repeat(64), branch: 'main', maxLifetimeSeconds: 300,
};
const expires = now + 240;
const body = ['KEYWORDS-SITES-PROOF/1', 'request=proofreq_20261222_01',
  'commitment=' + 'b'.repeat(64), 'expires=' + expires, 'action=read-only-proof'].join('\n');
const date = (s: number) => new Date(s * 1000).toISOString();
const comment = { id: 777000111, issue_url: 'https://api.github.com/repos/nomuonji/keywords/issues/999',
  body, user: { id: 63096515 }, created_at: date(now - 5), updated_at: date(now - 5) };
const issue = { number: 999, url: 'https://api.github.com/repos/nomuonji/keywords/issues/999', user: { id: 63096515 } };
const run = { id: 987654321, run_attempt: 1, event: 'issue_comment', actor: { id: 63096515 },
  repository: { id: 1082746444, full_name: 'nomuonji/keywords' },
  head_repository: { id: 1082746444, full_name: 'nomuonji/keywords' },
  path: '.github/workflows/keywords-comment-proof.yml@refs/heads/main', head_branch: 'main',
  head_sha: 'c'.repeat(40), created_at: date(now - 4), run_started_at: date(now - 3) };
const wfRef = 'nomuonji/keywords/.github/workflows/keywords-comment-proof.yml@refs/heads/main';
const audience = (commentId = comment.id, runId = String(run.id), attempt = String(run.run_attempt),
  requestId = 'proofreq_20261222_01', commitment = 'b'.repeat(64), expiry = expires) =>
  makeDynamicAudience({ repositoryId: policy.repositoryId, ownerId: policy.ownerId,
    issueNumber: issue.number, commentId, requestId, commitment, action: PROOF_ACTION, expires: expiry,
    runId, runAttempt: attempt, workflowSha: policy.workflowSha, expectedSourceSha: policy.expectedSourceSha, workflowRef: wfRef });
const claims: VerifiedClaims = {
  iss: PROOF_ISSUER, aud: audience(), repository: policy.repository, repository_id: policy.repositoryId,
  repository_owner: policy.owner, repository_owner_id: policy.ownerId, actor: policy.owner,
  actor_id: policy.ownerActorId, workflow_ref: wfRef, workflow_sha: policy.workflowSha,
  sha: run.head_sha, ref: 'refs/heads/main', sub: 'repo:nomuonji/keywords:ref:refs/heads/main',
  event_name: 'issue_comment', run_id: String(run.id), run_attempt: String(run.run_attempt), iat: now - 2, exp: now + 120,
};
const evidence: Evidence = { comment, issue, run };
assert.deepEqual(verifyCommentRunBinding(claims, policy, evidence, now),
  { ok: true, audience: claims.aud, action: PROOF_ACTION });
assert.equal(audience(), audience());
assert.notEqual(audience(comment.id + 1), audience());
assert.notEqual(audience(comment.id, '987654322'), audience());
assert.notEqual(audience(comment.id, String(run.id), '2'), audience());
assert.notEqual(audience(comment.id, String(run.id), '1', 'proofreq_20261222_02'), audience());
assert.notEqual(audience(comment.id, String(run.id), '1', 'proofreq_20261222_01', 'e'.repeat(64)), audience());
assert.notEqual(audience(comment.id, String(run.id), '1', 'proofreq_20261222_01', 'b'.repeat(64), expires + 1), audience());

const reject = (cp: Partial<VerifiedClaims> = {}, ep: Partial<Evidence> = {}, pp: Partial<FixedPolicy> = {}) =>
  assert.equal(verifyCommentRunBinding({ ...claims, ...cp }, { ...policy, ...pp },
    { comment: ep.comment ?? comment, issue: ep.issue ?? issue, run: ep.run ?? run }, now).ok, false);
reject({ aud: 'wrong' });
reject({ aud: [claims.aud as string, 'extra'] });
reject({ actor_id: '1' });
reject({ event_name: 'workflow_dispatch' });
reject({ workflow_sha: 'd'.repeat(40) });
reject({ run_id: '987654322' });
reject({ run_attempt: '2' });
const rerun = { ...run, run_attempt: 2 };
const rerunClaims = { ...claims, run_attempt: '2', aud: audience(comment.id, String(run.id), '2') };
assert.equal(verifyCommentRunBinding(rerunClaims, policy, { ...evidence, run: rerun }, now).ok, false);
reject({}, { comment: { ...comment, id: comment.id + 1 } });
reject({}, { comment: { ...comment, user: { id: 1 } } });
reject({}, { comment: { ...comment, body: body + '\nextra' } });
reject({}, { comment: { ...comment, updated_at: date(now - 5) + '.000Z' } });
reject({}, { comment: { ...comment, body: body.replace('commitment=' + 'b'.repeat(64), 'commitment=' + 'e'.repeat(64)) } });
reject({}, { issue: { ...issue, user: { id: 1 } } });
reject({}, { issue: { ...issue, pull_request: { url: 'https://api.github.com/repos/nomuonji/keywords/pulls/999' } } });
reject({}, { run: { ...run, event: 'workflow_dispatch' } });
reject({}, { run: { ...run, actor: { id: 1 } } });
reject({}, { run: { ...run, path: '.github/workflows/other.yml@refs/heads/main' } });
reject({}, { run: { ...run, head_branch: 'feature' } });
reject({}, { run: { ...run, head_sha: 'd'.repeat(40) } });
reject({}, {}, { expectedSourceSha: 'd'.repeat(40) });
const laterJwtExpiry = { ...claims, exp: expires + 3600 };
assert.equal(verifyCommentRunBinding(laterJwtExpiry, policy, evidence, now).ok, true);
reject({}, { run: { ...run, created_at: date(now + 1) } });
reject({}, {}, { workflowSha: 'z'.repeat(40) });
assert.throws(() => makeDynamicAudience({
  repositoryId: policy.repositoryId, ownerId: policy.ownerId, issueNumber: issue.number,
  commentId: comment.id, requestId: 'id\nextra', commitment: 'b'.repeat(64),
  action: PROOF_ACTION, expires, runId: String(run.id), runAttempt: '1',
  workflowSha: policy.workflowSha, expectedSourceSha: policy.expectedSourceSha, workflowRef: wfRef,
}), TypeError);
assert.equal(verifyCommentRunBinding(claims, policy, evidence, expires).ok, false);
console.log('offline comment/OIDC audience binding fixtures passed');
