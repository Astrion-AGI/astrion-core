# E.V.O. Hosted Control Worker

This is a bounded, GitHub-hosted queue consumer that operates independently of an active Codespace. It improves availability without requiring a permanent server, but it is **not** a continuously running process and does not guarantee instant dispatch.

## Runtime

- GitHub Actions schedules a worker every five minutes and also supports manual dispatch.
- Each worker process runs for at most three minutes and stops claiming new commands during its final minute, leaving time to finish an already claimed command.
- The worker polls the existing private Supabase queue and retains the current command allowlist, lease/retry behavior, network restrictions, and owner-approval gates.
- The browser API starts on demand inside the same ephemeral runner when a browser or integration command arrives.
- Browser process memory, cookies, and approval state do not persist between runner invocations. Keep multi-step browser prepare/execute flows within the same live run.
- GitHub may delay scheduled starts. The intended queue pickup interval is about five minutes, but this is best-effort scheduling, not a real-time or 24/7 guarantee.
- This workflow must be present on the repository's default branch for scheduled execution. A copy on a feature branch is not active on a schedule.

## Required configuration

The workflow is deliberately inert until these repository Actions secrets exist:

- `ASTRION_SUPABASE_URL`: the project's HTTPS URL.
- `ASTRION_SUPABASE_BACKEND_KEY`: a server-only Supabase secret key (`sb_secret_...`) or legacy service-role key.

For AI planning on the hosted runner, also configure:

- `ASTRION_GROQ_API_KEY`: optional Groq API key. Without it, queue and non-AI commands can still run, but AI planning will report that its provider is not configured.

Never place secret values in Git, workflow inputs, logs, issues, or ChatGPT. The workflow only checks whether the two required Supabase secrets are present; it does not print them. The Supabase backend key is removed from the browser server's child environment.

No secrets are created or changed by this implementation. Until the required Supabase secrets are configured, the workflow exits before installing dependencies or contacting Supabase.

## Permissions and cost

The workflow requests only `contents: read`. It does not require Browserless, TinyFish, Steel, a personal access token, or a permanent server. The repository is public, so GitHub-hosted standard runners are available without standard-runner minute charges under GitHub's public-repository policy; GitHub may change its policies and other services remain subject to their own limits. No paid usage is intentionally enabled.

## Safety and limitations

- The worker accepts only the existing finite command allowlist; it adds no arbitrary shell or arbitrary GitHub write operation.
- Browser destinations remain subject to the existing public-HTTPS and DNS-pinned network policy.
- External commitments and destructive actions remain blocked by supervised browser policy; prepare/execute still require the exact one-use approval.
- Unsafe commands are not automatically replayed.
- The runner is ephemeral. Do not store browser cookies, customer data, or durable session state there.
- A scheduled runner is an independent queue consumer, not a continuously running browser session.

## Activation checklist

After code review and merge into the repository's default branch, an administrator must verify that the required repository Actions secrets exist, manually run the workflow once, and inspect its logs. Only after a successful queue claim-and-complete test should scheduled processing be relied upon.

This implementation does not create or modify secrets, dispatch the workflow, enable deployments, or apply database migrations.
