# E.V.O. supervised coding agent

## What this branch implements

E.V.O. can now be given a bounded file-change task through the authenticated E.V.O. dashboard. The Codespaces control worker can create a separate Git worktree, write the approved files there, inspect diffs, read allowlisted files, and run fixed Node test suites.

This is a controlled workspace agent, not an unrestricted shell agent and not yet a production coding system.

## Phone-first workflow

1. Sign in to the E.V.O. shared workspace.
2. Open **Codespace workspace controller**.
3. Inspect the existing Codespace state or read a permitted project file.
4. Register a bounded task and select 1–8 relevant source files. For Racing, paths are restricted to `games/astrion-racing/`.
5. Groq creates a structured 3–12 step plan and bounded code proposal. OpenRouter, CLōD and Cloudflare independently review the same exact source snapshot, plan hash and proposal hash. Any incomplete plan, dissent or missing evidence blocks attachment.
6. Review the proposal and explicitly approve it. Approval binds the normalized code proposal hash, combined plan/source/evidence/proposal artifact hash, exact base commit, task ID, branch, owner identity, expiry and one-use nonce.
7. The Codespaces worker creates a detached worktree from the exact reviewed base commit and creates the isolated task branch there.
8. E.V.O. writes only the approved proposal, with expected Git blob SHA checks. Repairs use the same four-provider review gate and must match the exact previous proposal in the isolated worktree.
9. Run the fixed `code-agent` or `browser-agent` Node test suite and inspect the worktree diff. Godot regression validation remains a GitHub Actions step after a Racing PR is created.
10. Human review is still required before any commit, push, pull request, merge or deployment.

## Implemented modules

- `code-agent/write-policy.mjs`: path/type allowlist, create/update-only policy, 20-file cap, 200 KB per-file cap, 1 MB aggregate cap, protected manifests, expected Git blob SHA checks.
- `code-agent/workspace-agent.mjs`: isolated Git worktrees, symlink/path checks, task-hash approval, one-use nonce, atomic file replacement, bounded reads, fixed test suite runner.
- `code-agent/coordinated-code-agent.mjs`: Groq structured planning and code generation/repair followed by independent OpenRouter, CLōD and Cloudflare review of the exact plan, source snapshot and proposal hashes; missing evidence blocks owner review.
- Large Godot files such as the production `games/astrion-racing/scripts/main.gd` are supplied in full to the code generator but reviewed through bounded exact function excerpts plus the full Git blob SHA. Proposals use unique `replace` patches with deterministic result SHAs; the isolated worker verifies the full source SHA, unique match and exact resulting blob before writing.
- `browser-agent/control-worker.mjs`: accepts only owner-scoped proposal commands; workspace writes require a consumed approval bound to the same proposal, reviewed artifact hash and base commit.
- `code-agent/workspace-agent.test.mjs`: verifies dirty original workspace preservation, isolated task branch creation, approved file writes and rejection of stale approval.
- `browser-agent/control-protocol.mjs`: fixed command allowlist; no shell, eval, arbitrary scripts or caller-selected executable.
- `browser-agent/control-worker.mjs`: connects the authenticated Supabase queue to workspace operations.
- `prototype/auth-client.mjs` and `evo/index.html`: phone-friendly queue controls, explicit approval and command-result review.
- `supabase/migrations/20261223115759_evo_codespace_workspace_agent.sql`: owner-only authenticated enqueue/result RPCs and bounded workspace command queue.

## Preservation and security

- Existing Codespace files are never edited by the agent. Each task is written into a separate Git worktree under the Codespace's temporary directory.
- The original dirty working tree is preserved; it is not reset, stashed, cleaned, or switched to another branch.
- Each task uses a separate `evo/task-<slug>` branch. Existing branch names are never overwritten.
- File writes are create/update only. Updates require the exact expected Git blob SHA.
- Paths are restricted to `agents/`, `evo/`, `product/`, `research/`, `prototype/`, and the dedicated `games/` source tree. Godot `.gd`, `.tscn`, `.tres`, and `.gdshader` files are supported; project settings, hidden configuration, Git metadata, workflows, devcontainer files, dependencies, secrets and package manifests remain blocked.
- Each task is limited to 20 files, 200 KB per file and 1 MB total.
- Approval is bound to the exact normalized code proposal hash, reviewed plan/source/proposal artifact hash, base commit, branch, task ID, owner identity, expiry and one-use nonce.
- Tests run only as `node --test` against repository-owned test files from the fixed `code-agent` or `browser-agent` suites. No arbitrary shell commands or model-generated command strings are accepted.
- The agent does not commit, push, create a pull request, merge, deploy, change secrets, modify Supabase schema, or send external messages.
- Workspace control is limited to authenticated ASTRION workspace owners.

