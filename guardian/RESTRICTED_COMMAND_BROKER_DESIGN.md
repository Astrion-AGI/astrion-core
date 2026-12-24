# E.V.O. Restricted Command Broker — Design Proposal

**Status:** proposal only; not implemented or deployed  
**Review date:** 2026-12-24

## 1. Objective

Remove broad Supabase backend/service-role credentials from persistent Codespaces. The current `evo/browser-agent/control-worker.mjs` reads `ASTRION_SUPABASE_BACKEND_KEY` (or the legacy service-role alias), uses it for PostgREST calls, and constructs an `EngineeringTaskStore` with it. The browser child process has those variables removed before launch, but the controller itself retains the credential. Moving that same broad key to another long-lived process is not an adequate solution.

This proposal defines a narrow, authenticated, auditable command interface. It does not change code execution, secrets, Supabase configuration, workflows, database schema, Codespaces, or deployed services.

## 2. Required invariants

1. Codespaces never receive a Supabase service-role/backend key, broker signing key, GitHub PAT, or reusable owner refresh token.
2. No arbitrary SQL, PostgREST path, RPC name, table, HTTP method, URL, header, or filesystem path is accepted from a Codespace.
3. Every operation is bound server-side to authenticated owner, tenant/workspace, task, repository, operation allowlist, expiry, and a unique grant.
4. Grant creation and consumption are atomic; grants are short-lived, revocable, replay-resistant, and one-task scoped.
5. The broker rechecks task state and tenant membership at execution time. Caller-supplied `requested_by`, `tenant_id`, or `repository` values are not identity proof.
6. Fail closed on missing identity, invalid/expired/revoked grant, unknown operation, stale state, rate limit, or broker outage.
7. Logs record actor subject, tenant/task IDs, operation, decision, timestamp, correlation ID and bounded result code; never tokens, private keys, backend credentials, full headers, or unnecessary personal data.
8. Broker responses are not owner approvals. Exact patch/hash approval remains required for code application; merge, deployment, secret changes, spending and destructive actions remain separate approval boundaries.

## 3. Proposed topology

```text
Owner-authenticated E.V.O. control plane
       | creates a task-scoped grant after owner/tenant checks
       v
Restricted Broker API (separate trust boundary)
       | validates grant, expiry, nonce, revocation,
       | task state, tenant membership, operation schema
       v
Fixed command handlers / private database adapter
       |
       v
Supabase private schema and explicitly allowed APIs

Persistent Codespace -- short-lived scoped request --> Broker
       (no Supabase backend key; no signing key)
```

A Supabase Edge Function could host the broker if it keeps credentials server-side and exposes only fixed handlers. A separate hosted worker is an alternative but adds cost, availability and operational dependencies. Choose only after verifying free-tier limits, cold starts, egress, logging, key isolation and the $0–20/month budget. The broker must not be another process in the same Codespace.

## 4. Grant protocol

Preferred first implementation: opaque random one-time grant stored server-side (hash at rest), rather than a custom signed-token scheme.

- The owner authenticates through the existing Supabase Auth session.
- Trusted control-plane code verifies owner identity, tenant membership, task ownership/state, allowed repository and requested operation.
- It creates a cryptographically random grant ID/token, stores only a hash, and binds the grant to one task, one tenant, a fixed operation set, server-issued expiry (initial target five minutes), nonce and idempotency key.
- The Codespace receives only the opaque grant needed for that task. It never receives the storage credential or grant-generation secret.
- The broker atomically consumes the nonce/idempotency key, rechecks task and tenant authorization, executes one fixed handler, and stores the terminal result before acknowledging success.
- Repeated requests return the original result; they do not repeat side effects. Revocation, expiry, task completion or policy-relevant state change invalidates the grant.

If signed capabilities are later chosen, signing must occur only in the trusted control plane; the Codespace receives a constrained signed capability, never the signing key. Do not accept unsigned claims or let the broker sign arbitrary caller-supplied payloads.

## 5. Operation allowlist and exclusions

Candidate v1 operations, each with strict JSON schema, bounded size and response-field allowlist:

- Read status of the grant-bound task.
- Append bounded task progress events.
- Submit proposed artifact metadata (repository/path allowlist, digest, byte count).
- Request a read-only workspace snapshot from explicitly allowed paths, excluding secrets and environment files.

Excluded from v1:

