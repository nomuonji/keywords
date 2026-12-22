import { pathToFileURL } from "node:url";

export const CONFIG = Object.freeze({
  repository: "nomuonji/keywords",
  ownerActorId: "63096515",
  workflowRef: "nomuonji/keywords/.github/workflows/coordinator-oidc-proof.yml@refs/heads/main",
  // Replace these two constants together only after owner-confirmed test receiver policy exists.
  receiverUrl: "https://receiver.invalid/api/oidc-proof",
  // Must be an exact, dedicated test audience enabled by the receiver; never production.
  audience: "keywords-sites-oidc-proof-test-sender01",
});

function fail(reason) {
  // Only fixed safe reason strings reach the caller; never include headers/tokens/body.
  throw new Error(reason);
}

function validateTrigger(env, cfg) {
  if (env.GITHUB_REPOSITORY !== cfg.repository ||
      env.GITHUB_ACTOR_ID !== cfg.ownerActorId ||
      env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
      env.GITHUB_REF !== "refs/heads/main" ||
      env.GITHUB_WORKFLOW_REF !== cfg.workflowRef ||
      !/^[0-9a-f]{40}$/.test(env.GITHUB_WORKFLOW_SHA || "") ||
      !/^[0-9a-f]{40}$/.test(env.GITHUB_SHA || "") ||
      !/^[0-9]{1,20}$/.test(env.GITHUB_RUN_ID || "")) {
    fail("trigger rejected");
  }
}

function httpsUrl(value, reason) {
  let url;
  try { url = new URL(value); } catch { fail(reason); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) fail(reason);
  return url;
}

async function readJsonBounded(response, maxBytes) {
  const length = response.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBytes)) fail("response too large");
  if (!response.body) fail("empty response");
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        fail("response too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    fail("invalid JSON response");
  }
}

export async function runProof(env, fetcher = fetch, cfg = CONFIG) {
  validateTrigger(env, cfg);
  const receiver = httpsUrl(cfg.receiverUrl, "receiver not configured");
  if (receiver.hostname.endsWith(".invalid") || cfg.audience.includes(".invalid")) fail("receiver not configured");
  if (receiver.search || receiver.pathname === "/" || !cfg.audience) fail("receiver not configured");

  const tokenEndpoint = httpsUrl(env.ACTIONS_ID_TOKEN_REQUEST_URL, "OIDC endpoint unavailable");
  if (tokenEndpoint.hostname !== "pipelines.actions.githubusercontent.com") fail("OIDC endpoint rejected");
  if (typeof env.ACTIONS_ID_TOKEN_REQUEST_TOKEN !== "string" ||
      env.ACTIONS_ID_TOKEN_REQUEST_TOKEN.length < 32 ||
      env.ACTIONS_ID_TOKEN_REQUEST_TOKEN.length > 8192) fail("OIDC request credential unavailable");

  const requestCredential = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  delete env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  tokenEndpoint.searchParams.set("audience", cfg.audience);

  const timeout = () => AbortSignal.timeout(8_000);
  const tokenResponse = await fetcher(tokenEndpoint, {
    method: "GET",
    headers: { Authorization: "Bearer " + requestCredential, Accept: "application/json" },
    redirect: "manual",
    signal: timeout(),
  });
  if (tokenResponse.status !== 200) {
    await tokenResponse.body?.cancel();
    fail("OIDC request denied");
  }
  const tokenBody = await readJsonBounded(tokenResponse, 8192);
  if (!tokenBody || typeof tokenBody.value !== "string" ||
      tokenBody.value.length < 32 || tokenBody.value.length > 8000) fail("OIDC response invalid");

  // JWT is transient, goes only in Authorization. It is never logged, persisted or returned.
  const proofResponse = await fetcher(receiver, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + tokenBody.value,
      Accept: "application/json",
      // Nonsecret marker for traceability only; receiver authority comes from verified OIDC claims.
      "X-Proof-Signal": "sites-operator-coordinator-oidc-nonprod-v1",
    },
    // Receiver rejects every request body. Do not send a body or candidate payload.
    redirect: "manual",
    signal: timeout(),
  });
  if (proofResponse.status !== 200) {
    await proofResponse.body?.cancel();
    fail("proof receiver denied");
  }
  const receipt = await readJsonBounded(proofResponse, 1024);
  if (!receipt || Object.keys(receipt).sort().join(",") !== "decision,runId" ||
      !["pass", "deny"].includes(receipt.decision) ||
      receipt.runId !== env.GITHUB_RUN_ID) fail("proof receipt invalid");
  return { decision: receipt.decision, run_id: receipt.runId };
}

async function main() {
  try {
    const result = await runProof(process.env);
    console.log("non-production proof " + result.decision + "; run_id=" + result.run_id);
    if (result.decision !== "pass") process.exitCode = 1;
  } catch {
    console.error("non-production proof failed closed");
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
