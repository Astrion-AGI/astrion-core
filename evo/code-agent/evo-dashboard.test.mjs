import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("E.V.O. dashboard inline module has valid JavaScript syntax", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(match, "E.V.O. dashboard module script must exist");
  const source = match[1].replace(/^import \{ createAuthClient \} from ["'][^"']+["'];?\s*/m, "");
  assert.doesNotThrow(() => new vm.Script(source, { filename: "evo/index.html:inline-module" }));
  assert.match(html, /id="workspaceTaskId"/, "dashboard must expose a task ID recovery field");
  assert.match(html, /id="workspaceTaskLoad"/, "dashboard must expose a task recovery action");
  assert.match(html, /id="workspaceTaskHistory"/, "dashboard must expose owner task history");
  assert.match(source, /waitWorkspaceCommand\("engineering_task_list"/, "history must use the authenticated owner queue");
  assert.match(source, /workspaceTaskHistoryList/, "history entries must be rendered in the dashboard");
  assert.match(source, /await \$\("workspaceTaskRefresh"\)\.onclick\(\)/, "task recovery must delegate to the existing refresh flow");
  assert.match(source, /engineering_task_get/, "refresh must retrieve the persistent task through the owner-scoped getter");
  assert.match(html, /id="workspaceTaskTimeline"/, "dashboard must expose a durable task activity timeline");
  assert.match(source, /renderEngineeringTaskTimeline\(task\)/, "refresh must render the stored task event history");
  assert.match(source, /item\.textContent = timestamp/, "task events must be rendered as text, not interpreted markup");
  assert.match(source, /\^\[a-z0-9\]\[a-z0-9-\]\{7,63\}\$/, "task IDs must be validated before enqueue");
});
