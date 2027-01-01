import test from "node:test";
import assert from "node:assert/strict";
import { summarizeVilforgeThroughput } from "./vilforge-throughput-metrics.mjs";

const sprintId = "vilforge-throughput-001";
const receipt = (taskId, track) => ({
  schemaVersion: 1, sprintId, taskId, track, auditRecordHash: "a".repeat(64)
});

function snapshot() {
  return {
    schemaVersion: 1,
    sprintId,
    events: [
      { type: "tasks_claimed", at: 1_100, actor: "worker-a" },
      { type: "tasks_claimed", at: 1_300, actor: "worker-b" }
    ],
    tasks: [
      {
        taskId: "founder-task-0001", track: "founder_delivery", status: "completed",
        createdAt: 1_000, attempts: 2, guardianReceipt: receipt("founder-task-0001", "founder_delivery"),
        events: [{ type: "leased", at: 1_100 }, { type: "leased", at: 1_200 }],
        testEvidence: [{ tests: [{ status: "passed" }, { status: "passed" }, { status: "failed" }] }]
      },
      {
        taskId: "agent-task-0001", track: "agent_improvement", status: "completed",
        createdAt: 1_000, attempts: 1, guardianReceipt: receipt("agent-task-0001", "agent_improvement"),
        events: [{ type: "leased", at: 1_300 }],
        testEvidence: [{ tests: [{ status: "success" }] }]
      },
      {
        taskId: "founder-task-0002", track: "founder_delivery", status: "blocked",
        createdAt: 1_000, attempts: 1, guardianReceipt: null,
        events: [{ type: "leased", at: 1_400 }],
        testEvidence: [{ tests: [{ status: "error" }] }]
      },
      {
        taskId: "agent-task-0002", track: "agent_improvement", status: "queued",
        createdAt: 1_000, attempts: 0, guardianReceipt: null, events: [], testEvidence: []
      }
    ]
  };
}

test("summarizes throughput, stage wait, retries and validation without mutating the sprint", () => {
  const source = snapshot();
  const before = structuredClone(source);
  const metrics = summarizeVilforgeThroughput(source, {
    baseline: { guardianReceiptedOutputsPerWorkerInvocation: 0.5 }
  });
  assert.deepEqual(source, before);
  assert.equal(metrics.taskCounts.total, 4);
  assert.equal(metrics.taskCounts.completed, 2);
  assert.equal(metrics.tracks.founder_delivery.guardianReceiptedOutputs, 1);
  assert.equal(metrics.tracks.agent_improvement.guardianReceiptedOutputs, 1);
  assert.equal(metrics.workerInvocations, 2);
  assert.equal(metrics.guardianReceiptedOutputs, 2);
  assert.equal(metrics.guardianReceiptedOutputsPerWorkerInvocation, 1);
  assert.equal(metrics.baselineComparison.changePercent, 100);
  assert.equal(metrics.stageWaitMs.sampleCount, 3);
  assert.equal(metrics.stageWaitMs.median, 300);
  assert.equal(metrics.stageWaitMs.p95, 400);
  assert.equal(metrics.retryRate, 0.3333);
  assert.equal(metrics.validation.passed, 3);
  assert.equal(metrics.validation.failed, 2);
  assert.equal(metrics.validation.passRate, 0.6);
});

test("does not count unbound or malformed GUARDIAN receipts as outputs", () => {
  const value = snapshot();
  value.tasks[0].guardianReceipt.taskId = "another-task-0001";
  value.tasks[1].guardianReceipt.auditRecordHash = "not-a-hash";
  const metrics = summarizeVilforgeThroughput(value);
  assert.equal(metrics.guardianReceiptedOutputs, 0);
  assert.equal(metrics.guardianReceiptedOutputsPerWorkerInvocation, 0);
});

test("returns null rates when no worker invocation, attempt or validation exists", () => {
  const value = snapshot();
  value.events = [];
  value.tasks = [{
    taskId: "founder-task-0003", track: "founder_delivery", status: "queued",
    createdAt: "2027-01-01T00:00:00.000Z", attempts: 0, events: [], testEvidence: []
  }];
  const metrics = summarizeVilforgeThroughput(value);
  assert.equal(metrics.guardianReceiptedOutputsPerWorkerInvocation, null);
  assert.equal(metrics.retryRate, null);
  assert.equal(metrics.validation.passRate, null);
  assert.equal(metrics.stageWaitMs.median, null);
});

test("rejects malformed or unversioned snapshots", () => {
  assert.throws(() => summarizeVilforgeThroughput(null), /versioned DMP sprint snapshot/);
  assert.throws(() => summarizeVilforgeThroughput({ schemaVersion: 2, sprintId, tasks: [], events: [] }), /versioned DMP sprint snapshot/);
});
