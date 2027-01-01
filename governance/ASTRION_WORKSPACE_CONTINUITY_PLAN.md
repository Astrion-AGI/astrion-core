# ASTRION Workspace Continuity and Codespaces Replacement Plan

**Status:** Proposed architecture and recovery checklist — not yet implemented or operational.
**Owner:** ASTRION founder
**Purpose:** Ensure ASTRION can continue engineering and research when GitHub Codespaces is unavailable, stopped, quota-limited, or lost.

## Non-negotiable continuity rules

1. The Git repository is the source of truth for committed source, tests, documentation, and reproducible configuration. A workspace is disposable.
2. Never wake, create, resume, or resize a metered workspace unless GUARDIAN has independently verified the remaining allowance and the founder has approved the spend.
3. Never treat a successful Git push as a complete backup. Preserve independent copies of repository history, release artifacts, evidence, configuration manifests, and recovery instructions.
4. Never store credentials, access keys, refresh tokens, signing keys, or production data in the repository or workspace image.
5. Every execution environment must have a documented cost ceiling, time limit, identity, allowed network access, durable checkpoint path, and shutdown condition.
6. A replacement is not accepted until a clean environment can restore the project and reproduce its required checks without relying on the original Codespace.

## Recommended multi-environment design

### 1. Portable development environment — Dev Containers

- Keep the canonical environment in version-controlled `.devcontainer/devcontainer.json` and its Dockerfile/features.
- Require pinned toolchain versions, deterministic dependency installation, and explicit non-secret environment-variable names.
- Make the same configuration usable by VS Code Dev Containers, compatible local Docker/Podman installations, and supported cloud workspaces.
- Keep local development optional; do not assume the founder's current laptop battery or Android phone can host a full Godot/browser-agent toolchain.
- Add a one-command bootstrap and a machine-readable environment health report.

**Role:** portable, reproducible development environment; not a backup by itself.

### 2. Disposable CI execution — GitHub Actions

- Use hosted runners for bounded, non-interactive jobs: lint, unit tests, integration tests with mocks, Godot headless checks, Android packaging, artifact checksums, and release manifests.
- Split large jobs into independent matrices only when they do not contend for shared resources.
- Apply explicit concurrency groups, job timeouts, cancellation rules, and artifact retention.
- GUARDIAN must check Actions usage/limits before dispatching optional or repeated workloads; never create a retry storm.
- Store test reports, logs, checksums, and build artifacts as workflow artifacts and mirror important evidence to an independent backup destination.
- Do not treat Actions as a persistent IDE, durable worker, or live authenticated browser.

**Role:** reproducible batch execution and validation.

### 3. Independent cloud workspace — provider-neutral adapter

Evaluate a second cloud development environment only after confirming its current free allowance, card requirement, inactivity policy, persistence model, geographic availability, and export path. Candidate classes include:
- Gitpod/Ona-style cloud development workspaces.
- Daytona-style portable workspaces, including a self-hosted deployment if a genuinely free host is available.
- A founder-controlled VM or machine reachable through a secure, owner-controlled tunnel.
- Other cloud IDEs only if they support repository export, Dev Containers or equivalent reproducible setup, and enforceable spending caps.

Do not assume any candidate is free, cardless, persistent, or available. Record dated evidence before adoption. No paid trial or automatic upgrade.

**Role:** alternate interactive workspace when its cost and access constraints are independently verified.

### 4. Independent durable backup

Maintain at least two copies in different control planes:
- Primary GitHub repository and its full Git history.
- Encrypted, versioned off-site repository mirror or bundle under founder-controlled storage.
- Separate backup of non-Git evidence and release artifacts, with checksums and a retention manifest.

A backup is not verified until a restore drill succeeds in an isolated environment. A successful upload or backup job alone is insufficient.

### Implemented checkpoint utility (code present; not yet run in an independent environment)

- `scripts/guardian/create-git-checkpoint.sh` exports all Git refs into a Git bundle on an absolute destination outside the repository, refuses dirty/untracked working trees and in-repository destinations, verifies the bundle, and writes a SHA-256 manifest containing the commit and ref inventory.
- `scripts/guardian/verify-git-checkpoint.sh` verifies the bundle hash against its manifest and runs Git's bundle integrity check.
- These utilities protect committed Git history only. They do not capture uncommitted files, GitHub Actions artifacts, Supabase data, runtime state, or secrets. Copying both files to a second provider and completing a clean isolated restore remain required.


## Verified alternative workspace assessment — 30 December 2026

The repository already contains a Codespaces-compatible Dev Container at `.devcontainer/devcontainer.json` and `.devcontainer/Dockerfile`. The same standard can be reused by compatible tools; the environment definition should remain provider-neutral.

