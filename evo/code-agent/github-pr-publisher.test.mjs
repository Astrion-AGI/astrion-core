import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  buildEngineeringPullRequestBranch,
  publishEngineeringPullRequest
} from "./github-pr-publisher.mjs";
import { validateCodeTask } from "./write-policy.mjs";

const owner = "owner-123";
const baseRef = "feat/astrion-racing-foundation";
const baseSha = "a".repeat(40);
const token = "test-token-which-is-long-enough-for-validation";
const now = Date.now();

function makeTask(overrides = {}) {
  const proposal = validateCodeTask({
    objective: "Add a small tested E.V.O. capability",
    files: [{
      path: "evo/code-agent/publisher-fixture.mjs",
      operation: "create",
      content: "export const publisherFixture = true;\n"
    }]
  });
  const hash = createHash("sha256").update(JSON.stringify(proposal)).digest("hex");
  return {
    taskId: "task-12345678-abcd-efgh",
    repository: "Astrion-AGI/astrion-core",
    state: "ready_for_review",
    requestedBy: owner,
    objective: proposal.objective,
    baseRef,
    baseSha,
    proposal,
    proposalHash: hash,
    approvals: [{
      scope: "publish-pull-request",
      approvedBy: owner,
      taskHash: hash,
      baseRef,
      baseSha,
      expiresAt: now + 60_000,
      consumed: true,
      consumedAt: new Date(now - 1000).toISOString()
    }],
    result: {
      hostedExecution: {
        testsPassed: true,
        tests: [{ suite: "code-agent", passed: true }, { suite: "browser-agent", passed: true }]
      }
    },
    ...overrides
  };
}

function response(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 404 ? "Not Found" : "OK",
    async json() { return data; }
  };
}

function successfulFetch(task) {
  const branch = buildEngineeringPullRequestBranch(task);
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ url, method, body });
    if (url.includes("/branches/")) return response({ commit: { sha: task.baseSha } });
    if (url.includes("/pulls?head=")) return response([]);
    if (url.includes("/git/ref/heads/")) return response(null, 404);
    if (url.includes("/git/commits/" + task.baseSha)) return response({ tree: { sha: "b".repeat(40) } });
    if (url.includes("/contents/")) return response(null, 404);
    if (url.endsWith("/git/blobs")) return response({ sha: "c".repeat(40) });
    if (url.endsWith("/git/trees")) return response({ sha: "d".repeat(40) });
    if (url.endsWith("/git/commits")) return response({ sha: "e".repeat(40) });
    if (url.endsWith("/git/refs")) return response({ ref: "refs/heads/" + branch });
    if (url.endsWith("/pulls")) return response({
      number: 42,
      html_url: "https://github.com/Astrion-AGI/astrion-core/pull/42",
      head: { sha: "e".repeat(40) },
      draft: true
    });
    throw new Error("Unexpected mock GitHub request: " + method + " " + url);
  };
  return { fetchImpl, calls };
}

test("publishes a draft PR only after consumed exact owner approval and passing tests", async () => {
  const task = makeTask();
  const { fetchImpl, calls } = successfulFetch(task);
  const result = await publishEngineeringPullRequest({ task, token, fetchImpl, now });
  assert.equal(result.number, 42);
  assert.equal(result.url, "https://github.com/Astrion-AGI/astrion-core/pull/42");
  assert.equal(result.branch, buildEngineeringPullRequestBranch(task));
  assert.equal(result.baseSha, baseSha);
  assert.equal(result.draft, true);
  const prCall = calls.find(call => call.method === "POST" && call.url.endsWith("/pulls"));
  assert.equal(prCall.body.draft, true);
  assert.equal(prCall.body.base, baseRef);
  assert.match(prCall.body.body, /ASTRION_EVO_TASK=task-12345678-abcd-efgh/);
  assert.match(prCall.body.body, new RegExp("ASTRION_EVO_PROPOSAL=" + task.proposalHash));
  assert.ok(calls.every(call => call.method === "GET" || call.method === "POST"));
  assert.equal(calls.some(call => call.url.includes("/merge")), false);
});

