import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { EngineeringTaskStore } from "./engineering-store.mjs";
import { advanceEngineeringTask } from "./engineering-lifecycle.mjs";
import { readEngineeringTaskSnapshots } from "./engineering-source-reader.mjs";
import { generateCodeTask, repairCodeTask } from "./autonomous-agent.mjs";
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

function selectRelevantPaths(paths, objective) {
  const stop = new Set(["about","after","also","and","are","build","create","from","into","make","need","that","the","this","with","work"]);
  const tokens = String(objective || "").toLowerCase().match(/[a-z0-9]{4,}/g)?.filter(token => !stop.has(token)) || [];
  const candidates = paths.filter(file =>
    /\.(?:mjs|js|ts|tsx|jsx|html|sql|md)$/.test(file) &&
    !/(?:^|\/)(?:node_modules|dist|build|coverage|vendor)(?:\/|$)/.test(file)
  );
  return candidates.map(file => ({
    file,
    score: tokens.reduce((score, token) => score + (file.toLowerCase().includes(token) ? 3 : 0), 0) +
      (file.startsWith("evo/code-agent/") ? 1 : 0)
  })).sort((a, b) => b.score - a.score || a.file.localeCompare(b.file))
    .slice(0, 20).map(item => item.file);
}

export function createHostedLifecycleAdapter({
  env = process.env,
  store,
  resolveBaseSha = resolveRemoteBranchSha,
  execFileImpl = execFile,
  generateProposal = ({ goal, files }) => generateCodeTask({ goal, files, env }),
  generateRepairProposal = args => repairCodeTask({ ...args, env }),
  cwd = env.ASTRION_WORKSPACE_ROOT || env.GITHUB_WORKSPACE || process.cwd()
} = {}) {
  if (!store) throw new Error("Hosted lifecycle adapter requires durable task storage.");
  return async ({ stored, store: leasedStore, readStore = store, signal } = {}) => {
    const readOnlyStore = {
      get: taskId => {
        if (typeof readStore?.get !== "function") throw new Error("Durable task reads are unavailable for source verification.");
        return readStore.get(taskId);
      },
      save: (snapshot, expectedRevision) => leasedStore.save(snapshot, expectedRevision)
    };
    return advanceEngineeringTask({
      stored,
      store: leasedStore,
      provider: env.ASTRION_EVO_PROVIDER || "groq",
      freeProviderConfirmed: env.ASTRION_EVO_FREE_PROVIDER_CONFIRMED === "true",
      estimatedCostUsd: 0,
      inspectRepository: async ({ task }) => {
        const currentSha = await resolveBaseSha(task.baseRef, { signal, cwd, execFileImpl });
        if (currentSha !== task.baseSha) {
          const error = new Error("The task base ref moved after registration.");
          error.code = "EVO_BASE_REF_MOVED";
          throw error;
        }
        const tree = await execFileImpl("git", [
          "ls-tree", "-r", "--name-only", task.baseSha, "--",
          "agents", "evo", "product", "research", "prototype"
        ], {
          cwd, timeout: 15_000, maxBuffer: 1_000_000, encoding: "utf8",
          windowsHide: true, ...(signal ? { signal } : {})
        });
        const paths = selectRelevantPaths(String(tree.stdout || "").split("\n").filter(Boolean), task.objective);
        return {
          baseSha: task.baseSha,
          summary: "Inspected " + paths.length + " allowlisted source and documentation paths at the exact registered base commit.",
          relevantFiles: paths
        };
      },
      generatePlan: async ({ task, inspection }) => [
        { id: "inspect", kind: "inspect", description: "Inspect the task scope and " + (inspection?.relevantFiles?.length || 0) + " pinned repository files." },
        { id: "proposal", kind: "code_generate", description: "Prepare a bounded source-hash-bound proposal for: " + task.objective.slice(0, 350) },
        { id: "test", kind: "test", description: "Run only fixed, isolated regression suites selected from the changed roots." },
        { id: "review", kind: "review", description: "Present exact diff and test evidence for owner review." }
      ],
      readSnapshots: async ({ task, paths }) => {
        const source = await readEngineeringTaskSnapshots({
          payload: { taskId: task.taskId, paths },
          requestedBy: task.requestedBy,
          store: readOnlyStore,
          resolveBaseSha: ref => resolveBaseSha(ref, { signal, cwd, execFileImpl }),
          readBlob: async ({ baseSha, path: filePath }) => {
            const result = await execFileImpl("git", ["show", baseSha + ":" + filePath], {
              cwd, timeout: 10_000, maxBuffer: 220_000, encoding: "utf8",
              windowsHide: true, ...(signal ? { signal } : {})
            });
            return String(result.stdout || "");
          }
        });
        return source.files;
      },
      generateProposal,
      generateRepairProposal
    });
  };
}

export async function runHostedEngineeringOnce({
  env = process.env,
  createStore = options => new EngineeringTaskStore(options),
  processTask = processOneLeasedEngineeringTask,
  workspace = { createWorkspaceTask, removeWorkspaceTask },
  runTests = runWorkspaceTests,
  resolveBaseSha = resolveRemoteBranchSha,
  advanceLifecycle = null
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

  const lifecycle = advanceLifecycle || createHostedLifecycleAdapter({ env, store, resolveBaseSha });
  const result = await processTask({
    store,
    workerId,
    workspace,
    runTests,
    resolveBaseSha,
    advanceLifecycle: lifecycle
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
  providerCallsRequireExplicitZeroCostConfirmation: true,
  commits: false,
  pushes: false,
  createsPullRequests: false,
  merges: false,
  deploys: false
});