| Candidate | Verified facts | ASTRION decision |
|---|---|---|
| **Google Cloud Shell + Cloud Shell Editor** | Free with a Google Cloud account; browser IDE based on Code OSS; 5 GB persistent home; 50 interactive hours/week; sessions end after 40 minutes idle or 12 hours; home may be deleted after 120 days without access. | **Best immediate interactive fallback to test.** It has real persistent home and browser editor without an announced compute bill, but it is quota-limited and not a permanent server. Must confirm the account can launch it before relying on it. |
| **DevPod** | Free/open-source client; reuses `devcontainer.json`; can target local Docker, SSH, Kubernetes, or cloud infrastructure. It does not provide the compute itself. | **Portability layer, not a hosted replacement.** Useful for moving the same environment between providers; not enough by itself while local laptop compute is unreliable. |
| **Coder Community** | Free/open-source self-hosted workspace platform; requires infrastructure the owner controls (VM, Docker, Kubernetes, or on-prem machine). | **Long-term independence option** if a reliable always-on host becomes available at no cost. No free compute is bundled. |
| **Daytona Starter** | Official pricing lists $200 one-time compute credit; $100 is tied to adding a card and $100 to email verification; usage is metered and persistent storage is separately billed. | **Not a default fallback.** Do not connect a card or start metered work. Reassess only if no-card eligibility and hard spending controls are confirmed. |
| **CodeSandbox Build** | Free plan includes browser sandboxes; VM sandboxes consume VM credits and have smaller VM limits than a full development host. | **Supplement only** for web prototypes/reproductions, not the main Godot + Playwright + Android environment. |
| **Ona Cloud (formerly Gitpod)** | Official notice says the cloud service shut down on 31 October 2026 and new signups had closed. | **Exclude.** Not a viable new Codespaces replacement. |

### Official sources checked
- Google Cloud Shell pricing: https://cloud.google.com/shell/pricing
- Cloud Shell usage quotas and limits: https://docs.cloud.google.com/shell/docs/quotas-limits
- Cloud Shell persistent storage: https://docs.cloud.google.com/shell/docs/using-cloud-shell
- Cloud Shell Editor: https://docs.cloud.google.com/shell/docs/editor-overview
- DevPod: https://devpod.sh/ and https://devpod.sh/docs/developing-in-workspaces/create-a-workspace
- Coder Community: https://coder.com/pricing and https://coder.com/docs
- Daytona pricing: https://www.daytona.com/pricing
- CodeSandbox pricing: https://codesandbox.stream/pricing
- Ona shutdown notice: https://ona.com/stories/ona-core-shutdown

**Recommended architecture:** keep GitHub as source control, use Cloud Shell as the first alternate interactive environment after an owner-authorized access check, DevPod as the portable environment adapter, GitHub Actions for bounded automated tests, and an independent off-site Git bundle plus evidence/artifact backup. None of these alone is the backup. Do not start Cloud Shell, create a Google Cloud resource, connect a payment method, or activate Daytona as part of this assessment.

## GUARDIAN workspace admission contract

Before any environment is started or any job is dispatched, GUARDIAN must produce a durable admission receipt containing:

- Provider, workspace/runner identity, repository and exact commit SHA.
- Requested operation and expected duration.
- Verified free allowance or approved spend ceiling; source and check time.
- Maximum concurrency and a hard execution timeout.
- Network and credential scopes.
- Checkpoint location and latest successful checkpoint hash.
- Stop conditions for quota uncertainty, provider errors, timeouts, unexpected spend, or missing heartbeat.

**Fail closed:** if quota or billing state cannot be verified, do not start or restart a metered workspace. Continue only with already-available, non-metered read-only work.

## Recovery procedure

1. Stop new workspace starts and optional CI dispatches when quota status is uncertain.
2. Read the repository's canonical branch, latest commit, open PRs, workflow runs, and unmerged work before making changes.
3. Retrieve the latest independent backup and verify its manifest and checksums.
4. Restore into a clean, isolated workspace from the exact recorded commit.
5. Rehydrate only non-secret configuration; obtain credentials through the approved secret manager at runtime.
6. Run a minimal smoke suite, then the full relevant test matrix within the verified resource budget.
7. Compare restored repository state and evidence hashes with the checkpoint manifest.
8. Record what was restored, what remains missing, and what was not recoverable. Do not label recovery complete until all required evidence is present.
9. Keep the original workspace untouched until the independent restore is verified.

## Candidate acceptance scorecard

A candidate environment must pass every mandatory gate before becoming a production fallback:

| Gate | Required evidence |
|---|---|
| Cost safety | Verified free allowance or explicit founder-approved ceiling; no hidden auto-upgrade |
| Portability | Rebuild from committed Dev Container / documented bootstrap |
| Persistence | Exact commit and checkpoint survive workspace deletion |
| Independence | Provider is not the sole host of source or backups |
| Security | Scoped credentials, private networking where needed, no secret export |
| Automation | Bounded jobs, timeouts, concurrency and stop controls |
| Recovery | Clean restore drill with reproducible test results |
| Exit | Complete repository, data and artifact export without vendor lock-in |

## Current state and release gates

The existence of this document and checkpoint scripts does not mean an alternative workspace or independent off-site backup has been deployed. Current recovery work must first establish:
- Exact current main SHA and all open/unmerged work.
- Whether the interrupted Codespace contained uncommitted changes; do not assume none existed.
- Independent encrypted backup and isolated restore evidence.
- A tested portable Dev Container build.
- A GUARDIAN quota-admission check that fails closed when usage cannot be verified.
- A tested CI-only path for work that does not require an interactive browser or persistent workspace.

**Production activation remains blocked** until the independent backup/restore and GUARDIAN admission controls are verified. This plan does not authorize paid services, production migrations, secret changes, or workspace starts.


## Layer 2 implementation increment — Cloud Shell recovery path (2026-12-31)

A read-only verifier is provided at `scripts/ops/verify-cloud-shell-recovery.sh`, with the procedure in `docs/operations/CLOUD_SHELL_RECOVERY_WORKSPACE.md`. It verifies Codeberg remote identity, Git object integrity, HEAD equality with mirror `main`, optional expected commit, and clean worktree state. It never pushes or accesses credentials. Official Cloud Shell free/quota/storage limits and a no-billing fail-closed rule are documented.

**Status:** implementation prepared; no Cloud Shell session has been launched and no account, quota, or billing state has been inspected. Independent compute failover and task continuation remain untested.
