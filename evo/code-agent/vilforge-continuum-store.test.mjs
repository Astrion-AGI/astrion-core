import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { VilforgeContinuumStore } from "./vilforge-continuum-store.mjs";
import { createVilforgeContinuumMission, appendVilforgeMissionEvent } from "./vilforge-continuum.mjs";

const root = new URL("../../", import.meta.url);
const sha1 = "a".repeat(40);
const sha256 = "b".repeat(64);

function response(value, { ok = true, status = 200 } = {}) {
  return { ok, status, async json() { return value; } };
}

test("preflights the canonical mission schema before use", async () => {
  const store = new VilforgeContinuumStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "test-service-key",
    fetchImpl: async (url, options) => {
      assert.match(url, /evo_vilforge_runtime_ready$/);
      assert.equal(options.method, "POST");
      return response(true);
    }
  });
  assert.equal(await store.probe(), true);
});

test("persists mission initialization and subsequent stage receipts with compare-and-swap", async () => {
  const calls = [];
  const store = new VilforgeContinuumStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "test-service-key",
    fetchImpl: async (url, options) => {
      const name = url.split("/").at(-1);
      const payload = JSON.parse(options.body);
      calls.push({ name, payload });
      if (name === "evo_get_vilforge_mission") return response(null);
      if (name === "evo_append_vilforge_mission_event") {
        return response({ accepted: true, revision: payload.p_event.revision, head_hash: payload.p_event.hash });
      }
      throw new Error("unexpected RPC " + name);
    }
  });
  const mission = await store.appendStageUpdates({
    taskId: "inferno-task-0001",
    baseSha: sha1,
    at: "2027-01-01T12:00:00.000Z",
    stageUpdates: [{
      type: "lbd_design_bound", stage: "LBD", status: "completed",
      artifactHash: sha256, sourceCommit: sha1, details: { proposalBound: true }
    }]
  });
  assert.equal(mission.missionId, "astrion-inferno-r");
  assert.equal(mission.revision, 1);
  assert.equal(mission.stages.LBD.status, "completed");
  assert.deepEqual(calls.map(item => item.name), [
    "evo_get_vilforge_mission",
    "evo_append_vilforge_mission_event",
    "evo_append_vilforge_mission_event"
  ]);
  assert.equal(calls[1].payload.p_expected_revision, -1);
  assert.equal(calls[1].payload.p_event.type, "mission_initialized");
  assert.equal(calls[2].payload.p_expected_revision, 0);
  assert.equal(calls[2].payload.p_event.previousHash, calls[1].payload.p_event.hash);
});

test("rejects an append that does not extend the exact current hash-chain head", async () => {
  const store = new VilforgeContinuumStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "test-service-key",
    fetchImpl: async () => response({ accepted: true })
  });
  await assert.rejects(store.appendMissionEvent({
    mission: { schemaVersion: 1, missionId: "astrion-inferno-r", vehicleId: "ASTRION-INFERNO-R", baselineCommit: sha1, revision: 0, stages: {}, events: [] },
    expectedRevision: -1, expectedHeadHash: null, event: { revision: 0, hash: sha256, previousHash: null }
  }), /malformed|exact expected event-chain head/);
});

test("database migration enforces service-role access and append-only event history", async () => {
  const sql = await readFile(new URL("supabase/migrations/20270101130000_vilforge_continuum_mission_ledger.sql", root), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS private\.evo_vilforge_missions/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS private\.evo_vilforge_mission_events/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /BEFORE UPDATE OR DELETE/);
  assert.match(sql, /evo_append_vilforge_mission_event/);
  assert.match(sql, /evo_vilforge_runtime_ready/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.evo_append_vilforge_mission_event.*TO service_role/);
  assert.doesNotMatch(sql, /GRANT (?:INSERT|UPDATE|DELETE).*evo_vilforge_mission_events/i);
  assert.doesNotMatch(sql, /GRANT (?:INSERT|UPDATE|DELETE).*evo_vilforge_missions/i);
});

