import { spawn } from "node:child_process";
import { readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import { isDmpGuardianHeartbeatHealthy } from "../security/dmp-guardian-process.mjs";
import { evaluateRestartDirective } from "../security/agent-sentry.mjs";
import { evaluateWorkerHealth } from "../security/sentry-worker-health.mjs";

const APP = path.dirname(new URL(import.meta.url).pathname);
const WORKER = path.join(APP, "control-worker.mjs");
const PIDFILE = "/tmp/astrion-evo-control-supervisor.pid";
const WORKER_PIDFILE = "/tmp/astrion-evo-control-worker.pid";
const HEALTHFILE = "/tmp/astrion-evo-control-worker-health.json";
const GUARDIAN_HEALTHFILE = "/tmp/astrion-evo-dmp-guardian-health.json";
const SENTRY_POLL_MS = 15_000;
let stopping = false;
let child = null;

await writeFile(PIDFILE, String(process.pid), { mode: 0o600 });

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stopping = true;
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
    }
  });
}

async function runWorker() {
  const guardianNonce = randomBytes(24).toString("hex");
  child = spawn(process.execPath, [WORKER], {
    cwd: APP,
    env: { ...process.env, ASTRION_DMP_GUARDIAN_NONCE: guardianNonce },
    stdio: "inherit"
  });
  const exited = new Promise((resolve) => {
    child.once("error", (error) => {
      console.error("E.V.O. worker launch failed:", String(error?.message || error).slice(0, 200));
      resolve({ code: null, signal: null });
    });
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  while (!stopping) {
    let timer;
    const pulse = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), SENTRY_POLL_MS);
      timer.unref?.();
    });
    const result = await Promise.race([exited, pulse]);
    clearTimeout(timer);
    if (result) return result;

    let telemetry = null;
    try {
      telemetry = JSON.parse(await readFile(HEALTHFILE, "utf8"));
    } catch { /* Missing or malformed heartbeat is treated as unverified telemetry. */ }
    const now = Date.now();
    const guardianAvailable = await isDmpGuardianHeartbeatHealthy({
      healthFile: GUARDIAN_HEALTHFILE,
      nonce: guardianNonce,
      now,
      maxAgeMs: 30_000,
      expectedParentPid: child?.pid ?? null
    });
    if (telemetry && typeof telemetry === "object") telemetry.guardianAvailable = guardianAvailable;
    const report = evaluateWorkerHealth(telemetry, {
      now,
      consecutiveRestarts: consecutiveFailures,
      heartbeatGraceMs: 90_000,
      maxCycleMs: 300_000,
      maxConsecutiveRestarts: 5,
      maxActiveLeases: 1
    })
    if (report.status === "blocked") {
      console.error("ASTRION SENTRY blocked the worker cycle:", report.findings.map(item => item.code).join(", "));
      if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      return await exited;
    }
    if (report.status === "degraded") {
      console.warn("ASTRION SENTRY reports degraded worker health:", report.findings.map(item => item.code).join(", "));
    }
  }
  if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
  return await exited;
}

let consecutiveFailures = 0;
try {
  while (!stopping) {
    const result = await runWorker();
    child = null;
    await unlink(WORKER_PIDFILE).catch(() => {});
    if (stopping) break;
    if (result.code === 0) consecutiveFailures = 0;
    else consecutiveFailures++;
    const directive = evaluateRestartDirective({ exitCode: result.code, consecutiveFailures });
    if (directive.action === "stop") {
      console.error("E.V.O. SENTRY stopped the supervisor:", directive.reason);
      break;
    }
    console.error("E.V.O. worker cycle ended; SENTRY permits restart after", directive.delayMs, "ms.");
    await sleep(directive.delayMs);
  }
} finally {
  await unlink(WORKER_PIDFILE).catch(() => {});
  await unlink(HEALTHFILE).catch(() => {});
  await unlink(GUARDIAN_HEALTHFILE).catch(() => {});
  const recorded = await readFile(PIDFILE, "utf8").catch(() => "");
  if (recorded.trim() === String(process.pid)) await unlink(PIDFILE).catch(() => {});
}
