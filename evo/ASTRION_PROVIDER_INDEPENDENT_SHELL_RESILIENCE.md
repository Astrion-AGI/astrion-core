# ASTRION Provider-Independent Shell Resilience Architecture

**Status:** Proposed architecture and gated rollout. This document does not activate a new provider, change production secrets, apply database migrations, or retire existing execution paths.
**Decision:** Codespaces must not be a runtime dependency. GitHub Actions is a bounded execution adapter, not ASTRION's permanent home or sole control plane.

## 1. Resilience objective

ASTRION must continue to preserve its source, recover its state, and resume safe engineering work if any one of these becomes unavailable: GitHub/Codespaces, a hosted runner, a cloud account, a database, a model provider, a worker process, or the founder's laptop.

The design must avoid replacing one single point of failure with another. "Shell-first" means portable, bounded Linux processes and reproducible task contracts; it does not mean relying on one vendor's shell product.

## 2. Target architecture

### A. Portable execution layer

- Package each engineering task as a versioned, bounded shell job with a declared input manifest, output manifest, resource ceiling, deadline, and deterministic exit status.
- Keep the worker runtime portable across standard Linux environments. No task may require a Codespace-specific filesystem, hostname, session, or long-lived terminal.
- Use GitHub-hosted Actions only for short, stateless jobs and CI where available. Treat every runner as disposable; persist checkpoints and outputs before exit.
- Keep a provider-neutral worker adapter so an independently operated Linux runner can claim the same task contract without changing agent logic.
- Keep Google Cloud Shell as an optional manually started recovery/inspection client only. It is not a durable daemon, guaranteed free compute, or the sole fallback.
- Do not enable a new cloud runner until its free quota, billing behavior, regional availability, data handling, suspension policy, and owner-controlled recovery have been verified. No card, paid fallback, or spend is assumed.

### B. Independent source-code recovery

- Keep the current GitHub repository as the collaboration/PR surface during migration, not the only recoverable copy.
- Maintain at least one full-history mirror on an independently administered Git host, with a separately held owner credential. Verify refs, tags, object integrity, and mirror freshness automatically.
- Keep the mirror read-only from routine agents. A controlled recovery procedure may promote it only after verifying the latest known-good commit and checking for divergence.
- Preserve release bundles and critical build artifacts separately from temporary runner artifacts. Record SHA-256 hashes and source commit IDs.
- Never store credentials, private keys, or unencrypted secrets in either Git remote.

### C. Independent durable state and audit

- Treat the task queue, lease records, checkpoints, approvals, and audit events as separate from any runner's local disk.
- Use append-only, versioned event records with task ID, owner, worker identity, lease token hash/reference, input/output hashes, timestamps, status transitions, and recovery decision.
- Use token-fenced leases, bounded heartbeat renewal, idempotency keys, and explicit stale-worker rejection. Never replay an ambiguous external side effect.
- Back up state to an independently controlled destination. Encrypt backups before transfer; keep decryption material under owner control and separate from the backup provider.
- Prove isolated restore from a real backup before declaring the layer operational. A CI fixture or same-database snapshot is not an independent restore test.

### D. Independent control and approvals

- Guardian remains outside the specialist-agent roster and fails closed when its health, identity, audit persistence, or policy decision is unavailable.
- Separate worker identity from owner identity. Workers receive narrowly scoped, revocable, short-lived credentials; no service-role or owner token is distributed to shell jobs.
- Owner approvals are one-use, task-bound, action-bound, expiring, and independently auditable.
- No agent or runner may self-approve merge, deploy, publish, send, purchase, delete, change access, apply production migrations, or spend money.
- No secret or credential may be printed in logs, artifacts, command arguments, task payloads, or audit events.

### E. Provider and model independence

- Keep model providers behind adapters. Missing credentials, quota exhaustion, malformed output, or provider outage must stop or route only to another explicitly approved free provider.
- Never silently fall back to a paid API or claim a review occurred when it did not.
- Preserve a deterministic non-LLM recovery path for repository inspection, integrity checks, and safe task-state reporting.

## 3. Failure behavior

| Failure | Required behavior |
|---|---|
| Codespaces blocked or unavailable | No interruption to the portable hosted job path; no attempt to start or pay for a Codespace. |
| GitHub Actions unavailable | Queue work durably; an independently provisioned runner can claim the same bounded task contract. |
| GitHub repository unavailable | Recover from the verified independent full-history mirror; reconcile before any write. |
| One cloud runner/account suspended | Revoke its worker identity; resume only from verified checkpoint on another approved runner. |
| Queue/database unavailable | Stop new claims and all side effects; preserve local signed/hash-verified evidence for later reconciliation. |
| Worker crashes or lease expires | Reject stale completion; recover from append-only events and last verified checkpoint. |
| Model provider fails or quota ends | Mark provider stage unavailable; no fabricated output and no paid fallback. |
| Guardian or audit path unavailable | Fail closed for execution and all consequential actions. |
| Backup restore fails | Declare recovery layer unhealthy; do not claim redundancy until a separate restore passes. |

