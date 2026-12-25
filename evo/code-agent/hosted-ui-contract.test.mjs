import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const workerWorkflow = await readFile(new URL("../../.github/workflows/evo-hosted-control-worker.yml", import.meta.url), "utf8");

test("inline E.V.O. dashboard module parses as JavaScript", () => {
  const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(match, "E.V.O. dashboard module script is present");
  const directory = mkdtempSync(join(tmpdir(), "evo-dashboard-check-"));
  const file = join(directory, "index.mjs");
  try {
    writeFileSync(file, match[1]);
    const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout || "Dashboard module syntax check failed.");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("engineering proposals read pinned GitHub source and execute without Codespaces", () => {
  assert.match(html, /engineering_task_read/);
  assert.match(html, /engineering_task_approve/);
  assert.match(html, /engineering_task_publish_pr/);
  assert.match(html, /workspacePublishPr/);
  assert.match(html, /draft GitHub pull request/);
  assert.match(html, /pinned GitHub base commit/);
  assert.match(html, /hosted isolated execution/);
  assert.doesNotMatch(html, /workspace_apply/);
  assert.doesNotMatch(html, /workspace_test/);
  assert.doesNotMatch(html, /workspaceTestCode|workspaceTestBrowser/);
});

test("hosted task refresh displays persisted test evidence instead of probing Codespaces", () => {
  const refresh = html.slice(html.indexOf('$("workspaceTaskRefresh").onclick'), html.indexOf('$("workspaceInspect").onclick'));
  assert.match(refresh, /hostedExecution/);
  assert.match(refresh, /ready_for_review/);
  assert.match(refresh, /repairing/);
  assert.doesNotMatch(refresh, /workspace_status/);
});

test("live hosted execution and provider calls remain explicitly disabled", () => {
  assert.match(workerWorkflow, /ASTRION_EVO_HOSTED_ENGINEERING_ENABLED:\s*"false"/);
  assert.match(workerWorkflow, /ASTRION_EVO_FREE_PROVIDER_CONFIRMED:\s*"false"/);
  assert.match(workerWorkflow, /ASTRION_EVO_PUBLISH_ENABLED:\s*"false"/);
});
