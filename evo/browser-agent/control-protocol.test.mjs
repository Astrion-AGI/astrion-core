import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { validateControlCommand, createBrowserApiRequest, CONTROL_COMMANDS, isRetryableControlFailure } from "./control-protocol.mjs";

test("exposes only the finite supervised command allowlist", () => {
  assert.deepEqual([...CONTROL_COMMANDS].sort(), ["browser_health","code_generate","code_repair","codespaces_restart","codespaces_start","codespaces_status","codespaces_stop","dmp_resume","dmp_start","dmp_status","engineering_task_approve","engineering_task_attach","engineering_task_coordinate_proposal","engineering_task_create","engineering_task_get","engineering_task_transition","execute","github_dispatch_racing_proposal","github_issues","github_pulls","github_racing_proposal_status","github_repositories","github_status","github_workflows","inspect","navigate","plan","prepare","research","start","status","stop","video_research","workspace_apply","workspace_read","workspace_status","workspace_test"]);
  for (const command of ["shell","eval","script","upload","download","arbitrary","workspace_shell","workspace_exec"]) {
    assert.throws(() => validateControlCommand({ command, payload: {} }), /Unsupported/);
  }
});

test("lifecycle and inspection commands accept no payload", () => {
  for (const command of ["start","status","stop","inspect","browser_health"]) {
    assert.deepEqual(validateControlCommand({ command, payload: {} }), {});
    assert.throws(() => validateControlCommand({ command, payload: { command: "anything" } }), /unsupported payload/i);
  }
});

test("navigation accepts only one bounded URL field", () => {
  assert.deepEqual(validateControlCommand({ command: "navigate", payload: { url: "https://example.com" } }), { url: "https://example.com" });
  assert.throws(() => validateControlCommand({ command: "navigate", payload: { url: "x".repeat(2049) } }), /2048/);
  assert.throws(() => validateControlCommand({ command: "navigate", payload: { url: "https://example.com", headers: {} } }), /unsupported payload/i);
});

test("video research commands accept bounded YouTube/Twitch topics and URLs", () => {
  const valid = { query: "Asphalt 8 hypercar gameplay", maxVideos: 2, watchSeconds: 60 };
  assert.deepEqual(validateControlCommand({ command: "video_research", payload: valid }), { query: valid.query, targetUrl: "", maxVideos: 2, watchSeconds: 60 });
  assert.deepEqual(createBrowserApiRequest("video_research", valid), {
    path: "/video-research", method: "POST", body: valid
  });
  assert.deepEqual(validateControlCommand({ command: "video_research", payload: { targetUrl: "https://www.youtube.com/watch?v=abcDEF12345" } }), {
    query: "", targetUrl: "https://www.youtube.com/watch?v=abcDEF12345"
  });
  assert.throws(() => validateControlCommand({ command: "video_research", payload: {} }), /topic.*video URL/i);
  assert.throws(() => validateControlCommand({ command: "video_research", payload: { query: "x".repeat(181) } }), /topic/i);
  assert.throws(() => validateControlCommand({ command: "video_research", payload: { targetUrl: "https://example.com" } }), /YouTube or Twitch/i);
  assert.throws(() => validateControlCommand({ command: "video_research", payload: { targetUrl: "http://youtube.com/watch?v=abcDEF12345" } }), /YouTube or Twitch/i);
  assert.throws(() => validateControlCommand({ command: "video_research", payload: { query: "racing", maxVideos: 3 } }), /maxVideos/i);\n  assert.throws(() => validateControlCommand({ command: "video_research", payload: { query: "racing", watchSeconds: 4 } }), /watchSeconds/i);\n  assert.throws(() => validateControlCommand({ command: "video_research", payload: { query: "racing", watchSeconds: 181 } }), /watchSeconds/i);
  assert.throws(() => validateControlCommand({ command: "video_research", payload: { query: "racing", method: "POST" } }), /unsupported payload/i);
  const frame = { timeSeconds: 3, sha256: "a".repeat(64), dataUrl: "data:image/jpeg;base64,aGVsbG8=", videoTitle: "Gameplay" };
  assert.deepEqual(validateControlCommand({ command: "video_research", payload: { frameEvidence: [frame] } }), {
    query: "", targetUrl: "", frameEvidence: [frame]
  });
  assert.throws(() => validateControlCommand({ command: "video_research", payload: { frameEvidence: [{ ...frame, sha256: "bad" }] } }), /frame evidence/i);
  assert.throws(() => validateControlCommand({ command: "video_research", payload: { frameEvidence: Array(7).fill(frame) } }), /one to six/i);
});