test("rejects publication without a consumed owner approval before calling GitHub", async () => {
  const task = makeTask({ approvals: [] });
  let calls = 0;
  await assert.rejects(
    publishEngineeringPullRequest({ task, token, fetchImpl: async () => { calls++; return response({}); }, now }),
    /one-time owner approval/
  );
  assert.equal(calls, 0);
});

test("rejects a moved base branch before creating any Git objects", async () => {
  const task = makeTask();
  let writes = 0;
  const fetchImpl = async (url, options = {}) => {
    if (options.method === "POST") writes++;
    return response({ commit: { sha: "f".repeat(40) } });
  };
  await assert.rejects(publishEngineeringPullRequest({ task, token, fetchImpl, now }), /base branch moved/);
  assert.equal(writes, 0);
});

test("rejects stale file snapshots before creating blobs or commits", async () => {
  const proposal = validateCodeTask({
    objective: "Update a pinned file",
    files: [{
      path: "evo/code-agent/publisher-fixture.mjs",
      operation: "update",
      expectedSha: "1".repeat(40),
      content: "export const publisherFixture = false;\n"
    }]
  });
  const hash = createHash("sha256").update(JSON.stringify(proposal)).digest("hex");
  const task = makeTask({
    proposal,
    proposalHash: hash,
    approvals: [{
      scope: "publish-pull-request", approvedBy: owner, taskHash: hash,
      baseRef, baseSha, expiresAt: now + 60_000, consumed: true,
      consumedAt: new Date(now - 1000).toISOString()
    }]
  });
  let writes = 0;
  const fetchImpl = async (url, options = {}) => {
    if (options.method === "POST") writes++;
    if (url.includes("/branches/")) return response({ commit: { sha: baseSha } });
    if (url.includes("/pulls?head=")) return response([]);
    if (url.includes("/git/ref/heads/")) return response(null, 404);
    if (url.includes("/contents/")) return response({ sha: "2".repeat(40) });
    throw new Error("Unexpected request: " + url);
  };
  await assert.rejects(publishEngineeringPullRequest({ task, token, fetchImpl, now }), /changed since its source snapshot/);
  assert.equal(writes, 0);
});

test("returns an existing matching PR idempotently without creating a new commit", async () => {
  const task = makeTask();
  const branch = buildEngineeringPullRequestBranch(task);
  let writes = 0;
  const fetchImpl = async (url, options = {}) => {
    if (options.method === "POST") writes++;
    if (url.includes("/branches/")) return response({ commit: { sha: baseSha } });
    if (url.includes("/pulls?head=")) return response([{
      number: 43,
      html_url: "https://github.com/Astrion-AGI/astrion-core/pull/43",
      head: { ref: branch, sha: "9".repeat(40) },
      base: { ref: baseRef },
      body: "ASTRION_EVO_TASK=" + task.taskId + "\nASTRION_EVO_PROPOSAL=" + task.proposalHash,
      draft: true
    }]);
    throw new Error("Unexpected request: " + url);
  };
  const result = await publishEngineeringPullRequest({ task, token, fetchImpl, now });
  assert.equal(result.number, 43);
  assert.equal(result.alreadyPublished, true);
  assert.equal(writes, 0);
});

test("refuses to reuse a deterministic branch that contains unrelated content", async () => {
  const task = makeTask();
  let writes = 0;
  const fetchImpl = async (url, options = {}) => {
    if (options.method === "POST") writes++;
    if (url.includes("/branches/")) return response({ commit: { sha: baseSha } });
    if (url.includes("/pulls?head=")) return response([]);
    if (url.includes("/git/ref/heads/")) return response({ object: { sha: "8".repeat(40) } });
    if (url.includes("/git/commits/")) return response({ message: "unrelated commit", parents: [{ sha: baseSha }] });
    throw new Error("Unexpected request: " + url);
  };
  await assert.rejects(publishEngineeringPullRequest({ task, token, fetchImpl, now }), /refusing to overwrite/);
  assert.equal(writes, 0);
});
