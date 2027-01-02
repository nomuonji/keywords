# Editing worklist: finish the rewrite at draft time

This is a **private local planning view**, not a new scorer, endpoint or database. Use the authenticated worker's actual final render, original invocation/result, matched source-queue observation, and current immutable revision. Do not treat receipts imported from a PR description, arbitrary history text, fixture, or third party as authoritative. Never set the public pass count, release state, or mark a production task completed from this helper.

Use the repository's existing `tsx` runtime; each command reads one private JSON envelope on stdin. Store only version identity, source observation, hashes, score and a reference to the protected candidate in the private staging log. The HTML and raw model response need not be duplicated into public storage.

1. `npx --no-install tsx scripts/editorial-draft-worklist-cli.ts sample`: `{nonSensitive:true, finalHtml,version:{siteId,taskId,canonicalUrl,origin,revision,workerRun}}`. Revision is an immutable 40- or 64-hex content/build identity. Inspect the whole article and sources; independently verify privacy and that this exact artifact is intended for publication. Sample uses the **same existing rendered-article selection** (including scope and excluded routes) and bounded deterministic excerpt as normal triage. If extraction fails, keep the work open.
2. Run the normal free `editorial_quality_check` once with the returned **exact request**, capturing the actual unmodified request/result in that authorized editing session. No retry on refusal, 402, 429 or unavailable. Do not reuse a hand-selected passage. `record` takes the same envelope plus `source:{observedAt,excerptSha}` from the actionable row, and the actual `request,response`. The existing native reader-value-v3 signal must be ≤0.15 (≤0.10 is an editorial aim, not mandatory). A valid record means **worklist editorial pass, pending release**, not whole-draft provider certification. No additional full-draft service, calibration or new daily job is needed.
3. For the next batch, `dispatch` takes `{siteId,active:[...current actionable rows...],current:[{version,finalHtml,nonSensitive:true,state:'awaiting_release',review},...]}`. Use the actual current artifact, active worker assignment and witnessed record, not fields copied from the candidate itself. Only hand out `needsRewrite`; separately track `passedAwaitingRelease`. On change, withdrawal, expired/superseded assignment, failure, conflict, or inability to verify, omit the entry and it stays in the list. Keep all formal holds. Public counters and source records stay untouched.
4. Use ordinary release/ledger operations after recovery. Do not count these rows as publicly verified Clef passes, or claim a global queue change while Firestore is unavailable.

This does not depend on the dormant formal whole-draft release authority. No publication is implied or granted. Run the network-free regression with `npx --no-install tsx scripts/editorial-draft-worklist-smoke.ts`.

## Existing MCP handoff (no new queue writer)

For an already claimed, authorized task, use `seo_task_get` to check its actual current owner, revision, target and holds. After a witnessed pending-release decision, the active worker may use the ordinary `seo_task_update` with the current `expectedRevision` and its own valid `claimRunId`, appending a concise history note (for example `draft_editorial_pass_pending_release`, ≤2,000 characters): exact URL, immutable draft revision, source observation, whole normalized body/excerpt hashes, rubric, scores, and protected evidence reference. Do not change status to completed or say deployment is verified. Re-read the existing task to confirm the note; a note by itself is NOT proof. Respect expiration, refusal, manual holds and release ownership. If a competing revision has landed, reconcile instead of copying the note to a new version. A retry after a lost write needs a readback first.

The existing normal editorial scan already blocks target URLs of proposed, ready, issued and in-progress tasks from new assignment (see `scripts/editorial-public-triage-batch.ts`). Keep that suppression: it is not a pass. For deciding *which pages inside a claimed batch still need rewriting*, the worker/planner uses the witnessed version-matched decision and `dispatch` above. The daily public digest stays an independently measured snapshot. During a Firestore interruption save the minimum evidence privately and reconcile once access and assignment return. Neither the API nor history ingestion was broadened to trust arbitrary text.

## No final HTML: an editing-only reading-text source

An authorized worker can use the same `sample → record → dispatch` locally with
`basis:"source_text"` **only** if the entire final publication-intended plain reading text,
including its order, is independently established at a fixed version. Do not pass raw
Markdown/MDX, source templates, a summary, invented HTML, or selected paragraphs.
If layout/order depends on an unresolved render, the URL is not an eligible public
article, the claim has expired, or facts/holds are unresolved, omit the entry.

