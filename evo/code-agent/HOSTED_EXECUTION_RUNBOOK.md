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
## Engineering-task per-claim fencing (25 December 2026)
- Every engineering-task claim now receives a fresh opaque `lease_token`, independent of `lease_owner` / worker ID. Reusing a GitHub runner identity cannot make an old invocation current again.
- Heartbeat, release, and snapshot updates require the exact token. Old worker-ID-only heartbeat/release RPCs and the earlier worker-ID-only leased-update RPC are revoked from `service_role`.
- The hosted worker requires the token returned by the claim, passes it to every write/release, and runs a real default heartbeat every 45 seconds against the three-minute lease. A refused or failed heartbeat aborts the worker; overlapping heartbeats are prevented.
- Release transport errors are reported without masking the original execution error. Read-only base-ref resolution receives the lease abort signal.
- PostgreSQL regression tests simulate the same worker identity reclaiming its own expired task, then verify that the old token cannot heartbeat, release, or update, while the new token can proceed.
- New migration: `20261225161000_evo_engineering_task_lease_fencing.sql`. It is committed on the feature branch only; it has not been applied to live Supabase.

## Durable recovery supervisor (25 December 2026)

- Every successful engineering-task claim returns the latest bounded lease-event history (up to 100 entries), its total count, and an explicit completeness flag. The response omits worker IDs and task payloads from the history summary.
- The hosted worker runs the deterministic recovery supervisor after acquiring its new per-claim fencing token and starting the heartbeat.
- A pre-write `executing` task may resume only when the complete lease history is available, the claim count is below the three-claim ceiling, the task event chain is valid, and the exact consumed owner approval still binds to the same proposal and base commit.
- A `testing` task may finalize only when the hosted executor's full persisted-checkpoint integrity verifier accepts all test suites, sandbox evidence, branch/file bindings and timestamps.
- Missing/truncated lease history, corrupt task events, exhausted claims, missing approval, invalid checkpoints and ambiguous interruption after the write boundary are saved as `blocked` with a structured recovery reason. The worker never repeats an ambiguous write.
- The claim response extension and worker integration are committed on the feature branch only. The associated migration remains unapplied to live Supabase; hosted engineering remains disabled.

## Scheduled hosted engineering runner (25 December 2026)

- `.github/workflows/evo-hosted-engineering-worker.yml` is a five-minute scheduled, one-task-per-invocation runner with a non-cancelling concurrency group.
- The job is skipped entirely unless the repository variable `ASTRION_EVO_HOSTED_ENGINEERING_ENABLED` is exactly `true`. The runner independently checks the same flag and requires the server-side Supabase URL and backend key.
- It runs on a GitHub-hosted Linux runner, not a Codespace. It uses the existing isolated worktree adapter and unprivileged test sandbox.
- It makes no model/provider calls and requires an already persisted exact owner approval. It cannot commit, push, open a pull request, merge or deploy.
- The scheduled workflow and runner are committed to the feature branch only. The flag remains disabled; no hosted invocation, migration application or production activation occurred.
- The workflow is a durable invocation mechanism, not a continuously running process: when explicitly enabled, GitHub schedules a fresh bounded invocation every five minutes, and each invocation handles at most one task.

## Read-only hosted-worker health monitor (25 December 2026)

- `.github/workflows/evo-hosted-engineering-health.yml` runs every 15 minutes and can also be dispatched manually.
- It has read-only GitHub Actions permissions and inspects only the latest worker workflow run on `main`; it never connects to Supabase, claims a task, changes task state, or calls a model/provider.
- When hosted engineering is disabled, it reports `disabled` without querying the GitHub API or raising an alert.
- If enabled, it reports recent success, a currently active invocation, missing history, failed/cancelled runs, invalid timestamps, stuck invocations, or stale success. Unhealthy states fail the monitor job so GitHub Actions notifications can surface the issue.
- A completed success is considered fresh for 25 minutes; an active invocation is considered stuck after 12 minutes. The worker itself has a 10-minute job timeout and a five-minute schedule.
- This is operational monitoring of GitHub workflow history, not a live Supabase/database health probe. Database connectivity and staging end-to-end validation remain pre-activation requirements.
