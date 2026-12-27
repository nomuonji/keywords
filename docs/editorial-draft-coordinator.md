# Private Dot worker adapter — dormant V2 cohort

The existing private Dot coordinator may retain its actual, already-authorized
tool return objects and normal renderer output, and call
`beginDotDraftReview` from `scripts/editorial-draft-coordinator.ts` programmatically.
This file is **not an executable CLI, an MCP tool, a service or a permission
grant**. No user-supplied JSON can activate a cohort. The reviewed code-owned
configuration remains empty. If there is no actual `public_and_worker` entry
and independently derived current scoped digest context, the adapter returns
`worker_cohort_not_admitted`. The normal V1 workflow is unaffected.

## Existing evidence only

* Retain the actual normal `seo_planning_digest_get(editorialWorklist:true)`,
  target `optimization_context`, and current task claim/get/heartbeat tool
  arguments, result objects and receipt times from the authenticated session.
  The server-emitted context and committed native admission must equal the
  independently checked reviewed site/repo/origin/revision/cutover, actual
  queue/visit meter and complete scope. Missing capacity, stale/foreign/held
  or ambiguous source evidence fails closed. It does not create a task or
  request additional readings.
* This first compatible adapter handles an existing active **singleton**
  article task, with the actual current same-owner lease, CP null, no refusal,
  and its independently retained planned worker actor/run plus an actual own
  successful claim response. A GET or heartbeat refresh
  also needs the protected original actual claim for that actor/run; looking
  up a different worker's task does not establish own authority,
  exact real source URL and changeAllowed. Shared/batched/expired/ambiguous
  tasks remain with the existing V1/manual procedure. No authorization is
  inferred from a user envelope, history comment, URL alias or receipt.
* Keep the original existing full Git file read (commit ref and blob), actual
  original public HTML/response and the actual normal renderer execution's
  pinned original/candidate source and output hashes. Feed the independently
  completed exact candidate source and HTML bytes after the existing editorial,
  privacy, factual and publication-intent checks. The adapter recomputes
  source/candidate hashes and canonical/official sample and checks the current
  observed full/excerpt/marker. Handwritten substitute HTML is not allowed.
  The caller owns the provenance of the real renderer result; its JSON shape
  is not authentication. This adapter only supports rendered HTML; existing
  source-only editing remains V1 until independently provable publication-order
  integration exists.
* Keep target-specific prior actual reviewed records from normal current task,
  retained visible source/legacy/attempt evidence and protected private execution
  records. Supply the actual canonical task history and independently known
  complete record groups for earlier review events, protected original successful
  claim response snapshots (`priorClaims`) ending at the exact prior claim event,
  and the retained complete same-run invocation journal. Each actual prior claim
  must bind actor, run, time and the historical prefix; its associated records
  must be within that lease and before the corresponding review event. A record
  or actual invocation cannot cover more than one event. Missing old claim
  snapshots are a V2 history gap, not permission to infer a run from free text. Each prior record must be the actual protected
  request/result and exact independently verified full body, recomputable at the
  original policy. Free-form history details do not prove a receipt or a
  complete group. Unknown history, missing groups or ambiguous prior claims
  return `prior_history_unproven` for V2 only. A new distinct target with no
  prior review event in the actual task and a trustworthy empty current-run
  journal can use its actual visible source and known prior retained evidence;
  no global historical site ledger, new DB, or forced extra read is required.
  If the private coordinator cannot independently establish completeness of
  the protected prior groups, do not supply them as complete. The adapter
  cannot reconstruct missing legacy Pages/history or authenticate a JSON copy.
  The known older photo and Kampo tasks frequently have prior gaps or source
  mismatch; no live eligibility is claimed.

## Same existing invocation and receipt path

Call `beginDotDraftReview` in the already-authorized private Node session.
Only an actual `sample_ready` returns its official E request and opaque
in-memory session handle. The coordinator performs its existing authorized
native call once with precisely that request, retains the actual return, and
passes the actual invocation arguments/result/receipt time to
`finishDotDraftReview` on the **same live session**. No native calls occur
inside either adapter function. Only one session may be pending in a worker run, across every site and target;
no second native request can be prepared while a previous one is unresolved.
A successful verified native pass stops that target/run while release is
pending; only a genuine uncached exact below-threshold miss permits another
new candidate. Neither a different body nor an identical excerpt can open
a second pending session. A failed/uncertain actual
attempt (including malformed response, 402/429 or cached result) permanently
stops that run across every target in the same process, not merely the exact fingerprint. It is not
retried; same-run assessed or attempted fingerprints must remain in the
existing protected private journal. On restart, the exact protected current
same-target/run records are independently replayed for terminal status: a
verified pass or unresolved same-task pending-release event prevents another
sample; a cached/uncertain recorded result stops the run. A retained genuine explicit
tool error with typed HTTP error status (including 402/429) also stops the
run after the exact original full/sample/request/receipt and current lease
are independently verified; it never becomes a grade. Unusable or missing
proof fails closed. Only exact genuine uncached misses may continue. A run
stopped on another target must not be resumed by the private coordinator after
restart; this target-local record check cannot invent missing cross-target
history or recover an in-memory run stop that was not retained. No new store
or global read is introduced. The opaque handle cannot be restored from
a text field. The existing Dot in-memory Node runner can retain this session
between its real connector calls; do not expose a new executable stdin/API or
add a replay token. The existing wrapper must obtain tool results directly
from authenticated connector calls, not from user content or typed scores.

The same existing E verifier reconstructs the actual captured native witness
and records the exact candidate with its original source policy. Current
threshold/rubric/meter, acceptance, task state, owner and release procedures
remain unchanged. On actual V2 pass, the adapter also runs the normal private
same-assignment dispatch predicate and returns the witnessed record separately
from the release action. A pending-release receipt is not public/indexed or
authorization to merge. The caller's existing CAS/release workflow remains
responsible for any later task read, state write, publication or confirmation.
Existing valid V1 receipts are not regenerated or converted.

A new cohort may only be enabled by reviewed configuration after complete
integrated CI, independent QA and the already-defined server capacity/committed
native admission. Missing real prior history/renderer/witness is not a new
article failure. Actual default remains dormant. No new service, auth, DB,
scheduler, provider, native call, policy flag or automatic activation is
introduced here.

Regression: `npx --no-install tsx scripts/editorial-draft-coordinator-smoke.ts`.
The positive tests use an isolated synthetic module graph with one fixture
entry replacing the actual static empty cohort literal, never a production
config write or runtime option. The production module is tested separately
with its exact empty cohort. Legitimate mock connector results and renderer
proof exercise V2 sample, record, dispatch and same-run journal, while
altered repository/owner/task/marker/hold/capacity/receipt/history/body/native
inputs fail. All fixture scores are simulated; no new actual model call.
