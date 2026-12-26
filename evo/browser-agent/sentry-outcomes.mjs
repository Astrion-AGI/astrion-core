import crypto from "node:crypto";
import { SentryRuntime } from "../reliability/runtime.mjs";

/** Record only host-observed outcomes after a browser operation was actually attempted. */
export function recordBrowserActionOutcome(runtime, { strategy, outcome } = {}) {
  if (!(runtime instanceof SentryRuntime)) throw new TypeError("A host-owned SENTRY runtime is required.");
  if (typeof strategy !== "string" || !strategy.trim() || strategy.length > 300) throw new TypeError("A valid browser strategy is required.");
  if (outcome !== "success" && outcome !== "failed") throw new TypeError("Browser action outcome must be success or failed.");
  const evidence = runtime.evidenceRegistry.recordObservedResult({
    ref: "browser-action:" + crypto.randomUUID(),
    kind: "action_result",
    observer: "evo-browser-agent",
    outcome
  });
  if (outcome === "success") return { recorded: true, outcome, evidenceRef: evidence.ref };
  const failure = runtime.recordVerifiedFailure({
    strategy,
    failureCode: "BROWSER_ACTION_FAILED",
    summary: "The browser host observed the approved action fail during execution.",
    evidenceRefs: [evidence.ref]
  });
  return {
    recorded: true,
    outcome,
    evidenceRef: evidence.ref,
    occurrences: failure.occurrenceCount,
    blockedAfterRepeatedFailure: failure.occurrenceCount >= 2
  };
}