test("research commands accept bounded query and public HTTPS source inputs only", () => {
  const valid = { query: "  Compare Godot vehicle physics  ", targetUrl: "https://docs.godotengine.org/", maxPages: 12, maxTextChars: 12000 };
  assert.deepEqual(validateControlCommand({ command: "research", payload: valid }), {
    query: "Compare Godot vehicle physics", targetUrl: "https://docs.godotengine.org/", maxPages: 12, maxTextChars: 12000
  });
  assert.deepEqual(createBrowserApiRequest("research", valid), {
    path: "/research", method: "POST", body: valid
  });
  assert.deepEqual(validateControlCommand({ command: "research", payload: { query: "Find public papers" } }), {
    query: "Find public papers", targetUrl: ""
  });
  assert.throws(() => validateControlCommand({ command: "research", payload: {} }), /question.*start URL/i);
  assert.throws(() => validateControlCommand({ command: "research", payload: { query: "x".repeat(301) } }), /question/i);
  assert.throws(() => validateControlCommand({ command: "research", payload: { targetUrl: "http://example.com" } }), /HTTPS/i);
  assert.throws(() => validateControlCommand({ command: "research", payload: { targetUrl: "https://user:pass@example.com" } }), /credentials/i);
  assert.throws(() => validateControlCommand({ command: "research", payload: { query: "research", maxPages: 13 } }), /maxPages/i);
  assert.throws(() => validateControlCommand({ command: "research", payload: { query: "research", maxTextChars: 999 } }), /maxTextChars/i);
  assert.throws(() => validateControlCommand({ command: "research", payload: { query: "research", method: "POST" } }), /unsupported payload/i);
});

test("planner accepts bounded goal text", () => {
  assert.equal(validateControlCommand({ command: "plan", payload: { goal: "Inspect the public contact page" } }).goal, "Inspect the public contact page");
  assert.throws(() => validateControlCommand({ command: "plan", payload: { goal: " " } }), /between 1 and 1000/);
  assert.throws(() => validateControlCommand({ command: "plan", payload: { goal: "x".repeat(1001) } }), /between 1 and 1000/);
});

test("maps each remote browser command to the server's exact API body", () => {
  const action = { type: "fill", target: "Text input", value: "ASTRION test" };
  assert.deepEqual(createBrowserApiRequest("navigate", { url: "https://example.com/" }), {
    path: "/navigate", method: "POST", body: { url: "https://example.com/" }
  });
  assert.deepEqual(createBrowserApiRequest("inspect", {}), { path: "/inspect", method: "GET" });
  assert.deepEqual(createBrowserApiRequest("plan", { goal: "Inspect public page" }), {
    path: "/plan", method: "POST", body: { goal: "Inspect public page" }
  });
  assert.deepEqual(createBrowserApiRequest("prepare", { action }), {
    path: "/prepare", method: "POST", body: action
  });
  assert.deepEqual(createBrowserApiRequest("execute", { approvalId: "a".repeat(36) }), {
    path: "/execute", method: "POST", body: { approvalId: "a".repeat(36) }
  });
  assert.equal(createBrowserApiRequest("status", {}), null);
  assert.equal(createBrowserApiRequest("browser_health", {}), null);
});

test("prepare and execute require bounded structured, one-use approvals", () => {
  assert.deepEqual(validateControlCommand({ command: "prepare", payload: { action: { type: "click", target: "Open details" } } }), { action: { type: "click", target: "Open details" } });
  assert.throws(() => validateControlCommand({ command: "prepare", payload: { action: "click" } }), /structured action/i);
  assert.throws(() => validateControlCommand({ command: "prepare", payload: { action: { note: "x".repeat(5000) } } }), /structured action/i);
  assert.equal(validateControlCommand({ command: "execute", payload: { approvalId: "a".repeat(36) } }).approvalId, "a".repeat(36));
  assert.throws(() => validateControlCommand({ command: "execute", payload: { approvalId: "not-an-approval" } }), /approval ID/i);
});

test("GitHub connector commands are allowlisted and read-only", () => {
  for (const command of ["github_status", "github_repositories", "github_issues", "github_pulls", "github_workflows"]) {
    assert.ok(CONTROL_COMMANDS.includes(command));
  }
  assert.equal(createBrowserApiRequest("github_status", {}).method, "GET");
  assert.equal(createBrowserApiRequest("github_repositories", {}).method, "GET");
  assert.equal(createBrowserApiRequest("github_issues", { owner: "Astrion-AGI", repo: "astrion-core" }).method, "GET");
});

test("GitHub issue command accepts only a valid repository and state", () => {
  const row = { command: "github_issues", payload: { owner: "Astrion-AGI", repo: "astrion-core", state: "open" } };
  assert.deepEqual(validateControlCommand(row), row.payload);
  assert.match(createBrowserApiRequest(row.command, row.payload).path, /issues\?state=open$/);
  assert.throws(() => validateControlCommand({ ...row, payload: { ...row.payload, state: "draft" } }), /state/i);
  assert.throws(() => validateControlCommand({ ...row, payload: { ...row.payload, extra: true } }), /unsupported/i);
  assert.throws(() => validateControlCommand({ ...row, payload: { ...row.payload, owner: "../other" } }), /valid owner/i);
});

