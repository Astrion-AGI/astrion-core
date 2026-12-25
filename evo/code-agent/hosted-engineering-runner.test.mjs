import test from "node:test";
import assert from "node:assert/strict";
import {
  runHostedEngineeringOnce,
  resolveRemoteBranchSha,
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
