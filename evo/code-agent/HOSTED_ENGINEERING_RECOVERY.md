# Hosted E.V.O. Engineering Recovery

## Scope

The hosted controller can claim and execute at most one durable engineering task per invocation without starting a Codespace. It uses the existing GitHub Actions runner, the durable Supabase engineering-task store, an isolated Git worktree, and the untrusted-test sandbox.

This is not a persistent interactive browser session and does not replace the local Codespace browser agent for live authenticated browsing.

## Execution gates

Hosted engineering is fail-closed and requires all of the following:

1. The invocation is running as `hosted_controller`, not in a Codespace.
2. Repository variable `ASTRION_EVO_HOSTED_ENGINEERING_ENABLED` is exactly `true`; it defaults to disabled.
3. The service-role read-only preflight confirms the fenced lease-token column and every required claim, heartbeat, release, fenced-update, and lease-history RPC.
4. The independently running GUARDIAN process is healthy. If GUARDIAN is unavailable, no engineering task is claimed.
5. The task is in an eligible state, bound to the configured ASTRION repository, has a pinned reviewed base commit, and carries an exact consumed owner approval.

The feature flag alone cannot activate execution. A production migration and GUARDIAN readiness are also required.

## Lease and recovery guarantees

- Every claim receives a fresh opaque UUID fencing token.
- Heartbeat, release, and task snapshot updates require that exact token and an unexpired lease.
- A stale worker cannot renew, release, or persist after another claim replaces its token.
- Append-only lease events are read through a service-role-only RPC.
- The recovery supervisor validates the task event chain and complete lease history.
- Recovery is bounded to three claims. Missing history, corrupt events, missing approval, or ambiguous write-boundary evidence requires owner review.
- A task already past the write boundary is never automatically written again. Only a complete, integrity-verified persisted test checkpoint can be finalized without repeating writes.

## Workspace and test isolation

- The runner fetches and verifies the exact reviewed base ref before execution.
- Changes are applied only to an isolated task worktree.
- Fixed regression suites run in the unprivileged network-isolated sandbox; successful evidence must prove UID 65534 and loopback-only networking.
- The worktree is removed after test evidence is recorded.
- Sandbox or base-ref verification failure blocks the task.

## Explicitly prohibited

The hosted executor does not create commits, push branches, open pull requests, merge, deploy, change permissions, write secrets, contact customers, or make purchases. Owner review remains required after successful tests.

## Production activation status

This change stages the implementation only. It does not apply the Supabase migration, enable the repository variable, activate DMP, or alter production data. Production activation remains blocked until an independent production backup and isolated restore are verified, the migration is reviewed against the live schema, and GUARDIAN is independently healthy.


## ASTRION CONTINUUM session evidence

The hosted controller writes one append-only CONTINUUM `started` event and, on controlled exit, one `completed` event per workflow invocation. A later invocation marks a start without a terminal event as `interrupted` only after the 15-minute detection window; it records the detection time and explicitly states that the exact interruption time is unknown. Separate invocations are never joined into one continuous session.

Each completed event records measured duration, command/task outcomes, recovered checkpoints, DMP work, GUARDIAN state, persistent-store verification, and the run's bounded stop reason. These are invocation metrics, not proof of mission completion or independent validation. The record ledger is append-only and service-role-only.

The 28-minute session remains the motivating demonstrated baseline. This controller does not launch 1-, 3-, 6-, or 12-hour endurance challenges. Those targets remain gated on preceding safe, affordable, independently verified performance; no additional runner spend or paid provider use is authorised by this change.


## CONTINUUM record and challenge policy

The append-only session-event ledger is distinct from the versioned performance-record ledger. A performance record stores its metric, measurement method, start/end criteria, environment, resource consumption, evidence-package SHA-256, limitations, safety/affordability assessment, verification status, and independent-review status. A record marked `verified` is rejected unless its evidence hash is present and independent review passed. New versions append; existing versions are never overwritten.

The challenge planner proposes only the next initial target (1, 3, 6, then 12 hours). It blocks if the 28-minute baseline is not present as a verified, safe evidence-backed record; if measured affordability is missing; or if a single continuous runtime, checkpoint recovery, and independent monitoring have not been verified. Separate scheduled invocations are never aggregated into one endurance record. The planner never starts a challenge or authorises paid spend; each eligible proposal still requires separate owner approval.

Current capability is bounded to at most four minutes per hosted-controller invocation. The current deployment therefore does **not** qualify for a one-hour continuous challenge. The CI performance records are synthetic fixtures used only to test ledger semantics; they are explicitly not ASTRION achievements.
