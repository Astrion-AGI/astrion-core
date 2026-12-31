# E.V.O. Cloud Shell execution adapter

## Purpose

This is the first local execution component for using an already-open Google Cloud Shell as an alternate ASTRION workspace. It uses the Cloud Shell session's existing filesystem and tools; it does not create Google Cloud resources, enable APIs, activate billing, or provision compute.

## Current capability

- Inspect the checked-out repository, branch, commit, worktree state, Node.js and npm versions.
- Run a fixed Git recovery/integrity check.
- Run the existing E.V.O. browser-agent test suite through its npm script.
- Invoke subprocesses with `execFile` (never a shell), fixed task identifiers, bounded timeouts/output, and a credential-stripped environment.
- No arbitrary command, shell string, remote push, commit, merge, deployment, account mutation, or secret access is supported.

From the repository root:

```bash
node evo/cloud-shell-agent/cli.mjs inspect
node evo/cloud-shell-agent/cli.mjs recovery_check
node evo/cloud-shell-agent/cli.mjs browser_agent_tests
```

## Important boundary — not yet remotely orchestrated

This adapter executes locally only when started inside the user's authenticated Cloud Shell session. It does not yet poll E.V.O.'s Supabase queue or accept remote commands. The hosted E.V.O. worker cannot inherit the user's Google login, Cloud Shell terminal session, or OAuth state. A later bridge must use an owner-paired, short-lived, narrowly scoped channel and independently verify GUARDIAN approval, lease fencing, audit evidence, and session shutdown before remote dispatch is enabled.

Do not copy Google credentials, browser cookies, access tokens, service-role keys, or other secrets into chat, repository files, or command arguments. Do not enable billing or create paid resources to complete the bridge.

## Verification status

Unit tests validate the fixed task allowlist, rejection of arbitrary commands, execution without a shell, removal of common credential environment variables, and repository-root validation. These tests do not demonstrate a live Cloud Shell session or remote E.V.O. control.
