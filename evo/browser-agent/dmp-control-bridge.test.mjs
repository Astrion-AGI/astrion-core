import test from "node:test";
import assert from "node:assert/strict";
import { createDmpControlBridge } from "./dmp-control-bridge.mjs";
import { createAstrionRuntimeCapabilityRegistry } from "../code-agent/astrion-agent-registry.mjs";
import { transitionEngineeringTask, recordEngineeringApproval, consumeEngineeringApproval } from "../code-agent/engineering-orchestrator.mjs";
import { reviewDmpTaskCompletion } from "../security/dmp-guardian.mjs";
import { createVilforgeSpecialistWorkstreams } from "../code-agent/vilforge-specialist-team.mjs";
import { createMissionBWorkstreamDescriptors } from "./dmp-mission-b-workstreams.mjs";

const owner = "00000000-0000-4000-8000-000000000001";
const descriptor = (prefix, objective, overrides = {}) => ({
  sprintTaskId: prefix + "-sprint-task",
  engineeringTaskId: prefix + "-engineering",
  objective,
  repository: "Astrion-AGI/astrion-core",
  baseRef: "main",
  domain: "engineering",
  paths: ["evo/code-agent/engineering-orchestrator.mjs"],
  context: "Bounded DMP integration test.",
  evidence: ["Existing source is allowlisted."],
  suite: "code-agent",
  ...overrides
});
function fixture({ proposalAttached = true, testsPass = true, finalUrl = null } = {}) {
  const engineering = new Map();
  const sprint = new Map();
  const audit = new Map();
  const engineeringTaskStore = {
    async get(id) { const value = engineering.get(id); return value ? structuredClone(value) : null; },
    async create(task) {
      const row = { requested_by: owner, revision: task.revision, snapshot: structuredClone(task) };
      engineering.set(task.taskId, row); return structuredClone(row);
    },
    async save(next, expected) {
      const row = engineering.get(next.taskId);
      if (!row || row.revision !== expected || next.revision !== expected + 1) throw new Error("revision conflict");
      row.snapshot = structuredClone(next); row.revision = next.revision; return structuredClone(row);
    }
  };
  const sprintStore = {
    async create(snapshot) {
      if (sprint.has(snapshot.sprintId)) { const error = new Error("duplicate sprint"); error.databaseCode = "23505"; throw error; }
      const row = { requested_by: owner, revision: snapshot.revision, snapshot: structuredClone(snapshot) };
      sprint.set(snapshot.sprintId, row); return structuredClone(row);
    },
    async get(id, requestedOwner) {
      const row = sprint.get(id);
      if (!row || row.requested_by !== requestedOwner) throw new Error("not found for this owner");
      return structuredClone(row);
    },
    async save(next, expected, requestedOwner) {
      const row = sprint.get(next.sprintId);
      if (!row || row.requested_by !== requestedOwner || row.revision !== expected) throw new Error("revision conflict");
      row.snapshot = structuredClone(next); row.revision = next.revision; return structuredClone(row);
    },
    async listActive(limit = 10) { return [...sprint.values()].filter(row => row.snapshot.tasks.some(task => ["queued", "leased", "running", "checkpointed"].includes(task.status))).slice(0, limit).map(row => structuredClone(row)); }
  };
  const guardianAuditStore = {
    async append(record) {
      const list = audit.get(record.sprintId) ?? [];
      const recordHash = String(list.length + 1).padStart(64, "0");
      list.push({ record, recordHash }); audit.set(record.sprintId, list); return { record, recordHash };
    },
    async verify(id) { const list = audit.get(id) ?? []; return { valid: true, count: list.length }; },
    async hasRecordHash(hash, id) { return (audit.get(id) ?? []).some(item => item.recordHash === hash); },
    async getRecordByHash(hash, id) {
      const item = (audit.get(id) ?? []).find(entry => entry.recordHash === hash);
      return item ? { schemaVersion: 1, sprintId: id, event: structuredClone(item.record) } : null;
    }
  };
  const executeControlCommand = async row => {
    if (row.command === "engineering_task_coordinate_proposal") {
      const stored = await engineeringTaskStore.get(row.payload.taskId);
      const next = structuredClone(stored.snapshot);
      next.state = "awaiting_approval"; next.proposalHash = "a".repeat(64); next.approvals = []; next.revision++; next.events.push({ revision: next.revision, from: "planning", to: "awaiting_approval", evidence: { proposalHash: next.proposalHash } });
      await engineeringTaskStore.save(next, stored.revision);
      return { attached: proposalAttached, task: next };
    }
    if (row.command === "workspace_test") return { passed: testsPass, durationMs: 10, output: "tests output" };
    if (row.command === "navigate") return { page: {
      url: finalUrl ?? row.payload.url, title: "Verified public page", text: "Public read-only page content for deterministic DMP test."
    } };
    throw new Error("unsupported command in test fixture");
  };
  const bridge = createDmpControlBridge({
    sprintStore, guardianAuditStore, engineeringTaskStore, executeControlCommand,
    guardianReviewer: request => reviewDmpTaskCompletion(request),
    ownerId: owner, capabilityRegistry: createAstrionRuntimeCapabilityRegistry({ evoWorkerRunnable: true })
  });
  return { bridge, sprintStore, engineeringTaskStore, guardianAuditStore, executeControlCommand };
}

