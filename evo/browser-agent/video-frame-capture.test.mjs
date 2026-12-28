import test from "node:test";
import assert from "node:assert/strict";
import { capturePublicVideoFrames } from "./video-frame-capture.mjs";

function fakeContext({ finalUrl = "https://www.youtube.com/watch?v=video1" } = {}) {
  const calls = [];
  const video = {
    waitFor: async () => calls.push("wait"),
    evaluate: async (_fn, timestamp) => ({ durationSeconds: 60, currentTimeSeconds: timestamp, width: 1280, height: 720 }),
    screenshot: async () => Buffer.from("x".repeat(500))
  };
  const page = { goto: async url => calls.push(["goto", url]), url: () => finalUrl, locator: () => ({ first: () => video }), close: async () => calls.push("close") };
  return { calls, newPage: async () => page };
}
const validateUrl = value => { try { const url = new URL(value); return url.protocol === "https:" ? url : null; } catch { return null; } };
const assertPublicResolution = async host => { if (host !== "www.youtube.com") throw new Error("blocked"); };

test("captures bounded timestamped public YouTube frames in memory", async () => {
  const context = fakeContext();
  const result = await capturePublicVideoFrames({ context, videoUrl: "https://www.youtube.com/watch?v=video1", timestampsSeconds: [2, 8], validateUrl, assertPublicResolution });
  assert.equal(result.frames.length, 2);
  assert.equal(result.frames[1].timestampSeconds, 8);
  assert.equal(result.frames[0].mimeType, "image/jpeg");
  assert.ok(context.calls.includes("close"));
});

test("rejects non-YouTube, duplicate, excessive and out-of-range timestamps", async () => {
  const context = fakeContext();
  await assert.rejects(capturePublicVideoFrames({ context, videoUrl: "https://example.com/video", timestampsSeconds: [1], validateUrl, assertPublicResolution }), /Only public YouTube/);
  await assert.rejects(capturePublicVideoFrames({ context, videoUrl: "https://www.youtube.com/watch?v=x", timestampsSeconds: [1, 1], validateUrl, assertPublicResolution }), /unique/);
  await assert.rejects(capturePublicVideoFrames({ context, videoUrl: "https://www.youtube.com/watch?v=x", timestampsSeconds: [0, 1, 2, 3, 4], validateUrl, assertPublicResolution }), /one and four/);
  await assert.rejects(capturePublicVideoFrames({ context, videoUrl: "https://www.youtube.com/watch?v=x", timestampsSeconds: [3601], validateUrl, assertPublicResolution }), /between 0 and 3600/);
});

test("rejects redirects outside the approved host set and closes the tab", async () => {
  const context = fakeContext({ finalUrl: "https://evil.example/video" });
  await assert.rejects(capturePublicVideoFrames({ context, videoUrl: "https://www.youtube.com/watch?v=x", timestampsSeconds: [1], validateUrl, assertPublicResolution }), /redirected outside/);
  assert.ok(context.calls.includes("close"));
});
