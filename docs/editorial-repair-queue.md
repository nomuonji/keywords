# Clef repair queue v2

The GET editorialTriage.queue field still holds raw score rows; historicalScoredRows in GET and LIST names their count. A low-risk row remains a historical row. Do not use those fields or highestRisk as the count of articles needing work. The LIST queued alias now means actionable repair candidates, and returns null when routing is unavailable.

Use editorialTriage.repairQueue.counts for totals and GET's repairQueue.activeReviewQueue for candidates. Each known route has at most one disposition in this snapshot:

| Field | Meaning |
| --- | --- |
| actionable | Current enough Clef observation above the value-risk exclusion threshold; a candidate for source/editorial review, not a confirmed defect. |
| recheck | Public text, version, release timing, editorial control, or score evidence must be refreshed. This includes unsampled candidate routes, some of which may turn out not to be articles. Do not turn this count into repair Tasks. A short GET sample explains why observed rows are pending. |
| clefPassCurrent | Excluded from the Clef repair queue for this observed public text version, not a quality pass, human sign-off, Google index decision, publication gate, or general approval. |
| held | A known active Task or manual/refusal review; protected from being cleared by a score. |

A missing, old, malformed or empty digest observation returns null counts (unknown), never an inferred zero. Coverage partial identifies an incomplete inventory, blocked lookups or known hold/recheck states; never add site counts and report them as a complete portfolio total without showing coverage. Snapshot counts expire after two days without a refreshed observation. Catalogs currently excluded from the study approach are not silently treated as checked.

## Conservative provisional exclusion

Policy clef-repair-v2 excludes only a verified native advisory Clef reader-value-v3 score with valueRisk <= 0.15, including exactly 0.15; 0.10 remains an ideal, not an extra gate. Compatible v1 single-site raw observations may be classified under v2 only when every ordinary current-version, hold, availability and provenance check still passes. Old portfolio totals are not transferable: until the next successful observation under v2 the aggregate is unavailable. A threshold-only reclassification is not an article rewrite or a new Clef invocation. The full hash is normalized rendered article **text**; the excerpt hash is the exact sampled text. These hashes do not detect link-target-only or non-text changes and do not attest accuracy of facts. The batch checks both hashes when revisiting a page. The original grade time is kept when the hashes are revalidated and the grade is reused. The existing revisit window is at most 30 days; known later verified deploys invalidate earlier public observations until a post-deploy observation, even after the deployment drops out of the Task feed. On an incomplete release feed or failed/skipped run, fresh evidence can still be used, but unconfirmed older observations cannot qualify. Results without an explicit matching rubric receipt are not grandfathered. An older score remains history if the current rendered page or native score cannot be obtained. Active and manual holds take precedence, and a missing item in the bounded Task feed is not evidence that a previously known manual hold has been cleared. An explicit disposition by existing editorial/control authority is required; this rollout introduces no manual-hold release path.

Previously successful legacy observations can rejoin the regular bounded rotation without waiting out an obsolete 30-day cooldown. Unavailable or nonmatching attempts still back off for at least the existing seven-day retry window (normal release prioritization remains unchanged).

This is a provisional low-risk routing point, not a calibrated absolute grade. In the original small *passage* check, concrete advice scored 0.0781 and a generic counterpart 0.4288; fully edited articles have also scored above 0.10. This does not establish error rates or a universal threshold. claimRisk remains a hint to check original sources, neither a numerical exemption/approval criterion nor a replacement for ordinary editorial review.

## Rollout and storage

Readers can deploy first because pre-v1 digests remain unavailable instead of being misclassified. The existing free-capped daily audit writes versioned observation facts into the same editorialTriage digest with its existing CAS; this does not rerun the model, change the scan allocation or increase Task queries. The internal reader uses all rows from the same existing status queries, rather than their 100-row public response slice. If the underlying query reaches its existing 1,000-row cap or errors, holds are partial and no unknown route is admitted. The public Task API is unchanged. No new scheduler, package, database, Task state or manual-disposition writer is introduced. Raw score rows remain available for existing readers; the current candidate list and the counts are computed from the same receipts, not written twice. If a provider rolls back or the former digest shape returns, a missing verified rubric/observation cannot produce a new pass.

A release of the reader/writer is not a production queue reduction. Check the next normal scan and read back its current digest before stating a count. Keep independent change/publish verification, reader-value checks and the resolution of manual holds under normal operator policy.
