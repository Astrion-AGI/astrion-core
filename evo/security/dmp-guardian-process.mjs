import { spawn } from "node:child_process";
import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { DMP_GUARDIAN_POLICY } from "./dmp-guardian.mjs";

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), "dmp-guardian-worker.mjs");
const DEFAULT_HEALTH_FILE = "/tmp/astrion-evo-dmp-guardian-health.json";
const MAX_HEARTBEAT_AGE_MS = 30_000;
const REQUEST_TIMEOUT_MS = 20_000;

function processIsAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error?.code === "EPERM"; }
}

export async function isDmpGuardianHeartbeatHealthy({
  healthFile = DEFAULT_HEALTH_FILE,
  nonce,
  now = Date.now(),
  maxAgeMs = MAX_HEARTBEAT_AGE_MS,
  expectedPid = null,
  expectedParentPid = null,
  isProcessAlive = processIsAlive
} = {}) {
  if (typeof healthFile !== "string" || !healthFile.trim() ||
      typeof nonce !== "string" || !/^[a-f0-9]{48}$/i.test(nonce) ||
      !Number.isFinite(now) || !Number.isFinite(maxAgeMs) || maxAgeMs < 1 ||
      (expectedPid !== null && (!Number.isInteger(expectedPid) || expectedPid < 1)) ||
      (expectedParentPid !== null && (!Number.isInteger(expectedParentPid) || expectedParentPid < 1)) ||
      typeof isProcessAlive !== "function") return false;
  let heartbeat;
  try { heartbeat = JSON.parse(await readFile(healthFile, "utf8")); }
  catch { return false; }
  if (!heartbeat || heartbeat.role !== "dmp-guardian" ||
      heartbeat.nonce !== nonce ||
      !Number.isInteger(heartbeat.pid) || heartbeat.pid < 1 ||
      !Number.isInteger(heartbeat.parentPid) || heartbeat.parentPid < 1 ||
      (expectedPid !== null && heartbeat.pid !== expectedPid) ||
      (expectedParentPid !== null && heartbeat.parentPid !== expectedParentPid) ||
      !Number.isFinite(heartbeat.heartbeatAt) || heartbeat.heartbeatAt > now ||
      now - heartbeat.heartbeatAt > maxAgeMs ||
      heartbeat.policyVersion !== DMP_GUARDIAN_POLICY.version ||
      heartbeat.auditStoreVerified !== true) return false;
  try { return isProcessAlive(heartbeat.pid) === true; }
  catch { return false; }
}

