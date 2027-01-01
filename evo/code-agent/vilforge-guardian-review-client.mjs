const MAX_RESPONSE_BYTES = 32_000;

function normalizedEndpoint(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("VILFORGE GUARDIAN endpoint is invalid."); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash ||
      url.search || !url.hostname || url.pathname === "/") {
    throw new Error("VILFORGE GUARDIAN requires a fixed HTTPS review endpoint without credentials, query or fragment.");
  }
  return url.toString();
}

/**
 * Thin transport to an independently operated reviewer. Trust is established
 * only by the pinned Ed25519 public key in vilforge-guardian-review.mjs;
 * this HTTP response is untrusted input until that verifier accepts it.
 */
export function createVilforgeGuardianHttpReviewer({
  endpoint, bearerToken = "", fetchImpl = fetch, timeoutMs = 15_000
} = {}) {
  const url = normalizedEndpoint(endpoint);
  if (typeof fetchImpl !== "function" || !Number.isInteger(timeoutMs) ||
      timeoutMs < 1000 || timeoutMs > 60_000 ||
      (typeof bearerToken !== "string" || bearerToken.length > 4096)) {
    throw new Error("VILFORGE GUARDIAN transport configuration is invalid.");
  }
  return Object.freeze({
    async review(context) {
      if (!context || typeof context !== "object" || Array.isArray(context) ||
          context.missionId !== "astrion-inferno-r" ||
          !/^[a-z0-9][a-z0-9-]{7,63}$/.test(context.taskId || "") ||
          !/^[a-f0-9]{40}$/i.test(context.sourceCommit || "") ||
          !/^[a-f0-9]{64}$/i.test(context.evidenceHash || "") ||
          !/^[a-f0-9]{64}$/i.test(context.taskHash || "") ||
          !Number.isInteger(context.missionRevision) ||
          !/^[a-f0-9]{64}$/i.test(context.missionHeadHash || "")) {
        throw new Error("VILFORGE GUARDIAN transport rejected an incomplete mission binding.");
      }
      const headers = { "content-type": "application/json", accept: "application/json" };
      if (bearerToken) headers.authorization = "Bearer " + bearerToken;
      const response = await fetchImpl(url, {
        method: "POST",
        headers,
        body: JSON.stringify(context),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response?.ok) throw new Error("Independent VILFORGE GUARDIAN endpoint failed (HTTP " + Number(response?.status || 0) + ").");
      const raw = await response.text();
      if (Buffer.byteLength(raw, "utf8") > MAX_RESPONSE_BYTES) {
        throw new Error("Independent VILFORGE GUARDIAN response exceeded its size limit.");
      }
      let signed;
      try { signed = JSON.parse(raw); } catch { throw new Error("Independent VILFORGE GUARDIAN returned invalid JSON."); }
      if (!signed || typeof signed !== "object" || Array.isArray(signed) ||
          !signed.payload || typeof signed.payload !== "object" ||
          typeof signed.signature !== "string") {
        throw new Error("Independent VILFORGE GUARDIAN response is missing its signed receipt.");
      }
      return signed;
    }
  });
}
