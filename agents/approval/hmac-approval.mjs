import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const ISSUER = "astrion-approval-service";
const AUDIENCE = "astrion-agent-runtime";
const MAX_TOKEN_LENGTH = 4096;

function approvalContract(task) {
  return {
    tenant_id: task?.tenant_id ?? null,
    queue_record_id: task?.queue_record_id ?? null,
    task_id: task?.task_id ?? null,
    objective: task?.objective ?? null,
    owner_agent: task?.owner_agent ?? null,
    deliverable: task?.deliverable ?? null,
    acceptance_criteria: Array.isArray(task?.acceptance_criteria) ? task.acceptance_criteria : null,
    requested_actions: Array.isArray(task?.requested_actions) ? task.requested_actions : null,
    risk_level: task?.risk_level ?? null,
    approval_required: task?.approval_required ?? null,
    approval_reason: task?.approval_reason ?? null,
    inputs: Array.isArray(task?.inputs) ? task.inputs.map(input => ({
      description: input?.description ?? null,
      classification: input?.classification ?? null,
    })) : [],
  };
}

/** SHA-256 digest binds an approval to the exact reviewed task contract. */
export function createTaskApprovalDigest(task) {
  return createHash("sha256").update(JSON.stringify(approvalContract(task))).digest("base64url");
}

function decodeToken(token) {
  if (typeof token !== "string" || token.length < 20 || token.length > MAX_TOKEN_LENGTH) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts.every(part => /^[A-Za-z0-9_-]+$/.test(part))) return null;
  try {
    const payloadBytes = Buffer.from(parts[0], "base64url");
    const signature = Buffer.from(parts[1], "base64url");
    if (!payloadBytes.length || signature.length !== 32 ||
        payloadBytes.toString("base64url") !== parts[0] ||
        signature.toString("base64url") !== parts[1]) return null;
    const claims = JSON.parse(payloadBytes.toString("utf8"));
    if (!claims || typeof claims !== "object" || Array.isArray(claims)) return null;
    return { payload: parts[0], signature, claims };
  } catch {
    return null;
  }
}

/**
 * Verifies short-lived, founder-bound approval proofs signed by a separate,
 * authenticated approval issuer. A durable atomic nonce consumer is mandatory;
 * this module verifies and consumes proofs but does not issue tokens or log users in.
 */
export function createHmacApprovalVerifier({
  secret,
  founderId,
  consumeNonce,
  now = () => Date.now(),
  maxLifetimeSeconds = 900,
  clockSkewSeconds = 30,
} = {}) {
  if (typeof secret !== "string" || Buffer.byteLength(secret, "utf8") < 32) {
    throw new TypeError("Approval HMAC secret must contain at least 32 UTF-8 bytes.");
  }
  if (typeof founderId !== "string" || !founderId.trim() || founderId.length > 200) {
    throw new TypeError("A configured founder identity is required.");
  }
  if (typeof consumeNonce !== "function") {
    throw new TypeError("A durable atomic approval nonce consumer is required.");
  }
  if (!Number.isInteger(maxLifetimeSeconds) || maxLifetimeSeconds < 30 || maxLifetimeSeconds > 900) {
    throw new RangeError("maxLifetimeSeconds must be an integer from 30 to 900.");
  }
  if (!Number.isInteger(clockSkewSeconds) || clockSkewSeconds < 0 || clockSkewSeconds > 120) {
    throw new RangeError("clockSkewSeconds must be an integer from 0 to 120.");
  }

  return async ({ task, taskId, approvalProof } = {}) => {
    if (!task || task.task_id !== taskId || typeof taskId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(task.tenant_id ?? "") ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(task.queue_record_id ?? "")) return false;
    const decoded = decodeToken(approvalProof);
    if (!decoded) return false;

    const expected = createHmac("sha256", secret).update(decoded.payload).digest();
    if (!timingSafeEqual(expected, decoded.signature)) return false;

    const c = decoded.claims;
    const keys = ["v", "iss", "aud", "sub", "task_id", "task_digest", "decision", "iat", "exp", "jti"];
    if (Object.keys(c).sort().join("|") !== keys.sort().join("|")) return false;
    if (c.v !== 1 || c.iss !== ISSUER || c.aud !== AUDIENCE ||
        c.sub !== founderId || c.task_id !== taskId || c.decision !== "approve") return false;
    if (typeof c.jti !== "string" || !/^[A-Za-z0-9_-]{12,128}$/.test(c.jti)) return false;
    if (typeof c.task_digest !== "string" || c.task_digest !== createTaskApprovalDigest(task)) return false;
    if (!Number.isSafeInteger(c.iat) || !Number.isSafeInteger(c.exp)) return false;

    const nowSeconds = Math.floor(now() / 1000);
    if (c.iat > nowSeconds + clockSkewSeconds || c.exp <= nowSeconds ||
        c.exp <= c.iat || c.exp - c.iat > maxLifetimeSeconds) return false;

    try {
      return await consumeNonce({
        nonce: c.jti,
        taskId,
        tenantId: task.tenant_id,
        queueRecordId: task.queue_record_id,
        founderId: c.sub,
        expiresAt: c.exp,
      }) === true;
    } catch {
      return false;
    }
  };
}
