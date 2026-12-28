import { spawn } from "node:child_process";
import { readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { evaluateRestartDirective, evaluateSentrySnapshot } from "../security/agent-sentry.mjs";

const APP = path.dirname(new URL(import.meta.url).pathname);
const WORKER = path.join(APP, "control-worker.mjs");
const PIDFILE = "/tmp/astrion-evo-control-supervisor.pid";
const WORKER_PIDFILE = "/tmp/astrion-evo-control-worker.pid";
const HEALTHFILE = "/tmp/astrion-evo-control-worker-health.json";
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

function runWorker() {
  return new Promise(async (resolve) => {
    child = spawn(process.execPath, [WORKER], {
      cwd: APP,
      env: process.env,
      stdio: "inherit"
    });
    let launchError = null;
    child.once("error", (error) => {
      launchError = error;
      console.error("E.V.O. worker launch failed:", String(error?.message || error).slice(0, 200));
    });
    const exited = new Promise((done) => child.once("exit", (code, signal) => done({ code, signal })));
    while (!stopping) {
      let timer;
      const pulse = new Promise((done) => {
        timer = setTimeout(() => done(null), SENTRY_POLL_MS);
        timer.unref?.();
      });
      const result = await Promise.race([exited, pulse]);
      clearTimeout(timer);
      if (result) {
        resolve(launchError ? { code: null, signal: null } : result);
        return;
      }
      let telemetry = null;
      try {
        telemetry = JSON.parse(await readFile(HEALTHFILE, "utf8"));
      } catch { /* Missing or malformed heartbeat is treated as unverified telemetry. */ }
      const now = Date.now();
      const report = evaluateSentrySnapshot({
        workers: [{
          id: typeof telemetry?.workerId === "string" ? telemetry.workerId : "evo-hosted-control",
          heartbeatAt: Number.isFinite(telemetry?.heartbeatAt) ? telemetry.heartbeatAt : 0,
          consecutiveRestarts,
          cycleStartedAt: Number.isFinite(telemetry?.cycleStartedAt) ? telemetry.cycleStartedAt : now,
          activeLeases: Number.isInteger(telemetry?.activeLeases) ? telemetry.activeLeases : 0,
          maxLeaseMs: Number.isFinite(telemetry?.maxLeaseMs) ? telemetry.maxLeaseMs : 120_000
        }],
        persistentStoreVerified: telemetry?.persistentStoreVerified === true,
        guardianAvailable: telemetry?.guardianAvailable === true,
        ownerApprovalPending: telemetry?.ownerApprovalPending === true
      }, {
        now,
        heartbeatGraceMs: 90_000,
        maxCycleMs: 300_000,
        maxConsecutiveRestarts: 5,
        maxActiveLeases: 1
      });
      if (report.status === "blocked") {
        console.error("ASTRION SENTRY blocked the worker cycle:", report.findings.map(item => item.code).join(", "));
        if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
        resolve(await exited);
        return;
      }
      if (report.status === "degraded") {
        console.warn("ASTRION SENTRY reports degraded worker health:", report.findings.map(item => item.code).join(", "));
      }
    }
    if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    resolve(await exited);
  });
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
  const recorded = await readFile(PIDFILE, "utf8").catch(() => "");
  if (recorded.trim() === String(process.pid)) await unlink(PIDFILE).catch(() => {});
}