Instead of `finalHtml`, supply `finalText` plus `sourceProof:{version,
completeInPublicationOrder:true,publicArticleConfirmed:true,rawTextSha,fullSha}`.
The verified version (including URL, site/task, revision and worker run) must come
from the **current private source/assignment**, independent of the scored receipt.
Hash the exact UTF-8 reading text for rawTextSha and its whitespace-normalized
version for fullSha; keep the immutable file/build revision independently. These
are caller attestations within an authenticated editing session, **not** a way to
authenticate a caller or to turn an arbitrary hash, note, or score into a pass.
Use the returned exact single request and real native response as above. For
dispatch, resolve the same current source again, using the same fields and basis;
a rendered record is never substituted, even if the text hashes happen to match.

At each distribution, run dispatch against already obtained actionable rows and
trusted current entries. Assign only needsRewrite; report passedAwaitingRelease
separately (no subtraction from an already-suppressed row). Source and rendered
decisions are both editorial only. This adds no database writes, grant, public
quality score, release step, server-side digest ingestion or automatic scheduling.

For source_text pass the actual current `seo_task_get` task (already obtained in
the normal batch) as `currentTask`, the current `expectedTaskRevision`, and
`workerActor` from the authenticated runner. These are checked for scope,
active and unexpired same-owner lease, task/refusal/checkpoint and delivery
status each time. Same owner/run/lease origin and nondecreasing task revision
must still hold when dispatching. This conservative path only covers work
before release handoff; never restore an old lease or retry a refusal. Omit
the entry if the current trusted snapshot or caller's authorized service
role cannot be independently confirmed. No stdin field authenticates a role.

## Versioned sample policy (inactive V2 integration contract)

The ordinary CLI remains **bounded-excerpt-v1**, with its existing request and
receipt shape. V2 is not an argument accepted on stdin, and no live V2 cohort is
enabled by this change. The future independently authorized existing
worker/cohort boundary must pass the code-owned `TrustedDraftPolicyContext` to
`runDraftWorklist`. No JSON property, environment guess, old score, or sample can
select a new policy. An unknown or mixed marker fails closed.

A V2 candidate has independent `candidateSamplePolicyVersion` and a source
observation with `sourceSamplePolicyVersion` and `sourceFullSha`. An absent
historic source marker is V1 only in the independently verified existing row;
its score does not become a V2 score. Supply the actual active row (including
the exact full hash from scoped observation proof), current task/worker/lease,
and the complete prior assessed full and excerpt hash sets established from
existing protected evidence. The code-owned per-URL binding has the **separate
independently obtained actual task snapshot** (including repository, current
revision, worker actor, run and lease), exact immutable candidate version and raw
artifact SHA, and original source revision. It checks the full proposed task and
version against this binding; a self-consistent untrusted proposal does not
establish authority. V2 source includes the independently confirmed
`sourceRevision`; V2 review also stores the bound repository and raw candidate
artifact hash. Fresh V2 requires no started Git checkpoint. Both prior sets
include the source hashes. A new
editorial candidate must have genuinely new full text and a different standard
excerpt. A new sampler alone is not authority to rescore an unchanged failed
draft. If the existing independently verified history is incomplete, leave
worker migration pending; do not invent missing hashes, do not add DB scans,
and do not treat that as an editorial failure. Ordinary scheduled new-policy
public observation at natural due is a separate process, not a worker rewrite.

V2 uses the exact same renderer/source restrictions, source/full hash validation,
pre-native acceptance check, and the existing native single-excerpt request.
The actual response must have the exact reader-value-v3/model/check identity,
one matching result, `cached:false`, positive integer input tokens and exact
current provider metering (tokens × 3455 / 1,000,000). The independently captured
actual native invocation witness has the same bound version, repository, source
revision/full/excerpt/policy, candidate raw artifact/full/excerpt, assignment,
check time and actual request/result. The record proposal cannot manufacture it:
verify equality to the protected witness, use its exact raw request and result,
and reject extra/unknown fields. Even a verified sample without that actual
witness cannot produce a receipt. Rendered checks use the existing pure
`verifyGeneratedPage` passed by the trusted CLI code, never an assertion from
stdin; direct calls without a verifier cannot certify rendered target checks.
Cache hits without an existing exact V2 witness cannot create a new receipt. There is no replay after cache TTL and no score transfer
from a previous policy. The ordinary 0.15 threshold is unchanged.

