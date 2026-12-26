# E.V.O. Hosted Control Worker

The hosted controller runs on GitHub Actions independently of an active Codespace. It polls the private Supabase control queue on a best-effort five-minute schedule.

## Command lanes

- The hosted controller claims browser navigation, planning, supervised prepare/execute, read-only GitHub queries, Codespaces lifecycle commands, code proposal generation/repair, and engineering-task records.
- The Codespace worker alone claims workspace filesystem reads/writes and test commands. Those commands need the persistent Codespace checkout and cannot be performed by the ephemeral hosted runner.
- Queue claim functions are service-role-only and use separate command allowlists. A command is claimed by one lane only.
- Hosted execution never turns a generated code proposal into a file write. Exact proposal approval remains required before applying code changes.
- The `prepare` and `execute` pair depends on ephemeral in-memory approval state, so both steps must complete in the same hosted invocation.

## Runtime and limits

- Each invocation runs for at most 4.5 minutes and stops claiming new commands during its final minute, leaving a small gap before the next five-minute scheduled poll. Actual GitHub schedule start times may be delayed.
- Browser tasks start an ephemeral local browser API inside the hosted runner when required.
- Codespaces lifecycle commands are executed directly by the hosted runner against the GitHub Codespaces API. They do not call the browser service inside the Codespace, so a stopped Codespace can be started.
- GitHub scheduled starts may be delayed. This is not a continuously running process or a 24/7 guarantee.
- Browser memory, cookies, and approval state do not persist between invocations.

## Required repository Actions secrets

- `ASTRION_SUPABASE_URL`: HTTPS Supabase project URL.
- `ASTRION_SUPABASE_BACKEND_KEY`: server-only Supabase secret key or legacy service-role key.
- `ASTRION_CODESPACES_TOKEN`: fine-grained token with Codespaces read access and Codespaces lifecycle admin read/write, scoped to the ASTRION repository.
- `ASTRION_GITHUB_TOKEN`: fine-grained token scoped to `Astrion-AGI/astrion-core` with Contents read/write and Actions read. It is used for bounded source inspection, isolated task-branch commits, and commit-bound CI evidence. Do not grant workflow, administration, merge, or deployment permissions.
- `ASTRION_GROQ_API_KEY`: optional; required for Groq-backed planning and proposal generation, not basic queue processing.

The Codespaces token is consumed only by the hosted GitHub Actions runner. It is not copied into the Codespace environment. The workflow also sets `ASTRION_CODESPACE_NAME` to the exact Codespace to manage. The lifecycle client verifies that the Codespace belongs to the configured ASTRION repository before acting.

## Autonomous preparation configuration

- Repository variable `ASTRION_EVO_AUTOPREPARE_ENABLED` defaults to unset/false. It only enables read-only inspection, planning and code-proposal generation when `ASTRION_EVO_FREE_PROVIDER_CONFIRMED=true` is also set.
- The worker accepts only the free Groq or Gemini provider options for this preparation path. A provider API key must be stored as a protected repository secret; it is never supplied in a queue payload.
- The workflow passes the preparation variable and `ASTRION_GITHUB_TOKEN` into the hosted worker, but does not create or change either setting. Missing secrets/flags leave the feature disabled or cause it to fail closed.
- The existing `ASTRION_EVO_CONTROL_WORKER_ENABLED` variable remains a separate gate for the hosted queue consumer itself. No workflow permissions were broadened for the new token reference.

## Safety

The worker retains the existing command allowlist, retry/lease handling, network restrictions, and owner-approval gates. Lifecycle operations are limited to status, start, stop, and restart for the one configured Codespace. It adds no arbitrary shell or arbitrary GitHub write operation. External commitments and destructive actions remain subject to explicit approval. Non-idempotent commands are failed rather than automatically replayed after a lease expires.

## Activation verification

After merge to the default branch, inspect the workflow logs and Supabase audit events. Confirm that the hosted controller claims and completes a harmless read-only Codespaces status command, that a lifecycle start request reaches GitHub directly, that a workspace command remains assigned to the Codespace lane, and that both workers preserve their lease/retry boundaries.


## Latest observed operational state — 25 December 2026

- Hosted controller run 51715300819 completed successfully. It verified required server-side Supabase configuration and ran the bounded queue consumer to its safe stop window.
- Codespaces usage visibility returned HTTP 403. The configured Codespace was not already running, so browser runtime provisioning was deferred; no automatic wake was attempted.
- This does not disable the hosted browser lane: queued browser commands are handled by a temporary local Playwright server in the Actions runner. The run did not contain a queued browser task, so it did not prove a fresh live navigation in that invocation.
- The last recorded Codespaces browser-health result was online at 2026-12-25 01:54:59 UTC, but that result is stale and must not be represented as current health.
- The repository is public, and GitHub documents standard hosted runners in public repositories as free. This does not make Codespaces compute free or remove the need to protect artifact/storage usage.
