# E.V.O. Hosted Engineering Execution Runbook

**This runbook is an activation checklist, not permission to activate the worker.**

## Current safe defaults

- `ASTRION_EVO_HOSTED_ENGINEERING_ENABLED=false`
- `ASTRION_EVO_FREE_PROVIDER_CONFIRMED=false`
- No live Supabase migration has been applied by this implementation.
- The hosted executor creates and tests temporary worktrees only.
- It does not commit, push, create pull requests, merge, deploy, contact customers, or spend money.

## Database compatibility preflight

Before the worker can attempt a task claim, it calls the service-role-only, read-only `evo_check_engineering_schema_compatibility` RPC. The worker fails closed if the RPC is unavailable, the migration registry cannot be read, the evidence is malformed, or any required version is missing.

The worker compatibility preflight requires the four fenced-write migrations plus the durable task-event-history and lifecycle-claim migrations:
- `20261225153000_evo_lease_bound_task_updates.sql`
- `20261225154000_evo_owner_task_updates.sql`
- `20261225155000_evo_command_lease_token_fencing.sql`
- `20261225161000_evo_engineering_task_lease_fencing.sql`
- `20261225170000_evo_durable_task_event_history.sql`
- `20261225180000_evo_lifecycle_task_claims.sql`
- `20261225181000_evo_lifecycle_claim_accounting.sql`

The probe migration is `20261225163000_evo_engineering_schema_compatibility.sql`. It is code on the feature branch only and has not been applied to live Supabase. The probe reports registry evidence; it does not apply migrations or change database state.


## Preconditions before any live activation

1. Review the hosted executor PR and confirm all Node and PostgreSQL CI jobs pass.
2. Confirm the target branch/ref exists and that each engineering task stores its exact base SHA at creation.
3. Apply the outstanding database migrations only after explicit owner approval and in timestamp order:
   - `20261225153000_evo_lease_bound_task_updates.sql`
   - `20261225154000_evo_owner_task_updates.sql`
   - `20261225155000_evo_command_lease_token_fencing.sql`
   - `20261225161000_evo_engineering_task_lease_fencing.sql`
   - `20261225163000_evo_engineering_schema_compatibility.sql`.
   - `20261225170000_evo_durable_task_event_history.sql`.
   - `20261225180000_evo_lifecycle_task_claims.sql`.
   - `20261225181000_evo_lifecycle_claim_accounting.sql`.
   The earlier hosted task-store/read migrations are already part of the documented production baseline; confirm the target project's migration registry before applying anything.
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

Rollback is to set `ASTRION_EVO_HOSTED_ENGINEERING_ENABLED=false` and `ASTRION_EVO_FREE_PROVIDER_CONFIRMED=false`, stop the hosted workflow, and leave any unfinished task in its persisted `queued`, `inspecting`, `planning`, `repairing`, `executing`, `testing` or `blocked` state for inspection. Do not delete task history or silently retry a failed write.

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
- The claim response extension and worker integration are committed on the feature branch only. The associated migrations `20261225170000_evo_durable_task_event_history.sql`, `20261225180000_evo_lifecycle_task_claims.sql` and `20261225181000_evo_lifecycle_claim_accounting.sql` remain unapplied to live Supabase; hosted engineering remains disabled.

## Scheduled hosted engineering runner (25 December 2026)

- `.github/workflows/evo-hosted-engineering-worker.yml` is a five-minute scheduled, one-task-per-invocation runner with a non-cancelling concurrency group.
- The job is skipped entirely unless the repository variable `ASTRION_EVO_HOSTED_ENGINEERING_ENABLED` is exactly `true`. The runner independently checks the same flag and requires the server-side Supabase URL and backend key.
- It runs on a GitHub-hosted Linux runner, not a Codespace. It uses the existing isolated worktree adapter and unprivileged test sandbox.
- It makes no model/provider calls and requires an already persisted exact owner approval. It cannot commit, push, open a pull request, merge or deploy.
- The scheduled workflow and runner are committed to the feature branch only. The flag remains disabled; no hosted invocation, migration application or production activation occurred.
- The workflow is a durable invocation mechanism, not a continuously running process: when explicitly enabled, GitHub schedules a fresh bounded invocation every five minutes, and each invocation handles at most one task.

## Read-only hosted-worker health monitor (25 December 2026)

