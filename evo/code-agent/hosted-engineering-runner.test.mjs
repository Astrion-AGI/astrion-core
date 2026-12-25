import test from "node:test";
import assert from "node:assert/strict";
import { createEngineeringTask, transitionEngineeringTask, attachEngineeringPlan } from "./engineering-orchestrator.mjs";
import {
  runHostedEngineeringOnce,
  resolveRemoteBranchSha,
  createHostedLifecycleAdapter,
  HOSTED_ENGINEERING_RUNNER_POLICY
} from "./hosted-engineering-runner.mjs";

const env = {
  ASTRION_EVO_HOSTED_ENGINEERING_ENABLED: "true",
  ASTRION_SUPABASE_URL: "https://example.supabase.co",
  ASTRION_SUPABASE_BACKEND_KEY: "server-only-test-secret",
  GITHUB_RUN_ID: "1234567890",
  GITHUB_RUN_ATTEMPT: "2"
};

test("does not construct storage or claim work while hosted engineering is disabled", async () => {
  let constructed = 0;
  let processed = 0;
  const result = await runHostedEngineeringOnce({
    env: { ...env, ASTRION_EVO_HOSTED_ENGINEERING_ENABLED: "false" },
    createStore: () => { constructed++; },
    processTask: async () => { processed++; }
  });
  assert.deepEqual(result, { disabled: true, processed: false });
  assert.equal(constructed, 0);
  assert.equal(processed, 0);
});

test("requires server-side credentials before constructing a worker", async () => {
  await assert.rejects(runHostedEngineeringOnce({
    env: { ASTRION_EVO_HOSTED_ENGINEERING_ENABLED: "true" },
    createStore: () => ({})
  }), /server-side Supabase credentials/);
});

test("requires schema compatibility proof before the worker can claim a task", async () => {
  let processed = 0;
  await assert.rejects(runHostedEngineeringOnce({
    env,
    createStore: () => ({ checkSchemaCompatibility: async () => { throw new Error("schema mismatch"); } }),
    processTask: async () => { processed++; }
  }), /schema mismatch/);
  assert.equal(processed, 0);
});

test("fails closed when the compatibility preflight adapter is missing", async () => {
  let processed = 0;
  await assert.rejects(runHostedEngineeringOnce({
    env,
    createStore: () => ({}),
    processTask: async () => { processed++; }
  }), /preflight is unavailable/);
  assert.equal(processed, 0);
});

test("processes at most one approved task after compatibility is proven", async () => {
  const calls = { store: null, worker: null, preflight: 0 };
  const store = {
    marker: "private-store",
    async checkSchemaCompatibility() { calls.preflight++; return true; }
  };
  const workspace = {
    async createWorkspaceTask() {},
    async removeWorkspaceTask() {}
  };
  const result = await runHostedEngineeringOnce({
    env,
    createStore: options => {
      calls.store = options;
      return store;
    },
    processTask: async args => {
      calls.worker = args;
      assert.equal(typeof args.advanceLifecycle, "function");
      return {
        processed: true, taskId: "task-runner-0001", status: "blocked",
        leaseReleased: true, recovery: { reason: "lease_history_incomplete" },
        execution: { private: "must not escape" }
      };
    },
    workspace,
    runTests: async () => ({ passed: true }),
    resolveBaseSha: async () => "a".repeat(40)
  });
  assert.equal(calls.preflight, 1);
  assert.equal(calls.store.supabaseUrl, env.ASTRION_SUPABASE_URL);
  assert.equal(calls.store.serviceKey, env.ASTRION_SUPABASE_BACKEND_KEY);
  assert.equal(calls.worker.store, store);
  assert.equal(calls.worker.workerId, "gha-1234567890-2");
  assert.equal(calls.worker.workspace, workspace);
  assert.deepEqual(result, {
    disabled: false, processed: true, taskId: "task-runner-0001",
    status: "blocked", leaseReleased: true,
    recoveryReason: "lease_history_incomplete"
  });
  assert.equal(JSON.stringify(result).includes("private-store"), false);
  assert.equal(JSON.stringify(result).includes("server-only-test-secret"), false);
});

test("does not claim a task when the queue is empty", async () => {
  const result = await runHostedEngineeringOnce({
    env,
    createStore: () => ({ checkSchemaCompatibility: async () => true }),
    processTask: async () => ({ processed: false }),
    workspace: { createWorkspaceTask() {}, removeWorkspaceTask() {} },
    runTests: async () => ({}),
    resolveBaseSha: async () => ""
  });
  assert.deepEqual(result, { disabled: false, processed: false });
});

