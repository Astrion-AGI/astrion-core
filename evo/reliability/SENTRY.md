# E.V.O. SENTRY — Reliability Evaluation Engine

SENTRY is a provider-neutral, deterministic evaluator for structured model claims and agent actions. It is designed to sit between a model/agent and a host application that decides whether to accept, correct, or reject an output.

## Current checks

- **Evidence-backed claims:** every claim marked as requiring evidence must cite a reference in the host's trusted-evidence set.
- **Objective and constraints:** exact structured objective/constraint preservation checks.
- **Tool execution honesty:** an action reported as successful must have a matching successful execution record and a trusted evidence reference whose kind is specifically `tool_result` or `action_result`.
- **Completion honesty:** completion requires a trusted artifact/commit/PR reference and at least one trusted test, CI, or check result.
- **Repeated failures:** detects a proposed strategy that appears in at least two prior failed attempts.
- **Confidence mismatch:** flags very high confidence alongside unresolved high/critical findings.
- **Contradiction signals:** accepts structured contradiction signals from a separate reviewer for explicit human/critic review.

## API

`evaluateSentry(input)` returns a structured evaluation with `decision: accept | correct | reject`, findings, checked counts, and limitations.

`assertSentryAcceptable(input)` throws unless the decision is `accept`. A host should use this only at a boundary where a rejection is safe and recoverable.

Trusted evidence is supplied by the host, for example:

```js
const trustedEvidence = [
  { ref: "commit:abc123", kind: "commit" },
  { ref: "ci:run-42", kind: "ci_run" }
];
```

Evidence references must be created from actual trusted tool responses or execution records. Never populate this list from a model's unsupported assertion.

## Example

```js
import { evaluateSentry } from "./sentry.mjs";

const evaluation = evaluateSentry({
  claims: [{ id: "claim-1", text: "The test passed", evidenceRefs: ["ci:run-42"] }],
  trustedEvidence: [{ ref: "ci:run-42", kind: "ci_run" }],
  completionClaim: {
    claimed: true,
    artifactRef: "commit:abc123",
    checkRefs: ["ci:run-42"]
  }
});
```

## Boundaries and limitations

SENTRY is an output-level evaluator, not a new GPT model. It does not update neural-network weights, read hidden chain-of-thought, guarantee factual truth, or intercept every response in the native ChatGPT app. It mechanically checks structured data and evidence references. Semantic truth, nuanced reasoning, and free-form contradictions require independent model review, authoritative sources, or human verification.

A trusted-evidence registry is a host responsibility. If the host allows the model to self-register evidence, the trust boundary is broken. The evaluator must run inside an application/agent wrapper that controls the evidence registry and action results.

## Security posture

- No network access, provider API, paid service, secret, or deployment is required.
- The module is side-effect free.
- It does not execute proposed actions.
- Rejection is advisory unless the host enforces the result at a decision boundary.

## Trusted evidence registry

Use `SentryEvidenceRegistry` from `evidence-registry.mjs` to keep a host-controlled, append-only index of observed tool results, CI outcomes, and host-verified artifacts. Its `snapshot()` can be passed to `evaluateSentry()`; outcome metadata ensures failed tool calls and failed/skipped CI runs cannot establish success.

Keep the registry and its mutation methods private to the application host. This module does not authenticate its caller; exposing it to a model or accepting model-authored records would invalidate the trust boundary. See [EVIDENCE-REGISTRY.md](./EVIDENCE-REGISTRY.md).

## Model response gate

`reviewModelResponse()` in [response-gate.mjs](./response-gate.mjs) is the host-facing wrapper for evaluating a completed model response. It requires the host's private `SentryEvidenceRegistry`, a response text, and an explicit claim-inventory completeness signal. It obtains trusted evidence from the registry itself; callers cannot pass a substitute evidence array through this API. Use `assertModelResponseAcceptable()` when the host wants a non-accept decision to throw and block delivery.

## Independent critic adapter

