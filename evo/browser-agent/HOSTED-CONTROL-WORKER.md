# E.V.O. Hosted Control Worker — bounded queue consumer

This workflow is an optional, short-lived alternative to keeping the Supabase queue consumer running inside a Codespace. It uses GitHub-hosted Actions runners and the existing private Supabase queue. It is **not** an always-on service and does not provide instant dispatch.

## How it operates

- GitHub Actions starts the worker on a five-minute schedule, or when an authorized maintainer manually dispatches the workflow.
- Each run polls the existing service-role-only queue for at most three minutes.
- The worker stops claiming new commands with a 60-second reserve, allowing an already claimed command to finish and be acknowledged before the runner exits.
- Existing queue leases, retry rules, command allowlist, browser network policy, and one-use prepare/execute approvals remain in force.
- A new runner starts with a fresh browser process. Browser memory and session state do not persist between workflow runs.
- The runner is ephemeral. This is lower operational overhead than a permanent server, but it is not a persistent browser session.

The five-minute schedule can be delayed by GitHub. A command may therefore wait several minutes before a worker claims it. Prepare and execute must be handled during the same live worker run because approval state is held in the in-memory browser process; do not assume an approval survives runner termination.

## Required configuration — deliberately not performed by this PR

After the code is reviewed and merged, an administrator may configure these **repository Actions secrets**:

- `ASTRION_SUPABASE_URL`: the project's HTTPS URL.
- `ASTRION_SUPABASE_BACKEND_KEY`: a server-only Supabase secret key (`sb_secret_...`) or legacy service-role key.

Never place these values in Git, workflow inputs, logs, issues, or ChatGPT. The workflow checks only whether both values are present; it does not print them. The worker passes the backend key only to its own process and removes it from the browser server's child environment.

Until both secrets are configured, the workflow exits after a harmless guard step and does not install dependencies or contact Supabase. This PR does not create or change secrets, enable a workflow, apply a migration, deploy an Edge Function, or modify GitHub App permissions.

## Permissions and cost boundary

The workflow requests only `contents: read`. It does not require GitHub App Actions-write permission, a personal access token, Browserless, TinyFish, Steel, or a permanent hosted server. GitHub Actions usage is subject to the repository/account's included minutes and applicable platform limits; no paid usage is intentionally enabled here.

## Safety and limitations

- Only the existing finite queue command allowlist is accepted; no shell, arbitrary script, or arbitrary GitHub write operation is added.
- Browser destinations remain subject to the existing public-HTTPS and DNS-pinned network policy.
- External commitments and destructive actions remain blocked by the existing supervised browser policy; prepare and execute still require the exact one-use approval.
- Only the existing read-only command subset is automatically retryable. Unsafe actions are not automatically replayed.
- GitHub-hosted runners are ephemeral; do not use this as a place to store browser cookies, credentials, customer data, or durable state.
- The worker's maximum runtime is bounded by code and environment configuration. It reserves the final minute for completion and does not claim new work in that window.

## Activation checklist (separate approval required)

1. Review and merge the PR.
2. Separately approve adding the two repository Actions secrets.
3. Manually run the workflow once and inspect its logs for a successful queue connection.
4. Only then consider enabling/using scheduled processing.

No activation step is part of this PR.
