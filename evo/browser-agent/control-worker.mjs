import { spawn, execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes, createHash } from "node:crypto";
import { readFile, writeFile, unlink, readlink, open } from "node:fs/promises";
import path from "node:path";
import { isExpectedServerProcess } from "./process-identity.mjs";
import { validateControlCommand, createBrowserApiRequest, CONTROL_COMMANDS, isRetryableControlFailure } from "./control-protocol.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import { getWorkspaceStatus, readWorkspaceFile, createWorkspaceTask, applyWorkspaceTaskChanges, runWorkspaceTests, removeWorkspaceTask } from "../code-agent/workspace-agent.mjs";
import { executeApprovedEngineeringTask } from "../code-agent/hosted-engineering-executor.mjs";
import { publishEngineeringPullRequest } from "../code-agent/github-pr-publisher.mjs";
import { validateCodeReadPaths } from "../code-agent/write-policy.mjs";
import { createAutonomyMission, evaluateAutonomyAction } from "../code-agent/autonomy-kernel.mjs";
import { generateCodeTask, repairCodeTask } from "../code-agent/autonomous-agent.mjs";
import { createEngineeringTask, transitionEngineeringTask, attachEngineeringPlan, attachEngineeringProposal, recordEngineeringApproval, consumeEngineeringApproval, recordPullRequestApproval, consumePullRequestApproval, attachPublishedPullRequest } from "../code-agent/engineering-orchestrator.mjs";
import { EngineeringTaskStore } from "../code-agent/engineering-store.mjs";
import { getWorkerRuntimeMs, shouldStopBeforeClaim, getWorkerClaimRpc } from "./worker-runtime.mjs";
import { normalizeSupabaseRestBase } from "./supabase-url.mjs";
import { createCodespacesCommandHandler } from "./codespaces-command.mjs";

const APP = path.dirname(new URL(import.meta.url).pathname);
const REPOSITORY_ROOT = path.resolve(APP, "../..");
const execFile = promisify(execFileCallback);
const SERVER = path.join(APP, "server.mjs");
const PIDFILE = "/tmp/astrion-evo.pid";
const LOGFILE = "/tmp/astrion-evo.log";
const TOKENFILE = "/tmp/astrion-evo-api-token";
const WORKER_PIDFILE = "/tmp/astrion-evo-control-worker.pid";
const PORT = Number(process.env.ASTRION_BROWSER_PORT || 41739);
const BASE = normalizeSupabaseRestBase(process.env.ASTRION_SUPABASE_URL);
const KEY = process.env.ASTRION_SUPABASE_BACKEND_KEY || process.env.ASTRION_SUPABASE_SERVICE_ROLE_KEY || "";
const MAX_RUNTIME_MS = getWorkerRuntimeMs(process.env.ASTRION_WORKER_MAX_RUNTIME_MS);
const CLAIM_RPC = getWorkerClaimRpc(process.env.ASTRION_WORKER_KIND || "codespace");
const WORKER_ID = "hosted-controller-" + process.pid;
const POLL_INTERVAL_MS = 2000;
if (!BASE.startsWith("https://") || !KEY) {
  console.error("E.V.O. control bridge disabled: Supabase URL or service-role secret is missing.");
  process.exit(2);
}

const engineeringTaskStore = new EngineeringTaskStore({ supabaseUrl: BASE, serviceKey: KEY });
const handleCodespacesCommand = createCodespacesCommandHandler();

await writeFile(WORKER_PIDFILE, String(process.pid), { mode: 0o600 });