test("fetches and verifies only the exact safe remote branch approved for hosted execution", async () => {
  const calls = [];
  const sha = "b".repeat(40);
  const result = await resolveRemoteBranchSha("feat/astrion-racing-foundation", {
    cwd: "/repo",
    execFileImpl: async (...input) => {
      calls.push(input);
      if (input[1][0] === "ls-remote") {
        return { stdout: sha + "\trefs/heads/feat/astrion-racing-foundation\n" };
      }
      if (input[1][0] === "rev-parse") return { stdout: sha + "\n" };
      return { stdout: "" };
    }
  });
  assert.equal(result, sha);
  assert.deepEqual(calls.map(call => call[1]), [
    ["ls-remote", "--exit-code", "origin", "refs/heads/feat/astrion-racing-foundation"],
    ["fetch", "--no-tags", "--depth=1", "origin", "refs/heads/feat/astrion-racing-foundation:refs/remotes/origin/feat/astrion-racing-foundation"],
    ["rev-parse", "--verify", "refs/remotes/origin/feat/astrion-racing-foundation"]
  ]);

  await assert.rejects(resolveRemoteBranchSha("../main", {
    execFileImpl: async () => { throw new Error("must not execute"); }
  }), /base ref is invalid/);
  await assert.rejects(resolveRemoteBranchSha("feat/not-found", {
    execFileImpl: async () => ({ stdout: "not-a-sha\trefs/heads/feat/not-found" })
  }), /exact commit/);
  await assert.rejects(resolveRemoteBranchSha("feat/moved-during-fetch", {
    execFileImpl: async (...input) => input[1][0] === "ls-remote"
      ? { stdout: sha + "\trefs/heads/feat/moved-during-fetch" }
      : input[1][0] === "rev-parse" ? { stdout: "c".repeat(40) } : { stdout: "" }
  }), /changed during resolution/);
});
test("publishes an explicit disabled-by-default, no-provider runtime contract", () => {
  assert.equal(HOSTED_ENGINEERING_RUNNER_POLICY.maxTasksPerInvocation, 1);
  assert.equal(HOSTED_ENGINEERING_RUNNER_POLICY.requiresExplicitFeatureFlag, true);
  assert.equal(HOSTED_ENGINEERING_RUNNER_POLICY.requiresDatabaseSchemaCompatibilityPreflight, true);
  assert.equal(HOSTED_ENGINEERING_RUNNER_POLICY.providerCalls, false);
  assert.equal(HOSTED_ENGINEERING_RUNNER_POLICY.pushes, false);
  assert.equal(HOSTED_ENGINEERING_RUNNER_POLICY.deploys, false);
});

test("hosted lifecycle adapter inspects only the exact pinned Git tree", async () => {
  const baseSha = "a".repeat(40);
  let task = createEngineeringTask({
    taskId: "task-runner-life-001",
    objective: "Improve the E.V.O. engineering orchestrator.",
    requestedBy: "owner-123",
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha
  });
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "fixture", message: "Inspect.", at: "2026-12-25T12:00:01.000Z" });
  const saves = [];
  const store = {
    async get() { return { snapshot: task, requested_by: "owner-123", revision: task.revision }; }
  };
  const leasedStore = {
    async save(next, revision) {
      assert.equal(revision, task.revision);
      saves.push(next);
      return { snapshot: next, revision: next.revision };
    }
  };
  const adapter = createHostedLifecycleAdapter({
    env: { GITHUB_WORKSPACE: "/repo", ASTRION_EVO_FREE_PROVIDER_CONFIRMED: "false" },
    store,
    resolveBaseSha: async ref => {
      assert.equal(ref, task.baseRef);
      return baseSha;
    },
    execFileImpl: async (command, args) => {
      assert.equal(command, "git");
      assert.deepEqual(args.slice(0, 4), ["ls-tree", "-r", "--name-only", baseSha]);
      return { stdout: "evo/code-agent/engineering-orchestrator.mjs\nevo/code-agent/engineering-orchestrator.test.mjs\n" };
    },
    cwd: "/repo"
  });
  const result = await adapter({
    stored: { snapshot: task, revision: task.revision },
    store: leasedStore,
    readStore: store
  });
  assert.equal(result.task.state, "planning");
  assert.equal(result.task.result.inspection.baseSha, baseSha);
  assert.deepEqual(result.task.result.inspection.relevantFiles, [
    "evo/code-agent/engineering-orchestrator.mjs",
    "evo/code-agent/engineering-orchestrator.test.mjs"
  ]);
  assert.equal(saves.length, 1);
});

test("hosted lifecycle adapter blocks a task when its base ref moved", async () => {
  const baseSha = "a".repeat(40);
  let task = createEngineeringTask({
    taskId: "task-runner-life-002",
    objective: "Inspect a pinned E.V.O. task.",
    requestedBy: "owner-123",
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha
  });
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "fixture", message: "Inspect.", at: "2026-12-25T12:00:01.000Z" });
  let saved = null;
  const adapter = createHostedLifecycleAdapter({
    env: {}, store: { get: async () => ({ snapshot: task, requested_by: "owner-123", revision: task.revision }) },
    resolveBaseSha: async () => "b".repeat(40),
    execFileImpl: async () => { throw new Error("must not inspect moved base"); }
  });
  const result = await adapter({
    stored: { snapshot: task, revision: task.revision },
    store: { save: async (next, revision) => { saved = next; return { snapshot: next, revision: next.revision }; } }
  });
  assert.equal(result.task.state, "blocked");
  assert.equal(saved.result.inspection.reason, "base_ref_moved");
});

