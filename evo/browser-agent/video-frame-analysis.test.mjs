import test from "node:test";
import assert from "node:assert/strict";
import { analyzeVideoFrames } from "./video-frame-analysis.mjs";

test("sends selected frames only to the explicitly free multimodal model and returns structured lessons", async () => {
  const result = await analyzeVideoFrames({
    sourceUrl: "https://www.youtube.com/watch?v=video1",
    frames: [{ timestampSeconds: 3, width: 1280, height: 720, mimeType: "image/jpeg", data: "aGVsbG8=" }],
    env: { ASTRION_OPENROUTER_API_KEY: "test-key", ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true" },
    fetchImpl: async (url, options) => {
      assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
      const body = JSON.parse(options.body);
      assert.equal(body.model, "google/gemma-4-31b-it:free");
      assert.equal(body.messages[1].content[1].type, "image_url");
      return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({
        summary: "Night track uses strong light contrast.",
        observations: ["Timestamp 3s: bright fixture against dark background."],
        visualLessons: ["Use selective emissive fixtures."],
        mobileOptimizations: ["Bake static illumination."],
        originalRacingTasks: [{ title: "Improve Night City lighting", rationale: "Current contrast is weak.", implementationHint: "Vary static emissive light pools.", acceptanceCriteria: ["Add deterministic light pool variation.", "Keep draw calls bounded."] }],
        uncertainty: ["No performance measurements available."]
      }) } }] }) };
    }
  });
  assert.equal(result.provider, "openrouter");
  assert.equal(result.analysis.originalRacingTasks.length, 1);\n  assert.equal(result.analysis.originalRacingTasks[0].acceptanceCriteria.length, 2);
});

test("does not send images when the free provider is not configured", async () => {
  await assert.rejects(analyzeVideoFrames({
    sourceUrl: "https://www.youtube.com/watch?v=x",
    frames: [{ timestampSeconds: 1, mimeType: "image/jpeg", data: "aGVsbG8=" }],
    env: {}
  }), /ASTRION_OPENROUTER_API_KEY/);
});