test("GitHub read commands cannot smuggle write operations", () => {
  assert.throws(() => validateControlCommand({ command: "github_create_issue", payload: {} }), /unsupported/i);
  assert.throws(() => validateControlCommand({ command: "github_issues", payload: { owner: "Astrion-AGI", repo: "astrion-core", method: "POST" } }), /unsupported/i);
});


test("GitHub read commands default to the Astrion repository when owner and repo are omitted", () => {
  for (const command of ["github_issues", "github_pulls", "github_workflows"]) {
    const payload = validateControlCommand({ command, payload: {} });
    assert.equal(payload.owner, "Astrion-AGI");
    assert.equal(payload.repo, "astrion-core");
    assert.match(createBrowserApiRequest(command, payload).path, /Astrion-AGI/);
    assert.match(createBrowserApiRequest(command, payload).path, /astrion-core/);
  }
  const stateOnly = validateControlCommand({ command: "github_pulls", payload: { state: "all" } });
  assert.equal(stateOnly.state, "all");
  assert.match(createBrowserApiRequest("github_pulls", stateOnly).path, /state=all$/);
});

test("GitHub read commands still reject malformed explicit repository overrides", () => {
  assert.throws(() => validateControlCommand({
    command: "github_pulls", payload: { owner: "../other" }
  }), /valid owner/i);
  assert.throws(() => validateControlCommand({
    command: "github_issues", payload: { repo: "../secrets" }
  }), /valid owner/i);
});


test("automatic retries are limited to idempotent read-only commands and transient failures", () => {
  for (const command of ["status", "inspect", "github_status", "github_repositories", "github_issues", "github_pulls", "github_workflows", "codespaces_status"]) {
    assert.equal(isRetryableControlFailure(command, Object.assign(new Error("temporary"), { statusCode: 503 })), true);
    assert.equal(isRetryableControlFailure(command, Object.assign(new Error("rate limited"), { statusCode: 429 })), true);
    assert.equal(isRetryableControlFailure(command, Object.assign(new Error("bad request"), { statusCode: 400 })), false);
  }
  for (const command of ["start", "stop", "navigate", "research", "video_research", "plan", "prepare", "execute", "codespaces_start", "codespaces_stop", "codespaces_restart", "unknown"]) {
    assert.equal(isRetryableControlFailure(command, Object.assign(new Error("temporary"), { statusCode: 503 })), false);
  }
  assert.equal(isRetryableControlFailure("github_issues", Object.assign(new Error("timeout"), { name: "TimeoutError" })), true);
  assert.equal(isRetryableControlFailure("github_issues", new TypeError("network unavailable")), true);
  assert.equal(isRetryableControlFailure("github_issues", new TypeError("invalid response shape")), false);
  assert.equal(isRetryableControlFailure("github_issues", new Error("permanent")), false);
});

test("workspace commands expose bounded operations and never arbitrary shell", () => {
  assert.deepEqual(validateControlCommand({ command: "workspace_status", payload: {} }), {});
  assert.deepEqual(validateControlCommand({ command: "workspace_status", payload: { taskId: "task-workspace-001" } }), { taskId: "task-workspace-001" });
  assert.throws(() => validateControlCommand({ command: "workspace_status", payload: { taskId: "../unsafe" } }), /taskId/i);
  assert.deepEqual(createBrowserApiRequest("workspace_status", { taskId: "task-workspace-001" }), { workspace: "status", payload: { taskId: "task-workspace-001" } });
  assert.deepEqual(validateControlCommand({ command: "workspace_read", payload: { path: "evo/index.html" } }), { path: "evo/index.html" });
  assert.throws(() => validateControlCommand({ command: "workspace_read", payload: { path: "../.env" } }), /relative path/i);
  assert.throws(() => validateControlCommand({ command: "workspace_read", payload: { path: "evo/index.html", command: "cat" } }), /unsupported/i);
  assert.equal(validateControlCommand({ command: "workspace_test", payload: { taskId: "task-workspace-001", suite: "code-agent" } }).suite, "code-agent");
  assert.throws(() => validateControlCommand({ command: "workspace_test", payload: { taskId: "task-workspace-001", suite: "shell" } }), /approved test suite/i);
  assert.throws(() => validateControlCommand({ command: "workspace_apply", payload: { taskId: "task-workspace-001", task: {}, approval: {}, command: "rm -rf" } }), /unsupported/i);
  assert.equal(createBrowserApiRequest("workspace_apply", {}).workspace, "apply");
});


test("coding commands accept bounded model inputs and map to proposal-only worker routes", () => {
  const files = [{ path: "evo/code-agent/example.mjs", sha: "a".repeat(40), content: "export const value = 1;" }];
  assert.deepEqual(validateControlCommand({ command: "code_generate", payload: { goal: "Add a helper", files } }), { goal: "Add a helper", files });
  assert.equal(createBrowserApiRequest("code_generate", { goal: "Add a helper", files }).workspace, "code-generate");
  assert.deepEqual(validateControlCommand({ command: "code_repair", payload: {
    goal: "Fix helper", previousTask: { objective: "x", files: [] }, files,
    testOutput: "AssertionError", attempt: 1
  }}).attempt, 1);
  assert.equal(createBrowserApiRequest("code_repair", {}).workspace, "code-repair");
  assert.throws(() => validateControlCommand({ command: "code_repair", payload: {
    goal: "Fix helper", previousTask: {}, files, testOutput: "x", attempt: 3
  }}), /repair/i);
});

