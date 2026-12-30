import { createHash } from "node:crypto";

const ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const HASH = /^[a-f0-9]{64}$/;
const MAX_RECORD_BYTES = 64_000;

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  }
  return value;
}
function canonical(value) { return JSON.stringify(stable(value)); }
function hash(value) { return createHash("sha256").update(canonical(value)).digest("hex"); }
function validSprintId(value) {
  if (typeof value !== "string" || !ID.test(value)) throw new Error("A valid DMP sprint ID is required for Guardian audit.");
  return value;
}

export class SupabaseDmpGuardianAuditStore {
  constructor({ supabaseUrl, serviceKey, fetchImpl = fetch, maxAppendRetries = 5 }) {
    let url;
    try { url = new URL(supabaseUrl); } catch { throw new Error("DMP Guardian Supabase URL is invalid."); }
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Error("DMP Guardian audit storage requires a clean HTTPS URL.");
    if (typeof serviceKey !== "string" || !serviceKey.trim()) throw new Error("DMP Guardian service credential is not configured.");
    if (typeof fetchImpl !== "function") throw new Error("DMP Guardian fetch implementation is invalid.");
    if (!Number.isInteger(maxAppendRetries) || maxAppendRetries < 1 || maxAppendRetries > 5) throw new Error("DMP Guardian append retry limit is invalid.");
    this.base = url.origin;
    this.key = serviceKey.trim();
    this.fetchImpl = fetchImpl;
    this.maxAppendRetries = maxAppendRetries;
  }

  async rpc(name, payload) {
    if (!["evo_get_dmp_guardian_audit_records", "evo_append_dmp_guardian_audit"].includes(name)) throw new Error("Unsupported DMP Guardian audit operation.");
    const body = JSON.stringify(payload);
    if (Buffer.byteLength(body, "utf8") > MAX_RECORD_BYTES * 2) throw new Error("DMP Guardian audit request exceeds the size limit.");
    const response = await this.fetchImpl(this.base + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        apikey: this.key,
        ...(this.key.startsWith("sb_secret_") ? {} : { authorization: "Bearer " + this.key }),
        "content-type": "application/json",
        accept: "application/json"
      },
      body,
      // Never forward the audit credential or record data through a redirect.
      // The configured Supabase HTTPS RPC origin must answer directly.
      redirect: "error",
      signal: AbortSignal.timeout(15_000)
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 500);
      let parsed = null;
      try { parsed = JSON.parse(detail); } catch {}
      const error = new Error("DMP Guardian audit RPC failed (HTTP " + response.status + ")" +
        (parsed?.code ? " database code " + parsed.code : "") + (detail ? ": " + detail : "."));
      error.statusCode = response.status;
      error.databaseCode = parsed?.code ?? null;
      throw error;
    }
    return response.json();
  }

  async probe() {
    const records = await this.getRecords("dmp-readiness-probe");
    const verification = this.verifyRecords(records, "dmp-readiness-probe");
    if (!verification.valid) throw new Error("DMP Guardian audit schema preflight failed integrity verification.");
    return { available: true, recordsVerified: verification.count };
  }

  async getRecords(sprintId) {
    const sprint = validSprintId(sprintId);
    const records = await this.rpc("evo_get_dmp_guardian_audit_records", { p_sprint_id: sprint });
    if (!Array.isArray(records)) throw new Error("DMP Guardian audit listing returned an invalid result.");
    return records;
  }

  verifyRecords(records, sprintId) {
    let previousHash = "GENESIS";
    let count = 0;
    for (const entry of records) {
      if (!entry || entry.sequence !== count + 1 || entry.previous_hash !== previousHash ||
          !entry.record || entry.record.sprintId !== sprintId ||
          entry.record.previousHash !== previousHash || !HASH.test(entry.record_hash || "") ||
          hash(entry.record) !== entry.record_hash) {
        return { valid: false, count, head: previousHash };
      }
      previousHash = entry.record_hash;
      count++;
    }
    return { valid: true, count, head: previousHash };
  }

  async verify(sprintId) {
    const sprint = validSprintId(sprintId);
    return this.verifyRecords(await this.getRecords(sprint), sprint);
  }

  async hasRecordHash(recordHash, sprintId) {
    if (!HASH.test(recordHash || "")) return false;
    const sprint = validSprintId(sprintId);
    const records = await this.getRecords(sprint);
    const verification = this.verifyRecords(records, sprint);
    return verification.valid && records.some(entry => entry.record_hash === recordHash);
  }

  async getRecordByHash(recordHash, sprintId) {
    if (!HASH.test(recordHash || "")) return null;
    const sprint = validSprintId(sprintId);
    const records = await this.getRecords(sprint);
    const verification = this.verifyRecords(records, sprint);
    if (!verification.valid) return null;
    const entry = records.find(item => item.record_hash === recordHash);
    return entry?.record ?? null;
  }

  async append(event) {
    const sprintId = validSprintId(event?.sprintId);
    if (!event || typeof event !== "object" || Array.isArray(event)) throw new Error("DMP Guardian audit event must be a structured object.");
    for (let attempt = 0; attempt < this.maxAppendRetries; attempt++) {
      const records = await this.getRecords(sprintId);
      const verification = this.verifyRecords(records, sprintId);
      if (!verification.valid) throw new Error("DMP Guardian audit chain integrity check failed before append.");
      const record = {
        schemaVersion: 1,
        sprintId,
        previousHash: verification.head,
        at: new Date().toISOString(),
        event: stable(event)
      };
      if (Buffer.byteLength(canonical(record), "utf8") > MAX_RECORD_BYTES) throw new Error("DMP Guardian audit record exceeds 64 KB.");
      const recordHash = hash(record);
      try {
        const saved = await this.rpc("evo_append_dmp_guardian_audit", {
          p_sprint_id: sprintId,
          p_previous_hash: verification.head,
          p_record: record,
          p_record_hash: recordHash
        });
        if (saved?.record_hash !== recordHash || saved?.sequence !== verification.count + 1) {
          throw new Error("DMP Guardian audit append returned a mismatched durable receipt.");
        }
        return { record, recordHash };
      } catch (error) {
        const message = String(error?.message || error).toLowerCase();
        if (attempt === this.maxAppendRetries - 1 ||
            !(error?.databaseCode === "40001" || message.includes("40001") || message.includes("compare-and-swap conflict"))) {
          throw error;
        }
      }
    }
    throw new Error("DMP Guardian audit append exhausted bounded conflict retries.");
  }
}

export const DMP_GUARDIAN_AUDIT_STORE_POLICY = Object.freeze({
  appendOnly: true,
  perSprintHashChain: true,
  databaseSerializesConcurrentAppends: true,
  clientVerifiesEveryRecord: true,
  supportsVerifiedRecordLookup: true,
  ownerScopedBySprintForeignKey: true,
  maxRecordBytes: MAX_RECORD_BYTES,
  maxAppendRetries: 5
});