test("starts a persistent DMP sprint with founder delivery and the next runnable E.V.O. improvement", async () => {
  const { bridge, sprintStore } = fixture();
  const result = await bridge.start({
    sprintId: "dmp-bridge-sprint-001",
    founderMissionId: "dmp-bridge-founder-001",
    agentImprovementMissionId: "dmp-bridge-agent-001",
    founder: descriptor("founder-bridge", "Deliver the founder request.", { paths: ["evo/code-agent/dual-mission-runtime.mjs"] }),
    agentImprovement: descriptor("agent-bridge", "Improve E.V.O. engineering capabilities.")
  });
  assert.equal(result.selectedAgentRole, "EVO");
  assert.equal(result.result.claimed, 2);
  const status = await bridge.status("dmp-bridge-sprint-001");
  assert.equal(status.tasks.length, 2);
  assert.equal(status.tasks.find(task => task.track === "agent_improvement").agentRole, "EVO");
  assert.ok(status.tasks.every(task => ["checkpointed", "completed", "blocked"].includes(task.status)));
  assert.equal((await sprintStore.get("dmp-bridge-sprint-001", owner)).snapshot.ownerId, owner);
});

test("runs four independently tracked Mission-B workstreams alongside founder delivery", async () => {
  const { bridge, sprintStore } = fixture();
  const workstreams = [
    descriptor("evo-orchestrator", "Advance the E.V.O. engineering orchestrator.", { workstreamKey: "evo-orchestrator", paths: ["evo/code-agent/engineering-orchestrator.mjs", "evo/code-agent/dual-mission-worker.mjs"] }),
    descriptor("data-factory", "Build the reusable Data Factory and knowledge base.", { workstreamKey: "data-factory", paths: ["evo/browser-agent/data-factory.mjs", "evo/browser-agent/research-session.mjs"], suite: "browser-agent" }),
    descriptor("kse-workstream", "Develop the Knowledge-to-Skills Engine.", { sprintTaskId: "mission-b-kse-workstream", workstreamKey: "kse", paths: ["evo/code-agent/knowledge-skill-engine.mjs", "evo/code-agent/astrion-agent-registry.mjs"] }),
    descriptor("vie-workstream", "Complete VIE video understanding.", { sprintTaskId: "mission-b-vie-workstream", workstreamKey: "vie", paths: ["evo/browser-agent/video-research-session.mjs", "evo/browser-agent/video-research.mjs"], suite: "browser-agent" })
  ];
  const result = await bridge.start({
    sprintId: "dmp-four-workstreams-001",
    founderMissionId: "dmp-four-founder-001",
    agentImprovementMissionId: "dmp-four-agent-001",
    founder: descriptor("founder-four", "Complete the founder's active delivery mission.", { paths: ["evo/code-agent/dual-mission-runtime.mjs"] }),
    agentImprovements: workstreams,
    maxConcurrency: 5
  });
  assert.equal(result.result.claimed, 5);
  const status = await bridge.status("dmp-four-workstreams-001");
  assert.equal(status.tasks.length, 5);
  assert.equal(status.tasks.filter(task => task.track === "agent_improvement").length, 4);
  assert.equal(status.tasks.filter(task => task.track === "founder_delivery").length, 1);
  assert.ok(status.tasks.every(task => ["checkpointed", "completed", "blocked"].includes(task.status)));
  for (const workstream of workstreams) {
    const task = status.tasks.find(item => item.taskId === workstream.sprintTaskId);
    assert.equal(task.objective, workstream.objective);
    assert.equal(task.workstreamKey, workstream.workstreamKey);
    assert.equal(task.engineeringTaskId, workstream.engineeringTaskId);
    assert.deepEqual(task.resourceClaims, workstream.paths);
  }
  const persisted = await sprintStore.get("dmp-four-workstreams-001", owner);
  assert.equal(persisted.snapshot.maxConcurrency, 5);
});


