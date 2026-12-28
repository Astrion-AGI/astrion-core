import test from "node:test";
import assert from "node:assert/strict";
import { runVideoResearchSession } from "./video-research-session.mjs";

test("requires a research topic or a supported direct video URL", async () => {
  await assert.rejects(runVideoResearchSession({ context: { newPage() {} } }), /Enter a racing-game topic/);
  await assert.rejects(runVideoResearchSession({ context: { newPage() {} }, targetUrl: "https://example.com" }), /supported public YouTube or Twitch/);
});

test("checks the public network policy before opening a direct video page", async () => {
  let opened = false;
  await assert.rejects(runVideoResearchSession({
    context: { async newPage() { opened = true; } },
    targetUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    validateUrl: () => { throw new Error("blocked public URL"); },
    assertPublicResolution: async () => {}
  }), /blocked public URL/);
  assert.equal(opened, false);
});
