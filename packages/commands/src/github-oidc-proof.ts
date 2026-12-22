/**
 * TEST-ONLY, disconnected proof of GitHub Actions OIDC JWT signature/claim checks.
 * Injected ephemeral JWKS exists only for offline fixtures. A pass is NOT authorization,
 * does not prove the injected key came from GitHub, has no replay protection, and must
 * never be wired to a production receiver. No JWT, claims, or keys are logged/returned.
 */
import { webcrypto, type JsonWebKey } from 'node:crypto';

export const GITHUB_ACTIONS_OIDC_ISSUER = 'https://token.actions.githubusercontent.com';
export const GITHUB_ACTIONS_OIDC_JWKS_URL = 'https://token.actions.githubusercontent.com/.well-known/jwks';

const POLICY = Object.freeze({
  aud: 'keywords-github-oidc-proof-test-only-v1',
  repository: 'nomuonji/keywords',
  repositoryId: '1082746444',
  owner: 'nomuonji',
  ownerId: '63096515',
  actor: 'nomuonji',
  actorId: '63096515',
  workflowRef: 'nomuonji/keywords/.github/workflows/github-oidc-proof.yml@refs/heads/proof/github-oidc-fixture-v1',
  workflowSha: 'ea267c0f5016450adcc777f1dba538ab304985fd',
  executionSha: '2975af86d1c53a9531bc5c8ebd8c4ac877565c78',
  ref: 'refs/heads/proof/github-oidc-fixture-v1',
  sub: 'repo:nomuonji/keywords:ref:refs/heads/proof/github-oidc-fixture-v1',
  event: 'workflow_dispatch',
  runId: '9876543210987',
  runAttempt: '1',
  kid: 'keywords-oidc-proof-fixture-v1',
  maxBytes: 8192,
  maxKeys: 32,
  maxLifetime: 600,
  skew: 20
} as const);

type RecordJson = Record<string, unknown>;
type FixtureJwk = JsonWebKey & { kid?: string; use?: string; alg?: string; key_ops?: string[] };
type FixtureJwks = Readonly<{ keys: readonly FixtureJwk[] }>;
export type GithubOidcProofResult =
  | Readonly<{ decision: 'pass'; runId: string }>
  | Readonly<{ decision: 'deny' }>;

const deny = (): GithubOidcProofResult => Object.freeze({ decision: 'deny' });
const encoder = new TextEncoder();

function decode(s: string): Uint8Array {
  if (!s || !/^[A-Za-z0-9_-]+$/.test(s)) throw new Error('invalid encoding');
  const b = Buffer.from(s, 'base64url');
  if (b.toString('base64url') !== s) throw new Error('non-canonical encoding');
  return new Uint8Array(b);
}
function record(b: Uint8Array): RecordJson {
  const v: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b));
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new Error('invalid object');
  return v as RecordJson;
}
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

/** Fixed synthetic test run only; never use as a live GitHub token verifier or auth gate. */
export async function verifyTestOnlyGithubOidcProof(token: unknown, fixtureJwks: FixtureJwks): Promise<GithubOidcProofResult> {
  try {
    if (typeof token !== 'string' || Buffer.byteLength(token, 'utf8') > POLICY.maxBytes) return deny();
    if (!fixtureJwks || !Array.isArray(fixtureJwks.keys) || fixtureJwks.keys.length > POLICY.maxKeys) return deny();
    const parts = token.split('.');
    if (parts.length !== 3) return deny();
    const [eh, ep, es] = parts;
    const h = record(decode(eh)), c = record(decode(ep)), sig = decode(es);
    if (h.alg !== 'RS256' || h.typ !== 'JWT' || h.kid !== POLICY.kid ||
        Object.keys(h).some(k => !['alg', 'typ', 'kid'].includes(k))) return deny();

    const now = Math.floor(Date.now() / 1000);
    if (!integer(c.iat) || !integer(c.nbf) || !integer(c.exp) ||
        c.iat > now + POLICY.skew || c.nbf > now + POLICY.skew ||
        c.exp <= now || c.exp <= c.iat || c.exp <= c.nbf || c.exp - c.iat > POLICY.maxLifetime) return deny();

    if (c.iss !== GITHUB_ACTIONS_OIDC_ISSUER || c.aud !== POLICY.aud ||
        c.repository !== POLICY.repository || c.repository_id !== POLICY.repositoryId ||
        c.repository_owner !== POLICY.owner || c.repository_owner_id !== POLICY.ownerId ||
        c.actor !== POLICY.actor || c.actor_id !== POLICY.actorId ||
        c.workflow_ref !== POLICY.workflowRef || c.workflow_sha !== POLICY.workflowSha || c.sha !== POLICY.executionSha ||
        c.ref !== POLICY.ref || c.sub !== POLICY.sub || c.event_name !== POLICY.event ||
        c.run_id !== POLICY.runId || c.run_attempt !== POLICY.runAttempt ||
        typeof c.jti !== 'string' || c.jti.length < 1 || c.jti.length > 128) return deny();

    const matches = fixtureJwks.keys.filter(k => k.kid === POLICY.kid && k.kty === 'RSA' &&
      (k.alg === undefined || k.alg === 'RS256') && (k.use === undefined || k.use === 'sig') &&
      (k.key_ops === undefined || (Array.isArray(k.key_ops) && k.key_ops.length === 1 && k.key_ops[0] === 'verify')));
    if (matches.length !== 1) return deny();
    const key = matches[0];
    if (!key.n || !key.e || decode(key.n).byteLength < 256 ||
        ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth'].some(k => Object.hasOwn(key, k))) return deny();
    const publicKey = await webcrypto.subtle.importKey('jwk', key,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await webcrypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, sig, encoder.encode(eh + '.' + ep));
    return ok ? Object.freeze({ decision: 'pass', runId: POLICY.runId }) : deny();
  } catch {
    return deny();
  }
}
