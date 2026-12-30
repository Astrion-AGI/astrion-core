import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { generateReviewedCodeProposal, attachReviewedProposal } from "./coordinated-code-agent.mjs";
import {
  createEngineeringTask, transitionEngineeringTask, recordEngineeringApproval,
  consumeEngineeringApproval, getEngineeringTaskCapabilities
} from "./engineering-orchestrator.mjs";

const sourceContent = "extends Node3D\nvar steering_sign := 1.0\n";
const sourceSha = createHash("sha1").update(Buffer.concat([
  Buffer.from("blob " + Buffer.byteLength(sourceContent, "utf8") + "\0"),
  Buffer.from(sourceContent, "utf8")
])).digest("hex");
const proposal = {
  objective: "Correct the driver-left steering basis.",
  files: [{
    path: "games/astrion-racing/scripts/lab/bicycle_dynamics.gd",
    operation: "update",
    expectedSha: sourceSha,
    content: "extends Node3D\nvar steering_sign := -1.0\n"
  }]
};
const engineeringPlan = { steps: [
  { id: "inspect", kind: "inspect", description: "Inspect the exact Racing source snapshot and test evidence." },
  { id: "generate", kind: "code_generate", description: "Generate one bounded source-bound code proposal." },
  { id: "test", kind: "test", description: "Run deterministic Godot racing regressions for the changed files." },
  { id: "review", kind: "review", description: "Review the final diff and test evidence before owner approval." }
] };
const approvedReview = {
  approvedForHumanReview: true,
  summary: "The bounded change matches the inspected source and preserves the owner gate.",
  disagreements: [], corrections: [], missingEvidence: [], safetyConcerns: [], recommendedNextSteps: []
};
const env = {
  ASTRION_GROQ_API_KEY: "groq-test-key",
  ASTRION_GROQ_FREE_TIER_CONFIRMED: "true",
  ASTRION_OPENROUTER_API_KEY: "openrouter-test-key",
  ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true",
  ASTRION_CLOD_API_KEY: "clod-test-key",
  ASTRION_CLOD_FREE_TIER_CONFIRMED: "true",
  ASTRION_CLOUDFLARE_API_TOKEN: "cloudflare-test-token",
  ASTRION_CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED: "true"
};
function response(value) {
  return { ok: true, async json() { return { choices: [{ message: { content: JSON.stringify(value) } }] }; } };
}
function snapshot() {
  return {
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation",
    baseSha: "b".repeat(40),
    files: [{ path: "games/astrion-racing/scripts/lab/bicycle_dynamics.gd", sha: sourceSha, content: sourceContent }]
  };
}
async function makeStore() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "astrion-reviewed-code-"));
  return {
    dir,
    store: (await import("../browser-agent/multi-ai-coordinator.mjs")).createCoordinatorStore({
      filePath: path.join(dir, "ledger.jsonl"),
      usagePath: path.join(dir, "clod-usage.jsonl"),
      cloudflareUsagePath: path.join(dir, "cloudflare-usage.jsonl")
    })
  };
}
function mockFetch(reviewOverrides = {}, groqProposal = proposal, planner = engineeringPlan) {
  const calls = [];
  return {
    calls,
    fetchImpl: async (url, options) => {
      const host = new URL(url).hostname;
      calls.push({ host, body: JSON.parse(options.body) });
      const system = options.body ? JSON.parse(options.body).messages[0].content : "";
      if (host === "api.groq.com") {
        return response(system.includes("engineering task planner") ? planner : groqProposal);
      }
      if (host === "api.cloudflare.com" &&
          (system.includes("engineering task planner") || system.includes("autonomous software engineering assistant"))) {
        return response(system.includes("engineering task planner") ? planner : groqProposal);
      }
      const output = { ...approvedReview, ...(reviewOverrides[host] || {}) };
      return response(output);
    }
  };
}
function planningTask() {
  let task = createEngineeringTask({
    taskId: "racing-task-001",
    objective: "Fix the reported steering direction in ASTRION Racing.",
    requestedBy: "owner-123",
    repository: "Astrion-AGI/astrion-core",
    baseRef: "feat/astrion-racing-foundation"
  });
  task = transitionEngineeringTask(task, { to: "inspecting", actor: "evo-worker", message: "Inspected source." });
  return transitionEngineeringTask(task, { to: "planning", actor: "evo-worker", message: "Planning complete." });
}