test("persists the full fourteen-system Mission-B portfolio while preserving reserved INFERNO R delivery", async () => {
  const { bridge } = fixture();
  const workstreams = createMissionBWorkstreamDescriptors({ sprintId: "dmp-astrion-wide-portfolio-001" });
  const result = await bridge.start({
    sprintId: "dmp-astrion-wide-portfolio-001",
    founderMissionId: "dmp-astrion-wide-founder-001",
    agentImprovementMissionId: "dmp-astrion-wide-agent-001",
    founder: descriptor("founder-wide-portfolio", "Continue the active INFERNO R delivery mission.", {
      paths: ["evo/code-agent/continuum-challenge.mjs"]
    }),
    agentImprovements: workstreams,
    maxConcurrency: 16
  });
  assert.ok(result.result.claimed >= 5 && result.result.claimed <= 8);
  const status = await bridge.status("dmp-astrion-wide-portfolio-001");
  assert.equal(status.tasks.length, 15);
  const founderTasks = status.tasks.filter(task => task.track === "founder_delivery");
  const improvementTasks = status.tasks.filter(task => task.track === "agent_improvement");
  assert.equal(founderTasks.length, 1);
  assert.equal(improvementTasks.length, 14);
  assert.equal(status.tasks.filter(task => task.status === "checkpointed").length, result.result.claimed);
  assert.equal(status.tasks.filter(task => task.status === "queued").length, 15 - result.result.claimed);
  assert.deepEqual(
    improvementTasks.map(task => task.workstreamKey).sort(),
    workstreams.map(task => task.workstreamKey).sort()
  );
  assert.ok(improvementTasks.every(task => task.agentRole === "EVO"));
});

test("Mission-B handlers reject a workstream that exceeds its registered path and suite scope", async () => {
  const { bridge } = fixture();
  const result = await bridge.start({
    sprintId: "dmp-workstream-scope-001",
    founderMissionId: "dmp-scope-founder-001",
    agentImprovementMissionId: "dmp-scope-agent-001",
    founder: descriptor("founder-scope", "Founder delivery.", { paths: ["evo/code-agent/dual-mission-runtime.mjs"] }),
    agentImprovement: descriptor("data-factory-scope", "Data Factory scope check.", {
      workstreamKey: "data-factory",
      paths: ["evo/code-agent/engineering-orchestrator.mjs"],
      suite: "code-agent"
    })
  });
  assert.equal(result.result.claimed, 2);
  const status = await bridge.status("dmp-workstream-scope-001");
  assert.equal(status.tasks.find(task => task.track === "agent_improvement").status, "blocked");
});

