# E.V.O. owner-paired Cloud Shell worker

A Cloud Shell session can become a separately paired, pull-based E.V.O. worker. The signed-in ASTRION dashboard creates a one-use pairing code; Cloud Shell exchanges it for a revocable device credential and polls a private task queue over HTTPS.

The hosted controller never receives the user's Google login, browser cookies, Cloud Shell OAuth state, or terminal session. Cloud Shell initiates outbound HTTPS requests, so no public inbound port, tunnel, Google Cloud resource, billing activation, paid API, or service-role key is needed.

## Current task boundary

Three fixed, read-only tasks can be queued: `inspect`, `recovery_check`, and `browser_agent_tests`. A fourth fixed task, `full_replica_transfer`, is separately owner-confirmed in the dashboard and creates a full-history clone of the public canonical repository at `../astrion-core-full-replica`. It refuses to run if that destination already exists, so the existing checkout and any uncommitted work are preserved. The payload is always empty. There is no arbitrary shell, caller-supplied executable, package installation, commit, push, merge, deployment, account mutation, or secret access. The transfer uses outbound HTTPS to GitHub and verifies the remote URL, fetched branches, main commit and `git fsck --full --strict`. Git LFS payloads and external secrets are not included. A device can hold one six-minute lease at a time; completion is accepted only for the same unexpired lease. Owner revocation cancels queued/running tasks.

## Pairing and operation

1. Apply the additive migration `20261231090000_evo_cloud_shell_supervised_bridge.sql` to the existing ASTRION Supabase project after reviewing this PR.
2. Deploy the updated E.V.O. dashboard (GitHub Pages).
3. Sign in as an ASTRION workspace owner and create a Cloud Shell pairing code in the Cloud Shell panel. It expires after ten minutes and can be used once.
4. In the checked-out `astrion-core` repository inside Google Cloud Shell, exchange the code once (the CLI prompts for it, so it is not placed in shell command history):

   ```bash
   node evo/cloud-shell-agent/cli.mjs pair
   ```

   The public Supabase URL and publishable key are read from the repository's existing `prototype/backend-config.js`. The pairing credential is written to `~/.config/astrion-evo/cloud-shell-device.json` with directory mode 0700 and file mode 0600. It is never printed or committed.
5. Start the worker:

   ```bash
   node evo/cloud-shell-agent/cli.mjs run
   ```

6. Return to the dashboard and queue one of the fixed tasks, including the owner-confirmed full replica transfer. Results and errors are readable by the owner. Stop the worker with Ctrl+C; revoke the device in the dashboard when it should no longer connect. The worker never installs dependencies. The full replica transfer writes only to the new sibling directory and fails closed if it already exists.

## Security design

- Pairing code: 192-bit random, ten-minute expiry, one use; only its SHA-256 hash is stored.
- Device credential: 256-bit random, returned once; only its SHA-256 hash is stored. It expires after 30 days without a successful heartbeat and can be revoked immediately by the owner.
- Device authentication: public publishable key plus the device token; no backend/service-role credential.
- Queue: private schema, RLS enabled, no direct anon/authenticated table access; narrow SECURITY DEFINER RPCs validate owner identity or the device-token hash.
- Worker: fixed task ID allowlist, no caller-provided task arguments, no shell, bounded subprocesses, stripped child environment; replica transfer uses fixed Git arguments and a fixed destination.
- Lease fencing: six-minute lease token required for completion; stale or revoked workers cannot complete a task.
- Audit: task events contain identifiers and bounded metadata, never device tokens or pairing codes.

## Verification status

The adapter in PR #560 is merged and CI-tested. This bridge implementation is proposed in this PR and must pass its own CI. It is not active until the migration and dashboard deployment are applied. A live Cloud Shell pairing and task round-trip remain separate acceptance tests; no claim of live operation is made before those tests pass.
