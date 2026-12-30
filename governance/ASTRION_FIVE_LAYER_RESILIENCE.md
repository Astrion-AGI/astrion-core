# ASTRION Five-Layer Resilience Architecture

**Status:** Proposed architecture; implementation and recovery claims require evidence.
**Scope:** All ASTRION repositories, development workspaces, agents, data stores, build systems and research/product missions.
**Governance:** The ASTRION Foundational Charter and Law Zero remain authoritative. This document adds resilience requirements; it does not grant permission to merge, deploy, publish, spend money, or perform destructive actions.

## Objective

No single workspace, compute provider, repository host, agent process, credential, or data-store failure should destroy ASTRION work or permanently stop authorised development.

Resilience means independently recoverable source, compute, configuration, task state and data—not merely multiple clones. Replicas must never become competing sources of truth.

## Canonical authority and invariants

1. The designated canonical repository and its protected default branch remain the source of truth for accepted source code.
2. Mirrors are recovery replicas. They must not automatically push changes back to the canonical repository.
3. Each worker uses an isolated workspace and task branch. Concurrent workers must not write to the same working tree or branch.
4. Before resuming, a worker must reconcile canonical commit, task branch, checkpoint, uncommitted changes and artifact hashes. Unknown or conflicting state fails closed.
5. Never discard uncommitted work during failover. Preserve it as a patch/bundle or recoverable workspace snapshot before switching environments.
6. No automatic merge, release, deployment, payment, external submission, deletion, credential rotation or production mutation. Existing human approval gates remain mandatory.
7. Secrets are never copied into Git, repository mirrors, logs, task artifacts or plaintext backup manifests. Recovery uses provider-native secret stores and explicit owner-controlled re-pairing.
8. Do not claim a layer is operational until its acceptance test has passed and evidence is recorded.

## Five resilience layers

### Layer 1 — Source and repository independence

- Maintain the canonical repository plus at least one independently hosted, access-controlled or public-appropriate Git mirror.
- Mirror all required branches, tags and Git objects on a schedule and after accepted canonical updates.
- Keep a machine-readable mirror manifest with provider, repository URL, canonical commit SHA, mirror commit SHA, last successful sync time and verification result. Do not include credentials.
- Verify mirror equivalence by comparing refs and commit/object reachability; alert on lag, missing refs or divergence.
- Preserve releases, decision records, governance documents, workflow definitions and recovery instructions.
- Restore by cloning the mirror into a fresh workspace, verifying the expected commit, then reconnecting to canonical only after ownership and divergence checks.

**Acceptance:** From a clean environment with canonical host access unavailable, clone the independent mirror, verify commit and tags, run repository integrity checks, and recover a selected approved task without losing history.

### Layer 2 — Compute and workspace independence

- Maintain multiple interchangeable workspace adapters (initial candidates: GitHub Codespaces, Google Cloud Shell, and a portable Coder/DevPod-compatible environment where compute is available).
- Treat hosted CI runners as disposable job workers, not persistent workspaces.
- Each environment must declare its provider, region, runtime limits, persistence guarantees, network policy, installed toolchain and cost status.
- Select a healthy environment using capability and policy checks, not provider preference alone.
- A workspace is not considered independent if it relies on the same unavailable identity provider, repository host, network path or single credential without a fallback.
- Do not provision paid compute or trigger metered usage without explicit founder approval.

**Acceptance:** Deliberately make the primary workspace unavailable; open a second environment, restore the task checkpoint and continue an approved non-destructive test without relying on the primary workspace.

### Layer 3 — Reproducible environments and validation

- Version devcontainer, toolchain, dependency and build definitions alongside source.
- Pin critical tool versions and dependency lockfiles; document supported alternatives.
- Provide one documented bootstrap path per supported environment.
- Run deterministic tests, lint, security checks and build smoke tests before a worker marks an artifact ready.
- Record exact commit SHA, tool versions, commands, exit status and artifact checksums.
- Treat provider-specific differences as explicit adapters; do not silently weaken tests when a tool is unavailable.

**Acceptance:** Build and run the same defined validation suite in two independent environments from the same commit and compare results. Any unexplained mismatch blocks promotion.

### Layer 4 — Agent, task and execution continuity

- Persist task ID, owner/approval scope, objective, branch, base SHA, current SHA, status, last verified checkpoint, artifacts, test evidence, retry count and exact next action.
- Checkpoint before risky operations and after each meaningful verified milestone.
- Use idempotency keys and leases for task claims. Expired leases may permit reassignment only after checking for a still-running worker and reconciling its workspace.
- Workers may create branches, commits and draft proposals within their authorised scope; merge, deployment and external side effects remain approval-gated.
- On interruption, mark the task interrupted, preserve logs/artifacts, reconcile repository state, then resume from the last verified checkpoint. Never infer success from a missing process.
- Keep append-only audit events for assignment, checkpoint, recovery, approval and completion.

