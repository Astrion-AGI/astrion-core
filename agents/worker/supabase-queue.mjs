const MAX_RESPONSE_BYTES = 64 * 1024;

function validateBaseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new TypeError("Supabase URL must be a valid HTTPS URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      !/^[a-z0-9-]+\\.supabase\\.co$/i.test(url.hostname) || (url.port && url.port !== "443")) {
    throw new TypeError("Supabase URL must be an official HTTPS *.supabase.co project URL without credentials, query or fragment.");
  }
  return url.origin;
}

async function readLimitedText(response) {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("Supabase queue response exceeded the configured size limit.");
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("Supabase queue response exceeded the configured size limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export class SupabaseTaskQueue {
  #baseUrl;
  #serviceKey;
  #fetch;

  constructor({ url, serviceKey, fetchImpl = globalThis.fetch } = {}) {
    this.#baseUrl = validateBaseUrl(url);
    if (typeof serviceKey !== "string" || !serviceKey.trim()) {
      throw new Error("A server-side Supabase service key is required.");
    }
    if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl must be a function.");
    this.#serviceKey = serviceKey;
    this.#fetch = fetchImpl;
  }

  async #rpc(name, payload) {
    const response = await this.#fetch(new URL(`/rest/v1/rpc/${name}`, this.#baseUrl), {
      method: "POST",
      redirect: "error",
      headers: {
        apikey: this.#serviceKey,
        Authorization: `Bearer ${this.#serviceKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(`Supabase queue RPC ${name} failed with HTTP ${response.status}.`);
    const raw = await readLimitedText(response);
    try { return raw ? JSON.parse(raw) : null; }
    catch { throw new Error("Supabase queue returned invalid JSON."); }
  }

  async claimNext(workerId, leaseSeconds = 300) {
    if (typeof workerId !== "string" || workerId.trim().length < 3 || workerId.trim().length > 80) {
      throw new TypeError("workerId must contain 3 to 80 characters.");
    }
    if (!Number.isInteger(leaseSeconds) || leaseSeconds < 30 || leaseSeconds > 900) {
      throw new RangeError("leaseSeconds must be an integer from 30 to 900.");
    }
    const rows = await this.#rpc("claim_next_agent_task", {
      worker_name: workerId.trim(),
      lease_seconds: leaseSeconds,
    });
    if (!Array.isArray(rows)) throw new Error("Supabase claim RPC returned an unexpected shape.");
    if (rows.length > 1) throw new Error("Supabase claim RPC returned more than one task.");
    return rows[0] ?? null;
  }

  async finish({ taskId, workerId, status, result = {}, failure = null }) {
    if (typeof taskId !== "string" || !taskId) throw new TypeError("taskId is required.");
    if (typeof workerId !== "string" || !workerId.trim()) throw new TypeError("workerId is required.");
    if (!["completed", "failed", "blocked", "approval_required"].includes(status)) {
      throw new TypeError("Unsupported terminal queue status.");
    }
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new TypeError("result must be a JSON object.");
    }
    const finished = await this.#rpc("finish_agent_task", {
      task_uuid: taskId,
      worker_name: workerId.trim(),
      final_status: status,
      result_payload: result,
      failure,
    });
    if (typeof finished !== "boolean") throw new Error("Supabase finish RPC returned an unexpected shape.");
    return finished;
  }
}
