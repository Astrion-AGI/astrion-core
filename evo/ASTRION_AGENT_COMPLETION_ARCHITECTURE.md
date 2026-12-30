# ASTRION Agent Completion Architecture

**Status:** Architecture proposal and readiness plan only. No specialist agent is claimed runnable by this document.
**Owner:** ASTRION founder
**Scope:** Mission D — complete the ASTRION agent system and solve supervised YouTube video access for VIE.

## 1. Verified starting point

The canonical main-branch runtime capability registry currently lists E.V.O. as implemented; ORCHESTRATOR, FORGE, SENTINEL, NOVA, LEDGER, ATLAS and PULSE remain documented-only on main. A separate draft PR #549 now contains a deterministic ORCHESTRATOR planning library and registry update; it marks ORCHESTRATOR implemented-but-not-runnable, pending review and merge. Guardian is independent oversight, not a delegated agent.

The existing multi-model coordinator has four distinct provider stages:
- Groq: planner / proposal generator.
- OpenRouter: independent reviewer.
- CLōD: independent auditor.
- Cloudflare Workers AI: final independent auditor.

These are provider workers inside one E.V.O. coordination flow. They are **not yet four independent ASTRION agents**. Their availability depends on runtime credentials, explicit free-tier confirmations, provider quotas and Guardian checks. With the Codespace stopped, current live credential/provider availability is not verified.

Existing code foundations include:
- `evo/browser-agent/multi-ai-coordinator.mjs`: bounded multi-provider plan, parallel independent review and unanimous model review before human review.
- `evo/code-agent/coordinated-code-agent.mjs`: structured engineering proposal and independent provider review.
- `evo/code-agent/astrion-agent-registry.mjs`: truthful capability registry.
- `evo/code-agent/dual-mission-runtime.mjs` and `evo/browser-agent/dmp-control-bridge.mjs`: bounded task decomposition, resource claims, leases and four-workstream support in code.
- `evo/code-agent/evolutionary-research-engine.mjs`: evidence-bound research lifecycle.
- `evo/browser-agent/video-research-session.mjs`: bounded public video discovery, metadata/caption extraction and live frame sampling.
- `evo/browser-agent/extension/` and `evo/android-native/`: separate desktop authenticated-tab and Android MediaProjection capture directions.

## 2. Specialist role contracts

Every role must have a versioned input/output schema, explicit allowed tools, denied actions, resource ceiling, timeout, checkpoint format, evidence requirements, test suite and truthful runtime status.

| Role | Primary responsibility | Initial bounded tools | Required output |
|---|---|---|---|
| ORCHESTRATOR | Decompose founder missions, manage dependencies, schedule independent work and reconcile results. | DMP planner, capability registry, resource-claim scheduler, status ledger. | Mission DAG, assignments, dependencies, conflict-free schedule and checkpoint references. |
| FORGE | Software engineering, repair proposals and isolated implementation. | Read-only source inspection, approved workspace proposal/apply flow, fixed test runners. | Patch proposal, source diff, tests, risks and exact artifact hash. |
| SENTINEL | Adversarial security and policy review of agent proposals and external content. | Read-only policy scanners, provenance checks, network-scope checks and test evidence. | Threat findings, policy verdict, blocked actions and required mitigations. It never replaces independent Guardian oversight. |
| NOVA | Scientific/technical research, hypotheses, experiment design and evaluation. | Public research, VIE, EIRP and reproducible benchmark runners. | Evidence-backed observations, uncertainty, falsifiable hypotheses and controlled experiment proposals. |
| LEDGER | Durable mission state, CONTINUUM evidence, usage/cost records and audit integrity. | Append-only record APIs, checkpoint manifests, hash verification and read-only quota inspection. | Versioned event/usage records, integrity status and recovery references. |
| ATLAS | Knowledge retrieval, provenance, cross-mission context and reusable skill discovery. | Approved repository/project search, source-index retrieval, provenance-verified KSE. | Cited context package, source hashes, relevance and uncertainty. |
| PULSE | Runtime health, worker heartbeats, queue/lease monitoring and recovery alerts. | Read-only diagnostics, heartbeat and workflow status queries. | Health state, stale lease/worker findings, safe-stop alerts and recovery suggestions. |

Guardian remains an independent authority outside this agent roster. No specialist can approve its own work, approve another agent's consequential action, waive policy, or self-assign unbounded resources.

## 3. Four-model provider design

The four current provider stages should remain separate, independently attributable and failure-isolated:
1. Groq produces the initial structured plan.
2. OpenRouter challenges assumptions and evidence.
3. CLōD performs an independent audit.
4. Cloudflare performs a final independent audit.

The coordinator must preserve the existing rule that missing, malformed, quarantined, quota-exhausted or non-unanimous provider reviews block human-review readiness. It must never silently switch to a paid provider or imply that a missing provider completed its review.

Provider diversity does not itself create agent diversity. Specialist roles need their own domain-specific policies, tools, state, checkpoints and evaluations, even when several roles use the same model provider. Model calls should be assigned per task based on domain and availability, not hard-coded as one agent per vendor.

## 4. YouTube/VIE resolution path

Do not bypass YouTube verification, authentication, DRM, anti-bot checks or access restrictions. Use three permitted paths, in priority order:

