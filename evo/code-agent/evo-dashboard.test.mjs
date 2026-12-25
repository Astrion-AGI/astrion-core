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
});

test("dashboard can resume a persisted queued task after an interrupted transition", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(match);
  assert.match(match[1], /lastEngineeringTaskState === "queued"\) await persistEngineeringTransition\("inspecting"/);
  assert.match(match[1], /workspaceGenerate"\)\.disabled = !\["queued", "inspecting", "planning"\]\.includes\(task\.state\)/);
});


test("founder dashboard renders persisted engineering audit events as safe text", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="workspaceTaskActivity"/);
  const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(match);
  assert.match(match[1], /function renderEngineeringActivity\(task\)/);
  assert.match(match[1], /task\.events\.slice\(-25\)/);
  assert.match(match[1], /detail\.textContent = typeof event\.message/);
  assert.match(match[1], /meta\.textContent = "Revision "/);
  assert.match(match[1], /renderEngineeringActivity\(task\);/);
});

test("founder dashboard shows safe owner-readable recovery decisions and attempt history", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="workspaceTaskRecovery"/);
  assert.match(html, /id="workspaceTaskRecoveryContent"/);
  const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(match);
  assert.match(match[1], /function renderEngineeringRecovery\(task\)/);
  assert.match(match[1], /recovery\.ownerMessage/);
  assert.match(match[1], /recovery\.nextStep/);
  assert.match(match[1], /history\.claimCount/);
  assert.match(match[1], /heading\.textContent/);
  assert.match(match[1], /renderEngineeringRecovery\(task\);/);
});

test("founder dashboard exposes explicit owner requeue only for lifecycle-paused tasks", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="workspaceTaskRequeueControls"/);
  assert.match(html, /id="workspaceTaskRequeueReason"/);
  assert.match(html, /id="workspaceTaskRequeue"/);
  const match = html.match(/<script type="module">([\\s\\S]*?)<\\/script>/);
  assert.ok(match);
  assert.match(match[1], /pause\.requiresOwner === true/);
  assert.match(match[1], /engineering_task_requeue/);
  assert.match(match[1], /waitWorkspaceCommand\("engineering_task_requeue"/);
  assert.match(match[1], /Owner requeue recorded/);
});
