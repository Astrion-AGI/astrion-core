import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  isDmpGuardianHeartbeatHealthy,
  startDmpGuardianProcess
} from "./dmp-guardian-process.mjs";
import { DMP_GUARDIAN_POLICY } from "./dmp-guardian.mjs";

const nonce = "a".repeat(48);

async function fixture(payload) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "astrion-dmp-guardian-health-"));
  const healthFile = path.join(directory, "guardian-health.json");
  await writeFile(healthFile, JSON.stringify(payload), { mode: 0o600 });
  return { directory, healthFile };
}

test("SENTRY accepts only a fresh, nonce-bound independent GUARDIAN heartbeat", async () => {
  const now = 1_800_000_000_000;
  const payload = {
    role: "dmp-guardian",
    pid: 4242,
    parentPid: 2020,
    nonce,
    heartbeatAt: now - 1000,
    policyVersion: DMP_GUARDIAN_POLICY.version,
    auditStoreVerified: true
  };
  const { directory, healthFile } = await fixture(payload);
  try {
    assert.equal(await isDmpGuardianHeartbeatHealthy({
      healthFile, nonce, now, expectedPid: 4242, expectedParentPid: 2020, isProcessAlive: pid => pid === 4242
    }), true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("SENTRY rejects forged, stale, future, unverified and mismatched Guardian heartbeats", async () => {
  const now = 1_800_000_000_000;
  const base = {
    role: "dmp-guardian", pid: 4242, parentPid: 2020, nonce,
    heartbeatAt: now - 1000,
    policyVersion: DMP_GUARDIAN_POLICY.version,
    auditStoreVerified: true
  };
  const cases = [
    [{ ...base, nonce: "b".repeat(48) }, nonce, 4242, "nonce mismatch"],
    [{ ...base, heartbeatAt: now - 31_000 }, nonce, 4242, "stale heartbeat"],
    [{ ...base, heartbeatAt: now + 1 }, nonce, 4242, "future heartbeat"],
    [{ ...base, auditStoreVerified: false }, nonce, 4242, "unverified audit store"],
    [{ ...base, policyVersion: "unknown" }, nonce, 4242, "policy mismatch"],
    [base, nonce, 99, "process identity mismatch"],
    [{ ...base, parentPid: 2021 }, nonce, 4242, "parent process identity mismatch"]
  ];
  const { directory, healthFile } = await fixture(base);
  try {
    for (const [payload, expectedNonce, expectedPid, label] of cases) {
      await writeFile(healthFile, JSON.stringify(payload), { mode: 0o600 });
      assert.equal(await isDmpGuardianHeartbeatHealthy({
        healthFile, nonce: expectedNonce, now, expectedPid, expectedParentPid: 2020,
        isProcessAlive: pid => pid === 4242
      }), false, label);
    }
    assert.equal(await isDmpGuardianHeartbeatHealthy({
      healthFile, nonce, now, expectedPid: 4242, expectedParentPid: 2020, isProcessAlive: () => false
    }), false, "dead Guardian process");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});


test("GUARDIAN runs in an independent child process and reviews evidence over private IPC", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "astrion-dmp-guardian-child-"));
  const healthFile = path.join(directory, "guardian-health.json");
  const workerPath = fileURLToPath(new URL("./dmp-guardian-test-worker.mjs", import.meta.url));
  const guardian = await startDmpGuardianProcess({ healthFile, nonce, workerPath, startupTimeoutMs: 5000 });
  try {
    assert.notEqual(guardian.pid, process.pid, "Guardian must be a distinct operating-system process");
    assert.equal(await guardian.isHealthy(), true);
    const receipt = await guardian.review({
      task: { taskId: "isolated-child-task" },
      evidence: { tests: [{ name: "isolated", status: "passed" }] },
      sprintId: "isolated-child-sprint"
    });
    assert.deepEqual(receipt, {
      taskId: "isolated-child-task",
      sprintId: "isolated-child-sprint",
      reviewedBy: "isolated-test-child"
    });
  } finally {
    await guardian.stop();
    await rm(directory, { recursive: true, force: true });
  }
  assert.equal(await guardian.isHealthy(), false, "stopped Guardian must no longer be healthy");
});

test("SENTRY detects an independently spawned Guardian child after it exits", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "astrion-dmp-guardian-exit-"));
  const healthFile = path.join(directory, "guardian-health.json");
  const workerPath = fileURLToPath(new URL("./dmp-guardian-test-worker.mjs", import.meta.url));
  const guardian = await startDmpGuardianProcess({ healthFile, nonce, workerPath, startupTimeoutMs: 5000 });
  try {
    process.kill(guardian.pid, "SIGKILL");
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(await guardian.isHealthy(), false);
    await assert.rejects(
      () => guardian.review({ task: { taskId: "dead-child" }, evidence: {}, sprintId: "dead-child-sprint" }),
      /unavailable/
    );
  } finally {
    await guardian.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

test("Guardian process startup refuses an absent supervisor nonce before spawning", async () => {
  await assert.rejects(
    () => startDmpGuardianProcess({ nonce: "not-a-supervisor-nonce" }),
    /supervisor-bound/
  );
});
