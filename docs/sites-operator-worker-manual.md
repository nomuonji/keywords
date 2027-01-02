# Sites Operator SEO Worker Manual

> Canonical execution runbook. Always call `seo_agent_context(role=executor)` first. The live versioned policy and selected Sites Operator task take precedence over this document.


## Repository-batch release (owner decision 2026-12-10; v1.34.0)

**Immediate Clef check:** For substantive new or revised article bodies, after local full-body/source verification and before merge/handoff, use My Portal editorial_quality_check when available and safe. Send only representative non-sensitive publication-intended lead/middle/end excerpts including the changed reader-value/claim passages, up to four excerpts of 1800 characters each per call, never confidential drafts, personal data, private source records or credentials. Same valueRisk/claimRisk as public triage. Investigate indicated defects against actual full body and primary sources and correct in the same run; recheck materially revised excerpts at most once. Scores advisory, not automatic approval or rejection; record actual results or explicit unavailable reason in existing executionSummary, not a separate queue. If missing tool, unsafe input or free quota unavailable, perform full local checks, do not invent a pass or wait for daily triage. Existing public Clef scan is a backstop, not a release prerequisite. No new job, DB or paid fallback.

**Formal Clef preflight:** For a formal V3 result, the live `editorial_quality_check` supports optional singleton `receiptContext` for a current public article or a finalized, publication-authorized non-sensitive revision rendered for its exact intended public canonical URL; complete the repository's required CI/build for the revision first, use the normal deterministic extractor on the actual rendered article, and submit its complete normalized body directly only after machine-verifying the exact full-body and request SHA-256 match (never raw Markdown/MDX, manually transcribed or reconstructed text). For an eligible ordinary rendered Task, use `scripts/editorial-draft-worklist-cli.ts sample` with `requestPublicReceipt:true` and submit its returned signed-request arguments unchanged. The extracted V3 sample carries its `bodyExtractorVersion` (null only for an unversioned route); do not default an unknown version to null or hand-assemble a request when the selected route needs a version. Preserve the returned server-signed native receipt at that one assessment before further action; advisory-only scores are never formal, and if the formal receipt-enabled tool, valid rendered sample/hash or eligible input is unavailable, do not submit or re-send the same version; all existing free-budget, sensitive-input, ownership and refusal limits remain unchanged.

Default: group compatible eligible repairs for ONE managed repository into one bounded Task and one PR, against the actual current default-branch HEAD. Reuse the existing Task queue, direction, cooldown and claims. No new database, scheduler, credentials or paid resources. Do not wait for an artificial article count. Do not duplicate existing owned Tasks; an eligible old Task can be explicitly replanned/superseded with its evidence and IDs retained only after ownership is resolved. Never retry an uncertain or refused operation, overwrite an unresolved checkpoint, or race an active claim or central handoff.

Read and apply editorial-quality and, for technical changes, technical-seo-indexing-hygiene (approved current Skill, or corresponding available runbook); inspect site-specific rules. The implementing agent checks all changed full bodies, primary sources, reader value, overlap, schema, links, existing site checks, scope and exact Git readback. No separate positive editorial approval is normally required. Real prior adverse/dismissed reviews, unresolved facts, explicit site-specific human gates (including moteru-lab), and safety/authorization refusals still require actual resolution; never forge approval. Broad deletion/positioning/indexability changes still require the decided Site Direction.

Choose direct release only when the current runner is authorized, all necessary Git create/PR/merge/readback operations exist, the Task has no existing delivery handoff or unresolved checkpoint, and no conflicting active Task/PR is present. Select the lane before any write. Before `seo_task_claim`, choose direct versus central fallback from the actual runner's Git and validation capabilities (lack of a local build alone does not block central fallback). Use an authorized executor claim identity recognized by the live `seo_agent_context` contract (`seo_worker` canonical; documented `chatgpt_seo_worker` compatibility only where authorized), never a self-invented actor; if the actor or lane cannot be verified, do not claim, and never retry a real refusal under another actor or route. Claim the one repository-batch Task; for ordinary locally rendered prose repairs, keep `gitOperationCheckpoint:null` through drafting, build and formal Clef revisions until the actual pass (retain failed-attempt evidence; release a genuinely exhausted claim through its normal ready path without a checkpoint), then record/read back `started` immediately before the first Git object/ref write and `handoff_intent` only after verifying the exact commit, using the existing exact seo/<task-id> branch, actual parent, paths and full head SHA. The separately documented verified remote-draft lanes retain their existing pre-write checkpoint rules. For a fresh direct batch, generate each of the three updates with the existing [direct receipt builder](seo-direct-receipt-plan.md) rather than hand-typing the checkpoint marker: it supplies the exact `Direct-Repo-Batch: v1` line from `started` onward. Do not use it to retrofit an older or refused checkpoint. Prepare one verified commit; preserve current base, verify full diff/tree/blob and every Task criterion. No force pushes, direct main pushes or retry after a refusal.

For the initial **unsubmitted, already-built single-article direct draft** with an expired original claim and unchanged main/head, only an actively assigned Worker ready to continue may select and retain a fresh unique run ID, then dispatch the existing `seo-delivery-controller` on main with `task_id`, `draft_reclaim_pr_number`, `draft_reclaim_expected_revision`, and `draft_reclaim_run_id`. This is an exact one-time claim recovery, not a delivery or scoring run. Wait for the result, then read the same Task through `seo_task_get`: its revision must advance exactly once, claim actor and run must equal the assigned Worker's actor and chosen run, the saved intent must have the identical Task branch/base/head/path and that run, and no delivery may have started. Only then continue the original direct-draft work, using the usual same-run claim/heartbeat and normal CI, exact native review evidence and release steps. Only a fresh genuinely unsubmitted version may be scored; preserve all prior raw results. Unknown or conflicting readback, refusal, changed scope, or worker no longer available means stop rather than dispatch another run. Never schedule recovery claims or change actor, branch, content version, or lane to bypass a hold. Scored misses, mixed drafts and absent original claims are not eligible for this initial recovery path.

For stable existing content using an already working schema/renderer and known hosting build, source/schema/target checks plus the actual hosting build and live verification may suffice. Run meaningful available checks once for the combined change. For changed executable/build/schema/template code, substantial new surfaces or uncertain runtime behavior, validate the combined build/render before merge; central CI remains the fallback if the runner cannot perform necessary validation. Never label a known failure or an unavailable essential check as passed. Keep the last good deployed version and a precise rollback. Do not use direct delivery to evade an actual failed build, required site-specific approval or safety refusal.

Direct lane: create only the task-bound branch from the verified commit, create one PR and re-read exact PR HEAD, actual default branch, complete diff, review/objection state and mergeability immediately before merge. Stop/reconcile if main or scope changed. Use expected head SHA, clean squash/merge title/message without [CF-Pages-Skip]; no rebase preserving skip markers. Observe GitHub merged=true, real merge_commit_sha, current default-branch ancestry and exact changed file contents. Only then atomically save status=completed, resultCommitSha, deliveryHandoff.state=merged (exact original base/head/branch, PR number and canonical github.com PR URL, handedOffAt, empty lastError, validationSummary beginning Direct-Repo-Batch: v1 followed by newline), checkpoint.phase=handed_off matching the same-run intent and appendHistory event direct_repository_batch_merged. Read back. This receipt records observed evidence, not a server-side GitHub attestation. Leave deploymentVerification pending until the actual hosting result and live HTTP/body/canonical/acceptance are verified. Do not manufacture a merge or reuse an old approval. If interrupted, diagnose read-only, preserve the actual Git/Task state, and use an authorized recovery resolution rather than repeat an uncertain write. No push_pending or dispatch on this direct lane.

