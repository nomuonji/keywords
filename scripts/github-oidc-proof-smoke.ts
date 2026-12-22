import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { GITHUB_ACTIONS_OIDC_ISSUER, GITHUB_ACTIONS_OIDC_JWKS_URL, verifyTestOnlyGithubOidcProof } from '../packages/commands/src/github-oidc-proof.js';

const enc = new TextEncoder(), now = Math.floor(Date.now() / 1000);
const { privateKey, publicKey } = await webcrypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const exported = await webcrypto.subtle.exportKey('jwk', publicKey);
const jwk = { ...exported, kid: 'keywords-oidc-proof-fixture-v1', alg: 'RS256', use: 'sig', key_ops: ['verify'] };
const jwks = { keys: [jwk] };
const claims = {
  iss: GITHUB_ACTIONS_OIDC_ISSUER, aud: 'keywords-github-oidc-proof-test-only-v1',
  repository: 'nomuonji/keywords', repository_id: '1082746444',
  repository_owner: 'nomuonji', repository_owner_id: '63096515',
  actor: 'nomuonji', actor_id: '63096515',
  workflow_ref: 'nomuonji/keywords/.github/workflows/github-oidc-proof.yml@refs/heads/proof/github-oidc-fixture-v1',
  workflow_sha: 'ea267c0f5016450adcc777f1dba538ab304985fd',
  sha: '2975af86d1c53a9531bc5c8ebd8c4ac877565c78',
  ref: 'refs/heads/proof/github-oidc-fixture-v1',
  sub: 'repo:nomuonji/keywords:ref:refs/heads/proof/github-oidc-fixture-v1',
  event_name: 'workflow_dispatch', run_id: '9876543210987', run_attempt: '1',
  jti: 'fixture-token-1', iat: now - 5, nbf: now - 5, exp: now + 300
};
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const sign = async (c: Record<string, unknown>, h: Record<string, unknown> = { alg: 'RS256', typ: 'JWT', kid: 'keywords-oidc-proof-fixture-v1' }) => {
  const eh = b64(enc.encode(JSON.stringify(h))), ep = b64(enc.encode(JSON.stringify(c)));
  const s = new Uint8Array(await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, enc.encode(eh + '.' + ep)));
  return eh + '.' + ep + '.' + b64(s);
};
const pass = await verifyTestOnlyGithubOidcProof(await sign(claims), jwks);
assert.deepEqual(pass, { decision: 'pass', runId: '9876543210987' });
assert.deepEqual(Object.keys(pass).sort(), ['decision', 'runId']);
assert.deepEqual(await verifyTestOnlyGithubOidcProof('not.a.jwt', jwks), { decision: 'deny' });

for (const patch of [
  { aud: 'https://production.example' }, { repository: 'nomuonji/other' }, { repository_id: '1' },
  { repository_owner: 'other' }, { repository_owner_id: '1' },
  { actor_id: '1' }, { actor: 'other' }, { workflow_ref: 'wrong' }, { workflow_sha: 'f'.repeat(40) }, { sha: 'f'.repeat(40) },
  { ref: 'refs/heads/main' }, { sub: 'repo:other/repo:ref:refs/heads/main' },
  { event_name: 'pull_request' }, { run_id: '9876543210988' }, { run_attempt: '2' },
  { iss: 'https://issuer.invalid' }, { jti: '' }
]) assert.deepEqual(await verifyTestOnlyGithubOidcProof(await sign({ ...claims, ...patch }), jwks), { decision: 'deny' });
const missingSha: Record<string, unknown> = { ...claims }; delete missingSha.sha;
assert.deepEqual(await verifyTestOnlyGithubOidcProof(await sign(missingSha), jwks), { decision: 'deny' });

const token = await sign(claims), [h, p, sig] = token.split('.');
const changed = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
assert.deepEqual(await verifyTestOnlyGithubOidcProof(h + '.' + p + '.' + changed, jwks), { decision: 'deny' });
for (const header of [
  { alg: 'none', typ: 'JWT', kid: 'keywords-oidc-proof-fixture-v1' },
  { alg: 'RS256', typ: 'JWS', kid: 'keywords-oidc-proof-fixture-v1' },
  { alg: 'RS256', typ: 'JWT', kid: 'unknown' },
  { alg: 'RS256', typ: 'JWT', kid: 'keywords-oidc-proof-fixture-v1', jku: GITHUB_ACTIONS_OIDC_JWKS_URL }
]) assert.deepEqual(await verifyTestOnlyGithubOidcProof(await sign(claims, header), jwks), { decision: 'deny' });
for (const keys of [
  [], [{ ...jwk }, { ...jwk }], [{ ...jwk, use: 'enc' }],
  [{ ...jwk, key_ops: ['sign'] }], [{ ...jwk, alg: 'PS256' }], [{ ...jwk, n: 'AQ' }], [{ ...jwk, d: 'private' }]
]) assert.deepEqual(await verifyTestOnlyGithubOidcProof(token, { keys }), { decision: 'deny' });

for (const patch of [
  { iat: now - 700, exp: now + 1 }, { iat: now + 60, nbf: now - 1 },
  { iat: now - 1, nbf: now + 60 }, { iat: now - 1, exp: now },
  { iat: 'bad' }, { nbf: 1.5 }, { exp: Number.MAX_SAFE_INTEGER + 1 }
]) assert.deepEqual(await verifyTestOnlyGithubOidcProof(await sign({ ...claims, ...patch }), jwks), { decision: 'deny' });

assert.deepEqual(await verifyTestOnlyGithubOidcProof(token + 'A'.repeat(8192), jwks), { decision: 'deny' });
assert.deepEqual(await verifyTestOnlyGithubOidcProof(token.split('.').slice(0, 2).join('.'), jwks), { decision: 'deny' });
assert.equal(GITHUB_ACTIONS_OIDC_JWKS_URL, 'https://token.actions.githubusercontent.com/.well-known/jwks');
console.log('GitHub OIDC proof smoke passed (offline fixture; not an authorization grant)');