At future cutover, a genuine pending V1 release is **not** a V2 receipt. The
code-owned private dispatch context may carry the actual protected old request,
native response, immutable review, source full hash and original task
assignment, repository, old artifact hash and source revision, check time and
exact canonical task history event time from before cutover. Verify these against the actual current same-owner task, lease, target,
revision, current authoritative source and recomputed original V1 sample.
Do not infer a receipt solely from a history event or arbitrary text. If any
proof is missing, conflicting, expired or refused, retain the existing review/
hold outcome. This validation is dispatch-only: it cannot produce a fresh V1
request, relabel an old receipt V2, release an owner, change status or publish.
Existing ordinary V1 operation before activation and its valid release
procedures remain unchanged. After an exact release, normal V2 public
reobservation may occur at the regular schedule; it is not a repair event by
itself.

For explicit V2 dispatch, use the saved actual exact V2 witness with current
source, assignment, request and result. Neither mode establishes service
authorization from local input. No additional DB document/read/write, native
call, provider fallback, authentication or scheduling route is added. Review
and release eligibility remain separate from public pass/queue/indexing
counters. The inactive code-level fixture is tested offline; activation needs
coherent combined CI, independent review, and an existing trusted cohort
assignment able to establish the required evidence without new reads.


## Explicit same-task resume (private caller only; settled runs)

The ordinary `sample`, `record`, `dispatch` CLI and fresh intake are unchanged.
Do not put an existing Task into fresh intake, reset its history, or use the old
score as a new pass. A **single-article, single independently editable source
file, completely unstarted Task** may be considered for a genuinely different,
independently QA-reviewed edit after one or more fully witnessed editorial-only runs
returned to `ready`. No old interrupted operation,
checkpoint/handoff, refusal/denial, competing owner/alias, unknown scope,
old-pass replay, or forced score tuning. If the source/base, acceptance scope,
or ownership changed, stay on the established reconciliation lane.

The existing independently authorized caller may import
`preflightResumedDraftWorklist` and `runResumedDraftWorklist` in-process. They
are NOT modes/flags available through ordinary JSON stdin. These functions
only calculate eligibility and editing decisions; no authentication or
authorization can be inferred from the supplied objects. The caller must
capture and independently validate the actual connector envelopes, not pasted
or reconstructed responses, and use the existing normal service permissions.

- Historical evidence is the original successful Task creation and actual
  claim, every exact standard sample/actual native request and **full raw**
  connector response, deterministic record input/output and each actual
  revision CAS. Preserve immediate actual `receivedAt` for remote calls;
  do not interpolate a missing timestamp. The local deterministic archived
  record may lack its own timestamp only if the exact sample/record and
  native request/result are reproducible at the actual captured native time
  with the pinned helper and bounded by the following actual CAS. A supplied
  local timestamp is checked. An archived replay only establishes a miss and returns an explicitly named archive proof summary, not a Sample/WorkerDraftReview object or authorization to submit a request. It never creates a new request or pass. At most 64 distinct prior full/excerpt hashes
  are supported. The final CAS must have returned the original Task to
  `ready`, no claim, checkpoint, handoff or prior recorded refusal.
  Prefer the same active claim for further genuine edits. If it is actually
  released to ready after a miss, append the already captured previous live
  preflight, claim, attempts, and optional final release to
  `historical.settledCycles` (omit the shared `source` and the next-step
  `candidate`). Assemble the in-process evidence from the existing private
  immutable artifact references; do not create a duplicate ledger or save
  raw article bytes again. Each archived cycle is checked at its own actual
  timestamps with the same owner/optimization/native/ready/CAS rules, and
  all previous runs and full/excerpt/source identities remain excluded.
  Missing historic proof or any prior started Git operation remains held.
- Keep the original immutable source bytes/blob, default-branch SHA and
  separately confirmed exact public full/excerpt identity. An old observed
  queue row may be historical only (for a previously independently authorized
  factual repair); its hash is never asserted to be current public content.
  For the new run the actual current source/public identity must still match,
  acquired again after the historical settled receipt. Recompute the exact archived public policy/marker and full/excerpt from the actual current HTTP 200 raw HTML and raw SHA. The caller must confirm the same exact target in the actual canonical sitemap/inventory, and explicitly retain the fresh response's X-Robots-Tag value (null only if actually absent). Existing known excluded routes, decoded robots/crawler noindex or none directives, missing header evidence, mismatched canonical/source or unknown extraction all fail closed. The current Git source bytes must independently match the observed blob, not just an old assertion. The narrow gate
  expects a complete typed current same-site owner snapshot below the normal
  cap, independently resolved source paths/identities, own Task only, no
  duplicate canonical/decoded aliases or conflicting ref/PR, and actual
  optimization permission from the actual full connector response, exact active registry site/repo/origin/target/article, null cooldown and no active optimization. The ordinary current preflight observations must be collected within 15 minutes before the new claim; later same-run attempts retain the existing lease, not a new read requirement. No extra scan, new database, auth or queue writer.