**Same-run unmerged draft revision (owner decision 2027-01-01; exact initial Whisky EN record scope).** For one ordinary `wiki-whisky-media-en` revised bottle/distillery JSON record in its exact existing canonical URL, with a private repository, verified Cloudflare `seo/*` preview exclusion and actual skipped old-head deployment, a genuine fresh signed below-threshold V3 result may justify a new notes-only draft in the same active original Task/claim. This is not a retry of an uncertain/refused operation, a new release route or permission to reopen terminal work. Verify the original open, unmerged same-repo **Draft** PR and its sole all-state PR identity, exact old task branch/ref and unchanged original main/base, complete current Task/PR ownership and path disjoint preflight (no other owner, active operation, refusal, lease, or unresolved overlapping delivery), no reviews/threads, existing no-delivery and no refusal/unknown history. Preserve the actual normal exact-head CI run/jobs, single expected page artifact and ZIP digest, raw run jobs exact run_id/head_sha/run_attempt, any nonempty run.pull_requests exact same PR/base/head, artifact-name merge commit with actual ordered original base and old head parents, old rendered HTML/normal extractor hashes, actual signed singleton request/response and same-lease score timing in the existing private raw evidence; verify a genuine uncached miss, not a pass, denial, missing or uncertain result. No individual credit, sensitive input or same-version replay. Use the actual new source evidence to decide whether it genuinely improves the reader's answer, not to chase the score; keep every other record/price/stock/label/ID/source and shared output unchanged. If not, stop.

Only after those facts are established, the original durable started/intent for the exact same active claim/base/path covers preparing **unreferenced** Git objects for a new sole-parent child of the old draft head. Do not create/update a ref, new PR or delivery before the following single revision CAS. Verify the new unreferenced Git commit and source blobs, old→new one-child non-divergent delta and original base→new complete same modified record path, actual old PR/ref and base again. Use the private `prepareDirectDraftRevision` builder and one existing `seo_task_update` with the transient `directDraftRevision` evidence and same-run `handoff_intent` new head (no status/delivery/ownership patch). The server authenticates the native result/render and validates the typed actual-Worker readbacks in the existing observation trust model, not server GitHub attestation. It generates the reserved `direct_draft_revision_intent` event itself, retaining the previous checkpoint, receipt id/body/provider hashes and raw immutable GH locator; it does not persist the raw body or proof. Reject repeated run/artifact ID, ZIP/HTML digest, or any prior source blob returning as a new source; require continuity with the prior child source. Read back the exact new intent before any ref write. Require the actual old head still exactly on the same draft ref/PR and main unchanged, then update **only** that ref with `github_update_ref(expected_sha=oldHead, sha=newHead, force=false)`; no force push, no new PR, no missing/already-new ref adoption. Re-read exact same PR/new ref and current base; on denial, uncertain update, drift, expired lease, unknown owner or any missing evidence stop for authorized read-only recovery.

Re-run the existing ordinary audit/build/artifact on the same draft PR. Extract the actual new non-sensitive V3 using the normal current helper; use `directDraftRevisionSample` only with independently complete prior hashes (public observation, same-run/history and private stash) and actual latest PR/ref/artifact readback. Reject repeated full/excerpt/provider input before calling the scorer. Check a genuinely new substantive revision once within free budget; 402/429, cache/uncertain, missing raw or no new value stops. Keep the signed raw unmodified in the existing private stash before any further action. Repeat this narrow same-claim revision only for a verified fresh actual miss. Before merging, `validateDirectDraftCompletion` must verify the latest exact source blob, new actual build/artifact and authentic native pass (`valueRisk` ≤ 0.15), not just a checked flag. Use the same normal direct merge checks on the original PR/current saved head. After actual merge, the private `prepareDirectDraftRevisionCompletion` requires the same pass evidence with the observed real merged PR; the server repeats the latest build/source/native proof as transient `directDraftCompletion`. Retain raw evidence in the existing private stash, not in the Task; the ordinary publication verification and writer remain unchanged. No separate Task, DB, scheduler, credential, central handoff, or authorization for a different article/path/site. Other repositories/preview arrangements and non-notes/shared-file changes are not admitted by this initial observed scope.

**Retirement of a definitively failed, unpublished revised direct draft:** If no genuine improvement remains in this notes-only scope, use the ordinary same-claim `status:'proposed'` and `editorial_review_unmet` CAS to release the claim without changing the checkpoint. Preserve each authentic prior result and the final distinct miss in the existing private stash. A Manager may close only this exact own draft PR, after current full scope/ownership and existing `validateDirectDraftRetirement(task, proof, now, true)` pre-close checks pass. Require no active claim, no delivery/refusal/review, exact prior reserved revision history, actual unchanged main and draft ref, and the current normal artifact/source/uncached signed final miss. Read back the actual closed-unmerged same PR (a synthetic test-merge SHA may remain), all-state PR, source, ref and main. Submit only `seo_task_update({id,expectedRevision,status:'superseded',directDraftRetirement:proof})`, with fresh exact evidence. The server generates one reserved retirement history event; no raw proof, new database or delivery is written. Read back unchanged checkpoint/handoff/identity and terminal Task. If a check, close or CAS is uncertain, stop with the old scope held. The branch and raw evidence remain, the old Task cannot be restarted; the ordinary Planner may independently assess a genuinely changed scope from current main using the complete ownership snapshot and all prior hashes, never replay the abandoned draft or count a pass.

**Offline argument builder for new direct batches:** `npx --no-install tsx scripts/seo-direct-receipt-plan.mjs < private-input.json` prints an unsigned `seo_task_update` argument preview; it performs no network I/O. Use private local material, not commits or chat for claim IDs. See [the input and evidence checklist](seo-direct-receipt-plan.md). Never use it on a Task already started elsewhere, a denied/uncertain write, expired claim, or a central handoff. Preserve the three mandatory writes and readbacks; no extra GET is needed for construction.

Fallback: if direct execution capability/validation is unavailable BEFORE a Git write, use the existing prepared-commit or verified-branch central Actions transport below. It remains useful for actual builds and older in-flight Tasks; it is not a mandatory second release route for a successful direct batch. Keep the old handoff invariants, claim and refusal history. Existing pr_open Tasks already held by central delivery must drain or be explicitly reconciled; do not silently switch them to direct mode. Central build keeps exact SHA and target verification for this fallback. Manager prioritizes release and repair over queue growth and does not require a positive approval receipt for every Task. Publication and Search effect remain separate.

**Confirmed dirty central PR correction.** A centrally owned, exact previously reconciled prepared PR can be released to ci_failed only by the controller after a fresh matching open/unmerged PR read, GitHub mergeable=false/dirty, exact branch, active registry and no unresolved/refused checkpoint. Its delivery_failed history contains a structured Corrective-Main-Merge: v1 receipt. This is not an authorization to retry a safety refusal, switch transport or create a different PR. After a new ordinary corrective claim, read the full prior review, current main, original PR and branch. Resolve the actual review objections, preserve other current-main content, run Clef on changed prose and required source/build checks. Record the same three-phase prepared checkpoint with detail beginning Corrective-Main-Merge: v1 followed by a newline, baseSha=exact old PR HEAD and paths=complete net source delta against actual current main, limited to a subset of the original PR's complete modified-file scope recorded by the controller. Prepare a commit with exactly two ordered parents (old PR HEAD, actual current main), tree equal to actual current main plus only the validated scoped modifications. Preserve the existing PR number and URL in the handoff; validationSummary starts Action-Ref-Handoff: v1 newline Corrective-Main-Merge: v1 newline. No direct ref write. Central verifies the release receipt, claim, exact ordered parents, actual main, complete bounded modified-file net diff, scope, old PR/ref and non-force fast-forward, then builds exact current-main candidate and applies the unchanged editorial gate. A prior adverse review still requires genuine fresh exact-head/base resolution; the implementing Worker must not submit a positive review. If actual main changed or any evidence is uncertain, stop and reconcile without replay. This exception is only for the recorded dirty PR release, not a general merge-parent transport.

**Compatibility:** the following older central transport steps apply only to the fallback and previously handed-off Tasks. The current repository-batch release section supersedes conflicting old central-only or routine independent-review instructions.

## Same-task editorial execution (owner decision 2026-12-13; v1.34.5)

