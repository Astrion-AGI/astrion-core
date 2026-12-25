import test from "node:test";
import assert from "node:assert/strict";
import { validateControlCommand, createBrowserApiRequest, CONTROL_COMMANDS, isRetryableControlFailure } from "./control-protocol.mjs";

test("exposes only the finite supervised command allowlist", () => {
  assert.deepEqual([...CONTROL_COMMANDS].sort(), ["browser_health","code_generate","code_repair","codespaces_restart","codespaces_start","codespaces_status","codespaces_stop","engineering_task_approve","engineering_task_attach","engineering_task_create","engineering_task_get","engineering_task_list","engineering_task_transition","execute","github_issues","github_pulls","github_repositories","github_status","github_workflows","inspect","navigate","plan","prepare","start","status","stop","workspace_apply","workspace_read","workspace_status","workspace_test"]);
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
  for (const command of ["status", "inspect", "github_status", "github_repositories", "github_issues", "github_pulls", "github_workflows", "codespaces_status", "engineering_task_list"]) {
    assert.equal(isRetryableControlFailure(command, Object.assign(new Error("temporary"), { statusCode: 503 })), true);
    assert.equal(isRetryableControlFailure(command, Object.assign(new Error("rate limited"), { statusCode: 429 })), true);
    assert.equal(isRetryableControlFailure(command, Object.assign(new Error("bad request"), { statusCode: 400 })), false);
  }
  for (const command of ["start", "stop", "navigate", "plan", "prepare", "execute", "codespaces_start", "codespaces_stop", "codespaces_restart", "unknown"]) {
    assert.equal(isRetryableControlFailure(command, Object.assign(new Error("temporary"), { statusCode: 503 })), false);
  }
  assert.equal(isRetryableControlFailure("github_issues", Object.assign(new Error("timeout"), { name: "TimeoutError" })), true);
  assert.equal(isRetryableControlFailure("github_issues", new TypeError("network unavailable")), true);
  assert.equal(isRetryableControlFailure("github_issues", new TypeError("invalid response shape")), false);
  assert.equal(isRetryableControlFailure("github_issues", new Error("permanent")), false);
  assert.equal(isRetryableControlFailure("engineering_task_approve", Object.assign(new Error("CI pending"), { code: "ASTRION_CI_PENDING" })), true);
  assert.equal(isRetryableControlFailure("engineering_task_approve", Object.assign(new Error("GitHub unavailable"), { status: 503 })), true);
  assert.equal(isRetryableControlFailure("engineering_task_approve", Object.assign(new Error("CI failed"), { status: 422 })), false);
  assert.equal(isRetryableControlFailure("engineering_task_approve", Object.assign(new Error("GitHub timeout"), { status: 502 })), true);
  assert.equal(isRetryableControlFailure("engineering_task_approve", Object.assign(new Error("owner rejected"), { status: 403 })), false);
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

test("allows only the bounded opt-in autonomous engineering preparation payload", () => {
  const taskId = "task-auto-prepare-001";
  assert.deepEqual(validateControlCommand({
    command: "engineering_task_attach",
    payload: { taskId, autoGenerate: true }
  }), { taskId, autoGenerate: true });
  assert.throws(() => validateControlCommand({
    command: "engineering_task_attach",
    payload: { taskId, autoGenerate: true, proposal: {} }
  }), /unsupported payload/i);
});

test("engineering task creation accepts only a boolean autonomous-preparation opt-in", () => {
  const payload = {
    taskId: "task-auto-create-001",
    objective: "Prepare a bounded source proposal.",
    repository: "Astrion-AGI/astrion-core",
    baseRef: "main",
    autoGenerate: true
  };
  assert.deepEqual(validateControlCommand({ command: "engineering_task_create", payload }), payload);
  assert.throws(() => validateControlCommand({
    command: "engineering_task_create", payload: { ...payload, autoGenerate: "yes" }
  }), /autoGenerate must be a boolean/i);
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
  assert.deepEqual(validateControlCommand({ command: "engineering_task_approve", payload: { taskId: create.taskId, taskHash: "a".repeat(64), phase: "finalize" } }), { taskId: create.taskId, taskHash: "a".repeat(64), phase: "finalize" });
  assert.throws(() => validateControlCommand({ command: "engineering_task_approve", payload: { taskId: create.taskId, taskHash: "a".repeat(64), phase: "execute" } }), /phase/i);
  assert.deepEqual(validateControlCommand({ command: "engineering_task_transition", payload: { taskId: create.taskId, to: "planning", message: "Plan the task." } }).to, "planning");
  assert.deepEqual(validateControlCommand({ command: "engineering_task_transition", payload: { taskId: create.taskId, to: "testing", message: "Test progress.", evidence: { passedSuites: ["code-agent"] } } }).evidence, { passedSuites: ["code-agent"] });
  assert.throws(() => validateControlCommand({ command: "engineering_task_attach", payload: { taskId: create.taskId, plan: [], proposal: {}, repairAttempt: 3 } }), /repair count/i);
  assert.throws(() => validateControlCommand({ command: "engineering_task_transition", payload: { taskId: create.taskId, to: "executing", message: "Skip owner approval." } }), /allowed state/i);
  assert.deepEqual(validateControlCommand({ command: "engineering_task_attach", payload: { taskId: create.taskId, plan: [{ id: "inspect", kind: "inspect", description: "Inspect." }], proposal: { objective: "Test", files: [] } } }).taskId, create.taskId);
  assert.deepEqual(validateControlCommand({ command: "engineering_task_approve", payload: { taskId: create.taskId, taskHash: "a".repeat(64) } }).taskHash, "a".repeat(64));
});

test("engineering task history accepts only a bounded limit and routes to the owner-scoped queue", () => {
  assert.deepEqual(validateControlCommand({ command: "engineering_task_list", payload: {} }), {});
  assert.deepEqual(validateControlCommand({ command: "engineering_task_list", payload: { limit: 20 } }), { limit: 20 });
  assert.deepEqual(createBrowserApiRequest("engineering_task_list", { limit: 20 }), { workspace: "engineering-task-list", payload: { limit: 20 } });
  assert.throws(() => validateControlCommand({ command: "engineering_task_list", payload: { limit: 51 } }), /between 1 and 50/);
  assert.throws(() => validateControlCommand({ command: "engineering_task_list", payload: { ownerId: "someone-else" } }), /unsupported payload/i);
});
