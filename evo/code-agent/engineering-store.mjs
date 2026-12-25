import { requeueBlockedEngineeringTask } from "./engineering-orchestrator.mjs";

const MAX_BODY_BYTES = 2_000_000;
const REQUIRED_ENGINEERING_MIGRATIONS = Object.freeze([
  "20261225153000",
  "20261225154000",
  "20261225155000",
  "20261225161000",
  "20261225170000",
  "20261225180000",
  "20261225181000"
]);

function validateBaseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("E.V.O. Supabase URL is invalid."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("E.V.O. task storage requires a clean HTTPS Supabase URL.");
  }
  return url.origin;
}

function validateCompatibilityEvidence(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      value.compatible !== true || value.registry_available !== true ||
      !Array.isArray(value.required_versions) ||
      !Array.isArray(value.applied_versions) ||
      !Array.isArray(value.missing_versions) ||
      value.missing_versions.length !== 0) {
    throw new Error("E.V.O. database schema compatibility could not be proven; hosted engineering stopped before task claim.");
  }
  const required = [...value.required_versions].sort();
  const expected = [...REQUIRED_ENGINEERING_MIGRATIONS].sort();
  const applied = new Set(value.applied_versions);
  if (required.length !== expected.length ||
      required.some((version, index) => version !== expected[index]) ||
      expected.some(version => !applied.has(version)) ||
      value.applied_versions.some(version => typeof version !== "string" || !/^\d{14}$/.test(version))) {
    throw new Error("E.V.O. database schema compatibility evidence is incomplete or malformed; hosted engineering stopped before task claim.");
  }
  return true;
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
    if (!["evo_check_engineering_schema_compatibility", "evo_create_engineering_task", "evo_get_engineering_task", "evo_update_fenced_engineering_task", "evo_update_owner_engineering_task", "evo_claim_engineering_task", "evo_heartbeat_engineering_task", "evo_release_engineering_task"].includes(name)) {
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

  async checkSchemaCompatibility() {
    const evidence = await this.rpc("evo_check_engineering_schema_compatibility", {});
    return validateCompatibilityEvidence(evidence);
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

  async requeueBlocked(taskId, ownerId, reason) {
    const stored = await this.get(taskId);
    if (!stored || stored.requested_by !== ownerId || stored.snapshot?.requestedBy !== ownerId) {
      throw new Error("Only the requesting owner can requeue this E.V.O. task.");
    }
    const next = requeueBlockedEngineeringTask(stored.snapshot, { ownerId, reason });
    const saved = await this.save(next, stored.revision, { ownerId });
    return saved?.snapshot || next;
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
  operations: ["checkSchemaCompatibility", "create", "get", "save", "requeueBlocked", "claimNext", "heartbeat", "release"],
  taskUpdatesRequireVerifiedActor: true,
  leasedWorkerUpdatesRequirePerClaimToken: true,
  leasedWorkerUpdatesRequireActiveLease: true,
  ownerUpdatesRequireOwnershipAndNoActiveLease: true,
  concurrency: "optimistic-revision"
});