test("serializes overlapping file claims while running independent workstreams concurrently", async () => {
  const { bridge } = fixture();
  const sharedPath = "evo/code-agent/engineering-orchestrator.mjs";
  const workstreams = [
    descriptor("evo-resource", "Advance E.V.O.", { paths: [sharedPath] }),
    descriptor("data-resource", "Build Data Factory.", { paths: [sharedPath] }),
    descriptor("kse-resource", "Develop KSE.", { paths: ["evo/code-agent/astrion-agent-registry.mjs"] }),
    descriptor("vie-resource", "Complete VIE.", { paths: ["evo/browser-agent/video-research-session.mjs"] })
  ];
  const result = await bridge.start({
    sprintId: "dmp-resource-conflict-001",
    founderMissionId: "dmp-resource-founder-001",
    agentImprovementMissionId: "dmp-resource-agent-001",
    founder: descriptor("founder-resource", "Founder delivery.", { paths: ["evo/code-agent/dual-mission-runtime.mjs"] }),
    agentImprovements: workstreams,
    maxConcurrency: 5
  });
  assert.equal(result.result.claimed, 4);
  const status = await bridge.status("dmp-resource-conflict-001");
  const first = status.tasks.find(task => task.taskId === workstreams[0].sprintTaskId);
  const conflicting = status.tasks.find(task => task.taskId === workstreams[1].sprintTaskId);
  assert.deepEqual([first.status, conflicting.status].sort(), ["checkpointed", "queued"]);
  assert.deepEqual(first.resourceClaims, [sharedPath]);
  assert.deepEqual(conflicting.resourceClaims, [sharedPath]);
});

test("preserves founder dependencies and per-task file resource claims through DMP", async () => {
  const { bridge, sprintStore } = fixture();
  const improvement = descriptor("agent-dependency", "Prepare the dependency artifact.");
  const founder = descriptor("founder-dependency", "Deliver after the prerequisite.", {
    dependencies: [improvement.sprintTaskId]
  });
  await bridge.start({
    sprintId: "dmp-dependency-resource-001",
    founderMissionId: "dmp-dependency-founder-001",
    agentImprovementMissionId: "dmp-dependency-agent-001",
    founder,
    agentImprovement: improvement
  });
  const status = await bridge.status("dmp-dependency-resource-001");
  const founderStatus = status.tasks.find(task => task.taskId === founder.sprintTaskId);
  const improvementStatus = status.tasks.find(task => task.taskId === improvement.sprintTaskId);
  assert.deepEqual(founderStatus.dependencies, [improvement.sprintTaskId]);
  assert.deepEqual(founderStatus.resourceClaims, founder.paths);
  assert.deepEqual(improvementStatus.resourceClaims, improvement.paths);
  assert.equal(founderStatus.status, "queued");
  assert.equal(improvementStatus.status, "checkpointed");
  const persisted = await sprintStore.get("dmp-dependency-resource-001", owner);
  assert.deepEqual(persisted.snapshot.tasks.find(task => task.taskId === founder.sprintTaskId).dependencies, [improvement.sprintTaskId]);
});

test("rejects reuse of a sprint ID when task intent changes", async () => {
  const { bridge } = fixture();
  const founder = descriptor("founder-reuse", "Deliver the founder request.");
  const agentImprovement = descriptor("agent-reuse", "Improve E.V.O. engineering capabilities.");
  await bridge.start({
    sprintId: "dmp-bridge-reuse-001",
    founderMissionId: "dmp-bridge-reuse-founder",
    agentImprovementMissionId: "dmp-bridge-reuse-agent",
    founder,
    agentImprovement
  });
  await assert.rejects(() => bridge.start({
    sprintId: "dmp-bridge-reuse-001",
    founderMissionId: "dmp-bridge-reuse-founder",
    agentImprovementMissionId: "dmp-bridge-reuse-agent",
    founder: { ...founder, context: "Changed after the original sprint was persisted." },
    agentImprovement
  }), /bound to different missions or tasks/);
});

