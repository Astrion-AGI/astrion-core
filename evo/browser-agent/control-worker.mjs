import { spawn, execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile, unlink, readlink, open } from "node:fs/promises";
import path from "node:path";
import { isExpectedServerProcess } from "./process-identity.mjs";
import { validateControlCommand, createBrowserApiRequest, CONTROL_COMMANDS, isRetryableControlFailure } from "./control-protocol.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import { getWorkspaceStatus, readWorkspaceFile, createWorkspaceTask, applyWorkspaceTaskChanges, runWorkspaceTests, removeWorkspaceTask } from "../code-agent/workspace-agent.mjs";
import { processOneLeasedEngineeringTask as runOneLeasedEngineeringTask } from "../code-agent/hosted-engineering-worker.mjs";
import { generateCodeTask, repairCodeTask } from "../code-agent/autonomous-agent.mjs";
import { generateReviewedCodeProposal, attachReviewedProposal } from "../code-agent/coordinated-code-agent.mjs";
import { validateCodeTask } from "../code-agent/write-policy.mjs";
import { extractReviewExcerpts } from "../code-agent/source-excerpts.mjs";
import { createEngineeringTask, transitionEngineeringTask, attachEngineeringPlan, attachEngineeringProposal, recordEngineeringApproval, consumeEngineeringApproval, assertReviewedArtifactBinding, summarizeEngineeringTaskResearch } from "../code-agent/engineering-orchestrator.mjs";
import { EngineeringTaskStore } from "../code-agent/engineering-store.mjs";
import { VilforgeContinuumStore } from "../code-agent/vilforge-continuum-store.mjs";
import { getWorkerRuntimeMs, shouldStopBeforeClaim, getWorkerClaimRpc, startCommandLeaseHeartbeat, getDmpRuntimeReadiness, getWorkerBrowserPresence } from "./worker-runtime.mjs";
import { startWorkerHeartbeat } from "./worker-heartbeat.mjs";
import { normalizeSupabaseRestBase } from "./supabase-url.mjs";
import { createCodespacesCommandHandler } from "./codespaces-command.mjs";
import { createGitHubActionsCommandHandler } from "./github-actions-command.mjs";
import { DualMissionSprintStore } from "../code-agent/dual-mission-store.mjs";
import { SupabaseDmpGuardianAuditStore } from "../security/dmp-guardian-audit-store.mjs";
import { startDmpGuardianProcess } from "../security/dmp-guardian-process.mjs";
import { createDmpControlBridge } from "./dmp-control-bridge.mjs";
import { createMissionBWorkstreamDescriptors } from "./dmp-mission-b-workstreams.mjs";
import { evaluateNextContinuumChallenge } from "../code-agent/continuum-challenge.mjs";
import { createContinuumExecutionClock } from "../code-agent/continuum-execution-clock.mjs";
import { runVilforgeQuadra } from "../code-agent/vilforge-quadra.mjs";
import { requestVilforgeGuardianReview } from "../code-agent/vilforge-guardian-review.mjs";
import { createVilforgeGuardianHttpReviewer } from "../code-agent/vilforge-guardian-review-client.mjs";

const APP = path.dirname(new URL(import.meta.url).pathname);
const REPOSITORY_ROOT = path.resolve(APP, "../..");
const execFile = promisify(execFileCallback);
const SERVER = path.join(APP, "server.mjs");
const PIDFILE = "/tmp/astrion-evo.pid";
const LOGFILE = "/tmp/astrion-evo.log";
const TOKENFILE = "/tmp/astrion-evo-api-token";
const WORKER_PIDFILE = "/tmp/astrion-evo-control-worker.pid";
const HEALTHFILE = "/tmp/astrion-evo-control-worker-health.json";
const PORT = Number(process.env.ASTRION_BROWSER_PORT || 41739);
const BASE = normalizeSupabaseRestBase(process.env.ASTRION_SUPABASE_URL);
const KEY = process.env.ASTRION_SUPABASE_BACKEND_KEY || process.env.ASTRION_SUPABASE_SERVICE_ROLE_KEY || "";
const MAX_RUNTIME_MS = getWorkerRuntimeMs(process.env.ASTRION_WORKER_MAX_RUNTIME_MS);
const WORKER_KIND = process.env.ASTRION_WORKER_KIND === "hosted_controller" ? "hosted_controller" : "codespace";
const CLAIM_RPC = getWorkerClaimRpc(WORKER_KIND);
const POLL_INTERVAL_MS = 2000;
if (!BASE.startsWith("https://") || !KEY) {
  console.error("E.V.O. control bridge disabled: Supabase URL or service-role secret is missing.");
  process.exit(2);
}

const engineeringTaskStore = new EngineeringTaskStore({ supabaseUrl: BASE, serviceKey: KEY });
const vilforgeContinuumStore = new VilforgeContinuumStore({ supabaseUrl: BASE, serviceKey: KEY });

// Independent VILFORGE review is optional until its separately operated
// endpoint and pinned public key are provisioned. Missing configuration never
// falls back to DMP GUARDIAN or a model/provider's self-reported approval.
const VILFORGE_GUARDIAN_REVIEW = (() => {
  const endpoint = process.env.ASTRION_VILFORGE_GUARDIAN_REVIEW_URL || "";
  const publicKey = process.env.ASTRION_VILFORGE_GUARDIAN_PUBLIC_KEY || "";
  const reviewerId = process.env.ASTRION_VILFORGE_GUARDIAN_REVIEWER_ID || "";
  const policyVersion = process.env.ASTRION_VILFORGE_GUARDIAN_POLICY_VERSION || "";
  const bearerToken = process.env.ASTRION_VILFORGE_GUARDIAN_REVIEW_TOKEN || "";
  if (![endpoint, publicKey, reviewerId, policyVersion].every(value => value.trim())) {
    console.info("VILFORGE independent GUARDIAN reviewer is not configured; INDEPENDENT_REVIEW remains awaiting evidence.");
    return null;
  }
  try {
    return Object.freeze({
      reviewer: createVilforgeGuardianHttpReviewer({ endpoint, bearerToken }),
      publicKey,
      reviewerId,
      policyVersion
    });
  } catch (error) {
    console.error("VILFORGE independent GUARDIAN configuration rejected:", String(error?.message || error).slice(0, 180));
    return null;
  }
})();
const HOSTED_ENGINEERING_REQUESTED =
  WORKER_KIND === "hosted_controller" &&
  process.env.ASTRION_EVO_HOSTED_ENGINEERING_ENABLED === "true";