test("Codespaces lifecycle commands are allowlisted and require no caller-supplied token", () => {
  for (const command of ["codespaces_status", "codespaces_start", "codespaces_stop", "codespaces_restart"]) {
    assert.deepEqual(validateControlCommand({ command, payload: {} }), {});
  }
  assert.equal(createBrowserApiRequest("codespaces_status", {}).method, "GET");
  assert.deepEqual(createBrowserApiRequest("codespaces_stop", {}).body, { action: "stop", confirmation: "STOP" });
  assert.deepEqual(createBrowserApiRequest("codespaces_restart", {}).body, { action: "restart", confirmation: "RESTART" });
  assert.throws(() => validateControlCommand({ command: "codespaces_stop", payload: { token: "secret" } }), /unsupported/i);
});

test("persistent engineering task queue commands validate bounded owner-scoped inputs", () => {
  const create = { taskId: "task-engineering-001", objective: "Build the next operator milestone.", repository: "Astrion-AGI/astrion-core", baseRef: "feat/evo-workspace-agent-runtime" };
  assert.deepEqual(validateControlCommand({ command: "engineering_task_create", payload: create }), create);
  assert.deepEqual(validateControlCommand({ command: "engineering_task_get", payload: { taskId: create.taskId } }), { taskId: create.taskId });
  assert.throws(() => validateControlCommand({ command: "engineering_task_create", payload: { ...create, baseRef: "../main" } }), /base ref/i);
  assert.throws(() => validateControlCommand({ command: "engineering_task_get", payload: { taskId: "../bad" } }), /task ID/i);
  assert.throws(() => validateControlCommand({ command: "engineering_task_approve", payload: { taskId: create.taskId, taskHash: "bad" } }), /proposal hash/i);
  assert.equal(createBrowserApiRequest("engineering_task_create", { task: create }).workspace, "engineering-task-create");
  assert.equal(createBrowserApiRequest("engineering_task_get", { taskId: create.taskId }).workspace, "engineering-task-get");
  assert.deepEqual(validateControlCommand({ command: "engineering_task_transition", payload: { taskId: create.taskId, to: "planning", message: "Plan the task." } }).to, "planning");
  assert.deepEqual(validateControlCommand({ command: "engineering_task_transition", payload: { taskId: create.taskId, to: "testing", message: "Test progress.", evidence: { passedSuites: ["code-agent"] } } }).evidence, { passedSuites: ["code-agent"] });
  assert.throws(() => validateControlCommand({ command: "engineering_task_attach", payload: { taskId: create.taskId, plan: [], proposal: {}, repairAttempt: 3 } }), /repair count/i);
  assert.throws(() => validateControlCommand({ command: "engineering_task_transition", payload: { taskId: create.taskId, to: "executing", message: "Skip owner approval." } }), /allowed state/i);
  assert.deepEqual(validateControlCommand({ command: "engineering_task_attach", payload: { taskId: create.taskId, plan: [{ id: "inspect", kind: "inspect", description: "Inspect." }], proposal: { objective: "Test", files: [] } } }).taskId, create.taskId);
  assert.deepEqual(validateControlCommand({ command: "engineering_task_approve", payload: { taskId: create.taskId, taskHash: "a".repeat(64) } }).taskHash, "a".repeat(64));
});


