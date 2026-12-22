import test from "node:test";
import assert from "node:assert/strict";
import { CONFIG, runProof } from "./coordinator-oidc-proof.mjs";

const cfg = {
  ...CONFIG,
  receiverUrl: "https://receiver.test/api/oidc-proof",
  audience: "keywords-sites-oidc-proof-test-sender01",
};
const env = (overrides = {}) => ({
  GITHUB_REPOSITORY: "nomuonji/keywords",
  GITHUB_REPOSITORY_ID: "1082746444",
  GITHUB_REPOSITORY_OWNER_ID: "63096515",
  COORDINATOR_OIDC_PROOF_ENABLED: "true",
  SITES_OIDC_PROOF_ISSUE_NUMBER: "70001",
  GITHUB_RUN_ATTEMPT: "1",
  GITHUB_ACTOR_ID: "63096515",
  GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_REF: "refs/heads/main",
  GITHUB_WORKFLOW_REF: "nomuonji/keywords/.github/workflows/coordinator-oidc-proof.yml@refs/heads/main",
  GITHUB_WORKFLOW_SHA: "a".repeat(40),
  GITHUB_SHA: "b".repeat(40),
  GITHUB_RUN_ID: "123456789",
  __EVENT: { ref: "refs/heads/main", repository: { id: 1082746444, owner: { id: 63096515 } } },
  ACTIONS_ID_TOKEN_REQUEST_URL: "https://pipelines.actions.githubusercontent.com/fake/_apis/token?api-version=1",
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "synthetic-request-credential-not-a-real-token",
  ...overrides,
});

const issueComment = (overrides = {}) => ({
  action: "created",
  repository: { id: 1082746444, owner: { id: 63096515 } },
  issue: { number: 70001, user: { id: 63096515 }, ...overrides.issue },
  comment: { body: "/sites-oidc-proof", user: { id: 63096515 }, ...overrides.comment },
  ...overrides.event,
});
const commentEnv = (overrides = {}) => env({
  GITHUB_EVENT_NAME: "issue_comment",
  __EVENT: issueComment(),
  ...overrides,
});

test("rejects a non-owner before any network call", async () => {
  let calls = 0;
  await assert.rejects(
    runProof(env({ GITHUB_ACTOR_ID: "99999999" }), async () => { calls++; }, cfg),
    /trigger rejected/,
  );
  assert.equal(calls, 0);
});

test("pins the branch-scoped preview endpoint and dedicated test audience", () => {
  assert.equal(CONFIG.receiverUrl, "https://keywords-git-feat-sites-preview-oidc-08073a-nomuonjis-projects.vercel.app/api/remote-sites");
  assert.equal(CONFIG.audience, "keywords-sites-oidc-proof-test-sender01");
});

test("rejects an invalid placeholder receiver before any network call", async () => {
  let calls = 0;
  const disabledReceiver = { ...cfg, receiverUrl: "https://receiver.invalid/api/remote-sites" };
  await assert.rejects(runProof(env(), async () => { calls++; }, disabledReceiver));
  assert.equal(calls, 0);
});

test("passes a synthetic proof with fixed signal and run id only", async () => {
  const calls = [];
  const e = env();
  const fakeFetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (calls.length === 1) {
      assert.equal(init.method, "GET");
      assert.equal(init.redirect, "manual");
      assert.equal(init.headers.Authorization, "Bearer synthetic-request-credential-not-a-real-token");
      assert.equal(new URL(String(url)).searchParams.get("audience"), cfg.audience);
      return new Response(JSON.stringify({ value: "synthetic.jwt.value.not-real-exp-12345" }), { status: 200 });
    }
    return new Response(JSON.stringify({ decision: "pass", runId: "123456789" }), { status: 200 });
  };
  const receipt = await runProof(e, fakeFetch, cfg);
  assert.deepEqual(receipt, { decision: "pass", run_id: "123456789" });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].init.method, "POST");
  assert.equal(calls[1].init.redirect, "manual");
  assert.equal(calls[1].init.headers.Authorization, "Bearer synthetic.jwt.value.not-real-exp-12345");
  assert.equal(calls[1].init.headers["X-Proof-Signal"], "sites-operator-coordinator-oidc-nonprod-v1");
  assert.equal(calls[1].init.body, undefined);
  assert.equal(e.ACTIONS_ID_TOKEN_REQUEST_TOKEN, undefined);
});

test("fails closed on a receiver redirect", async () => {
  let calls = 0;
  const fakeFetch = async () => ++calls === 1
    ? new Response(JSON.stringify({ value: "synthetic.jwt.value.not-real-exp-12345" }), { status: 200 })
    : new Response(null, { status: 302, headers: { location: "https://untrusted.test/" } });
  await assert.rejects(runProof(env(), fakeFetch, cfg), /proof receiver denied/);
  assert.equal(calls, 2);
});

