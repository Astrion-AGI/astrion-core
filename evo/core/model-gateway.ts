// Provider-neutral model gateway foundation for independent E.V.O.
// No network calls or provider credentials. External side effects are out of scope.
export type ModelPurpose = "summarize" | "classify" | "research" | "draft";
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
  allowedPurposes: ["summarize", "classify", "research", "draft"],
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
    const result = await this.adapter.generate(request);
    if (!result || typeof result.text !== "string" || result.text.length === 0 || result.text.length > 12_000) throw new Error("Model adapter returned an invalid result.");
    return result;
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