## Required Codespaces runtime connection

The existing Codespaces startup script starts the control worker only when both server-side secrets are present:

- `ASTRION_SUPABASE_URL`
- `ASTRION_SUPABASE_BACKEND_KEY` (preferred `sb_secret_...`) or the legacy `ASTRION_SUPABASE_SERVICE_ROLE_KEY`

Keep these as Codespaces secrets, never in Git or browser JavaScript. The worker removes the backend key from the child browser-server environment. The worker must be running a revision containing the workspace-agent modules and queue protocol. The E.V.O. dashboard will show commands as queued until a compatible worker claims them.

The live Supabase project migration is applied. That alone does not update an already-running Codespace: its worker must be restarted from this branch before it understands the new workspace commands.


## Supervised GitHub Actions dispatch

- The E.V.O. hosted controller exposes one narrow GitHub Actions mutation (`github_dispatch_racing_proposal`) and one read-only run-status command (`github_racing_proposal_status`).
- It requires an authenticated workspace owner and uses the installed ASTRION GitHub App credentials already configured for the worker.
- The command can dispatch only `.github/workflows/evo-live-racing-proposal.yml` on `main`, with source ref fixed to `feat/astrion-racing-foundation`. Caller-supplied workflow names, refs, methods, tokens and arbitrary inputs are rejected.
- A ten-minute in-process cooldown limits duplicate dispatches. GitHub Actions concurrency remains enabled as a second guard.
- The hosted control workflow grants its short-lived `GITHUB_TOKEN` **Actions: write** for this repository and passes it only to the hosted queue consumer. No additional GitHub App secrets are required for dispatch, and the token is never exposed to the browser or Supabase queue.
- The E.V.O. dashboard asks for confirmation before queueing the dispatch. The worker reports GitHub's 204 dispatch acceptance; the read-only status command retrieves the latest workflow run state and URL.
- This capability does not create PRs, write source files, approve proposals, merge, publish or deploy. The workflow itself remains read-only and preserves the four-provider free-tier caps.

## Explicit limitations

- This is not an arbitrary terminal. No `bash -c`, `sh -c`, `eval`, package installation, dependency changes, or user-supplied executable is allowed.
- Test suites may fail; E.V.O. reports output but does not auto-retry test execution. Repairs are capped at two and require another complete four-provider review.
- Changes remain uncommitted in a task worktree. A separate, reviewed GitHub write/PR adapter is still needed to publish them as draft pull requests.
- A Codespaces-independent always-on worker is not implemented.
- No live end-to-end Codespace task has yet been verified from the phone. The current work is implemented in GitHub and the database migration is applied, but Codespace secret availability and worker restart remain to be confirmed.
- Do not describe this as production-ready or fully autonomous.


## ORCHESTRATOR Stage 1 — deterministic mission planning

- `code-agent/orchestrator-agent.mjs` composes the existing Dual Mission Pipeline into a versioned founder-delivery and agent-improvement mission DAG.
- It validates task dependencies, delegates role selection to the truthful capability registry, and previews a bounded schedule using the existing founder-capacity reservation and resource-conflict rules.
- Schedule preview runs against a disposable in-memory clone. The returned sprint remains queued with no persisted lease, database write, model call, source write, branch creation or external action.
- `code-agent/orchestrator-agent.test.mjs` covers DAG validation, unknown/cyclic dependencies, founder capacity, conflicting resource claims, non-mutation and fail-closed behavior when no agent is runnable.
- The capability registry now records ORCHESTRATOR as **implemented but not runnable**. The planning library exists; a hosted, persistent orchestrator worker, durable schedule reconciliation and independent Guardian acceptance are still required before it can be called runnable.
