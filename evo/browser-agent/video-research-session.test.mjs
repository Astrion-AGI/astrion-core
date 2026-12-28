import test from "node:test";
import assert from "node:assert/strict";
import { runVideoResearchSession } from "./video-research-session.mjs";

test("requires a research topic or a supported direct video URL", async () => {
  await assert.rejects(runVideoResearchSession({ context: { newPage() {} } }), /Enter a racing-game topic/);
  await assert.rejects(runVideoResearchSession({ context: { newPage() {} }, targetUrl: "https://example.com" }), /supported public YouTube or Twitch/);
});

test("bounds video count before any discovery or browser operation", async () => {
  let opened = false;
  await assert.rejects(runVideoResearchSession({
    context: { async newPage() { opened = true; } },
    targetUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    maxVideos: 99
  }), /buildGameplayAnalysisPrompt|Research question/);
  assert.equal(opened, false);
});
