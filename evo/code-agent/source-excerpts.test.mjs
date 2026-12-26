import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { extractReviewExcerpts } from "./source-excerpts.mjs";

const mainSource = await readFile(new URL("../../games/astrion-racing/scripts/main.gd", import.meta.url), "utf8");
const racingRegression = await readFile(new URL("../../games/astrion-racing/tests/racing_regression.gd", import.meta.url), "utf8");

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