- Creating or mutating owner engineering tasks (keep in owner-authenticated control plane).
- Approving/consuming code-application approvals.
- Applying code, commit/push, opening or merging PRs, deploying.
- Arbitrary database reads/writes, SQL, generic RPC proxying.
- Reading/writing secrets, changing permissions, account ownership or spending money.

Map every existing direct backend-key use before migration. Keep operations in the trusted hosted controller where moving them adds no meaningful security benefit.

## 6. Data, concurrency and abuse controls

- Unique constraints for grant ID, nonce and idempotency key; atomic grant consumption.
- Server clock for expiry; no client-supplied time.
- Optimistic version checks for task transitions and bounded leases.
- Per-owner, per-tenant, per-task and per-IP rate limits.
- Reject unknown JSON properties, oversized bodies, path traversal, cross-tenant references and stale task versions.
- Idempotent handlers; persist result before returning success.
- Generic client errors; detailed protected logs with secret redaction.
- Broker/auth outage pauses privileged work. No fallback to service-role credentials.
- Revoke compromised grant material through a documented runbook while preserving audit evidence.

## 7. Phased migration

**Phase 0 — read-only inventory:** enumerate all backend-key uses in controller, engineering store, task orchestration, RPCs and workflows. Classify each as broker-eligible, owner-authenticated, or trusted-control-plane-only. Identify key type without revealing value. Confirm Codespaces secret scope/expiry through account settings (currently inaccessible to the connected integration). Add adversarial tests.

**Phase 1 — isolated synthetic prototype:** implement fixed handlers in a non-production environment. Prefer dedicated restricted DB roles or narrowly scoped functions; do not default to service-role access. Test grant issuance/consumption, replay, expiry, revocation, tenant crossover, arbitrary-operation attempts, size limits and audit redaction.

**Phase 2 — shadow mode:** compare broker decisions against existing owner control-plane decisions using synthetic commands only; no production side effects.

**Phase 3 — controlled cutover:** requires explicit owner approval of exact code diff, migration, workflow changes, credential replacement/rotation plan and rollback. Verify the Codespace has no backend key in environment, files, process trees, logs or artifacts before revoking the old credential. Test rollback first.

**Phase 4 — retire legacy path:** monitor denied operations, replay, cross-tenant probes and abnormal rates; periodically test revocation, restore and fail-closed behavior.

## 8. Decisions before implementation

1. Hosting choice: Supabase Edge Function versus separate broker, based on measured cost and key isolation.
2. Data role: whether dedicated Postgres roles or narrow SECURITY DEFINER functions can safely serve the fixed handlers.
3. Operation mapping: which existing controller calls truly need to cross the Codespace boundary.
4. Grant lifetime: begin at five minutes; tune only using measured task latency and never exceed task scope.
5. Rotation/rollback order: define and test before any secret mutation.

## 9. Acceptance criteria

No production cutover until: Codespaces contain no broad backend credential or signing key; every operation is task/tenant/owner bound; arbitrary SQL/URLs/RPCs/paths are rejected; replay/expiry/revocation/idempotency/concurrency and cross-tenant negative tests pass; logs/artifacts contain no credentials; broker/auth outage fails closed; rollback and independent recovery are tested; cost is within budget; and the exact production diff, migration, workflow and credential plan are explicitly approved.

## 10. Current state and limitations

Design only. No broker code, database role, migration, Edge Function, secret, workflow, Codespace or deployment has changed. The current controller still uses its configured backend credential. This proposal does not claim credential exposure has been eliminated.

## 11. Existing E.V.O. command lane — verified implementation boundary

A read-only source inspection on 2026-12-24 confirms the following current behavior:

