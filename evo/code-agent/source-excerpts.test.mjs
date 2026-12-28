import test from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { extractReviewExcerpts } from "./source-excerpts.mjs";
import { selectLatestRacingValidationRuns } from "./racing-ci-evidence.mjs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const mainSource = [
  "extends Node3D",
  "const AI_SPEED_PRESETS = [20.0, 25.0, 30.0]",
  "var opponent_cars: Array[Node3D] = []",
  "var difficulty_level := 1",
  "",
  "func _build_opponents():",
  "    var opponent_count := 3",
  "    return opponent_count",
  "",
  "func _update_opponent_pose(index: int):",
  "    var opponent_speed := AI_SPEED_PRESETS[difficulty_level]",
  "    return opponent_speed",
  "",
  "func _get_race_position():",
  "    return opponent_cars.size() + 1",
  "",
  "func _cycle_difficulty():",
  "    difficulty_level = (difficulty_level + 1) % AI_SPEED_PRESETS.size()",
  "",
  "func _filler():",
  ...Array(1_000).fill("    # deterministic simulation fixture padding")
].join("\n") + "\n";
const racingRegression = "extends SceneTree\nfunc _initialize():\n    assert(true)\n";
function bytes(value) {
  return Buffer.byteLength(value, "utf8");
}

test("large production Racing source yields bounded exact AI excerpts", () => {
  const excerpts = extractReviewExcerpts(
    mainSource,
    "Improve production AI opponent behavior and difficulty progression with deterministic regression coverage.",
    4_200
  );
  assert.ok(excerpts.length > 1);
  assert.ok(excerpts.every(excerpt => mainSource.includes(excerpt)));
  assert.ok(excerpts.reduce((sum, excerpt) => sum + bytes(excerpt), 0) <= 4_200);
  assert.ok(excerpts.some(excerpt => /_build_opponents|_update_opponent_pose/.test(excerpt)));
  assert.ok(excerpts.some(excerpt => /var opponent_count := 3/.test(excerpt)), "the full relevant AI function body must be included");
  assert.ok(excerpts.some(excerpt => /AI_SPEED_PRESETS/.test(excerpt)));
});

test("small regression tests remain complete reviewer-visible source", () => {
  const excerpts = extractReviewExcerpts(racingRegression, "Improve production AI opponent behavior.");
  assert.deepEqual(excerpts, [racingRegression]);
});

test("excerpt allocation respects a reduced shared review budget", () => {
  const excerpts = extractReviewExcerpts(mainSource, "Improve AI opponent behavior.", 2_000);
  assert.ok(excerpts.reduce((sum, excerpt) => sum + bytes(excerpt), 0) <= 2_000);
  assert.ok(excerpts.every(excerpt => mainSource.includes(excerpt)));
});


test("live Racing proposal runner parses without executing provider requests", () => {
  const runner = fileURLToPath(new URL("./live-racing-proposal.mjs", import.meta.url));
  assert.doesNotThrow(() => execFileSync(process.execPath, ["--check", runner], { stdio: "pipe" }));
});

test("live Racing workflow reviews only allowlisted source pushes and manual dispatches", async () => {
  const workflowPath = fileURLToPath(new URL("../../.github/workflows/evo-live-racing-proposal.yml", import.meta.url));
  const workflow = await readFile(workflowPath, "utf8");
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /push:\n\s+branches:/);
  assert.ok(workflow.includes("- feat/racing-route-race-progress"));
  for (const legacyBranch of ["feat/astrion-racing-foundation", "feat/racing-cinematic-visual-foundation", "feat/racing-ai-traffic-safety", "feat/racing-ai-brake-light-feedback"]) {
    assert.ok(!workflow.includes(legacyBranch));
  }
  assert.match(workflow, /games\/astrion-racing\/\*\*/);
  assert.match(workflow, /github\.event_name == 'push' && github\.ref_name/);
  assert.match(workflow, /github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'/);
  assert.doesNotMatch(workflow, /^\s*pull_request:/m);
  assert.match(workflow, /contents: read/);
  assert.match(workflow, /checks: read/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /actions\/cache@[a-f0-9]{40}/);
  assert.match(workflow, /astrion-racing-free-tier-usage-/);
  assert.doesNotMatch(workflow, /contents: write|pull-requests: write|deployments: write/);
});


test("Racing CI evidence requires both actual Godot validation and Android export jobs", () => {
  const latest = selectLatestRacingValidationRuns([
    { name: "Import and headless scene smoke test", status: "completed", conclusion: "success", started_at: "2026-12-26T18:00:00Z" },
    { name: "Build Android debug APK", status: "completed", conclusion: "success", started_at: "2026-12-26T18:05:00Z" },
    { name: "Unrelated workflow", status: "completed", conclusion: "failure", started_at: "2026-12-26T18:06:00Z" }
  ]);
  assert.deepEqual(latest.map(run => run.name), [
    "Import and headless scene smoke test", "Build Android debug APK"
  ]);
});

test("Racing CI evidence uses the latest attempt instead of stale failed reruns", () => {
  const latest = selectLatestRacingValidationRuns([
    { name: "Import and headless scene smoke test", status: "completed", conclusion: "failure", started_at: "2026-12-26T18:00:00Z" },
    { name: "Import and headless scene smoke test", status: "completed", conclusion: "success", started_at: "2026-12-26T18:05:00Z" },
    { name: "Build Android debug APK", status: "completed", conclusion: "success", started_at: "2026-12-26T18:04:00Z" }
  ]);
  assert.equal(latest[0].conclusion, "success");
});

test("Racing CI evidence fails closed while the latest validation attempt is running", () => {
  assert.throws(() => selectLatestRacingValidationRuns([
    { name: "Import and headless scene smoke test", status: "completed", conclusion: "success", started_at: "2026-12-26T18:00:00Z" },
    { name: "Import and headless scene smoke test", status: "in_progress", conclusion: null, started_at: "2026-12-26T18:05:00Z" },
    { name: "Build Android debug APK", status: "completed", conclusion: "success", started_at: "2026-12-26T18:04:00Z" }
  ]), /lacks both latest completed successful checks/);
});

test("Racing CI evidence rejects a source commit missing either required job", () => {
  assert.throws(() => selectLatestRacingValidationRuns([
    { name: "Import and headless scene smoke test", status: "completed", conclusion: "success", started_at: "2026-12-26T18:00:00Z" }
  ]), /lacks both latest completed successful checks/);
});

test("live Racing runner requests a bounded full page of check-run evidence", async () => {
  const runnerPath = fileURLToPath(new URL("./live-racing-proposal.mjs", import.meta.url));
  const runner = await readFile(runnerPath, "utf8");
  assert.match(runner, /\/check-runs\?per_page=100/);
  assert.match(runner, /selectLatestRacingValidationRuns\(checkData\.check_runs/);
});