**Acceptance:** Interrupt a non-production test task mid-run, recover it in another environment, prove no duplicate side effects occurred, and complete from its last verified checkpoint.

### Layer 5 — Data, credentials and disaster recovery

- Inventory critical data and classify it: source, task state, agent knowledge, research artifacts, databases, build artifacts, configuration and secrets.
- Define recovery point objective (RPO) and recovery time objective (RTO) per data class before production use.
- Back up data to an independent failure domain; encrypt backups and restrict restore permissions.
- Verify backup integrity with checksums and periodic restore drills. A backup is not valid merely because an upload succeeded.
- Keep secrets outside source and backups; document owner-controlled recovery/re-pairing and revocation procedures.
- Maintain a minimal offline recovery runbook and a signed or hash-verified inventory of critical artifacts.
- For Supabase or other hosted data stores, document export, schema/migration recovery and restore procedures; do not assume free-tier automatic backups exist.

**Acceptance:** Restore a representative non-production dataset and schema from an independent backup, verify integrity and access controls, and record actual RPO/RTO. No production restore drill without explicit approval.

## Failure response protocol

1. **Detect:** identify provider/workspace/repository/data/agent failure and capture timestamp and evidence.
2. **Contain:** stop new writes from the affected worker; do not delete or overwrite its workspace.
3. **Preserve:** capture branch refs, uncommitted diff, task checkpoint, logs and artifact hashes where accessible.
4. **Select:** choose an independent healthy environment and verify its identity, toolchain and cost policy.
5. **Reconcile:** compare canonical and replica refs, task state and artifacts. Stop on unexplained divergence.
6. **Resume:** continue only from the last verified checkpoint and within the original approval scope.
7. **Validate:** run the relevant test suite and record results.
8. **Learn:** record root cause, recovery time, data loss (if any), and preventive action.

## Implementation sequence

1. Inventory current repository, Codespaces, hosted workflows, Supabase data, agent state, artifacts and credentials.
2. Implement and verify the independent repository mirror and restore procedure.
3. Add a second no-cost workspace path and verify failover without provisioning paid resources.
4. Standardise reproducible workspace definitions and cross-environment validation.
5. Integrate checkpoint/reassignment into E.V.O. with fail-closed leases and audit evidence.
6. Add independent backups, restore drills and documented RPO/RTO.
7. Run an end-to-end disaster-recovery exercise and publish a truthful evidence report.

## Resilience status ledger

Every layer must be tracked as **not started**, **in progress**, **implemented**, **tested**, or **verified**. Do not mark a layer complete based only on documentation, successful CI, a mirror push, or an untested backup.

Current status (2026-12-31; evidence refreshed after PR #557 merge):
- **Layer 1 — in progress; first sync tested successfully.** The Codeberg destination and three GitHub Actions secrets are configured. The post-merge run [52863122808](https://github.com/Astrion-AGI/astrion-core/actions/runs/52863122808) completed successfully: credential preflight, branch/tag push, and remote object-ID verification all passed. Canonical merge commit: `ece3d6e9ec18f5749cd58f9eeb9d238343b2284a`. A clean independent clone/restore drill and recovery-task test remain outstanding; therefore Layer 1 is not yet verified.
- **Layer 2 — in progress; candidate assessed, failover untested.** Codespaces and hosted CI exist. The workspace continuity plan identifies Google Cloud Shell as the first alternate workspace candidate and DevPod as a portability adapter. No alternate workspace has been launched or admitted; account access, persistence and no-cost constraints must be checked before use.
- **Layer 3 — in progress; baseline exists, reproducibility not tested across providers.** A Dev Container and lockfile-based project workflows exist, but the current Dev Container still uses mutable image/feature references and installs Playwright during creation. Pinning and two-environment comparison remain.
- **Layer 4 — in progress; components exist, recovery not demonstrated.** E.V.O. task/checkpoint and hosted-worker components exist. Cross-environment interruption recovery, lease reconciliation and duplicate-side-effect testing remain.
- **Layer 5 — in progress; procedure documented, no verified backup.** The DMP independent backup/restore runbook exists, but no independent database export, off-provider backup or isolated restore evidence has been recorded.

## Explicit non-goals

- No promise of zero downtime or zero data loss.
- No uncontrolled multi-master Git synchronization.
- No hidden paid resources or automatic subscription upgrades.
- No storing credentials in mirrored repositories.
- No bypass of platform access controls, human approvals, or provider security policies.
