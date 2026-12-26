const MAX_BODY_BYTES = 2_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanBase(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("SENTRY Supabase URL is invalid."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("SENTRY hosted persistence requires a clean HTTPS Supabase URL.");
  }
  return url.origin;
}

function validateSnapshot(snapshot) {
  if (!snapshot || snapshot.schemaVersion !== 2 ||
      !Array.isArray(snapshot.evidence) ||
      !Array.isArray(snapshot.failures) ||
      !Array.isArray(snapshot.calibration)) {
    throw new TypeError("A complete version-2 host SENTRY snapshot is required.");
  }
  const bytes = Buffer.byteLength(JSON.stringify(snapshot), "utf8");
  if (bytes > MAX_BODY_BYTES) throw new RangeError("SENTRY snapshot exceeds the storage limit.");
  return snapshot;
}

/** Owner-isolated, revision-checked persistence for the ephemeral hosted browser worker. */
export class HostedSentryStore {
  constructor({ supabaseUrl, serviceKey, requestedBy, fetchImpl = fetch }) {
    this.base = cleanBase(supabaseUrl);
    if (typeof serviceKey !== "string" || !serviceKey.trim()) throw new Error("SENTRY service credential is missing.");
    if (typeof requestedBy !== "string" || !UUID.test(requestedBy)) throw new TypeError("An authenticated owner UUID is required.");
    if (typeof fetchImpl !== "function") throw new TypeError("A fetch implementation is required.");
    this.key = serviceKey.trim();
    this.requestedBy = requestedBy;
    this.fetchImpl = fetchImpl;
    this.revision = 0;
  }

  async rpc(name, payload) {
    if (!["evo_get_browser_sentry_state", "evo_save_browser_sentry_state"].includes(name)) {
      throw new Error("Unsupported hosted SENTRY storage operation.");
    }
    const headers = {
      apikey: this.key,
      "content-type": "application/json",
      accept: "application/json"
    };
    if (!this.key.startsWith("sb_secret_")) headers.authorization = "Bearer " + this.key;
    const response = await this.fetchImpl(this.base + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
      throw new Error("Hosted SENTRY storage failed (HTTP " + response.status + ")" + (detail ? ": " + detail : ""));
    }
    return response.json();
  }

  async load() {
    const result = await this.rpc("evo_get_browser_sentry_state", { p_requested_by: this.requestedBy });
    if (result === null) {
      this.revision = 0;
      return null;
    }
    if (!result || !Number.isSafeInteger(result.revision) || result.revision < 1) {
      throw new Error("Stored hosted SENTRY revision is invalid; refusing unsafe reset.");
    }
    this.revision = result.revision;
    return validateSnapshot(result.snapshot);
  }

  async save(snapshot) {
    validateSnapshot(snapshot);
    const result = await this.rpc("evo_save_browser_sentry_state", {
      p_requested_by: this.requestedBy,
      p_expected_revision: this.revision,
      p_snapshot: snapshot
    });
    if (!result || !Number.isSafeInteger(result.revision) || result.revision !== this.revision + 1) {
      throw new Error("Hosted SENTRY save returned an invalid revision.");
    }
    this.revision = result.revision;
    return { revision: this.revision };
  }
}
