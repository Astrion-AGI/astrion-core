import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WORKER_RUNTIME_MS, MIN_WORKER_RUNTIME_MS, MAX_WORKER_RUNTIME_MS,
  WORKER_COMMAND_RESERVE_MS, getDmpRuntimeReadiness, getWorkerRuntimeMs, getWorkerBrowserPresence, shouldStopBeforeClaim, startCommandLeaseHeartbeat
} from "./worker-runtime.mjs";


test("DMP readiness reports every closed gate and enables only when all three are true", () => {
  const disabled = getDmpRuntimeReadiness({});
  assert.deepEqual(disabled, {
    requested: false, migrationVerified: false, independentBackupVerified: false,
    enabled: false,
    blockedBy: ["runtime_not_enabled", "migration_not_verified", "independent_backup_not_verified"]
  });
  const migrationMissing = getDmpRuntimeReadiness({
    ASTRION_EVO_DMP_ENABLED: "true",
    ASTRION_DMP_BACKUP_VERIFIED: "true"
  });
  assert.deepEqual(migrationMissing.blockedBy, ["migration_not_verified"]);
  const backupMissing = getDmpRuntimeReadiness({
    ASTRION_EVO_DMP_ENABLED: "true",
    ASTRION_DMP_MIGRATION_VERIFIED: "true"
  });
  assert.deepEqual(backupMissing.blockedBy, ["independent_backup_not_verified"]);
  const ready = getDmpRuntimeReadiness({
    ASTRION_EVO_DMP_ENABLED: "true",
    ASTRION_DMP_MIGRATION_VERIFIED: "true",
    ASTRION_DMP_BACKUP_VERIFIED: "true"
  });
  assert.equal(ready.enabled, true);
  assert.deepEqual(ready.blockedBy, []);
});

test("hosted browser presence uses the remote provisioning probe, not runner loopback", () => {
  assert.deepEqual(getWorkerBrowserPresence({
    workerKind: "hosted_controller", localBrowserOnline: false, codespaceProvisioningOutcome: "success",
    codespaceControlWorkerOnline: "true"
  }), {
    browserOnline: true, browserHealthScope: "codespace_ssh_startup_probe", browserProvisioningOutcome: "success",
    codespaceControlWorkerOnline: true
  });
  assert.equal(getWorkerBrowserPresence({
    workerKind: "hosted_controller", localBrowserOnline: true, codespaceProvisioningOutcome: "success",
    codespaceControlWorkerOnline: "false"
  }).browserOnline, null);
  assert.equal(getWorkerBrowserPresence({
    workerKind: "hosted_controller", localBrowserOnline: true, codespaceProvisioningOutcome: "failure"
  }).browserOnline, false);
  assert.equal(getWorkerBrowserPresence({
    workerKind: "hosted_controller", localBrowserOnline: true, codespaceProvisioningOutcome: "skipped"
  }).browserOnline, null);
  assert.deepEqual(getWorkerBrowserPresence({
    workerKind: "codespace", localBrowserOnline: true
  }), { browserOnline: true, browserHealthScope: "local_diagnostics" });
});

test("worker runtime uses a safe default and clamps configured limits", () => {
  assert.equal(getWorkerRuntimeMs(undefined), DEFAULT_WORKER_RUNTIME_MS);
  assert.equal(getWorkerRuntimeMs("not-a-number"), DEFAULT_WORKER_RUNTIME_MS);
  assert.equal(getWorkerRuntimeMs(String(MIN_WORKER_RUNTIME_MS - 1)), MIN_WORKER_RUNTIME_MS);
  assert.equal(getWorkerRuntimeMs(String(MAX_WORKER_RUNTIME_MS + 1)), MAX_WORKER_RUNTIME_MS);
  assert.equal(getWorkerRuntimeMs("90000"), 90000);
});

test("worker stops claiming before the final command-completion reserve", () => {
  const startedAt = 1000;
  const runtime = 180000;
  assert.equal(shouldStopBeforeClaim(startedAt, startedAt + 119999, runtime), false);
  assert.equal(shouldStopBeforeClaim(startedAt, startedAt + 120000, runtime), true);
  assert.equal(shouldStopBeforeClaim(startedAt, startedAt + runtime, runtime), true);
  assert.equal(shouldStopBeforeClaim(startedAt, startedAt + 120000, runtime, 30000), false);
  assert.equal(WORKER_COMMAND_RESERVE_MS, 60000);
});

test("hosted controller and Codespace agent claim separate command queues", async () => {
  const { getWorkerClaimRpc } = await import("./worker-runtime.mjs");
  assert.equal(getWorkerClaimRpc(), "rpc/evo_claim_command");
  assert.equal(getWorkerClaimRpc("codespace"), "rpc/evo_claim_command");
  assert.equal(getWorkerClaimRpc("hosted_controller"), "rpc/evo_claim_controller_command");
  assert.equal(getWorkerClaimRpc("unknown"), "rpc/evo_claim_command");
});


const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test("long-running commands renew their lease until completion", async () => {
  let calls = 0;
  const stop = startCommandLeaseHeartbeat({
    commandId: "dc1b9fb0-92bb-4227-ad7c-41191bafcc25", intervalMs: 10,
    renew: async () => { calls += 1; return true; }
  });
  await wait(35);
  await stop();
  assert.ok(calls >= 2);
  const stoppedAt = calls;
  await wait(20);
  assert.equal(calls, stoppedAt);
});

test("a lost lease stops further heartbeat attempts", async () => {
  let calls = 0, lost = 0;
  const stop = startCommandLeaseHeartbeat({
    commandId: "dc1b9fb0-92bb-4227-ad7c-41191bafcc25", intervalMs: 10,
    renew: async () => { calls += 1; return false; }, onLeaseLost: () => { lost += 1; }
  });
  await wait(35);
  await stop();
  assert.equal(calls, 1);
  assert.equal(lost, 1);
});
