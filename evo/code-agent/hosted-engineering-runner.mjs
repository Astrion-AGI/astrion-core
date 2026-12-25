import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { EngineeringTaskStore } from "./engineering-store.mjs";
import { processOneLeasedEngineeringTask } from "./hosted-engineering-worker.mjs";
import {
  createWorkspaceTask,
  removeWorkspaceTask,
  runWorkspaceTests
} from "./workspace-agent.mjs";

const execFile = promisify(execFileCallback);
const SHA = /^[a-f0-9]{40}$/i;
const WORKER_ID = /^[a-z0-9][a-z0-9._-]{2,63}$/;

function makeWorkerId(env) {
  const runId = String(env.GITHUB_RUN_ID || "local");
  const attempt = String(env.GITHUB_RUN_ATTEMPT || "1");
  const value = "gha-" + runId + "-" + attempt;
  if (!WORKER_ID.test(value)) throw new Error("The hosted engineering invocation identity is invalid.");
  return value;
}

export async function resolveRemoteBranchSha(baseRef, {
  signal,
  execFileImpl = execFile,
  cwd = process.env.ASTRION_WORKSPACE_ROOT || process.env.GITHUB_WORKSPACE || process.cwd()
} = {}) {
  if (typeof baseRef !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(baseRef) ||
      baseRef.includes("..") || baseRef.includes("//") || baseRef.endsWith("/")) {
    throw new Error("The hosted engineering task base ref is invalid.");
  }
  const remoteRef = "refs/heads/" + baseRef;
  const result = await execFileImpl("git", ["ls-remote", "--exit-code", "origin", remoteRef], {
    cwd,
    timeout: 15_000,
    maxBuffer: 4_096,
    encoding: "utf8",
    windowsHide: true,
    ...(signal ? { signal } : {})
  });
  const sha = String(result.stdout || "").trim().split(/\s+/)[0];
  if (!SHA.test(sha)) throw new Error("The hosted engineering base ref could not be resolved to an exact commit.");

  // ls-remote proves the server-side SHA but does not populate the local
  // remote-tracking ref required by createWorkspaceTask. Fetch only this
  // validated branch, then verify the fetched ref still matches that SHA.
  const trackingRef = "refs/remotes/origin/" + baseRef;
  await execFileImpl("git", ["fetch", "--no-tags", "--depth=1", "origin", remoteRef + ":" + trackingRef], {
    cwd,
    timeout: 30_000,
    maxBuffer: 8_192,
    encoding: "utf8",
    windowsHide: true,
    ...(signal ? { signal } : {})
  });
  const fetched = await execFileImpl("git", ["rev-parse", "--verify", trackingRef], {
    cwd,
    timeout: 10_000,
    maxBuffer: 4_096,
    encoding: "utf8",
    windowsHide: true,
    ...(signal ? { signal } : {})
  });
  const fetchedSha = String(fetched.stdout || "").trim();
  if (!SHA.test(fetchedSha) || fetchedSha.toLowerCase() !== sha.toLowerCase()) {
    throw new Error("The fetched hosted engineering base ref changed during resolution; execution stopped.");
  }
  return sha.toLowerCase();
}

/**
 * Runs at most one already-approved engineering task.
 * Database compatibility is proven before the worker can attempt a claim.
 * The feature flag is checked here as defense in depth even though the
 * scheduled workflow also skips the job while the flag is disabled.
 */
export async function runHostedEngineeringOnce({
  env = process.env,
  createStore = options => new EngineeringTaskStore(options),
  processTask = processOneLeasedEngineeringTask,
  workspace = { createWorkspaceTask, removeWorkspaceTask },
  runTests = runWorkspaceTests,
  resolveBaseSha = resolveRemoteBranchSha
} = {}) {
  if (env.ASTRION_EVO_HOSTED_ENGINEERING_ENABLED !== "true") {
    return { disabled: true, processed: false };
  }
  if (typeof env.ASTRION_SUPABASE_URL !== "string" || !env.ASTRION_SUPABASE_URL.trim() ||
      typeof env.ASTRION_SUPABASE_BACKEND_KEY !== "string" || !env.ASTRION_SUPABASE_BACKEND_KEY.trim()) {
    throw new Error("Hosted engineering is enabled but server-side Supabase credentials are unavailable.");
  }
  if (typeof createStore !== "function" || typeof processTask !== "function" ||
      !workspace || typeof workspace.createWorkspaceTask !== "function" ||
      typeof workspace.removeWorkspaceTask !== "function" ||
      typeof runTests !== "function" || typeof resolveBaseSha !== "function") {
    throw new Error("The hosted engineering runtime adapters are incomplete.");
  }

  const workerId = makeWorkerId(env);
  const store = createStore({
    supabaseUrl: env.ASTRION_SUPABASE_URL,
    serviceKey: env.ASTRION_SUPABASE_BACKEND_KEY
  });
  if (!store || typeof store.checkSchemaCompatibility !== "function") {
    throw new Error("E.V.O. database compatibility preflight is unavailable; hosted engineering stopped before task claim.");
  }
  await store.checkSchemaCompatibility();

  const result = await processTask({
    store,
    workerId,
    workspace,
    runTests,
    resolveBaseSha
  });

  if (!result || result.processed !== true) {
    return { disabled: false, processed: false };
  }
  return {
    disabled: false,
    processed: true,
    taskId: result.taskId,
    status: result.status,
    leaseReleased: result.leaseReleased === true,
    recoveryReason: typeof result.recovery?.reason === "string" ? result.recovery.reason : null
  };
}

async function main() {
  const result = await runHostedEngineeringOnce();
  if (result.disabled) {
    process.stdout.write("E.V.O. hosted engineering is disabled; no task was claimed.\n");
    return;
  }
  process.stdout.write(JSON.stringify(result) + "\n");
}

const isMain = process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  main().catch(error => {
    process.stderr.write("E.V.O. hosted engineering stopped safely: " +
      String(error?.message || "unknown runtime error").slice(0, 300) + "\n");
    process.exitCode = 1;
  });
}

export const HOSTED_ENGINEERING_RUNNER_POLICY = Object.freeze({
  maxTasksPerInvocation: 1,
  requiresExplicitFeatureFlag: true,
  requiresServerSideSupabaseCredential: true,
  requiresDatabaseSchemaCompatibilityPreflight: true,
  providerCalls: false,
  commits: false,
  pushes: false,
  createsPullRequests: false,
  merges: false,
  deploys: false
});
