import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { readFile, writeFile, unlink, readlink, open, mkdir, chmod } from "node:fs/promises";
import path from "node:path";
import { isExpectedServerProcess } from "./process-identity.mjs";
import { validateControlCommand, createBrowserApiRequest, CONTROL_COMMANDS, isRetryableControlFailure } from "./control-protocol.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import { getWorkspaceStatus, readWorkspaceFile, createWorkspaceTask, applyWorkspaceTaskChanges, runWorkspaceTests } from "../code-agent/workspace-agent.mjs";
import { generateCodeTask, repairCodeTask } from "../code-agent/autonomous-agent.mjs";
import { createEngineeringTask, transitionEngineeringTask, assertEngineeringWorkspaceApply, attachEngineeringPlan, attachEngineeringProposal, recordEngineeringApproval, consumeEngineeringApproval, recordEngineeringFailure, recordEngineeringEvidence } from "../code-agent/engineering-orchestrator.mjs";
import { SentryEvidenceRegistry } from "../reliability/evidence-registry.mjs";
import { SentryFailureMemory } from "../reliability/failure-memory.mjs";
import { EngineeringTaskStore } from "../code-agent/engineering-store.mjs";
import { getWorkerRuntimeMs, shouldStopBeforeClaim, getWorkerClaimRpc } from "./worker-runtime.mjs";
import { normalizeSupabaseRestBase } from "./supabase-url.mjs";
import { createCodespacesCommandHandler } from "./codespaces-command.mjs";
import { HostedSentryStore } from "./hosted-sentry-store.mjs";

const APP = path.dirname(new URL(import.meta.url).pathname);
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
const HOSTED_CONTROLLER = CLAIM_RPC === "rpc/evo_claim_controller_command";
const HOSTED_SENTRY_FILE = path.join("/tmp", "astrion-evo-hosted-sentry", "runtime.json");
let hostedSentryOwner = null;
let hostedSentryStore = null;
let hostedSentryHash = null;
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

async function api(pathname, method = "GET", payload, ownerId) {
  const token = (await readFile(TOKENFILE, "utf8")).trim();
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("E.V.O. internal API token is missing or invalid.");
  const headers = { authorization: "Bearer " + token, accept: "application/json" };
  const options = { method, headers, signal: AbortSignal.timeout(40000) };
  if (payload !== undefined) {
    headers["content-type"] = "application/json";
    options.body = JSON.stringify(payload);
  }
  if (HOSTED_CONTROLLER && hostedSentryOwner !== ownerId) throw new Error("Hosted browser API request has no matching owner-isolated SENTRY context.");
  let response, data;
  try {
    response = await fetch("http://127.0.0.1:" + PORT + pathname, options);
    data = await response.json().catch(() => ({}));
  } finally {
    // A failed attempted browser action is still evidence; persist even if the HTTP response is lost.
    if (HOSTED_CONTROLLER) await persistHostedSentryState(ownerId);
  }
  if (!response.ok) {
    const error = new Error(String(data.error || ("E.V.O. API failed with HTTP " + response.status)).slice(0, 500));
    error.statusCode = response.status;
    throw error;
  }
  return data;
}

async function loadHostedSentryState(ownerId) {
  if (!HOSTED_CONTROLLER) return;
  hostedSentryStore = new HostedSentryStore({
    supabaseUrl: process.env.ASTRION_SUPABASE_URL,
    serviceKey: KEY,
    requestedBy: ownerId
  });
  const snapshot = await hostedSentryStore.load();
  await mkdir(path.dirname(HOSTED_SENTRY_FILE), { recursive: true, mode: 0o700 });
  await chmod(path.dirname(HOSTED_SENTRY_FILE), 0o700);
  if (snapshot) {
    const serialized = JSON.stringify(snapshot);
    await writeFile(HOSTED_SENTRY_FILE, serialized, { mode: 0o600 });
    hostedSentryHash = crypto.createHash("sha256").update(serialized).digest("hex");
  } else {
    hostedSentryHash = null;
    await unlink(HOSTED_SENTRY_FILE).catch(error => { if (error?.code !== "ENOENT") throw error; });
  }
  hostedSentryOwner = ownerId;
}