1. **Public headless path:** VIE's bounded metadata/caption/playback sampling for videos accessible without a challenge. Record exact playback seconds and frame hashes; safe-stop on verification.
2. **Authenticated desktop bridge:** user opens the desired YouTube video in their own Chrome/Edge session, explicitly pairs the extension, and initiates capture. No cookie/password access, background recording or challenge bypass. Desktop capture still needs a real-browser acceptance test.
3. **Android capture bridge:** user starts the video in their own Android YouTube app and explicitly grants MediaProjection screen capture. The current companion captures up to six local JPEG samples and opens Android's share sheet. The merged Android provenance layer records a monotonic capture offset, UTC receipt time, dimensions, byte size and SHA-256 for each frame, plus a manifest sidecar; it explicitly marks source-player time as unverified. Draft PR #551 adds a same-origin Android PWA share target that receives the JPEGs and manifest into a local IndexedDB inbox, verifies hashes/offset metadata and shows previews; its dedicated CI and repository quality checks pass. It does not upload or analyze them. Authenticated hosted VIE intake, one-time pairing, explicit upload consent and server-side provenance validation still need implementation. The Android build CI pass is not proof of on-device capture or AI analysis.

For Mission B, the VIE multi-video batch is capped at five selected videos and six visual frames across a session. Allocation must be fair and deterministic; every video must retain its own access, playback, caption, frame and analysis status. The model must not claim it watched a video if it only saw metadata or captions.

## 5. Implementation sequence and gates

### Stage 0 — foundations and contracts
- Preserve the truthful registry: only proven agents are marked implemented/runnable.
- Define versioned role contracts and deterministic tests for every role.
- Define a common task envelope: mission ID, task ID, role, owner, input hashes, allowed tools, denied actions, resource ceiling, deadline, checkpoint, output schema and approval state.
- Establish cross-agent message provenance and reject untrusted instructions embedded in task evidence.

### Stage 1 — specialist runtimes
- ORCHESTRATOR Stage 1 is implemented in draft PR #549: deterministic mission-DAG validation and a resource-aware, founder-capacity-reserved schedule preview using DMP. Its DMP runtime tests and repository quality checks pass. It is intentionally non-runnable: preview state is not persisted and it does not execute tasks. Hosted persistence, worker recovery and independent Guardian acceptance remain open gates.
- Build FORGE using existing isolated workspace proposal/apply controls.
- Build NOVA on the EIRP engine and VIE evidence pipeline.
- Build ATLAS and LEDGER over independently verified knowledge and persistence APIs.
- Build SENTINEL as an independent proposal/security checker.
- Build PULSE as a read-only runtime monitor.
- Each role remains `implemented_not_runnable` until its own unit, integration, failure-recovery and authorization tests pass.

### Stage 2 — parallel multi-agent execution
- Prove four separate specialist tasks can execute simultaneously with isolated workspaces and resource claims.
- Test lease expiry, duplicate delivery, crash recovery, cancellation, quota exhaustion, provider failure and conflicting file/resource claims.
- Preserve one reserved founder-delivery lane.
- Never count multiple model calls in one sequential E.V.O. flow as parallel agents.

### Stage 3 — YouTube acceptance
- Complete desktop authenticated-tab capture in a real Chrome/Edge session.
- Complete Android MediaProjection capture on the actual device, then implement and verify the authenticated frame-upload handoff.
- Verify frame timestamps, source provenance, SHA-256, visible playback advancement and model-attested analysis.
- Keep headless YouTube challenge results as blocked, not passed.

### Stage 4 — production readiness
- Independent GUARDIAN health and durable audit path.
- Production DMP/CONTINUUM schema and RPCs verified only after independent backup and isolated restore plus explicit approval.
- Feature flag remains off until the full safety, recovery and parallel-execution gates pass.
- No merge, deployment, production migration, paid provider or spending without the required owner approvals.

## 6. Acceptance criteria

ASTRION agent development is complete only when:
- All seven specialist roles have tested, independently addressable runtime entrypoints and accurate registry status.
- The four-provider review chain is proven with explicit per-provider receipts and graceful fail-closed behavior.
- Four independent missions run concurrently in isolated execution contexts with durable checkpoints and no resource conflicts.
- Guardian independently enforces permissions, budgets, safety and approvals.
- A failed agent can be recovered or safely retried without losing committed work or duplicating external actions.
- YouTube/VIE can analyze user-authorized videos through at least one real supported capture path and preserves evidence provenance.
- All results distinguish proposed, implemented, tested, demonstrated and deployed.

**Current truth:** The architecture foundations exist. On canonical main, only E.V.O. is registered as implemented; draft PR #549 proposes ORCHESTRATOR as implemented-but-not-runnable. Production DMP remains disabled. Draft PR #542's Guardian checkpoint utility tests now also reject forged manifest head commits, mismatched bundle ref inventories and in-repository destinations before creating files; the dedicated checkpoint test and repository quality workflows pass. The four provider stages are coordinator workers, not four autonomous specialist agents. The latest remote-worker live smoke reached the public YouTube watch URL but received a sign-in verification challenge; playback was not attempted, zero frames were captured, and VIE safely recorded the blocked status. Draft PR #548 hardens this to stop on any detected verification challenge even if hydrated player metadata or a decoded frame is also present; its browser-agent, remote-worker and repository quality checks pass. Draft PR #551 has passing local-only Android evidence intake tests. Desktop authenticated capture still needs real-browser acceptance, and Android capture provenance needs on-device acceptance plus authenticated hosted VIE intake. The Android CI build and provenance unit tests do not prove actual device capture or end-to-end AI analysis.