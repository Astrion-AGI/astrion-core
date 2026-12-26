# E.V.O. Reliability Controller

A deterministic, provider-independent guard for model-driven work. It does not retrain model weights or guarantee correct reasoning. It makes several failure modes observable and enforces a stricter reporting/attempt contract around an agent.

## Contract
- Preserve the declared goal and constraints in task state.
- A success state requires a verified artifact reference and at least one recorded check.
- Failed attempts are recorded with a normalized strategy key.
- Repeating the same failed strategy produces a `change_strategy` directive.
- Explicit blockers and attempt limits stop the task instead of allowing endless retries.
- Communication rules prioritize evidence and concise blocker reporting.

## Use
Import `createReliabilityState`, `recordAttempt`, and `validateCompletion` from `controller.mjs`. Keep the returned state as the durable task record in the host application. Persist each state transition before starting the next attempt.

Example evidence:
```js
{
  verified: true,
  artifact: "https://github.com/org/repo/commit/<sha>",
  checks: ["CI workflow run <id>: passed", "targeted regression suite: passed"]
}
```

## Important limits
This is a deterministic guard library, not an autonomous agent or a neural-network modification. A host must integrate it into its task lifecycle and persist state across restarts. Evidence must come from trusted execution systems; a model's own assertion is not independent verification. Production integration and CI verification are separate steps.

## Engineering task integration

The E.V.O. engineering orchestrator imports `validateCompletion` from this controller and applies it before transitioning a task to `ready_for_review`. A task cannot be presented as review-ready without `verified: true`, a non-empty artifact reference, and at least one recorded check. This is a deterministic completion gate; it does not prove that a test is trustworthy unless the host supplies genuine execution evidence.

## E.V.O. SENTRY

The broader output/action evaluation engine is documented in [SENTRY.md](./SENTRY.md) and exported from [sentry.mjs](./sentry.mjs). It evaluates structured claims, host-trusted evidence references, tool execution reports, completion claims, objective/constraint preservation, repeated failures, and confidence mismatch.

The E.V.O. autonomous code agent uses SENTRY to reject generated or repaired proposals whose declared objective differs from the original task objective. General evidence/action enforcement still requires a host-controlled trusted-evidence registry and integration at each relevant execution boundary.

## Evidence trust boundary

The host-side append-only registry is exported as `SentryEvidenceRegistry`. It records observed tool results, CI outcomes, and host-verified artifacts. See [EVIDENCE-REGISTRY.md](./EVIDENCE-REGISTRY.md). The registry object must remain private to the application host; this code does not authenticate callers.

## Host response boundary

Use `reviewModelResponse()` to evaluate a completed model response before delivery. It requires a host-controlled `SentryEvidenceRegistry`, actual response text, and an explicit claim-inventory completeness signal. It never accepts a caller-supplied evidence array. Use `assertModelResponseAcceptable()` when a non-accept result should block delivery. See [SENTRY.md](./SENTRY.md) and [EVIDENCE-REGISTRY.md](./EVIDENCE-REGISTRY.md).

## Optional independent critic

`reviewWithIndependentCritic()` provides a provider-neutral adapter for a separately configured critic model and claim extractor. It makes no network calls and does not select or pay for a provider. Critic findings can flag a response for correction, but never count as trusted evidence. The host must verify genuine model separation and decide which free/approved provider to inject.
 
## Confidence calibration

`evaluateConfidenceCalibration()` measures confidence calibration using verified tool, test, and CI outcomes. It reports Brier score and expected calibration error, and avoids conclusions from undersized samples. It does not alter model weights.

## Verified failure memory

`SentryFailureMemory` stores append-only, fingerprinted failure patterns only after the host confirms failed execution evidence in the trusted evidence snapshot. A correction can be attached only after separate trusted successful execution evidence. The model cannot write lessons or certify its own recovery. The class supports host-authorized snapshot restoration against a fresh trusted-evidence set. reviewModelResponse() accepts the host-owned memory and automatically checks a proposed strategy against its verified history. Persist snapshot() in a protected durable store and restore it with SentryFailureMemory.restore({ events, trustedEvidence, verifiedByHost: true }); never expose mutation or restore authority to model-facing code.

## Unified SENTRY runtime

