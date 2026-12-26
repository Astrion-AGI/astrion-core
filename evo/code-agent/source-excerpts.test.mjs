import test from "node:test";
import assert from "node:assert/strict";
import { extractReviewExcerpts } from "./source-excerpts.mjs";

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
