import test from "node:test";
import assert from "node:assert/strict";
import { splitMjpegFrames, extractPublicYoutubeFrames } from "./youtube-playback-adapters.mjs";

function jpeg(width = 320, height = 180) {
  const header = Buffer.from([0xff,0xd8,0xff,0xc0,0x00,0x11,0x08,
    (height >> 8) & 255, height & 255, (width >> 8) & 255, width & 255,
    0x03,0x01,0x11,0x00,0x02,0x11,0x00,0x03,0x11,0x00]);
  return Buffer.concat([header, Buffer.alloc(256, 0x11), Buffer.from([0xff,0xd9])]);
}

test("splits bounded MJPEG output into fingerprinted JPEG evidence frames", () => {
  const frames = splitMjpegFrames(Buffer.concat([jpeg(), jpeg(640, 360)]), { maxFrames: 1 });
  assert.equal(frames.length, 1);
  assert.equal(frames[0].width, 320);
  assert.equal(frames[0].height, 180);
  assert.match(frames[0].sha256, /^[a-f0-9]{64}$/);
  assert.match(frames[0].dataUrl, /^data:image\/jpeg;base64,/);
});

test("rejects non-YouTube targets before starting an external process", async () => {
  let spawned = false;
  const result = await extractPublicYoutubeFrames({
    targetUrl: "https://example.com/video",
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    spawnImpl: () => { spawned = true; throw new Error("must not spawn"); }
  });
  assert.equal(result.status, "unsupported_target");
  assert.equal(spawned, false);
});

test("requires DNS validation and only accepts Google video media hosts", async () => {
  let checked = [];
  const result = await extractPublicYoutubeFrames({
    targetUrl: "https://www.youtube.com/watch?v=abc12345678",
    validateUrl: value => new URL(value),
    assertPublicResolution: async host => { checked.push(host); },
    spawnImpl: () => {
      const child = {
        stdout: { on(event, fn) { if (event === "data") queueMicrotask(() => fn(Buffer.from("https://evil.example/video\n"))); return this; } },
        stderr: { on() { return this; } },
        on(event, fn) { if (event === "close") queueMicrotask(() => fn(0)); return this; },
        kill() {}
      };
      return child;
    }
  });
  assert.equal(result.status, "media_host_not_allowed");
  assert.deepEqual(checked, ["www.youtube.com"]);
});
