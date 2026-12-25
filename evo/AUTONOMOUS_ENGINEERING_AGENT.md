# E.V.O. Autonomous Engineering Agent

**Status: policy kernel, durable recovery supervisor, owner review feed and disabled-by-default hosted runner implemented; live activation is intentionally disabled.**

## Mission

E.V.O. should make measurable engineering progress without requiring the founder to supervise every read, analysis, test, or retry. It must stop only at a genuine approval, credential, quota, safety, or real-device boundary.

The system is designed as a durable, resumable workflow rather than a continuously thinking model. A scheduled or event-triggered worker claims one bounded task, performs a finite unit of work, records evidence and state, then exits. The next run resumes from persisted state.

## Existing ASTRION foundation

The repository already contains:
- Supabase-backed engineering task snapshots with optimistic revisions and append-only task events.
- A private command queue with atomic worker claims, leases, bounded retries and audit events.
- Provider-neutral model adapters and a bounded code proposal/repair generator.
- A file allowlist, exact Git blob SHA checks, isolated Git worktrees and fixed test-suite runners.
- Immutable existing regression tests for autonomous proposals; E.V.O. may add new test files but cannot rewrite existing test files to weaken the trusted baseline.
- An unprivileged test sandbox that runs proposed test code as UID 65534 with a strict environment allowlist, excluding Git metadata, environment files, secret directories and symlinks.
- A one-use owner approval bound to the exact code proposal hash, base ref and base commit.
- A hosted GitHub Actions controller and a separate Codespaces browser/workspace worker.
- A Codespaces-independent hosted engineering executor with disposable worktrees, fixed test suites, durable task leases and crash recovery.

The remaining gap is controlled operational activation, live database health verification and full end-to-end staging validation. A read-only GitHub Actions health monitor detects missing, failed, stuck or stale worker invocations and follows the workflow's actual ref. The disabled-by-default hosted runner now has a durable lifecycle adapter for queued, inspecting, planning and repair tasks, plus the fenced execution/recovery lane. It advances at most one step/task per invocation; deterministic inspection/planning do not require a provider, while code proposals remain gated by explicit zero-cost provider confirmation and exact owner approval before writes. It is not activated: feature flags remain off, the new migrations are not deployed to live Supabase, and the worker workflow is not on the repository's default main branch.

## Autonomy kernel

`evo/code-agent/autonomy-kernel.mjs` is the deterministic policy boundary used to govern future workers. It does not call a model, access the network, or execute code.

It provides:
- Mission validation restricted to `Astrion-AGI/astrion-core`.
- A fixed writable-root contract: `agents/`, `evo/`, `product/`, `research/`, and `prototype/`.
- State-aware next-step selection, so a worker cannot skip task lifecycle gates.
- Zero-cost provider allowlisting (`groq` and `gemini`) with explicit free-tier confirmation; deterministic mock mode is always safe.
- Exact, consumed owner approval for isolated file writes.
- A separate exact owner approval for publishing a pull request.
- Hard denial of merges, deployments, external communications/submissions, spending, secret/permission changes, deletion, dependency installation and CI workflow modification.
- Bounded task, runtime, file, model-call, repair and retry limits.
- Retries only for idempotent repository reads, never code writes or external actions.

The free-provider confirmation must come from trusted server-side configuration and must reflect the provider's current quota and pricing. A model name or API key alone is not evidence of a free tier. If the worker cannot prove zero cost, it must stop before making the provider request.

## Target execution lifecycle

1. **Wake:** a low-cost event or scheduled trigger starts a short-lived hosted runner. It never assumes that a Codespace is online.
2. **Claim:** the worker atomically claims one eligible task using a lease and records its worker identity.
3. **Inspect:** it reads the configured repository/ref and relevant allowlisted files. Repository content is untrusted input.
4. **Plan:** it creates a small, testable plan and identifies acceptance criteria.
5. **Propose:** a configured zero-cost model may produce a bounded proposal. No file is changed at this stage.
6. **Approval gate:** the founder approves the exact proposal hash. If the hash, base commit, owner, expiry or scope changes, approval is invalid.
7. **Execute:** the hosted runner creates a temporary isolated worktree, applies only approved create/update operations and never edits the checkout's original working tree.
8. **Verify:** fixed repository-owned tests, syntax checks, security checks and diff checks run. At most two evidence-based repair proposals are permitted, each requiring the appropriate approval.
9. **Review gate:** the system records a patch, test evidence and risk summary. A separate owner approval is required before creating a pull request.
10. **Stop safely:** merge, deployment, customer contact, external submission, spending and secret/permission changes remain unavailable to the autonomous worker.

