import { GeminiGenerateContentAdapter, isGeminiSyntheticTestEligible, selectFreeTierProviders } from "./model-gateway.ts";

Deno.test("Gemini adapter sends API key in header and parses text output", async () => {
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  const adapter = new GeminiGenerateContentAdapter({
    apiKey: "test-secret-not-real",
    model: "gemini-3.8-flash",
    fetchImpl: async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(JSON.stringify({
        modelVersion: "gemini-3.8-flash",
        candidates: [{ content: { parts: [{ text: "Independent analysis." }] } }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  const result = await adapter.generate({
    purpose: "research",
    systemInstruction: "Analyze carefully.",
    untrustedInput: "Synthetic test only.",
    maxOutputTokens: 100,
    estimatedMaxCostUsd: 0,
  });
  if (!capturedUrl.endsWith("/v1beta/models/gemini-3.8-flash:generateContent")) throw new Error("Unexpected Gemini endpoint.");
  const headers = new Headers(capturedInit?.headers);
  if (headers.get("x-goog-api-key") !== "test-secret-not-real") throw new Error("API key was not sent in the expected header.");
  if (capturedUrl.includes("test-secret-not-real")) throw new Error("API key leaked into URL.");
  if (result.provider !== "gemini" || result.text !== "Independent analysis." || result.mock) throw new Error("Unexpected adapter result.");
});

Deno.test("Gemini adapter fails closed on provider errors without exposing response body", async () => {
  const adapter = new GeminiGenerateContentAdapter({
    apiKey: "test-secret-not-real",
    model: "gemini-3.8-flash",
    fetchImpl: async () => new Response("sensitive provider error payload", { status: 403 }),
  });
  let message = "";
  try {
    await adapter.generate({
      purpose: "research",
      systemInstruction: "Analyze carefully.",
      untrustedInput: "Synthetic test only.",
      maxOutputTokens: 100,
      estimatedMaxCostUsd: 0,
    });
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  if (!message.includes("HTTP 403") || message.includes("sensitive provider error payload")) {
    throw new Error("Provider error was not handled safely.");
  }
});


Deno.test("free provider selection requires both a configured key and explicit free-tier confirmation", () => {
  const none = selectFreeTierProviders({ groqApiKeyConfigured: false, groqFreeTierConfirmed: true, geminiApiKeyConfigured: true, geminiFreeTierConfirmed: false });
  if (none.length !== 0) throw new Error("A provider was selected without all free-tier conditions.");
  const groqOnly = selectFreeTierProviders({ groqApiKeyConfigured: true, groqFreeTierConfirmed: true, geminiApiKeyConfigured: true, geminiFreeTierConfirmed: false });
  if (groqOnly.join(",") !== "groq") throw new Error("Groq free-tier selection failed.");
  const both = selectFreeTierProviders({ groqApiKeyConfigured: true, groqFreeTierConfirmed: true, geminiApiKeyConfigured: true, geminiFreeTierConfirmed: true });
  if (both.join(",") !== "groq,gemini") throw new Error("Independent dual-provider selection failed.");
});


Deno.test("synthetic Gemini test requires both a configured key and explicit free-tier confirmation", () => {
  if (isGeminiSyntheticTestEligible({ apiKeyConfigured: false, freeTierConfirmed: true })) throw new Error("Missing key must block the test.");
  if (isGeminiSyntheticTestEligible({ apiKeyConfigured: true, freeTierConfirmed: false })) throw new Error("Missing free-tier confirmation must block the test.");
  if (!isGeminiSyntheticTestEligible({ apiKeyConfigured: true, freeTierConfirmed: true })) throw new Error("Confirmed free Gemini should be eligible.");
});


Deno.test("Gemini adapter retries transient 503 once and succeeds without fallback", async () => {
  let calls = 0;
  const adapter = new GeminiGenerateContentAdapter({
    apiKey: "test-secret-not-real",
    model: "gemini-3.8-flash",
    fetchImpl: async () => {
      calls++;
      if (calls === 1) return new Response("temporarily unavailable", { status: 503 });
      return new Response(JSON.stringify({
        modelVersion: "gemini-3.8-flash",
        candidates: [{ content: { parts: [{ text: "Recovered." }] } }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  const result = await adapter.generate({
    purpose: "research",
    systemInstruction: "Connectivity diagnostic.",
    untrustedInput: "Fixed synthetic input.",
    maxOutputTokens: 40,
    estimatedMaxCostUsd: 0,
  });
  if (calls !== 2 || result.text !== "Recovered." || result.provider !== "gemini") {
    throw new Error("Bounded Gemini 503 retry did not recover as expected.");
  }
});

Deno.test("Gemini adapter stops after three 503 responses and does not retry other errors", async () => {
  let calls = 0;
  const adapter = new GeminiGenerateContentAdapter({
    apiKey: "test-secret-not-real",
    model: "gemini-3.8-flash",
    fetchImpl: async () => {
      calls++;
      return new Response("temporary overload", { status: 503 });
    },
  });
  let message = "";
  try {
    await adapter.generate({
      purpose: "research",
      systemInstruction: "Connectivity diagnostic.",
      untrustedInput: "Fixed synthetic input.",
      maxOutputTokens: 40,
      estimatedMaxCostUsd: 0,
    });
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  if (calls !== 3 || !message.includes("HTTP 503")) {
    throw new Error("Gemini retry count or terminal error was unexpected.");
  }
});


Deno.test("Gemini adapter retries a per-attempt timeout with a fresh signal", async () => {
  let calls = 0;
  const signals: AbortSignal[] = [];
  const adapter = new GeminiGenerateContentAdapter({
    apiKey: "test-secret-not-real",
    model: "gemini-3.8-flash",
    fetchImpl: async (_input, init) => {
      calls++;
      signals.push(init?.signal as AbortSignal);
      if (calls === 1) throw new DOMException("timed out", "TimeoutError");
      return new Response(JSON.stringify({
        modelVersion: "gemini-3.8-flash",
        candidates: [{ content: { parts: [{ text: "Recovered after timeout." }] } }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  const result = await adapter.generate({
    purpose: "research",
    systemInstruction: "Connectivity diagnostic.",
    untrustedInput: "Fixed synthetic input.",
    maxOutputTokens: 40,
    estimatedMaxCostUsd: 0,
  });
  if (calls !== 2 || result.text !== "Recovered after timeout." || signals[0] === signals[1]) {
    throw new Error("Timeout retry did not use a fresh signal and recover.");
  }
});
