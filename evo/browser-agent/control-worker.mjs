import { spawn } from "node:child_process";
import { readFile, writeFile, unlink, readlink, open } from "node:fs/promises";
import path from "node:path";
import { isExpectedServerProcess } from "./process-identity.mjs";
import { setTimeout as sleep } from "node:timers/promises";

const APP = path.dirname(new URL(import.meta.url).pathname);
const SERVER = path.join(APP, "server.mjs");
const PIDFILE = "/tmp/astrion-evo.pid";
const LOGFILE = "/tmp/astrion-evo.log";
const WORKER_PIDFILE = "/tmp/astrion-evo-control-worker.pid";
const PORT = Number(process.env.ASTRION_BROWSER_PORT || 41739);
const BASE = String(process.env.ASTRION_SUPABASE_URL || "").replace(/\/$/, "");
const KEY = process.env.ASTRION_SUPABASE_BACKEND_KEY || process.env.ASTRION_SUPABASE_SERVICE_ROLE_KEY || "";

if (!BASE.startsWith("https://") || !KEY) {
  console.error("E.V.O. control bridge disabled: Supabase URL or service-role secret is missing.");
  process.exit(2);
}

await writeFile(WORKER_PIDFILE, String(process.pid), { mode: 0o600 });

async function request(pathname, body) {
  const headers = {
    apikey: KEY,
    "content-type": "application/json",
    accept: "application/json"
  };
  // New sb_secret keys are not JWTs and must not be sent as Bearer tokens.
  if (!KEY.startsWith("sb_secret_")) headers.authorization = "Bearer " + KEY;
  const response = await fetch(BASE + "/rest/v1/" + pathname, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("Supabase bridge request failed with HTTP " + response.status);
  return response.json();
}

async function health() {
  try {
    const response = await fetch("http://127.0.0.1:" + PORT + "/diagnostics", {
      signal: AbortSignal.timeout(2500)
    });
    if (!response.ok) return { online: false };
    const data = await response.json();
    return data.service === "ASTRION E.V.O. Browser Agent"
      ? { online: data.status === "online", diagnostics: data }
      : { online: false };
  } catch {
    return { online: false };
  }
}

async function start() {
  const current = await health();
  if (current.online) return { online: true, alreadyRunning: true, diagnostics: current.diagnostics };

  const childEnv = { ...process.env, ASTRION_BROWSER_REMOTE: "1", ASTRION_BROWSER_PORT: String(PORT) };
  delete childEnv.ASTRION_SUPABASE_BACKEND_KEY;
  delete childEnv.ASTRION_SUPABASE_SERVICE_ROLE_KEY;
  const logHandle = await open(LOGFILE, "a", 0o600);
  const child = spawn(process.execPath, [SERVER], {
    cwd: APP,
    detached: true,
    stdio: ["ignore", logHandle.fd, logHandle.fd],
    env: childEnv
  });
  try {
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
  } catch (error) {
    await logHandle.close();
    return { online: false, error: "Could not launch E.V.O.: " + String(error?.message || error).slice(0, 300) };
  }
  child.unref();
  await logHandle.close();
  await writeFile(PIDFILE, String(child.pid), { mode: 0o600 });

  for (let i = 0; i < 30; i++) {
    const state = await health();
    if (state.online) return { online: true, alreadyRunning: false, diagnostics: state.diagnostics };
    await sleep(1000);
  }
  return { online: false, error: "E.V.O. did not become healthy within 30 seconds. Inspect /tmp/astrion-evo.log inside the Codespace." };
}

async function stop() {
  let pid;
  try { pid = Number((await readFile(PIDFILE, "utf8")).trim()); } catch { pid = NaN; }
  if (!Number.isSafeInteger(pid) || pid <= 1) {
    const state = await health();
    return { stopped: !state.online, reason: "No verified E.V.O. PID file was available; no process was signalled." };
  }

  let cmdline = "";
  let cwd = "";
  let environment = "";
  try { cmdline = await readFile("/proc/" + pid + "/cmdline", "utf8"); } catch {}
  try { cwd = await readlink("/proc/" + pid + "/cwd"); } catch {}
  try { environment = await readFile("/proc/" + pid + "/environ", "utf8"); } catch {}
  if (!isExpectedServerProcess({ cmdline, cwd, environment, app: APP, server: SERVER, port: PORT })) {
    return { stopped: false, reason: "Recorded PID could not be verified as the E.V.O. server in its expected workspace and port; no process was signalled." };
  }

  try { process.kill(pid, "SIGTERM"); } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
  for (let i = 0; i < 10; i++) {
    try { process.kill(pid, 0); } catch { await unlink(PIDFILE).catch(() => {}); return { stopped: true }; }
    await sleep(500);
  }
  return { stopped: false, reason: "E.V.O. did not exit after SIGTERM; no force-kill was attempted." };
}

async function execute(row) {
  if (!row || typeof row !== "object" || !["start", "status", "stop"].includes(row.command)) {
    throw new Error("Unsupported remote command.");
  }
  if (row.payload && Object.keys(row.payload).length !== 0) {
    throw new Error("This command does not accept arguments.");
  }
  if (row.command === "start") return start();
  if (row.command === "stop") return stop();
  return { ...(await health()), worker: "online", allowedCommands: ["start", "status", "stop"] };
}

console.log("ASTRION E.V.O. remote control worker is polling Supabase.");
let shuttingDown = false;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => { shuttingDown = true; });
}

try {
  while (!shuttingDown) {
    try {
      const claimed = await request("rpc/evo_claim_command", {});
      const row = Array.isArray(claimed) ? claimed[0] : claimed;
      if (!row) {
        await sleep(2000);
        continue;
      }
      try {
        const result = await execute(row);
        await request("rpc/evo_complete_command", { p_id: row.id, p_result: result, p_error: null });
      } catch (error) {
        const message = String(error?.message || error).slice(0, 500);
        await request("rpc/evo_complete_command", { p_id: row.id, p_result: null, p_error: message });
      }
    } catch (error) {
      console.error("E.V.O. control poll failed:", String(error?.message || error).slice(0, 200));
      await sleep(5000);
    }
  }
} finally {
  await unlink(WORKER_PIDFILE).catch(() => {});
}