SentryRuntime combines the host-controlled evidence registry, verified failure memory, response gate, and a persistent calibration ledger. Record confidence predictions before outcomes, resolve each prediction against a distinct trusted final execution result, and call calibrationReport() for empirical calibration. The ledger and outcomes survive through the runtime snapshot/restore lifecycle. Calibration uses only distinct trusted final execution outcomes and retains the minimum-sample safeguard. The host can persist runtime.snapshot() in its protected task store and restore it with SentryRuntime.restore({ snapshot, verifiedByHost: true }) after authenticating the stored record. A restored runtime revalidates every failure and correction against its trusted evidence snapshot. Keep runtime mutation methods outside model-facing code.
## Engineering orchestrator integration

The engineering orchestrator stores trusted SENTRY evidence and failure events in each serializable task snapshot. recordEngineeringFailure() records a failure only from an existing failed CI/test/check/tool result; failEngineeringTask() records the evidence and transitions the task together. attachEngineeringProposal() can receive proposedStrategy and rejects a strategy found in at least two verified failed occurrences. The autonomous code generator and repairer also accept a host-owned failureMemory plus proposedStrategy and block repeats before making a provider request.
Calibration-aware response review: once the ledger has enough resolved outcomes, SentryRuntime automatically adds a CALIBRATION_WARNING to high-confidence responses when empirical calibration requires recalibration. Insufficient samples do not produce this warning.

## Host-controlled claim extraction gate

reviewExtractedResponse() is the stricter response boundary for integrations that can provide a host-owned claim extractor. It obtains the claim inventory from that callback, not from a model-declared claims field or a caller-supplied completeness flag, then runs the normal SENTRY evidence checks. The callback must be implemented and controlled by trusted host code; do not pass a model tool, request payload, or user-selected callback as the extractor. Each extracted claim must quote a normalized literal span from the reviewed response, preventing the extractor from introducing unrelated claim text. An explicit complete: false always raises CLAIM_INVENTORY_UNVERIFIED, even if every extracted claim has evidence. This interface makes extraction provenance enforceable but cannot guarantee semantic completeness: the extractor itself must be independently validated and tested. Exported from index.mjs.


### Model-declared claim inventories are never trusted as complete

Routes that receive structured claims from a model must use `reviewModelDeclaredClaims()`, not pass the model's completeness boolean directly to `evaluateSentry()`. This adapter checks the supplied claims against host evidence but always records the inventory as incomplete, preserving the model's assertion only as diagnostic metadata. The E.V.O. improvement API uses this fail-closed path. Only a separately validated host-controlled extractor may use `reviewExtractedResponse()` to assert inventory completeness.


The critic adapter treats its own goal/constraint assertions as untrusted. When those checks matter, only the optional host-controlled `inspectResponse` callback may certify objective and constraint coverage; without it, SENTRY emits a review finding rather than accepting the critic's self-report. Extracted claims must quote normalized spans from the reviewed response. The result deliberately reports `declaredDistinctFromPrimary` separately from `independenceVerified`: different model ID strings do not establish independent weights, provider, execution, or context.


The general `reviewModelResponse()` boundary also binds every supplied host-extracted claim to a normalized literal span in the exact response text before evaluating its evidence references. This prevents unrelated or fabricated claim text from entering the review inventory, while semantic completeness remains the responsibility of the independently validated host extractor.

## Live E.V.O. browser and engineering workers

The browser planner reviews each proposed action against the host-owned SENTRY runtime before it can be prepared for approval. The browser executor records success or failure only after an approved action is actually attempted; policy denials, expired approvals, and pre-execution validation failures are not treated as failed strategies. A later successful execution of the same strategy records a separately evidenced correction.

The browser server persists its versioned SENTRY snapshot under the user's protected `.astrion/browser-sentry-runtime.json` state path by default (overridable with `ASTRION_SENTRY_STATE_FILE`). Writes are serialized and atomic, file and directory metadata are synced for crash durability, and the state directory/file permissions are enforced as 0700/0600 even when the directory already exists. A transient write failure does not permanently poison the persistence queue. Startup refuses to silently reset a malformed existing snapshot. The authenticated diagnostics endpoint reports SENTRY activation, evidence/failure counts, and calibration sample status.

The hosted control worker links engineering tasks to host-run workspace tests and approved isolated workspace artifacts. It records failed test evidence in the task's durable SENTRY history, blocks repeat strategies before code generation/repair provider calls, and attaches later successful test evidence as a verified correction. The engineering completion transition restores the task's host-verified evidence and refuses `ready_for_review` unless the artifact and successful checks satisfy SENTRY. These records remain bound to the owner-scoped task store and exact task revisions.

All of these integrations remain inside existing E.V.O. approval boundaries: SENTRY can block a proposal or completion claim, but it cannot authorize code writes, external submissions, commits, merges, or deployments.
