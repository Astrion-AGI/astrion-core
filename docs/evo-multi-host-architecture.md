# ASTRION E.V.O. multi-host architecture

Status: design proposal for Task A. This document does not activate hosts, change the live database, create cloud resources, or authorize paid usage.

## Objective

Run multiple independent E.V.O. worker instances under one durable control plane. A host may disappear, restart, or become unavailable without losing queued work. Work is assigned to a host that advertises the required capability, and a replacement host can recover an expired lease.

The system must remain useful with one free hosted runner. Additional hosts increase parallelism and resilience; they do not imply always-on uptime or free compute.

## Current verified baseline and scaling limits

- The hosted GitHub Actions controller is a bounded worker process, not a persistent daemon.
- The Codespace is an optional workspace-capable host and is not automatically awakened.
- The current presence table has one row per worker kind (codespace or hosted_controller), so two simultaneous instances of the same kind overwrite one another's presence.
- The current controller claim path is not yet a capability-aware multi-host scheduler.
- Therefore, the present implementation is a two-kind presence signal, not a distributed worker pool.

## Phase 1 implementation staged on the reliability branch

The additive per-instance registry is now implemented in `20261229200000_evo_worker_instance_registry.sql`:

- `private.evo_worker_instances` uses a UUID primary key per process, so two hosted controllers can be visible simultaneously.
- Heartbeats record runtime identity, server-allowlisted capabilities, bounded current load/concurrency, metadata and a 90-second lease.
- The service-role-only list RPC derives stale instances as offline.
- The existing worker-kind heartbeat API remains available for backward compatibility; the controller falls back only when the new RPC is absent from the PostgREST schema cache.
- An isolated PostgreSQL integration test covers two same-kind workers, independent shutdown, immutable worker identity, capability allowlisting, load bounds and service-role-only access.

This phase registers workers but does not yet route commands by capability. The legacy queue claim functions remain in use until Phase 2 adds instance-owned command leases and capability-aware claim/heartbeat/complete RPCs. The new migration is staged in the PR only; it has not been applied to the live Supabase project.

## Phase 2 implementation staged on the reliability branch

The instance-owned command lease migration is now staged in `20261229203000_evo_instance_owned_command_leases.sql`:

- Each hosted command lease records `claimed_by_instance_id`.
- A hosted worker must present a registered, unexpired instance ID to claim work.
- The database maps command names to capabilities; worker-provided capability claims are not trusted as the routing policy.
- A worker cannot claim above its registered concurrency or complete/heartbeat a command owned by another instance.
- Expired read-only commands may be recovered; writes and approval transitions are not automatically replayed.
- The hosted controller uses instance-aware claim, heartbeat and completion RPCs, with a compatibility fallback only while the new RPCs are absent.
- The PostgreSQL integration test exercises capability mismatch, eligible claim, non-owner completion rejection and owner completion.

The Codespace queue lane remains separate. The migration is staged in the PR and has not been applied to the live project. CI validation is required before considering any live migration.

## Server-side capability routing

The instance-aware claim RPC assigns capabilities by command family rather than accepting a worker's self-description as authority:

| Command family | Required capability |
| --- | --- |
| `navigate` | `browser.navigate` |
| `inspect`, `status` | `browser.inspect` |
| `research` | `web.research` |
| `video_research` | `video.research` |
| `github_*` reads | `github.read` |
| `workspace_read`, `workspace_status` | `workspace.read` |
| `workspace_test` | `workspace.test` |
| `workspace_apply` | `workspace.propose` |
| Owner-authorized DMP / engineering dispatch | `engineering.dispatch` |

Codespace start/stop/restart are not in the new hosted claim allowlist. They remain separately approval-gated. Command completion and lease renewal require both the command UUID and the exact claiming instance UUID.

## Opt-in parallel hosted worker

The hosted workflow now has a manual-dispatch-only second slot. The default scheduled, push and manual behavior starts one worker. An owner can explicitly enable `enable_second_worker` when dispatching the workflow to run two independent hosted controller instances in parallel.

Both workers use separate UUIDs and DMP worker identities and compete for the same queue through `FOR UPDATE SKIP LOCKED`, server-side capability checks and instance-owned leases. Only the primary slot may configure the optional existing Codespace; the secondary slot stays on its own hosted runner. This avoids two jobs racing to reconfigure one Codespace.

The second slot is opt-in because it consumes additional GitHub Actions minutes. It is not an always-on or guaranteed-free host, and the workflow does not enable it automatically.

## Local supervised host mode

A third registered worker kind, `local_agent`, now uses the same instance-owned claim lane as the hosted controller. It advertises the `local_supervised` runtime and a restricted set of browser, research, video and workspace capabilities. It cannot claim engineering-dispatch or approval commands by default.

The local agent intentionally does not fall back to the legacy unscoped queue RPC if the instance-aware migration is unavailable. This prevents an unregistered local process from silently claiming commands without capability enforcement. It must be explicitly launched by the owner with the local worker kind and a service-role credential kept local; this PR does not install or auto-start it.

## Target topology

    ASTRION CONTROL PLANE
    durable queue + host registry + policy + audit
                         |
                    ORCHESTRATOR
       capability routing / leases / recovery
          /              |              \
         /               |               \
    BROWSER POOL    ENGINEERING POOL   RESEARCH POOL
    hosted runner   Codespace/local    hosted runner
    local browser   isolated workspace transcript + frames
    web navigation  tests/proposals    source evidence
         \               |               /
          \              |              /
                    GUARDIAN POLICY
      owner binding / capability checks / approvals
         audit receipts / cost and safety limits

Host pools are logical capability groups, not fixed vendors. Any approved runtime can join a pool if it passes the same worker contract and policy checks.

