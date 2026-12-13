# Draft: formal non-applied direct merge recovery

Status: **not authorized or connected to production**. This PR is a state-machine implementation, not a policy decision. Existing checkpoint/refusal/human-gate rules remain unchanged.

Only Book PR35 and Shikaku PR50, revision 6, exact head/base/current main and the already recorded successful combined build job IDs are admitted. Any drift requires a new decision and evidence, not a broader exception. The original Task checkpoint, history, handoff and expired claim are copied as evidence and not rewritten. A separate recovery record progresses reserved → write_started → merged_observed or uncertain. No subsequent write may be admitted from write_started, uncertain or merged_observed.

Before execution, a trusted operator must authenticate the user's explicit decision and the exact actual Actions receipts, freshly observe Git/Task/site using the existing read-only verifier, and implement an atomic CAS persistence adapter that checks the original Task revision, owner, refusal and absence of another reservation. Persist the consumed state **before** calling a new merge operation; never replay a timed-out write. Require independent exact PR/commit/parent/blob/main readback; an uncertain result stays read-only. A separate supported reconciliation must attach the actual merge receipt, preserve the original checkpoint and record production verification separately. No new DB, workflow, MCP command, credential, release or configuration is added by this draft. Inputs to the pure functions are not an authentication interface, and their return values are not write authority.

Do not merge/activate or call a live recovery write based only on this draft or its tests. The other four blocked tasks are outside the proposal.

## Same-document persistence design (draft)

`seo-direct-recovery-store.ts` constructs a Firestore REST update plan for the existing `seoTasks/<id>` document. The write mask is only `directRecovery, revision, updatedAt`; the exact snapshot `updateTime` is its precondition. No new collection or DB. Two concurrent reservations/consumptions from the same snapshot cannot both commit; version/revision checks and old receipt equality reject later drift. The ordinary mutation guard must be wired into all actual claim/update/heartbeat and other Task writers before any production reservation. The draft contains a guard predicate and simulated CAS tests but no network writer or live guard wiring. The existing central policy remains unchanged.

**Remaining external atomicity issue:** GitHub's PR merge API expected-head parameter does not atomically bind the expected base SHA. A GET immediately before merge plus post-merge parent verification detects but cannot prevent base drift. Do not connect a production merge write until a supported exact-base serialization or equivalent atomic mechanism is verified and authorized. No force push or branch-protection bypass. No automatic retry on unknown persistence/merge outcome; read back the existing document and remote state first.

## Ordinary writer exclusion (draft)

The existing remote-site-operations claim, heartbeat, update and shared auditWrite/Batch path now invoke the same fail-closed predicate in this draft. Absent/null recovery state remains unchanged; any non-null recovery field blocks ordinary writes, even if malformed. Existing document updateTime preconditions reject concurrent reservation races. This is not a complete live writer inventory or proof against other direct database clients. No runtime recovery reservation or execution adapter is exposed, and no production deployment is authorized by these changes.
