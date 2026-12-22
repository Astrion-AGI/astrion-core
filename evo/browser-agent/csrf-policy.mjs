import crypto from "node:crypto";

const TOKEN_PATTERN = /^[a-f0-9]{64}$/;

export function createCsrfToken(secret) {
  if (typeof secret !== "string" || secret.length < 32) {
    throw new TypeError("A strong session secret is required.");
  }
  return crypto.createHmac("sha256", secret)
    .update("ASTRION E.V.O. browser dashboard CSRF v1")
    .digest("hex");
}

export function isValidCsrfToken(supplied, expected) {
  if (typeof supplied !== "string" || typeof expected !== "string") return false;
  if (!TOKEN_PATTERN.test(supplied) || !TOKEN_PATTERN.test(expected)) return false;
  const actual = Buffer.from(supplied, "hex");
  const wanted = Buffer.from(expected, "hex");
  return actual.length === wanted.length && crypto.timingSafeEqual(actual, wanted);
}

export function isJsonContentType(value) {
  return typeof value === "string" && /^application\\/json(?:\\s*;|$)/i.test(value.trim());
}
