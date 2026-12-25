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
    if (!["evo_create_engineering_task", "evo_get_engineering_task", "evo_update_fenced_engineering_task", "evo_update_owner_engineering_task", "evo_claim_engineering_task", "evo_heartbeat_engineering_task", "evo_release_engineering_task"].includes(name)) {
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

  async claimNext(workerId) {
    if (typeof workerId !== "string" || !/^[a-z0-9][a-z0-9._-]{2,63}$/.test(workerId)) {
      throw new Error("A valid E.V.O. worker identity is required.");
    }
    return this.rpc("evo_claim_engineering_task", { p_worker: workerId });
  }

  async heartbeat(taskId, workerId, leaseToken) {
    if (typeof taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(taskId) ||
        typeof workerId !== "string" || !/^[a-z0-9][a-z0-9._-]{2,63}$/.test(workerId) ||
        typeof leaseToken !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(leaseToken)) {
      throw new Error("A valid E.V.O. task, worker identity and lease token are required.");
    }
    return this.rpc("evo_heartbeat_engineering_task", { p_task_id: taskId, p_worker: workerId, p_lease_token: leaseToken });
  }

  async release(taskId, workerId, leaseToken) {
    if (typeof taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(taskId) ||
        typeof workerId !== "string" || !/^[a-z0-9][a-z0-9._-]{2,63}$/.test(workerId) ||
        typeof leaseToken !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(leaseToken)) {
      throw new Error("A valid E.V.O. task, worker identity and lease token are required.");
    }
    return this.rpc("evo_release_engineering_task", { p_task_id: taskId, p_worker: workerId, p_lease_token: leaseToken });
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
        p_task_id: task.taskId,
        p_worker: actor.workerId,
        p_lease_token: actor.leaseToken,
        p_expected_revision: expectedRevision,
        p_snapshot: task
      });
    }
    if (actor && typeof actor.ownerId === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(actor.ownerId) &&
        task.requestedBy === actor.ownerId) {
      return this.rpc("evo_update_owner_engineering_task", {
        p_task_id: task.taskId,
        p_owner: actor.ownerId,
        p_expected_revision: expectedRevision,
        p_snapshot: task
      });
    }
    throw new Error("A verified worker lease owner or matching task owner is required for every task update.");
  }
}

export const ENGINEERING_TASK_STORE_LIMITS = Object.freeze({
  maxSnapshotBytes: MAX_BODY_BYTES,
  operations: ["create", "get", "save", "claimNext", "heartbeat", "release"],
  taskUpdatesRequireVerifiedActor: true,
  leasedWorkerUpdatesRequirePerClaimToken: true,
  leasedWorkerUpdatesRequireActiveLease: true,
  ownerUpdatesRequireOwnershipAndNoActiveLease: true,
  concurrency: "optimistic-revision"
});