const HOSTED_ENGINEERING_WORKER_ID =
  "hosted-engineering-" + String(process.env.GITHUB_RUN_ID || process.pid).slice(0, 32);
let HOSTED_ENGINEERING_READY = false;
if (HOSTED_ENGINEERING_REQUESTED) {
  try {
    HOSTED_ENGINEERING_READY = await engineeringTaskStore.probeFencedRuntime() === true;
    console.info("E.V.O. hosted engineering runtime preflight:", HOSTED_ENGINEERING_READY ? "verified" : "blocked: fenced schema is unavailable");
  } catch (error) {
    console.error("E.V.O. hosted engineering runtime preflight failed closed:", String(error?.message || error).slice(0, 220));
  }
}

async function resolveHostedEngineeringBaseSha(baseRef, { signal } = {}) {
  if (typeof baseRef !== "string" || !/^[A-Za-z0-9._/-]+$/.test(baseRef) ||
      baseRef.includes("..") || baseRef.startsWith("-")) {
    throw new Error("Engineering task base ref is unsafe.");
  }
  const remoteRef = "refs/remotes/origin/" + baseRef;
  const refspec = "refs/heads/" + baseRef + ":" + remoteRef;
  await execFile("git", ["fetch", "--no-tags", "origin", refspec], {
    cwd: REPOSITORY_ROOT, timeout: 45_000, maxBuffer: 2_000_000,
    encoding: "utf8", windowsHide: true, ...(signal ? { signal } : {})
  });
  const resolved = await execFile("git", ["rev-parse", "--verify", remoteRef], {
    cwd: REPOSITORY_ROOT, timeout: 10_000, maxBuffer: 100_000,
    encoding: "utf8", windowsHide: true, ...(signal ? { signal } : {})
  });
  const sha = String(resolved.stdout || "").trim();
  if (!/^[a-f0-9]{40}$/i.test(sha)) throw new Error("Hosted runner could not resolve an exact base commit.");
  return sha;
}

async function processOneHostedEngineeringTask() {
  if (!continuumSessionStarted) {
    throw new Error("ASTRION CONTINUUM session start was not durably recorded; hosted engineering claim is blocked.");
  }
  if (!dmpGuardianProcess || !(await dmpGuardianProcess.isHealthy())) {
    throw new Error("GUARDIAN is not independently healthy; hosted engineering execution is blocked before task claim.");
  }
  const result = await runOneLeasedEngineeringTask({
    store: engineeringTaskStore,
    workerId: HOSTED_ENGINEERING_WORKER_ID,
    workspace: { createWorkspaceTask, removeWorkspaceTask },
    runTests: runWorkspaceTests,
    resolveBaseSha: resolveHostedEngineeringBaseSha,
    missionStore: vilforgeContinuumStore,
    onResult: (taskId, status) => console.info("E.V.O. hosted engineering task:", taskId, status),
    onWarning: (code, taskId, detail) => console.error("E.V.O. hosted engineering warning:", code, taskId, detail || "")
  });

  // A signed independent review is eligible only after a durable rendered
  // inspection artifact exists for this exact task/source. Automated tests
  // alone are never promoted into rendered evidence.
  const completedTask = result?.execution?.snapshot || result?.snapshot;
  if (result?.processed && result.status === "ready_for_review" &&
      completedTask && isVilforgeEngineeringTask(completedTask) &&
      VILFORGE_GUARDIAN_REVIEW) {
    try {
      const mission = await vilforgeContinuumStore.get();
      const rendered = mission?.stages?.RENDERED_INSPECTION;
      const sourceCommit = completedTask.proposalBaseSha || completedTask.baseSha;
      const renderedEvent = mission?.events?.findLast(event =>
        event.stage === "RENDERED_INSPECTION" && event.status === "completed" &&
        event.artifactHash === rendered?.artifactHash && event.sourceCommit === sourceCommit
      );
      if (rendered?.status === "completed" && renderedEvent &&
          /^[a-f0-9]{64}$/i.test(rendered.artifactHash || "")) {
        const receipt = await requestVilforgeGuardianReview({
          task: completedTask,
          sourceCommit,
          evidenceHash: rendered.artifactHash,
          reviewer: VILFORGE_GUARDIAN_REVIEW.reviewer,
          reviewerPublicKey: VILFORGE_GUARDIAN_REVIEW.publicKey,
          expectedReviewerId: VILFORGE_GUARDIAN_REVIEW.reviewerId,
          expectedPolicyVersion: VILFORGE_GUARDIAN_REVIEW.policyVersion,
          missionStore: vilforgeContinuumStore
        });
        console.info("VILFORGE independent GUARDIAN receipt verified:", receipt.eventHash);
      } else {
        console.info("VILFORGE independent GUARDIAN review deferred: no completed rendered-inspection artifact is bound to the mission.");
      }
    } catch (error) {
      console.error("VILFORGE independent GUARDIAN review failed closed:", String(error?.message || error).slice(0, 220));
    }
  }
  return result;
}