export async function startDmpGuardianProcess({
  healthFile = DEFAULT_HEALTH_FILE,
  nonce = process.env.ASTRION_DMP_GUARDIAN_NONCE,
  startupTimeoutMs = 15_000,
  requestTimeoutMs = REQUEST_TIMEOUT_MS,
  workerPath = WORKER
} = {}) {
  if (typeof nonce !== "string" || !/^[a-f0-9]{48}$/i.test(nonce)) {
    throw new Error("DMP GUARDIAN requires a supervisor-bound 192-bit process nonce.");
  }
  if (typeof healthFile !== "string" || !healthFile.trim() ||
      !Number.isInteger(startupTimeoutMs) || startupTimeoutMs < 1000 || startupTimeoutMs > 60_000 ||
      !Number.isInteger(requestTimeoutMs) || requestTimeoutMs < 1000 || requestTimeoutMs > 60_000 ||
      typeof workerPath !== "string" || path.dirname(path.resolve(workerPath)) !== path.dirname(WORKER) ||
      !path.basename(workerPath).startsWith("dmp-guardian-") || !path.basename(workerPath).endsWith(".mjs")) {
    throw new Error("DMP GUARDIAN process limits are invalid.");
  }

  const child = spawn(process.execPath, [path.resolve(workerPath)], {
    cwd: path.dirname(WORKER),
    env: {
      ...process.env,
      ASTRION_DMP_GUARDIAN_HEALTH_FILE: healthFile,
      ASTRION_DMP_GUARDIAN_NONCE: nonce,
      ASTRION_DMP_GUARDIAN_PARENT_PID: String(process.pid)
    },
    stdio: ["ignore", "ignore", "inherit", "ipc"]
  });
  const pending = new Map();
  let readyResolve;
  let readyReject;
  let readySettled = false;
  let stopped = false;
  const ready = new Promise((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });

  function rejectPending(error) {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    pending.clear();
  }

  child.on("message", message => {
    if (!message || typeof message !== "object") return;
    if (message.type === "ready") {
      if (message.pid !== child.pid || message.policyVersion !== DMP_GUARDIAN_POLICY.version) {
        const error = new Error("DMP GUARDIAN child identity or policy handshake did not match.");
        if (!readySettled) { readySettled = true; readyReject(error); }
        return;
      }
      if (!readySettled) { readySettled = true; readyResolve(message); }
      return;
    }
    if (message.type === "startup_error") {
      const error = new Error(String(message.error || "DMP GUARDIAN child failed to initialize.").slice(0, 500));
      if (!readySettled) { readySettled = true; readyReject(error); }
      return;
    }
    if (message.type === "review_result" && typeof message.id === "string") {
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      clearTimeout(request.timer);
      if (message.ok === true && message.receipt && typeof message.receipt === "object") request.resolve(message.receipt);
      else request.reject(new Error(String(message.error || "Independent GUARDIAN review failed.").slice(0, 500)));
    }
  });
  child.once("error", error => {
    if (!readySettled) { readySettled = true; readyReject(error); }
    rejectPending(new Error("DMP GUARDIAN process failed: " + String(error?.message || error).slice(0, 300)));
  });
  child.once("exit", (code, signal) => {
    stopped = true;
    const error = new Error("DMP GUARDIAN process exited (" + String(code) + "/" + String(signal) + ").");
    if (!readySettled) { readySettled = true; readyReject(error); }
    rejectPending(error);
  });

  let startupTimer;
  try {
    await Promise.race([
      ready,
      new Promise((_, reject) => {
        startupTimer = setTimeout(() => reject(new Error("DMP GUARDIAN startup timed out.")), startupTimeoutMs);
      })
    ]);
    clearTimeout(startupTimer);
    const healthy = await isDmpGuardianHeartbeatHealthy({ healthFile, nonce, expectedPid: child.pid, expectedParentPid: process.pid });
    if (!healthy) throw new Error("DMP GUARDIAN did not publish an independently verifiable heartbeat.");
  } catch (error) {
    clearTimeout(startupTimer);
    child.kill("SIGTERM");
    await unlink(healthFile).catch(() => {});
    throw error;
  }

  async function review({ task, evidence, sprintId } = {}) {
    if (stopped || !await isDmpGuardianHeartbeatHealthy({ healthFile, nonce, expectedPid: child.pid, expectedParentPid: process.pid })) {
      throw new Error("Independent DMP GUARDIAN is unavailable; completion is blocked.");
    }
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("Independent DMP GUARDIAN review timed out."));
      }, requestTimeoutMs);
      pending.set(id, { resolve, reject, timer });
      child.send({ type: "review", id, task, evidence, sprintId }, error => {
        if (!error) return;
        const request = pending.get(id);
        if (!request) return;
        pending.delete(id);
        clearTimeout(request.timer);
        request.reject(new Error("Could not send evidence to independent DMP GUARDIAN."));
      });
    });
  }

  async function stop() {
    if (stopped) {
      await unlink(healthFile).catch(() => {});
      return;
    }
    const exited = new Promise(resolve => child.once("exit", resolve));
    child.kill("SIGTERM");
    let stopTimer;
    await Promise.race([
      exited,
      new Promise(resolve => { stopTimer = setTimeout(resolve, 3000); })
    ]);
    clearTimeout(stopTimer);
    if (!stopped) child.kill("SIGKILL");
    await unlink(healthFile).catch(() => {});
    stopped = true;
  }

  return Object.freeze({
    pid: child.pid,
    nonce,
    review,
    isHealthy: () => !stopped && isDmpGuardianHeartbeatHealthy({ healthFile, nonce, expectedPid: child.pid, expectedParentPid: process.pid }),
    stop
  });
}