async function persistHostedSentryState(ownerId) {
  if (!HOSTED_CONTROLLER) return;
  if (!hostedSentryStore || hostedSentryOwner !== ownerId) {
    throw new Error("Hosted SENTRY owner context changed before persistence.");
  }
  let snapshot;
  try { snapshot = JSON.parse(await readFile(HOSTED_SENTRY_FILE, "utf8")); }
  catch (error) {
    if (error?.code === "ENOENT") return;
    throw new Error("Hosted SENTRY snapshot could not be read safely: " + String(error?.message || error));
  }
  const serialized = JSON.stringify(snapshot);
  const digest = crypto.createHash("sha256").update(serialized).digest("hex");
  if (digest === hostedSentryHash) return;
  await hostedSentryStore.save(snapshot);
  hostedSentryHash = digest;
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

async function start(ownerId) {
  if (HOSTED_CONTROLLER && (typeof ownerId !== "string" || !/^[0-9a-f-]{36}$/i.test(ownerId))) throw new Error("Hosted browser startup requires an authenticated owner UUID.");
  let current = await health();
  if (HOSTED_CONTROLLER && current.online && hostedSentryOwner !== ownerId) {
    const stopped = await stop();
    if (!stopped.stopped) throw new Error("Could not safely switch the hosted browser to another owner SENTRY context.");
    current = await health();
  }
  if (current.online && await waitForApiToken()) {
    if (HOSTED_CONTROLLER) hostedSentryOwner = ownerId;
    return { online: true, alreadyRunning: true, diagnostics: current.diagnostics };
  }
  if (HOSTED_CONTROLLER) await loadHostedSentryState(ownerId);
  const childEnv = { ...process.env, ASTRION_BROWSER_REMOTE: "1", ASTRION_BROWSER_PORT: String(PORT) };
  if (HOSTED_CONTROLLER) childEnv.ASTRION_SENTRY_STATE_FILE = HOSTED_SENTRY_FILE;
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
      if (HOSTED_CONTROLLER) hostedSentryOwner = ownerId;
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
      hostedSentryOwner = null;
      hostedSentryStore = null;
      hostedSentryHash = null;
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
  if (row.command === "start") return start(row.requested_by);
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
  if (request?.workspace === "apply") {
    const linkedTask = payload.engineeringTaskId ? await engineeringTaskStore.get(payload.engineeringTaskId) : null;
    if (payload.engineeringTaskId && (!linkedTask || linkedTask.requested_by !== row.requested_by)) throw new Error("Engineering task was not found for this owner.");
    if (payload.engineeringTaskId) assertEngineeringWorkspaceApply(linkedTask.snapshot, { requestedBy: row.requested_by, taskHash: payload.approval?.taskHash });
    const result = payload.approval?.existingTask === true
      ? await applyWorkspaceTaskChanges({ ...payload, requestedBy: row.requested_by })
      : await createWorkspaceTask({ ...payload, requestedBy: row.requested_by });
    if (payload.engineeringTaskId) {
      const stored = linkedTask;
      const evidenceRegistry = new SentryEvidenceRegistry();
      const artifact = evidenceRegistry.recordArtifact({
        ref: "evo-artifact:" + payload.engineeringTaskId + ":" + result.taskHash,
        artifactType: "approved isolated workspace update",
        verifiedByHost: true
      });
      const next = recordEngineeringEvidence(stored.snapshot, { evidenceRegistry, actor: "evo-worker" });
      const saved = await engineeringTaskStore.save(next, stored.revision);
      return { ...result, sentryArtifactRef: artifact.ref, taskRevision: saved?.revision ?? next.revision };
    }
    return result;
  }
  if (request?.workspace === "test") {
    const linkedTask = payload.engineeringTaskId ? await engineeringTaskStore.get(payload.engineeringTaskId) : null;
    if (payload.engineeringTaskId && (!linkedTask || linkedTask.requested_by !== row.requested_by)) throw new Error("Engineering task was not found for this owner.");
    const result = await runWorkspaceTests(payload);
    if (payload.engineeringTaskId) {
      const stored = linkedTask;
      const evidenceRegistry = new SentryEvidenceRegistry();
      const evidence = evidenceRegistry.recordTestResult({
        ref: "evo-test:" + payload.engineeringTaskId + ":" + crypto.randomUUID(),
        testName: "E.V.O. " + payload.suite + " workspace suite",
        status: result.passed ? "success" : "failed"
      });
      if (!result.passed) {
        const next = recordEngineeringFailure(stored.snapshot, {
          strategy: payload.strategy,
          failureCode: "WORKSPACE_TEST_FAILED",
          summary: "The host-executed " + payload.suite + " test suite failed.",
          evidenceRefs: [evidence.ref],
          evidenceRegistry,
          actor: "evo-worker"
        });
        const saved = await engineeringTaskStore.save(next, stored.revision);
        return { ...result, sentry: { failureRecorded: true, strategy: payload.strategy, evidenceRef: evidence.ref }, taskRevision: saved?.revision ?? next.revision };
      }
      const next = recordEngineeringEvidence(stored.snapshot, {
        evidenceRegistry, actor: "evo-worker", strategy: payload.strategy,
        correctionEvidenceRefs: [evidence.ref]
      });
      const saved = await engineeringTaskStore.save(next, stored.revision);
      return { ...result, sentry: { failureRecorded: false, testEvidenceRef: evidence.ref, correctedPriorFailures: (next.sentryFailureEvents || []).filter(event => event.type === "verified_correction").length }, taskRevision: saved?.revision ?? next.revision };
    }
    return result;
  }
  if (request?.workspace === "engineering-task-create") {
    if (!row.requested_by) throw new Error("An authenticated owner is required to create an engineering task.");
    const allowedRepository = (process.env.ASTRION_GITHUB_OWNER || "Astrion-AGI") + "/" + (process.env.ASTRION_GITHUB_REPO || "astrion-core");
    if (payload.repository !== allowedRepository) throw new Error("Engineering tasks are restricted to the configured ASTRION repository.");
    const task = createEngineeringTask({ ...payload, requestedBy: row.requested_by });
    const stored = await engineeringTaskStore.create(task);
    return { task: stored?.snapshot || task, revision: stored?.revision ?? task.revision };
  }
  if (request?.workspace === "engineering-task-transition") {
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    const evidenceRegistry = payload.to === "ready_for_review"
      ? SentryEvidenceRegistry.restore({
          records: (stored.snapshot.sentryEvidence || []).map(item => ({
            ...item,
            observer: item.observer || "evo-engineering-task-history"
          })),
          verifiedByHost: true
        })
      : null;
    const next = transitionEngineeringTask(stored.snapshot, {
      to: payload.to, actor: "evo-worker", message: payload.message,
      evidence: payload.evidence ?? null, evidenceRegistry
    });
    const saved = await engineeringTaskStore.save(next, stored.revision);
    return { task: saved?.snapshot || next, revision: saved?.revision ?? next.revision };
  }
  if (request?.workspace === "engineering-task-attach") {
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    let next = attachEngineeringPlan(stored.snapshot, payload.plan, { actor: "evo-worker" });
    let saved = await engineeringTaskStore.save(next, stored.revision);
    next = attachEngineeringProposal(saved?.snapshot || next, payload.proposal, { actor: "evo-worker", repairAttempt: payload.repairAttempt ?? 0, proposedStrategy: payload.proposedStrategy });
    saved = await engineeringTaskStore.save(next, saved?.revision ?? next.revision - 1);
    next = transitionEngineeringTask(saved?.snapshot || next, { to: "awaiting_approval", actor: "evo-worker", message: "Validated plan and exact code proposal are ready for owner approval." });
    saved = await engineeringTaskStore.save(next, saved?.revision ?? next.revision - 1);
    return { task: saved?.snapshot || next, revision: saved?.revision ?? next.revision };
  }
  if (request?.workspace === "engineering-task-approve") {
    if (!row.requested_by) throw new Error("An authenticated owner is required to approve engineering work.");
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    let next = recordEngineeringApproval(stored.snapshot, {
      approvedBy: row.requested_by, taskHash: payload.taskHash, expiresAt: Date.now() + 5 * 60_000
    });
    let saved = await engineeringTaskStore.save(next, stored.revision);
    next = consumeEngineeringApproval(saved?.snapshot || next, { approvedBy: row.requested_by, taskHash: payload.taskHash });
    next = transitionEngineeringTask(next, { to: "executing", actor: row.requested_by, message: "Owner approved the exact code proposal for isolated execution." });
    saved = await engineeringTaskStore.save(next, saved?.revision ?? next.revision - 1);
    return { task: saved?.snapshot || next, revision: saved?.revision ?? next.revision };
  }
  if (request?.workspace === "engineering-task-get") {
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    return { task: stored.snapshot, revision: stored.revision };
  }

  if (request?.workspace === "code-generate" || request?.workspace === "code-repair") {
    let failureMemory = new SentryFailureMemory();
    let proposedStrategy = payload.proposedStrategy || ((request.workspace === "code-repair" ? "code-repair:" : "code-generate:") + payload.goal.trim());
    if (payload.engineeringTaskId) {
      const stored = await engineeringTaskStore.get(payload.engineeringTaskId);
      if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
      failureMemory = SentryFailureMemory.restore({
        events: stored.snapshot.sentryFailureEvents || [],
        trustedEvidence: stored.snapshot.sentryEvidence || [],
        verifiedByHost: true
      });
    }
    const input = { ...payload, failureMemory, proposedStrategy };
    const proposal = request.workspace === "code-generate"
      ? await generateCodeTask(input)
      : await repairCodeTask(input);
    return {
      proposal,
      requiresOwnerApproval: true,
      sentry: { strategy: proposedStrategy, priorFailurePatterns: failureMemory.size },
      message: "Generated proposal only. Review it and approve the exact task before any files are written."
    };
  }
  if (request) {
    // A hosted runner is ephemeral: start its private browser API on demand.
    // The server inherits provider configuration but never receives the Supabase backend key.
    const current = await health();
    if (!current.online) {
      const started = await start(row.requested_by);
      if (!started.online) throw new Error(started.error || "E.V.O. browser service could not start.");
    }
    if (HOSTED_CONTROLLER) await start(row.requested_by);
    return api(request.path, request.method, request.body, row.requested_by);
  }
}

console.log("ASTRION E.V.O. bounded hosted control worker started.");
const workerStartedAt = Date.now();
let shuttingDown = false;
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { shuttingDown = true; });
try {
  while (!shuttingDown && !shouldStopBeforeClaim(workerStartedAt, Date.now(), MAX_RUNTIME_MS)) {
    try {
      const claimed = await request(CLAIM_RPC, {});
      const row = Array.isArray(claimed) ? claimed[0] : claimed;
      if (!row) {
        const remaining = MAX_RUNTIME_MS - (Date.now() - workerStartedAt) - 60_000;
        if (remaining > 0) await sleep(Math.min(POLL_INTERVAL_MS, remaining));
        continue;
      }
      try {
        const result = await execute(row);
        await request("rpc/evo_complete_command", { p_id: row.id, p_result: result, p_error: null, p_retryable: false });
      } catch (error) {
        const message = String(error?.message || error).slice(0, 500);
        await request("rpc/evo_complete_command", { p_id: row.id, p_result: null, p_error: message, p_retryable: isRetryableControlFailure(row.command, error) });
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