function engineeringTaskResponse(task, revision) {
  return {
    task,
    revision,
    researchSummary: summarizeEngineeringTaskResearch(task)
  };
}
let DMP_READINESS = getDmpRuntimeReadiness(process.env);
let DMP_ENABLED = DMP_READINESS.enabled;
let dmpSprintStore = null;
let dmpGuardianAuditStore = null;
if (DMP_ENABLED) {
  try {
    // Environment flags are necessary but not sufficient: construct and prove
    // both production RPC surfaces before allowing any DMP runtime startup.
    dmpSprintStore = new DualMissionSprintStore({ supabaseUrl: BASE, serviceKey: KEY });
    dmpGuardianAuditStore = new SupabaseDmpGuardianAuditStore({ supabaseUrl: BASE, serviceKey: KEY });
    await Promise.all([dmpSprintStore.probe(), dmpGuardianAuditStore.probe()]);
    DMP_READINESS = Object.freeze({ ...DMP_READINESS, persistenceSchemaVerified: true });
  } catch (error) {
    DMP_ENABLED = false;
    dmpSprintStore = null;
    dmpGuardianAuditStore = null;
    DMP_READINESS = Object.freeze({
      ...DMP_READINESS,
      persistenceSchemaVerified: false,
      enabled: false,
      blockedBy: [...DMP_READINESS.blockedBy, "persistence_schema_preflight_failed"],
      preflightError: String(error?.message || error).slice(0, 240)
    });
  }
}
const DMP_REQUESTED = DMP_READINESS.requested;
const DMP_MIGRATION_VERIFIED = DMP_READINESS.migrationVerified;
const DMP_BACKUP_VERIFIED = DMP_READINESS.independentBackupVerified;
console.info("ASTRION DMP hosted runtime readiness: " + JSON.stringify(DMP_READINESS));
const DMP_GUARDIAN_HEALTHFILE = "/tmp/astrion-evo-dmp-guardian-health.json";
const dmpGuardianProcess = DMP_ENABLED ? await startDmpGuardianProcess({ healthFile: DMP_GUARDIAN_HEALTHFILE }) : null;
const dmpWorkerId = process.env.GITHUB_RUN_ID || process.env.CODESPACE_NAME || "astrion-evo-control";
function createDmpBridge(ownerId = null, backgroundOnly = false) {
  if (!DMP_ENABLED) throw new Error("ASTRION DMP hosted runtime is disabled. Enable only after migration and backup gates are verified.");
  return createDmpControlBridge({
    sprintStore: dmpSprintStore,
    guardianAuditStore: dmpGuardianAuditStore,
    guardianReviewer: dmpGuardianProcess ? request => dmpGuardianProcess.review(request) : undefined,
    engineeringTaskStore,
    executeControlCommand: execute,
    ownerId,
    backgroundOnly,
    repository: (process.env.ASTRION_GITHUB_OWNER || "Astrion-AGI") + "/" + (process.env.ASTRION_GITHUB_REPO || "astrion-core"),
    workerId: dmpWorkerId
  });
}
const dmpBackgroundBridge = DMP_ENABLED ? createDmpBridge(null, true) : null;
let guardianAvailable = false;
let persistentStoreVerified = false;
let activeLeases = 0;
let healthCycleStartedAt = Date.now();
let continuumLedgerAvailable = false;
let continuumSessionStarted = false;
let continuumChallengeReadiness = null;
const continuumRunId = String(process.env.GITHUB_RUN_ID
  ? process.env.GITHUB_RUN_ID + "." + (process.env.GITHUB_RUN_ATTEMPT || "1")
  : (process.env.CODESPACE_NAME || "hosted") + "." + process.pid + "." + Date.now());
const continuumMetrics = {
  commandsClaimed: 0, commandsCompleted: 0, commandsFailed: 0,
  hostedEngineeringTasksProcessed: 0, hostedEngineeringVerified: 0,
  hostedEngineeringBlocked: 0, recoveredCheckpointsFinalized: 0,
  dmpSprintsProcessed: 0
};
async function writeHealthHeartbeat() {
  guardianAvailable = dmpGuardianProcess ? await dmpGuardianProcess.isHealthy() : false;
  await writeFile(HEALTHFILE, JSON.stringify({
    workerId: dmpWorkerId,
    heartbeatAt: Date.now(),
    cycleStartedAt: healthCycleStartedAt,
    activeLeases,
    maxLeaseMs: 120_000,
    persistentStoreVerified,
    guardianAvailable,
    ownerApprovalPending: false,
    continuumLedgerAvailable,
    continuumRunId
  }), { mode: 0o600 });
}
const handleCodespacesCommand = createCodespacesCommandHandler();
const handleGitHubActionsCommand = createGitHubActionsCommandHandler();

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

