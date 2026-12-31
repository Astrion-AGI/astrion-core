import test from "node:test";
import assert from "node:assert/strict";
import { MAX_LOCAL_VIDEO_BYTES, MAX_LOCAL_VIDEO_SECONDS, sampleLocalVideoFrameTimes, validateLocalVideoFile } from "./video-file-evidence.mjs";

test("accepts common local video formats and enforces the bounded file size", () => {
  assert.deepEqual(validateLocalVideoFile({ name: "race.mp4", type: "video/mp4", size: 1024 }), { valid: true });
  assert.deepEqual(validateLocalVideoFile({ name: "race.webm", type: "application/octet-stream", size: 1024 }), { valid: true });
  assert.equal(validateLocalVideoFile({ name: "race.exe", type: "application/octet-stream", size: 1024 }).valid, false);
  assert.equal(validateLocalVideoFile({ name: "race.mp4", type: "video/mp4", size: MAX_LOCAL_VIDEO_BYTES + 1 }).valid, false);
  assert.equal(validateLocalVideoFile(null).valid, false);
});

test("samples up to six distributed local-video timestamps within the clip", () => {
  const times = sampleLocalVideoFrameTimes(166, 6);
  assert.equal(times.length, 6);
  assert.ok(times[0] > 0 && times.at(-1) < 166);
  assert.ok(times.every((value, index) => index === 0 || value > times[index - 1]));
  assert.deepEqual(sampleLocalVideoFrameTimes(60, 1), [30]);
  assert.deepEqual(sampleLocalVideoFrameTimes(Infinity), []);
  assert.deepEqual(sampleLocalVideoFrameTimes(MAX_LOCAL_VIDEO_SECONDS + 1), []);
});
