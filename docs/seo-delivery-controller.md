# SEO Delivery Controller

Centralized delivery lane for Sites Operator SEO Worker branches.


Owner 2026-12-10: central delivery is a fallback, not a mandatory path for a capable authorized direct repository-batch release. See the current Worker Manual. Existing centrally handed-off Tasks retain this contract. Routine independent positive approval is no longer required; real adverse reviews and explicit site-specific human gates remain.

## Ownership

For new Tasks using the **central fallback** (not a directly validated repository batch), both supported Worker runtimes stop after:

`implementation -> validation -> unreferenced Git commit object -> deliveryHandoff.state=push_pending`

Prepared-commit fallback Workers must not create/update refs. New central checkpoint admission shares the controller's allowed-path contract and rejects noncanonical claims, invalid full SHAs and malformed transport receipts before queueing. This is an early failure, not authorization to bypass the central checks or replay old work. Direct release retains its separate same-run receipt. Central Actions independently validates the checkpoint and Git object and owns:

`push_pending -> non-force seo/* ref update + SHA readback -> branch_ready -> PR -> CI -> merge -> completed`

Older, already in-flight direct-push handoffs are allowed to drain through their existing PRs; this does not authorize retrying rejected historic work.

The controller in `.github/workflows/seo-delivery-controller.yml` owns:

`branch_ready -> PR -> CI -> merge -> resultCommitSha -> completed`

No per-site delivery workflow is required.

## Required secret

Configure this secret in the `nomuonji/keywords` repository:

- `SEO_DELIVERY_GITHUB_TOKEN`

Use a fine-grained PAT or GitHub App token that can access every active Sites Operator repository the controller should deliver.

Minimum practical repository permissions:

- Contents: Read and write
- Pull requests: Read and write
- Actions: Read
- Commit statuses: Read, when the PAT UI exposes it
- Metadata: Read

`Checks` permission is optional. Fine-grained PAT configuration may not expose it. The controller treats a 403 from the check-runs endpoint as an unavailable optional signal and continues with GitHub Actions workflow runs plus commit statuses. Repository merge rules remain the final merge gate.

The controller only processes repositories currently present in the active Sites Operator site registry. Its own `GITHUB_TOKEN` remains read-only.

If `SEO_DELIVERY_GITHUB_TOKEN` is absent, the scheduled workflow exits successfully and stays idle.

## Schedule and state machine

The controller runs at minutes 07 and 37 of each hour via GitHub Actions and can also be dispatched manually.

- `push_pending`: for a new task, validate the active repo/Task/claim and marker `Action-Ref-Handoff: v1`, exact task-bound ref, commit sole parent and allowed changed paths; create/fast-forward the ref without force and promote only after exact readback.
- `branch_ready`: verify the recorded branch/head SHA and create/reuse a PR.
- `pr_open`: wait while observed checks/statuses are pending.
- failing check/status: write `ci_failed`; a later Worker may reclaim and repair the branch.
- successful repository checks: merge using an allowed repository merge method.
- hosting preview checks from Cloudflare Pages, Vercel or Netlify are not merge gates for `seo/*` delivery; preview deployment may be intentionally disabled to avoid duplicate build spend.
- merged PR: record the actual merge/default-branch SHA, set `deliveryHandoff.state=merged`, set the Sites Operator task to `completed`, and delete the merged `seo/*` branch.
- production verification remains independent and normally stays `pending`.

When a repository exposes no checks at all, the controller waits through a short grace period before relying on repository merge rules. Branch protection can still reject the merge.

## Safety constraints

- only active Sites Operator repositories are eligible;
- only exact task-bound `seo/<task-id>` refs are accepted for prepared commits; pre-cutover legacy in-flight branches may retain their original `seo/*` names;
- recorded branch HEAD must exactly match the current GitHub branch HEAD;
- a mismatched or missing branch is marked `ci_failed` instead of being merged;
- feature-branch SHA is never written as `resultCommitSha`;
- PR/merge failures do not fabricate completion.

## Production commit message gate

The Worker deliberately writes `[CF-Pages-Skip]` into its `seo/*` source commit to suppress Cloudflare Pages preview deployments. **Do not carry that marker into the production branch merge commit**. The central delivery controller must supply an explicit skip-free `commit_title` and `commit_message` for GitHub squash/merge, referencing the source Sites Operator task ID. Squash is the preferred merge method because it does not preserve the marked Worker commit on the default branch. Rebase-only delivery fails closed rather than silently letting a preview-skip marker suppress the production build.

Regression: `npm run test:seo-delivery-controller` includes `scripts/seo-delivery-merge-smoke.ts`, which asserts skip-free main payload, task provenance and rebase rejection.

This is a **forward fix**. Already merged/previously skipped deployments must be rechecked and redeployed under normal provider operations; a merged task is not evidence of a live asset. The original `seoTasks.status=completed` remains a GitHub delivery fact; `deploymentVerification` and optimization-event publication time remain separate. Do not start Search uplift evaluation from a skipped production deployment.


### Fixed dependency-free site profiles

The isolated central build accepts only the exact repository, active registry identity, package name, literal reviewed build script and same-origin canonical target for each static Node profile (Yohaku and Kaerimichi). No dependencies/workspaces or prebuild/postbuild hooks are admitted. Kaerimichi's full existing build includes content/situation/guide checks, its existing licensed photo preparation, static build and affiliate landing checks, with no controller credentials in Docker. An exact once-only central retry is scoped to Kaerimichi PR #15's saved Task/head and missing-profile error; the existing active-site, ref/PR, refusal, editorial, build and publication gates still apply. Do not modify the Worker source merely to retry this controller defect.
