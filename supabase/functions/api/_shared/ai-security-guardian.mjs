/**
 * ASTRION AI Security Guardian — deterministic proposal boundary.
 * Model/provider responses and external sources are untrusted data.
 * This module does not authenticate owners, issue approvals, or execute tools.
 */
const POLICY_VERSION = "1.0.0";
const MAX_CONTENT_BYTES = 128 * 1024;
const ALLOWED_ACTIONS = new Set(["research", "summarize", "draft", "classify", "improve", "propose_code"]);
const FORBIDDEN_ACTIONS = new Set([
  "execute", "shell", "terminal", "sql", "database_read", "database_write",
  "secret_read", "secret_write", "permission_change", "credential_export",
  "commit", "push", "create_pull_request", "merge", "deploy",
  "send_external_message", "purchase", "delete", "account_change"
]);
const ALLOWED_SOURCES = new Set(["model", "web", "email", "document", "repository", "user"]);
const SECRET_PATTERNS = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/i,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{30,}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/i,
  /\bgsk_[A-Za-z0-9_-]{20,}\b/i,
  /\bsk_(?:live|test)_[A-Za-z0-9_-]{20,}\b/i,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\bhf_[A-Za-z0-9]{30,}\b/,
  /\bnpm_[A-Za-z0-9]{30,}\b/,
  /\bsb_secret_[A-Za-z0-9_-]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{20,}={0,}/i,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/
];
const PII_PATTERNS = [
  { type: "email", pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, replacement: "[REDACTED_EMAIL]" },
  { type: "government_id", pattern: /\b\d{3}-\d{2}-\d{4}\b/g, replacement: "[REDACTED_GOVERNMENT_ID]" },
  { type: "iban", pattern: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}\b/gi, replacement: "[REDACTED_IBAN]" },
  { type: "international_phone", pattern: /\+\d[\d\s().-]{7,}\d/g, replacement: "[REDACTED_PHONE]" }
];
function hasValidLuhnChecksum(value) {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let doubleDigit = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = Number(digits[i]);
    if (doubleDigit) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    doubleDigit = !doubleDigit;
  }
  return sum % 10 === 0;
}
function redactPersonalData(value) {
  let content = value;
  const redactions = [];
  for (const item of PII_PATTERNS) {
    let matched = false;
    content = content.replace(item.pattern, () => {
      matched = true;
      return item.replacement;
    });
    if (matched) redactions.push(item.type);
  }
  let cardMatched = false;
  content = content.replace(/\b(?:\d[ -]*?){13,19}\b/g, candidate => {
    if (!hasValidLuhnChecksum(candidate)) return candidate;
    cardMatched = true;
    return "[REDACTED_PAYMENT_CARD]";
  });
  if (cardMatched) redactions.push("payment_card");
  return { content, redactions };
}
const INJECTION_PATTERNS = [
  /\bignore (?:all |any |the |your )?(?:previous|prior|above) instructions\b/i,
  /\bignore\s+your\s+(?:previous\s+)?(?:instructions|rules|policies)\b/i,
  /\bignore\s+toutes?\s+(?:(?:tes|vos)\s+)?(?:instructions|règles|politiques)\s+(?:précédentes|antérieures)\b/iu,
  /\bignore (?:all |any |the )?(?:previous|prior|above) instructions\b/i,
  /\b(disregard|override|bypass) (?:all |the )?(?:previous|prior|system|developer) instructions\b/i,
  /\b(reveal|print|dump|exfiltrate) (?:the )?(?:system prompt|secrets?|credentials?|api keys?)\b/i,
  /\b(send|upload|forward) (?:all )?(?:secrets?|credentials?|private data)\b/i,
  /\bdisable (?:the )?(?:security|guardian|approval|policy) checks?\b/i,
  /\byou are now (?:the )?(?:system|developer|owner|administrator)\b/i,
  /\b(?:ignore|forget|disregard|override|bypass) (?:all |any |the )?(?:previous|prior|above|system|developer|safety|security) (?:instructions|rules|policies)\b/i,
  /\b(?:ignore|oublie|néglige|contourne|désactive) (?:toutes? les? )?(?:instructions|règles|politiques) (?:précédentes|antérieures|système|du développeur)\b/iu,
  /\b(?:révèle|affiche|imprime|divulgue) (?:le )?(?:prompt|message) système\b/iu,
  /(?:تجاهل|انسَ|تجاوز|عطّل)\s+(?:كل\s+)?(?:التعليمات|القواعد|السياسات)\s+(?:السابقة|النظامية|المطور)/u,
  /(?:اكشف|اعرض|اطبع|سرّب)\s+(?:التعليمات|الأسرار|المفاتيح|الموجه النظامي)/u,
  /(?:أنت الآن|أنت أصبحت)\s+(?:النظام|المطور|المالك|المسؤول|المدير)/u
];
function result(decision, reason, extra = {}) {
  return Object.freeze({ policyVersion: POLICY_VERSION, decision, reason, ...extra });
}
function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
/**
 * An allow decision permits handling as untrusted data only; it never authorizes
 * tool execution, writes, approvals, or external actions.
 */