- Preflight first, before claiming. Only a genuine proposal may go through
  the existing ordinary revision-checked `seo_task_claim`. Acquire the exact
  current ready Task through the normal read and capture the new successful
  claim's full request/raw response and immediate actual receive time. It
  must be a distinct real run, same immutable Task, with no competing owner
  and normal unexpired lease. A fixture, claimed-at guess, stale snapshot,
  arbitrary actor or self-consistent fabricated claim is never authorization.
- Then call `runResumedDraftWorklist('sample', input, evidence)` with the
  normal complete final artifact/acceptance contract and exact new source
  blob/renderer proof, independently confirmed by the caller. Historical
  attempt hashes remain in the exact prior array. Use the returned single
  standard native request once within existing budget. The `record` input
  is bound to the actual new native envelope in private evidence; a pasted,
  cached, refused, unavailable or ad-hoc advisory value cannot pass. Normal
  provider identity, policy, thresholds, required renderer and all existing
  validation remain unchanged. If another substantial distinct edit is
  justified, append its actual failed native, record and same-run CAS proof
  to the live chain and continue with the next artifact; no repeat of a
  previous full or excerpt hash or current public body. Stop on uncertain
  operations; use the ordinary recorded ready transition when no new value
  remains. Do not create a duplicate task.
- `dispatch` is only a single same-task pending-release proposal, not a
  public pass/queue departure. It requires the exact new native pass and
  same current Task/artifact. For direct delivery the separate trusted
  `prepareResumedDirectReceipt` entry point preserves the existing server
  marker, write-ahead protocol and exact same-run Git/PR/check readbacks.
  See [the receipt contract](seo-direct-receipt-plan.md#explicit-same-task-resume-private-caller-only).
  No automatic publication or selection is activated by this code. Normal
  deployment/public readback and indexing rules remain separate.

The sibling `editorial-resume-smoke.ts` is entirely synthetic; its fake
responses/claims are for local regression only and must never be used as
runtime evidence. Real protected historical examples stay outside the
repository. Runtime use requires the existing authorized caller to supply
all the actual evidence above; otherwise this path remains unavailable.

## Unscored administrative registry-hold continuation

An ordinary singleton revision may have been claimed, then explicitly returned
to `ready` with the `editorial_scope_hold_ready` event because the exact
optimization context was an unregistered URL (only independently evidenced
factual/technical repairs allowed). When an independently authorized Planner
registers that exact URL, retain the old task and history; a new normal claim
can resume the **first** native assessment only. Do not create a replacement
Task, replay an old claim or reinterpret a refusal.

The local normal worklist accepts `normalAdministrativeHoldEvidence` only for
this one original claim/release pattern. Provide the actual old claim and
release connector request/rawResponse objects (`initialClaim`, `release`),
the retained original `oldScope` structured result, actual ready Task read
(`before`), newly resolved exact registered URL optimization context
(`registeredScope`) and successful new normal `claim`. For the last three
connector objects retain their actual `receivedAt` UTC at acquisition; the
ready read and registered scope must be within five minutes before the new
claim. Retain the actual distinct claim/release audit identifiers.
Do not invent a historical client receipt timestamp: old administrative CAS
uses the actual server event timestamps. Include the independently complete
old-run attempt journal (`priorAttemptsComplete:true, priorAttempts:[]`).
The ordinary `normalPriorAttempts` still covers any subsequent genuine
new-run attempts. The old run must have no actual native attempt, no Git
checkpoint/handoff, no refusal or other owner, and the new regular claim must
satisfy the exact registered target, current revision, active lease,
acceptance and all existing source/sample constraints. An arbitrary two-claim
history or missing evidence remains rejected. This is a local proof predicate,
not a new registration, claim, native call, permission or remote writer.
