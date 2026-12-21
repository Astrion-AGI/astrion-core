# ASTRION Supervised Runtime — Foundation

## What this release is
A dependency-free Node.js task runtime built on the existing agent registry and task planner. It accepts structured tasks, checks role permissions and risk gates, records task status, and writes metadata-only audit events.

## What it can do now
- Load the existing specialist registry.
- Validate and permission-check a task through `planTask`.
- Enforce a separately injected approval verifier; task content cannot approve itself.
- Reject duplicate task IDs.
- Track task status in process memory.
- Run the only enabled adapter: `dry_run`.
- Keep audit events free of task objectives and input contents.

## What it cannot do yet
- It does not operate Apollo, HubSpot, Gmail, GitHub, Supabase, Brevo, or other connected accounts from a separate server.
- It does not call an LLM, browse websites, send messages, publish, deploy, spend money, or modify production systems.
- It does not persist the queue across process restarts.
- It is not a 24/7 hosted service.

ChatGPT's existing app connections are authorized inside ChatGPT. A separate ASTRION runtime needs its own OAuth/API authorization for each service. Never copy ChatGPT session cookies or connector tokens into this project.

## Run tests
Requires Node.js 22+; no third-party dependencies:

```bash
node --test agents/agent-core.test.mjs agents/runtime.test.mjs
```

## Next safe milestones
1. Run the test suite in CI.
2. Add durable queue storage with tenant-scoped RLS and audit retention.
3. Add one read-only connector adapter using its official OAuth/API flow.
4. Add a human approval service with authenticated, expiring approval records.
5. Add write-capable actions one at a time, each behind explicit approval and idempotency controls.

Do not enable live adapters until identity, secret storage, tenant isolation, action-level permissions, approval provenance, rate limits, cancellation, monitoring, and recovery are tested.