test("coordinated engineering proposals accept only exact allowlisted source paths and bounded evidence", () => {
  const payload = {
    taskId: "racing-task-001",
    domain: "racing",
    paths: ["games/astrion-racing/scripts/main.gd", "games/astrion-racing/scenes/race.tscn"],
    context: "Godot Android racing project; prioritize deterministic tests and Galaxy A07.",
    evidence: ["Founder observed inverted left/right touch steering."]
  };
  assert.deepEqual(validateControlCommand({ command: "engineering_task_coordinate_proposal", payload }), payload);
  assert.deepEqual(createBrowserApiRequest("engineering_task_coordinate_proposal", payload), {
    workspace: "engineering-task-coordinate-proposal", payload
  });
  assert.throws(() => validateControlCommand({
    command: "engineering_task_coordinate_proposal", payload: { ...payload, paths: ["../.env"] }
  }), /allowlisted source paths/i);
  assert.throws(() => validateControlCommand({
    command: "engineering_task_coordinate_proposal", payload: { ...payload, paths: ["games/astrion-racing/scripts/main.gd", "games/astrion-racing/scripts/main.gd"] }
  }), /allowlisted source paths/i);
  assert.throws(() => validateControlCommand({
    command: "engineering_task_coordinate_proposal", payload: { ...payload, domain: "research" }
  }), /allowlisted source paths/i);
  assert.throws(() => validateControlCommand({
    command: "engineering_task_coordinate_proposal", payload: { ...payload, paths: ["evo/browser-agent/server.mjs"] }
  }), /allowlisted source paths/i);
  const repair = {
    ...payload,
    paths: ["games/astrion-racing/scripts/lab/pure_pursuit_driver.gd"],
    previousProposal: { objective: "Tune pursuit steering.", files: [{
      path: "games/astrion-racing/scripts/lab/pure_pursuit_driver.gd",
      operation: "update", expectedSha: "a".repeat(40), content: "extends Node\\n"
    }] },
    testOutput: "Assertion failed: steering response",
    attempt: 1
  };
  assert.deepEqual(validateControlCommand({ command: "engineering_task_coordinate_proposal", payload: repair }), repair);
  const patchRepair = {
    ...repair,
    previousProposal: { objective: "Tune pursuit steering.", files: [{
      path: "games/astrion-racing/scripts/lab/pure_pursuit_driver.gd",
      operation: "replace", expectedSha: "a".repeat(40), search: "steer := 1.0",
      replace: "steer := 0.9", resultSha: "b".repeat(40)
    }] }
  };
  assert.deepEqual(validateControlCommand({ command: "engineering_task_coordinate_proposal", payload: patchRepair }), patchRepair);
  assert.throws(() => validateControlCommand({
    command: "engineering_task_coordinate_proposal", payload: { ...repair, attempt: 3 }
  }), /allowlisted source paths/i);
});


test("Racing workflow dispatch is a single owner-scoped allowlisted command", () => {
  assert.ok(CONTROL_COMMANDS.includes("github_dispatch_racing_proposal"));
  assert.deepEqual(validateControlCommand({ command: "github_dispatch_racing_proposal", payload: {} }), {
    sourceRef: "feat/racing-ai-wet-traffic-braking"
  });
  assert.deepEqual(validateControlCommand({ command: "github_dispatch_racing_proposal", payload: {
    sourceRef: "feat/racing-ai-wet-traffic-braking"
  } }), { sourceRef: "feat/racing-ai-wet-traffic-braking" });
  assert.throws(() => validateControlCommand({ command: "github_dispatch_racing_proposal", payload: {
    sourceRef: "main"
  } }), /allowlisted/i);
  assert.throws(() => validateControlCommand({ command: "github_dispatch_racing_proposal", payload: {
    sourceRef: "feat/racing-ai-wet-traffic-braking", method: "DELETE"
  } }), /unsupported/i);
  assert.deepEqual(validateControlCommand({ command: "github_dispatch_racing_proposal", payload: {
    sourceRef: "feat/racing-ai-wet-traffic-braking", objective: "Improve deterministic overtaking."
  } }), {
    sourceRef: "feat/racing-ai-wet-traffic-braking", objective: "Improve deterministic overtaking."
  });
  assert.throws(() => validateControlCommand({ command: "github_dispatch_racing_proposal", payload: {
    objective: "x".repeat(1001)
  } }), /1–1000 characters/i);
  assert.deepEqual(createBrowserApiRequest("github_dispatch_racing_proposal", {
    sourceRef: "feat/racing-ai-wet-traffic-braking"
  }), { githubAction: "github_dispatch_racing_proposal", payload: { sourceRef: "feat/racing-ai-wet-traffic-braking" } });
});


test("Racing workflow status is a read-only hosted command with no payload", () => {
  assert.ok(CONTROL_COMMANDS.includes("github_racing_proposal_status"));
  assert.deepEqual(validateControlCommand({ command: "github_racing_proposal_status", payload: {} }), {});
  assert.deepEqual(createBrowserApiRequest("github_racing_proposal_status", {}), {
    githubAction: "github_racing_proposal_status", payload: {}
  });
  assert.throws(() => validateControlCommand({ command: "github_racing_proposal_status", payload: { ref: "main" } }), /unsupported/i);
});

const dmpDescriptor = (prefix, domain = "engineering") => ({
  sprintTaskId: prefix + "-sprint-task",
  engineeringTaskId: prefix + "-engineering",
  objective: "Complete a bounded DMP engineering task.",
  repository: "Astrion-AGI/astrion-core",
  baseRef: "main",
  domain,
  paths: ["evo/code-agent/engineering-orchestrator.mjs"],
  context: "DMP protocol test.",
  evidence: ["Source path is allowlisted."],
  suite: "code-agent"
});