## Worker identity and registry

Every process receives a unique worker_instance_id (UUID) at startup. A worker record contains:

- stable instance ID and logical worker kind;
- provider/runtime identity (for example GitHub Actions, Codespaces, or local);
- capability set, such as browser.navigate, web.research, video.frames, video.transcript, code.test, or workspace.propose;
- status, last-seen time, lease expiry, current load and bounded concurrency;
- non-secret diagnostic metadata and a sanitized last-cycle receipt.

Heartbeat leases are per instance, never per worker kind. A process restart creates a new instance identity; stale instances expire naturally. Status is derived from lease freshness, not from a manually set online flag.

The existing two-kind heartbeat API remains a compatibility layer until the new registry and callers are proven. Do not widen its primary key in-place without a migration and compatibility tests.

## Capability-aware queue and leases

1. Each command maps to a server-owned required capability. A worker cannot grant itself permission by claiming arbitrary capabilities in a payload.
2. A worker registers its capabilities from a versioned, code-defined manifest. The registry validates them against the server allowlist.
3. The claim RPC atomically selects only queued commands compatible with that worker, using row locking / SKIP LOCKED.
4. The claim records the owning worker instance and a short lease. Heartbeats extend only that instance's active lease.
5. Completion is accepted only from the current lease owner. A stale worker cannot overwrite a replacement worker's result.
6. On lease expiry, the scheduler requeues only explicitly idempotent read tasks with bounded backoff. Non-idempotent or approval-gated work fails closed and is never replayed automatically.
7. Duplicate delivery is handled with command IDs and idempotency keys. Results and cycle receipts are durable.

The first command-to-capability map should be conservative:

| Capability | Example commands | Default pool |
|---|---|---|
| browser.navigate | navigate, inspect | browser |
| web.research | research | research |
| video.transcript | transcript extraction | research |
| video.frames | playback and sampled frames | browser/video |
| code.test | deterministic tests | engineering |
| workspace.propose | isolated code proposal | engineering |
| workspace.apply | apply reviewed proposal | engineering, owner approval required |

A command requiring multiple capabilities is claimable only by a worker that satisfies all of them, or by an explicitly modelled staged workflow. Do not silently downgrade a task to metadata-only output when a required capability is missing.

## Orchestration and failover

- Prefer the least-cost eligible healthy worker; use local execution where available and authorized.
- Dispatch independent tasks concurrently only when their resources and write scopes do not conflict.
- Apply per-worker concurrency limits and global queue limits to prevent restart storms and duplicate work.
- Mark a worker degraded when heartbeat, provider, browser, or disk checks fail. Stop assigning new work; allow its existing lease to expire or complete safely.
- A replacement host claims recovered work. The orchestrator records the previous attempt and the new owner.
- Use a host capability matrix and health receipts for routing; never infer that a worker can browse, watch video, or edit code merely because its process is online.

## Safety, credentials, and spending

- GUARDIAN independently validates owner binding, task scope, capability, artifact hashes, approval state, and result evidence.
- No host receives a general-purpose owner credential. Use narrowly scoped worker credentials; keep service-role credentials out of local browser processes and untrusted page contexts.
- External submission, publishing, payment, purchase, deletion, signing, merge, deployment, and workspace apply remain separately gated actions.
- Never auto-wake a Codespace or provision a paid host. Any compute with possible billing requires explicit owner approval.
- Use free tiers only when current account-level limits and billing status are verified. A configuration flag is not proof that a provider is free.
- Enforce maximum runtime, concurrency, retries, output size, and provider requests. If a free allowance is uncertain or exhausted, pause or return a clearly labelled partial result; do not fall back to paid services.

## Delivery sequence

### Phase 0 — stabilize the existing single-host contract
- Fix CI and prove claim, lease, heartbeat, completion, expiry, retry and shutdown behavior.
- Record truthful per-cycle receipts and worker identity.
- Preserve the current owner approval and credential boundaries.

### Phase 1 — multi-instance registry
- Add a new per-instance registry table and service-role-only registration/heartbeat/read RPCs.
- Keep the legacy heartbeat endpoint operational during migration.
- Add tests for two instances of the same kind, stale-instance expiry, restart identity, invalid capabilities and credential boundaries.

### Phase 2 — capability-aware claiming
- Add a server-owned command-to-capability map and claim RPC.
- Bind every lease to a worker instance; reject completion/heartbeat from non-owners.
- Prove duplicate delivery, lease takeover and bounded retry behavior with real PostgreSQL integration tests.

### Phase 3 — first independent pools
- Start with the existing hosted Actions controller plus the optional Codespace.
- Add a local worker only after a supervised, revocable pairing flow exists.
- Add separate browser/research and engineering pools only when each has a tested capability contract.
- Keep all hosts replaceable; the queue and audit trail remain the source of truth.

### Phase 4 — measured scale-out
- Run controlled concurrency tests and compare throughput, failure recovery, latency and compute consumption.
- Add hosts only when measurements show a real bottleneck and their cost/availability limits are known.

## Acceptance gates

- Two or more simultaneous instances of one worker kind remain independently visible.
- A command is claimed only by an eligible worker and only one active lease owner exists.
- A stopped worker becomes stale/offline from lease expiry; queued work remains durable.
- A replacement worker safely recovers an expired read-only lease; unsafe work is not replayed.
- A stale worker cannot heartbeat, complete, or overwrite work after takeover.
- GUARDIAN rejects unapproved mutations and invalid owner/task bindings.
- CI proves all above using isolated PostgreSQL; no live migration is applied as part of the design phase.
- No paid host/API, automatic Codespace wake, secret change, merge, or deployment is introduced.
