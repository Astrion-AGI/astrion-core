import test from "node:test";
import assert from "node:assert/strict";
import { normalizeGeminiVideoReport, requestGeminiYoutubeAnalysis } from "./gemini-video-analysis.mjs";

const url = "https://www.youtube.com/watch?v=abcDEF12345";
const env = { ASTRION_GEMINI_API_KEY: "test-key", ASTRION_GEMINI_FREE_TIER_CONFIRMED: "true" };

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
      return {
        ok: true,
        async json() {
          return {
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
          };
        }
      };
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.source, "gemini_youtube_url");
  assert.equal(result.verification.status, "model_attested");
  assert.equal(result.analysis.keyMoments[0].timestamp, "00:00:12");
  assert.equal(result.analysis.keyMoments[0].evidenceStatus, "model_attested");
  assert.ok(request.endpoint.endsWith("/models/gemini-3.8-flash:generateContent"));
  assert.equal(request.body.contents[0].parts[0].fileData.fileUri, url);
  assert.equal(request.options.headers["x-goog-api-key"], "test-key");
  assert.equal(result.billing, "not_verified");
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


test("retries one transient Gemini 503 and succeeds without changing providers", async () => {
  let calls = 0;
  const delays = [];
  const result = await requestGeminiYoutubeAnalysis({
    targetUrl: url, env,
    sleepImpl: async ms => delays.push(ms),
    fetchImpl: async () => {
      calls++;
      if (calls === 1) return { ok: false, status: 503 };
      return {
        ok: true,
        async json() {
          return { candidates: [{ content: { parts: [{ text: JSON.stringify({ title: "Recovered", summary: "Recovered report." }) }] } }] };
        }
      };
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.attempts, 2);
  assert.equal(calls, 2);
  assert.deepEqual(delays, [1000]);
});

test("does not retry quota responses without a Retry-After instruction", async () => {
  let calls = 0;
  const result = await requestGeminiYoutubeAnalysis({
    targetUrl: url, env,
    sleepImpl: async () => assert.fail("must not sleep"),
    fetchImpl: async () => { calls++; return { ok: false, status: 429 }; }
  });
  assert.equal(result.status, "quota_limited");
  assert.equal(result.attempts, 1);
  assert.equal(calls, 1);
});

test("does not keep a worker occupied when Retry-After exceeds five seconds", async () => {
  let calls = 0;
  const result = await requestGeminiYoutubeAnalysis({
    targetUrl: url, env,
    sleepImpl: async () => assert.fail("long provider wait must not occupy worker"),
    fetchImpl: async () => {
      calls++;
      return { ok: false, status: 503, headers: { get: () => "30" } };
    }
  });
  assert.equal(result.status, "provider_unavailable");
  assert.equal(result.attempts, 1);
  assert.equal(calls, 1);
});