test("DMP commands validate owner-scoped dual missions and reject unsafe descriptors", () => {
  const valid = validateControlCommand({
    command: "dmp_start",
    requested_by: "00000000-0000-4000-8000-000000000001",
    payload: {
      sprintId: "dmp-protocol-sprint-001",
      founderMissionId: "dmp-protocol-founder-001",
      agentImprovementMissionId: "dmp-protocol-agent-001",
      founder: dmpDescriptor("founder-protocol"),
      agentImprovement: dmpDescriptor("agent-protocol"),
      maxConcurrency: 2
    }
  });
  assert.equal(valid.maxConcurrency, 2);
  assert.equal(valid.agentImprovement.domain, "engineering");
  assert.deepEqual(validateControlCommand({ command: "dmp_resume", payload: { sprintId: "dmp-protocol-sprint-001" } }), { sprintId: "dmp-protocol-sprint-001" });
  assert.deepEqual(validateControlCommand({ command: "dmp_status", payload: { sprintId: "dmp-protocol-sprint-001" } }), { sprintId: "dmp-protocol-sprint-001" });
  assert.throws(() => validateControlCommand({
    command: "dmp_start",
    requested_by: "00000000-0000-4000-8000-000000000001",
    payload: {
      sprintId: "dmp-protocol-sprint-002",
      founderMissionId: "dmp-protocol-founder-002",
      agentImprovementMissionId: "dmp-protocol-agent-002",
      founder: dmpDescriptor("founder-protocol2"),
      agentImprovement: { ...dmpDescriptor("agent-protocol2"), paths: ["../.env"] }
    }
  }), /bounded engineering-task validation/);
  assert.throws(() => validateControlCommand({
    command: "dmp_start",
    requested_by: "00000000-0000-4000-8000-000000000001",
    payload: {
      sprintId: "dmp-protocol-sprint-003",
      founderMissionId: "dmp-protocol-founder-003",
      agentImprovementMissionId: "dmp-protocol-agent-003",
      founder: dmpDescriptor("founder-protocol3"),
      agentImprovement: { ...dmpDescriptor("agent-protocol3", "racing"), paths: ["games/astrion-racing/README.md"] }
    }
  }), /Mission B must target/);
});

test("DMP protocol accepts exactly four independently scoped Mission-B workstreams", () => {
  const requested_by = "00000000-0000-4000-8000-000000000001";
  const agentImprovements = [
    dmpDescriptor("dmp-evo", "engineering"),
    { ...dmpDescriptor("dmp-data"), paths: ["evo/browser-agent/research-session.mjs"] },
    { ...dmpDescriptor("dmp-kse"), paths: ["evo/code-agent/astrion-agent-registry.mjs"] },
    { ...dmpDescriptor("dmp-vie"), paths: ["evo/browser-agent/video-research-session.mjs"], dependencies: ["dmp-kse-sprint-task"] }
  ];
  const payload = {
    sprintId: "dmp-four-protocol-001",
    founderMissionId: "dmp-four-founder-001",
    agentImprovementMissionId: "dmp-four-agent-001",
    founder: dmpDescriptor("dmp-founder"),
    agentImprovements,
    maxConcurrency: 5
  };
  const valid = validateControlCommand({ command: "dmp_start", requested_by, payload });
  assert.equal(valid.maxConcurrency, 5);
  assert.equal(valid.agentImprovements.length, 4);
  assert.equal(valid.agentImprovement.sprintTaskId, agentImprovements[0].sprintTaskId);
  assert.deepEqual(valid.agentImprovements[3].dependencies, ["dmp-kse-sprint-task"]);
  const planned = validateControlCommand({
    command: "dmp_start",
    requested_by,
    payload: {
      sprintId: "dmp-plan-protocol-001",
      founderMissionId: "dmp-plan-founder-001",
      agentImprovementMissionId: "dmp-plan-agent-001",
      founder: dmpDescriptor("dmp-plan-founder"),
      agentImprovementPlan: "mission_b_default",
      maxConcurrency: 5
    }
  });
  assert.equal(planned.agentImprovementPlan, "mission_b_default");
  assert.equal(planned.agentImprovements, undefined);
  assert.throws(() => validateControlCommand({
    command: "dmp_start", requested_by,
    payload: { sprintId: "dmp-plan-protocol-002", founderMissionId: "dmp-plan-founder-002", agentImprovementMissionId: "dmp-plan-agent-002", founder: dmpDescriptor("dmp-plan-founder2"), agentImprovementPlan: "unknown_plan", maxConcurrency: 5 }
  }), /registered mission_b_default/);
  assert.throws(() => validateControlCommand({
    command: "dmp_start", requested_by,
    payload: { sprintId: "dmp-plan-protocol-003", founderMissionId: "dmp-plan-founder-003", agentImprovementMissionId: "dmp-plan-agent-003", founder: dmpDescriptor("dmp-plan-founder3"), agentImprovementPlan: "mission_b_default", agentImprovement: dmpDescriptor("dmp-plan-manual"), maxConcurrency: 5 }
  }), /cannot be combined/);
  assert.throws(() => validateControlCommand({
    command: "dmp_start", requested_by,
    payload: { ...payload, agentImprovements: agentImprovements.slice(0, 3) }
  }), /exactly four/);
  assert.throws(() => validateControlCommand({
    command: "dmp_start", requested_by,
    payload: { ...payload, maxConcurrency: 4 }
  }), /concurrency of 5/);
  assert.throws(() => validateControlCommand({
    command: "dmp_start", requested_by,
    payload: { ...payload, agentImprovements: [agentImprovements[0], agentImprovements[0], ...agentImprovements.slice(2)] }
  }), /must be unique/);
  assert.throws(() => validateControlCommand({
    command: "dmp_start", requested_by,
    payload: { ...payload, agentImprovements: agentImprovements.map((task, index) => index === 0 ? { ...task, injected: true } : task) }
  }), /bounded engineering-task validation/);
  assert.throws(() => validateControlCommand({
    command: "dmp_start", requested_by,
    payload: { ...payload, agentImprovements: agentImprovements.map((task, index) => index === 0 ? { ...task, paths: ["evo/.env"] } : task) }
  }), /bounded engineering-task validation/);
});