## 4. Rollout sequence

### Phase 0 — inventory and freeze risky dependencies
- [x] Record that Codespaces is unavailable due to the account's current free-usage/budget block.
- [x] Identify existing hosted-shell, lease-renewal, cloud-shell pairing, and hosted-operations foundations.
- [ ] Inventory every workflow, agent, mission, database job, and browser task that still assumes a Codespace.
- [ ] Label every execution path as verified, proposed, or unavailable; do not infer deployment from merged code.

### Phase 1 — make jobs portable
- [ ] Define and test a common task envelope and worker adapter.
- [ ] Convert each bounded engineering/test task to run from a clean Linux checkout without Codespaces.
- [ ] Store checkpoints and artifacts outside the runner and verify hashes before resumption.
- [ ] Run a representative test matrix on GitHub-hosted Actions without invoking paid services.

### Phase 2 — create independent recovery copies
- [ ] Select a second Git host only after confirming account access, exportability, and a workable no-cost path.
- [ ] Create and verify a full-history mirror, including tags and all required branches.
- [ ] Add a non-destructive mirror freshness/integrity check and documented promotion procedure.
- [ ] Select an independent encrypted backup destination and owner-held key procedure.
- [ ] Perform a real isolated restore and document its measured recovery point and recovery time.

### Phase 3 — independent shell worker
- [ ] Provision a second runner only after no-cost limits and suspension/billing behavior are confirmed.
- [ ] Pair it with a revocable device identity and narrow task allowlist.
- [ ] Verify lease fencing, duplicate delivery, crash recovery, cancellation, credential revocation, and audit continuity.
- [ ] Demonstrate one approved low-risk task on each runner using the same task envelope.
- [ ] Do not add a persistent always-on service until its cost, monitoring, and recovery are proven.

### Phase 4 — migrate agents and missions
- [ ] Migrate E.V.O. engineering tasks first, then each specialist role and each mission independently.
- [ ] Keep the old route read-only/available for comparison until the new route passes acceptance.
- [ ] Preserve VIE's supervised browser interaction as a distinct capability: a disposable shell runner is not a persistent authenticated browser session and must not bypass platform challenges.
- [ ] Retire Codespaces assumptions only after every dependent workflow has a tested alternative.

## 5. Security and durability acceptance gates

ASTRION is not considered resilient merely because a workflow runs in Actions. The following must be demonstrated:

1. **Single-provider outage drill:** disable one execution provider and complete a safe test task on another without losing state.
2. **Source recovery drill:** restore a full-history repository from the independent mirror and verify object integrity and expected commit ancestry.
3. **State recovery drill:** restore encrypted task/audit data into an isolated destination and verify hashes, owner identity, and event continuity.
4. **Crash/lease drill:** terminate a worker mid-task; prove stale tokens cannot complete, overwrite, or duplicate the task.
5. **Credential drill:** revoke one worker and prove it cannot claim, heartbeat, or complete tasks.
6. **Guardian drill:** stop Guardian/audit dependencies and prove execution fails closed.
7. **Cost guard:** prove no unapproved paid provider, metered browser session, runner upgrade, or unexpected billing path can start.
8. **Mission acceptance:** each agent and mission has a separately verified shell entrypoint, tests, checkpoint/resume behavior, and truthful status.

## 6. Current known foundations and gaps

Existing repository foundations include `evo/cloud-shell-agent/`, hosted repository operations, task lease renewal, queue/lease code, and staged CONTINUUM/recovery work. These are useful components, not proof that the full target architecture is deployed.

Known gaps that remain release blockers:
- The durable hosted queue consumer and independent runtime are not fully verified.
- The Cloud Shell bridge requires its migration, dashboard deployment, and a live pairing/task round-trip; Cloud Shell itself is not a persistent worker guarantee.
- Production backup and isolated restore are not yet proven.
- The independent full-history Git mirror is not yet verified.
- The production Guardian/DMP/CONTINUUM path and one-use approval lifecycle require end-to-end validation.
- Agent and VIE video-analysis readiness remains separate; shell migration alone does not solve authenticated YouTube viewing or vision inference.

## 7. Non-negotiable operating rules

- No Codespaces dependency for routine or critical work.
- No single Git host, cloud provider, database, worker, model provider, or device is allowed to be the only recovery path.
- No provider is described as free or durable until its current limits and behavior are tested.
- No production migration, secret rotation, provider provisioning, spending, merge, deployment, or destructive operation without the required explicit owner approval.
- Preserve all existing branches, PRs, commits, artifacts, and task history during migration.
- Report progress with evidence: proposed, implemented, CI-tested, live-tested, independently restored, and deployed are distinct states.
