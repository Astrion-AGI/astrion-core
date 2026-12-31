import test from "node:test";
import assert from "node:assert/strict";
import { normalizeGeminiVideoReport, requestGeminiYoutubeAnalysis } from "./gemini-video-analysis.mjs";

const url = "https://www.youtube.com/watch?v=abcDEF12345";
const env = { ASTRION_GEMINI_API_KEY: "test-key", ASTRION_GEMINI_FREE_TIER_CONFIRMED: "true" };

function streamResponse(payload) {
  const encoded = new TextEncoder().encode("data: " + JSON.stringify(payload) + "\n\n");
  return { ok: true, body: (async function* () { yield encoded; })() };
}

test("requires a valid public YouTube video and explicit free-tier configuration", async () => {
  assert.equal((await requestGeminiYoutubeAnalysis({ targetUrl: "https://example.com", env })).status, "unsupported_source");
  assert.equal((await requestGeminiYoutubeAnalysis({ targetUrl: url, env: {} })).status, "not_configured");
});

test("sends the YouTube URL as video file data to Gemini and returns model-attested timestamped observations", async () => {
  let request;
  const result = await requestGeminiYoutubeAnalysis({
    targetUrl: url,
    query: "Explain what happens",
    env,
    fetchImpl: async (endpoint, options) => {
      request = { endpoint, options, body: JSON.parse(options.body) };
      return streamResponse({
        modelVersion: "gemini-test",
        candidates: [{ content: { parts: [{ text: JSON.stringify({
          title: "Test video",
          summary: "A person demonstrates a process.",
          keyMoments: [{ timestamp: "00:00:12", observation: "The demonstration begins.", category: "action" }],
          scenes: [{ start: "00:00:00", end: "00:00:30", description: "A workshop." }],
          spokenContent: [{ timestamp: "00:00:15", text: "Let's begin.", speaker: "Narrator" }],
          notableDetails: ["A red tool is visible."],
          limitations: []
        }) }] } }],
        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, totalTokenCount: 150 }
      });
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.source, "gemini_youtube_url");
  assert.equal(result.verification.status, "model_attested");
  assert.equal(result.analysis.keyMoments[0].timestamp, "00:00:12");
  assert.equal(result.analysis.keyMoments[0].evidenceStatus, "model_attested");
  assert.ok(request.endpoint.endsWith("/models/gemini-3.8-flash:streamGenerateContent?alt=sse"));
  assert.equal(request.body.contents[0].parts[0].fileData.fileUri, url);
  assert.equal(request.options.headers["x-goog-api-key"], "test-key");
  assert.deepEqual(result.usage, {
    promptTokenCount: 100,
    candidatesTokenCount: 50,
    totalTokenCount: 150
  });
  assert.equal(result.billing, "not_verified");
});

test("retries one transient Gemini 503 and returns the video report", async () => {
  let calls = 0;
  const result = await requestGeminiYoutubeAnalysis({
    targetUrl: url,
    env,
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return { ok: false, status: 503 };
      return streamResponse({
        modelVersion: "gemini-test",
        candidates: [{ content: { parts: [{ text: JSON.stringify({
          title: "Recovered test video",
          summary: "The video was analyzed after one transient provider outage.",
          keyMoments: [{ timestamp: "00:00:05", observation: "A car accelerates.", category: "action" }],
          scenes: [],
          spokenContent: [],
          notableDetails: [],
          limitations: []
        }) }] } }]
      });
    }
  });
  assert.equal(calls, 2);
  assert.equal(result.status, "analyzed");
  assert.equal(result.analysis.title, "Recovered test video");
});

test("does not call Gemini when free-tier confirmation is absent", async () => {
  let called = false;
  const result = await requestGeminiYoutubeAnalysis({
    targetUrl: url,
    env: { ASTRION_GEMINI_API_KEY: "test-key" },
    fetchImpl: async () => { called = true; throw new Error("unexpected"); }
  });
  assert.equal(result.status, "not_configured");
  assert.equal(called, false);
});

test("normalizes malformed and oversized model content defensively", () => {
  assert.equal(normalizeGeminiVideoReport("not json"), null);
  const result = normalizeGeminiVideoReport({ summary: "ok", keyMoments: [{ timestamp: "00:01", observation: "event" }] });
  assert.equal(result.keyMoments[0].evidenceStatus, "model_attested");
});