test("DMP protocol accepts bounded public research and browser tasks", () => {
  const base = {
    sprintTaskId: "founder-research-sprint",
    objective: "Compare public research sources.",
    context: "Read-only public research."
  };
  const research = validateControlCommand({
    command: "dmp_start",
    requested_by: "00000000-0000-4000-8000-000000000001",
    payload: {
      sprintId: "dmp-research-protocol-001",
      founderMissionId: "dmp-research-founder",
      agentImprovementMissionId: "dmp-research-agent",
      founder: { ...base, kind: "research_task", urls: ["https://example.com/", "https://www.iana.org/domains/reserved"] },
      agentImprovement: dmpDescriptor("agent-research")
    }
  });
  assert.equal(research.founder.kind, "research_task");
  assert.equal(research.founder.urls.length, 2);

  const browser = validateControlCommand({
    command: "dmp_start",
    requested_by: "00000000-0000-4000-8000-000000000001",
    payload: {
      sprintId: "dmp-browser-protocol-001",
      founderMissionId: "dmp-browser-founder",
      agentImprovementMissionId: "dmp-browser-agent",
      founder: { ...base, sprintTaskId: "founder-browser-sprint", kind: "browser_task", url: "https://example.com/" },
      agentImprovement: dmpDescriptor("agent-browser")
    }
  });
  assert.equal(browser.founder.kind, "browser_task");
  assert.deepEqual(browser.founder.urls, ["https://example.com/"]);
});

test("DMP protocol constrains product and racing proposals to their own workspaces", () => {
  const common = {
    sprintTaskId: "founder-product-sprint",
    engineeringTaskId: "founder-product-engineering",
    objective: "Improve product experience.",
    repository: "Astrion-AGI/astrion-core",
    baseRef: "main",
    paths: ["product/README.md"],
    suite: "code-agent"
  };
  const valid = validateControlCommand({
    command: "dmp_start",
    requested_by: "00000000-0000-4000-8000-000000000001",
    payload: {
      sprintId: "dmp-product-protocol-001",
      founderMissionId: "dmp-product-founder",
      agentImprovementMissionId: "dmp-product-agent",
      founder: { ...common, kind: "product_task", domain: "product" },
      agentImprovement: dmpDescriptor("agent-product")
    }
  });
  assert.equal(valid.founder.domain, "product");
  assert.throws(() => validateControlCommand({
    command: "dmp_start",
    requested_by: "00000000-0000-4000-8000-000000000001",
    payload: {
      sprintId: "dmp-product-protocol-002",
      founderMissionId: "dmp-product-founder2",
      agentImprovementMissionId: "dmp-product-agent2",
      founder: { ...common, kind: "product_task", domain: "product", paths: ["evo/README.md"] },
      agentImprovement: dmpDescriptor("agent-product2")
    }
  }), /bounded engineering-task validation/);
});