- `.github/workflows/evo-hosted-engineering-health.yml` runs every 15 minutes and can also be dispatched manually.
- It has read-only GitHub Actions permissions and inspects only the latest worker workflow run on the same Git ref that launched the monitor; slash-separated branch names are URL-encoded and unsafe refs are rejected. It never connects to Supabase, claims a task, changes task state, or calls a model/provider.
- When hosted engineering is disabled, it reports `disabled` without querying the GitHub API or raising an alert.
- If enabled, it reports recent success, a currently active invocation, missing history, failed/cancelled runs, invalid timestamps, stuck invocations, or stale success. Unhealthy states fail the monitor job so GitHub Actions notifications can surface the issue.
- A completed success is considered fresh for 25 minutes; an active invocation is considered stuck after 12 minutes. The worker itself has a 10-minute job timeout and a five-minute schedule.
- This is operational monitoring of GitHub workflow history, not a live Supabase/database health probe. Database connectivity and staging end-to-end validation remain pre-activation requirements.

## Staging readiness audit (25 December 2026)

This is a read-only snapshot of the connected Supabase account and the ASTRION production project. It is not permission to alter production.

### Environment availability

- The connected account currently lists one Supabase project: `astrion-business-assistant` (`jrkcehrkgqxueveklpsw`, `eu-west-1`, Postgres 17.12.0.009).
- No Supabase development branches currently exist for that project.
- Creating a Supabase development branch was quoted at **$0.01344 per hour**. No branch was created because this would incur ongoing compute charges and the project budget forbids spending before revenue.
- Consequently, there is no separate Supabase staging database available. GitHub CI's ephemeral PostgreSQL integration tests are the current no-cost database validation lane; they are not a substitute for Supabase Auth/PostgREST end-to-end staging.

### Production database migration baseline (read-only verified)

The live migration registry currently ends at `20261225150511`. It contains the earlier command lease, engineering task lease, and hosted task read migrations, but it does not contain the following feature-branch migrations:

1. `20261225153000_evo_lease_bound_task_updates.sql`
2. `20261225154000_evo_owner_task_updates.sql`
3. `20261225155000_evo_command_lease_token_fencing.sql`
4. `20261225161000_evo_engineering_task_lease_fencing.sql`
5. `20261225163000_evo_engineering_schema_compatibility.sql`
6. `20261225170000_evo_durable_task_event_history.sql`
7. `20261225180000_evo_lifecycle_task_claims.sql`
8. `20261225181000_evo_lifecycle_claim_accounting.sql`

A read-only catalog inspection confirms that production still has the older worker-ID-only RPC signatures:
- `evo_heartbeat_engineering_task(text,text)`
- `evo_release_engineering_task(text,text)`
- `evo_heartbeat_command(uuid)`
- `evo_complete_command(uuid,jsonb,text)` and `evo_complete_command(uuid,jsonb,text,boolean)`

The production catalog does not yet contain the new per-claim fencing columns or the corresponding fenced engineering/command RPC signatures. Therefore, the feature-branch hosted worker must remain disabled against this production database. The four fencing migrations above are required before any future activation. The schema-compatibility probe (20261225163000), durable event-history migration (20261225170000) lifecycle-claim migration (20261225180000) and separate claim-accounting migration (20261225181000) are additional worker prerequisites. Apply the complete ordered set only after staging validation and a separate owner approval.

### Current Supabase advisor findings

- Leaked-password protection is disabled. This is a security-hardening recommendation, not a blocker to the worker schema migration.
- Four public `SECURITY DEFINER` RPCs are executable by `authenticated`: `evo_authorize_hosted_worker_wake`, `evo_enqueue_workspace_command`, `evo_get_owner_engineering_task`, and `evo_get_workspace_command`. Read-only inspection confirmed that each checks `auth.uid()` and requires the ASTRION owner membership before acting or returning owner-scoped records. The linter warning is therefore documented for deliberate review; do not revoke access blindly because the authenticated UI uses these RPCs.
- The health/security/performance advisor checks completed. No advisor result authorizes schema or auth-setting changes.

### Safe next steps without spending

1. Keep hosted engineering disabled and keep all six pending worker migrations unapplied.
2. Continue using the existing GitHub CI PostgreSQL reliability workflow to test the full migration chain and fenced RPC invariants.
3. Before any production migration, obtain a separate staging environment with a confirmed zero-cost option or explicit owner approval of the quoted hourly charge.
4. Re-run this baseline audit immediately before a future staging/production change; never rely on this dated snapshot as current state.

## PostgreSQL 17 CI alignment (25 December 2026)

