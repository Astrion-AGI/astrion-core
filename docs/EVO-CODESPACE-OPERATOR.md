# E.V.O. Codespace Operator Orchestration

## Objective

Turn the existing E.V.O. workspace/code agent into a persistent, supervised engineering operator. A task should be accepted once, inspected, planned, approved, executed in an isolated worktree, tested, repaired within a fixed limit, and prepared for owner review.

## Current implementation boundary

This branch adds the deterministic task lifecycle, exact proposal approval policy, a Supabase task-store client and migration, owner-scoped task create/read queue commands, and supervised Codespaces lifecycle controls in the Browser Agent and E.V.O. workspace dashboards. Persistent state transitions are not yet connected to every code-generation, approval, test and repair step; that remains the next integration step. The verified browser navigation/planner behavior is preserved.

## Lifecycle

`queued → inspecting → planning → awaiting_approval → executing → testing`

A test failure may move the task to `repairing → testing`, with at most two repair attempts. Successful work reaches `ready_for_review`. Any phase may enter `blocked`, `failed`, or `cancelled` where the transition policy permits. Terminal states cannot silently resume.

## Supervision and safety

- Each task is bound to a repository, base ref, objective, and requesting owner.
- Plans are bounded to 20 typed steps.
- Code-generation and repair steps always require owner approval.
- Approval is bound to the exact SHA-256 proposal, owner, expiry, and one-time consumption.
- The task snapshot and event log are JSON-serializable so a later queue adapter can persist and resume them.
- No shell/eval or arbitrary command capability is introduced.
- Commit, push, pull-request creation, merge, deployment, secret writes, and permission changes are explicitly outside the autonomous worker's capability set. These remain owner-controlled operations.

## Integration sequence

1. Wire persistent task transitions, approval consumption, test/repair outcomes and recovery into the existing Supabase queue.
2. Wire queue commands to this lifecycle and existing workspace/code-agent functions.
3. Add dashboard task submission, progress, proposal review, and approval.
4. Add bounded CI/test result capture and repair retries.
5. Add owner-triggered delivery preparation and repository publication controls.
6. Add Codespaces lifecycle controls after a dedicated least-privilege token is configured.

## Verification

The accompanying tests cover state transitions, plan bounds, owner-bound approvals, expiry/one-time consumption, serialization, and prohibited external operations. CI runs these tests through the existing `evo/browser-agent/package.json` test script.