The logical unit of work is the verified publication, not the handoff. A temporary claim only serializes Git mutations; central Actions may release that lock without ending the agent's responsibility for the same Task.

1. Before creating Git objects, inspect the exact repository build entrypoint and all source-level validators. Run the native dependency-free validator on the final changed source in an isolated checkout when possible. For a tool-only runner, inspect the complete validator contract and check each condition against the final draft, recording any unexecuted check. Do not confuse a JSON parse or Clef with a site-specific publication gate. Fix all known source defects before Git writes. Example: Manner's `auditArticle` checks each evidence claim >=35 chars and context >=50 chars as well as URLs/types/dates; a valid JSON document alone can fail.
2. Use the authorized existing direct or central lane. After dispatch read the exact Task, and observe its existing CI/PR/merge and production result in the current run as budget allows; no new workflow, extra build or parallel writer.
3. If the same Task returns `ci_failed` with a concrete ordinary implementation defect, use the existing corrective claim and same PR/branch contract before choosing new scope. Recheck the actual validator and changed source. Preserve refusal, adverse review, human gates and uncertain checkpoints. Do not repeat an unchanged failed operation.
4. On merge observe production HTTP/body/canonical/acceptance in the existing verifier. A merged Task with pending publication is not a finished editorial cycle. If execution must end, store exact Task ID, phase, PR/head, reason and next read in the existing Task or parent continuation record. The next run reads this exact Task first; documented genuine external blockers may permit other independent work. Never hold a stale mutation lease merely to simulate ownership. No new database, scheduler or paid fallback.

## Durable Git operation checkpoints (2026-10-18)

For each newly claimed Task, three durable `seo_task_update` phases are required, with
`gitOperationCheckpointRequired=true` in the claimed record (not a `seo_task_update` argument), and `seo_task_get` readback after each write:

1. BEFORE touching Git: `gitOperationCheckpoint={phase:'started',runId,transport,branch,baseSha,headSha:null,paths,detail,updatedAt}`. Select transport before claim. `branch` must equal `seo/<task-id>`; `baseSha` is the observed Git HEAD; `paths` are exact changed source paths.
2. AFTER validating Git commit/tree/blob and actual changed files: save matching `phase:'handoff_intent'` with verified full `headSha`. In the current schema, omit `transport` for this ordinary transition: the server inherits the exact mode saved in the active same-run `started` checkpoint; branch, base, paths and run still must match. If an older tool catalog still requires the field, copy the stored mode verbatim (not the mode inferred from Git objects). All other phases and the explicit direct-draft revision still require it. A contradictory explicit mode is rejected. If the tool refuses, stop; do not try a different writer or handoff.
3. Atomically save `gitOperationCheckpoint.phase='handed_off'` and `deliveryHandoff.state='push_pending'` in the SAME call, with matching SHA/ref. Central Actions independently validates these and the Git diff before publishing any ref/PR/merge.

Keep the active `claimRunId` and current `expectedRevision` at each phase.
Lease expiry still permits claim recovery. An unresolved started/handoff_intent checkpoint returns
`recoveryRequired=true`: the new Worker may inspect records and Git READ-ONLY, but may NOT
overwrite this intent or repeat an uncertain/refused Git write/handoff. If confirmation
of an actual safety refusal can be recorded independently, cancel the Task; if that
recording is also refused, report without rerouting. Other Tasks remain executable.
Legacy in-progress Tasks remain compatible; no past refusal becomes authorized
merely because it is absent from history. Scheduled tasks must not be modified.

## Single-operator interrupted prepared-start retirement (owner decision 2026-12-12)

One authorized agent owns planning, implementation, editorial checks, delivery observation, recovery and evaluation end to end. Planner and Worker are responsibilities, not a requirement for separate agents. No routine Manager handoff or independent positive approval. Existing claims and central mechanical delivery still prevent concurrent writes. Never replay uncertain or refused actions, change old run IDs or erase checkpoints.

Use the existing evidence command for an exact Task, or append `--retire` for narrow administrative retirement:

`npx tsx scripts/seo-interrupted-recovery.ts <exact-task-id> [--retire]`

Eligibility: active matching nonrestricted registry/repo, expired prepared/started checkpoint, no saved head, original exact claim in history, only known ordinary history, no refusal, empty handoff, no task ref or all-state PR, unchanged target blobs between original base and current main, exact revision and Git/site recheck. Ambiguous/incomplete reads and 403/404 fail closed. The historical `git_operation_started` spelling is recognized only for the exact prepared preflight record format with matching original claim actor, base prefix, ordering and timestamps; every other unknown event remains blocked. No separate Manager approval. The command uses the existing revision-checked `superseded` transition, preserves checkpoint and handoff, and reads back the receipt. Do not retry an unsuccessful write or mark the abandoned work completed. After successful retirement, the same agent may assess the current source and plan a fresh bounded Task only if independently eligible under ordinary intake/dedupe/cooldown/quality rules. No automatic duplicate or successor creation. Actual refusals, unresolved adverse reviews, explicit human gates, remote refs/PRs, changed paths and uncertain operations are not cleared by the default rule. Explicit `--retire-description-drift` permits only the historical Yohaku time/budget-only prepared-start scope (maximum two posts), with every other guard unchanged: fully read and verify both Git blob hashes, require one plain description line as the sole byte change, preserve erroneous time/budget metadata and every other byte, record both blobs in the retirement receipt. Never attach an old commit or replay; independently replan from current main. The explicit `--retire-stale-source` option handles a superseded source version for an ordinary single Markdown/MDX article: the current expired claim must match the original checkpoint run and claim actor, original base must be a verified ancestor of actual current main, and both changed file contents must be verified against their Git blob hashes. All other ordinary prepared-start constraints still apply (no recorded head/intent/handoff, ref, PR, actual refusal, unclassified history or active ownership). The old attempt alone is retired, with both blob hashes recorded. Reassess the actual current article, cooldown, open work and source evidence independently before creating a successor; never copy the abandoned patch or mark completion. All other changed paths remain blocked. The default retirement also requires the current claim run to match the original checkpoint run. The explicit `--retire-empty-verified-branch` option is limited to the observed ordinary legacy single Markdown/MDX verified-branch start with the original expired claim, exact recorded pre-claim cooldown/reopening and start history, unchanged target blob, exact task ref still at its original base, no all-state PR and proven forward default-branch ancestry. Re-read the exact state/ref, retire only the old attempt by CAS, retain the empty branch and immutable checkpoint. No replay, ref deletion, approval or automatic successor; independently assess the current article before a fresh task. Nonempty branches, other histories, adverse evidence and inactive/restricted sites remain blocked. Explicit `--retire-abandoned-prepared-intent` is only for the observed four-event ordinary single Markdown/MDX article history (ready, original claim, start, verified exact-head intent) with matching original expired claim and timestamps, no handoff/ref/all-state PR, active site, verified sole-parent single-modified-file candidate and forward current main ancestry, proven divergent candidate, and three distinct full verified blob contents at original base/current main/prepared head. Terminal CAS only: preserve intent and candidate, no Git write, replay, merge or automatic successor; do not claim the article defect was fixed. Any later reclaim, error/refusal/review, remote effect, inconsistent or incomplete evidence remains blocked. The same explicit mode additionally supports the legacy Job World collection (`nomuonji/job-world`, `wiki-job-world`, one `src/data/jobs/<category>.json` path) with the exact scheduled_chatgpt_seo_manager/chatgpt_seo_worker four-event history. All existing guards remain. The three verified JSON objects must have only industry/jobs, matching industry, unique slugs; original and prepared must preserve every record and ordering except one changed record, and the current record for that slug must differ from both. Record its slug in the terminal receipt. No general JSON, schema, generated output, multiple record or arbitrary repository exception.

