# Preflight a fresh direct receipt without submitting it

The builder packages observations from the **existing authorized worker**, not permission or proof. It only supports a new direct batch whose first checkpoint is built with it. It never contacts Sites, GitHub, Firestore or Clef. A preview is not a saved checkpoint, GitHub attestation, or publication. Do not use it after a denied or uncertain operation, resubmit, adopt an existing checkpoint or reclassify an existing Task.

Use the latest required Task readback and Git observations already obtained; do not poll again just to build arguments. Keep local input/output private. Invoke `npx --no-install tsx scripts/seo-direct-receipt-plan.mjs < private-input.json`. Inputs are `{task,claimRunId,stage,observed}`. Use the inner full Task record, not its response envelope. Every stage requires an active claimed in-progress Task, empty handoff, genuine prior authorization, and an honest `observed.authorizedFreshDirectTask:true`, `noPriorDenialOrUncertainWrite:true`, and short `note` explaining the actual evidence. Unknown evidence means stop.

1. **started**: after the normal lane/claim/refusal/scope preflight, settle the whole source diff locally, review the final body, and run the real Clef check for prose. Before Git writes provide `transport`, `baseSha`, and ordered exact `paths`. Submit once; read back per the manual. Do not use Git as a scratchpad for successive drafts.
   Before requesting Clef for a new draft, use the ordinary `scripts/editorial-draft-worklist-cli.ts sample` input with the same already-read full `currentTask`, `expectedTaskRevision`, and real `workerActor` (source-text work already supplies them). No additional read or command is required. If the Task has literal/link assertions for this exact target and the usual complete generated HTML is available, the sample reuses the generated-page CI validator on that HTML, including the public verifier's 2,000,000-character prefix. `acceptance_preflight_failed` returns no request: resolve the real mismatch against the unchanged acceptance contract before using native or Git. A source-only result reports whether a literal appears in the complete source, but always leaves rendering unverified; an HTML-specific encoding or markup difference is not a reason to fail a plain-source sample. Check the actual render if available; do not rewrite an acceptance assertion, manufacture HTML, or treat a literal found in source as publication proof. If the current Task/owner scope is unverified (or the readback is not provided), no local acceptance confirmation is implied. This only supplements the existing mandatory validation and does not change record, dispatch, handoff or publication authority. Do not replay it to alter a prior receipt.
2. **handoff_intent**: from the actual started readback, provide `verifiedParentSha`, `verifiedHeadSha`, `verifiedChangedPaths`, and `verifiedCompleteTreeAndBlobs:true` only after verifying the real commit/bytes. The builder copies the saved run, transport, branch, base and path order. Do not re-enter these fields or attach a delivery patch. Save/read back the intent before the direct handoff.
3. **handed_off**: use the saved intent and raw GitHub merged-PR response in `pr`; supply the actual `verifiedDefaultBranch`, `verifiedBaseBeforeMerge`, `verifiedMainContainsMergeSha` (merge SHA checked against current default-branch ancestry), `verifiedMergedFileBytes:true` and `verifiedRequiredChecksAndReleaseConditions:true` only if observed. The one preview atomically includes the exact merged handoff, handed-off checkpoint, completion SHA and required history event. Leave publication pending; do not generate your own event name or a bare completion.

Check preview against the live contract, submit through the existing authorized writer, then read back. Never claim a service rejection was fixed locally. Only a genuine subsequent validation defect on an eligible Task uses its ordinary correction flow. The server remains authoritative even if the local preview succeeded.

## Optional diagnosis before starting a new Task

Use the same offline script with `stage:"preflight"` before claiming or investing in a new article/batch. It only reports `shape_preflight_ok` or `blocked`; it does not create claims, checkpoints, dispatches or grant authorization. Existing started/handoff/refused/uncertain tasks stay on their documented recovery lane. It does not replace existing direct receipt preparation or normal server checks.

