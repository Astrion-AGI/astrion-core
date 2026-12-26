import { createHash } from "node:crypto";

const MAX_ENTRIES = 1000;
const MAX_EVENTS = 5000;
const MAX_TEXT = 2000;
const MAX_REFS = 20;

function required(value, label, max = MAX_TEXT) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(label + " must be a non-empty string of at most " + max + " characters.");
  }
  return value.trim();
}

function normalize(value) {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function refs(value, label) {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_REFS) {
    throw new TypeError(label + " must contain between 1 and " + MAX_REFS + " evidence references.");
  }
  const normalized = value.map(item => required(item, label, 500));
  if (new Set(normalized).size !== normalized.length) throw new Error(label + " must not contain duplicate references.");
  return normalized;
}

function trustedEvidenceMap(value) {
  if (!Array.isArray(value)) throw new TypeError("Trusted evidence must be an array.");
  const map = new Map();
  for (const item of value) {
    if (!item || typeof item.ref !== "string" || !item.ref.trim()) throw new TypeError("Trusted evidence entries require a reference.");
    if (map.has(item.ref)) throw new Error("Duplicate trusted evidence reference: " + item.ref);
    map.set(item.ref, item);
  }
  return map;
}
function fingerprint(strategy, failureCode) {
  return createHash("sha256")
    .update(normalize(strategy) + "\u0000" + normalize(failureCode))
    .digest("hex");
}

/**
 * Host-owned append-only memory of verified failure patterns.
 * Only the host may call mutation methods, after checking real execution
 * outcomes. Model-authored success/failure assertions are never evidence.
 */
export class SentryFailureMemory {
  #entries = new Map();
  #events = [];
  /** Rebuild memory only when the host supplies trusted historical evidence. */
  static restore({ events, trustedEvidence, verifiedByHost } = {}) {
    if (verifiedByHost !== true) throw new Error("Restoring SENTRY memory requires host-side authorization.");
    if (!Array.isArray(events) || events.length > MAX_EVENTS) throw new TypeError("SENTRY event snapshot is invalid.");
    const memory = new SentryFailureMemory();
    for (const event of events) {
      if (!event || typeof event !== "object") throw new TypeError("SENTRY snapshot event is malformed.");
      if (event.type === "verified_failure") {
        if (event.id !== fingerprint(required(event.strategy, "Strategy", 300), required(event.failureCode, "Failure code", 100))) throw new Error("SENTRY snapshot failure fingerprint is invalid.");
        memory.recordVerifiedFailure({ strategy: event.strategy, failureCode: event.failureCode, summary: event.summary, evidenceRefs: event.evidenceRefs, trustedEvidence, verifiedByHost: true });
      } else if (event.type === "verified_failure_repeat") {
        const expectedId = fingerprint(required(event.strategy, "Strategy", 300), required(event.failureCode, "Failure code", 100));
        if (event.id !== expectedId) throw new Error("SENTRY snapshot repeat fingerprint is invalid.");
        memory.recordVerifiedFailure({ strategy: event.strategy, failureCode: event.failureCode, summary: event.summary, evidenceRefs: event.evidenceRefs, trustedEvidence, verifiedByHost: true });
      } else if (event.type === "verified_correction") {
        const failure = memory.#entries.get(event.id);
        if (!failure) throw new Error("SENTRY snapshot correction has no preceding failure.");
        memory.recordVerifiedCorrection({ strategy: failure.strategy, failureCode: failure.failureCode, correction: event.correction, evidenceRefs: event.evidenceRefs, trustedEvidence, verifiedByHost: true });
      } else {
        throw new Error("Unknown SENTRY snapshot event type.");
      }
    }
    return memory;
  }

