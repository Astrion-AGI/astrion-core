import { nextHostTimestamp, observeHostTimestamp } from "./host-clock.mjs";
import { evaluateConfidenceCalibration } from "./calibration.mjs";

const MAX_PREDICTIONS = 10_000;
const OUTCOME_KINDS = new Set(["tool_result", "action_result", "test_result", "ci_run", "check"]);
const FINAL_OUTCOMES = new Set(["success", "verified", "completed", "failed", "failure", "cancelled", "skipped"]);

function required(value, label, max = 500) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new TypeError(label + " is invalid.");
  return value.trim();
}

function evidenceMap(value) {
  if (!Array.isArray(value)) throw new TypeError("Trusted evidence must be an array.");
  const map = new Map();
  for (const item of value) {
    const ref = required(item?.ref, "Evidence reference");
    if (map.has(ref)) throw new Error("Duplicate trusted evidence reference: " + ref);
    map.set(ref, item);
  }
  return map;
}

/** Host-owned, append-only confidence prediction/outcome ledger. */
export class SentryCalibrationLedger {
  #predictions = new Map();
  #usedEvidence = new Set();
  #events = [];

  static restore({ events, trustedEvidence, verifiedByHost } = {}) {
    if (verifiedByHost !== true) throw new Error("Restoring calibration history requires host-side authorization.");
    if (!Array.isArray(events) || events.length > MAX_PREDICTIONS * 2) throw new TypeError("Calibration event snapshot is invalid.");
    const ledger = new SentryCalibrationLedger();
    for (const event of events) {
      if (!event || typeof event !== "object") throw new TypeError("Calibration event is malformed.");
      if (event.type === "prediction_recorded") {
        if (event.recordedAt !== undefined && event.recordedAt !== null) observeHostTimestamp(event.recordedAt);
        ledger.#recordPrediction({ id: event.id, confidence: event.confidence, modelId: event.modelId, taskRef: event.taskRef }, event.recordedAt ?? null);
      } else if (event.type === "prediction_resolved") {
        ledger.resolvePrediction({ id: event.id, evidenceRef: event.evidenceRef, trustedEvidence, verifiedByHost: true });
      } else {
        throw new Error("Unknown calibration event type.");
      }
    }
    return ledger;
  }

  #recordPrediction({ id, confidence, modelId, taskRef = "" } = {}, recordedAt = nextHostTimestamp()) {
    const key = required(id, "Prediction ID", 100);
    const model = required(modelId, "Model identifier", 200);
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new RangeError("Prediction confidence must be between 0 and 1.");
    if (this.#predictions.has(key)) throw new Error("Prediction IDs are unique and append-only.");
    if (this.#predictions.size >= MAX_PREDICTIONS) throw new RangeError("SENTRY calibration ledger is full.");
    const task = taskRef === "" ? "" : required(taskRef, "Task reference", 200);
    if (recordedAt !== null && (typeof recordedAt !== "string" || !Number.isFinite(Date.parse(recordedAt)))) throw new TypeError("Prediction timestamp is invalid.");
    const prediction = Object.freeze({ id: key, confidence, modelId: model, taskRef: task, recordedAt, evidenceRef: null });
    this.#predictions.set(key, prediction);
    this.#events.push(Object.freeze({ type: "prediction_recorded", id: key, confidence, modelId: model, taskRef: task, recordedAt }));
    return prediction;
  }

  recordPrediction(input = {}) {
    return this.#recordPrediction(input);
  }

  resolvePrediction({ id, evidenceRef, trustedEvidence, verifiedByHost } = {}) {
    if (verifiedByHost !== true) throw new Error("A calibration outcome requires host-side verification.");
    const key = required(id, "Prediction ID", 100);
    const ref = required(evidenceRef, "Outcome evidence reference");
    const prior = this.#predictions.get(key);
    if (!prior) throw new Error("A recorded prediction is required before resolution.");
    if (prior.evidenceRef) throw new Error("A prediction can be resolved only once.");
    if (this.#usedEvidence.has(ref)) throw new Error("Each calibration prediction requires a distinct final outcome reference.");
    const evidence = evidenceMap(trustedEvidence);
    const outcome = evidence.get(ref);
    if (!outcome || !OUTCOME_KINDS.has(outcome.kind) || !FINAL_OUTCOMES.has(outcome.outcome)) {
      throw new Error("Calibration requires a trusted final test, CI, check, or tool outcome.");
    }
    if (prior.recordedAt !== null) {
      const predictionTime = Date.parse(prior.recordedAt);
      const outcomeTime = Date.parse(outcome.recordedAt);
      if (!Number.isFinite(outcomeTime) || outcomeTime <= predictionTime) {
        throw new Error("Calibration outcome must be host-recorded after its confidence prediction.");
      }
    }
    const resolved = Object.freeze({ ...prior, evidenceRef: ref });
    this.#predictions.set(key, resolved);
    this.#usedEvidence.add(ref);
    this.#events.push(Object.freeze({ type: "prediction_resolved", id: key, evidenceRef: ref }));
    return resolved;
  }

  predictions({ resolvedOnly = false } = {}) {
    const items = [...this.#predictions.values()];
    return Object.freeze(items.filter(item => !resolvedOnly || Boolean(item.evidenceRef)));
  }

  snapshot() {
    return Object.freeze([...this.#events]);
  }

  evaluate({ trustedEvidence, bins = 10, minSampleSize = 20 } = {}) {
    const predictions = this.predictions({ resolvedOnly: true }).map(item => ({
      id: item.id, confidence: item.confidence, evidenceRef: item.evidenceRef
    }));
    return evaluateConfidenceCalibration({ predictions, trustedEvidence, bins, minSampleSize });
  }

  get size() {
    return this.#predictions.size;
  }

  get resolvedCount() {
    return this.#usedEvidence.size;
  }
}
