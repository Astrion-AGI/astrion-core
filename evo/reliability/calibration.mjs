const MAX_RECORDS = 10_000;
const ALLOWED_OUTCOME_KINDS = new Set(["tool_result", "action_result", "test_result", "ci_run", "check"]);

function requiredText(value, label) {
  if (typeof value !== "string" || !value.trim() || value.length > 500) {
    throw new TypeError(label + " must be a non-empty string of at most 500 characters.");
  }
  return value.trim();
}

/**
 * Computes empirical binary confidence calibration from host-verified outcomes.
 * This measures calibration; it does not update model weights or alter prompts.
 */
export function evaluateConfidenceCalibration({
  predictions,
  trustedEvidence,
  bins = 10,
  minSampleSize = 20
} = {}) {
  if (!Array.isArray(predictions) || predictions.length > MAX_RECORDS) {
    throw new TypeError("predictions must be an array of at most " + MAX_RECORDS + " records.");
  }
  if (!Array.isArray(trustedEvidence) || trustedEvidence.length > MAX_RECORDS) {
    throw new TypeError("trustedEvidence must be an array of at most " + MAX_RECORDS + " records.");
  }
  if (!Number.isInteger(bins) || bins < 2 || bins > 20) throw new RangeError("bins must be an integer from 2 to 20.");
  if (!Number.isInteger(minSampleSize) || minSampleSize < 2 || minSampleSize > MAX_RECORDS) {
    throw new RangeError("minSampleSize must be an integer from 2 to " + MAX_RECORDS + ".");
  }

  const evidence = new Map();
  for (const item of trustedEvidence) {
    const ref = requiredText(item?.ref, "Evidence reference");
    if (evidence.has(ref)) throw new Error("Duplicate trusted evidence reference: " + ref);
    if (!ALLOWED_OUTCOME_KINDS.has(item.kind)) throw new Error("Evidence kind cannot establish a calibration outcome.");
    evidence.set(ref, item.outcome);
  }

  const buckets = Array.from({ length: bins }, (_, index) => ({
    index,
    lowerBound: index / bins,
    upperBound: (index + 1) / bins,
    count: 0,
    confidenceSum: 0,
    successCount: 0
  }));
  let squaredError = 0;
  let accepted = 0;
  const predictionIds = new Set();
  const usedEvidenceRefs = new Set();

  for (const prediction of predictions) {
    if (!prediction || typeof prediction !== "object") throw new TypeError("Each prediction must be an object.");
    const predictionId = requiredText(prediction.id, "Prediction ID");
    if (predictionIds.has(predictionId)) throw new Error("Duplicate prediction ID: " + predictionId);
    predictionIds.add(predictionId);
    const confidence = prediction.confidence;
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
      throw new RangeError("Each prediction confidence must be between 0 and 1.");
    }
    const ref = requiredText(prediction.evidenceRef, "Prediction evidence reference");
    if (usedEvidenceRefs.has(ref)) throw new Error("Each calibration prediction requires a distinct outcome evidence reference.");
    usedEvidenceRefs.add(ref);
    if (!evidence.has(ref)) throw new Error("Prediction " + prediction.id + " has no trusted outcome evidence.");
    const outcome = evidence.get(ref);
    let actual;
    if (outcome === "success" || outcome === "verified" || outcome === "completed") actual = 1;
    else if (outcome === "failed" || outcome === "failure" || outcome === "cancelled" || outcome === "skipped") actual = 0;
    else throw new Error("Prediction " + prediction.id + " references evidence without a final success/failure outcome.");

    const bucketIndex = Math.min(bins - 1, Math.floor(confidence * bins));
    const bucket = buckets[bucketIndex];
    bucket.count += 1;
    bucket.confidenceSum += confidence;
    bucket.successCount += actual;
    squaredError += (confidence - actual) ** 2;
    accepted += 1;
  }

  const calibrationBins = buckets.map(bucket => Object.freeze({
    index: bucket.index,
    lowerBound: bucket.lowerBound,
    upperBound: bucket.upperBound,
    count: bucket.count,
    meanConfidence: bucket.count ? bucket.confidenceSum / bucket.count : null,
    observedSuccessRate: bucket.count ? bucket.successCount / bucket.count : null
  }));
  const expectedCalibrationError = accepted
    ? calibrationBins.reduce((sum, bucket) => sum + (bucket.count / accepted) *
      Math.abs(bucket.meanConfidence - bucket.observedSuccessRate), 0)
    : null;
  const brierScore = accepted ? squaredError / accepted : null;
  const status = accepted < minSampleSize
    ? "insufficient_data"
    : expectedCalibrationError > 0.15
      ? "recalibration_needed"
      : "acceptable";

  return Object.freeze({
    engine: "E.V.O. SENTRY calibration",
    sampleSize: accepted,
    minSampleSize,
    status,
    brierScore,
    expectedCalibrationError,
    bins: Object.freeze(calibrationBins),
    limitation: "Empirical calibration describes observed outcomes; it does not prove truth or change model weights."
  });
}
