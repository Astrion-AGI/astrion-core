const MAX_BODY_BYTES = 2_000_000;
const ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validateBaseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("DMP Supabase URL is invalid."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("DMP sprint storage requires a clean HTTPS Supabase URL.");
  }
  return url.origin;
}

export class DualMissionSprintStore {
  constructor({ supabaseUrl, serviceKey, fetchImpl = fetch }) {
    this.base = validateBaseUrl(supabaseUrl);
    if (typeof serviceKey !== "string" || !serviceKey.trim()) throw new Error("DMP service credential is not configured.");
    if (typeof fetchImpl !== "function") throw new Error("A fetch implementation is required.");
    this.key = serviceKey.trim();
    this.fetchImpl = fetchImpl;
  }

  async rpc(name, payload) {
    if (!["evo_create_dmp_sprint", "evo_get_dmp_sprint", "evo_update_dmp_sprint", "evo_list_active_dmp_sprints"].includes(name)) {
      throw new Error("Unsupported DMP sprint storage operation.");
    }
    const body = JSON.stringify(payload);
    if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) throw new Error("DMP sprint snapshot exceeds the storage limit.");
    const response = await this.fetchImpl(this.base + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        apikey: this.key,
        ...(this.key.startsWith("sb_secret_") ? {} : { authorization: "Bearer " + this.key }),
        "content-type": "application/json",
        accept: "application/json"
      },
      body,
      // Never forward the service credential or owner task data through an
      // HTTP redirect. Supabase RPC endpoints must answer at the configured
      // HTTPS origin; redirect handling is a hard failure, not a retry.
      redirect: "error",
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).replace(/\\s+/g, " ").slice(0, 500);
      let parsed = null;
      try { parsed = JSON.parse(detail); } catch {}
      const error = new Error("DMP sprint storage failed (HTTP " + response.status + ")" +
        (parsed?.code ? " database code " + parsed.code : "") + (detail ? ": " + detail : "."));
      error.statusCode = response.status;
      error.databaseCode = parsed?.code ?? null;
      throw error;
    }
    return response.json();
  }

  async probe() {
    const rows = await this.listActive(1);
    if (!Array.isArray(rows)) throw new Error("DMP sprint schema preflight returned an invalid result.");
    return { available: true, activeRowsObserved: rows.length };
  }

  async create(snapshot) {
    if (!snapshot || snapshot.schemaVersion !== 1 || snapshot.revision !== 0 ||
        !ID.test(snapshot.sprintId || "") || !UUID.test(snapshot.ownerId || "") ||
        !Array.isArray(snapshot.tasks) || snapshot.tasks.length < 1 ||
        !snapshot.missionIds?.founder || !snapshot.missionIds?.agentImprovement) {
      throw new Error("Only a valid owner-bound initial DMP sprint can be persisted.");
    }
    return this.rpc("evo_create_dmp_sprint", { p_snapshot: snapshot });
  }

  async listActive(limit = 10) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("DMP active sprint limit must be between 1 and 50.");
    const rows = await this.rpc("evo_list_active_dmp_sprints", { p_limit: limit });
    if (!Array.isArray(rows)) throw new Error("DMP active sprint listing returned an invalid result.");
    return rows.filter(row => row && row.snapshot?.sprintId && row.requested_by === row.snapshot.ownerId);
  }

  async get(sprintId, ownerId) {
    if (!ID.test(sprintId || "") || !UUID.test(ownerId || "")) throw new Error("A valid sprint ID and owner UUID are required.");
    const row = await this.rpc("evo_get_dmp_sprint", { p_sprint_id: sprintId });
    if (!row || row.requested_by !== ownerId || row.snapshot?.ownerId !== ownerId) {
      throw new Error("DMP sprint was not found for this owner.");
    }
    return row;
  }

  async save(snapshot, expectedRevision, ownerId) {
    if (!snapshot || snapshot.schemaVersion !== 1 || !ID.test(snapshot.sprintId || "") ||
        !UUID.test(ownerId || "") || snapshot.ownerId !== ownerId ||
        !Number.isInteger(expectedRevision) || snapshot.revision !== expectedRevision + 1) {
      throw new Error("DMP sprint update requires the next exact revision and original owner.");
    }
    return this.rpc("evo_update_dmp_sprint", {
      p_sprint_id: snapshot.sprintId,
      p_expected_revision: expectedRevision,
      p_snapshot: snapshot
    });
  }
}

export const DMP_SPRINT_STORE_POLICY = Object.freeze({
  maxSnapshotBytes: MAX_BODY_BYTES,
  operations: ["create", "get", "save", "listActive"],
  concurrency: "database compare-and-swap revision",
  ownerScoped: true,
  redirects: "error",
  productionMigrationApplied: false
});