Explicit `--retire-invalid-legacy-delivery` is a separate terminal-only route for the recorded legacy build.mjs placeholder defect. It requires no durable checkpoint, an expired exact legacy claim, only ordinary claim history, the known unfinished placeholder note, exact remote task head, no all-state PR, diverged ancestry, and verified full blob bytes proving the branch build.mjs is exactly DUMMY_FOR_SIZE while original and current main contain non-placeholder build source. Refusal/review/active ownership, any other history, any PR or unknown evidence fail closed. Only a CAS superseded transition is allowed; preserve the original ref and receipts, no Git writes, replay, re-label or automatic successor.

Explicit `--retire-invalid-self-base` is a terminal-only disposition for the observed Manner legacy verified-branch corrective handoff: exact recorded base=head, original recorded invalid-provenance failure and exact eight-event history, original corrective claim expired, exact matching ref, no PR in any state, two commits diverged from current main and only one JSON article changed, three distinct full verified JSON blobs with matching slug. Retain the old branch, failure and checkpoint; no replay, merge, ref change, relabel or completion. Reject every other history, actual refusal, active claim, inconsistent or incomplete evidence. Reconsider the current article separately under ordinary eligibility.

No new scheduled job, database, permission, approval queue or credential.

## Central CI and event handoff (2026-10-16)

After source and acceptance readback, save the existing `seo_task_update` `push_pending` checkpoint once and stop. The Sites Operator backend sends an opaque Task-ID wakeup after the durable save. A failed or missing event credential does not undo the Task; the existing 30-minute central cron retries. Workers do not dispatch Actions, create PRs or merge.

The Task rationale/evidence defines the substantive change. Optional `acceptanceChecks` provide targeted text/link assertions but are **not** a prerequisite for Task delivery. The central controller checks out the exact commit SHA, runs an approved Astro/Docusaurus/Next build, and checks generated target HTML/canonical before merge; it applies optional assertions when explicitly present. A failed or unavailable build remains unmerged for a bounded correction; do not relabel it success. Public deployment and the Optimization Event window are later, separate checks.

## Validation stage ownership — mandatory for every Worker run (2026-10-17)

**Do not require a Worker-local build.** Worker source review and central exact-SHA CI are separate stages. A ready Task must not be skipped solely because the Worker runner lacks `npm`, installed dependencies, a local build, a rendered page, DNS/network access for cloning/installing dependencies, or access to the live production URL. Do not invent a local-build preflight gate.

1. **Worker, before `push_pending`:** inspect current GitHub source and Task history; check facts against task-required primary sources, remove unsupported claims, inspect the **entire changed source/body**, frontmatter/config, source canonical/link intent, target-file scope, and Git commit/tree/blob readback. Run any meaningful available targeted static checks, but do not run local build just to satisfy a made-up requirement. Fix actual source defects rather than passing them through.
2. **Central GitHub Actions, before merge:** install dependencies and perform the approved Astro/Docusaurus/Next build, target generated HTML/route/canonical verification, configured text/link assertions and exact SHA/mergeability checks. Central CI failure prevents merge and can return the Task for a **genuine** corrective Worker pass; do not report the failed check as passed.
3. **Post-merge:** check actual production deployment, live HTML/canonical and subsequent Search observations separately. Unpublished or unverified deployment is `pending`, not completed publication.
4. **Interpret Task wording by stage:** historical Task rationale/evidence may say "Worker build", "MDX/build", "mobile/desktop render", "published HTML" or "public canonical check". Preserve the *substantive acceptance requirement*, but assign generated build/render checks to central CI and public checks to the post-merge lane. Such text is **not** an instruction for Worker to install npm, fetch production or prove rendered HTML before claiming or saving `push_pending`. Distinguish `source verified`, `central CI pending`, and `production pending` in `validationSummary`/history.
5. **Real blocker exception:** if a Task requires evidence not verifiable from its sources/current code and **not covered by configured central CI or post-merge verification** (such as manual interaction essential to an unsupported platform), report exactly that missing coverage and keep the unclaimed Task ready. Do not call every inaccessible rendered page a blocker: the central approved profile exists specifically to test those pages. If one Task truly cannot be validated, check other eligible Tasks. Do not relax factual verification, safety denials, source quality, Task scope, or the Git transport/readback gate.

## Editorial recovery acceptance contract (2026-10-13)

When a selected existing-page recovery or new editorial Task includes an `indexation_content_quality` audit:

- Read the Manager's **specific** existing-body deficit, user question, observed competitor/source evidence, known technical/indexation state and full acceptance criteria; check current HEAD to avoid redoing a completed change.
- Rewrite the **same canonical page** into content that actually answers the missing question. Verify material claims using the given primary/official sources, make comparisons and decision aids usable, and preserve site-specific editorial tone. Adding words, headings or keywords alone does not constitute an improvement.
- Re-read the **complete changed article source/body** after implementation, not just the patch. Verify every source-checkable article criterion, including source metadata/canonical and links. Central Actions validates the generated page/build/canonical before merge, and actual production is checked after merge. If a source-level item is unmet, revise within this Task (usually at most two bounded passes); record pending downstream checks accurately instead of treating them as a Worker blocker or pretending they passed.
- A Google Search result is not required before handoff: there is no way to guarantee that Google will index the update. Do not call Google URL Inspection or create another scheduler. Persist branch/validation handoff as before; publication outcome and next recrawl observation belong to the Manager's post-release loop.
- For technical-only tasks (e.g. robots/noindex/404), repair the verified technical defect rather than inventing an editorial rewrite. If competitor body retrieval is unavailable, do not fabricate it.

This adds **a quality acceptance obligation**, not a new Worker policy-planning role, another Task database or a change to the centralized `seo/*` delivery contract.

## Runtime and article-registry safety boundary (2026-10-14)