test("hosted lifecycle adapter never calls a provider without trusted free-tier confirmation", async () => {
  const baseSha = "a".repeat(40);
  let task = createEngineeringTask({
    taskId: "task-runner-life-003",
    objective: "Prepare an E.V.O. code proposal.",
    requestedBy: "owner-123",
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha
  });
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "fixture", message: "Inspect.", at: "2026-12-25T12:00:01.000Z" });
  task = transitionEngineeringTask(task, { to: "planning", actor: "fixture", message: "Plan.", at: "2026-12-25T12:00:02.000Z" });
  task = attachEngineeringPlan(task, [{ id: "proposal", kind: "code_generate", description: "Prepare a proposal." }], { actor: "fixture", at: "2026-12-25T12:00:03.000Z" });
  let sourceReads = 0, saved = null;
  const adapter = createHostedLifecycleAdapter({
    env: { ASTRION_EVO_PROVIDER: "groq", ASTRION_EVO_FREE_PROVIDER_CONFIRMED: "false" },
    store: { get: async () => ({ snapshot: task, requested_by: "owner-123", revision: task.revision }) }
  });
  const result = await adapter({
    stored: { snapshot: task, revision: task.revision },
    store: { save: async (next, revision) => { saved = next; assert.equal(revision, task.revision); return { snapshot: next, revision: next.revision }; } },
    readStore: { get: async () => { sourceReads++; } }
  });
  assert.equal(result.advanced, true);
  assert.equal(result.task.state, "blocked");
  assert.equal(result.task.result.lifecyclePause.reason, "free_provider_and_zero_cost_not_verified");
  assert.equal(saved.state, "blocked");
  assert.equal(sourceReads, 0);
});

test("hosted lifecycle adapter passes verified source snapshots as an array to proposal generation", async () => {
  const baseSha = "a".repeat(40);
  let task = createEngineeringTask({
    taskId: "task-runner-life-004",
    objective: "Update a source file safely.",
    requestedBy: "owner-123",
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha
  });
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "fixture", message: "Inspect.", at: "2026-12-25T12:00:01.000Z" });
  task = transitionEngineeringTask(task, { to: "planning", actor: "fixture", message: "Plan.", at: "2026-12-25T12:00:02.000Z" });
  task = attachEngineeringPlan(task, [{ id: "proposal", kind: "code_generate", description: "Prepare a source-bound proposal." }], { actor: "fixture", at: "2026-12-25T12:00:03.000Z" });
  task = { ...task, result: { inspection: { baseSha, summary: "Reviewed one source file.", relevantFiles: ["evo/code-agent/lifecycle-fixture.mjs"] } } };
  const sourceContent = "export const ready = false;\n";
  let receivedFiles = null;
  const readStore = { get: async () => ({ snapshot: task, requested_by: "owner-123", revision: task.revision }) };
  const adapter = createHostedLifecycleAdapter({
    env: { ASTRION_EVO_PROVIDER: "groq", ASTRION_EVO_FREE_PROVIDER_CONFIRMED: "true" },
    store: readStore,
    resolveBaseSha: async () => baseSha,
    execFileImpl: async (command, args) => {
      assert.equal(command, "git");
      assert.equal(args[0], "show");
      assert.equal(args[1], baseSha + ":evo/code-agent/lifecycle-fixture.mjs");
      return { stdout: sourceContent };
    },
    generateProposal: async ({ goal, files }) => {
      assert.equal(goal, task.objective);
      receivedFiles = files;
      assert.equal(Array.isArray(files), true);
      return {
        objective: "Update the lifecycle fixture safely.",
        files: [{
          path: files[0].path,
          operation: "update",
          expectedSha: files[0].sha,
          content: "export const ready = true;\n"
        }]
      };
    }
  });
  let saved = null;
  const result = await adapter({
    stored: { snapshot: task, revision: task.revision },
    store: { save: async (next, revision) => { saved = next; assert.equal(revision, task.revision); return { snapshot: next, revision: next.revision }; } },
    readStore
  });
  assert.equal(receivedFiles.length, 1);
  assert.equal(receivedFiles[0].path, "evo/code-agent/lifecycle-fixture.mjs");
  assert.equal(result.task.proposal.files[0].expectedSha, receivedFiles[0].sha);
  assert.equal(saved.proposalHash, result.task.proposalHash);
});
