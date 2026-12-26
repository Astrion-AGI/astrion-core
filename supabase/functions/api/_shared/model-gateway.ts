// Provider-neutral model gateway for independent E.V.O.
import { evaluateAiProposal } from "../../../../evo/security/ai-security-guardian.mjs";
// Server-side adapters may call explicitly configured providers; browser code never receives provider credentials.
export type ModelPurpose = "summarize" | "classify" | "research" | "draft" | "improve";
export interface ModelRequest {
  purpose: ModelPurpose;
  systemInstruction: string;
  untrustedInput: string;
  maxOutputTokens: number;
  estimatedMaxCostUsd: number;
}
export interface ModelResult {
  text: string;
  provider: string;
  model: string;
  inputCharacters: number;
  mock: boolean;
}
export interface ModelAdapter {
  readonly provider: string;
  generate(request: ModelRequest): Promise<ModelResult>;
}
export interface GatewayPolicy {
  allowedPurposes: readonly ModelPurpose[];
  maxInputCharacters: number;
  maxOutputTokens: number;
  maxEstimatedCostUsd: number;
}
export const DEFAULT_GATEWAY_POLICY: GatewayPolicy = {
  allowedPurposes: ["summarize", "classify", "research", "draft", "improve"],
  maxInputCharacters: 10_000,
  maxOutputTokens: 600,
  maxEstimatedCostUsd: 0.02,
};
export class ModelGateway {
  constructor(private readonly adapter: ModelAdapter, private readonly policy: GatewayPolicy = DEFAULT_GATEWAY_POLICY) {}
  async run(request: ModelRequest): Promise<ModelResult> {
    if (!this.policy.allowedPurposes.includes(request.purpose)) throw new Error("This model purpose is not allowed.");
    if (!request.systemInstruction.trim()) throw new Error("A system instruction is required.");
    if (request.systemInstruction.length + request.untrustedInput.length > this.policy.maxInputCharacters) throw new Error("Model input exceeds the configured character limit.");
    if (!Number.isInteger(request.maxOutputTokens) || request.maxOutputTokens < 1 || request.maxOutputTokens > this.policy.maxOutputTokens) throw new Error("Requested output limit exceeds gateway policy.");
    if (!Number.isFinite(request.estimatedMaxCostUsd) || request.estimatedMaxCostUsd < 0 || request.estimatedMaxCostUsd > this.policy.maxEstimatedCostUsd) throw new Error("Estimated cost exceeds gateway policy.");
    const guardedInput = evaluateAiProposal({
      provider: "untrusted-input",
      action: request.purpose,
      source: "user",
      content: request.untrustedInput,
    });
    if (guardedInput.decision !== "allow_untrusted_data" || !("content" in guardedInput) || typeof guardedInput.content !== "string") {
      throw new Error("AI Security Guardian blocked untrusted model input: " + guardedInput.reason + ".");
    }
    const result = await this.adapter.generate({ ...request, untrustedInput: guardedInput.content });
    if (!result || typeof result.text !== "string" || result.text.length === 0 || result.text.length > 12_000) throw new Error("Model adapter returned an invalid result.");
    const guarded = evaluateAiProposal({
      provider: result.provider,
      action: request.purpose,
      source: "model",
      content: result.text,
    });
    if (guarded.decision !== "allow_untrusted_data" || !("content" in guarded) || typeof guarded.content !== "string") {
      throw new Error("AI Security Guardian blocked model output: " + guarded.reason + ".");
    }
    return { ...result, text: guarded.content };
  }
}
// Deterministic development/test adapter. It is not an AI model.
export class MockModelAdapter implements ModelAdapter {
  readonly provider = "mock";
  async generate(request: ModelRequest): Promise<ModelResult> {
    return {
      text: "[MOCK ONLY] E.V.O. received a " + request.purpose + " request. No AI model was called.",
      provider: this.provider,
      model: "deterministic-mock-v1",
      inputCharacters: request.systemInstruction.length + request.untrustedInput.length,
      mock: true,
    };
  }
}

/**
 * Provider-neutral adapter for OpenAI Responses-compatible APIs.
 * Credentials are supplied only by the server runtime; never by the browser.
 */
export class ResponsesApiAdapter implements ModelAdapter {
  readonly provider: string;
  constructor(
    private readonly config: {
      provider: string;
      endpoint: string;
      apiKey: string;
      model: string;
      fetchImpl?: typeof fetch;
    },
  ) {
    if (!config.provider.trim() || !config.apiKey.trim() || !config.model.trim()) {
      throw new Error("Model provider configuration is incomplete.");
    }
    const endpoint = new URL(config.endpoint);
    if (endpoint.protocol !== "https:") throw new Error("Model provider endpoint must use HTTPS.");
    this.provider = config.provider;
  }