- The autonomous-engineering workflow's ephemeral PostgreSQL service now uses `postgres:17`, matching the connected Supabase production project's PostgreSQL major version.
- Pushes to `feat/astrion-racing-foundation` now run the same engineering/database validation workflow, not only pull requests targeting that branch.
- The database reliability job now also executes `evo_owner_task_access.test.sql` and `tenant_isolation.test.sql`, covering owner-scoped task/command result reads and cross-tenant RLS behavior alongside queue, command fencing, engineering task fencing, legacy command shutdown and worker wake tests.
- This improves major-version and SQL regression coverage. It remains an ephemeral CI database, not a replacement for Supabase Auth/PostgREST staging.

## Concurrent task-claim regression (25 December 2026)

- The PostgreSQL 17 reliability job now starts two independent database sessions: one holds a row lock on the oldest eligible engineering task while another invokes the real claim RPC.
- The second worker must skip the locked row using `FOR UPDATE SKIP LOCKED` and claim the next eligible task. The fixture uses synthetic task records and removes its task/lease history rows in an EXIT cleanup trap.
- This checks actual multi-session row-lock behavior, beyond sequential lease tests. It runs only in ephemeral CI and does not touch the Supabase project.

## SECURITY DEFINER contract regression (25 December 2026)

- PostgreSQL 17 CI now checks every public E.V.O. `SECURITY DEFINER` function for a fixed `search_path` and rejects any such function executable by `anon`.
- Authenticated owner-facing functions remain permitted only where their function bodies enforce the caller identity and owner membership; their specific behavior is covered by owner-access SQL tests.
- A read-only catalog query against the connected production project returned no E.V.O. `SECURITY DEFINER` functions with an unpinned search path and no such functions executable by `anon`. This was inspection only; no production ACL or function changes were made.


## Autonomous lifecycle worker integration (25 December 2026)

- The worker claim lane now includes queued, inspecting, planning and repairing, in addition to the existing executing and testing states.
- Each invocation advances at most one persisted lifecycle step. The separate lifecycle recovery ceiling is 20 lifecycle_claimed events; ordinary execution recovery continues to count only claimed events and retains its stricter three-claim ceiling. Missing/truncated event or lease history still fails closed.
- The hosted runner supplies pinned Git-tree inspection, deterministic plan generation, exact-blob source reads and provider adapters. The provider adapter is dormant unless trusted configuration explicitly sets ASTRION_EVO_FREE_PROVIDER_CONFIRMED=true; the repository's current flag remains false.
- Empty/unsafe proposals stop for owner review. Every code-writing proposal still requires the existing exact, expiring, one-time owner approval.
- The migrations 20261225180000_evo_lifecycle_task_claims.sql and 20261225181000_evo_lifecycle_claim_accounting.sql are required by the schema compatibility preflight and remain unapplied to live Supabase.
- Important scheduling limitation: the repository's default branch is main, while this worker workflow currently exists only on feat/astrion-racing-foundation. GitHub scheduled workflows run from the default branch, so the five-minute schedule is not live until the workflow is separately reviewed and approved onto main. No such merge or activation has occurred.


## Owner pauses for lifecycle tasks (25 December 2026)

- If the free provider is not explicitly confirmed, a proposal adapter is unavailable, pinned inspection/planning fails, or the bounded repair allowance is exhausted, E.V.O. persists the task as blocked with a structured lifecyclePause reason.
- Blocked lifecycle tasks are not claimed again by the scheduled worker. An owner must review the reason, correct the underlying configuration/evidence, and explicitly move the task back to planning before another lifecycle attempt.
- Provider outages and malformed/empty proposals also stop for owner review rather than being retried on every five-minute wake. This avoids repeated model requests and prevents a paused task from consuming the lifecycle claim ceiling.


## Owner requeue control (25 December 2026)

- The E.V.O. dashboard now displays a requeue control only when a task is blocked with lifecyclePause.requiresOwner=true.
- Requeue requires the authenticated requesting owner, a 5–500 character explanation, and the owner-scoped update RPC. The previous pause record remains in task history with its resolution reason and timestamp.
- The control does not approve a proposal or enable the provider. For provider-related pauses, the owner must first verify the free provider and its zero-cost configuration, then explicitly requeue the task to planning.


The authenticated owner-requeue control command is enabled by migration 20261225183000_evo_owner_requeue_command.sql. It is separate from the engineering worker schema-preflight migrations and must be included in the control-plane migration rollout before the dashboard requeue button can be used. It is not applied to live Supabase.
