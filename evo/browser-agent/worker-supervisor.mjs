import { spawn } from "node:child_process";
import { readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const APP = path.dirname(new URL(import.meta.url).pathname);
const WORKER = path.join(APP, "control-worker.mjs");
const PIDFILE = "/tmp/astrion-evo-control-supervisor.pid";
const WORKER_PIDFILE = "/tmp/astrion-evo-control-worker.pid";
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
  return new Promise((resolve) => {
    child = spawn(process.execPath, [WORKER], {
      cwd: APP,
      env: process.env,
      stdio: "inherit"
    });
    child.once("error", (error) => {
      console.error("E.V.O. worker launch failed:", String(error?.message || error).slice(0, 200));
      resolve({ code: null, signal: null });
    });
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
}

let restartDelayMs = 5000;
try {
  while (!stopping) {
    const result = await runWorker();
    child = null;
    await unlink(WORKER_PIDFILE).catch(() => {});
    if (stopping) break;
    if (result.code === 2) {
      console.error("E.V.O. worker exited because required configuration is missing; supervisor will stop.");
      break;
    }
    console.error("E.V.O. worker exited; restarting after", restartDelayMs, "ms.");
    await sleep(restartDelayMs);
    restartDelayMs = Math.min(30_000, restartDelayMs * 2);
  }
} finally {
  await unlink(WORKER_PIDFILE).catch(() => {});
  const recorded = await readFile(PIDFILE, "utf8").catch(() => "");
  if (recorded.trim() === String(process.pid)) await unlink(PIDFILE).catch(() => {});
}
