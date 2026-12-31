import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("VIE dashboard embeds a syntactically valid local-video extraction flow", async () => {
  const html = await readFile(new URL("./index.html", import.meta.url), "utf8");
  assert.match(html, /id="localVideoFile"/);
  assert.match(html, /id="localVideoAnalyze"/);\n  assert.match(html, /id="localVideoTranscribeAudio"/);\n  assert.match(html, /transcribeLocalVideoAudio/);\n  assert.match(html, /video-transcription/);
  assert.match(html, /Extract real frames and analyze/);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length > 0, "dashboard inline script exists");
  assert.doesNotThrow(() => new vm.Script(scripts.at(-1)[1]), "dashboard script parses");
});