test("blocks a proposal that does not pass coordinated review", async () => {
  const { bridge } = fixture({ proposalAttached: false });
  const result = await bridge.start({
    sprintId: "dmp-bridge-blocked-001",
    founderMissionId: "dmp-bridge-founder-002",
    agentImprovementMissionId: "dmp-bridge-agent-002",
    founder: descriptor("founder-blocked", "Deliver founder request."),
    agentImprovement: descriptor("agent-blocked", "Improve E.V.O.")
  });
  assert.equal(result.result.completed, 0);
});

test("fails closed when Mission B targets a documented or non-runnable role", async () => {
  const { bridge } = fixture();
  await assert.rejects(() => bridge.start({
    sprintId: "dmp-bridge-racing-001",
    founderMissionId: "dmp-bridge-founder-003",
    agentImprovementMissionId: "dmp-bridge-agent-003",
    founder: descriptor("founder-racing", "Founder task."),
    agentImprovement: { ...descriptor("agent-racing", "Improve E.V.O."), domain: "racing" }
  }), /DMP racing tasks are restricted/);
});

test("resumes after owner approval, runs tests and Guardian-verifies both missions", async () => {
  const { bridge, engineeringTaskStore, sprintStore } = fixture({ testsPass: true });
  await bridge.start({
    sprintId: "dmp-bridge-resume-001",
    founderMissionId: "dmp-bridge-founder-010",
    agentImprovementMissionId: "dmp-bridge-agent-010",
    founder: descriptor("founder-resume", "Deliver the founder request.", { paths: ["evo/code-agent/dual-mission-runtime.mjs"] }),
    agentImprovement: descriptor("agent-resume", "Improve E.V.O. engineering capabilities.", { paths: ["evo/code-agent/engineering-orchestrator.mjs"] })
  });
  for (const taskId of ["founder-resume-engineering", "agent-resume-engineering"]) {
    const stored = await engineeringTaskStore.get(taskId);
    const approved = recordEngineeringApproval(stored.snapshot, {
      approvedBy: owner,
      taskHash: stored.snapshot.proposalHash,
      expiresAt: Date.now() + 60_000
    });
    const savedApproval = await engineeringTaskStore.save(approved, stored.revision);
    const consumed = consumeEngineeringApproval(savedApproval.snapshot, {
      approvedBy: owner, taskHash: savedApproval.snapshot.proposalHash
    });
    const executing = transitionEngineeringTask(consumed, {
      to: "executing", actor: owner, message: "Owner approved the reviewed proposal."
    });
    const savedExecuting = await engineeringTaskStore.save(executing, savedApproval.revision);
    const testing = transitionEngineeringTask(savedExecuting.snapshot, {
      to: "testing", actor: "evo", message: "Owner-approved workspace changes were applied."
    });
    await engineeringTaskStore.save(testing, savedExecuting.revision);
  }
  const resumed = await bridge.resume("dmp-bridge-resume-001", { now: Date.now() + 301_000 });
  assert.equal(resumed.completed, 2);
  const status = await bridge.status("dmp-bridge-resume-001");
  assert.ok(status.tasks.every(task => task.status === "completed"));
  const persisted = await sprintStore.get("dmp-bridge-resume-001", owner);
  assert.ok(persisted.snapshot.events.some(event => event.type === "task_completed"));
});

test("ownerless hosted recovery bridge can resume active sprints but cannot start owner work", async () => {
  const { bridge, sprintStore, engineeringTaskStore, guardianAuditStore, executeControlCommand } = fixture();
  await bridge.start({
    sprintId: "dmp-bridge-background-001",
    founderMissionId: "dmp-bridge-background-founder",
    agentImprovementMissionId: "dmp-bridge-background-agent",
    founder: descriptor("founder-background", "Founder work.", { paths: ["evo/code-agent/dual-mission-runtime.mjs"] }),
    agentImprovement: descriptor("agent-background", "Improve E.V.O.", { paths: ["evo/code-agent/engineering-orchestrator.mjs"] })
  });
  const background = createDmpControlBridge({
    sprintStore, guardianAuditStore, engineeringTaskStore, executeControlCommand,
    guardianReviewer: request => reviewDmpTaskCompletion(request),
    ownerId: null, backgroundOnly: true,
    capabilityRegistry: createAstrionRuntimeCapabilityRegistry({ evoWorkerRunnable: true })
  });
  await assert.rejects(() => background.start({}), /authenticated owner UUID/);
  const result = await background.runActive({ maxSprintsPerCycle: 1, now: Date.now() + 301_000 });
  assert.equal(result.scanned, 1);
  assert.equal(result.processed, 1);
  assert.equal(result.outcomes[0].claimed, 2);
});