  recordVerifiedFailure({
    strategy,
    failureCode,
    summary,
    evidenceRefs,
    trustedEvidence,
    verifiedByHost
  } = {}) {
    if (verifiedByHost !== true) throw new Error("A failure lesson requires host-side verification.");
    const key = required(strategy, "Strategy", 300);
    const code = required(failureCode, "Failure code", 100).toUpperCase();
    const description = required(summary, "Failure summary", 1000);
    const sourceRefs = refs(evidenceRefs, "Failure evidence references");
    const trusted = trustedEvidenceMap(trustedEvidence);
    const verified = sourceRefs.every(ref => {
      const item = trusted.get(ref);
      return item && ["test_result", "ci_run", "check", "tool_result", "action_result"].includes(item.kind)
        && ["failed", "failure"].includes(item.outcome);
    });
    if (!verified) throw new Error("Failure evidence must reference trusted, observed failed execution results.");
    const id = fingerprint(key, code);
    const prior = this.#entries.get(id);
    if (prior) {
      const alreadyUsed = new Set([...prior.evidenceRefs, ...prior.correctionEvidenceRefs]);
      if (sourceRefs.some(ref => alreadyUsed.has(ref))) throw new Error("A repeated failure requires new, distinct execution evidence.");
      if (this.#events.length >= MAX_EVENTS) throw new RangeError("SENTRY failure event log is full.");
      const recordedAt = new Date().toISOString();
      const occurrence = Object.freeze({ summary: description, evidenceRefs: Object.freeze(sourceRefs), recordedAt });
      const updated = Object.freeze({
        ...prior,
        occurrenceCount: prior.occurrenceCount + 1,
        evidenceRefs: Object.freeze([...prior.evidenceRefs, ...sourceRefs]),
        occurrences: Object.freeze([...prior.occurrences, occurrence])
      });
      this.#entries.set(id, updated);
      this.#events.push(Object.freeze({ type: "verified_failure_repeat", id, strategy: key, failureCode: code, summary: description, evidenceRefs: Object.freeze(sourceRefs), recordedAt }));
      return updated;
    }
    if (this.#entries.size >= MAX_ENTRIES) throw new RangeError("SENTRY failure memory is full.");
    if (this.#events.length >= MAX_EVENTS) throw new RangeError("SENTRY failure event log is full.");
    const recordedAt = new Date().toISOString();
    const entry = Object.freeze({
      id,
      strategy: key,
      normalizedStrategy: normalize(key),
      failureCode: code,
      summary: description,
      evidenceRefs: Object.freeze(sourceRefs),
      correction: null,
      correctionCount: 0,
      occurrenceCount: 1,
      occurrences: Object.freeze([Object.freeze({ summary: description, evidenceRefs: Object.freeze(sourceRefs), recordedAt })]),
      correctionEvidenceRefs: Object.freeze([]),
      recordedAt
    });
    this.#entries.set(id, entry);
    this.#events.push(Object.freeze({ type: "verified_failure", ...entry }));
    return entry;
  }

  recordVerifiedCorrection({ strategy, failureCode, correction, evidenceRefs, trustedEvidence, verifiedByHost } = {}) {
    if (verifiedByHost !== true) throw new Error("A correction requires host-side verification.");
    const key = required(strategy, "Strategy", 300);
    const code = required(failureCode, "Failure code", 100).toUpperCase();
    const advice = required(correction, "Correction", 1000);
    const sourceRefs = refs(evidenceRefs, "Correction evidence references");
    const trusted = trustedEvidenceMap(trustedEvidence);
    const verified = sourceRefs.every(ref => {
      const item = trusted.get(ref);
      return item && ["test_result", "ci_run", "check", "tool_result", "action_result"].includes(item.kind)
        && ["success", "verified", "completed"].includes(item.outcome);
    });
    if (!verified) throw new Error("Correction evidence must reference trusted, observed successful execution results.");
    const id = fingerprint(key, code);
    const prior = this.#entries.get(id);
    if (!prior) throw new Error("A verified failure lesson must exist before its correction can be recorded.");
    if (prior.correctionCount >= prior.occurrenceCount) throw new Error("Every recorded failure occurrence already has an immutable verified correction.");
    const alreadyUsed = new Set([...prior.evidenceRefs, ...prior.correctionEvidenceRefs]);
    if (sourceRefs.some(ref => alreadyUsed.has(ref))) throw new Error("A verified correction requires new, distinct successful execution evidence.");
    const updated = Object.freeze({
      ...prior,
      correction: advice,
      correctionCount: prior.correctionCount + 1,
      correctionEvidenceRefs: Object.freeze([...prior.correctionEvidenceRefs, ...sourceRefs]),
      correctedAt: new Date().toISOString()
    });
    this.#entries.set(id, updated);
    this.#events.push(Object.freeze({
      type: "verified_correction",
      id,
      correction: advice,
      evidenceRefs: Object.freeze(sourceRefs),
      recordedAt: updated.correctedAt
    }));
    return updated;
  }

  findRepeatedStrategy(strategy) {
    const key = normalize(required(strategy, "Strategy", 300));
    return Object.freeze([...this.#entries.values()]
      .filter(entry => entry.normalizedStrategy === key)
      .map(entry => Object.freeze({
        id: entry.id,
        strategy: entry.strategy,
        failureCode: entry.failureCode,
        summary: entry.summary,
        correction: entry.correction,
        occurrenceCount: entry.occurrenceCount,
        correctionCount: entry.correctionCount,
        occurrences: entry.occurrences,
        evidenceRefs: entry.evidenceRefs,
        correctionEvidenceRefs: entry.correctionEvidenceRefs
      })));
  }

  snapshot() {
    return Object.freeze([...this.#events]);
  }


  priorFailuresFor(strategy) {
    return Object.freeze(this.findRepeatedStrategy(strategy).flatMap(entry => entry.occurrences.map((occurrence, index) => Object.freeze({
      strategy: entry.strategy, failureCode: entry.failureCode, summary: occurrence.summary,
      outcome: index < entry.correctionCount ? "corrected" : "failed",
      evidenceRefs: occurrence.evidenceRefs, correctionEvidenceRefs: entry.correctionEvidenceRefs
    }))).slice(-100));
  }

  get size() {
    return this.#entries.size;
  }
}