  async generate(request: ModelRequest): Promise<ModelResult> {
    const fetchImpl = this.config.fetchImpl ?? fetch;
    let response: Response;
    try {
      response = await fetchImpl(this.config.endpoint, {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + this.config.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.config.model,
        ...(this.config.provider === "openai" ? { store: false } : {}),
        max_output_tokens: request.maxOutputTokens,
        instructions: request.systemInstruction,
        input: request.untrustedInput,
      }),
      signal: AbortSignal.timeout(20000),
      });
    } catch (error) {
      const providerLabel = this.provider === "groq" ? "Groq" : this.provider;
      const isTimeout = error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError");
      if (isTimeout) throw new Error(providerLabel + " request timed out after 20 seconds. No retry or fallback was attempted.");
      throw new Error(providerLabel + " connection failed before a response was received.");
    }
    if (!response.ok) {
      if (this.provider === "groq" && response.status === 429) throw new Error("Groq free-tier quota or rate limit was exceeded (HTTP 429). No retry or fallback was attempted.");
      if (this.provider === "groq" && response.status === 503) throw new Error("Groq is temporarily overloaded (HTTP 503). No retry or fallback was attempted.");
      const providerLabel = this.provider === "groq" ? "Groq" : this.provider;
      throw new Error(providerLabel + " could not complete the request (HTTP " + response.status + ").");
    }
    const result = await response.json() as Record<string, unknown>;
    const output = Array.isArray(result.output) ? result.output : [];
    const text = output.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const content = (item as Record<string, unknown>).content;
      return Array.isArray(content) ? content : [];
    }).filter((part) => part && typeof part === "object" && (part as Record<string, unknown>).type === "output_text")
      .map((part) => String((part as Record<string, unknown>).text || "")).join(" ");
    if (!text || text.length > 12000) throw new Error("The model provider returned no usable output.");
    return {
      text,
      provider: this.provider,
      model: String(result.model || this.config.model).slice(0, 120),
      inputCharacters: request.systemInstruction.length + request.untrustedInput.length,
      mock: false,
    };
  }
}


/**
 * Google Gemini Developer API adapter using generateContent.
 * API keys are sent only in the x-goog-api-key header from the server runtime.
 * This adapter does not enable Google Search grounding or other billable tools.
 */
export class GeminiGenerateContentAdapter implements ModelAdapter {
  readonly provider = "gemini";
  constructor(
    private readonly config: {
      apiKey: string;
      model: string;
      fetchImpl?: typeof fetch;
    },
  ) {
    if (!config.apiKey.trim() || !config.model.trim()) {
      throw new Error("Gemini provider configuration is incomplete.");
    }
  }

  async generate(request: ModelRequest): Promise<ModelResult> {
    const fetchImpl = this.config.fetchImpl ?? fetch;
    const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(this.config.model) + ":generateContent";
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: request.systemInstruction }] },
      contents: [{ role: "user", parts: [{ text: request.untrustedInput }] }],
      generationConfig: { maxOutputTokens: request.maxOutputTokens },
    });
    // One bounded request only: repeated 45-second retries caused the browser
    // connection to expire while the edge function kept waiting. Never switch
    // providers or retry timeouts; this diagnostic must fail promptly and safely.
    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "x-goog-api-key": this.config.apiKey,
          "Content-Type": "application/json",
        },
        body,
        signal: AbortSignal.timeout(25000),
      });
    } catch (error) {
      const isTimeout = error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError");
      if (isTimeout) throw new Error("Gemini request timed out after 25 seconds. The provider may be overloaded; no retry or fallback was attempted.");
      throw new Error("Gemini connection failed before a response was received.");
    }
    if (!response.ok) {
      // Do not log or surface provider response bodies that may contain sensitive data.
      if (response.status === 429) throw new Error("Gemini free-tier quota or rate limit was exceeded (HTTP 429). Check the project's Gemini usage and quota reset; no retry or fallback provider was attempted.");
      if (response.status === 503) throw new Error("Gemini is temporarily overloaded (HTTP 503). Retry later; no fallback provider was called.");
      throw new Error("Gemini could not complete the request (HTTP " + response.status + ").");
    }
    const result = await response.json() as Record<string, unknown>;
    const candidates = Array.isArray(result.candidates) ? result.candidates : [];
    const first = candidates[0] && typeof candidates[0] === "object"
      ? candidates[0] as Record<string, unknown>
      : {};
    const content = first.content && typeof first.content === "object"
      ? first.content as Record<string, unknown>
      : {};
    const parts = Array.isArray(content.parts) ? content.parts : [];
    const text = parts
      .filter((part) => part && typeof part === "object" && typeof (part as Record<string, unknown>).text === "string")
      .map((part) => String((part as Record<string, unknown>).text))
      .join("\\n")
      .trim();
    if (!text || text.length > 12000) throw new Error("Gemini returned no usable output.");
    return {
      text,
      provider: this.provider,
      model: String(result.modelVersion || this.config.model).slice(0, 120),
      inputCharacters: request.systemInstruction.length + request.untrustedInput.length,
      mock: false,
    };
  }
}

export type FreeTierProviderName = "groq" | "gemini";

/** Only providers explicitly confirmed as free for this deployment are eligible. */
export function selectFreeTierProviders(config: {
  groqApiKeyConfigured: boolean;
  groqFreeTierConfirmed: boolean;
  geminiApiKeyConfigured: boolean;
  geminiFreeTierConfirmed: boolean;
}): FreeTierProviderName[] {
  const providers: FreeTierProviderName[] = [];
  if (config.groqApiKeyConfigured && config.groqFreeTierConfirmed) providers.push("groq");
  if (config.geminiApiKeyConfigured && config.geminiFreeTierConfirmed) providers.push("gemini");
  return providers;
}


/** The synthetic connectivity check is independent of the global live-AI switch. */
export function isGeminiSyntheticTestEligible(config: { apiKeyConfigured: boolean; freeTierConfirmed: boolean }): boolean {
  return config.apiKeyConfigured && config.freeTierConfirmed;
}

/** Groq synthetic diagnostics require both a configured key and explicit free-tier confirmation. */
export function isGroqSyntheticTestEligible(config: { apiKeyConfigured: boolean; freeTierConfirmed: boolean }): boolean {
  return config.apiKeyConfigured && config.freeTierConfirmed;
}
