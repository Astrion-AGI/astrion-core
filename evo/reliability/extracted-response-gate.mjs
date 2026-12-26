import { evaluateSentry } from "./sentry.mjs";

const MAX_RESPONSE = 100_000;

/**
 * Host-boundary review helper. The extractor must be implemented by trusted
 * host code (for example, a deterministic parser or separately audited
 * extraction service), never supplied by model output or request payloads.
 * This makes extraction provenance explicit; it does not prove semantic
 * completeness of an arbitrary extractor.
 */
export async function reviewExtractedResponse({
  responseText,
  extractClaims,
  trustedEvidence = [],
  ...reviewContext
} = {}) {
  if (typeof responseText !== "string" || !responseText.trim() || responseText.length > MAX_RESPONSE) {
    throw new TypeError("responseText must be non-empty text within the SENTRY size limit.");
  }
  if (typeof extractClaims !== "function") {
    throw new TypeError("A host-controlled claim extractor is required.");
  }

  const extraction = await extractClaims(responseText);
  if (!extraction || typeof extraction !== "object" || Array.isArray(extraction)) {
    throw new TypeError("The host claim extractor must return a structured result.");
  }
  if (typeof extraction.complete !== "boolean" || !Array.isArray(extraction.claims)) {
    throw new TypeError("The host claim extractor must return claims and an explicit completeness result.");
  }
  if (extraction.claims.length > 100) {
    throw new RangeError("The host claim extractor returned too many claims.");
  }
  const normalizedResponse = responseText.toLowerCase().replace(/\s+/g, " ").trim();
  for (const claim of extraction.claims) {
    if (!claim || typeof claim !== "object" || typeof claim.text !== "string" || !claim.text.trim()) {
      throw new TypeError("Every extracted claim must include non-empty text.");
    }
    const normalizedClaim = claim.text.toLowerCase().replace(/\s+/g, " ").trim();
    if (!normalizedResponse.includes(normalizedClaim)) {
      throw new Error("Every host-extracted claim must quote a text span from the reviewed response.");
    }
  }

  const evaluation = evaluateSentry({
    ...reviewContext,
    responseText,
    claims: extraction.claims,
    claimInventoryComplete: extraction.complete,
    trustedEvidence
  });
  return Object.freeze({
    engine: "E.V.O. SENTRY",
    extraction: Object.freeze({
      authority: "host_callback",
      complete: extraction.complete,
      claimCount: extraction.claims.length
    }),
    evaluation
  });
}


/**
 * Reviews a model-supplied claim list without trusting its completeness flag.
 * This is the safe adapter for routes where a model returns structured claims:
 * the claims can be checked, but completeness remains explicitly unverified
 * until a separate host-controlled extractor reviews the complete response.
 * @param {{responseText: string, claims: Array<{id: string, text: string, evidenceRefs: string[]}>, modelClaimedComplete?: boolean, trustedEvidence?: ReadonlyArray<{ref: string, kind: string, outcome?: string}>}} options
 */
export function reviewModelDeclaredClaims({
  responseText,
  claims,
  modelClaimedComplete,
  trustedEvidence = [],
  ...reviewContext
} = {}) {
  if (typeof responseText !== "string" || !responseText.trim() || responseText.length > MAX_RESPONSE) {
    throw new TypeError("responseText must be non-empty text within the SENTRY size limit.");
  }
  if (!Array.isArray(claims) || claims.length > 100) {
    throw new TypeError("Model-declared claims must be an array of at most 100 entries.");
  }
  if (modelClaimedComplete !== undefined && typeof modelClaimedComplete !== "boolean") {
    throw new TypeError("modelClaimedComplete must be a boolean when supplied.");
  }
  const evaluation = evaluateSentry({
    ...reviewContext,
    responseText,
    claims,
    claimInventoryComplete: false,
    trustedEvidence
  });
  return Object.freeze({
    engine: "E.V.O. SENTRY",
    extraction: Object.freeze({
      authority: "model_declared_unverified",
      complete: false,
      modelClaimedComplete: modelClaimedComplete === true,
      claimCount: claims.length
    }),
    evaluation
  });
}
