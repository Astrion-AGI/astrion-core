# E.V.O. supervised engineering pipeline

This pipeline turns a bounded engineering objective into an owner-approved repository change and a CI-verified review result. It does not run arbitrary shell commands and it does not merge or deploy.

## Pipeline stages

1. **Inspect and plan** — collect a bounded repository snapshot, then use `engineering-planner.mjs` to produce a validated plan.
2. **Propose** — use `engineering-code-proposal.mjs` to produce complete create/update file proposals. Update proposals must reference the exact Git blob SHA from the inspected snapshot.
3. **Attach and approve** — create an engineering task, attach the plan and proposal, then record a one-time approval bound to the exact proposal SHA-256. Approval expires within 15 minutes.
4. **Preflight and apply** — `approved-execution.mjs` re-resolves the base ref and re-reads every target. It refuses stale files, create collisions, altered proposals, wrong owners, or expired/reused approvals.
5. **Atomic branch write** — `github-atomic-adapter.mjs` creates one Git tree, one commit, and one `evo/task-*` branch. It never deletes files or writes to the base branch. If a branch-create request times out after GitHub has accepted it, the executor resolves the deterministic task branch and adopts it only when its complete tree SHA matches the proposal result.
6. **Test and verify** — the task-branch push triggers the repository quality workflow on `evo/task-*`; `github-ci-evidence-reader.mjs` discovers the newest matching run for the exact commit and fetches its jobs. `ci-evidence.mjs` requires all nine named jobs to succeed for the exact execution commit.
7. **Ready for owner review** — `engineering-pipeline.mjs` moves the task to `ready_for_review` only when commit-bound CI evidence is valid.

## Runtime integration

The modules are dependency-injected so tests can use mocked adapters and production workers can supply a token-bearing GitHub adapter without exposing credentials to the model:

- `createGitHubAtomicAdapter({ token })` provides the narrowly scoped GitHub write operations.
- `beginApprovedEngineeringExecution({ task, approvedBy, baseCommitSha, baseTreeSha, adapter })` applies an already-approved proposal and moves the task to `testing`.
- `createGitHubCiEvidenceReader({ token })` provides read-only Actions run/job retrieval.
- `finalizeEngineeringTaskFromGitHub({ task, ciReader })` discovers and validates the newest matching run for the exact execution commit, then moves the task to `ready_for_review`.

The persistent worker uses the existing owner-approved `engineering_task_approve` queue lane for both phases: an owner approval executes the exact proposal, then an internal `phase=finalize` command is automatically enqueued after the durable `testing` state is saved. The internal enqueue RPC derives the requester from the private task row, is idempotent per task, and schedules the first verification attempt after a short CI-start delay. The internal enqueue RPC derives the requester from the private task row, is idempotent per task, and schedules the first verification attempt after a short CI-start delay. The execution command stores each state revision sequentially (`awaiting_approval` → `executing` → `testing`). The `executing` snapshot contains a durable branch/commit/tree checkpoint; if the next storage write fails, a retry advances that checkpoint to `testing` without repeating repository writes. Once testing is saved, the worker automatically enqueues CI finalization; pending CI and transient GitHub/storage failures receive bounded retries through the same supervised engineering queue lane. If storage fails before the checkpoint is saved, a retry reuses the deterministic task branch only after verifying its complete tree SHA. Approval expiry is checked when the one-time approval is consumed, not while an already-authorized operation is finishing. Finalization is a separate read/verify step and must be queued after the quality workflow finishes.

The GitHub token must be supplied by the trusted worker environment, never by model output or repository files. Set `ASTRION_GITHUB_TOKEN` in the protected Codespace environment. It needs repository Contents read/write for reading snapshots and creating Git objects/isolated task branches, plus Actions read for CI evidence. Do not grant workflow, administration, merge, or deployment permissions. The adapter only calls the official HTTPS GitHub API.

## Approval contract

The approval is not a general permission to write code. It must identify:

- the requesting owner;
- the exact task and current proposal hash;
- a one-time unconsumed approval record;
- an expiry no more than 15 minutes after approval.

Any change to the proposal invalidates the hash binding. Any change to the base ref or target file invalidates preflight. A fresh inspection and approval are required.

## Explicitly out of scope

- Arbitrary shell commands or local test execution by the GitHub adapter.
- File deletion, workflow/configuration/manifest/secret changes.
- Automatic pull-request creation, merge, deployment, permission changes, or secret changes.
- Treating a green CI run for a different commit as evidence for this task.

The existing quality workflow is the test authority. Opening a pull request remains a separate owner-controlled step; the executor only creates the task branch and commit. A task cannot become `ready_for_review` until the nine required CI jobs complete successfully for that exact commit.