Pass the existing unclaimed ready/issued Task readback as `task` and honest observations: `lane:"direct"|"central"`, its already chosen `transport`, the actual authorized runner identity `actualActor` (never choose an actor label to pass a gate), `baseSha`, exact planned `paths`, and `knownOwnedPaths` (other owners' existing source paths observed for this same repository). Set `authorizedRunnerObserved`, `noPriorDenialOrUncertainWrite`, `ownershipScopeInspected`, `selectedLaneCapabilitiesObserved`, and `requiredValidationPlanObserved` to true only on genuine existing evidence. Unknown scope cannot be treated as unowned. No extra reads solely for the diagnostic. Record the real reason when blocked, assign another disjoint job, or wait for the established owner/normal recovery. Do not rename an actor or replay/switch transport after a denial. For central only, this reuses the current central checkpoint admission validator on the intended shape before the expensive work; direct retains its separate contract. The output is never a claim or successful validation.

The diagnostic also blocks explicit prior ownership / write / handoff event receipts even if an apparently ready record has null claim and checkpoint (only stable known event names; ordinary planning and preflight-only history remain eligible). Common malformed relative Git paths are diagnosed in either lane; central-only protected path rules are still central-only. A diagnostic result is not permission to change a protected file.


## Optional grouping before creating a Task

A worker may prepare roughly ten candidate article changes for one repository in the same ordinary research pass. Do not put all of them in a fixed ticket merely to reach a count. Once a candidate's real current observation, source and rollback/acceptance boundary are known, use the existing offline script with `stage:"plan_groups"` **before any new Task or claim**. It performs no I/O and does not grant authorization. Do not read another Task list or score a draft just to fill this input.

The CLI accepts only `stage:"plan_groups"` and `observed`; the imported helper accepts only `observed`. Existing Task/claim/receipt/score fields in the input are refused, not ignored. Git file/directory prefix conflicts between candidate paths are refused; an existing owner's matching or ancestor/descendant path holds that dependent group. URL conflict detection normalizes unreserved percent encoding and hex case without changing the actual target URL; encoded separators, encoded percent and malformed escaping are refused.

Input `observed` contains `siteId`, `repository`, exact HTTPS `origin`, actual `baseSha`, `ownershipScopeInspected:true` and `currentInventoryObserved:true` only when established from the worker's already obtained evidence; also `knownOwnedPaths` and `knownOwnedUrls` from existing owners, and 1–20 `candidates`. Each candidate has:

- `url`: exact canonical current eligible target; `paths`: all affected source paths. `scopeConfirmed:true` requires actual independent source/renderer/acceptance scope, not just a URL guess.
- `boundary`: the same stable label for dependent acceptance/rollback decisions. Shared paths or shared boundaries always remain one indivisible group. The tool does not infer the exceptional keyed-row independence of shared JSON.
- `compatibility`: the same label only for compatible editorial/source/validation work (for example, independently editable ordinary Markdown with the same build contract).
- `planning`: `ordinary` for bounded compatible preparation, `isolated` for a distinct difficult/safety-sensitive or structural change, `defer` for incomplete editorial evidence. Determine this from the actual read and draft plan, never from a copied or prematurely requested Clef score.
- `freshNoPriorDenial`: true only for genuinely fresh unclaimed work without prior refusal or uncertain operation; false keeps the entire dependent component held. Never pass an existing Task's targets as fresh. Unknown scope or conflicting ownership remains blocked.

The private output is `proposal_only`: ordinary independent components packed up to four compatible URLs, with a larger genuinely coherent component left intact within the normal 20-target/50-path contract; difficult components stay separate; held components are explained. Start just one feasible group using the normal Task creation, claim, per-article final Clef record/dispatch/CAS and exact receipt/CI procedure. Reconcile actual current main/ownership/source proof at each normal start, then continue with the next group. No new approval/authorization, no re-scoping an existing Task, no old receipt or score transfer, and no partial completion. If no true independence is established, keep the existing coherent group or hold.

This deliberately trades a few additional **ordinary** complete Task/PR cycles for earlier independent publication when a difficult article would otherwise block unrelated accepted prose. It adds no automatic query, write, scheduler, or scoring request; do not create every suggested Task at once. If one coherent batch can be finished quickly, grouping it avoids those extra ordinary cycles. A retrospective fixture demonstrates the fixed 2/4 and 3/4 waiting pattern; it does not guarantee future Clef outcomes.


## Explicit same-task resume (private caller only)

Do not invoke the new/fresh CLI builder with `authorizedFreshDirectTask:true`
for a prior claimed Task. The separate in-process function
`prepareResumedDirectReceipt` is for the narrow verified settled editorial
resume described in [the editing worklist](editorial-draft-worklist.md#explicit-same-task-resume-private-caller-only-one-settled-run).
This is still an unsigned argument preview, with no new server contract,
permissions, writes, authentication, scheduling, or queue release authority.

Its input includes the actual current Task, active new `claimRunId`, stage
and ordinary verified observations, plus the independently acquired
`reviewInput`, trusted resume `evidence`, and actual prior `stageProofs`.
Every stage replays the bound exact new native pending-release pass. If the
active worker records the typed PASS first, use the private in-process
`prepareResumedPassHistory({reviewInput,evidence})` to preview the ordinary
`seo_task_update` arguments. Its deterministic detail binds the canonical URL,
draft/source/body hashes, native scores and invocation time. Submit only
while authorized under that exact active claim; pass the actual successful
returned request/response/received-time envelope as `passReceipt` at each
subsequent stage, along with the original pre-note `reviewInput`. The helper
verifies the one revision increment, unchanged claim owner and run, renewed
lease, exact event and immutable Task fields; it does not call Firestore or
Clef. A missing or altered receipt cannot authorize a post-note revision.
Do not use this path for a released/expired/reassigned or legacy Task, or
reconstruct native evidence from history prose. The previous pre-note path
remains valid for its original exact same-run input.

The start must use the exact current source base and one source path, with the
verified final source Git blob matching the editorial revision.
`handoff_intent` requires the existing complete commit/parent/tree/blob
readback and matching verified candidate blob, plus the actual successful
started CAS envelope and received time. For `handed_off` provide both real
ordered write-ahead CAS envelopes and the ordinary merged PR, ancestry,
required checks, and exact merged candidate blob. The proof chain must
match the previous actual Task, revision, unexpired run, scope and exact
checkpoint values. A denied, missing, uncertain or mismatched response is a
stop, not a replay. The ordinary branch, no-force, exact head and acceptance
requirements are unchanged.

The local detail's distinct `Verified same-task editorial resume: v1`
sub-marker follows the existing deployed `Direct-Repo-Batch: v1` prefix.
It is not interchangeable with the fresh sub-marker. The direct server still
enforces the actual ordinary claimed Task and the same three CAS receipts;
only submit previews from real authorized observations. This helper is not
available via CLI stdin. Synthetic fixtures do not authorize any operation.