test("executes a bounded browser task through read-only public navigation and GUARDIAN verification", async () => {
  const { bridge } = fixture();
  const result = await bridge.start({
    sprintId: "dmp-bridge-browser-001",
    founderMissionId: "dmp-bridge-browser-founder",
    agentImprovementMissionId: "dmp-bridge-browser-agent",
    founder: {
      sprintTaskId: "founder-browser-task",
      objective: "Inspect the public project landing page.",
      kind: "browser_task",
      url: "https://example.com/",
      context: "Read-only inspection only."
    },
    agentImprovement: descriptor("agent-browser", "Improve E.V.O. browser inspection.")
  });
  assert.equal(result.result.completed, 1);
  const status = await bridge.status("dmp-bridge-browser-001");
  const founder = status.tasks.find(task => task.track === "founder_delivery");
  assert.equal(founder.status, "completed");
  assert.equal(founder.latestEvidence.pages[0].title, "Verified public page");
  assert.equal(founder.latestEvidence.mode, "read_only_public_web");
  assert.equal(status.tasks.find(task => task.track === "agent_improvement").status, "checkpointed");
});

test("rejects private, local and credentialed HTTPS targets before creating a browser task", async () => {
  for (const [index, url] of [
    "https://localhost/",
    "https://service.internal/",
    "https://127.0.0.1/",
    "https://10.0.0.8/",
    "https://[::1]/",
    "https://user:pass@example.com/"
  ].entries()) {
    const { bridge, sprintStore } = fixture();
    await assert.rejects(() => bridge.start({
      sprintId: "dmp-browser-deny-" + String(index).padStart(3, "0"),
      founderMissionId: "dmp-browser-deny-founder-" + String(index).padStart(3, "0"),
      agentImprovementMissionId: "dmp-browser-deny-agent-" + String(index).padStart(3, "0"),
      founder: {
        sprintTaskId: "founder-browser-deny-" + String(index).padStart(3, "0"),
        objective: "Attempt a disallowed navigation.",
        kind: "browser_task",
        url,
        context: "This must be rejected before any browser command."
      },
      agentImprovement: descriptor("agent-deny-" + String(index).padStart(3, "0"), "Improve E.V.O.")
    }), /requires 1–5 unique public HTTPS URL/);
    await assert.rejects(() => sprintStore.get("dmp-browser-deny-" + String(index).padStart(3, "0"), owner), /not found/);
  }
});

test("blocks read-only browser evidence when a redirect resolves to a private destination", async () => {
  const { bridge } = fixture({ finalUrl: "http://127.0.0.1/admin" });
  await bridge.start({
    sprintId: "dmp-redirect-private-001",
    founderMissionId: "dmp-redirect-founder",
    agentImprovementMissionId: "dmp-redirect-agent",
    founder: {
      sprintTaskId: "founder-redirect-task",
      objective: "Inspect a public page without following redirects to private destinations.",
      kind: "browser_task",
      url: "https://example.com/",
      context: "A private redirect must never become accepted evidence."
    },
    agentImprovement: descriptor("agent-redirect", "Improve E.V.O. redirect safety.")
  });
  const status = await bridge.status("dmp-redirect-private-001");
  const founder = status.tasks.find(task => task.track === "founder_delivery");
  assert.equal(founder.status, "blocked");
  assert.equal(founder.latestEvidence, null);
});