test("DMP commands are routed exclusively through the authenticated hosted-controller SQL lane", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261228150000_dmp_hosted_command_lane.sql", import.meta.url), "utf8");
  const commands = ["dmp_start", "dmp_resume", "dmp_status", "engineering_task_read"];
  const retireStart = sql.indexOf("UPDATE private.evo_control_commands");
  assert.notEqual(retireStart, -1, "legacy command retirement update must exist");
  const retireEnd = sql.indexOf("\n\nALTER TABLE private.evo_control_commands", retireStart);
  assert.notEqual(retireEnd, -1, "legacy command retirement update must terminate");
  const retireBlock = sql.slice(retireStart, retireEnd);
  assert.ok(retireBlock.includes("SET status = 'failed'"));
  assert.ok(retireBlock.includes("WHERE command IN ('workspace_apply','workspace_test')"));
  assert.ok(retireBlock.includes("AND status IN ('queued','running')"),
    "legacy queued/running Codespace write/test commands must be retired before the new constraint is installed");
  const body = (name) => {
    const start = sql.indexOf("CREATE OR REPLACE FUNCTION public." + name);
    assert.notEqual(start, -1, name + " migration definition is required");
    const end = sql.indexOf("$function$;", start);
    assert.notEqual(end, -1, name + " function terminator is required");
    return sql.slice(start, end);
  };

  const codespaceClaim = body("evo_claim_command");
  const hostedClaim = body("evo_claim_controller_command");
  const enqueue = body("evo_enqueue_workspace_command");
  const wake = body("evo_authorize_hosted_worker_wake");
  const enqueueAllowlistStart = enqueue.indexOf("IF p_command <> ALL(ARRAY[");
  assert.notEqual(enqueueAllowlistStart, -1, "owner enqueue allowlist must be present");
  const enqueueAllowlistEnd = enqueue.indexOf("]::text[]) THEN", enqueueAllowlistStart);
  assert.notEqual(enqueueAllowlistEnd, -1, "owner enqueue allowlist must terminate");
  const enqueueAllowlist = enqueue.slice(enqueueAllowlistStart, enqueueAllowlistEnd);
  const hostedCommandsStart = enqueue.indexOf("hosted_commands text[] := ARRAY[");
  assert.notEqual(hostedCommandsStart, -1, "hosted command lane allowlist must be present");
  const hostedCommandsEnd = enqueue.indexOf("]::text[];", hostedCommandsStart);
  assert.notEqual(hostedCommandsEnd, -1, "hosted command lane allowlist must terminate");
  const hostedCommands = enqueue.slice(hostedCommandsStart, hostedCommandsEnd);
  const queueConstraintStart = sql.indexOf("ADD CONSTRAINT evo_control_commands_command_check");
  assert.notEqual(queueConstraintStart, -1, "queue command constraint must be updated");
  const queueConstraintEnd = sql.indexOf(");", queueConstraintStart);
  assert.notEqual(queueConstraintEnd, -1, "queue command constraint must terminate");
  const queueConstraint = sql.slice(queueConstraintStart, queueConstraintEnd);
  const baseConstraintStart = queueConstraint.indexOf("ARRAY[");
  const baseConstraintEnd = queueConstraint.indexOf("]::text[]", baseConstraintStart);
  assert.notEqual(baseConstraintStart, -1, "base command constraint array must exist");
  assert.notEqual(baseConstraintEnd, -1, "base command constraint array must terminate");
  const baseConstraint = queueConstraint.slice(baseConstraintStart, baseConstraintEnd);

  for (const command of commands) {
    assert.match(queueConstraint, new RegExp("'" + command + "'"));
    assert.match(codespaceClaim, new RegExp("'" + command + "'"));
    assert.match(hostedClaim, new RegExp("'" + command + "'"));
    assert.match(enqueueAllowlist, new RegExp("'" + command + "'"));
    assert.match(hostedCommands, new RegExp("'" + command + "'"));
    assert.match(wake, new RegExp("'" + command + "'"));
  }

  assert.match(codespaceClaim, /command <> ALL\(lifecycle_commands \|\| controller_commands\)/);
  assert.match(hostedClaim, /command = ANY\(controller_commands\)/);
  assert.match(enqueue, /role = 'owner'/);
  assert.doesNotMatch(enqueueAllowlist, /workspace_apply|workspace_test/,
    "new Codespace write/test commands must not be enqueueable");
  assert.doesNotMatch(baseConstraint, /workspace_apply|workspace_test/,
    "new Codespace write/test commands must not pass the active queue allowlist");
  assert.ok(queueConstraint.includes("command = ANY (ARRAY['workspace_apply','workspace_test']::text[])"));
  assert.ok(queueConstraint.includes("status = ANY (ARRAY['completed','failed','dead_letter']::text[])"),
    "retired commands may remain only as terminal audit rows");
  assert.match(enqueueAllowlist, /'browser_health'/,
    "passive browser health probes must remain owner-enqueueable");
  assert.ok(
    enqueue.includes("IF p_command IN ('codespaces_status','codespaces_start','codespaces_stop','codespaces_restart','browser_health')") &&
    enqueue.includes("AND p_payload <> '{}'::jsonb"),
    "browser health probes must accept no caller-supplied payload"
  );
  assert.doesNotMatch(codespaceClaim, /'browser_health'/,
    "browser health belongs to the Codespace worker lane, not the hosted-controller exclusion list");
  assert.doesNotMatch(hostedClaim, /'browser_health'/,
    "browser health must not be claimed by the hosted controller");
  assert.doesNotMatch(wake, /'browser_health'/,
    "browser health must not wake the hosted controller");
  assert.equal(enqueue.includes("VALUES ('codespaces_start'"), false,
    "DMP enqueue must never implicitly start a Codespace.");
  assert.match(wake, /requested_by = caller/);
  assert.match(wake, /status = 'queued'/);
  const retryableReads = hostedClaim.split("retryable_reads text[]")[1]?.split("]::text[]")[0] ?? "";
  assert.doesNotMatch(retryableReads, /dmp_(?:start|resume|status)/,
    "DMP commands must not be replayed automatically after an ambiguous worker failure.");
});
