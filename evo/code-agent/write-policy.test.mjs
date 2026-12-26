import test from "node:test";
import assert from "node:assert/strict";
import { validateCodeTask, validateCodeBranch, assertCodeTaskApproval, CODE_AGENT_LIMITS } from "./write-policy.mjs";

test("accepts bounded source and test file changes", () => {
  const task = validateCodeTask({ objective: "Add a deterministic helper", files: [
    { path: "evo/code-agent/helper.mjs", operation: "create", content: "export const answer = 42;\n" },
    { path: "evo/code-agent/helper.test.mjs", operation: "create", content: "import test from 'node:test';\n" },
  ] });
  assert.equal(task.files.length, 2);
});

test("accepts an update only when an exact Git blob SHA is supplied", () => {
  const task = validateCodeTask({ objective: "Fix helper", files: [
    { path: "evo/core/model-gateway.ts", operation: "update", expectedSha: "a".repeat(40), content: "export {};" },
  ] });
  assert.equal(task.files[0].expectedSha, "a".repeat(40));
  assert.throws(() => validateCodeTask({ objective: "Fix helper", files: [
    { path: "evo/core/model-gateway.ts", operation: "update", content: "export {};" },
  ] }), /Expected file SHA/);
  assert.throws(() => validateCodeTask({ objective: "Bad SHA", files: [
    { path: "evo/core/model-gateway.ts", operation: "update", expectedSha: "abc123", content: "export {};" },
  ] }), /40-character/);
});

test("rejects path traversal, hidden configuration, workflows and dependency manifests", () => {
  for (const path of ["../README.md", "evo/../../.env", ".github/workflows/release.yml",
    "evo/.env.local", "evo/code-agent/package.json", "evo/code-agent/package-lock.json",
    "supabase/migrations/99999999999999_change.sql"]) {
    assert.throws(() => validateCodeTask({ objective: "Unsafe", files: [
      { path, operation: "create", content: "x" },
    ] }));
  }
});

test("rejects delete operations, duplicate paths, excessive files and oversized content", () => {
  assert.throws(() => validateCodeTask({ objective: "Delete file", files: [
    { path: "evo/code-agent/old.mjs", operation: "delete", content: "x" },
  ] }), /Only create, update and exact replace/);
  assert.throws(() => validateCodeTask({ objective: "Duplicate", files: [
    { path: "evo/code-agent/a.mjs", operation: "create", content: "a" },
    { path: "evo/code-agent/a.mjs", operation: "create", content: "b" },
  ] }), /same path/);
  assert.throws(() => validateCodeTask({ objective: "Too many", files: Array(21).fill(0).map((_, i) => ({
    path: "evo/code-agent/f" + i + ".mjs", operation: "create", content: "x",
  })) }), /between 1 and 20/);
  assert.throws(() => validateCodeTask({ objective: "Too large", files: [
    { path: "evo/code-agent/big.mjs", operation: "create", content: "x".repeat(200_001) },
  ] }), /200 KB/);
});

test("rejects aggregate task payloads larger than one megabyte", () => {
  const files = Array.from({ length: 6 }, (_, i) => ({
    path: "evo/code-agent/large" + i + ".mjs", operation: "create", content: "x".repeat(180_000)
  }));
  assert.throws(() => validateCodeTask({ objective: "Oversized aggregate", files }), /1 MB aggregate/);
});

test("branch names are restricted to isolated E.V.O. task branches", () => {
  assert.equal(validateCodeBranch("evo/task-fix-parser"), "evo/task-fix-parser");
  for (const branch of ["main", "feat/anything", "evo/task-UPPER", "evo/task-x;rm"]) {
    assert.throws(() => validateCodeBranch(branch));
  }
});

test("requires explicit, unexpired approval tied to the exact task", () => {
  const approval = { taskId: "task-1", approvedBy: "founder", expiresAt: 2000 };
  assert.equal(assertCodeTaskApproval(approval, "task-1", 1000), true);
  assert.throws(() => assertCodeTaskApproval(approval, "task-2", 1000), /approval/);
  assert.throws(() => assertCodeTaskApproval({ ...approval, expiresAt: 1000 }, "task-1", 1000), /approval/);
  assert.throws(() => assertCodeTaskApproval(null, "task-1", 1000), /approval/);
});

test("publishes conservative default limits", () => {
  assert.equal(CODE_AGENT_LIMITS.maxFiles, 20);
  assert.equal(CODE_AGENT_LIMITS.maxTaskBytes, 1_000_000);
  assert.ok(CODE_AGENT_LIMITS.forbiddenOperations.includes("merge"));
});


test("allows only bounded Godot source, scene, resource and shader file types", () => {
  for (const path of [
    "games/astrion-racing/scripts/main.gd",
    "games/astrion-racing/scenes/race.tscn",
    "games/astrion-racing/scenes/vehicle.tres",
    "games/astrion-racing/shaders/track.gdshader"
  ]) {
    assert.equal(validateCodeTask({
      objective: "Update an inspected Godot project file.",
      files: [{ path, operation: "create", content: "extends Node\n" }]
    }).files[0].path, path);
  }
  for (const path of ["games/astrion-racing/project.godot", "games/astrion-racing/package.json"]) {
    assert.throws(() => validateCodeTask({
      objective: "Change protected project configuration.",
      files: [{ path, operation: "create", content: "x" }]
    }));
  }
});


test("accepts exact SHA-bound replacement patches with deterministic result hashes", () => {
  const task = validateCodeTask({ objective: "Tune a production GDScript function", files: [{
    path: "games/astrion-racing/scripts/main.gd",
    operation: "replace",
    expectedSha: "a".repeat(40),
    search: "func update_ai():\\n    return 1",
    replace: "func update_ai():\\n    return 2",
    resultSha: "b".repeat(40)
  }] });
  assert.equal(task.files[0].operation, "replace");
  assert.equal(task.files[0].expectedSha, "a".repeat(40));
  assert.equal(task.files[0].resultSha, "b".repeat(40));
  assert.throws(() => validateCodeTask({ objective: "Unsafe patch", files: [{
    path: "games/astrion-racing/scripts/main.gd", operation: "replace",
    expectedSha: "a".repeat(40), search: "old", replace: "new"
  }] }), /bounded, distinct exact search and replacement/);
  assert.throws(() => validateCodeTask({ objective: "Missing base", files: [{
    path: "games/astrion-racing/scripts/main.gd", operation: "replace",
    search: "old", replace: "new", resultSha: "b".repeat(40)
  }] }), /Expected file SHA/);
});
