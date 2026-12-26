import { buildApprovedWorkspaceApplyCommand } from "./engineering-execution-bridge.mjs";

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
    if (!["evo_create_engineering_task", "evo_get_engineering_task", "evo_update_engineering_task", "evo_enqueue_approved_engineering_apply"].includes(name)) {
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

  async save(task, expectedRevision) {
    if (!task || task.schemaVersion !== 1 || typeof task.taskId !== "string" ||
        !Number.isInteger(expectedRevision) || task.revision !== expectedRevision + 1) {
      throw new Error("E.V.O. task update requires the next exact revision.");
    }
    return this.rpc("evo_update_engineering_task", {
      p_task_id: task.taskId,
      p_expected_revision: expectedRevision,
      p_snapshot: task
    });
  }

  async enqueueApprovedApply(task, expectedRevision, grant) {
    if (!task || task.schemaVersion !== 1 || task.state !== "executing" ||
        typeof task.taskId !== "string" || !Number.isInteger(expectedRevision) ||
        task.revision !== expectedRevision + 2 || !grant || grant.taskId !== task.taskId ||
        grant.taskHash !== task.proposalHash || grant.approvedBy !== task.requestedBy) {
      throw new Error("Approved E.V.O. apply requires the next exact owner-approved task revision and grant.");
    }
    // Validate the same finite command envelope the SQL bridge will persist.
    buildApprovedWorkspaceApplyCommand(task, grant);
    return this.rpc("evo_enqueue_approved_engineering_apply", {
      p_task_id: task.taskId,
      p_expected_revision: expectedRevision,
      p_snapshot: task,
      p_grant: grant
    });
  }
}

export const ENGINEERING_TASK_STORE_LIMITS = Object.freeze({
  maxSnapshotBytes: MAX_BODY_BYTES,
  operations: ["create", "get", "save", "enqueueApprovedApply"],
  concurrency: "optimistic-revision"
});
