const MAX_BODY_BYTES = 2_000_000;

function validateBaseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("E.V.O. Supabase URL is invalid."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("E.V.O. task storage requires a clean HTTPS Supabase URL.");
  }
  return url.origin;
}

export class EngineeringTaskStore {
  constructor({ supabaseUrl, serviceKey, fetchImpl = fetch }) {
    this.base = validateBaseUrl(supabaseUrl);
    if (typeof serviceKey !== "string" || !serviceKey.trim()) throw new Error("E.V.O. Supabase service credential is not configured.");
    if (typeof fetchImpl !== "function") throw new Error("A fetch implementation is required.");
    this.key = serviceKey.trim();
    this.fetchImpl = fetchImpl;
  }

  async rpc(name, payload) {
    if (!["evo_create_engineering_task", "evo_get_engineering_task", "evo_update_engineering_task", "evo_claim_engineering_task", "evo_heartbeat_engineering_task", "evo_release_engineering_task", "evo_update_fenced_engineering_task", "evo_engineering_runtime_ready", "evo_get_engineering_task_lease_history"].includes(name)) {
      throw new Error("Unsupported E.V.O. task storage operation.");
    }
    const body = JSON.stringify(payload);
    if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) throw new Error("E.V.O. task snapshot exceeds the storage limit.");
    const response = await this.fetchImpl(this.base + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        apikey: this.key,
        authorization: "Bearer " + this.key,
        "content-type": "application/json",
        accept: "application/json"
      },
      body,
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const status = response.status;
      throw new Error("E.V.O. task storage failed (HTTP " + status + ").");
    }
    return response.json();
  }

  async create(task) {
    if (!task || task.schemaVersion !== 1 || task.state !== "queued" || task.revision !== 0) {
      throw new Error("Only a new queued E.V.O. task snapshot can be persisted.");
    }
    return this.rpc("evo_create_engineering_task", { p_snapshot: task });
  }

  async get(taskId) {
    if (typeof taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(taskId)) {
      throw new Error("A valid E.V.O. task ID is required.");
    }
    return this.rpc("evo_get_engineering_task", { p_task_id: taskId });
  }

  async save(task, expectedRevision, actor = {}) {
    if (!task || task.schemaVersion !== 1 || typeof task.taskId !== "string" ||
        !Number.isInteger(expectedRevision) || task.revision !== expectedRevision + 1) {
      throw new Error("E.V.O. task update requires the next exact revision.");
    }
    if (actor && typeof actor.workerId === "string" &&
        /^[a-z0-9][a-z0-9._-]{2,63}$/.test(actor.workerId) &&
        typeof actor.leaseToken === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(actor.leaseToken)) {
      return this.rpc("evo_update_fenced_engineering_task", {
        p_task_id: task.taskId, p_worker: actor.workerId, p_lease_token: actor.leaseToken,
        p_expected_revision: expectedRevision, p_snapshot: task
      });
    }
    return this.rpc("evo_update_engineering_task", {
      p_task_id: task.taskId, p_expected_revision: expectedRevision, p_snapshot: task
    });
  }



  async getLeaseHistory(taskId) {
    if (typeof taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(taskId)) {
      throw new Error("A valid E.V.O. task ID is required.");
    }
    const result = await this.rpc("evo_get_engineering_task_lease_history", { p_task_id: taskId });
    if (!result || result.complete !== true || !Array.isArray(result.events)) {
      throw new Error("Complete persisted E.V.O. lease history could not be verified.");
    }
    return result;
  }

  async probeFencedRuntime() {
    return this.rpc("evo_engineering_runtime_ready", {});
  }

  async claimNext(workerId) {
    if (typeof workerId !== "string" || !/^[a-z0-9][a-z0-9._-]{2,63}$/.test(workerId)) throw new Error("A valid E.V.O. worker identity is required.");
    return this.rpc("evo_claim_engineering_task", { p_worker: workerId });
  }

  validateLease(taskId, workerId, leaseToken) {
    if (typeof taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(taskId) ||
        typeof workerId !== "string" || !/^[a-z0-9][a-z0-9._-]{2,63}$/.test(workerId) ||
        typeof leaseToken !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(leaseToken)) {
      throw new Error("A task, worker and fresh per-claim lease token are required.");
    }
  }

  async heartbeat(taskId, workerId, leaseToken) {
    this.validateLease(taskId, workerId, leaseToken);
    return this.rpc("evo_heartbeat_engineering_task", { p_task_id: taskId, p_worker: workerId, p_lease_token: leaseToken });
  }

  async release(taskId, workerId, leaseToken) {
    this.validateLease(taskId, workerId, leaseToken);
    return this.rpc("evo_release_engineering_task", { p_task_id: taskId, p_worker: workerId, p_lease_token: leaseToken });
  }

  async saveFenced(task, expectedRevision, { workerId, leaseToken } = {}) {
    if (!task || task.schemaVersion !== 1 || typeof task.taskId !== "string" ||
        !Number.isInteger(expectedRevision) || task.revision !== expectedRevision + 1) {
      throw new Error("E.V.O. fenced update requires the next exact revision.");
    }
    this.validateLease(task.taskId, workerId, leaseToken);
    return this.rpc("evo_update_fenced_engineering_task", {
      p_task_id: task.taskId, p_worker: workerId, p_lease_token: leaseToken,
      p_expected_revision: expectedRevision, p_snapshot: task
    });
  }
}

export const ENGINEERING_TASK_STORE_LIMITS = Object.freeze({
  maxSnapshotBytes: MAX_BODY_BYTES,
  operations: ["create", "get", "save", "claimNext", "heartbeat", "release", "saveFenced"],
  leasedWorkerUpdatesRequirePerClaimToken: true,
  concurrency: "optimistic-revision-and-per-claim-lease-token"
});
