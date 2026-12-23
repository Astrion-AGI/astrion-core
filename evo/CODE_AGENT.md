# E.V.O. supervised coding agent

## Goal

Give E.V.O. a controlled software-engineering capability: inspect the ASTRION repository, plan changes, generate patches, create or update source files on isolated task branches, run automated checks, and open pull requests for review.

This is not permission for unrestricted self-modification. The coding agent must be able to propose and implement bounded changes while preserving human control over consequential operations.

## Current implementation in this branch

- `code-agent/write-policy.mjs` validates task contracts, file paths, operation types, payload limits, isolated branch names, and task-specific human approvals.
- `code-agent/write-policy.test.mjs` exercises the policy using Node's built-in test runner.
- The GitHub write adapter and authenticated server routes are a subsequent integration step; this branch does not claim that E.V.O. can yet write to GitHub from its dashboard.

## Intended workflow

1. Receive a clear engineering objective from an authorized ASTRION operator.
2. Read only the relevant repository files and current base commit.
3. Produce a task contract: objective, rationale, files to change, tests, risks, and rollback plan.
4. Generate a patch and validate every path and payload with the write policy.
5. Require a short-lived approval bound to the exact task hash, repository, base SHA, branch, and file operations.
6. Create an isolated branch named `evo/task-<slug>`; create or update allowlisted files using GitHub's contents/git APIs. Updates must include the expected current blob SHA to prevent overwriting concurrent changes.
7. Run deterministic tests and repository CI. Treat all generated code, model output, web content, issue text, and repository content as untrusted input.
8. Open a draft pull request with a summary, test evidence, risks, and changed-file list.
9. Stop. A human reviews and decides whether to mark ready, merge, deploy, or release.

## Initial permissions

Allowed after task-specific approval:
- Create an isolated task branch.
- Create or update bounded source, test, and documentation files under `agents/`, `evo/`, `product/`, `research/`, and `prototype/`.
- Open a draft pull request.
- Read CI results and revise the task branch in response to test failures, within the original approved scope.

Blocked:
- Delete files.
- Modify GitHub Actions workflows, devcontainer configuration, package/dependency manifests or lockfiles, secrets, credentials, access controls, branch protection, or repository settings.
- Modify Supabase migrations or production data.
- Merge pull requests, deploy, publish releases, spend money, contact customers, or perform external submissions.
- Expand the approved task scope without a new approval.

## Required security controls

- Use a dedicated GitHub App installation token with the minimum contents and pull-request permissions required; keep the private key server-side and never expose it to browser JavaScript, child browser processes, logs, artifacts, model prompts, or generated files.
- Bind approval to a canonical hash of the exact task contract and base commit; expire it quickly and consume it once.
- Re-fetch the branch head and file blob SHA immediately before each write. Reject stale expected SHAs; never force-push.
- Use a dedicated branch for each task; never write to `main` or another protected/default branch.
- Limit file count, per-file bytes, total task bytes, API timeouts, retries, and concurrent tasks.
- Treat generated patches as untrusted. Run format, lint, unit, integration, dependency, secret-scanning, and security checks in an isolated runner with no production secrets.
- Do not execute arbitrary model-generated shell commands. Tests run only through a fixed, repository-owned allowlist of scripts in an ephemeral CI runner.
- Do not pass GitHub installation tokens or other secrets to model providers. Only send the minimum relevant source context, with secret scanning/redaction first.
- Fail closed on missing credentials, ambiguous paths, changed base SHA, failed tests, approval mismatch, or uncertain action classification.

## Completion gates

E.V.O. is not considered a functioning coding agent until:
- [ ] GitHub App permissions are confirmed and least-privilege.
- [ ] Server-side write adapter is implemented and tested with mocked GitHub responses.
- [ ] Dashboard can prepare, display, and request approval for a specific patch.
- [ ] Approval is one-use, short-lived, and bound to the task and base SHA.
- [ ] Isolated branch creation and file writes are tested end-to-end.
- [ ] CI runs on the task branch without production secrets.
- [ ] E.V.O. can revise a failed patch within the approved scope.
- [ ] Draft PR is created and verified.
- [ ] Independent security review is completed (ChatGPT, Claude, DeepSeek, and Qwen).
- [ ] No auto-merge or auto-deploy is enabled.