- **Source and metadata are distinct.** SEO Task implementation changes the GitHub repository's canonical data/pages; `site_article_list/get` reads Sites Operator article registry metadata. `site_article_save` and registry bulk-save are NOT editing tools for source pages. **An SEO Worker must not call them.** Do not register a missing article as a prerequisite for implementation. Record the missing article mapping in Task history for later independently authorized review by Planner/human; this tracking gap must not silently transform implementation into audit-only work.
- **Check actual tool capability in this run before claim.** Prefer `create_blob`, `create_tree`, `create_commit` plus raw commit/tree/blob readback. Any authorized SEO Worker may select the narrowly authorized `create_branch` + `push_files` fallback with full Git/source readback and exact task-bound branch, as detailed in §5. If neither complete route is actually callable, the Worker **must not claim** a Task; report the capability gap. Never switch methods after a safety/authorization refusal, force-update a ref, push main, create a PR, merge, or use an article registry write as a source edit.
For a **new** authorized Task, the prepared Git-object lane may construct a tree for a bounded batch of complete UTF-8 text replacements in one `create_tree` call, without changing the claim, write-ahead checkpoint, readback, ref or release rules. Select this at the original preflight, never after a failure or refusal. See the [inline-tree verification procedure](grok-seo-worker-git-object-remediation.md#one-tree-for-multiple-verified-text-files).

### Git-object readback: supported ChatGPT GitHub connector route (verified 2026-10-15)

The required commit/tree/blob readback **is available** through the GitHub connector even when no tool literally named `get_tree` or `get_git_commit` is advertised. **Do not mark preflight unavailable based solely on dedicated tool-name discovery or the limited normalized fields of `fetch_commit`.** Inspect the existing read-only `GitHub.fetch` tool, which accepts approved `api.github.com` Git data endpoints.

In a ChatGPT runner with the currently verified connector, use read-only requests (substitute the selected repo and an existing SHA):

1. **Commit and single parent:** `GitHub.fetch({url:"https://api.github.com/repos/OWNER/REPO/git/commits/COMMIT_SHA"})`. Parse returned JSON content. Verify `sha`, `tree.sha`, and `parents.length===1` with `parents[0].sha===baseSha`. This is Git's *Git commit object* endpoint, not the ordinary normalized `fetch_commit` payload.
2. **Tree:** `GitHub.fetch({url:"https://api.github.com/repos/OWNER/REPO/git/trees/TREE_SHA?recursive=1"})`. Parse returned JSON content; compare `sha` with the commit's `tree.sha`, require `truncated!==true` for a complete scope check, inspect changed paths/types/modes/blob SHAs.
3. **Blob content:** `GitHub.fetch_blob({repository_full_name:"OWNER/REPO",blob_sha:"BLOB_SHA"})` (or the approved read-only Git blob URL). The connector normally returns the decoded **file contents**, rather than a `sha` field. Compare the blob SHA to the corresponding tree entry and read back the actual content for scoped acceptance checks. Do not mistake absence of a redundant blob-SHA field for an unavailable readback function.
4. **Pre-claim probe:** demonstrate read-only access with an existing repository HEAD commit, its tree and one existing source blob **in the actual runner**. Discover the Git-object creation tools (`create_blob`, `create_tree`, `create_commit`) first; if they are not exposed, discover the branch tools (`create_branch`, `push_files`) and the same readback operations. Select one complete transport before claiming. A dry-run probe does not write a test commit. After implementing, perform the same readbacks against the newly created unreferenced objects before `push_pending`.

As of 2026-10-15, the connector was **actually read-tested** against `nomuonji/bungu-blog` main commit `274e9120e90bfc60512319003a989930fe42f22c` (Git commit parent and tree) and `nomuonji/book-discovery` commit `05300dc7f010d141b686525a33ced2a6c681d61f` (commit, complete recursive tree and source blobs). These are *read-only capability checks*, **not** permission to replay either previously refused Task or to attach any unreferenced commit to a branch.

If `GitHub.fetch` or Git-object readback is truly denied/unavailable in a different runner, record the specific failing read-only tool, endpoint family and response. Stop **before claim** if neither complete transport has its required readback. Do not repeat denied mutations through another route, disable schedules, or falsely report a successful handoff.

- **Safety denials are final for that operation and content.** When any action receives an OpenAI/tool/authorization safety refusal, stop without retrying the refused content through GitHub or another route, even if that route is ordinarily legitimate. Read-only verification is allowed. Where independently permitted, record the failure and cancel/quarantine the rejected SEO Task so an expired lease does not trigger a different Worker to repeat it. Otherwise report the blocker without trying another write. The documented 2026-10-14 drone-pilot Task `21531a6b-6f80-4801-ae3a-6b4c671cc13d` was cancelled after a `site_article_save` denial in the ChatGPT scheduled run; do not reopen or recreate that refused action without separate authorization and safety resolution.
- **Refusal incident ledger (2026-10-16).** Distinguish (1) missing/unexposed tools (`preflight_git_objects_unavailable`), (2) ordinary CI/delivery errors (`delivery_failed` / `delivery_controller_error`), and (3) an **actual tool-level safety or authorization refusal**. Only (3) becomes the typed `safety_write_rejected_task_cancelled` event. Where independently allowed, persist `status=cancelled` and append exactly one structured history event with the refused *tool/action*, reported timestamp, original refusal code/reason **or UNKNOWN**, affected repository/task/commit, provenance, and review requirement. Preserve GitHub objects and prior validation receipts without attaching refs or making PRs. A history-write refusal must not be worked around via another transport; report it for independently authorized incident migration. The site Manager and central Actions exclude cancelled Tasks; the Sites Operator create/claim gates prohibit replay of the same denied task/dedupe key. Do not use hard-coded task-ID deny lists or treat a text comment/log (including `No safety refusal`) as evidence of clearance. A new independently permissible scope requires its own authorization and evidence, never a cloned retry of the refused content.
- **2026-10-15 Book Discovery incident disposition (migrated 2026-10-16).** `seo-book-night-circus-canonical-slug-20261015` and `seo-book-swanns-way-seven-parts-editions-20261015`: prior ChatGPT runs reported `seo_task_update` safety refusals while saving `push_pending`; precise refusal reason is UNKNOWN. Both tasks now carry `safety_write_rejected_task_cancelled` history and status `cancelled`. The previously prepared commit SHA and validation receipts remain for read-only audit; neither prepared commit has been delivered by central Actions. Do not infer authorization from later successful metadata writes.

## 1. Worker responsibility

The Worker implements and validates one real repository-batch Task. Use direct PR/merge when the current authorized runner can complete the required validation and record the exact receipt; otherwise preselect the central fallback before writing Git. Existing central ownership is preserved. Routine positive independent review is not required for either lane, regardless of Task creation date. An old note saying review pending is not an approval requirement by itself. Preserve genuine objections, explicit site-specific approval, actual safety/authorization refusals and exact checkpoint integrity.

**Unrelated main drift exception (central Actions only).** After a verified task-bound branch fallback, the central controller may continue if main has advanced exclusively through at most ten commits affecting only disjoint `sns-bot/*_state.json` files. It independently verifies GitHub's base/compare result, the Worker diff, branch HEAD and PR mergeability before merging. Any source/config overlap, divergent ancestry, unknown change, or safety/authorization refusal remains blocked. The Worker must still branch from the exact current main during its own claim; this exception never authorizes it to rebase, force-push or replay rejected content.

| Responsibility | Direct repository batch | Central fallback |
| --- | --- | --- |
| Claim, source/primary evidence, meaningful checks, scope and Git readback | Worker | Worker |
| Required combined build/render | Worker | Central Actions |
| Task-bound ref, PR, merge | Worker, with verified exact-head receipt | Central Actions after handoff |
| Record actual main result and completed | Worker with readback | Central Actions |
| Verify live production and acceptance | Worker or existing verifier | Existing verifier |

No GitHub Issue is required. Do not mark an essential check passed when unavailable. Do not switch a centrally owned or uncertain/refused operation to a different route without authorized reconciliation.

## 2. Two independent states

### Implementation status

- `ready`: validated work waiting for an executor.
- `in_progress`: claimed and being implemented.
- `completed`: **the requested implementation is verified on main** and `resultCommitSha` is recorded.
- `superseded` / `cancelled`: no implementation should continue.
- Legacy `proposed` / `issued` remain readable for compatibility.

`completed` does **not** mean “production verified.”

### Deployment verification

Every task also has:

`deploymentVerification.status = pending | verified | failed | not_required`

- `pending`: production has not been positively checked yet. This remains normal after the Worker hands off an implementation branch and after a later default-branch merge until production is positively observed.
- `verified`: someone checked the production URL and confirmed the intended result. Record `checkedAt`; record `deployedCommitSha` when it is available.
- `failed`: an actual production/deployment check found a failure or stale/unpublished result. Record a concise diagnostic in `detail`.
- `not_required`: the task has no public deployment requirement.

A completed task may therefore be `completed + pending` or `completed + failed`. That is intentional.

## 3. Start and claim

A Worker execution is an **ephemeral run**, not a durable identity. A later scheduled session is not "the same Worker" and does not need an explicit handoff from a prior session.

1. Call `seo_agent_context(role=executor)` and read the minimal `executionGate` (the macro investment policy is deliberately excluded). The current Macro Policy is enforced by `seo_task_claim`; do not infer a freeze or new investment permission from an old hard-coded incident category. Claim only a real assigned task. The Worker does not allocate portfolio resources. A task already in `in_progress` (including a valid same-run claim refresh or lease-safe reclaim) and a task in `push_pending` / `branch_ready` / `pr_open` continue through their existing execution and delivery paths; this is not a hard emergency stop.
2. List `in_progress` work before new `ready` work. Read both `executionClaim` and `deliveryHandoff`.
   - `deliveryHandoff.state = push_pending`: for post-cutover prepared handoffs, the central Action owns the commit/ref reconciliation, even if the branch is already visible. Do not reclaim or promote it merely because the remote ref is absent or awaiting the next Actions run. For a legacy pre-cutover direct-push checkpoint, use the prior exact-HEAD recovery contract without replaying rejected changes.
   - `deliveryHandoff.state = branch_ready | pr_open`: external delivery is active; do **not** reclaim merely to create/merge a PR.
   - `deliveryHandoff.state = ci_failed`: reclaim only for real implementation/CI correction. For a prepared-ref Task, create one corrective Git commit whose sole parent is the **current exact task branch HEAD**, then save a fresh `push_pending` checkpoint for the Action; do not force-update the branch.
   - otherwise, `executionClaim = null` or expired: implementation work is reclaimable only if still valid, not cancelled/superseded, and no past safety or authorization denial prohibits the action. An expired lease by itself is never permission to retry rejected content.
   - unexpired claim: another execution may still be active; do not seize it.
3. For reclaimable work, inspect the current GitHub default branch, implementation branch, Task history/handoff and acceptance scope. Continue from the furthest verified artifact instead of starting over.
4. If no valid stale work should be resumed, inspect candidate `ready` tasks before claiming. For an article-linked Task, read `optimization_context` first. If `changeAllowed=false` because an implemented experiment is still in cooldown/evaluation, skip that Task without claiming it and select another executable ready Task. Report the exact `cooldownUntil` once; the Manager owns moving an unclaimed `ready` Task to `proposed` with one `cooldown_deferred` event and restoring it only after the due evaluation and current HEAD/PR checks. The Worker must not repeatedly append identical environment/cooldown preflight histories or claim the deferred Task.
5. Before claiming, verify this runner exposes a **complete A transport** (Git-object writers plus readback) or, only when A's writers are absent, a **complete B transport** (`create_branch`, `push_files`, commit/tree/branch/source readback). Select by capability, never model/actor. If neither is usable or any action was safety/authorization-denied, do not claim. Enter execution with `seo_task_claim(id, expectedRevision)` only after the selected Task is currently executable. The response contains an ephemeral `executionClaim.runId`; keep it only for this run.
6. Pass that value as `claimRunId` on every `seo_task_update` while the task remains `in_progress`. Long-running phases should call `seo_task_heartbeat` before the lease can expire. Successful in-progress updates also refresh the lease.
7. Completion/cancellation/supersession clears the claim automatically.

The claim exists only to prevent overlapping executions. It must never be interpreted as a person, account or persistent agent identity. Revision conflicts require a fresh read and reconciliation; never blindly retry.

## 4. Implement and validate

Implement only the documented scope. Preserve URL/canonical/internal-link/redirect requirements unless the task explicitly changes them. Verify factual claims against the sources required by the task.

Validate the **change itself** using the repository's available mechanisms:

- targeted tests/typechecks/builds where available;
- configured GitHub checks/CI;
- diff review against acceptance criteria;
- generated route/content checks when relevant.

Never claim a check ran when it did not.

### Autonomous validation fallback (2026-10-15)

- Missing Worker-local `npm install`, build tooling, generated HTML, or production URL access is **never a stop by itself** on a supported central-CI site. Verify source/diff, facts, available static invariants and Git readback. Categorize all acceptance items by stage; `central CI pending` does not mean `Worker blocked`.
- For approved Astro/Docusaurus/Next central CI profiles, generated output/build/canonical checks are intentionally **deferred to the central pre-merge Action**, not a missing pre-handoff Worker receipt. If source changes and source-verifiable criteria pass, create the exact verified Git commit and `push_pending` even without local build/render proof. Central CI then blocks a failing implementation before merge. Hosting builds again after main push; neither downstream check may be marked passed early.
- Only a required check unsupported by **both** the central CI profile and the proper post-merge production check may block a Worker handoff when it cannot be meaningfully source-verified. Name the exact unsupported check and evaluate other eligible Tasks; do not generalize from absent local tooling.
- For a repeated environment-only blocker, avoid duplicate history writes and redundant connectivity probes unless evidence has changed. Evaluate other eligible tasks; finish with a concise zero-work report only when none can be validated adequately.
- These fallbacks do not relax safety/authorization refusals, Task scope, claim isolation, Git-object/readback preflight, the prohibition on ref writes outside the narrowly scoped B transport, PR writes and merges, or central commit-integrity and GitHub mergeability gates. Do not alter ChatGPT automation schedules because of a task-level blocker.


### Task size, completeness and quality

A larger Task is not permission to implement superficially. The Worker owns the **whole documented outcome**.

- Read every target artifact and acceptance criterion before editing. Do not quietly complete only the easiest part of a bundled Task.
- For a substantial article revision, verify the complete edited source/body, factual/source integrity, search-job answer, internal links, source metadata and canonical/indexability configuration; central Actions owns repository build and generated page checks.
- For a bundled `data_expansion`, verify every included record against the required authoritative source pattern and preserve unknowns individually. Do not validate one representative record and assume the rest are correct.
- For hub/site-expansion work, verify source-level decision flow, data and route configuration and known accessibility/no-JS obligations; central CI or subsequent production checks verify generated routes, rendered accessibility behavior, canonical/indexability and build output.
- For technical/schema work, validate the repository invariant across the files and representative generated outputs named by the Task.
- Self-review the complete diff for omissions, accidental scope creep and inconsistent treatment across bundled artifacts before `push_pending`.

Do not reduce quality to fit the execution window. If the selected Task is materially broader than its evidence/acceptance criteria allow, or cannot be completed and validated as one coherent branch, do not publish a partial `branch_ready` handoff and do not invent completion evidence. Record the exact scope defect/blocker so Planner can re-scope or split it. Conversely, do not split a coherent Task merely because it touches several files or records.

### Direction-linked implementation

A Task may carry `directionId` when it materially implements a human-decided site strategy. It may also expose `policyRevisionAtCreation` / `allocationBucket` as historical provenance; neither authorizes changing the Manager's investment decision.

Before changing code/content for such a Task:

1. read the exact Site Direction record;
2. confirm it belongs to the Task's `siteId`;
3. confirm status is `decided`;
4. treat `decision` and `constraints` as implementation boundaries;
5. record the direction ID in Task history/summary when delivering the change.

If the direction is open, monitor, rejected or superseded, do not infer authorization from the Task text alone. Stop the strategic implementation and report the mismatch so Planner/human can reconcile the records.

A decided Direction record is immutable. A later strategic change should be a new record, with the old one marked superseded, preserving why earlier Tasks were issued.

### Expansion task delivery

Expansion tasks are implementation work, not research-only assignments.

- `site_expansion`: implement the exact bounded utility/page family/product-facing addition in the Task. Keep scope narrow; do not turn it into a broad redesign or generic article unless the Task explicitly requires an editorial page.
- `data_expansion`: update canonical structured data only after verifying the required authoritative sources. Preserve source URLs, checked dates, unknown values and candidate/public separation defined by the repository. Run the repository's data validation and freshness checks. Discovery or a candidate-list edit alone is not completion when the Task requires public promotion.
- `schema_expansion`: update types/schema, validators, templates and generated outputs needed by the documented need. Preserve existing records and routes where practical, prevent unbounded/thin generated permutations, and verify representative generated pages plus repository build/validation.

Always read the registry `siteShape` and repository-specific operating contract when present. Site shape guides implementation but does not override the selected Task or current code.

### Reversible experiment delivery

A well-scoped pilot does not need proof of traffic uplift before implementation. When the Task supplies a sourced user need, current artifact, bounded change, acceptance criteria and rollback, implement it even if the analytics baseline is unknown. Preserve that uncertainty in the summary.

For each editorial Task, first extract from the Manager's Task the exact reader question, the current article's specific deficit, the observed difference from actual competitor bodies, the expected user value, and the testable acceptance criteria. Before editing, recheck the current GitHub source and whether the competitor evidence is still relevant; do not treat an old hypothesis or stale competitor observation as established fact. Verify material claims against primary/official sources, then read back the entire changed body and check source-level criteria; hand off generated/rendered acceptance to central exact-SHA CI and public acceptance to post-merge publication verification. Record in the existing Task execution summary/history what changed, what evidence and criteria were checked, and what remains unverified. Report implementation evidence only; the Manager evaluates Google outcomes after publication.

For an article-level intervention, use `site_article_list/get` in **read-only mode** to resolve existing article registry metadata by normalized canonical URL. GitHub remains the sole source of actual article body/code. When the registry has no corresponding record, verify the current default-branch source path, title, canonical URL and site/repo association, then record a concise missing-mapping tracking note in SEO Task history. **Do not call `site_article_save`, bulk registry writes, or attempt equivalent registration from an SEO Worker**, whether before or after claim. Registration and publication verification are separate, independently authorized Planner/human processes; do not fabricate repoPath/publication time, do not import the whole portfolio, and do not silently skip the missing mapping. A registry gap alone does not block an otherwise permitted source implementation.

For registered articles, inspect `optimization_context` using the exact `articleId` (or `targetUrl` resolving to the same registry entry), reuse the linked event, or create a `proposed` event containing the Task ID, hypothesis, planned baseline dates, metric limitations and rollback. Put the event ID and before/after commit evidence in Task history/summary. Leave it proposed until actual production publication is observed. Tracking problems must be reported, but do not silently turn a valid implementation into an audit-only result. For an unregistered URL, use `optimization_context({siteId,targetUrl})` instead of the site-summary flag. A result `scope=unregistered_url`, `articleTrackingAvailable=false`, `changeAllowed=true` means no known or unresolved pending optimization on that URL; it is not edit authority. Independently evidenced factual/technical repairs remain eligible. Under the owner-approved 2026-12-31 policy, a bounded reader-value revision to an already published article on an active registered site may also proceed only with verified exact current public canonical, matching repository and current default-branch source path or exact shared-data record, complete current Task/PR ownership evidence, no competing owner, active claim by another run, unresolved delivery, refusal, cooldown or stale/ambiguous/conflicting evidence. Preserve all other records and existing Task, lease, budget, formal Clef, validation and delivery rules. Require the normal Planner Task with actual user need, concrete reader value, reliable sources, acceptance and rollback; keep scope unchanged at delivery. This allowance is not permission to create a new URL, change strategy, register metadata, invent performance evidence or an analytics experiment, bypass a refusal or assume a sitewide change is disjoint. Check each URL of a batch; unresolved identities or same-article experiments remain blocking. The Planner handles due outcome reviews; the Worker records verified direct completion or, on the central fallback only, a durable `push_pending` handoff with the Task remaining `in_progress` until actual delivery.

### Pre-existing unrelated failures

A failing validation step is not automatically caused by the Worker.

When a targeted/local/repository check fails:

1. identify the failing file/stage and compare it with the Task diff;
2. check whether the same failure is reproducible or already present on the default-branch baseline when evidence is available;
3. if the failure is caused by this Task, fix it before the branch handoff;
4. if it is clearly pre-existing and unrelated, record the exact failure in the delivery checkpoint without expanding the SEO Task into unrelated repair work.

On the central fallback only, PR/merge CI and preview handling belong to central delivery. On the direct lane the Worker owns the authorized PR and its required checks. Do not create extra PRs merely to obtain preview checks.

## 5. Central fallback prepared-commit Actions handoff (only when selected)

For central fallback Tasks created at or after the authorized rollout cutoff (2026-10-13T05:50:00.000Z), use capability-based transport selection. **A is preferred** when the complete Git-object creation/readback APIs are exposed. **B is available to any authorized Worker** only when A's creation APIs are absent and `create_branch`, `push_files`, commit/tree/branch/source readback are available in that same runner. Choose once **before claim**; inability to run or a refusal received during A is not permission to retry through B. This does not authorize replay of previously denied operations. On this central fallback only, Workers do not create PRs, merge or mark delivery completed.

1. Before claiming, check the exact active site/repo, Task state/lease and GitHub default branch. Check the exact desired branch `seo/<task-id>` is absent for a new Task. Do not claim if an existing branch or PR is owned by another Task/run or any applicable write was previously denied.
2. Verify implementation scope and sources, then implement the full bounded change and perform the meaningful repository validation and diff review. The changed paths must be within the actual Task scope and the central Action's allowlist; the Action rejects sensitive configuration, workflows, secrets, lockfiles, deploy files and more than 50 changed paths.
3. Use GitHub's authorized Git object creation operations (blob/tree/commit) to create **one unreferenced commit**. Its sole parent must be the exact observed default branch HEAD. For a genuine `ci_failed` correction of an existing Task branch, use that branch's exact current HEAD as the sole parent, so its update is a non-force fast-forward; preserve existing PR/CI ownership.
4. Every prepared source commit subject starts with `[CF-Pages-Skip]`. Check the exact 40-hex commit SHA, its one parent, and the changed tree/files by reading back the GitHub objects. Do not push or create/update refs, including via `git push`, `update_ref`, or equivalent.
5. After verifying source and commit, write **one** `seo_task_update` using the active `claimRunId`, keeping `status=in_progress` and recording:
   - `deliveryHandoff.state="push_pending"`;
   - `branch="seo/<task-id>"`;
   - `headSha` = verified unreferenced commit SHA, `baseSha` = verified sole parent SHA;
   - `validationSummary` **begins exactly** with `Action-Ref-Handoff: v1\n` followed by actual checks/diff evidence;
   - `handedOffAt:null`, `prNumber:null`, `prUrl:null`, `lastError:""`, and `updatedAt` = real current ISO timestamp;
   - append `delivery_push_pending` history.
6. Read back the Sites Operator Task. Confirm exact checkpoint SHA, marker, branch, active claim and revision. **Stop the Worker run**. Under A, remote branch creation is not a Worker action; under B, the single verified task-bound branch is created by the Worker. PR creation and merge always remain central.
7. The central scheduled GitHub Action independently checks the active Site Registry, task creation cutoff, claim, task-bound branch, prior refusal history, Git object parent and allowable diff. It non-force fast-forwards `seo/<task-id>`, reads back the exact remote HEAD, sets `branch_ready` and releases the Worker claim, then creates/reuses PR, revalidates exact head/base SHA and GitHub mergeability, merges, writes resultCommitSha/completed, and cleans the branch. No peripheral-repository Actions or central site build are started. Actual host build success and live publication are checked separately after merging. If base/main advances before an initial ref is created or a concurrent ref wins, **stop and re-evaluate**; no force push or automatic replay.
8. If Actions reports `ci_failed`, the Worker may perform a genuinely new corrective pass with fresh evidence and a new valid child commit of the existing branch HEAD. Old PRs with merge conflicts are not automatically rewritten by the Worker.

### Reliable transfer of large data files (operational procedure)

The 2026-10-17 Render/Job World incidents exposed a practical `push_files` argument-size problem: a large JSON body arrived truncated, even though the original intended data was complete. **Do not treat a successful push response as proof that the transmitted file is intact.** This is a transport issue, not a reason to invent additional SEO acceptance criteria.

- For a Task that rewrites an existing substantial structured dataset, prefer A's `create_blob` with the **full file content**, `create_tree` based on the exact existing task-branch/default-branch tree, and `create_commit`; then fetch the new blob and verify the complete bytes, record count and preservation of unrelated records. Only write `push_pending` after the actual created Git objects match the intended data.
- If A is unavailable, B remains usable for modest file edits that can actually be transmitted in full and read back. **Do not feed a multi-kilobyte JSON replacement through a runner's known truncating `push_files` argument channel.** Leave it for an A-capable execution rather than replace most of a data file with a placeholder or truncated text. This chooses a working transport instead of making new safety/policy checks.
- If a previously started corrective execution discovers a transport limitation, record one `implementation_blocked` event and preserve `ci_failed` as a recoverable handoff state, releasing its own claim via the supported `seo_task_update` so another capable Worker need not wait for the old lease to expire. Do not replay an explicitly refused write using another mechanism. Preserve existing Task state and all unrelated file content.
- A corrective A commit has the **current exact broken task branch HEAD** as its only parent, restores the complete main dataset, makes the intended focused edit, removes unrelated artifacts in the final tree and leaves remote ref changes and PR/merge to central Actions. Never force-update the old branch.

### B fallback for any authorized Worker: already-pushed, verified task branch

Use this only for a **new, executable, unrefused** SEO Task when the actual runner lacks the complete low-level Git-object writers but has a working branch-push/readback toolset. No fallback after an actual safety/authorization refusal, even if that refusal was not written into Task history. This is not permission to retry previously quarantined Book Discovery work. If neither complete transport is available, do not claim.

1. Before claiming, inspect current Task/claim/history, active site registry, optimization cooldown, main HEAD, existing refs/PRs and the exact branch `seo/<task-id>`. Confirm in this runner that `create_branch`, `push_files`, commit/tree/diff and source readback work. There must be no prior safety denial and no existing conflicting branch.
2. Claim the authorized Task once with fresh `expectedRevision`, implement its scoped acceptance criteria, validate the source/diff, and enforce the same changed-path allowlist (no `.github/`, secrets, lockfiles, infrastructure files, or unrelated paths).
3. Create only `seo/<task-id>` at the observed current default-branch SHA `B` using `create_branch`. Use `push_files` **once on that branch** to make one commit with subject `[CF-Pages-Skip] ...`. Never push main, use `update_ref`/force-push, modify another Task branch, create PR, or merge. No `create_or_update_file` substitute for this transport.
4. Read back branch HEAD `H`, raw commit, tree/source and comparison `B...H`. Require one parent exactly `B`, one commit ahead, no behind commits, and only permitted changed paths; current main must still equal `B`. On mismatch, stop without handoff.
5. With the current `claimRunId`, save `deliveryHandoff.state=push_pending`, `branch=seo/<task-id>`, `baseSha=B`, `headSha=H`, `validationSummary` beginning with `Action-Branch-Handoff: v1\n` (one newline) and actual validation evidence. Keep handedOffAt/prNumber/prUrl null, lastError empty and updatedAt current UTC. Append history `{actor:<actual executionClaim.actor>,event:"delivery_branch_push_pending",detail:"...verified exact SHA and source..."}`. The actor must be an authorized executor claim identity (`seo_worker` or `chatgpt_seo_worker`), and the central verifier requires the history actor to match the active claim for `push_pending`. Read Task back and stop.
6. Central `keywords` Actions verifies claim, registry, task creation cutoff, historical refusals, Task-bound branch, one-parent Git commit, base/main SHA, exact branch/ref, changed paths and receipt. It does **not** rewrite the existing B-transport branch; it alone marks `branch_ready`, creates/merges PR and records `completed`. Site builds are performed by Cloudflare or the configured host after main push, with independent publication verification.

Corrective follow-ups must not force-update a B-transport branch. Use a separately authorized and validated correction path. No altered ChatGPT schedules, article registry writes or foreign operational automation changes.

### Example of the Worker-side final checkpoint

```json
{
  "id": "<task-id>",
  "expectedRevision": 7,
  "claimRunId": "<active-executionClaim.runId>",
  "deliveryHandoff": {
    "state": "push_pending",
    "branch": "seo/<task-id>",
    "headSha": "<verified-new-unreferenced-commit-sha>",
    "baseSha": "<verified-single-parent-sha>",
    "validationSummary": "Action-Ref-Handoff: v1\\nActual validation and diff receipt",
    "handedOffAt": null,
    "prNumber": null,
    "prUrl": null,
    "lastError": "",
    "updatedAt": "<current-iso-timestamp>"
  },
  "appendHistory": {
    "actor": "chatgpt_seo_worker or seo_worker",
    "event": "delivery_push_pending",
    "detail": "Verified GitHub commit objects and wrote the prepared-ref handoff."
  }
}
```

The central Action owns:
`push_pending -> [attach prepared commit OR validate exact B-transport branch] -> branch_ready -> PR -> merge -> resultCommitSha -> completed -> merged branch cleanup`.

## 6. Completion is controller-owned

Neither `push_pending` nor a successful Worker `branch_ready` handoff is **`completed`**. Task status remains `in_progress` until main/default-branch merge.

The centralized delivery controller in `nomuonji/keywords` is responsible for:

1. validating that the repository is an active Sites Operator repository;
2. verifying the recorded `seo/*` branch HEAD still matches the handoff;
3. creating or reusing the PR;
4. recording `deliveryHandoff.state=pr_open`;
5. verifying exact task, commit/branch HEAD, current main SHA, PR head/base and GitHub mergeability;
6. refusing merge if PR cannot be merged cleanly or the exact main/ref/Task changed; no peripheral GitHub Actions checks or hosting-preview builds are a prerequisite. After main push, verify host build and canonical publication independently;
7. merging only when central commit-integrity checks and GitHub repository rules permit;
8. reading the merge result SHA;
9. setting `status=completed`, `resultCommitSha=<actual merge/default-branch SHA>`, and `deliveryHandoff.state=merged`;
10. appending `delivery_merged` history;
11. deleting the merged `seo/*` branch.

Therefore, a Worker must **not spend a later run solely to mark a successfully merged handoff completed**. The controller changes Task status from `in_progress` to `completed` only after merge.

If `deliveryHandoff.state=ci_failed`, the Worker may reclaim the Task because corrective implementation work is again required. For a post-cutover task, create a valid child commit of the exact current task branch HEAD and publish a new `push_pending` checkpoint; the central Action handles the non-force ref update and `branch_ready`.

## 7. Optional production observation

Production checking is **optional** for the Worker.

If it is cheap and already available, the Worker may record it, but must not delay implementation completion for it.

### Verified

```json
{
  "id": "<task-id>",
  "expectedRevision": 8,
  "deploymentVerification": {
    "status": "verified",
    "checkedAt": "2026-10-01T00:00:00.000Z",
    "productionUrl": "https://example.com/target",
    "deployedCommitSha": "<sha-if-known>",
    "detail": "Live target contains the merged change."
  },
  "appendHistory": {
    "actor": "human_or_deployment_checker",
    "event": "production_verified",
    "detail": "Verified live target."
  }
}
```

### Failed / not deployed

Use `failed` when an actual check found a production problem:

```json
{
  "deploymentVerification": {
    "status": "failed",
    "productionUrl": "https://example.com/target",
    "detail": "Deployment failed because ...; implementation is still completed on main."
  }
}
```

Do not reopen the SEO implementation task solely because deployment verification failed. Hosting/deployment remediation belongs to a separate incident/task unless the SEO change itself caused the failure.

A later human can list records with `deploymentVerificationStatus=pending` or `failed`, verify them, and update only that field.

## 8. Report contract

Report:

- selected Task ID and initial state;
- whether it was newly claimed or stale/reclaimed, plus the ephemeral claim run ID;
- changed files and implementation branch;
- actual validation performed;
- branch HEAD/base SHA and structured `deliveryHandoff` state;
- validation summary and any CI failure returned by the centralized delivery lane;
- final Worker-side Sites Operator status/revision (normally `in_progress + push_pending`);
- deploymentVerification status separately;
- any unrelated build/deploy problem as a separate note.

A good final line is:

> Verified unreferenced GitHub commit created; `deliveryHandoff=push_pending` recorded and read back. Central Actions owns ref/PR/exact-SHA-and-mergeability-gate/merge/completion; hosting owns production build, which must be verified separately.

Do not say “completed” merely because the prepared commit was created or a branch was updated. Only say “completed” after the exact change is observed on the repository default branch. Do not say “production verified” without an actual production check.

### Minimal bootstrap

```text
Run the Sites Operator SEO Worker once. First call seo_agent_context(role=executor), then follow the exact current Task and canonical Worker Manual. Reconcile existing claims and central-delivery handoffs without competing with another Worker. Select one genuine executable Task only. Verify Git object creation capability before claiming; implement and validate; create a task-scoped unreferenced Git commit whose subject begins [CF-Pages-Skip]. Read back commit, parent, tree and changed paths. Persist Action-Ref-Handoff: v1 prepared push_pending with exact seo/<task-id> branch, commit SHA, parent SHA, checks and claimRunId. Verify the Task checkpoint and stop. Do not push/create/update refs or make PR/merge changes. Central GitHub Actions owns remote branch, PR/CI/merge and completed. No Task is a valid zero-work result.
```

