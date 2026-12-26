import { nextHostTimestamp, observeHostTimestamp } from "./host-clock.mjs";

const ALLOWED_KINDS = new Set([
  "web_source", "document_source", "file_source", "database_record",
  "tool_result", "action_result", "artifact", "commit", "pull_request",
  "test_result", "ci_run", "check"
]);
const MAX_RECORDS = 500;
const MAX_REF = 500;
const ALLOWED_OUTCOMES = new Set(["success", "failed", "failure", "cancelled", "skipped", "observed", "verified", "completed"]);

function required(value, label, max = MAX_REF) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(label + " must be a non-empty string of at most " + max + " characters.");
  }
  return value.trim();
}

/**
 * Host-side append-only evidence index. Only the application host should hold
 * this object and call its record methods after observing real tool/CI/file
 * results. Never expose mutation methods to a model or pass model-authored
 * evidence into this registry.
 */
export class SentryEvidenceRegistry {
  #records = new Map();

  static restore({ records, verifiedByHost } = {}) {
    if (verifiedByHost !== true) throw new Error("Restoring SENTRY evidence requires host-side authorization.");
    if (!Array.isArray(records) || records.length > MAX_RECORDS) throw new TypeError("SENTRY evidence snapshot is invalid.");
    const registry = new SentryEvidenceRegistry();
    for (const record of records) {
      if (!record || typeof record !== "object") throw new TypeError("SENTRY evidence snapshot record is malformed.");
      if (record.recordedAt !== undefined) observeHostTimestamp(record.recordedAt);
      registry.#recordObservedResult({ ref: record.ref, kind: record.kind, observer: record.observer, outcome: record.outcome }, record.recordedAt);
    }
    return registry;
  }

  /** @param {{ref?: string, kind?: string, observer?: string, outcome?: string}} input */
  #recordObservedResult({ ref, kind, observer, outcome = "observed" } = {}, recordedAt = nextHostTimestamp()) {
    const key = required(ref, "Evidence reference");
    const evidenceKind = required(kind, "Evidence kind", 80);
    const observedBy = required(observer, "Evidence observer", 120);
    if (["model", "assistant", "llm", "language-model"].includes(observedBy.toLowerCase())) throw new Error("Model-authored evidence cannot be registered as trusted.");
    const result = required(outcome, "Evidence outcome", 80);
    if (typeof recordedAt !== "string" || !Number.isFinite(Date.parse(recordedAt))) throw new TypeError("Evidence timestamp is invalid.");
    if (!ALLOWED_KINDS.has(evidenceKind)) throw new TypeError("Unsupported trusted evidence kind: " + evidenceKind);
    if (!ALLOWED_OUTCOMES.has(result)) throw new TypeError("Unsupported trusted evidence outcome: " + result);
    if (this.#records.has(key)) throw new Error("Evidence references are immutable and unique: " + key);
    if (this.#records.size >= MAX_RECORDS) throw new RangeError("SENTRY evidence registry is full.");
    const record = Object.freeze({
      ref: key,
      kind: evidenceKind,
      observer: observedBy,
      outcome: result,
      recordedAt
    });
    this.#records.set(key, record);
    return record;
  }

  recordObservedResult(input = {}) {
    return this.#recordObservedResult(input);
  }

  /** @param {{ref?: string, toolName?: string, status?: string}} input */
  recordToolResult({ ref, toolName, status } = {}) {
    if (status !== "success" && status !== "failed") throw new TypeError("Tool result status must be success or failed.");
    return this.recordObservedResult({
      ref, kind: "tool_result", observer: required(toolName, "Tool name", 120), outcome: status
    });
  }

  /** @param {{ref?: string, workflow?: string, conclusion?: string}} input */
  recordCiRun({ ref, workflow, conclusion } = {}) {
    if (!["success", "failure", "cancelled", "skipped"].includes(conclusion)) {
      throw new TypeError("CI conclusion must be success, failure, cancelled, or skipped.");
    }
    return this.recordObservedResult({
      ref, kind: "ci_run", observer: required(workflow, "Workflow name", 120), outcome: conclusion
    });
  }

  /** @param {{ref?: string, testName?: string, status?: string}} input */
  recordTestResult({ ref, testName, status } = {}) {
    if (status !== "success" && status !== "failed") throw new TypeError("Test result status must be success or failed.");
    return this.recordObservedResult({
      ref, kind: "test_result", observer: required(testName, "Test name", 120), outcome: status
    });
  }

  /** @param {{ref?: string, checkName?: string, status?: string}} input */
  recordCheckResult({ ref, checkName, status } = {}) {
    if (status !== "success" && status !== "failed") throw new TypeError("Check result status must be success or failed.");
    return this.recordObservedResult({
      ref, kind: "check", observer: required(checkName, "Check name", 120), outcome: status
    });
  }

  /** @param {{ref?: string, artifactType?: string, verifiedByHost?: boolean}} input */
  recordArtifact({ ref, artifactType, verifiedByHost } = {}) {
    if (verifiedByHost !== true) throw new Error("An artifact can be registered only after host-side verification.");
    return this.recordObservedResult({
      ref, kind: "artifact", observer: required(artifactType, "Artifact type", 120), outcome: "verified"
    });
  }

  snapshot() {
    return Object.freeze([...this.#records.values()].map(record => Object.freeze({
      ref: record.ref,
      kind: record.kind,
      outcome: record.outcome
    })));
  }

  auditSnapshot() {
    return Object.freeze([...this.#records.values()]);
  }

  get size() {
    return this.#records.size;
  }
}