- `public.evo_enqueue_workspace_command` is an authenticated-owner RPC. It derives the requester from `auth.uid()`, requires an owner membership, validates the command allowlist, and records `requested_by`. The connected Supabase administration tool does not provide the owner's Supabase Auth session; it must not be used to impersonate the owner or fabricate this queue identity.
- The private control queue and engineering-task tables are RLS-enabled and service-role-only. `public.evo_create_engineering_task` is service-role-only and persists the `requestedBy` identity passed by the trusted worker. Never call it with a guessed or fabricated owner UUID.
- The hosted controller claims a distinct controller queue RPC, runs on a five-minute GitHub Actions schedule, and is bounded to a short worker runtime. It is not a continuously running agent. The Codespace worker uses a separate claim RPC.
- The controller process itself still loads the Supabase backend credential for queue polling and task storage. It removes that credential from the browser-server child environment, but this does not remove the credential from the controller or its runner environment.
- The engineering-task command path can create/read tasks, transition state, attach a plan and code proposal, and record/consume a one-time exact-proposal-hash approval. The current approval handler sets a five-minute expiry (within the orchestrator's 15-minute maximum) and transitions the task to `executing`.
- **Important integration gap:** the inspected `engineering_task_approve` handler stops after persisting the `executing` state. It does not itself invoke `workspace_apply`, execute the approved proposal, run tests, or automatically create a PR. `workspace_apply` is a separate command path with its own task/hash/branch/base-SHA/nonce approval envelope. No verified bridge was found that atomically connects the engineering-task approval record to that isolated-worktree apply path. Therefore `executing` must not be represented to the owner as “code applied” or “engineering task completed.”
- The engineering orchestrator explicitly reports `mayCommit`, `mayPush`, `mayCreatePullRequest`, `mayMerge`, and `mayDeploy` as false. These remain separate operations and approval boundaries.

These observations are source-level findings, not proof that a live queue command is currently being consumed or that the Codespace is online. The broker implementation should preserve the existing owner-authenticated enqueue path while introducing a narrow capability for the worker, and should close the approval-to-apply integration gap with a separately tested state machine. Do not widen the command allowlist or add a generic proxy to make the gap disappear.

## 12. Revised implementation priority

1. First define and test an explicit state machine connecting an owner-approved exact proposal to an isolated worktree apply operation. The transition must bind the same owner, task ID, proposal digest, base commit, branch and one-time nonce, and must be atomic/replay-safe.
2. Make the task state distinguish `approved`, `applying`, `applied`, `tested`, and `ready_for_review`; do not overload `executing` as proof of a successful write.
3. Keep commit, push, PR creation, merge and deployment outside this first integration. Preserve the existing prohibition on those actions.
4. Only after synthetic integration tests pass should the restricted broker replace direct controller database access. The broker is not a substitute for completing the task state machine.
5. Any live migration, workflow/secret change, Codespace mutation or deployment remains behind explicit owner approval of the exact diff and rollback plan.


### Additional verified integration gap — owner cannot retrieve engineering-task command results

A live metadata inspection and comparison of repository migration source found a second mismatch:

- The current live definition of `public.evo_get_workspace_command(uuid)` returns results only for `workspace_status`, `workspace_read`, `workspace_apply`, `workspace_test`, `code_generate`, and `code_repair`.
- It therefore excludes `engineering_task_create`, `engineering_task_get`, `engineering_task_transition`, `engineering_task_attach`, and `engineering_task_approve`, even though the owner enqueue RPC accepts these commands.
- The only live `public.evo_get_engineering_task(text)` function is executable by `service_role` and the database owner, not by `authenticated`. The private engineering task table is also service-role-only.
- The repository copy of `20261223220500_evo_engineering_task_store.sql` contains an expanded owner result allowlist, but the live migration ledger records the same migration name under version `20261223224328`. The live function definition does not match that repository copy. This is consistent with the already documented migration-prefix/content drift; it is not safe to assume the repository file was applied exactly as currently written.

**Impact:** the owner-facing command enqueue path can accept engineering-task operations, but the current owner-facing result RPC does not expose their completion result, and there is no authenticated owner task-read RPC. The hosted worker may persist the task successfully while the UI has no supported owner-scoped read path to retrieve the result/task snapshot.

**Required remediation:** prepare a new, forward-only migration with a narrowly scoped authenticated owner task-read RPC and a corrected owner-bound command-result allowlist. Both must derive identity from `auth.uid()`, require owner membership, bind every row to `requested_by = auth.uid()`, return only the caller's own task/result, and preserve service-role-only table access. Add SQL tests for unauthenticated denial, non-owner denial, cross-owner denial, valid owner reads, and command-result visibility. Do not edit or replay the already-applied migration, do not repair the migration ledger in place, and do not apply the new migration to the live project until a complete database backup and isolated restore/test are verified.


## 13. Owner result-read repair is staged separately

A live comparison of the owner enqueue RPC and owner result RPC found that the enqueue allowlist contains 15 commands, while the current result RPC returns only six legacy workspace/code commands. Engineering-task command results are therefore not readable through the supported owner RPC. The private task table is service-role-only and the existing task getter is also service-role-only.

A separate forward-only migration and PostgreSQL negative/positive tests are staged in PR #124:
- Restore the exact 15-command result allowlist, with owner membership and `requested_by = auth.uid()` checks.
- Add an owner-scoped task snapshot RPC without exposing the private task table.
- Test own-task access, cross-owner denial, non-owner denial, unauthenticated denial and ACL boundaries.

The PR's nine CI jobs passed on 2026-12-24. It remains unmerged and its migration has not been applied to the live project. It requires explicit merge approval and a separately verified full backup plus isolated restore before production application. This owner-read repair is a prerequisite for reliable owner-visible task execution, but it does not itself close the approval-to-worktree-apply integration gap.

## 14. Approval-to-apply integration must be a single audited state transition

Current source inspection confirms:
- `engineering_task_approve` records and consumes the owner approval and transitions the task to `executing`.
- It does not call `createWorkspaceTask` or `applyWorkspaceTaskChanges`, does not create/verify the isolated worktree, and does not run tests.
- `workspace_apply` is a separate command with a distinct approval envelope (task ID, proposal digest, owner, base SHA, branch, expiry and nonce). The two approval records are not currently bridged.
- Workspace writes are limited to allowlisted paths/file types and an isolated worktree. The original workspace is preserved; no commit is created. These safeguards should remain.

Required design for a later implementation:
1. When the task is created/inspected, persist the immutable repository base commit SHA and a deterministic task branch identity. A moving branch name alone is insufficient.
2. At owner approval, require the proposal hash and recorded base SHA to match the reviewed snapshot. Any changed base or proposal returns the task to planning for fresh review.
3. In one trusted worker operation, atomically reserve/consume the owner approval with a server-generated nonce and a short expiry; create the isolated worktree at the recorded base SHA; apply only the exact validated proposal; persist the resulting workspace identity and digest. If worktree creation or application fails, record a terminal/blocked result and never silently reuse the consumed approval.
4. Run only the allowlisted test suites against that exact worktree and persist test output/digest. A passing test can transition to `ready_for_review`; a failure can request at most the existing bounded repair attempts and must generate a new proposal hash and a new owner approval.
5. Keep commit, push, PR creation, merge and deployment disabled. A successful task means “tested in isolated worktree and ready for human review,” not “merged” or “deployed.”
6. Test crashes between each side effect, duplicate queue delivery, lease expiry, concurrent approval, replay, stale base SHA, changed file content, path traversal, cross-owner access and worktree cleanup. A consumed approval must not lead to a second application after worker restart.

Do not implement the bridge by simply calling `workspace_apply` with a fabricated approval object or by changing `executing` to imply successful writes. The integration must be atomic/idempotent across the durable task store and the isolated worktree, or explicitly recoverable from every intermediate state.


## 15. Queue-lane topology verified against live SQL

The live claim RPC definitions confirm the intended split:

- `public.evo_claim_controller_command()` claims only the hosted controller allowlist: Codespaces lifecycle/status, read-only GitHub queries, proposal generation/repair and `engineering_task_*` records.
- `public.evo_claim_command()` claims the Codespace lane and explicitly excludes the hosted-controller allowlist. It handles workspace status/read/apply/test and other browser commands.
- Both claim functions are service-role-only and use row locking with `FOR UPDATE SKIP LOCKED`, a two-minute lease and worker-specific audit events.
- Non-idempotent commands are failed rather than replayed after an expired lease. Safe read-only commands have bounded exponential retry.
- The hosted workflow is an ephemeral GitHub Actions runner, not the persistent Codespace. Its checked-out workspace disappears when the run ends. The Codespace worker owns the persistent checkout and is the only lane allowed to claim workspace apply/test commands.

This means the missing approval bridge must cross the durable Supabase queue, not call the workspace apply function directly in the hosted runner.

Recommended bridge:
1. Hosted controller verifies the persisted owner approval and exact task proposal, then atomically changes the task into a state such as `apply_queued`.
2. A narrowly scoped service-role-only RPC validates the task owner, current proposal hash, consumed approval, pinned base SHA, deterministic task branch and one-time execution nonce. It inserts exactly one `workspace_apply` command with `requested_by` copied from the task row—not caller input—and a unique task/revision idempotency key.
3. The Codespace claim lane picks up that one command and revalidates task ownership, task state, proposal digest, base SHA, branch and expiry before writing. The worker must not accept an arbitrary `workspace_apply` payload merely because the queue row is service-role-created.
4. The Codespace persists a result event against the same task and nonce. The hosted controller/owner UI then reads the result through the owner-scoped RPC from PR #124.
5. Only a verified applied result can move the task to `testing`; test results are persisted and only a passing test run can move it to `ready_for_review`.

Do not add `workspace_apply` to the hosted-controller allowlist. Do not allow an owner-facing generic enqueue RPC to manufacture an approval envelope. The new bridge RPC must be a fixed, task-bound operation, not a generic command proxy. Duplicate requests must return the same existing queued/running/completed command instead of creating a second write.


## 16. Approved apply bridge implementation staged for review

PR #128 stages the first implementation of the cross-lane bridge (superseding duplicate draft PR #127). Its latest validated commit passed all 11 CI jobs:
- New engineering tasks pin the hosted controller's checked-out `GITHUB_SHA` and deterministic `evo/task-<taskId>` branch before owner approval.
- The owner approval remains bound to the exact proposal hash. The hosted controller consumes it once and creates a short-lived grant with owner UUID, base SHA, branch, expiry and a random 128-bit nonce.
- A service-role-only SQL function locks the task row, validates the two expected task revisions (approval record + execution transition), inserts exactly one `workspace_apply` row, and persists both audit events in the same database transaction.
- Authenticated owners are denied direct `workspace_apply` enqueue. A partial unique index prevents nonce reuse across apply commands.
- The Codespace lane creates the isolated worktree at the pinned SHA, applies the exact proposal, runs the code-agent and browser-agent test suites, and only records `ready_for_review` if both pass. Commit, push, PR creation, merge and deployment remain disabled.
- The Codespace apply command receives a ten-minute lease; expired write leases fail closed and are never automatically replayed.

Important limits:
- The migration is staged only; it has not been applied to the live Supabase project. CI uses an isolated PostgreSQL instance.
- No automatic Codespaces wake is introduced. If the Codespace worker is stopped, the approved command waits in the queue; this avoids unexpected billing or usage.
- If the Codespace checkout does not contain the pinned SHA, worktree creation fails closed. The worker does not fetch, reset or switch the existing checkout.
- The database transaction makes task transition + queue insertion atomic, but it cannot make the filesystem and database one transaction. A process crash after worktree writes but before task-result persistence can leave a recoverable isolated worktree with task state still `executing` or `testing`; do not claim completion until reconciliation evidence is recorded. A durable filesystem receipt/reconciliation command is a remaining hardening item before enabling broad autonomous use.


## 17. Durable isolated-workspace execution receipts — staged in PR #129

PR #129 adds a filesystem-side execution journal for approved isolated-worktree writes:

- Receipts are stored under the repository's Git metadata directory (`.git/astrion-evo-receipts/`), outside tracked source files and outside the worktree being modified. This keeps them available across worker-process restarts while the Codespace checkout and its Git metadata persist.
- Each receipt binds the owner UUID, task ID, exact proposal SHA-256, approval nonce, pinned base commit, deterministic task branch, and each changed path's before/after SHA-256 digest. It stores no source content, credential, or token.
- Receipt creation is atomically written through a private temporary file, file `fsync`, atomic rename, and directory `fsync` before the first workspace write. State is advanced through `prepared`, `applying`, `applied`, or `failed`.
- The read-only reconciliation helper checks the exact branch/base commit and compares every recorded file digest. It classifies the worktree as `applied`, `not_applied`, `partial`, or `conflict`; it does not replay a write, repair files, or change task state.
- Both initial application and approved repair application write receipts. Unit tests cover receipt persistence, lifecycle updates, completed writes, untouched worktrees, partial writes and malformed/path-traversal input.

**Important limitation:** this PR provides durable evidence and deterministic reconciliation, not yet automatic database/task recovery after a process crash. The worker does not automatically scan receipts on startup or transition an interrupted engineering task based on them. A subsequent change must verify each receipt against the owner-bound task snapshot and consumed approval before resuming only the read-only test phase or marking the task blocked. It must never reapply a consumed grant or overwrite a partial worktree. Until that recovery controller is implemented and tested, a crash-interrupted task requires explicit reconciliation and must not be reported as completed.

The receipt depends on the persistence of the Codespace checkout's Git metadata. It is not an independent backup and does not survive deletion of that checkout/volume. It does not replace the required full Supabase backup and isolated restore.
