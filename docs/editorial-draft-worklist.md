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