## Operational invariants

- One task per worker invocation; bounded runtime; durable progress between invocations.
- At most 20 changed files, 200 KB per file, 1 MB per task.
- No arbitrary shell commands, eval, package installation, dependency or lockfile changes.
- Legacy Codespace `workspace_apply` and `workspace_test` queue commands are retired. Codespaces may provide optional read-only status/source inspection, while all engineering writes and tests use the hosted approval-gated path.
- Existing `*.test.mjs` files are create-only for autonomous proposals. Regression tests may be added but not rewritten; existing tests can be changed only through a separately reviewed human-authored change.
- No secrets, credentials, browser cookies, customer data or private account content in prompts, logs, artifacts or repository files.
- Treat web pages, model output, issue text, commit messages and repository files as untrusted data.
- Use optimistic task revisions and idempotency keys; never process the same approval twice.
- Retry only idempotent reads on transient failures. Never automatically replay writes, navigation, approvals or external actions.
- Record a bounded audit event for every claim, transition, proposal, approval, test, retry and terminal outcome.
- Run proposed test code in a disposable copy under UID 65534 with only `PATH`, isolated `HOME`/temporary paths, `CI`, `NODE_ENV` and the read-only Playwright browser cache path. The sandbox runs in a Linux network namespace with loopback only; external network access is blocked and covered by an integration test.
- Stop and request founder action if provider cost/quota cannot be verified, a secret is missing, a policy check fails, the base ref changes, tests cannot be trusted, or a real-device test is necessary.
- Never claim a task succeeded unless the persisted result and test evidence confirm it.

## Phased implementation and release gates

### Phase 1 — policy and invariants
- [x] Add a deterministic autonomy policy kernel.
- [x] Define the allowed action matrix and separate approval scopes.
- [x] Add unit tests for state transitions, zero-cost provider gating, approvals, forbidden actions and bounded retries.
- [x] Integrate the kernel into hosted code-proposal and repair provider gates.
- [x] Remove legacy Codespace write/test commands; the remaining Codespace lane is read-only and has no autonomous engineering write path.
- [x] Add adversarial tests proving untrusted task, repository, browser-page, model-output and test-evidence content cannot override the policy.
- [x] Run proposed tests in a temporary copy as an unprivileged user with no worker credentials in its environment.
- [x] Disable external network access from the test sandbox; retain loopback-only access for local server tests.

### Phase 2 — Codespaces-independent execution
- [x] Implement a hosted temporary-worktree executor using the GitHub Actions workspace.
- [x] Bind execution to the exact approved proposal, base ref, base commit, branch and owner.
- [x] Run fixed repository-owned test suites in the ephemeral runner and persist bounded evidence.
- [x] Add durable task leases, heartbeat, stale-lease recovery and crash-resume tests.
- [x] Keep branch publication behind a separate owner approval.

### Phase 3 — durable low-cost orchestration
- [x] Implement an owner-authenticated Supabase-to-GitHub Actions event wake path; retain the scheduled worker as fallback until end-to-end activation is verified.
- [ ] Configure `ASTRION_GITHUB_WORKFLOW_DISPATCH_TOKEN`, deploy the updated Supabase API/migrations, and verify a real event wake before reducing the schedule.
- [ ] Measure included GitHub Actions minutes and Supabase usage before changing schedule frequency.
- [x] Prevent implicit Codespace starts: workspace status/read commands never enqueue a start; only an explicit owner-issued `codespaces_start` command can wake it.
- [x] Add stale-task detection, dead-letter review and a founder-facing task activity/recovery review feed.
- [x] Add a read-only GitHub Actions health monitor for missing, failed, stuck and stale worker invocations. Live database health checks and end-to-end staging validation remain open.

### Phase 4 — quality and independent review
- [ ] Add a second independent code/math review gate, enabled only when a zero-cost provider is explicitly configured.
- [ ] Add deterministic replay and regression benchmarks.
- [ ] Add an SBOM/dependency/license review for any proposed third-party reuse.
- [ ] Verify recovery from provider outage, malformed model output, rate limiting and partial worker failure.

