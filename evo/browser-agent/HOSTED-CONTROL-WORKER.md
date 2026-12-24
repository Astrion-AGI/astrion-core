# E.V.O. Hosted Control Worker

The hosted controller runs on GitHub Actions independently of an active Codespace. It polls the private Supabase control queue on a best-effort five-minute schedule.

## Runtime and limits

- Each invocation runs for at most three minutes and stops claiming new commands during its final minute.
- The controller uses the dedicated `evo_claim_controller_command` RPC; it does not consume Codespaces worker commands.
- Browser tasks start an ephemeral local browser API inside the hosted runner when required.
- GitHub scheduled starts may be delayed. This is not a continuously running process or a 24/7 guarantee.
- Browser memory, cookies, and approval state do not persist between invocations. Multi-step prepare/execute flows must complete within one invocation.

## Required repository Actions secrets

- `ASTRION_SUPABASE_URL`: HTTPS Supabase project URL.
- `ASTRION_SUPABASE_BACKEND_KEY`: server-only Supabase secret key or legacy service-role key.
- `ASTRION_GROQ_API_KEY`: optional; required for Groq-backed planning, not basic queue processing.

The workflow does not require a Codespaces token, Browserless, TinyFish, Steel, or a permanent server. It checks for required secrets without printing their values.

## Safety

The worker retains the existing command allowlist, retry/lease handling, network restrictions, and owner-approval gates. It adds no arbitrary shell or arbitrary GitHub write operation. External commitments and destructive actions remain subject to explicit approval.

## Activation verification

After merge to the default branch, manually dispatch the workflow once and inspect its logs. Confirm that it passes the Supabase configuration guard, claims and completes a harmless test command, and exits cleanly. Only then rely on scheduled queue processing.
