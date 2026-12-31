import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";

export const CONFIG = Object.freeze({
  repository: "nomuonji/keywords",
  repositoryId: "1082746444",
  ownerId: "63096515",
  ownerActorId: "63096515",
  controlMarker: "/sites-oidc-proof",
  workflowRef: "nomuonji/keywords/.github/workflows/coordinator-oidc-proof.yml@refs/heads/main",
  // Use the verified branch-scoped Vercel alias; receiver-side exact claims must remain pinned.
  receiverUrl: "https://keywords-git-feat-sites-preview-oidc-08073a-nomuonjis-projects.vercel.app/api/remote-sites",
  // Must be an exact, dedicated test audience enabled by the receiver; never production.
  audience: "keywords-sites-oidc-proof-test-sender01",
});

function fail(reason) {
  // Only fixed safe reason strings reach the caller; never include headers/tokens/body.
  throw new Error(reason);
}

function validateTrigger(env, cfg, event) {
  const safeEvent =
    String(event?.repository?.id ?? "") === cfg.repositoryId &&
    String(event?.repository?.owner?.id ?? "") === cfg.ownerId;
  const common =
    env.GITHUB_REPOSITORY === cfg.repository &&
    env.GITHUB_REPOSITORY_ID === cfg.repositoryId &&
    env.GITHUB_REPOSITORY_OWNER_ID === cfg.ownerId &&
    env.GITHUB_ACTOR_ID === cfg.ownerActorId &&
    env.COORDINATOR_OIDC_PROOF_ENABLED === "true" &&
    env.GITHUB_REF === "refs/heads/main" &&
    env.GITHUB_WORKFLOW_REF === cfg.workflowRef &&
    /^[0-9a-f]{40}$/.test(env.GITHUB_WORKFLOW_SHA || "") &&
    /^[0-9a-f]{40}$/.test(env.GITHUB_SHA || "") &&
    /^[0-9]{1,20}$/.test(env.GITHUB_RUN_ID || "") &&
    env.GITHUB_RUN_ATTEMPT === "1" &&
    safeEvent;
  if (!common) fail("trigger rejected");

  if (env.GITHUB_EVENT_NAME === "workflow_dispatch") {
    if (event?.ref !== "refs/heads/main") fail("trigger rejected");
    return;
  }

  if (env.GITHUB_EVENT_NAME !== "issue_comment" ||
      event?.action !== "created" ||
      !/^[1-9][0-9]{0,8}$/.test(env.SITES_OIDC_PROOF_ISSUE_NUMBER || "")) {
    fail("trigger rejected");
  }
  const issue = event.issue;
  const comment = event.comment;
  if (!issue || !comment ||
      issue.pull_request != null ||
      String(issue.number) !== env.SITES_OIDC_PROOF_ISSUE_NUMBER ||
      String(issue.user?.id ?? "") !== cfg.ownerId ||
      String(comment.user?.id ?? "") !== cfg.ownerId ||
      comment.body !== cfg.controlMarker) {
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

export async function runProof(env, fetcher = fetch, cfg = CONFIG, event = env.__EVENT) {
  validateTrigger(env, cfg, event);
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
    const eventPath = process.env.GITHUB_EVENT_PATH;
    if (!eventPath) fail("event unavailable");
    const rawEvent = await readFile(eventPath);
    if (rawEvent.byteLength > 65536) fail("event too large");
    let event;
    try { event = JSON.parse(rawEvent.toString("utf8")); } catch { fail("event invalid"); }
    const result = await runProof(process.env, fetch, CONFIG, event);
    console.log("non-production proof " + result.decision + "; run_id=" + result.run_id);
    if (result.decision !== "pass") process.exitCode = 1;
  } catch {
    console.error("non-production proof failed closed");
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