test("recovers a concurrent stage append by re-reading the hash-chain head", async () => {
  let mission = createVilforgeContinuumMission({
    taskId: "inferno-task-0001", baseSha: sha1, at: "2027-01-01T12:00:00.000Z"
  });
  let stageAppendAttempts = 0;
  const store = new VilforgeContinuumStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "test-service-key",
    fetchImpl: async (url, options) => {
      const name = url.split("/").at(-1);
      const payload = JSON.parse(options.body);
      if (name === "evo_get_vilforge_mission") {
        return response({
          mission_id: mission.missionId, vehicle_id: mission.vehicleId,
          baseline_commit: mission.baselineCommit, revision: mission.revision,
          stages: mission.stages, events: mission.events,
          head_hash: mission.events.at(-1).hash
        });
      }
      if (name === "evo_append_vilforge_mission_event") {
        stageAppendAttempts++;
        if (stageAppendAttempts === 1) {
          mission = appendVilforgeMissionEvent(mission, {
            type: "vie_evidence_attached", taskId: "inferno-task-0001",
            stage: "VIE", status: "completed", artifactHash: "c".repeat(64),
            sourceCommit: sha1, at: "2027-01-01T12:01:00.000Z",
            details: { concurrentWorker: true }
          });
          return response({ message: "revision conflict" }, { ok: false, status: 409 });
        }
        const event = payload.p_event;
        mission = appendVilforgeMissionEvent(mission, {
          ...event, hash: undefined
        });
        return response({ accepted: true, revision: event.revision, head_hash: event.hash });
      }
      throw new Error("unexpected RPC " + name);
    }
  });
  const result = await store.appendStageUpdates({
    taskId: "inferno-task-0001", baseSha: sha1,
    at: "2027-01-01T12:02:00.000Z",
    stageUpdates: [{
      type: "lbd_design_bound", stage: "LBD", status: "completed",
      artifactHash: sha256, sourceCommit: sha1, details: { proposalBound: true }
    }]
  });
  assert.equal(result.stages.VIE.status, "completed");
  assert.equal(result.stages.LBD.status, "completed");
  assert.equal(result.revision, 2);
  assert.equal(stageAppendAttempts, 2);
});

test("recovers a committed stage receipt when the append response is lost", async () => {
  let mission = createVilforgeContinuumMission({
    taskId: "inferno-task-0001", baseSha: sha1, at: "2027-01-01T12:00:00.000Z"
  });
  let appendAttempts = 0;
  const store = new VilforgeContinuumStore({
    supabaseUrl: "https://example.supabase.co",
    serviceKey: "test-service-key",
    fetchImpl: async (url, options) => {
      const name = url.split("/").at(-1);
      const payload = JSON.parse(options.body);
      if (name === "evo_get_vilforge_mission") {
        return response({
          mission_id: mission.missionId, vehicle_id: mission.vehicleId,
          baseline_commit: mission.baselineCommit, revision: mission.revision,
          stages: mission.stages, events: mission.events,
          head_hash: mission.events.at(-1).hash
        });
      }
      if (name === "evo_append_vilforge_mission_event") {
        appendAttempts++;
        mission = appendVilforgeMissionEvent(mission, {
          ...payload.p_event, hash: undefined
        });
        if (appendAttempts === 1) {
          // The database committed, but the client lost the HTTP response.
          throw new TypeError("fetch failed");
        }
        const event = payload.p_event;
        return response({ accepted: true, revision: event.revision, head_hash: event.hash });
      }
      throw new Error("unexpected RPC " + name);
    }
  });
  const result = await store.appendStageUpdates({
    taskId: "inferno-task-0001", baseSha: sha1,
    at: "2027-01-01T12:02:00.000Z",
    stageUpdates: [{
      type: "lbd_design_bound", stage: "LBD", status: "completed",
      artifactHash: sha256, sourceCommit: sha1, details: { proposalBound: true }
    }]
  });
  assert.equal(result.stages.LBD.status, "completed");
  assert.equal(result.revision, 1);
  assert.equal(appendAttempts, 1, "the already-committed event must not be appended twice");
});
