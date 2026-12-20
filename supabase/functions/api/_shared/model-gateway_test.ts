import { GeminiGenerateContentAdapter } from "./model-gateway.ts";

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
