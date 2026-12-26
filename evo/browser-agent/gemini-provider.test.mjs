import test from "node:test";
import assert from "node:assert/strict";
import { buildGeminiRequest, extractGeminiText, requestGemini } from "./gemini-provider.mjs";

test("Gemini request uses fixed trusted host and server-side header credential", () => {
  const request = buildGeminiRequest({ input: { task: "review" }, env: { ASTRION_GEMINI_API_KEY: " test-key " } });
  assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
  assert.equal(request.options.headers["x-goog-api-key"], "test-key");
  assert.equal(request.options.headers.authorization, undefined);
  assert.equal(JSON.parse(request.options.body).generationConfig.maxOutputTokens, 2048);
});

test("Gemini refuses missing credentials, invalid model IDs and oversized inputs", () => {
  assert.throws(() => buildGeminiRequest({ input: "x", env: {} }), /not configured/);
  assert.throws(() => buildGeminiRequest({ input: "x", model: "../other", apiKey: "test" }), /Invalid Gemini model/);
  assert.throws(() => buildGeminiRequest({ input: "x".repeat(48_001), apiKey: "test" }), /48 KB/);
  assert.throws(() => buildGeminiRequest({ apiKey: "test" }), /serializable/);
});

test("Gemini response extraction is bounded and ignores non-text parts", () => {
  assert.equal(extractGeminiText({ candidates: [{ content: { parts: [{ text: "ok" }, { inlineData: "ignored" }] } }] }), "ok");
  assert.equal(extractGeminiText({ candidates: [{ content: { parts: [{ text: "x".repeat(13_000) }] } }] }).length, 12_000);
  assert.equal(extractGeminiText({ candidates: [] }), "");
});

test("Gemini request uses injectable fetch and reports quota failures without fallback", async () => {
  let called = false;
  const output = await requestGemini({ input: "review", apiKey: "test", fetchImpl: async (url, options) => {
    called = true;
    assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\//);
    assert.equal(options.method, "POST");
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"findings":[]}' }] } }] }) };
  }});
  assert.equal(called, true);
  assert.equal(output, '{"findings":[]}');
  await assert.rejects(() => requestGemini({ input: "review", apiKey: "test",
    fetchImpl: async () => ({ ok: false, status: 429 }) }), error => error.statusCode === 429 && /quota/.test(error.message));
});
