# ASTRION Task Queue — Security Design

## Proposed storage
The companion migration adds a tenant-scoped `public.agent_tasks` queue. It is source code only; this PR does not apply it to Supabase.

## Client permissions
- Authenticated tenant members can read tasks in their tenant.
- Authenticated users can enqueue tasks they created.
- INSERT is column-scoped. Browser clients cannot set worker status, result, failure code, or timestamps.
- Authenticated users have no UPDATE or DELETE privileges.
- RLS checks workspace membership and creator identity.
- The queue has a tenant-scoped idempotency key and bounded JSON payload sizes.
- Workers claim tasks atomically with `FOR UPDATE SKIP LOCKED` and short leases.
- Expired leases can be reclaimed after a worker crash; tasks that exhaust their retry budget are marked failed.
- Only the worker that owns the active lease can complete a task.

## Worker permissions
A future server-side worker may update task status and results using a server-only credential. Never put the Supabase service-role key in browser code, GitHub Pages, mobile apps, or a public repository.

## Approval boundary
This table is not an approval mechanism. High/critical tasks must declare approval as required, but a trusted approval service must independently verify the founder's identity and record an expiring approval before any live action. A task's own JSON or status must never count as approval.

## Data minimisation
`input_refs` should contain references to authorised project records, not passwords, OAuth tokens, session cookies, payment details, or unnecessary customer content. Keep raw secrets out of task payloads and audit logs.

## Not yet implemented
- No migration has been applied.
- No queue worker is deployed.
- No live service adapters are enabled.
- No external action is executed by the runtime.
- No ChatGPT connector credentials are reused.

## Release gates
Before applying the migration or connecting a worker: review the SQL, test tenant isolation with two users/two tenants, test column-level grants, verify service-role secret handling, and add cancellation, retry/idempotency, retention and monitoring controls.
