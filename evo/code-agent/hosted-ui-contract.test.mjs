import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const workerWorkflow = await readFile(new URL("../../.github/workflows/evo-hosted-control-worker.yml", import.meta.url), "utf8");

test("engineering proposals read pinned GitHub source and execute without Codespaces", () => {
  assert.match(html, /engineering_task_read/);
  assert.match(html, /engineering_task_approve/);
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
});
