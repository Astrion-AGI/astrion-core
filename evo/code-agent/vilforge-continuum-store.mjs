import {
  createVilforgeContinuumMission,
  appendVilforgeMissionEvent,
  assertVilforgeContinuumIntegrity
} from "./vilforge-continuum.mjs";

function hasExactStageReceipt(mission, update, taskId) {
  if (!update.stage) return false;
  const previous = mission.events.findLast(event => event.stage === update.stage);
  return Boolean(previous && previous.taskId === taskId && previous.type === update.type &&
    previous.status === update.status && previous.artifactHash === (update.artifactHash || null) &&
    previous.sourceCommit === (update.sourceCommit ? update.sourceCommit.toLowerCase() : null));
}

function isRetryableWriteFailure(error) {
  const status = Number(error?.statusCode);
  return status === 409 || status >= 500 ||
    error instanceof TypeError ||
    error?.name === "AbortError" ||
    error?.name === "TimeoutError" ||
    /revision conflict|serialization failure|40001/i.test(String(error?.message || ""));
}

function cleanOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("VILFORGE CONTINUUM Supabase URL is invalid."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("VILFORGE CONTINUUM requires a clean HTTPS Supabase URL.");
  }
  return url.origin;
}

export class VilforgeContinuumStore {
  constructor({ supabaseUrl, serviceKey, fetchImpl = fetch } = {}) {
    this.base = cleanOrigin(supabaseUrl);
    if (typeof serviceKey !== "string" || !serviceKey.trim()) throw new Error("VILFORGE CONTINUUM service credential is missing.");
    if (typeof fetchImpl !== "function") throw new Error("VILFORGE CONTINUUM fetch adapter is invalid.");
    this.key = serviceKey.trim();
    this.fetchImpl = fetchImpl;
  }

  async rpc(name, payload) {
    if (!["evo_vilforge_runtime_ready", "evo_get_vilforge_mission", "evo_append_vilforge_mission_event"].includes(name)) {
      throw new Error("Unsupported VILFORGE CONTINUUM storage operation.");
    }
    const response = await this.fetchImpl(this.base + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        apikey: this.key,
        authorization: "Bearer " + this.key,
        "content-type": "application/json",
        accept: "application/json"
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const error = new Error("VILFORGE CONTINUUM storage failed (HTTP " + response.status + ").");
      error.statusCode = response.status;
      throw error;
    }
    return response.json();
  }

  async probe() {
    return await this.rpc("evo_vilforge_runtime_ready", {}) === true;
  }

  async get(missionId = "astrion-inferno-r") {
    if (missionId !== "astrion-inferno-r") throw new Error("Unknown VILFORGE vehicle mission.");
    const raw = await this.rpc("evo_get_vilforge_mission", { p_mission_id: missionId });
    if (!raw) return null;
    const mission = {
      schemaVersion: 1,
      missionId: raw.mission_id,
      vehicleId: raw.vehicle_id,
      baselineCommit: raw.baseline_commit,
      revision: Number(raw.revision),
      stages: raw.stages,
      events: raw.events
    };
    assertVilforgeContinuumIntegrity(mission);
    if (mission.events.at(-1)?.hash !== raw.head_hash) throw new Error("VILFORGE CONTINUUM database head does not match its event chain.");
    return mission;
  }

  async appendMissionEvent({ mission, expectedRevision, expectedHeadHash, event } = {}) {
    assertVilforgeContinuumIntegrity(mission);
    if (mission.events.at(-1)?.hash !== event?.hash ||
        event.revision !== expectedRevision + 1 ||
        event.previousHash !== expectedHeadHash) {
      throw new Error("VILFORGE CONTINUUM append does not match the exact expected event-chain head.");
    }
    const result = await this.rpc("evo_append_vilforge_mission_event", {
      p_mission_id: mission.missionId,
      p_vehicle_id: mission.vehicleId,
      p_task_id: event.taskId,
      p_expected_revision: expectedRevision,
      p_expected_head_hash: expectedHeadHash,
      p_baseline_commit: mission.baselineCommit,
      p_event: event,
      p_stages: mission.stages
    });
    if (!result || result.accepted !== true || result.revision !== event.revision || result.head_hash !== event.hash) {
      throw new Error("VILFORGE CONTINUUM database did not confirm the exact appended event.");
    }
    return true;
  }

  async appendStageUpdates({ taskId, baseSha, stageUpdates = [], at = new Date().toISOString() } = {}) {
    if (!Array.isArray(stageUpdates)) throw new Error("VILFORGE stage updates must be an array.");
    const maxAttempts = 4;
    let mission = null;

    // Mission creation is also compare-and-swap. If another worker initializes
    // the mission first, re-read its durable head rather than losing the task.
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      mission = await this.get();
      if (mission) break;
      const initialMission = createVilforgeContinuumMission({ taskId, baseSha, at });
      try {
        await this.appendMissionEvent({
          mission: initialMission,
          expectedRevision: -1,
          expectedHeadHash: null,
          event: initialMission.events[0]
        });
        mission = initialMission;
        break;
      } catch (error) {
        if (!isRetryableWriteFailure(error)) throw error;
        if (attempt === maxAttempts - 1) throw new Error("VILFORGE mission initialization exhausted bounded compare-and-swap recovery.");
      }
    }
    if (!mission) throw new Error("VILFORGE mission could not be initialized or recovered.");

    for (const update of stageUpdates) {
      let appended = false;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        // Always re-read after a conflict. This makes a retry safe when a
        // different worker advanced another stage, or when our first append
        // succeeded but its response was lost.
        if (attempt > 0) mission = await this.get();
        if (!mission) throw new Error("VILFORGE mission disappeared during stage recovery.");
        if (hasExactStageReceipt(mission, update, taskId)) {
          appended = true;
          break;
        }
        const expectedRevision = mission.revision;
        const expectedHeadHash = mission.events.at(-1)?.hash || null;
        const next = appendVilforgeMissionEvent(mission, {
          ...update, taskId, at: update.at || at
        });
        try {
          await this.appendMissionEvent({
            mission: next,
            expectedRevision,
            expectedHeadHash,
            event: next.events.at(-1)
          });
          mission = next;
          appended = true;
          break;
        } catch (error) {
          // A transport failure or server error can arrive after Postgres has
          // committed the append. Re-read the durable head on the next attempt;
          // exact receipt matching makes that retry idempotent.
          if (!isRetryableWriteFailure(error)) throw error;
          if (attempt === maxAttempts - 1) {
            throw new Error("VILFORGE stage append exhausted bounded compare-and-swap recovery.");
          }
        }
      }
      if (!appended) throw new Error("VILFORGE stage append could not be confirmed.");
    }
    return mission;
  }
}

export const VILFORGE_CONTINUUM_STORE_POLICY = Object.freeze({
  missionId: "astrion-inferno-r",
  appendOnly: true,
  compareAndSwap: true,
  serviceRoleOnly: true,
  automaticBaselinePromotion: false
});
