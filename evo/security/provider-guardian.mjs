import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { mkdir, appendFile, readFile, rmdir } from "node:fs/promises";
import { evaluateAiProposal, AI_GUARDIAN_POLICY } from "./ai-security-guardian.mjs";

export const GUARDIAN_POLICY_VERSION = "1.1.0";
const DEFAULT_AUDIT_PATH = process.env.ASTRION_GUARDIAN_AUDIT_PATH || path.join(os.homedir(), ".astrion", "guardian", "provider-audit.jsonl");
export const REQUIRED_CORE_PROVIDERS = Object.freeze(["groq", "openrouter", "clod", "cloudflare"]);
const digest = value => createHash("sha256").update(String(value), "utf8").digest("hex");
const issuedGuardianReceipts = new WeakSet();
async function acquireAuditLock(lockPath) {
  // mkdir is an atomic lock acquisition. A close-then-unlink file lock has a
  // hand-off race: a waiter can acquire the file between close and unlink,
  // after which the previous owner can unlink the new owner's lock.
  for (let attempt = 0; attempt < 200; attempt++) {
    try { await mkdir(lockPath, { mode: 0o700 }); return; }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
  throw new Error("Guardian audit lock unavailable; refusing provider operation.");
}

export function createGuardianAuditStore({ filePath = DEFAULT_AUDIT_PATH } = {}) {
  if (typeof filePath !== "string" || !path.isAbsolute(filePath)) throw new TypeError("Guardian audit path must be absolute.");
  let queue = Promise.resolve();
  return Object.freeze({
    async append(event) {
      let saved;
      queue = queue.catch(() => {}).then(async () => {
        await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
        const lockPath = filePath + ".lock";
        await acquireAuditLock(lockPath);
        try {
          let previousHash = "GENESIS";
          try {
            const lines = (await readFile(filePath, "utf8")).split("\n").filter(Boolean);
            for (const line of lines) {
              const entry = JSON.parse(line);
              if (!entry || typeof entry.record !== "object" || entry.record.previousHash !== previousHash ||
                  digest(JSON.stringify(entry.record)) !== entry.recordHash) {
                throw new Error("Guardian audit chain integrity check failed; refusing to append.");
              }
              previousHash = entry.recordHash;
            }
          } catch (error) {
            if (error.code !== "ENOENT") throw error;
          }
          const record = Object.freeze({
            schema: "astrion.guardian.audit.v1",
            at: new Date().toISOString(),
            policyVersion: GUARDIAN_POLICY_VERSION,
            previousHash,
            ...event
          });
          const recordHash = digest(JSON.stringify(record));
          await appendFile(filePath, JSON.stringify({ record, recordHash }) + "\n", { encoding: "utf8", mode: 0o600, flag: "a" });
          saved = { record, recordHash };
        } finally {
          await rmdir(lockPath).catch(() => {});
        }
      });
      await queue;
      return saved;
    },
    async verify() {
      let previousHash = "GENESIS";
      let count = 0;
      let raw;
      try { raw = await readFile(filePath, "utf8"); }
      catch (error) { if (error.code === "ENOENT") return { valid: true, count: 0, head: previousHash }; throw error; }
      for (const line of raw.split("\n").filter(Boolean)) {
        const entry = JSON.parse(line);
        if (!entry || typeof entry.record !== "object" || entry.record.previousHash !== previousHash ||
            digest(JSON.stringify(entry.record)) !== entry.recordHash) {
          return { valid: false, count, head: previousHash };
        }
        previousHash = entry.recordHash;
        count++;
      }
      return { valid: true, count, head: previousHash };
    },
    async hasRecordHash(expectedHash) {
      if (typeof expectedHash !== "string" || !/^[a-f0-9]{64}$/.test(expectedHash)) return false;
      let previousHash = "GENESIS";
      let found = false;
      let raw;
      try { raw = await readFile(filePath, "utf8"); }
      catch (error) { if (error.code === "ENOENT") return false; throw error; }
      for (const line of raw.split("\n").filter(Boolean)) {
        let entry;
        try { entry = JSON.parse(line); }
        catch { return false; }
        if (!entry || typeof entry.record !== "object" || entry.record.previousHash !== previousHash ||
            digest(JSON.stringify(entry.record)) !== entry.recordHash) return false;
        if (entry.recordHash === expectedHash) found = true;
        previousHash = entry.recordHash;
      }
      return found;
    }
  });
}

const DEFAULT_AUDIT_STORE = createGuardianAuditStore();

export async function screenProviderContent({ provider, phase, content, sourceHash, correlationId, auditStore = DEFAULT_AUDIT_STORE } = {}) {
  if (!REQUIRED_CORE_PROVIDERS.includes(provider)) throw new Error("GUARDIAN rejected an unregistered core provider.");
  if (!["input", "output", "review", "reconciliation"].includes(phase)) throw new Error("GUARDIAN rejected an unknown provider phase.");
  if (typeof content !== "string" || !content.trim()) throw new Error("GUARDIAN rejected empty provider content.");
  const stableSourceHash = typeof sourceHash === "string" && /^[a-f0-9]{64}$/.test(sourceHash) ? sourceHash : digest(content);
  const decision = evaluateAiProposal({
    provider, action: phase === "input" ? "summarize" : "classify",
    source: phase === "input" ? "document" : "model",
    content, ...(correlationId ? { correlationId } : {})
  });
  const event = {
    provider, phase, sourceHash: stableSourceHash, contentHash: digest(content),
    decision: decision.decision, reason: decision.reason,
    authority: "none"
  };
  // Audit persistence is part of the security boundary: no provider content proceeds if it fails.
  const auditEntry = await auditStore.append(event);
  if (decision.decision !== "allow_untrusted_data" || typeof decision.content !== "string") {
    throw new Error("AI Security Guardian blocked provider " + phase + ": " + decision.reason + " (ASTRION GUARDIAN; provider=" + provider + ").");
  }
  const receipt = Object.freeze({ provider, phase, sourceHash: stableSourceHash, contentHash: digest(content), policyVersion: GUARDIAN_POLICY_VERSION, guardianDecision: decision.decision, auditRecordHash: auditEntry.recordHash });
  issuedGuardianReceipts.add(receipt);
  return Object.freeze({ content: decision.content, sourceHash: stableSourceHash, contentHash: digest(content), policyVersion: GUARDIAN_POLICY_VERSION, receipt });
}

export function assertGuardianPanel({ contributions, sourceHash, requiredProviders = REQUIRED_CORE_PROVIDERS } = {}) {
  if (!Array.isArray(contributions) || !Array.isArray(requiredProviders) || requiredProviders.length !== 4) {
    throw new Error("GUARDIAN requires a complete four-provider evidence panel.");
  }
  const seen = new Set();
  const phases = new Set();
  for (const item of contributions) {
    if (!item || !issuedGuardianReceipts.has(item) || !requiredProviders.includes(item.provider) ||
        !["input", "output"].includes(item.phase) || item.sourceHash !== sourceHash ||
        item.guardianDecision !== "allow_untrusted_data" ||
        item.policyVersion !== GUARDIAN_POLICY_VERSION ||
        typeof item.contentHash !== "string" || !/^[a-f0-9]{64}$/.test(item.contentHash) ||
        typeof item.auditRecordHash !== "string" || !/^[a-f0-9]{64}$/.test(item.auditRecordHash)) {
      throw new Error("GUARDIAN rejected fabricated, unbound, stale, or unscreened provider evidence.");
    }
    const key = item.provider + ":" + item.phase;
    if (phases.has(key)) throw new Error("GUARDIAN rejected duplicate provider screening receipts.");
    phases.add(key); seen.add(item.provider);
  }
  if (seen.size !== requiredProviders.length || requiredProviders.some(provider =>
      !phases.has(provider + ":input") || !phases.has(provider + ":output"))) {
    throw new Error("GUARDIAN fails closed: incomplete provider screening receipt panel.");
  }
  return Object.freeze({ status: "panel_screened", policyVersion: GUARDIAN_POLICY_VERSION, sourceHash, providers: [...seen], authority: "none", ownerApprovalRequired: true });
}

export const GUARDIAN_POLICY = Object.freeze({
  version: GUARDIAN_POLICY_VERSION,
  basePolicyVersion: AI_GUARDIAN_POLICY.version,
  providers: REQUIRED_CORE_PROVIDERS,
  invariants: Object.freeze([
    "Provider identity is allowlisted and every input/output is screened.",
    "Every screen decision is hash-linked in an append-only local audit ledger.",
    "Audit failure, malformed evidence, incomplete panels, or source-hash mismatch fail closed.",
    "Provider output is untrusted data and grants no authority, approval, or access.",
    "Human owner approval remains mandatory; no-AI operation remains possible."
  ])
});