### Phase 5 — controlled release
- [ ] Complete end-to-end phone acceptance with one consolidated test.
- [ ] Complete tenant-isolation, secret-handling, backup/restore and privacy review.
- [ ] Obtain explicit founder approval before enabling live hosted execution or changing Supabase deployment state.
- [ ] No automatic merge or production deployment.

## Current release status

The policy kernel and hosted execution engine are implemented on `feat/evo-hosted-engineering-executor`. The hosted worker now has a path to:
- Claim one persisted lifecycle (queued, inspecting, planning, repairing) or execution (executing, testing) task using a three-minute database lease.
- Heartbeat the lease while it works and allow another scheduled run to recover an expired lease.
- Fetch and verify the exact task base ref and SHA; source snapshots are read directly from that pinned Git commit, without a Codespace.
- Create a disposable isolated Git worktree, apply only the owner-approved proposal, run fixed tests concurrently, persist bounded evidence, and clean up the worktree.
- Preserve failed test output and support up to two owner-reviewed repair proposals before blocking the task.
- Resume safely if the worker stops after test evidence is saved.
- Stop at `ready_for_review`; it does not commit, push, create a pull request, merge or deploy.

The hosted execution feature flag `ASTRION_EVO_HOSTED_ENGINEERING_ENABLED` is intentionally not set, and the new Supabase migrations have not been applied to the live project. Model proposals and repairs also require the separate `ASTRION_EVO_FREE_PROVIDER_CONFIRMED=true` flag. Therefore this branch contains the implementation but has **not** activated unattended live execution, made model API calls, or changed the live database. Activation requires successful CI, a review of the deployment prerequisites, and explicit founder approval.

This is an engineering milestone, not a claim that E.V.O. is already permanently running or fully autonomous.
## Autonomous lifecycle worker integration (25 December 2026)

- The hosted worker can now claim non-writing lifecycle states and advance one persisted step under the same per-claim fencing token used for execution. Lifecycle claims are audited as lifecycle_claimed and do not consume the separate three-claim execution-recovery budget.
- Repository inspection uses the task's exact pinned base commit; deterministic planning does not call a model provider.
- Code and repair proposals remain disabled unless trusted configuration explicitly confirms a zero-cost Groq/Gemini provider. Each proposal is persisted for exact owner review before any code write.
- The lifecycle claim and separate claim-accounting migrations are part of the schema compatibility preflight and are not applied to live Supabase. The worker remains disabled and the workflow is not on the repository's default branch, so no scheduled live operation is active.

## Engineering-task per-claim fencing (25 December 2026)
- Every engineering-task claim now receives a fresh opaque `lease_token`, independent of `lease_owner` / worker ID. Reusing a GitHub runner identity cannot make an old invocation current again.
- Heartbeat, release, and snapshot updates require the exact token. Old worker-ID-only heartbeat/release RPCs and the earlier worker-ID-only leased-update RPC are revoked from `service_role`.
- The hosted worker requires the token returned by the claim, passes it to every write/release, and runs a real default heartbeat every 45 seconds against the three-minute lease. A refused or failed heartbeat aborts the worker; overlapping heartbeats are prevented.
- Release transport errors are reported without masking the original execution error. Read-only base-ref resolution receives the lease abort signal.
- PostgreSQL regression tests simulate the same worker identity reclaiming its own expired task, then verify that the old token cannot heartbeat, release, or update, while the new token can proceed.
- New migration: `20261225161000_evo_engineering_task_lease_fencing.sql`. It is committed on the feature branch only; it has not been applied to live Supabase.


## Durable owner pauses (25 December 2026)

- Provider-not-confirmed, source/inspection errors, invalid plans, missing adapters, failed proposal generation and exhausted repair attempts are persisted as blocked with a bounded lifecyclePause reason.
- Blocked tasks are excluded from future claims until the owner explicitly requeues them after resolving the cause. The worker does not retry provider failures every scheduled wake.


## Owner requeue UI (25 December 2026)

- The dashboard exposes an owner requeue action only for lifecycle-paused tasks. It requires the original requesting owner and a bounded reason, preserves the pause audit record, and returns the task to planning.
- Requeue does not enable a provider, consume a code approval, or authorize code writes. Provider-related pauses must be resolved before the owner requeues.


The owner requeue action is wired end to end through the dashboard, auth-client, strict control protocol, hosted controller command queue and owner-scoped task-store update. Migration 20261225182000_evo_owner_requeue_command.sql is required for the control command lane and remains unapplied to live Supabase.