async function api(pathname, method = "GET", payload) {
  const token = (await readFile(TOKENFILE, "utf8")).trim();
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("E.V.O. internal API token is missing or invalid.");
  const headers = { authorization: "Bearer " + token, accept: "application/json" };
  const timeoutMs = pathname === "/video-research" ? 210000 : 40000;
  const options = { method, headers, signal: AbortSignal.timeout(timeoutMs) };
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
  if (["dmp_start", "dmp_resume", "dmp_status"].includes(row.command)) {
    if (!row.requested_by) throw new Error("DMP commands require an authenticated owner.");
    const bridge = createDmpBridge(row.requested_by);
    if (row.command === "dmp_start") {
      if (payload.agentImprovementPlan === "mission_b_default") {
        const { agentImprovementPlan, ...startPayload } = payload;
        startPayload.agentImprovements = createMissionBWorkstreamDescriptors({
          sprintId: payload.sprintId,
          repository: (process.env.ASTRION_GITHUB_OWNER || "Astrion-AGI") + "/" + (process.env.ASTRION_GITHUB_REPO || "astrion-core"),
          baseRef: "main"
        });
        return bridge.start(startPayload);
      }
      return bridge.start(payload);
    }
    if (row.command === "dmp_resume") return bridge.resume(payload.sprintId);
    return bridge.status(payload.sprintId);
  }
  const codespacesResult = await handleCodespacesCommand(row.command, row.requested_by);
  if (codespacesResult !== null) return codespacesResult;
  if (row.command === "start") return start();
  if (row.command === "stop") return stop();
  if (row.command === "status") return { ...(await health()), worker: "online",
    dmp: { enabled: DMP_ENABLED, requested: DMP_REQUESTED, migrationVerified: DMP_MIGRATION_VERIFIED, independentBackupVerified: DMP_BACKUP_VERIFIED, persistenceSchemaVerified: DMP_READINESS.persistenceSchemaVerified === true, blockedBy: DMP_READINESS.blockedBy, preflightError: DMP_READINESS.preflightError || null },
    allowedCommands: CONTROL_COMMANDS };
  if (row.command === "browser_health") {
    const state = await health();
    return { ...state, worker: "codespace", checkedAt: new Date().toISOString() };
  }
  const request = createBrowserApiRequest(row.command, payload);
  if (request?.githubAction) {
    return handleGitHubActionsCommand(row.command, payload, row.requested_by);
  }
  if (request?.workspace === "status") return getWorkspaceStatus(payload.taskId);
  if (request?.workspace === "read") return readWorkspaceFile({ taskId: payload.taskId, filePath: payload.path });
  if (request?.workspace === "apply") {
    if (!row.requested_by) throw new Error("An authenticated owner is required to apply engineering changes.");
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (stored?.snapshot) assertReviewedArtifactBinding(stored.snapshot);
    if (!stored || stored.requested_by !== row.requested_by ||
        stored.snapshot.state !== "executing" ||
        stored.snapshot.proposalHash !== payload.approval?.taskHash ||
        (stored.snapshot.proposalBaseSha && stored.snapshot.proposalBaseSha !== payload.approval?.baseSha) ||
        (stored.snapshot.reviewedArtifactHash && stored.snapshot.reviewedArtifactHash !== payload.approval?.reviewedArtifactHash)) {
      throw new Error("Workspace writes require the owner's consumed approval for this exact proposal and reviewed base commit.");
    }
    return payload.approval?.existingTask === true
      ? applyWorkspaceTaskChanges({ ...payload, requestedBy: row.requested_by })
      : createWorkspaceTask({ ...payload, requestedBy: row.requested_by });
  }
  if (request?.workspace === "test") return runWorkspaceTests(payload);
  if (request?.workspace === "engineering-task-create") {
    if (!row.requested_by) throw new Error("An authenticated owner is required to create an engineering task.");
    const allowedRepository = (process.env.ASTRION_GITHUB_OWNER || "Astrion-AGI") + "/" + (process.env.ASTRION_GITHUB_REPO || "astrion-core");
    if (payload.repository !== allowedRepository) throw new Error("Engineering tasks are restricted to the configured ASTRION repository.");
    const task = createEngineeringTask({ ...payload, requestedBy: row.requested_by });
    const stored = await engineeringTaskStore.create(task);
    return engineeringTaskResponse(stored?.snapshot || task, stored?.revision ?? task.revision);
  }
  if (request?.workspace === "engineering-task-transition") {
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    const next = transitionEngineeringTask(stored.snapshot, { to: payload.to, actor: "evo-worker", message: payload.message, evidence: payload.evidence ?? null });
    const saved = await engineeringTaskStore.save(next, stored.revision);
    return engineeringTaskResponse(saved?.snapshot || next, saved?.revision ?? next.revision);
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
    return engineeringTaskResponse(saved?.snapshot || next, saved?.revision ?? next.revision);
  }
  if (request?.workspace === "engineering-task-coordinate-proposal") {
    if (!row.requested_by) throw new Error("An authenticated owner is required to request a coordinated code proposal.");
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    if (stored.snapshot.state !== "planning") throw new Error("The engineering task must be in planning state before coordinated code generation.");
    const allowedRepository = (process.env.ASTRION_GITHUB_OWNER || "Astrion-AGI") + "/" + (process.env.ASTRION_GITHUB_REPO || "astrion-core");
    if (stored.snapshot.repository !== allowedRepository) throw new Error("Coordinated code proposals are restricted to the configured ASTRION repository.");
    const isRepair = payload.previousProposal !== undefined;
    const workspace = await getWorkspaceStatus(isRepair ? payload.taskId : undefined);
    if (!isRepair) {
      if (workspace.branch !== stored.snapshot.baseRef) throw new Error("The active Codespace branch does not match the engineering task base ref.");
      if (!workspace.clean) throw new Error("The Codespace working tree must be clean so the reviewed source snapshot matches the isolated worktree base.");
    } else {
      const previousHash = createHash("sha256").update(JSON.stringify(validateCodeTask(payload.previousProposal))).digest("hex");
      if (previousHash !== stored.snapshot.proposalHash) throw new Error("Repair input does not match the exact previously approved proposal hash.");
      const expectedBranch = "evo/task-" + payload.taskId.slice(5);
      if (workspace.workspace !== "isolated-task-worktree" || workspace.branch !== expectedBranch ||
          workspace.headSha !== stored.snapshot.proposalBaseSha) {
        throw new Error("The isolated repair worktree no longer matches the exact approved base commit.");
      }
      const changedPaths = workspace.status.split(/\r?\n/).filter(Boolean).map(line => line.slice(3).trim()).sort();
      const expectedPaths = payload.previousProposal.files.map(file => file.path).sort();
      if (JSON.stringify(changedPaths) !== JSON.stringify(expectedPaths)) {
        throw new Error("The isolated repair worktree contains changes outside the previously approved proposal.");
      }
    }
    const rawFiles = await Promise.all(payload.paths.map(filePath => readWorkspaceFile({
      taskId: isRepair ? payload.taskId : undefined,
      filePath
    })));
    let reviewBudget = 6_500;
    const excerptsByPath = new Map();
    for (const file of [...rawFiles].sort((a, b) => Buffer.byteLength(a.content, "utf8") - Buffer.byteLength(b.content, "utf8"))) {
      const reviewContent = extractReviewExcerpts(file.content, stored.snapshot.objective, reviewBudget);
      const used = reviewContent.reduce((sum, excerpt) => sum + Buffer.byteLength(excerpt, "utf8"), 0);
      reviewBudget -= used;
      excerptsByPath.set(file.path, reviewContent);
    }
    const files = rawFiles.map(file => ({ ...file, reviewContent: excerptsByPath.get(file.path) }));
    if (isRepair) {
      const previousByPath = new Map(payload.previousProposal.files.map(file => [file.path, file]));
      if (files.some(file => {
        const previous = previousByPath.get(file.path);
        return !previous || (previous.operation === "replace"
          ? file.sha !== previous.resultSha
          : file.content !== previous.content);
      })) {
        throw new Error("The isolated repair source differs from the exact previously approved proposal result; re-inspect before repair.");
      }
    }
    if (isVilforgeEngineeringTask(stored.snapshot)) {
      const sourceSnapshot = {
        repository: stored.snapshot.repository,
        baseRef: stored.snapshot.baseRef,
        baseSha: workspace.headSha,
        files
      };
      const quadra = await runVilforgeQuadra({
        engineeringTask: {
          ...stored.snapshot,
          ...(!stored.snapshot.proposalBaseSha && !stored.snapshot.baseSha
            ? { baseSha: workspace.headSha } : {})
        },
        codeTask: {
          ownerId: stored.snapshot.requestedBy,
          objective: stored.snapshot.objective,
          context: payload.context ?? "",
          evidence: payload.evidence ?? [],
          ...(isRepair ? { repair: {
            previousProposal: payload.previousProposal,
            testOutput: payload.testOutput,
            attempt: payload.attempt
          } } : {})
        },
        sourceSnapshot,
        missionStore: vilforgeContinuumStore
      });
      if (quadra.status !== "reviewed_pending_owner") {
        return {
          attached: false,
          requiresOwnerApproval: true,
          ...engineeringTaskResponse(stored.snapshot, stored.revision),
          review: quadra.reviewRecord,
          quadraReceipt: quadra.receipt,
          proposalEligibleForOwnerReview: false,
          message: "QUADRA has not completed its full four-provider panel. The CONTINUUM receipt is preserved; no proposal was attached and no code was written."
        };
      }
      let next = quadra.engineeringTask;
      let saved = await engineeringTaskStore.save(next, stored.revision);
      next = transitionEngineeringTask(saved?.snapshot || next, {
        to: "awaiting_approval",
        actor: "evo-worker",
        message: "All four QUADRA providers accepted the exact source-bound VILFORGE proposal; explicit owner approval is required before FORGE."
      });
      saved = await engineeringTaskStore.save(next, saved?.revision ?? next.revision - 1);
      return {
        attached: true,
        requiresOwnerApproval: true,
        ...engineeringTaskResponse(saved?.snapshot || next, saved?.revision ?? next.revision),
        review: quadra.reviewRecord,
        quadraReceipt: quadra.receipt,
        proposalEligibleForOwnerReview: true,
        message: "The four-provider QUADRA review and CONTINUUM receipt are complete. The exact proposal is awaiting your approval; no files were written."
      };
    }
    const review = await generateReviewedCodeProposal({
      task: {
        domain: payload.domain,
        objective: stored.snapshot.objective,
        context: payload.context ?? "",
        evidence: payload.evidence ?? [],
        ...(isRepair ? { repair: {
          previousProposal: payload.previousProposal,
          testOutput: payload.testOutput,
          attempt: payload.attempt
        } } : {})
      },
      sourceSnapshot: {
        repository: stored.snapshot.repository,
        baseRef: stored.snapshot.baseRef,
        baseSha: workspace.headSha,
        files
      }
    });
    if (review.status !== "reviewed_pending_owner") {
      return {
        attached: false,
        requiresOwnerApproval: true,
        ...engineeringTaskResponse(stored.snapshot, stored.revision),
        review,
        message: review.status === "awaiting_provider_review"
          ? "The four-provider panel is incomplete. Completed contributions and pending-provider reasons are preserved; no proposal was attached and no code was written."
          : "At least one reviewer raised a blocking issue. No proposal was attached and no code was written."
      };
    }
    let next = attachReviewedProposal(stored.snapshot, review, { actor: "evo-worker" });
    let saved = await engineeringTaskStore.save(next, stored.revision);
    next = transitionEngineeringTask(saved?.snapshot || next, {
      to: "awaiting_approval",
      actor: "evo-worker",
      message: "All three independent reviewers accepted the exact source-bound code proposal; owner approval is now required."
    });
    saved = await engineeringTaskStore.save(next, saved?.revision ?? next.revision - 1);
    return {
      attached: true,
      requiresOwnerApproval: true,
      ...engineeringTaskResponse(saved?.snapshot || next, saved?.revision ?? next.revision),
      review,
      message: "The exact proposal and source snapshot are attached. No files were written; the owner must approve the proposal hash."
    };
  }
  if (request?.workspace === "engineering-task-approve") {
    if (!row.requested_by) throw new Error("An authenticated owner is required to approve engineering work.");
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    let next = recordEngineeringApproval(stored.snapshot, {
      approvedBy: row.requested_by, taskHash: payload.taskHash, baseSha: stored.snapshot.proposalBaseSha, reviewedArtifactHash: stored.snapshot.reviewedArtifactHash, expiresAt: Date.now() + 5 * 60_000
    });
    let saved = await engineeringTaskStore.save(next, stored.revision);
    next = consumeEngineeringApproval(saved?.snapshot || next, { approvedBy: row.requested_by, taskHash: payload.taskHash });
    next = transitionEngineeringTask(next, { to: "executing", actor: row.requested_by, message: "Owner approved the exact code proposal for isolated execution." });
    saved = await engineeringTaskStore.save(next, saved?.revision ?? next.revision - 1);
    let executing = saved?.snapshot || next;
    let revision = saved?.revision ?? executing.revision;
    let activeTask = executing;
    try {
      const proposal = validateCodeTask(executing.proposal);
      const workspaceApproval = {
        taskId: executing.taskId,
        taskHash: executing.proposalHash,
        approvedBy: row.requested_by,
        baseSha: executing.proposalBaseSha || (await getWorkspaceStatus()).headSha,
        branch: "evo/task-" + executing.taskId.slice(5),
        expiresAt: Date.now() + 5 * 60_000,
        nonce: randomBytes(16).toString("hex")
      };
      const workspace = await createWorkspaceTask({
        taskId: executing.taskId,
        task: proposal,
        approval: workspaceApproval,
        requestedBy: row.requested_by
      });
      let testing = transitionEngineeringTask(executing, {
        to: "testing", actor: "evo-worker",
        message: "Owner-approved proposal was applied only to its isolated worktree; bounded regression suites are running.",
        evidence: { workspace: { branch: workspace.branch, baseSha: workspace.baseSha, changedFiles: workspace.changedFiles, commitCreated: false } }
      });
      saved = await engineeringTaskStore.save(testing, revision);
      testing = saved?.snapshot || testing;
      activeTask = testing;
      revision = saved?.revision ?? testing.revision;
      const suites = [];
      for (const suite of ["code-agent", "browser-agent"]) {
        const result = await runWorkspaceTests({ taskId: executing.taskId, suite });
        suites.push({ suite, passed: result.passed, durationMs: result.durationMs, output: result.output?.slice(-12000) || "" });
      }
      const passed = suites.every(item => item.passed);
      const finalTask = transitionEngineeringTask(testing, {
        to: passed ? "ready_for_review" : "blocked",
        actor: "evo-worker",
        message: passed
          ? "Owner-approved isolated implementation passed both bounded E.V.O. regression suites; ready for owner review."
          : "Owner-approved isolated implementation failed at least one regression suite; isolated changes are preserved for diagnosis.",
        evidence: {
          workspace: { branch: workspace.branch, baseSha: workspace.baseSha, changedFiles: workspace.changedFiles, commitCreated: false },
          tests: suites.map(({ suite, passed: ok, durationMs }) => ({ suite, passed: ok, durationMs }))
        }
      });
      saved = await engineeringTaskStore.save(finalTask, revision);
      return {
        task: saved?.snapshot || finalTask,
        revision: saved?.revision ?? finalTask.revision,
        workspace,
        tests: suites.map(({ suite, passed: ok, durationMs }) => ({ suite, passed: ok, durationMs })),
        requiresOwnerReview: true,
        mayCommit: false, mayPush: false, mayMerge: false, mayDeploy: false
      };
    } catch (error) {
      const blocked = transitionEngineeringTask(activeTask, {
        to: "blocked", actor: "evo-worker",
        message: "Approved isolated execution could not complete safely: " + String(error?.message || error).slice(0, 500)
      });
      saved = await engineeringTaskStore.save(blocked, revision);
      return { task: saved?.snapshot || blocked, revision: saved?.revision ?? blocked.revision, blocked: true, requiresOwnerReview: true };
    }
  }
  if (request?.workspace === "engineering-task-get") {
    const stored = await engineeringTaskStore.get(payload.taskId);
    if (!stored || stored.requested_by !== row.requested_by) throw new Error("Engineering task was not found for this owner.");
    return engineeringTaskResponse(stored.snapshot, stored.revision);
  }

  if (request?.workspace === "code-generate") return { proposal: await generateCodeTask(payload), requiresOwnerApproval: true, message: "Generated proposal only. Review it and approve the exact task before any files are written." };
  if (request?.workspace === "code-repair") return { proposal: await repairCodeTask(payload), requiresOwnerApproval: true, message: "Generated repair proposal only. Review it and approve the exact task before any files are written." };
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
const continuumExecutionClock = createContinuumExecutionClock();
async function recordContinuumEvent(eventType, details) {
  return request("rpc/evo_record_continuum_event", {
    p_run_id: continuumRunId,
    p_worker_kind: WORKER_KIND,
    p_event_type: eventType,
    p_details: details
  });
}
async function startContinuumLedger() {
  try {
    try {
      const rawRecords = await request("rpc/evo_list_continuum_performance_records", {
        p_record_id: null, p_limit: 50
      });
      const records = (Array.isArray(rawRecords) ? rawRecords : []).map(record => ({
        recordId: record.record_id,
        version: record.version,
        durationMs: Number(record.duration_ms),
        verificationStatus: record.verification_status,
        safe: record.safe === true,
        affordable: record.affordable === true,
        evidencePackageHash: record.evidence?.packageSha256
      }));
      continuumChallengeReadiness = evaluateNextContinuumChallenge({
        records,
        affordability: null,
        executionCapability: {
          continuousRuntimeVerified: false,
          maxContinuousRuntimeMs: MAX_RUNTIME_MS,
          checkpointRecoveryVerified: false,
          independentMonitoringVerified: false
        }
      });
    } catch (error) {
      continuumChallengeReadiness = {
        eligible: false,
        reason: "record_ledger_unavailable",
        message: String(error?.message || error).slice(0, 220),
        automaticChallengeStarted: false,
        paidSpendAuthorized: false
      };
    }
    console.info("ASTRION CONTINUUM next-challenge gate: " + JSON.stringify(continuumChallengeReadiness));
    const staleBefore = new Date(Date.now() - 15 * 60_000).toISOString();
    const staleSessions = await request("rpc/evo_list_open_continuum_sessions", {
      p_before: staleBefore, p_limit: 50
    });
    for (const session of Array.isArray(staleSessions) ? staleSessions : []) {
      try {
        await request("rpc/evo_record_continuum_event", {
          p_run_id: session.runId,
          p_worker_kind: session.workerKind,
          p_event_type: "interrupted",
          p_details: {
            reason: "No terminal event was observed within the 15-minute recovery window.",
            detectedByRunId: continuumRunId,
            detectedAt: new Date().toISOString(),
            originalStartedAt: session.startedAt,
            exactInterruptionTimeKnown: false
          }
        });
      } catch (error) {
        console.error("ASTRION CONTINUUM could not close a stale session:", String(error?.message || error).slice(0, 180));
      }
    }
    const started = await recordContinuumEvent("started", {
      startCriteria: "Hosted control-worker process entered its bounded execution loop.",
      workerKind: WORKER_KIND,
      environment: process.env.GITHUB_ACTIONS === "true" ? "github-hosted-actions" : "codespace-or-local",
      workflowRunId: process.env.GITHUB_RUN_ID || null,
      workflowAttempt: process.env.GITHUB_RUN_ATTEMPT || null,
      workflowRunUrl: process.env.GITHUB_RUN_ID && process.env.GITHUB_REPOSITORY
        ? (process.env.GITHUB_SERVER_URL || "https://github.com") + "/" + process.env.GITHUB_REPOSITORY + "/actions/runs/" + process.env.GITHUB_RUN_ID
        : null,
      runnerOs: process.env.RUNNER_OS || null,
      runnerName: process.env.RUNNER_NAME || null,
      runnerArch: process.arch,
      nodeVersion: process.version,
      runnerCostMeasured: false,
      providerSpendMeasured: false,
      activeExecutionTimeMeasured: false,
      activeExecutionMeasurement: "Final active time is measured around explicitly instrumented awaited operations; idle polling and sleeps are excluded.",
      maxRuntimeMs: MAX_RUNTIME_MS,
      codespaceWakeAttempted: false,
      paidFallbackAuthorized: false,
      enduranceChallenge: false,
      nextChallengeGate: continuumChallengeReadiness,
      baselineNote: "This is a bounded operational session, not an endurance-record attempt."
    });
    continuumLedgerAvailable = started === true;
    continuumSessionStarted = continuumLedgerAvailable;
    if (!continuumSessionStarted) console.error("ASTRION CONTINUUM start event was not persisted; this run will not claim a verified session record.");
  } catch (error) {
    continuumLedgerAvailable = false;
    continuumSessionStarted = false;
    console.error("ASTRION CONTINUUM ledger unavailable; session continuity is unverified:", String(error?.message || error).slice(0, 220));
  }
}
await continuumExecutionClock.measure("session_startup", () => startContinuumLedger());
healthCycleStartedAt = workerStartedAt;
await writeHealthHeartbeat();
const heartbeatTimer = setInterval(() => {
  writeHealthHeartbeat().catch(error => console.error("E.V.O. SENTRY heartbeat write failed:", String(error?.message || error).slice(0, 160)));
}, 15_000);
heartbeatTimer.unref?.();
let lastDmpCycleAt = 0;
let hostedEngineeringClaimAttempted = false;
let shuttingDown = false;
let workerRunError = null;
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { shuttingDown = true; });
const stopPresenceHeartbeat = startWorkerHeartbeat({
  workerKind: WORKER_KIND,
  instanceId: randomUUID(),
  send: async ({ workerKind, instanceId, status, details }) => request("rpc/evo_record_worker_heartbeat", {
    p_worker_kind: workerKind,
    p_instance_id: instanceId,
    p_status: status,
    p_details: { ...details, pid: process.pid, ...getWorkerBrowserPresence({ workerKind, localBrowserOnline: (await health()).online, codespaceProvisioningOutcome: process.env.ASTRION_CODESPACE_BROWSER_PROVISIONING_OUTCOME, codespaceControlWorkerOnline: process.env.ASTRION_CODESPACE_CONTROL_WORKER_ONLINE }) }
  }),
  onError: error => console.error("E.V.O. worker presence heartbeat failed:", String(error?.message || error).slice(0, 200))
});
try {
  while (!shuttingDown && !shouldStopBeforeClaim(workerStartedAt, Date.now(), MAX_RUNTIME_MS)) {
    try {
      await writeHealthHeartbeat();
      const claimed = await request(CLAIM_RPC, {});
      persistentStoreVerified = true;
      const row = Array.isArray(claimed) ? claimed[0] : claimed;
      if (!row) {
        activeLeases = 0;
        await writeHealthHeartbeat();
        if (HOSTED_ENGINEERING_READY && !hostedEngineeringClaimAttempted) {
          hostedEngineeringClaimAttempted = true;
          activeLeases = 1;
          await writeHealthHeartbeat();
          try {
            const engineeringResult = await continuumExecutionClock.measure("hosted_engineering", () => processOneHostedEngineeringTask());
            if (engineeringResult.processed) {
              continuumMetrics.hostedEngineeringTasksProcessed += 1;
              if (engineeringResult.status === "ready_for_review") continuumMetrics.hostedEngineeringVerified += 1;
              if (engineeringResult.status === "blocked") continuumMetrics.hostedEngineeringBlocked += 1;
              if (engineeringResult.recovery?.decision === "finalize_verified_checkpoint") continuumMetrics.recoveredCheckpointsFinalized += 1;
            }
            if (!engineeringResult.processed) console.info("E.V.O. hosted engineering queue: idle.");
          } catch (error) {
            console.error("E.V.O. hosted engineering cycle blocked:", String(error?.message || error).slice(0, 300));
          } finally {
            activeLeases = 0;
            await writeHealthHeartbeat();
          }
        }
        if (dmpBackgroundBridge && Date.now() - lastDmpCycleAt >= 60_000) {
          lastDmpCycleAt = Date.now();
          try {
            const dmpResult = await continuumExecutionClock.measure("dmp_recovery", () => dmpBackgroundBridge.runActive({ maxSprintsPerCycle: 3 }));
            if (dmpResult.processed) {
              continuumMetrics.dmpSprintsProcessed += dmpResult.processed;
              console.log("ASTRION DMP resumed " + dmpResult.processed + " active sprint(s).");
            }
          } catch (error) {
            console.error("ASTRION DMP recovery cycle blocked:", String(error?.message || error).slice(0, 300));
          }
        }
        const remaining = MAX_RUNTIME_MS - (Date.now() - workerStartedAt) - 60_000;
        if (remaining > 0) await sleep(Math.min(POLL_INTERVAL_MS, remaining));
        continue;
      }
      continuumMetrics.commandsClaimed += 1;
      const stopLeaseHeartbeat = startCommandLeaseHeartbeat({
        commandId: row.id,
        renew: async id => request("rpc/evo_heartbeat_command", { p_id: id }),
        onLeaseLost: () => console.error("E.V.O. command lease was lost; completion will be accepted only if this worker still owns the running row."),
        onError: error => console.error("E.V.O. command lease heartbeat failed:", String(error?.message || error).slice(0, 200))
      });
      try {
        try {
          activeLeases = 1;
          await writeHealthHeartbeat();
          const result = await continuumExecutionClock.measure("control_command", () => execute(row));
          const completed = await request("rpc/evo_complete_command", { p_id: row.id, p_result: result, p_error: null, p_retryable: false });
          if (completed !== true) console.error("E.V.O. command completion was rejected; the lease may have expired or been recovered.");
          continuumMetrics.commandsCompleted += completed === true ? 1 : 0;
          activeLeases = 0;
          persistentStoreVerified = true;
          await writeHealthHeartbeat();
          if (dmpBackgroundBridge && Date.now() - lastDmpCycleAt >= 60_000) {
            lastDmpCycleAt = Date.now();
            try {
              const dmpResult = await continuumExecutionClock.measure("dmp_recovery", () => dmpBackgroundBridge.runActive({ maxSprintsPerCycle: 3 }));
              if (dmpResult.processed) {
                continuumMetrics.dmpSprintsProcessed += dmpResult.processed;
                console.log("ASTRION DMP resumed " + dmpResult.processed + " active sprint(s).");
              }
            } catch (error) {
              console.error("ASTRION DMP recovery cycle blocked:", String(error?.message || error).slice(0, 300));
            }
          }
        } catch (error) {
          const message = String(error?.message || error).slice(0, 500);
          continuumMetrics.commandsFailed += 1;
          const completed = await request("rpc/evo_complete_command", { p_id: row.id, p_result: null, p_error: message, p_retryable: isRetryableControlFailure(row.command, error) });
          if (completed !== true) console.error("E.V.O. command failure could not be recorded because its lease is no longer active.");
          activeLeases = 0;
          persistentStoreVerified = true;
          await writeHealthHeartbeat();
        }
      } finally {
        await stopLeaseHeartbeat();
      }
    } catch (error) {
      persistentStoreVerified = false;
      await writeHealthHeartbeat().catch(() => {});
      console.error("E.V.O. control poll failed:", String(error?.message || error).slice(0, 200));
      await sleep(5000);
    }
  }
  console.log("ASTRION E.V.O. hosted worker reached its safe stop window; no new command will be claimed.");
} catch (error) {
  workerRunError = error;
  throw error;
} finally {
  const activeExecution = continuumExecutionClock.snapshot();
  if (continuumSessionStarted) {
    try {
      await recordContinuumEvent(workerRunError ? "interrupted" : "completed", {
        endCriteria: workerRunError
          ? "The worker exited unexpectedly after an uncaught runtime error."
          : "The bounded worker loop exited through its controlled shutdown path.",
        outcome: workerRunError ? "uncaught_worker_error" : (shuttingDown ? "controlled_signal_shutdown" : "bounded_runtime_window_reached"),
        exactInterruptionTimeKnown: false,
        errorName: workerRunError?.name || null,
        errorCode: workerRunError?.code || null,
        startedAt: new Date(workerStartedAt).toISOString(),
        endedAt: new Date().toISOString(),
        durationMs: Date.now() - workerStartedAt,
        workflowRunUrl: process.env.GITHUB_RUN_ID && process.env.GITHUB_REPOSITORY
          ? (process.env.GITHUB_SERVER_URL || "https://github.com") + "/" + process.env.GITHUB_REPOSITORY + "/actions/runs/" + process.env.GITHUB_RUN_ID
          : null,
        runnerOs: process.env.RUNNER_OS || null,
        runnerName: process.env.RUNNER_NAME || null,
        runnerArch: process.arch,
        nodeVersion: process.version,
        resourceConsumption: {
          wallClockMs: Date.now() - workerStartedAt,
          configuredMaxRuntimeMs: MAX_RUNTIME_MS,
          runnerCostMeasured: false,
          providerSpendMeasured: false,
          usageQuotaRemainingKnown: false,
          activeExecutionTimeMeasured: activeExecution.activeExecutionTimeMeasured,
          activeExecutionTimeMs: activeExecution.activeExecutionTimeMs,
          activeExecutionOperationCount: activeExecution.operationCount,
          activeExecutionMeasurement: activeExecution.method,
          activeExecutionBreakdown: activeExecution.breakdown
        },
        metrics: { ...continuumMetrics },
        nextChallengeGate: continuumChallengeReadiness,
        guardianHealthyAtEnd: guardianAvailable,
        persistentStoreVerified,
        activeLeases,
        codespaceWakeAttempted: false,
        paidFallbackAuthorized: false,
        independentlyVerified: false,
        evidenceNote: "Session metrics describe this invocation only; they do not prove mission completion or an endurance record."
      });
    } catch (error) {
      console.error("ASTRION CONTINUUM completion event failed; next invocation will classify the open record as interrupted:", String(error?.message || error).slice(0, 220));
    }
  }
  await stopPresenceHeartbeat();
  clearInterval(heartbeatTimer);
  await unlink(WORKER_PIDFILE).catch(() => {});
  await unlink(HEALTHFILE).catch(() => {});
  await dmpGuardianProcess?.stop();
}
