# ASTRION supervised worker (one-shot)

This is a server-side, one-task-at-a-time worker scaffold. It claims one durable task, asks the existing runtime to validate and plan it in `dry_run` mode, then records the result through the service-only queue RPCs.

## Run locally or in a trusted server environment

Requires Node.js 22+ and no third-party dependencies.

Set these environment variables in a server-side secret manager (never in browser code, GitHub Pages, mobile apps, source control, or chat):

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `ASTRION_WORKER_ID` (3–80 characters)

Then run:

```bash
node agents/worker/run-once.mjs
```

The process handles at most one task and exits. A trusted scheduler can invoke it periodically after the queue migration has been separately reviewed and approved. No scheduler, deployment, or production database change is included here.

## Safety guarantees

- Uses fixed Supabase RPC endpoints over HTTPS.
- Requires the server-only service-role key; never exposes it to clients.
- Claims tasks through the atomic database lease function.
- Uses the existing role registry and permission planner.
- Executes only `dry_run`; no model, browser, connector or customer action is invoked.
- Stores approval-required tasks as `approval_required`, not as successful work.
- Marks rejected tasks as blocked/failed with a bounded result.
- Reports a lost lease rather than claiming completion.
- Handles at most one task per invocation.

## Not production-ready yet

The queue migration remains unapplied. The HMAC proof verifier is implemented and requires an atomic one-time nonce consumer, but a separate authenticated approval issuer, durable approval audit store and nonce-consumption database operation are still required. This worker has no approval-proof retrieval path and therefore cannot independently clear approval gates. The worker has not been deployed or connected to live Supabase. Before production use, independently review the migration, verify tenant isolation and grants in the target project, configure secret rotation and monitoring, and test cancellation/recovery. A service-role credential must never be placed in a public repository or client application.
