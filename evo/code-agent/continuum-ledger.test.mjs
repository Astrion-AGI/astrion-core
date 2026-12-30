import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const worker = await readFile(new URL("evo/browser-agent/control-worker.mjs", root), "utf8");
const migration = await readFile(new URL("../../supabase/migrations/20261230180000_evo_engineering_task_lease_fencing.sql", import.meta.url), "utf8");
const charter = await readFile(new URL("../../governance/ASTRION_FOUNDATIONAL_CHARTER.md", import.meta.url), "utf8");

test("hosted controller records separate CONTINUUM sessions and does not join invocations", () => {
  assert.match(worker, /evo_record_continuum_event/);
  assert.match(worker, /recordContinuumEvent\("started"/);
  assert.match(worker, /recordContinuumEvent\(workerRunError \? "interrupted" : "completed"/);
  assert.match(worker, /evo_list_open_continuum_sessions/);
  assert.match(worker, /p_event_type: "interrupted"/);
  assert.match(worker, /exactInterruptionTimeKnown: false/);
  assert.match(worker, /15 \* 60_000/);
  assert.match(worker, /evaluateNextContinuumChallenge/);
  assert.match(worker, /affordability: null/);
  assert.match(worker, /automaticChallengeStarted: false/);
});

test("hosted engineering requires durable CONTINUUM start and healthy GUARDIAN before claiming", () => {
  assert.match(worker, /CONTINUUM session start was not durably recorded/);
  assert.match(worker, /GUARDIAN is not independently healthy/);
  assert.match(worker, /ASTRION_EVO_HOSTED_ENGINEERING_ENABLED/);
});

test("CONTINUUM metrics distinguish task quality and recovery from elapsed duration", () => {
  for (const metric of [
    "commandsClaimed", "commandsCompleted", "commandsFailed",
    "hostedEngineeringVerified", "hostedEngineeringBlocked",
    "recoveredCheckpointsFinalized", "dmpSprintsProcessed"
  ]) assert.ok(worker.includes(metric), "missing CONTINUUM metric: " + metric);
  assert.match(worker, /independentlyVerified: false/);
  assert.match(worker, /runnerCostMeasured: false/);
  assert.match(worker, /activeExecutionTimeMeasured: false/);
  assert.match(worker, /usageQuotaRemainingKnown: false/);
  assert.match(worker, /enduranceChallenge: false/);
  assert.match(charter, /ASTRION CONTINUUM — Self-Challenging Record Programme/);
});

test("CONTINUUM database ledger is append-only and service-role-only", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS private\.evo_continuum_session_events/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS private\.evo_continuum_performance_records/);
  assert.match(migration, /public\.evo_append_continuum_performance_record/);
  assert.match(migration, /independent_review/);
  assert.match(migration, /UNIQUE \(run_id, event_type\)/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.evo_record_continuum_event/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.evo_record_continuum_event.*TO service_role/s);
  assert.match(migration, /GRANT SELECT ON private\.evo_continuum_session_events TO service_role/);
  assert.doesNotMatch(migration, /GRANT INSERT ON private\.evo_continuum_session_events/i);
  assert.doesNotMatch(migration, /GRANT (?:UPDATE|DELETE).*evo_continuum_session_events/i);
  assert.doesNotMatch(migration, /GRANT (?:INSERT|UPDATE|DELETE).*evo_continuum_performance_records/i);
  assert.equal((migration.match(/SET search_path = ''/g) || []).length, 10);
  assert.doesNotMatch(migration, /auth\.role\(/);
});
