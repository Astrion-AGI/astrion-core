# E.V.O. Hosted Control Worker

The hosted controller runs on GitHub Actions independently of an active Codespace. It polls the private Supabase control queue on a best-effort five-minute schedule.

## Command lanes

- The hosted controller claims browser navigation, planning, supervised prepare/execute, read-only GitHub queries, code proposal generation/repair, engineering-task records, and Codespaces lifecycle commands.
- The Codespace worker alone claims workspace filesystem reads/writes and test commands. Those commands need the persistent Codespace checkout and cannot be performed by the ephemeral hosted runner.
- Queue claim functions are service-role-only and use separate command allowlists. A command is claimed by one lane only.
- Hosted execution never turns a generated code proposal into a file write. Exact proposal approval remains required before applying code changes.
- The `prepare` and `execute` pair depends on ephemeral in-memory approval state, so both steps must complete in the same hosted invocation.

## Runtime and limits

- Each invocation runs for at most three minutes and stops claiming new commands during its final minute.
- Browser tasks start an ephemeral local browser API inside the hosted runner when required.
- GitHub scheduled starts may be delayed. This is not a continuously running process or a 24/7 guarantee.
- Browser memory, cookies, and approval state do not persist between invocations.

## Required repository Actions secrets

- `ASTRION_SUPABASE_URL`: HTTPS Supabase project URL.
- `ASTRION_SUPABASE_BACKEND_KEY`: server-only Supabase secret key or legacy service-role key.
- `ASTRION_GROQ_API_KEY`: optional; required for Groq-backed planning and proposal generation, not basic queue processing.

The hosted controller does not require a Codespaces token, Browserless, TinyFish, Steel, or a permanent server for its own command lane. Codespace workspace tasks still require a running Codespace worker; this workflow does not provide a persistent workspace or wake a stopped Codespace.

## Safety

The worker retains the existing command allowlist, retry/lease handling, network restrictions, and owner-approval gates. It adds no arbitrary shell or arbitrary GitHub write operation. External commitments and destructive actions remain subject to explicit approval. Non-idempotent commands are failed rather than automatically replayed after a lease expires.

## Activation verification

After merge to the default branch, inspect the workflow logs and Supabase audit events. Confirm that the hosted controller claims and completes a harmless read-only command, that a workspace command remains assigned to the Codespace lane, and that both workers preserve their lease/retry boundaries.