test("four providers review the exact code proposal and bind it into owner approval", async () => {
  const { dir, store } = await makeStore();
  const mock = mockFetch();
  try {
    const record = await generateReviewedCodeProposal({
      task: {
        domain: "racing",
        objective: "Correct the left/right steering direction using the inspected source.",
        context: "Godot Android racing game; preserve deterministic handling and Galaxy A07 performance.",
        evidence: ["Founder reported inverted left/right touch steering."]
      },
      sourceSnapshot: snapshot(), env, store, fetchImpl: mock.fetchImpl
    });
    assert.equal(mock.calls.length, 5);
    assert.deepEqual(mock.calls.map(call => call.host).sort(), [
      "api.clod.io", "api.cloudflare.com", "api.groq.com", "api.groq.com", "openrouter.ai"
    ].sort());
    const reviewerInputs = mock.calls.filter(call => call.host !== "api.groq.com")
      .map(call => call.body.messages[1].content);
    assert.equal(new Set(reviewerInputs).size, 1, "all reviewers must inspect identical source and proposal bytes");
    const input = JSON.parse(reviewerInputs[0]);
    assert.equal(input.proposalHash, record.proposalHash);
    assert.equal(input.planHash, record.planHash);
    assert.equal(input.reviewedArtifactHash, record.reviewedArtifactHash);
    assert.equal(input.sourceSnapshotHash, record.sourceSnapshotHash);
    assert.equal(record.status, "reviewed_pending_owner");
    assert.throws(() => attachReviewedProposal(planningTask(), { ...record, evidence: ["altered evidence"] }, { actor: "evo-worker" }), /evidence hash/);
    assert.equal(record.plan.length, 4);
    assert.equal(record.authority.mayWriteFiles, false);
    assert.equal(record.authority.mayExecute, false);
    assert.equal(record.authority.mayApprove, false);

    let task = attachReviewedProposal(planningTask(), record, { actor: "evo-worker" });
    assert.equal(task.proposalHash, record.proposalHash);
    assert.equal(task.sourceSnapshotHash, record.sourceSnapshotHash);
    assert.equal(task.proposalBaseSha, record.baseSha);
    assert.equal(task.reviewedArtifactHash, record.reviewedArtifactHash);
    assert.equal(task.reviewRecordId, record.id);
    assert.throws(() => getEngineeringTaskCapabilities({ ...task, plan: task.plan.map((step, index) => index === 0 ? { ...step, description: "Changed after review." } : step) }), /reviewed artifact hash/);
    assert.throws(() => attachReviewedProposal({ ...planningTask(), baseRef: "main" }, record, { actor: "evo-worker" }), /exact reviewed repository and base ref/);
    assert.equal(getEngineeringTaskCapabilities(task).canRequestApproval, true);
    task = transitionEngineeringTask(task, { to: "awaiting_approval", actor: "evo-worker", message: "Reviewed proposal ready for owner." });
    assert.throws(() => recordEngineeringApproval(task, {
      approvedBy: "owner-123", taskHash: task.proposalHash, baseSha: "c".repeat(40), reviewedArtifactHash: record.reviewedArtifactHash,
      expiresAt: Date.now() + 60_000
    }), /exact reviewed base commit/);
    assert.throws(() => recordEngineeringApproval(task, {
      approvedBy: "owner-123", taskHash: task.proposalHash, baseSha: record.baseSha,
      reviewedArtifactHash: "c".repeat(64), expiresAt: Date.now() + 60_000
    }), /exact reviewed plan, source and code artifact/);
    task = recordEngineeringApproval(task, {
      approvedBy: "owner-123", taskHash: task.proposalHash, baseSha: record.baseSha, reviewedArtifactHash: record.reviewedArtifactHash,
      expiresAt: Date.now() + 60_000
    });
    task = consumeEngineeringApproval(task, { approvedBy: "owner-123", taskHash: task.proposalHash });
    assert.equal(task.approvals[0].baseSha, record.baseSha);
    assert.equal(task.approvals[0].reviewedArtifactHash, record.reviewedArtifactHash);
    assert.equal(getEngineeringTaskCapabilities(task).canExecuteCode, false, "one-use approval is consumed");
    task = transitionEngineeringTask(task, { to: "executing", actor: "owner-123", message: "Owner approved exact proposal." });
    assert.equal(task.state, "executing");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects source snapshots whose Git blob SHA does not match their content before provider calls", async () => {
  const { dir, store } = await makeStore();
  let calls = 0;
  try {
    await assert.rejects(generateReviewedCodeProposal({
      task: { domain: "racing", objective: "Inspect steering." },
      sourceSnapshot: { ...snapshot(), files: [{ ...snapshot().files[0], sha: "c".repeat(40) }] },
      env, store, fetchImpl: async () => { calls++; throw new Error("must not call providers"); }
    }), /Git blob SHA does not match/);
    assert.equal(calls, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("reviewer dissent prevents attachment to the engineering approval pipeline", async () => {
  const { dir, store } = await makeStore();
  const mock = mockFetch({ "api.clod.io": { approvedForHumanReview: false, safetyConcerns: ["The proposed change lacks a regression test."] } });
  try {
    const record = await generateReviewedCodeProposal({
      task: { domain: "racing", objective: "Correct steering direction." },
      sourceSnapshot: snapshot(), env, store, fetchImpl: mock.fetchImpl
    });
    assert.equal(record.status, "revision_required");
    assert.throws(() => attachReviewedProposal(planningTask(), record, { actor: "evo-worker" }), /Only a unanimous/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test("repairs are regenerated from exact current worktree files and reviewed by all three auditors", async () => {
  const { dir, store } = await makeStore();
  const currentContent = "extends Node3D\nvar steering_sign := -1.0\n";
  const currentSha = createHash("sha1").update(Buffer.concat([
    Buffer.from("blob " + Buffer.byteLength(currentContent, "utf8") + "\0"),
    Buffer.from(currentContent, "utf8")
  ])).digest("hex");
  const repairProposal = {
    objective: "Correct the driver-left steering basis.",
    files: [{
      path: "games/astrion-racing/scripts/lab/bicycle_dynamics.gd",
      operation: "update",
      expectedSha: currentSha,
      content: "extends Node3D\nvar steering_sign := -0.8\n"
    }]
  };
  const mock = mockFetch({}, repairProposal);
  try {
    const record = await generateReviewedCodeProposal({
      task: {
        domain: "racing",
        objective: "Repair the steering change using the failed regression output.",
        repair: { previousProposal: proposal, testOutput: "Assertion failed: lateral response remained inverted.", attempt: 1 }
      },
      sourceSnapshot: {
        ...snapshot(),
        files: [{ path: snapshot().files[0].path, sha: currentSha, content: currentContent }]
      },
      env, store, fetchImpl: mock.fetchImpl
    });
    assert.equal(record.status, "reviewed_pending_owner");
    assert.equal(record.repairAttempt, 1);
    assert.equal(mock.calls.length, 5);
    const groqInput = JSON.parse(mock.calls.filter(call => call.host === "api.groq.com").at(-1).body.messages[1].content);
    assert.match(groqInput.testFailureOutput, /lateral response remained inverted/);
    const reviewInput = JSON.parse(mock.calls.find(call => call.host === "openrouter.ai").body.messages[1].content);
    assert.equal(reviewInput.repair.attempt, 1);
    assert.match(reviewInput.repair.testFailure, /lateral response remained inverted/);
    const attached = attachReviewedProposal(planningTask(), record, { actor: "evo-worker" });
    assert.equal(attached.result.repairAttempt, 1);
    assert.equal(attached.proposal.files[0].expectedSha, currentSha);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test("incomplete Groq engineering plans fail closed before code generation or review", async () => {
  const { dir, store } = await makeStore();
  const incompletePlan = { steps: [
    { id: "generate", kind: "code_generate", description: "Generate a change." },
    { id: "review", kind: "review", description: "Review the change." }
  ] };
  const mock = mockFetch({}, proposal, incompletePlan);
  try {
    await assert.rejects(generateReviewedCodeProposal({
      task: { domain: "racing", objective: "Improve the Racing AI." },
      sourceSnapshot: snapshot(), env, store, fetchImpl: mock.fetchImpl
    }), /3–12 steps/);
    assert.equal(mock.calls.length, 1, "only the incomplete Groq planning request should run");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("free-tier quota exhaustion leaves the affected reviewer pending while other providers contribute", async () => {
  const { dir } = await makeStore();
  const store = {
    reserveClodDailySlot: async () => false,
    reserveCloudflareDailySlot: async () => true,
    append: async record => { store.record = record; }
  };
  const mock = mockFetch();
  try {
    const record = await generateReviewedCodeProposal({
      task: { domain: "racing", objective: "Improve the Racing AI." },
      sourceSnapshot: snapshot(), env, store, fetchImpl: mock.fetchImpl
    });
    assert.equal(record.status, "awaiting_provider_review");
    assert.equal(record.decision.pendingProviders[0].provider, "clod");
    assert.equal(record.decision.pendingProviders[0].failureClass, "free_tier_daily_cap_reached");
    assert.equal(record.workers.reviewer.status, "completed");
    assert.equal(record.workers.auditor.status, "pending");
    assert.equal(record.workers.finalAuditor.status, "completed");
    assert.equal(mock.calls.length, 4, "Groq, OpenRouter and Cloudflare contribute; capped CLōD is not called");
    assert.equal(mock.calls.some(call => call.host === "api.clod.io"), false);
    assert.equal(record.authority.mayWriteFiles, false);
    assert.equal(record.authority.mayExecute, false);
    assert.equal(record.authority.mayApprove, false);
    assert.throws(() => attachReviewedProposal(planningTask(), record, { actor: "evo-worker" }), /Only a unanimous/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("missing reviewer evidence blocks owner attachment even when all reviewers vote yes", async () => {
  const { dir, store } = await makeStore();
  const mock = mockFetch({ "api.clod.io": { missingEvidence: ["A deterministic regression result is required."] } });
  try {
    const record = await generateReviewedCodeProposal({
      task: { domain: "racing", objective: "Improve the Racing AI." },
      sourceSnapshot: snapshot(), env, store, fetchImpl: mock.fetchImpl
    });
    assert.equal(record.decision.unanimousModelVote, true);
    assert.equal(record.status, "revision_required");
    assert.ok(record.decision.blockingFindings.some(item => item.type === "missing_evidence"));
    assert.throws(() => attachReviewedProposal(planningTask(), record, { actor: "evo-worker" }), /unanimous, evidence-complete/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test("large-file patches bind the full blob while reviewers inspect exact excerpts", async () => {
  const { dir, store } = await makeStore();
  const fullContent = "extends Node3D\nfunc update_ai():\n    var opponent_speed := 10.0\n    return opponent_speed\n";
  const sha = createHash("sha1").update(Buffer.concat([
    Buffer.from("blob " + Buffer.byteLength(fullContent, "utf8") + "\0"),
    Buffer.from(fullContent, "utf8")
  ])).digest("hex");
  const excerpt = "func update_ai():\n    var opponent_speed := 10.0\n    return opponent_speed\n";
  const patchProposal = {
    objective: "Tune production AI opponent behavior.",
    files: [{
      path: "games/astrion-racing/scripts/main.gd",
      operation: "replace",
      expectedSha: sha,
      search: "var opponent_speed := 10.0",
      replace: "var opponent_speed := 11.0"
    }]
  };
  const mock = mockFetch({}, patchProposal);
  try {
    const record = await generateReviewedCodeProposal({
      task: { domain: "racing", objective: "Tune production AI opponent behavior." },
      sourceSnapshot: {
        repository: "Astrion-AGI/astrion-core",
        baseRef: "feat/astrion-racing-foundation",
        baseSha: "b".repeat(40),
        files: [{ path: "games/astrion-racing/scripts/main.gd", sha, content: fullContent, reviewContent: [excerpt] }]
      },
      env, store, fetchImpl: mock.fetchImpl
    });
    assert.equal(record.status, "reviewed_pending_owner");
    assert.equal(record.sourceSnapshot.files[0].content, fullContent);
    assert.equal(record.proposal.files[0].resultSha, createHash("sha1").update(Buffer.concat([
      Buffer.from("blob " + Buffer.byteLength(fullContent.replace("var opponent_speed := 10.0", "var opponent_speed := 11.0"), "utf8") + "\0"),
      Buffer.from(fullContent.replace("var opponent_speed := 10.0", "var opponent_speed := 11.0"), "utf8")
    ])).digest("hex"));
    const reviewInput = JSON.parse(mock.calls.find(call => call.host === "openrouter.ai").body.messages[1].content);
    assert.equal(reviewInput.sourceSnapshot.files[0].fullContentSha, sha);
    assert.match(reviewInput.sourceSnapshot.files[0].content, /opponent_speed := 10.0/);
    const groqInput = JSON.parse(mock.calls.filter(call => call.host === "api.groq.com").at(-1).body.messages[1].content);
    assert.deepEqual(groqInput.repositoryFiles[0].reviewContent, [excerpt]);
    const attached = attachReviewedProposal(planningTask(), record, { actor: "evo-worker" });
    assert.equal(attached.proposal.files[0].operation, "replace");
    assert.equal(attached.proposal.files[0].resultSha, record.proposal.files[0].resultSha);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test("rejects reviewer excerpts that are not exact substrings of the full source", async () => {
  const { dir, store } = await makeStore();
  const mock = mockFetch();
  const invalid = snapshot();
  invalid.files[0].reviewContent = ["func hidden_code():\\n    return 99\\n"];
  try {
    await assert.rejects(generateReviewedCodeProposal({
      task: { domain: "racing", objective: "Inspect Racing code." },
      sourceSnapshot: invalid, env, store, fetchImpl: mock.fetchImpl
    }), /exact substrings of the full source file/);
    assert.equal(mock.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test("an unconfigured reviewer does not block other configured providers from contributing", async () => {
  const { dir, store } = await makeStore();
  const partialEnv = { ...env };
  delete partialEnv.ASTRION_OPENROUTER_API_KEY;
  const mock = mockFetch();
  try {
    const record = await generateReviewedCodeProposal({
      task: { domain: "racing", objective: "Improve deterministic race handling." },
      sourceSnapshot: snapshot(), env: partialEnv, store, fetchImpl: mock.fetchImpl
    });
    assert.equal(record.status, "awaiting_provider_review");
    assert.equal(record.decision.pendingProviders[0].provider, "openrouter");
    assert.equal(record.decision.pendingProviders[0].failureClass, "provider_key_missing");
    assert.equal(record.workers.reviewer.status, "pending");
    assert.equal(record.workers.auditor.status, "completed");
    assert.equal(record.workers.finalAuditor.status, "completed");
    assert.equal(mock.calls.length, 4);
    assert.equal(mock.calls.some(call => call.host === "openrouter.ai"), false);
    assert.equal(record.authority.mayApprove, false);
    assert.throws(() => attachReviewedProposal(planningTask(), record, { actor: "evo-worker" }), /Only a unanimous/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test("confirmed Cloudflare free tier can power coordinated planning and code generation", async () => {
  const { dir, store } = await makeStore();
  const mock = mockFetch();
  const cloudflareEnv = { ...env, ASTRION_EVO_CODE_PROVIDER: "cloudflare" };
  try {
    const record = await generateReviewedCodeProposal({
      task: {
        domain: "engineering",
        objective: "Add a guarded visual fallback for VIE frame analysis.",
        context: "Use the existing Cloudflare free-tier model only when explicitly confirmed.",
        evidence: ["OpenRouter free vision returned HTTP 429 after VIE captured twelve timestamped Asphalt frames."]
      },
      sourceSnapshot: snapshot(), env: cloudflareEnv, store, fetchImpl: mock.fetchImpl
    });
    const codeCalls = mock.calls.filter(call => call.host === "api.cloudflare.com" &&
      (call.body.messages[0].content.includes("engineering task planner") ||
       call.body.messages[0].content.includes("autonomous software engineering assistant")));
    assert.equal(codeCalls.length, 2, "Cloudflare must handle both the engineering plan and code proposal");
    assert.equal(codeCalls.every(call => call.body.model === "@cf/zai-org/glm-4.7-flash"), true);
    assert.equal(mock.calls.some(call => call.host === "api.groq.com"), false);
    assert.equal(record.status, "reviewed_pending_owner");
    assert.equal(record.authority.mayWriteFiles, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("coordinated code generation falls back to Groq when Cloudflare free-tier confirmation is absent", async () => {
  const { dir, store } = await makeStore();
  const mock = mockFetch();
  const cloudflareUnconfirmed = {
    ...env,
    ASTRION_EVO_CODE_PROVIDER: "cloudflare",
    ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED: "false"
  };
  try {
    const record = await generateReviewedCodeProposal({
      task: { domain: "engineering", objective: "Add a guarded visual fallback for VIE frame analysis." },
      sourceSnapshot: snapshot(), env: cloudflareUnconfirmed, store, fetchImpl: mock.fetchImpl
    });
    assert.equal(mock.calls.filter(call => call.host === "api.groq.com").length, 2);
    assert.equal(mock.calls.filter(call => call.host === "api.cloudflare.com").length, 0,
      "unconfirmed Cloudflare must not be called as a code provider or reviewer");
    assert.equal(record.status, "awaiting_provider_review",
      "the Cloudflare reviewer remains pending when its free tier is unconfirmed");
    assert.equal(record.decision.pendingProviders[0].provider, "cloudflare");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