`reviewWithIndependentCritic()` accepts host-injected `extractClaims` and `critic` callbacks. It requires distinct primary/critic model identifiers, combines extracted claims with critic-reported unsupported claims and contradictions, and sends the result through the same response gate. Critic output can only add warnings; it cannot register evidence or certify a fact.

No model provider is selected and no network/API call is made by this adapter. The host must supply and verify genuinely independent model endpoints and decide whether a free provider/quota is available. Distinct identifier strings alone do not prove model independence.

## Confidence calibration

`evaluateConfidenceCalibration()` computes Brier score, expected calibration error, and reliability bins from predictions paired with host-trusted final outcomes. It reports `insufficient_data` until the configured sample threshold is reached, and flags high calibration error. This measures observed calibration; it does not train or modify model weights.

## Verified failure memory

SentryFailureMemory records fingerprinted failure patterns only when trusted failed test, CI, check, or tool evidence is present. Corrections require distinct trusted successful execution evidence. Duplicate evidence references, duplicate failure fingerprints, unverified restore attempts, and corrections without a preceding failure are rejected. snapshot() exposes an append-only event sequence; restore() replays it only when the host authorizes restoration and supplies trusted historical evidence. Pass the memory object to reviewModelResponse() with proposedStrategy to have SENTRY automatically detect repeated failed approaches. The library does not choose or provide a durable database; the host must persist snapshots securely and revalidate evidence on restoration.
## Unified host runtime and persistence

SentryRuntime combines evidence registration, append-only verified failure memory, response evaluation, confidence calibration, and snapshot restoration. Its calibration ledger records model confidence before an outcome is known, then resolves each prediction against a distinct trusted final tool/test/CI/check outcome. calibrationReport() computes Brier score and expected calibration error from the resolved ledger. The prediction and outcome events are included in runtime snapshots. It records repeated occurrences even when the same strategy and failure code recur, provided each occurrence has new trusted execution evidence. A verified correction must cite separate successful execution evidence and resolves only one recorded occurrence. The host persists the JSON snapshot in protected storage and restores it only after authenticating the stored record. Restoration replays the event log against the host-supplied evidence snapshot; it is not a substitute for securing the storage layer.
## Engineering task enforcement

The engineering orchestrator persists SENTRY evidence and failure events inside the serializable task state. A failed task can be recorded atomically with failEngineeringTask(); a proposal can be checked against the task's verified history by passing proposedStrategy to attachEngineeringProposal(). The autonomous code generator and repairer accept the same host-owned failure memory and reject a repeated strategy before invoking the model provider.
## Calibration-aware confidence

When a SENTRY runtime has enough resolved prediction/outcome samples, it automatically supplies the host-generated calibration report to response review. If recent verified outcomes show poor calibration, a high-confidence response receives a CALIBRATION_WARNING finding. Small samples remain marked insufficient_data and do not trigger this warning.

## Model-declared claim inventories

A model returning JSON such as `claims: [...]` and `claim_inventory_complete: true` has not independently verified that it listed every factual statement in its own response. Integrations must not forward that boolean as trusted completeness. Use `reviewModelDeclaredClaims()` for model-supplied structured inventories: SENTRY checks each supplied claim against host evidence but always marks the inventory incomplete and records the model's assertion as untrusted metadata. The E.V.O. improvement API follows this rule. Only `reviewExtractedResponse()`, backed by a separately validated host-controlled extractor, can report host extraction completeness. Even then, semantic completeness depends on the extractor's independently tested quality.


## Independent critic trust boundary

The optional critic is a warning source, not an authority. Its claims about objective preservation and constraint coverage are ignored. If these checks are requested, only a host-controlled `inspectResponse` callback may certify them; without that callback, SENTRY adds a review finding. Extracted claims must quote normalized literal spans from the reviewed response. Distinct primary/critic model identifiers are only declared metadata and do not prove independent weights, provider, execution, or context; the result exposes `independenceVerified: false` unless a future host verifier establishes it.