async function request(pathname, body) {
  const headers = {
    apikey: KEY,
    "content-type": "application/json",
    accept: "application/json"
  };
  if (!KEY.startsWith("sb_secret_")) headers.authorization = "Bearer " + KEY;
  const response = await fetch(BASE + "/rest/v1/" + pathname, {
    method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    // PostgREST includes a structured error body (for example PGRST202 when
    // an RPC is missing from the schema cache). Keep a short, sanitized
    // excerpt so hosted logs distinguish routing, schema-cache, and auth errors.
    const detail = (await response.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 500);
    const error = new Error("Supabase bridge request failed with HTTP " + response.status + (detail ? ": " + detail : ""));
    error.statusCode = response.status;
    throw error;
  }
  return response.json();
}

function assertZeroCostModelPermission(action, state) {
  const mission = createAutonomyMission({
    missionId: "evo-provider-gate-001",
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    objective: "Enforce zero-cost provider policy for autonomous engineering."
  });
  const decision = evaluateAutonomyAction({
    action,
    mission,
    task: { taskId: "task-provider-gate-001", state, requestedBy: "evo-hosted-worker" },
    provider: process.env.ASTRION_EVO_PROVIDER || null,
    freeProviderConfirmed: process.env.ASTRION_EVO_FREE_PROVIDER_CONFIRMED === "true",
    estimatedCostUsd: 0
  });
  if (decision.decision !== "allow") {
    throw new Error("E.V.O. model call blocked by zero-cost policy: " + decision.reason + ".");
  }
}

async function readEngineeringTaskSnapshots(payload, requestedBy) {
  if (!requestedBy) throw new Error("An authenticated owner is required to read engineering task source.");
  const stored = await engineeringTaskStore.get(payload.taskId);
  if (!stored || stored.requested_by !== requestedBy) throw new Error("Engineering task was not found for this owner.");
  const task = stored.snapshot;
  if (task.repository !== "Astrion-AGI/astrion-core") throw new Error("Hosted engineering source reads are restricted to the ASTRION repository.");
  if (!["inspecting", "planning", "repairing"].includes(task.state)) {
    throw new Error("Source snapshots are available only while an engineering task is being inspected, planned or repaired.");
  }
  const paths = validateCodeReadPaths(payload.paths);
  if (typeof task.baseSha !== "string" || !/^[a-f0-9]{40}$/i.test(task.baseSha)) {
    throw new Error("The engineering task has no pinned base commit.");
  }
  const currentBaseSha = await resolveHostedBaseSha(task.baseRef);
  if (currentBaseSha !== task.baseSha) {
    const blocked = transitionEngineeringTask(task, {
      to: "blocked",
      actor: "evo-hosted-worker",
      message: "The task base ref moved after registration; a fresh task is required before generating or repairing a proposal."
    });
    await engineeringTaskStore.save(blocked, stored.revision);
    throw new Error("The task base ref has moved since registration. Refresh the saved task and create a fresh task.");
  }
  const files = [];
  for (const filePath of paths) {
    const result = await execFile("git", ["show", task.baseSha + ":" + filePath], {
      cwd: REPOSITORY_ROOT, timeout: 10_000, maxBuffer: 250_000, encoding: "utf8", windowsHide: true
    });
    const content = String(result.stdout || "");
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > 200_000) throw new Error("Source file exceeds the 200 KB read limit: " + filePath);
    const sha = createHash("sha1")
      .update("blob " + bytes + "\0")
      .update(content)
      .digest("hex");
    files.push({ path: filePath, content, sha });
  }
  return { taskId: task.taskId, baseRef: task.baseRef, baseSha: task.baseSha, files };
}

async function resolveHostedBaseSha(baseRef) {
  if (typeof baseRef !== "string" || !/^[A-Za-z0-9._/-]+$/.test(baseRef) ||
      baseRef.includes("..") || baseRef.startsWith("-")) {
    throw new Error("Engineering task base ref is unsafe.");
  }
  const remoteRef = "refs/remotes/origin/" + baseRef;
  const refspec = "refs/heads/" + baseRef + ":" + remoteRef;
  await execFile("git", ["fetch", "--no-tags", "origin", refspec], {
    cwd: REPOSITORY_ROOT, timeout: 45_000, maxBuffer: 2_000_000, encoding: "utf8", windowsHide: true
  });
  const resolved = await execFile("git", ["rev-parse", "--verify", remoteRef], {
    cwd: REPOSITORY_ROOT, timeout: 10_000, maxBuffer: 100_000, encoding: "utf8", windowsHide: true
  });
  const sha = String(resolved.stdout || "").trim();
  if (!/^[a-f0-9]{40}$/i.test(sha)) throw new Error("Hosted runner could not resolve an exact base commit.");
  return sha;
}

