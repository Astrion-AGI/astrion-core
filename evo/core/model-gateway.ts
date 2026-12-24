// Provider-neutral model gateway for independent E.V.O.
import { evaluateAiProposal } from "../security/ai-security-guardian.mjs";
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
      provider: "evo-core",
      action: request.purpose,
      source: "user",
      content: request.untrustedInput,
    });
    if (guardedInput.decision !== "allow_untrusted_data" || !("content" in guardedInput) || typeof guardedInput.content !== "string") {
      throw new Error("AI Security Guardian blocked E.V.O. core input: " + guardedInput.reason + ".");
    }
    const result = await this.adapter.generate({ ...request, untrustedInput: guardedInput.content });
    if (!result || typeof result.text !== "string" || result.text.length === 0 || result.text.length > 12_000) throw new Error("Model adapter returned an invalid result.");
    const guardedOutput = evaluateAiProposal({
      provider: result.provider,
      action: request.purpose,
      source: "model",
      content: result.text,
    });
    if (guardedOutput.decision !== "allow_untrusted_data" || !("content" in guardedOutput) || typeof guardedOutput.content !== "string") {
      throw new Error("AI Security Guardian blocked E.V.O. core output: " + guardedOutput.reason + ".");
    }
    return { ...result, text: guardedOutput.content };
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
    const response = await fetchImpl(this.config.endpoint, {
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
    if (!response.ok) throw new Error("The configured model provider could not complete the request.");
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
