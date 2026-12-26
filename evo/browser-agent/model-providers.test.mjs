import test from "node:test";
import assert from "node:assert/strict";
import { buildProviderRequest, extractProviderText, listSupportedProviders, requestModelPlan } from "./model-providers.mjs";

test("exposes the four configured independent model providers", () => {
  assert.deepEqual(listSupportedProviders(), ["openai", "anthropic", "groq", "openrouter", "deepseek", "qwen"]);
});

test("builds OpenAI Responses requests without storing prompts", () => {
  const request = buildProviderRequest({
    provider: "openai", apiKey: "test-key", model: "test-model",
    instructions: "system", input: { task: "inspect" }, env: {}
  });
  assert.equal(request.url, "https://api.openai.com/v1/responses");
  assert.equal(request.options.headers.authorization, "Bearer test-key");
  const body = JSON.parse(request.options.body);
  assert.equal(body.store, false);
  assert.equal(body.model, "test-model");
});

test("builds Anthropic Messages requests with server-side key header", () => {
  const request = buildProviderRequest({
    provider: "anthropic", apiKey: "claude-test", instructions: "system", input: "task", env: {}
  });
  assert.equal(request.url, "https://api.anthropic.com/v1/messages");
  assert.equal(request.options.headers["x-api-key"], "claude-test");
  assert.equal(request.options.headers["anthropic-version"], "2023-06-01");
  assert.equal(JSON.parse(request.options.body).messages[0].content, "task");
});

test("builds DeepSeek and Qwen OpenAI-compatible requests", () => {
  const deepseek = buildProviderRequest({ provider: "deepseek", apiKey: "ds", instructions: "s", input: "u", env: {} });
  const qwen = buildProviderRequest({ provider: "qwen", apiKey: "qw", instructions: "s", input: "u", env: {} });
  assert.equal(deepseek.url, "https://api.deepseek.com/chat/completions");
  assert.equal(qwen.url, "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions");
  assert.deepEqual(JSON.parse(qwen.options.body).response_format, { type: "json_object" });
});

test("requires provider-specific server credentials and rejects unknown providers", () => {
  assert.throws(() => buildProviderRequest({ provider: "anthropic", env: {} }), /ASTRION_ANTHROPIC_API_KEY/);
  assert.throws(() => buildProviderRequest({ provider: "other", apiKey: "x" }), /Unsupported/);
});

test("extracts provider-specific text response formats", () => {
  assert.equal(extractProviderText("openai", { output_text: "{\"status\":\"done\"}" }), "{\"status\":\"done\"}");
  assert.equal(extractProviderText("anthropic", { content: [{ type: "text", text: "claude output" }] }), "claude output");
  assert.equal(extractProviderText("deepseek", { choices: [{ message: { content: "{\"status\":\"ask\"}" } }] }), "{\"status\":\"ask\"}");
  assert.equal(extractProviderText("qwen", { choices: [{ message: { content: [{ type: "text", text: "qwen output" }] } }] }), "qwen output");
});

test("sends requests only to fixed provider endpoints", async () => {
  let seen;
  const result = await requestModelPlan({
    provider: "deepseek", apiKey: "secret", instructions: "system", input: "task", env: {},
    fetchImpl: async (url, options) => {
      seen = { url, options };
      return { ok: true, json: async () => ({ choices: [{ message: { content: "valid plan" } }] }) };
    }
  });
  assert.equal(seen.url, "https://api.deepseek.com/chat/completions");
  assert.equal(seen.options.headers.authorization, "Bearer secret");
  assert.equal(result, "valid plan");
});

test("maps rate limits without exposing provider response bodies", async () => {
  await assert.rejects(requestModelPlan({
    provider: "qwen", apiKey: "secret", instructions: "s", input: "u", env: {},
    fetchImpl: async () => ({ ok: false, status: 429, text: async () => "sensitive provider payload" })
  }), error => error.statusCode === 429 && !error.message.includes("sensitive"));
});


test("builds Groq free-plan requests against its fixed OpenAI-compatible endpoint", () => {
  const request = buildProviderRequest({ provider: "groq", apiKey: "groq-test", instructions: "system", input: "task", env: {} });
  assert.equal(request.url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(request.options.headers.authorization, "Bearer groq-test");
  assert.equal(JSON.parse(request.options.body).model, "openai/gpt-oss-20b");
});

test("OpenRouter defaults to its free-only router and rejects paid model IDs", () => {
  const request = buildProviderRequest({ provider: "openrouter", apiKey: "or-test", instructions: "system", input: "task", env: {} });
  assert.equal(request.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(JSON.parse(request.options.body).model, "openrouter/free");
  assert.throws(() => buildProviderRequest({ provider: "openrouter", apiKey: "or-test", model: "openai/gpt-4o", instructions: "s", input: "u", env: {} }), /restricted to explicitly free/);
  const pinned = buildProviderRequest({ provider: "openrouter", apiKey: "or-test", model: "google/gemma-4-31b-it:free", instructions: "s", input: "u", env: {} });
  assert.equal(JSON.parse(pinned.options.body).model, "google/gemma-4-31b-it:free");
});

test("Groq and OpenRouter require separate trusted server credentials", () => {
  assert.throws(() => buildProviderRequest({ provider: "groq", env: {} }), /ASTRION_GROQ_API_KEY/);
  assert.throws(() => buildProviderRequest({ provider: "openrouter", env: {} }), /ASTRION_OPENROUTER_API_KEY/);
});
