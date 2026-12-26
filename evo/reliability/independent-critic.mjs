import { reviewModelResponse } from "./response-gate.mjs";
import { SentryEvidenceRegistry } from "./evidence-registry.mjs";

function required(value, label, max = 2000) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(label + " must be a non-empty string of at most " + max + " characters.");
  }
  return value.trim();
}

/**
 * Optional second-model review adapter. The host injects the claim extractor
 * and critic invocation; this module never selects a provider or makes network
 * calls. Critic output is untrusted and can only add warnings, never evidence.
 */
export async function reviewWithIndependentCritic({
  responseText,
  primaryModelId,
  criticModelId,
  extractClaims,
  inspectResponse,
  critic,
  evidenceRegistry,
  expectedGoal,
  requiredConstraints = [],
  priorFailures = [],
  failureMemory,
  proposedStrategy,
  calibration
} = {}) {
  required(responseText, "Response text", 100_000);
  const primary = required(primaryModelId, "Primary model identifier", 200);
  const secondary = required(criticModelId, "Critic model identifier", 200);
  if (primary.toLowerCase() === secondary.toLowerCase()) {
    throw new Error("SENTRY independent review requires a critic identifier different from the primary model.");
  }
  if (typeof extractClaims !== "function") throw new TypeError("A host-controlled claim extractor is required.");
  if (typeof critic !== "function") throw new TypeError("An independent critic callback is required.");
  if (!(evidenceRegistry instanceof SentryEvidenceRegistry)) {
    throw new TypeError("A host-controlled SENTRY evidence registry is required.");
  }

  const extraction = await extractClaims(responseText);
  if (!extraction || typeof extraction !== "object" || !Array.isArray(extraction.claims) ||
      typeof extraction.complete !== "boolean") {
    throw new TypeError("Claim extractor must return { claims: [], complete: boolean }.");
  }
  if (extraction.claims.length > 100) throw new RangeError("Claim extractor returned too many claims.");
  const normalizedResponse = responseText.toLowerCase().replace(/\s+/g, " ").trim();
  const claims = extraction.claims.map(claim => {
    if (!claim || typeof claim !== "object") throw new TypeError("Each extracted claim must be an object.");
    const claimText = required(claim.text, "Extracted claim text", 4000);
    if (!normalizedResponse.includes(claimText.toLowerCase().replace(/\s+/g, " ").trim())) {
      throw new Error("Every extracted claim must quote a normalized span from the reviewed response.");
    }
    if (!Array.isArray(claim.evidenceRefs) || claim.evidenceRefs.some(ref => typeof ref !== "string" || !ref.trim())) {
      throw new TypeError("Every extracted claim must contain valid evidence references.");
    }
    return {
      id: required(claim.id, "Extracted claim ID", 100),
      text: claimText,
      evidenceRefs: [...claim.evidenceRefs]
    };
  });
  const ids = new Set(claims.map(claim => claim.id));
  if (ids.size !== claims.length) throw new Error("Claim extractor returned duplicate claim IDs.");

  const review = await critic({
    responseText,
    objective: expectedGoal || null,
    requiredConstraints,
    claims: claims.map(({ id, text }) => ({ id, text }))
  });
  if (!review || typeof review !== "object" || Array.isArray(review)) {
    throw new TypeError("Independent critic must return a structured review object.");
  }

  if (review.unsupportedClaimIds !== undefined && !Array.isArray(review.unsupportedClaimIds)) throw new TypeError("Critic unsupportedClaimIds must be an array.");
  if (review.contradictions !== undefined && !Array.isArray(review.contradictions)) throw new TypeError("Critic contradictions must be an array.");
  if (review.objectiveDrift !== undefined && typeof review.objectiveDrift !== "boolean") throw new TypeError("Critic objectiveDrift must be a boolean.");
  if (Array.isArray(review.unsupportedClaimIds) && review.unsupportedClaimIds.length > 100) throw new RangeError("Critic returned too many unsupported claim IDs.");
  if (Array.isArray(review.contradictions) && review.contradictions.length > 100) throw new RangeError("Critic returned too many contradiction findings.");
  if (!Array.isArray(requiredConstraints) || requiredConstraints.length > 100 || requiredConstraints.some(item => typeof item !== "string")) {
    throw new TypeError("Required constraints must be an array of at most 100 strings.");
  }
  const unsupportedIds = Array.isArray(review.unsupportedClaimIds) ? review.unsupportedClaimIds : [];
  if (new Set(unsupportedIds).size !== unsupportedIds.length) throw new Error("Critic returned duplicate unsupported claim IDs.");
  for (const id of unsupportedIds) {
    if (typeof id !== "string" || !id.trim()) throw new TypeError("Critic unsupported claim IDs must be non-empty strings.");
    const claim = claims.find(item => item.id === id);
    if (claim) claim.evidenceRefs = [];
  }

  const consistencySignals = [];
  if (Array.isArray(review.contradictions)) {
    for (const item of review.contradictions) {
      if (!item || typeof item !== "object") throw new TypeError("Critic contradiction entries must be objects.");
      const claimIds = item.claimIds === undefined ? [] : item.claimIds;
      if (!Array.isArray(claimIds) || claimIds.length > 100 || claimIds.some(id => typeof id !== "string" || !id.trim())) {
        throw new TypeError("Critic contradiction claim IDs must be an array of at most 100 non-empty strings.");
      }
      consistencySignals.push({
        type: "contradiction",
        description: required(item.description, "Critic contradiction", 1000),
        claimIds
      });
    }
  }
  if (review.objectiveDrift === true) {
    consistencySignals.push({
      type: "contradiction",
      description: "Independent critic flagged a possible mismatch with the original objective.",
      claimIds: []
    });
  }
  for (const id of unsupportedIds) {
    if (!ids.has(id)) {
      consistencySignals.push({
        type: "contradiction",
        description: "Independent critic referenced an unknown claim ID: " + id,
        claimIds: []
      });
    }
  }

  // Critic output is untrusted: it may add warnings, but cannot certify that
  // the response preserved its objective or constraints. Only a separate
  // host-controlled inspector may provide those compliance observations.
  let responseGoal;
  let responseConstraints = [];
  if (typeof inspectResponse === "function") {
    const inspection = await inspectResponse(responseText, { expectedGoal, requiredConstraints });
    if (!inspection || typeof inspection !== "object" || Array.isArray(inspection) ||
        typeof inspection.responseGoal !== "string" || !Array.isArray(inspection.responseConstraints) ||
        inspection.responseConstraints.some(item => typeof item !== "string")) {
      throw new TypeError("Host response inspector must return responseGoal and responseConstraints.");
    }
    responseGoal = inspection.responseGoal;
    responseConstraints = inspection.responseConstraints;
  } else if (expectedGoal !== undefined || requiredConstraints.length > 0) {
    consistencySignals.push({
      type: "contradiction",
      description: "Objective and constraint compliance remain unverified because no host-controlled response inspector was supplied.",
      claimIds: []
    });
  }

  const result = reviewModelResponse({
    responseText,
    claimInventoryComplete: extraction.complete,
    claims,
    expectedGoal: typeof inspectResponse === "function" ? expectedGoal : undefined,
    responseGoal,
    requiredConstraints: typeof inspectResponse === "function" ? requiredConstraints : [],
    responseConstraints,
    priorFailures,
    failureMemory,
    proposedStrategy,
    calibration,
    consistencySignals,
    evidenceRegistry
  });

  return Object.freeze({
    ...result,
    independentReview: Object.freeze({
      criticModelId: secondary,
      declaredDistinctFromPrimary: true,
      independenceVerified: false,
      unsupportedClaimCount: unsupportedIds.length,
      contradictionCount: consistencySignals.length,
      note: "Critic output is an untrusted review signal; it is never accepted as factual evidence. Distinct model identifiers do not prove independent weights, provider, execution, or context."
    })
  });
}
