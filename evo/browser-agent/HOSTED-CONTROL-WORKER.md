# E.V.O. Hosted Control Worker

This is a bounded, GitHub-hosted alternative to keeping the Supabase queue consumer inside an active Codespace. It is independent of Codespaces, but it is **not** an always-on service and does not provide instant dispatch.

## Runtime

- GitHub Actions starts a runner once per hour or by manual workflow dispatch.
- Each worker process has a three-minute maximum runtime and reserves its final minute for finishing an already claimed command.
- The worker polls the existing private Supabase queue and retains the current command allowlist, lease/retry behavior, network restrictions, and owner-approval gates.
- The browser API starts on demand inside the same ephemeral runner when a browser or integration command arrives.
- Browser process memory, cookies, and approval state do not persist between runner invocations. Keep multi-step browser prepare/execute flows within the same live run.
- Scheduled starts may be delayed by GitHub; normal queue pickup can take up to about an hour. This deliberately conservative cadence limits free-tier Actions usage before ASTRION has revenue.
- GitHub scheduled workflows run only from the repository's default branch. Because this PR targets the active runtime branch, the five-minute schedule will not become active until the workflow is integrated into the default branch. Do not consider the hosted worker activated merely because this PR is merged into the runtime branch.

## Required configuration

The workflow is deliberately inert until these repository Actions secrets exist:

- `ASTRION_SUPABASE_URL`: the project's HTTPS URL.
- `ASTRION_SUPABASE_BACKEND_KEY`: a server-only Supabase secret key (`sb_secret_...`) or legacy service-role key.

For AI planning on the hosted runner, also configure:

- `ASTRION_GROQ_API_KEY`: optional Groq API key. Without it, queue and non-AI commands can still run, but AI planning will report that its provider is not configured.

Never place secret values in Git, workflow inputs, logs, issues, or ChatGPT. The workflow only checks whether the two required Supabase secrets are present; it does not print them. The Supabase backend key is removed from the browser server's child environment.

No secrets are created or changed by this implementation. Until the required Supabase secrets are configured, the workflow exits before installing dependencies or contacting Supabase.

## Permissions and cost

The workflow requests only `contents: read`. It does not require Browserless, TinyFish, Steel, a personal access token, or a permanent server. GitHub Actions usage remains subject to applicable account limits; no paid usage is intentionally enabled.

## Safety and limitations

- The worker accepts only the existing finite command allowlist; it adds no arbitrary shell or arbitrary GitHub write operation.
- Browser destinations remain subject to the existing public-HTTPS and DNS-pinned network policy.
- External commitments and destructive actions remain blocked by supervised browser policy; prepare/execute still require the exact one-use approval.
- Unsafe commands are not automatically replayed.
- The runner is ephemeral. Do not store browser cookies, customer data, or durable session state there.
- A scheduled runner is an independent queue consumer, not a continuously running browser session.

## Activation checklist

After code review and merge, an administrator must separately approve adding the required repository Actions secrets, then manually run the workflow once and inspect its logs. Only after a successful connection test should scheduled processing be relied upon.

This implementation does not create or modify secrets, dispatch the workflow, enable deployments, or apply database migrations.