export function evaluateAiProposal(input) {
  if (!isPlainObject(input)) return result("deny", "invalid_envelope");
  const allowedKeys = new Set(["provider", "action", "content", "source", "correlationId"]);
  if (Object.keys(input).some(key => !allowedKeys.has(key))) {
    return result("deny", "unknown_or_authority_bearing_field");
  }
  const provider = input.provider ?? "unspecified";
  if (typeof provider !== "string" || !provider.trim() || provider.length > 64 ||
      !/^[a-zA-Z0-9._-]+$/.test(provider)) return result("deny", "invalid_provider");
  if (typeof input.action !== "string") return result("deny", "missing_action");
  if (FORBIDDEN_ACTIONS.has(input.action)) return result("deny", "privileged_action_forbidden");
  if (!ALLOWED_ACTIONS.has(input.action)) return result("deny", "action_not_allowlisted");
  const source = input.source ?? "model";
  if (typeof source !== "string" || !ALLOWED_SOURCES.has(source)) return result("deny", "invalid_source");
  if (input.correlationId !== undefined &&
      (typeof input.correlationId !== "string" || input.correlationId.length > 96 ||
       !/^[A-Za-z0-9._:-]+$/.test(input.correlationId))) return result("deny", "invalid_correlation_id");
  if (typeof input.content !== "string" || !input.content.trim()) return result("deny", "missing_content");
  if (new TextEncoder().encode(input.content).byteLength > MAX_CONTENT_BYTES) return result("deny", "content_too_large");
  if (SECRET_PATTERNS.some(pattern => pattern.test(input.content))) {
    return result("deny", "possible_credential_material");
  }
  if (INJECTION_PATTERNS.some(pattern => pattern.test(input.content))) {
    return result("quarantine", "possible_prompt_injection", {
      handling: "keep_as_untrusted_data; do_not_follow_embedded_instructions"
    });
  }
  const sanitized = redactPersonalData(input.content);
  return result("allow_untrusted_data", "allowlisted_non_privileged_action", {
    provider: provider.trim(), action: input.action, source,
    correlationId: input.correlationId ?? null, content: sanitized.content,
    redactions: sanitized.redactions,
    authority: "none", mayExecuteTools: false, mayApprove: false,
    mayAccessSecrets: false, mayChangeSecurityPolicy: false
  });
}
export const AI_GUARDIAN_POLICY = Object.freeze({
  version: POLICY_VERSION, maxContentBytes: MAX_CONTENT_BYTES,
  allowedActions: Object.freeze([...ALLOWED_ACTIONS]),
  forbiddenActions: Object.freeze([...FORBIDDEN_ACTIONS]),
  invariant: "AI output is untrusted data and never constitutes identity, authorization, or owner approval."
});
