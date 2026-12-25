# E.V.O. Hosted Engineering Execution Runbook

**This runbook is an activation checklist, not permission to activate the worker.**

## Current safe defaults

- `ASTRION_EVO_HOSTED_ENGINEERING_ENABLED=false`
- `ASTRION_EVO_FREE_PROVIDER_CONFIRMED=false`
- No live Supabase migration has been applied by this implementation.
- The hosted executor creates and tests temporary worktrees only.
- It does not commit, push, create pull requests, merge, deploy, contact customers, or spend money.

## Preconditions before any live activation

1. Review the hosted executor PR and confirm all Node and PostgreSQL CI jobs pass.
2. Confirm the target branch/ref exists and that each engineering task stores its exact base SHA at creation.
3. Apply the new database migrations only after explicit owner approval:
   - `20261225000400_evo_command_lease_heartbeat.sql`
   - `20261225000500_evo_engineering_task_leases.sql`
   - `20261225000600_evo_hosted_engineering_task_read.sql`
   - `20261225000700_evo_hosted_engineering_task_read_constraint.sql`
   - `20261225000800_evo_hosted_pr_publish_command.sql`
4. Verify service-role-only RPC permissions, the hosted source-read lane, and the lease integration tests on a non-production Supabase project first.
5. Verify the GitHub Actions workflow has the required Supabase service-role secret and that no token is printed or placed in artifacts.
6. Confirm the GitHub Actions concurrency group permits only one hosted controller run at a time.
7. Confirm the provider's current free quota and pricing. Do not enable model calls if zero cost cannot be demonstrated.
8. Confirm the task file allowlist, fixed test suites and repository base ref are correct.

## Controlled activation sequence

Activation must be a separate, explicit owner decision. Do not infer it from merging this development PR.

1. Deploy the database migrations to a staging project.
2. Run the task-lease, queue-heartbeat and owner-isolation tests against staging.
3. Run a synthetic task using the deterministic mock provider and a harmless file under `evo/`.
4. Verify that the temporary worktree is removed, the original checkout remains unchanged, test evidence is persisted and the task stops at `ready_for_review`.
5. Verify crash recovery by stopping a test worker after the testing evidence is saved; the next worker must finalize the task without rewriting files.
6. Verify an expired lease can be reclaimed and the previous worker cannot heartbeat or release it.
7. Only after these checks, the owner may separately decide whether to enable hosted execution and/or a zero-cost provider.

## Stop and rollback

Immediately disable the feature flag if any of these occur:
- A task writes outside the allowlist or changes a file whose expected SHA differs.
- A task uses an unapproved base SHA, provider, test command or dependency.
- Lease ownership is inconsistent or a task is processed twice.
- Test output, model output or repository content attempts to override worker policy.
- The worker cannot prove zero provider cost or cannot safely clean its worktree.

Rollback is to set `ASTRION_EVO_HOSTED_ENGINEERING_ENABLED=false` and `ASTRION_EVO_FREE_PROVIDER_CONFIRMED=false`, stop the hosted workflow, and leave any unfinished task in a recoverable `executing`, `testing` or `blocked` state for inspection. Do not delete task history or silently retry a failed write.

## Expected owner interruption points

- Review/approval of the exact code proposal, including base ref and base SHA.
- Review/approval before publishing a pull request.
- Any merge, deployment, external communication, spending, secret or permission change.
- Real-device tests or decisions that cannot be established by CI.

Everything else in the bounded engineering cycle should be automated once the owner explicitly activates the hosted worker.


## Draft pull-request publication (separately gated)

- ASTRION_EVO_PUBLISH_ENABLED remains false by default.
- The hosted workflow does not currently pass a GitHub write token and retains read-only permissions.
- Activation requires an explicit owner decision, a GitHub Actions token with only contents: write and pull-requests: write, and passing publisher tests in staging.
- The dashboard action requires a separate one-time owner approval bound to the exact proposal hash and pinned base SHA.
- The publisher rechecks the base branch, each file's expected Git blob SHA, the stored proposal hash and passing hosted test evidence.
- It creates a deterministic branch and a draft pull request. It never merges, deploys, or changes the base branch.
- If publication fails after approval consumption, the owner must review and approve a new attempt. Existing matching PRs are detected idempotently.