test("rejects an oversized receiver response", async () => {
  let calls = 0;
  const fakeFetch = async () => ++calls === 1
    ? new Response(JSON.stringify({ value: "synthetic.jwt.value.not-real-exp-12345" }), { status: 200 })
    : new Response("x".repeat(1025), { status: 200 });
  await assert.rejects(runProof(env(), fakeFetch, cfg), /response too large/);
});

test("rejects extra receiver response fields and mismatched run id", async () => {
  const withExtra = async (_url, init) => init.method === "GET"
    ? new Response(JSON.stringify({ value: "synthetic.jwt.value.not-real-exp-12345" }), { status: 200 })
    : new Response(JSON.stringify({ decision: "pass", runId: "123456789", data: "unexpected" }), { status: 200 });
  await assert.rejects(runProof(env(), withExtra, cfg), /proof receipt invalid/);
  const wrongRun = async (_url, init) => init.method === "GET"
    ? new Response(JSON.stringify({ value: "synthetic.jwt.value.not-real-exp-12345" }), { status: 200 })
    : new Response(JSON.stringify({ decision: "pass", runId: "different" }), { status: 200 });
  await assert.rejects(runProof(env(), wrongRun, cfg), /proof receipt invalid/);
});

test("fails closed on receiver policy denial", async () => {
  let calls = 0;
  const fakeFetch = async (_url, init) => ++calls === 1
    ? new Response(JSON.stringify({ value: "synthetic.jwt.value.not-real-exp-12345" }), { status: 200 })
    : new Response(null, { status: 404 });
  await assert.rejects(runProof(env(), fakeFetch, cfg), /proof receiver denied/);
  assert.equal(calls, 2);
});

test("accepts an exact owner-created fixed control issue comment", async () => {
  const cfgIssue = { ...cfg, receiverUrl: cfg.receiverUrl };
  const calls = [];
  const e = commentEnv();
  const fakeFetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return calls.length === 1
      ? new Response(JSON.stringify({ value: "synthetic.jwt.value.not-real-exp-12345" }), { status: 200 })
      : new Response(JSON.stringify({ decision: "pass", runId: "123456789" }), { status: 200 });
  };
  const receipt = await runProof(e, fakeFetch, cfgIssue);
  assert.equal(receipt.decision, "pass");
  assert.equal(calls.length, 2);
});

test("rejects unsafe issue-comment variants before any network call", async () => {
  const bad = [
    { env: { GITHUB_ACTOR_ID: "999" }, event: issueComment() },
    { env: {}, event: issueComment({ comment: { user: { id: 999 } } }) },
    { env: {}, event: issueComment({ issue: { user: { id: 999 } } }) },
    { env: {}, event: issueComment({ issue: { number: 70002 } }) },
    { env: {}, event: issueComment({ issue: { pull_request: { url: "x" } } }) },
    { env: {}, event: issueComment({ comment: { body: "/sites-oidc-proof " } }) },
    { env: {}, event: issueComment({ event: { action: "edited" } }) },
    { env: { SITES_OIDC_PROOF_ISSUE_NUMBER: "" }, event: issueComment() },
    { env: { GITHUB_RUN_ATTEMPT: "2" }, event: issueComment() },
    { env: { GITHUB_REPOSITORY_ID: "1082746445" }, event: issueComment() },
    { env: {}, event: issueComment({ event: { repository: { id: 1 } } }) },
  ];
  for (const item of bad) {
    let calls = 0;
    const e = commentEnv(item.env);
    e.__EVENT = item.event;
    await assert.rejects(runProof(e, async () => { calls++; }, cfg), /trigger rejected/);
    assert.equal(calls, 0);
  }
});

test("rejects reruns and missing explicit enable before any network call", async () => {
  for (const overrides of [{ GITHUB_RUN_ATTEMPT: "2" }, { COORDINATOR_OIDC_PROOF_ENABLED: "" }]) {
    let calls = 0;
    await assert.rejects(runProof(env(overrides), async () => { calls++; }, cfg), /trigger rejected/);
    assert.equal(calls, 0);
  }
});

test("passes an 8-second abort signal and fails closed on timeout", async () => {
  let calls = 0;
  const fakeFetch = async (_url, init) => {
    calls++;
    assert.equal(init.signal instanceof AbortSignal, true);
    assert.equal(init.signal.aborted, false);
    if (calls === 1) return new Response(JSON.stringify({ value: "synthetic.jwt.value.not-real-exp-12345" }), { status: 200 });
    await new Promise((_, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
    });
  };
  await assert.rejects(runProof(env(), fakeFetch, cfg), (error) => error?.name === "TimeoutError");
  assert.equal(calls, 2);
});
