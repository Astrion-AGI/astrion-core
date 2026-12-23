import test from "node:test";
import assert from "node:assert/strict";

process.env.ASTRION_WORKSPACE_ROOT = "/workspaces/astrion-core";
const { runWorkspaceTests } = await import("./workspace-agent.mjs");

test("patched isolated runner copies pinned dependencies and passes all browser-agent tests", async () => {
  const result = await runWorkspaceTests({ taskId: "task-browser-dep-copy-v6", suite: "browser-agent" });
  assert.equal(result.passed, true, result.output);
  assert.equal(result.dependencySetup?.source, "existing-codespace-dependencies");
  assert.equal(result.dependencySetup?.copied, true);
  assert.match(result.output, /# tests 85/);
  assert.match(result.output, /# pass 85/);
  assert.match(result.output, /# fail 0/);
  assert.match(result.output, /# cancelled 0/);
}, { timeout: 180_000 });