test("research tasks checkpoint between public pages and resume without repeating completed URLs", async () => {
  const { bridge } = fixture();
  const urls = ["https://example.com/", "https://www.iana.org/domains/reserved"];
  await bridge.start({
    sprintId: "dmp-bridge-research-001",
    founderMissionId: "dmp-bridge-research-founder",
    agentImprovementMissionId: "dmp-bridge-research-agent",
    founder: {
      sprintTaskId: "founder-research-task",
      objective: "Inspect two public sources for a research note.",
      kind: "research_task",
      urls,
      context: "Capture public page snapshots only."
    },
    agentImprovement: descriptor("agent-research", "Improve E.V.O. research workflow.")
  });
  const before = await bridge.status("dmp-bridge-research-001");
  assert.equal(before.tasks.find(task => task.track === "founder_delivery").status, "checkpointed");
  const resumed = await bridge.resume("dmp-bridge-research-001", { now: Date.now() + 2_000 });
  assert.equal(resumed.completed, 1);
  const after = await bridge.status("dmp-bridge-research-001");
  assert.equal(after.tasks.find(task => task.track === "founder_delivery").status, "completed");
});

test("routes product and racing implementation tasks through the guarded engineering proposal lane", async () => {
  const { bridge } = fixture();
  const product = await bridge.start({
    sprintId: "dmp-bridge-product-001",
    founderMissionId: "dmp-bridge-product-founder",
    agentImprovementMissionId: "dmp-bridge-product-agent",
    founder: descriptor("founder-product", "Improve the product workflow.", {
      kind: "product_task", domain: "product", paths: ["product/README.md"]
    }),
    agentImprovement: descriptor("agent-product", "Improve E.V.O. product engineering.")
  });
  assert.equal(product.result.completed, 0);
  assert.equal((await bridge.status("dmp-bridge-product-001")).tasks.find(task => task.track === "founder_delivery").status, "checkpointed");

  const racing = await bridge.start({
    sprintId: "dmp-bridge-racing-002",
    founderMissionId: "dmp-bridge-racing-founder",
    agentImprovementMissionId: "dmp-bridge-racing-agent",
    founder: descriptor("founder-racing", "Improve ASTRION Racing.", {
      kind: "racing_task", domain: "racing", paths: ["games/astrion-racing/README.md"]
    }),
    agentImprovement: descriptor("agent-racing", "Improve E.V.O. racing engineering.")
  });
  assert.equal(racing.result.completed, 0);
  assert.equal((await bridge.status("dmp-bridge-racing-002")).tasks.find(task => task.track === "founder_delivery").status, "checkpointed");
});


test("DMP routes the four VILFORGE specialist workstreams through exact registered scopes", async () => {
  const { bridge, sprintStore } = fixture();
  const workstreams = createVilforgeSpecialistWorkstreams({ sprintId: "dmp-vilforge-team-001" });
  assert.equal(workstreams.length, 4);
  const result = await bridge.start({
    sprintId: "dmp-vilforge-team-001",
    founderMissionId: "dmp-vilforge-founder-001",
    agentImprovementMissionId: "dmp-vilforge-agent-001",
    founder: descriptor("founder-vilforge", "Preserve founder delivery.", { paths: ["evo/code-agent/dual-mission-runtime.mjs"] }),
    agentImprovements: workstreams,
    maxConcurrency: 5
  });
  assert.equal(result.result.claimed, 5);
  const status = await bridge.status("dmp-vilforge-team-001");
  assert.equal(status.tasks.filter(task => task.track === "agent_improvement").length, 4);
  const persisted = await sprintStore.get("dmp-vilforge-team-001", owner);
  assert.ok(status.tasks.filter(task => task.track === "agent_improvement").every(task => task.status === "checkpointed"), JSON.stringify(persisted.snapshot.tasks.map(task => ({ taskId: task.taskId, workstreamKey: task.payload?.workstreamKey, status: task.status, events: task.events }))));
  assert.deepEqual(
    status.tasks.filter(task => task.track === "agent_improvement").map(task => task.workstreamKey).sort(),
    workstreams.map(task => task.workstreamKey).sort()
  );
});