function startCommandLeaseHeartbeat(row) {
  let stopped = false;
  let pending = false;
  const timer = setInterval(async () => {
    if (stopped || pending) return;
    pending = true;
    try {
      const extended = await request("rpc/evo_heartbeat_command", { p_id: row.id });
      if (extended !== true) {
        console.error("E.V.O. command lease heartbeat was refused; task-store revisions remain the final duplicate-work guard.");
      }
    } catch (error) {
      console.error("E.V.O. command lease heartbeat failed:", String(error?.message || error).slice(0, 200));
    } finally {
      pending = false;
    }
  }, 30_000);
  timer.unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

function startEngineeringTaskHeartbeat(taskId) {
  let stopped = false;
  let pending = false;
  const timer = setInterval(async () => {
    if (stopped || pending) return;
    pending = true;
    try {
      const extended = await engineeringTaskStore.heartbeat(taskId, WORKER_ID);
      if (extended !== true) console.error("E.V.O. engineering task lease heartbeat was refused.");
    } catch (error) {
      console.error("E.V.O. engineering task heartbeat failed:", String(error?.message || error).slice(0, 200));
    } finally {
      pending = false;
    }
  }, 30_000);
  timer.unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

async function processOneLeasedEngineeringTask() {
  const claim = await engineeringTaskStore.claimNext(WORKER_ID);
  if (!claim) return false;
  const taskId = claim.task_id;
  const stored = { snapshot: claim.snapshot, revision: claim.revision };
  if (typeof taskId !== "string" || stored.snapshot?.taskId !== taskId ||
      claim.lease_owner !== WORKER_ID || stored.snapshot.revision !== stored.revision) {
    throw new Error("Hosted engineering task lease returned an inconsistent snapshot.");
  }
  if (stored.snapshot.repository !== "Astrion-AGI/astrion-core" ||
      typeof stored.snapshot.baseSha !== "string" || !/^[a-f0-9]{40}$/i.test(stored.snapshot.baseSha)) {
    const blocked = transitionEngineeringTask(stored.snapshot, {
      to: "blocked", actor: "evo-hosted-worker",
      message: "Hosted execution requires the ASTRION repository and an exact pinned base commit."
    });
    await engineeringTaskStore.save(blocked, stored.revision);
    await engineeringTaskStore.release(taskId, WORKER_ID);
    return true;
  }

  const stopHeartbeat = startEngineeringTaskHeartbeat(taskId);
  try {
    let baseSha = stored.snapshot.result?.hostedExecution?.baseSha || "";
    if (stored.snapshot.state === "executing") {
      try { baseSha = await resolveHostedBaseSha(stored.snapshot.baseRef); }
      catch (error) {
        console.error("E.V.O. hosted task base ref could not be fetched:", String(error?.message || error).slice(0, 200));
      }
    }
    const execution = await executeApprovedEngineeringTask({
      stored,
      store: engineeringTaskStore,
      workspace: { createWorkspaceTask, removeWorkspaceTask },
      runTests: runWorkspaceTests,
      baseSha,
      nonceFactory: () => randomBytes(16).toString("hex")
    });
    console.log("E.V.O. hosted engineering task:", taskId, execution.status);
  } finally {
    stopHeartbeat();
    const released = await engineeringTaskStore.release(taskId, WORKER_ID);
    if (released !== true) console.error("E.V.O. engineering task lease release was refused:", taskId);
  }
  return true;
}

async function api(pathname, method = "GET", payload) {
  const token = (await readFile(TOKENFILE, "utf8")).trim();
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("E.V.O. internal API token is missing or invalid.");
  const headers = { authorization: "Bearer " + token, accept: "application/json" };
  const options = { method, headers, signal: AbortSignal.timeout(40000) };
  if (payload !== undefined) {
    headers["content-type"] = "application/json";
    options.body = JSON.stringify(payload);
  }
  const response = await fetch("http://127.0.0.1:" + PORT + pathname, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(String(data.error || ("E.V.O. API failed with HTTP " + response.status)).slice(0, 500));
    error.statusCode = response.status;
    throw error;
  }
  return data;
}

async function health() {
  try {
    const token = (await readFile(TOKENFILE, "utf8")).trim();
    const response = await fetch("http://127.0.0.1:" + PORT + "/diagnostics", { headers: { authorization: "Bearer " + token }, signal: AbortSignal.timeout(2500) });
    if (!response.ok) return { online: false };
    const data = await response.json();
    return data.service === "ASTRION E.V.O. Browser Agent"
      ? { online: data.status === "online", diagnostics: data }
      : { online: false };
  } catch { return { online: false }; }
}

async function waitForApiToken() {
  for (let i = 0; i < 30; i++) {
    try {
      const token = (await readFile(TOKENFILE, "utf8")).trim();
      if (/^[a-f0-9]{64}$/.test(token)) return true;
    } catch {}
    await sleep(500);
  }
  return false;
}

async function start() {
  const current = await health();
  if (current.online && await waitForApiToken()) {
    return { online: true, alreadyRunning: true, diagnostics: current.diagnostics };
  }
  const childEnv = { ...process.env, ASTRION_BROWSER_REMOTE: "1", ASTRION_BROWSER_PORT: String(PORT) };
  delete childEnv.ASTRION_SUPABASE_BACKEND_KEY;
  delete childEnv.ASTRION_SUPABASE_SERVICE_ROLE_KEY;
  const logHandle = await open(LOGFILE, "a", 0o600);
  const child = spawn(process.execPath, [SERVER], {
    cwd: APP, detached: true, stdio: ["ignore", logHandle.fd, logHandle.fd], env: childEnv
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
    if (state.online && await waitForApiToken()) {
      return { online: true, alreadyRunning: false, diagnostics: state.diagnostics };
    }
    await sleep(1000);
  }
  return { online: false, error: "E.V.O. did not become healthy with its private API token within 30 seconds." };
}

async function stop() {
  let pid;
  try { pid = Number((await readFile(PIDFILE, "utf8")).trim()); } catch { pid = NaN; }
  if (!Number.isSafeInteger(pid) || pid <= 1) {
    const state = await health();
    return { stopped: !state.online, reason: "No verified E.V.O. PID file was available; no process was signalled." };
  }
  let cmdline = "", cwd = "", environment = "";
  try { cmdline = await readFile("/proc/" + pid + "/cmdline", "utf8"); } catch {}
  try { cwd = await readlink("/proc/" + pid + "/cwd"); } catch {}
  try { environment = await readFile("/proc/" + pid + "/environ", "utf8"); } catch {}
  if (!isExpectedServerProcess({ cmdline, cwd, environment, app: APP, server: SERVER, port: PORT })) {
    return { stopped: false, reason: "Recorded PID could not be verified as the E.V.O. server; no process was signalled." };
  }
  try { process.kill(pid, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") throw error; }
  for (let i = 0; i < 10; i++) {
    try { process.kill(pid, 0); } catch {
      await unlink(PIDFILE).catch(() => {});
      await unlink(TOKENFILE).catch(() => {});
      return { stopped: true };
    }
    await sleep(500);
  }
  return { stopped: false, reason: "E.V.O. did not exit after SIGTERM; no force-kill was attempted." };
}

async function execute(row) {
  const payload = validateControlCommand(row);
  const codespacesResult = await handleCodespacesCommand(row.command, row.requested_by);
  if (codespacesResult !== null) return codespacesResult;
  if (row.command === "start") return start();
  if (row.command === "stop") return stop();
  if (row.command === "status") return { ...(await health()), worker: "online",
    allowedCommands: CONTROL_COMMANDS };
  if (row.command === "browser_health") {
    const state = await health();
    return { ...state, worker: "codespace", checkedAt: new Date().toISOString() };
  }
  const request = createBrowserApiRequest(row.command, payload);
  if (request?.workspace === "status") return getWorkspaceStatus(payload.taskId);
  if (request?.workspace === "read") return readWorkspaceFile({ taskId: payload.taskId, filePath: payload.path });
  if (request?.workspace === "apply") return payload.approval?.existingTask === true
    ? applyWorkspaceTaskChanges({ ...payload, requestedBy: row.requested_by })
    : createWorkspaceTask({ ...payload, requestedBy: row.requested_by });
  if (request?.workspace === "test") return runWorkspaceTests(payload);
  if (request?.workspace === "engineering-task-create") {
    if (!row.requested_by) throw new Error("An authenticated owner is required to create an engineering task.");
    const allowedRepository = (process.env.ASTRION_GITHUB_OWNER || "Astrion-AGI") + "/" + (process.env.ASTRION_GITHUB_REPO || "astrion-core");
    if (payload.repository !== allowedRepository) throw new Error("Engineering tasks are restricted to the configured ASTRION repository.");
    if (payload.repository !== "Astrion-AGI/astrion-core") throw new Error("Hosted engineering tasks are restricted to Astrion-AGI/astrion-core.");
    const baseSha = await resolveHostedBaseSha(payload.baseRef);
    const task = createEngineeringTask({ ...payload, baseSha, requestedBy: row.requested_by });
    const stored = await engineeringTaskStore.create(task);
    return { task: stored?.snapshot || task, revision: stored?.revision ?? task.revision };
  }
  if (request?.workspace === "engineering-task-transition") {
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    const next = transitionEngineeringTask(stored.snapshot, { to: payload.to, actor: "evo-worker", message: payload.message, evidence: payload.evidence ?? null });
    const saved = await engineeringTaskStore.save(next, stored.revision);
    return { task: saved?.snapshot || next, revision: saved?.revision ?? next.revision };
  }
  if (request?.workspace === "engineering-task-attach") {
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    let next = attachEngineeringPlan(stored.snapshot, payload.plan, { actor: "evo-worker" });
    let saved = await engineeringTaskStore.save(next, stored.revision);
    next = attachEngineeringProposal(saved?.snapshot || next, payload.proposal, { actor: "evo-worker", repairAttempt: payload.repairAttempt ?? 0 });
    saved = await engineeringTaskStore.save(next, saved?.revision ?? next.revision - 1);
    next = transitionEngineeringTask(saved?.snapshot || next, { to: "awaiting_approval", actor: "evo-worker", message: "Validated plan and exact code proposal are ready for owner approval." });
    saved = await engineeringTaskStore.save(next, saved?.revision ?? next.revision - 1);
    return { task: saved?.snapshot || next, revision: saved?.revision ?? next.revision };
  }
  if (request?.workspace === "engineering-task-approve") {
    if (process.env.ASTRION_EVO_HOSTED_ENGINEERING_ENABLED !== "true") {
      throw new Error("Hosted engineering execution is not enabled. No approval was consumed; activation requires the database lease migration and explicit owner approval.");
    }
    if (!row.requested_by) throw new Error("An authenticated owner is required to approve engineering work.");
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    let next = recordEngineeringApproval(stored.snapshot, {
      approvedBy: row.requested_by, taskHash: payload.taskHash, expiresAt: Date.now() + 5 * 60_000
    });
    let saved = await engineeringTaskStore.save(next, stored.revision);
    next = consumeEngineeringApproval(saved?.snapshot || next, { approvedBy: row.requested_by, taskHash: payload.taskHash });
    next = transitionEngineeringTask(next, { to: "executing", actor: row.requested_by, message: "Owner approved the exact code proposal; durable hosted execution is queued." });
    saved = await engineeringTaskStore.save(next, saved?.revision ?? next.revision - 1);
    return { task: saved?.snapshot || next, revision: saved?.revision ?? next.revision, status: "executing" };
  }
  if (request?.workspace === "engineering-task-publish-pr") {
    if (process.env.ASTRION_EVO_PUBLISH_ENABLED !== "true") {
      throw new Error("Automatic draft PR publication is disabled. No publication approval was consumed.");
    }
    if (!row.requested_by) throw new Error("An authenticated owner is required to publish a pull request.");
    const token = process.env.GITHUB_TOKEN;
    if (!token) throw new Error("GitHub publication token is unavailable. No repository write was attempted.");
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    if (stored.snapshot.result?.pullRequest?.url) {
      return { task: stored.snapshot, revision: stored.revision, publication: stored.snapshot.result.pullRequest, alreadyPublished: true };
    }
    if (payload.taskHash !== stored.snapshot.proposalHash) {
      throw new Error("Publication approval must match the exact saved proposal hash.");
    }
    const now = Date.now();
    let next = recordPullRequestApproval(stored.snapshot, {
      approvedBy: row.requested_by, taskHash: payload.taskHash,
      expiresAt: now + 5 * 60_000, at: new Date(now).toISOString()
    });
    let saved = await engineeringTaskStore.save(next, stored.revision);
    next = consumePullRequestApproval(saved?.snapshot || next, {
      approvedBy: row.requested_by, taskHash: payload.taskHash, now
    });
    saved = await engineeringTaskStore.save(next, saved?.revision ?? next.revision - 1);
    const mission = createAutonomyMission({
      missionId: "evo-publish-" + String(next.taskId).slice(-20),
      repository: next.repository, baseRef: next.baseRef, objective: next.objective
    });
    const approval = next.approvals.findLast(item =>
      item.scope === "publish-pull-request" && item.taskHash === next.proposalHash && item.consumed
    );
    const decision = evaluateAutonomyAction({
      action: "commit_and_publish_pull_request",
      mission, task: next, approval, now,
      estimatedCostUsd: 0
    });
    if (decision.decision !== "allow") throw new Error("E.V.O. PR publication blocked by policy: " + decision.reason + ".");
    const publication = await publishEngineeringPullRequest({ task: next, token, now });
    const published = attachPublishedPullRequest(next, { publication, at: new Date().toISOString() });
    saved = await engineeringTaskStore.save(published, saved?.revision ?? next.revision);
    return { task: saved?.snapshot || published, revision: saved?.revision ?? published.revision, publication };
  }
  if (request?.workspace === "engineering-task-read") return readEngineeringTaskSnapshots(payload, row.requested_by);
  if (request?.workspace === "engineering-task-get") {
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    return { task: stored.snapshot, revision: stored.revision, capabilities: getEngineeringTaskCapabilities(stored.snapshot), publishEnabled: process.env.ASTRION_EVO_PUBLISH_ENABLED === "true" };
  }

  if (request?.workspace === "code-generate") { assertZeroCostModelPermission("generate_code_proposal", "planning"); return { proposal: await generateCodeTask(payload), requiresOwnerApproval: true, message: "Generated proposal only. Review it and approve the exact task before any files are written." }; }
  if (request?.workspace === "code-repair") { assertZeroCostModelPermission("generate_repair_proposal", "repairing"); return { proposal: await repairCodeTask(payload), requiresOwnerApproval: true, message: "Generated repair proposal only. Review it and approve the exact task before any files are written." }; }
  if (request) {
    // A hosted runner is ephemeral: start its private browser API on demand.
    // The server inherits provider configuration but never receives the Supabase backend key.
    const current = await health();
    if (!current.online) {
      const started = await start();
      if (!started.online) throw new Error(started.error || "E.V.O. browser service could not start.");
    }
    return api(request.path, request.method, request.body);
  }
}

console.log("ASTRION E.V.O. bounded hosted control worker started.");
const workerStartedAt = Date.now();
let shuttingDown = false;
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { shuttingDown = true; });
try {
  while (!shuttingDown && !shouldStopBeforeClaim(workerStartedAt, Date.now(), MAX_RUNTIME_MS)) {
    try {
      if (process.env.ASTRION_EVO_HOSTED_ENGINEERING_ENABLED === "true") {
        try {
          if (await processOneLeasedEngineeringTask()) continue;
        } catch (error) {
          console.error("E.V.O. hosted engineering task poll failed:", String(error?.message || error).slice(0, 250));
          await sleep(5000);
          continue;
        }
      }
      const claimed = await request(CLAIM_RPC, {});
      const row = Array.isArray(claimed) ? claimed[0] : claimed;
      if (!row) {
        const remaining = MAX_RUNTIME_MS - (Date.now() - workerStartedAt) - 60_000;
        if (remaining > 0) await sleep(Math.min(POLL_INTERVAL_MS, remaining));
        continue;
      }
      const stopHeartbeat = startCommandLeaseHeartbeat(row);
      try {
        const result = await execute(row);
        await request("rpc/evo_complete_command", { p_id: row.id, p_result: result, p_error: null, p_retryable: false });
      } catch (error) {
        const message = String(error?.message || error).slice(0, 500);
        await request("rpc/evo_complete_command", { p_id: row.id, p_result: null, p_error: message, p_retryable: isRetryableControlFailure(row.command, error) });
      } finally {
        stopHeartbeat();
      }
    } catch (error) {
      console.error("E.V.O. control poll failed:", String(error?.message || error).slice(0, 200));
      await sleep(5000);
    }
  }
  console.log("ASTRION E.V.O. hosted worker reached its safe stop window; no new command will be claimed.");
} finally {
  await unlink(WORKER_PIDFILE).catch(() => {});
}
