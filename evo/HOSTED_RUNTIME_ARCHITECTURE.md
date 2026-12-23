# E.V.O. hosted runtime and TinyFish-competitive architecture

**Status:** Proposed engineering decision record  
**Date:** 22 December 2026  
**Scope:** Architecture and release gates only. No deployment, migration application, provider activation, secret access, paid service, or customer workload is authorized by this document.

## Executive decision

E.V.O. should be built as a provider-neutral agent and research platform, not as a thin wrapper around one browser vendor. TinyFish is the external capability benchmark, not the architecture to copy.

The current repository has useful foundations: a provider-neutral model gateway, shared knowledge records, a supervised browser agent, a service-role command queue, retry/audit migrations, and CI coverage. It does **not** yet have a verified durable hosted browser runtime or a tenant-scoped research-job/result system. The current `private.evo_control_commands` queue is a founder/control queue and must not be repurposed as a multi-tenant customer research queue.

GitHub Actions remains appropriate for CI and repository maintenance. Do not use GitHub Actions as E.V.O.'s customer-facing execution backend unless GitHub explicitly confirms the proposed commercial use is permitted. The existing stateless dispatcher PR is not a customer runtime and remains disabled by default.

## Product capability target

E.V.O. should eventually provide:

1. Goal-based web research: discover, fetch, extract, normalize, cite and cross-check public evidence.
2. Browser automation: isolated sessions, controlled navigation, page inspection and human-approved interactions.
3. Agent orchestration: planner, browser operator, evidence verifier, synthesis/reviewer and policy guard.
4. Persistent intelligence: tenant-scoped memory, decision history, reusable workflows and evaluation feedback.
5. Operational reliability: durable jobs, leases, idempotency, bounded retries, cancellation, audit events and recovery.
6. Trust: tenant isolation, least privilege, explicit approvals, private results, provenance and budget ceilings.
7. Provider independence: browser and model adapters can be replaced without rewriting the product core.

## Architecture boundaries

### Control plane

- Authenticated API validates identity, workspace membership, request schema, quotas and policy.
- A new research-job subsystem owns customer/tenant jobs. It is separate from founder-only control commands.
- Approval service issues one-use, short-lived approvals bound to tenant, actor, job, action and a hash of the exact approved payload.
- Append-only audit events record lifecycle transitions without copying credentials or unnecessary private content.

### Durable job plane

A future migration should introduce tenant-scoped research jobs with, at minimum:

- `id`, `tenant_id`, `requested_by`, `idempotency_key`;
- `status`: queued, running, succeeded, failed, cancelled, dead_letter;
- validated task specification and policy profile;
- `attempt_count`, bounded `max_attempts`, `available_at`;
- lease owner, lease token/hash and expiry;
- created, started, completed and updated timestamps;
- result reference, safe error code and cancellation metadata.

Enforce a unique idempotency key per tenant. Claims must be atomic (for example, row locking with skip-locked semantics), lease-checked on completion, and safe against stale workers. Only explicitly idempotent read-only stages may retry automatically. Interactive or side-effecting actions must never be replayed automatically.

A separate append-only job-event table should record queued, claimed, heartbeat, approval_requested, approval_consumed, retry_scheduled, succeeded, failed, cancelled and dead_lettered events. Enforce event/job tenant consistency. Worker RPCs must be service-role-only and narrowly scoped.

### Result plane

- Store result records and artifacts in private tenant-scoped storage, never in public-repository Actions artifacts.
- Store source URL, retrieval timestamp, content hash, extraction method, citation metadata and verification status for each evidence item.
- Apply tenant RLS to user-facing reads. The browser worker receives only the minimum job payload and writes through a narrow server-side interface.
- Define retention, export and deletion semantics before customer data is accepted.
- Keep secrets, session cookies and raw authorization headers out of prompts, logs, job payloads and audit events.

### Execution plane

Define an adapter contract so the orchestration core is not coupled to Cloudflare, Browserless, TinyFish or any single runtime:

- `createSession(policy, tenantScope)`
- `navigate(session, approvedUrl)`
- `inspect(session, extractionSpec)`
- `closeSession(session)`
- `health()`

The adapter must report capability limits (JavaScript support, session lifetime, concurrency, geography, file handling, network policy, timeout and cost). A runtime is not production-eligible until its network boundary is independently tested.

## Runtime selection: evidence before commitment

### Candidate A — Cloudflare Workers + Browser Run

Promising low-cost MVP candidate because it offers a hosted browser binding and can be called from a Worker. It is not yet approved as the production runtime.

Known constraints from the reviewed documentation: the Free Browser Run allowance is limited (10 browser minutes/day, three concurrent browsers, short session timeout); Workers Free has request/CPU limits. Browser Run Guardrails provide hostname allowlisting, but hostname allowlisting alone is not proof against DNS rebinding, private-IP resolution or other SSRF paths. Before use with untrusted URLs, test DNS rebinding, redirects, subresources, WebSockets, WebRTC, IPv4/IPv6, alternate IP encodings and egress behavior. If host-level egress isolation cannot be demonstrated, restrict the MVP to a curated fixed source list and reject arbitrary URLs.

### Candidate B — Browserless

A previously created account and repository secret exist, but a successful E.V.O. session has not been verified. Do not assume the secret is valid, spend credits, or enable a workflow. Verify free allowance, session limits, network controls, data handling and terms before considering it.

### Candidate C — GitHub Actions

Use for CI, tests, release automation and repository reporting only. Do not use as a persistent queue consumer or customer-facing agent runtime without explicit provider confirmation that the use is permitted.

### Decision gate

Build the runtime adapter interface and a deterministic fake adapter first. Select one hosted adapter only after:
1. a no-cost or explicitly approved cost envelope is confirmed;
2. tenant isolation and session cleanup are demonstrated;
3. DNS/SSRF and egress controls pass adversarial tests;
4. privacy, retention and provider terms are reviewed;
5. an independent security review passes.

## Browser security policy

Default deny. The initial research profile should:
- allow only HTTPS on standard ports;
- allow only curated public research domains;
- reject IP-literal hosts, credentials in URLs, local/private/link-local/multicast/reserved destinations and mixed DNS answer sets;
- revalidate every redirect and every subresource at the network boundary;
- pin validated DNS answers to the actual connection;
- block non-HTTP protocols, WebSockets, direct UDP/WebRTC and downloads unless a separately reviewed capability requires them;
- disable page JavaScript for the first static-research profile; enable it only in a separate sandboxed profile after network controls are proven;
- prevent browser credentials from being exposed to page content or model context;
- enforce per-job time, page, byte, request and concurrency budgets.

A browser-level hostname allowlist is defense in depth, not an SSRF boundary by itself. Prefer network-level egress enforcement and isolated per-job execution.

## Approval model

Read-only public research may run automatically only within an explicitly configured policy and quota. Any action that can change external state (clicking a submit button, sending messages, purchases, account changes, uploads, publishing, code merge or deployment) requires:
- a clear preview of the exact action and target;
- a one-use approval bound to the exact action payload;
- a short expiry and actor/tenant binding;
- replay protection and audit event;
- a final policy check immediately before execution.

No model, browser agent or reviewer may grant its own approval. Reviewer agents can veto or request clarification but cannot execute actions.

## Evaluation against TinyFish

Do not claim superiority from feature lists. Build a reproducible benchmark with fixed public tasks and identical inputs. Score each system on:
- task completion and factual accuracy;
- citation correctness and evidence coverage;
- robustness to redirects, dynamic pages and malformed content;
- tenant isolation and security policy compliance;
- median and p95 latency;
- cost per successful task;
- recovery after timeout, browser crash and worker restart;
- reproducibility and audit completeness.

A security violation or fabricated citation is a hard failure, not something averaged away. Publish task definitions, expected evidence, scoring weights and test environment before comparing results. Never send confidential user data to TinyFish or another competitor for benchmarking.

## Implementation sequence

### Stage 1 — architecture and contracts
- [x] Record why the founder control queue is not a customer job queue.
- [x] Define a provider-neutral browser runtime boundary.
- [x] Define tenant-scoped job, result, approval and audit requirements.
- [ ] Independent review by Claude plus adversarial review by another model.
- [ ] Convert this decision record into migration/API implementation tasks.

### Stage 2 — safe multi-tenant job core
- [ ] Add tenant-scoped jobs, events and private result metadata.
- [ ] Add atomic claim/lease/heartbeat/complete/cancel RPCs with service-role-only grants.
- [ ] Add tenant RLS and cross-tenant negative tests.
- [ ] Add one-use approval proof and replay tests.
- [ ] Add idempotency, bounded retry, dead-letter and stale-worker tests.

### Stage 3 — runtime proof
- [ ] Implement fake runtime and adapter contract tests.
- [ ] Test the selected hosted browser on a curated public domain set.
- [ ] Complete DNS rebinding, SSRF, redirect and egress adversarial tests.
- [ ] Verify cleanup, isolation, quotas and cost accounting.
- [ ] Obtain independent security review.

### Stage 4 — research product
- [ ] Add source registry, extraction schemas and evidence provenance.
- [ ] Add citation/evidence verifier and contradiction detection.
- [ ] Add research reports and dataset export.
- [ ] Add repeatable TinyFish benchmark harness.

### Stage 5 — controlled release
- [ ] Verify backups, restore, deletion, retention and monitoring.
- [ ] Enable leaked-password protection and complete Supabase security review.
- [ ] Run synthetic multi-tenant end-to-end tests.
- [ ] Founder approval required before any production deployment or customer onboarding.

## Non-goals for this phase

- No always-on/autonomous claim before a durable worker is deployed and monitored.
- No arbitrary unrestricted browsing.
- No customer data in public GitHub artifacts.
- No paid service, top-up, subscription or model API call without explicit cost approval.
- No production migration, deployment, secret rotation or external side effect under this architecture-only change.

## Current truth

The existing E.V.O. console, shared core and supervised browser code are real foundations. The independent hosted runtime, tenant-scoped research queue/results, full approval lifecycle and production security gates remain unfinished. This document is a design proposal, not evidence that those capabilities are already operating.
