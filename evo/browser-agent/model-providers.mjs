import { evaluateAiProposal } from "../security/ai-security-guardian.mjs";

const PROVIDERS = Object.freeze({
  openai: {
    endpoint: "https://api.openai.com/v1/responses",
    keyEnv: "ASTRION_OPENAI_API_KEY",
    fallbackKeyEnv: "OPENAI_API_KEY",
    modelEnv: "ASTRION_OPENAI_MODEL",
    defaultModel: "gpt-6.2-sol",
    kind: "responses"
  },
  anthropic: {
    endpoint: "https://api.anthropic.com/v1/messages",
    keyEnv: "ASTRION_ANTHROPIC_API_KEY",
    modelEnv: "ASTRION_ANTHROPIC_MODEL",
    defaultModel: "claude-sonnet-5-6",
    kind: "anthropic"
  },
  deepseek: {
    endpoint: "https://api.deepseek.com/chat/completions",
    keyEnv: "ASTRION_DEEPSEEK_API_KEY",
    modelEnv: "ASTRION_DEEPSEEK_MODEL",
    defaultModel: "deepseek-flash",
    kind: "chat"
  },
  qwen: {
    endpoint: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
    keyEnv: "ASTRION_QWEN_API_KEY",
    modelEnv: "ASTRION_QWEN_MODEL",
    defaultModel: "qwen3.7-plus",
    kind: "chat"
  },
  groq: {
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    keyEnv: "ASTRION_GROQ_API_KEY",
    modelEnv: "ASTRION_GROQ_MODEL",
    defaultModel: "openai/gpt-oss-20b",
    kind: "chat"
  },
  openrouter: {
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    keyEnv: "ASTRION_OPENROUTER_API_KEY",
    defaultModel: "google/gemma-4-31b-it:free",
    kind: "chat",
    freeOnly: true
  },
  clod: {
    endpoint: "https://api.clod.io/v1/chat/completions",
    keyEnv: "ASTRION_CLOD_API_KEY",
    defaultModel: "clod/gemma-4-31b-it",
    kind: "chat"
  },
  cloudflare: {
    endpoint: "https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/v1/chat/completions",
    keyEnv: "ASTRION_CLOUDFLARE_API_TOKEN",
    defaultModel: "@cf/zai-org/glm-4.7-flash",
    kind: "cloudflare"
  }
});

export function listSupportedProviders() {
  return Object.keys(PROVIDERS);
}

// Report safe configuration metadata only; never expose credential values.
export function getProviderConfiguration({ env = process.env } = {}) {
  const freeProvider = env.ASTRION_EVO_FREE_PROVIDER;
  const provider = freeProvider || env.ASTRION_EVO_PROVIDER || "openai";
  const config = PROVIDERS[provider];
  if (!config) return { provider, supported: false, configured: false, model: null, credentialVariable: null };
  const primaryKey = typeof env[config.keyEnv] === "string" ? env[config.keyEnv].trim() : "";
  const fallbackKey = config.fallbackKeyEnv && typeof env[config.fallbackKeyEnv] === "string" ? env[config.fallbackKeyEnv].trim() : "";
  const credentialVariable = primaryKey ? config.keyEnv : fallbackKey ? config.fallbackKeyEnv : config.keyEnv;
  const confirmationEnv = { groq: "ASTRION_GROQ_FREE_TIER_CONFIRMED", openrouter: "ASTRION_OPENROUTER_FREE_TIER_CONFIRMED", cloudflare: "ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED", clod: "ASTRION_CLOD_FREE_TIER_CONFIRMED" }[provider];
  const freeTierConfirmed = provider === "cloudflare"
    ? env.ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED === "true" && /^[a-f0-9]{32}$/i.test(env.ASTRION_CLOUDFLARE_ACCOUNT_ID || "")
    : !confirmationEnv || env[confirmationEnv] === "true";
  const model = freeProvider === "groq" ? "openai/gpt-oss-20b"
    : freeProvider === "openrouter" ? "google/gemma-4-31b-it:free"
      : (config.modelEnv && env[config.modelEnv]) || env.ASTRION_EVO_MODEL || config.defaultModel;
  return { provider, supported: true, configured: Boolean(primaryKey || fallbackKey) && freeTierConfirmed, model, credentialVariable };
}

export function buildProviderRequest({ provider = "openai", apiKey, model, instructions, input, images = [], signal, maxOutputTokens = 350, responseSchema, env = process.env } = {}) {
  const config = PROVIDERS[provider];
  if (!config) throw new TypeError("Unsupported E.V.O. model provider.");
  const primaryKey = env[config.keyEnv];
  const fallbackKey = config.fallbackKeyEnv ? env[config.fallbackKeyEnv] : "";
  const key = apiKey ?? (typeof primaryKey === "string" && primaryKey.trim() ? primaryKey : fallbackKey);
  if (typeof key !== "string" || !key.trim()) {
    const error = new Error(`AI planning is not configured. Add ${config.keyEnv} to the trusted server environment.`);
    error.statusCode = 503;
    throw error;
  }
  const selectedModel = model || (provider === "openrouter" ? env.ASTRION_OPENROUTER_MODEL : (config.modelEnv ? env[config.modelEnv] : "")) || env.ASTRION_EVO_MODEL || config.defaultModel;
  const prompt = typeof input === "string" ? input : JSON.stringify(input);
  if (!Array.isArray(images) || images.length > 4) throw new TypeError("Vision requests accept at most four selected frames.");
  const safeImages = images.map(image => {
    if (!image || !["image/jpeg", "image/png", "image/webp"].includes(image.mimeType) || typeof image.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data) || image.data.length > 2_000_000) throw new TypeError("Video frame image is invalid or exceeds the per-frame size limit.");
    return image;
  });
  if (safeImages.reduce((sum, image) => sum + image.data.length, 0) > 5_000_000) throw new TypeError("Video frame images exceed the total size limit.");
  if (safeImages.length && provider !== "openrouter") throw new TypeError("Vision analysis is restricted to the explicitly free OpenRouter model; paid providers are not permitted.");
  if (provider === "cloudflare") {
    if (env.ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED !== "true") throw new Error("Cloudflare free-tier use is not explicitly confirmed; no provider request was sent.");
    const accountId = typeof env.ASTRION_CLOUDFLARE_ACCOUNT_ID === "string" ? env.ASTRION_CLOUDFLARE_ACCOUNT_ID.trim() : "";
    if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error("Cloudflare Account ID is missing or invalid; no provider request was sent.");
    if (selectedModel !== "@cf/zai-org/glm-4.7-flash") throw new TypeError("Cloudflare coordinator is pinned to the free-plan GLM-4.7-Flash model.");
    return { url: config.endpoint.replace("{ACCOUNT_ID}", accountId), options: { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ model: selectedModel, messages: [{ role: "system", content: instructions }, { role: "user", content: prompt }], response_format: { type: "json_object" }, chat_template_kwargs: { enable_thinking: false }, max_completion_tokens: maxOutputTokens, stream: false }), signal } };
  }
  if (provider === "clod" && env.ASTRION_CLOD_FREE_TIER_CONFIRMED !== "true") throw new Error("CLōD free-tier use is not explicitly confirmed; no provider request was sent.");
  if (provider === "clod" && selectedModel !== "clod/gemma-4-31b-it") throw new TypeError("CLōD coordinator is pinned to the free Gemma 4 31B IT model.");
  if (provider === "clod" && (prompt.length > 12000 || maxOutputTokens > 2000)) throw new TypeError("CLōD free-tier request exceeds the local input/output safety bounds.");
  if (config.freeOnly && selectedModel !== "openrouter/free" && !selectedModel.endsWith(":free")) {
    throw new TypeError("OpenRouter is restricted to explicitly free models; use openrouter/free or a :free model ID.");
  }
  let headers;
  let body;
  if (config.kind === "responses") {
    headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
    body = {
      model: selectedModel,
      store: false,
      reasoning: { effort: "low" },
      instructions,
      input: prompt,
      text: { format: { type: "json_object" } },
      max_output_tokens: maxOutputTokens
    };
  } else if (config.kind === "anthropic") {
    headers = {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json"
    };
    body = {
      model: selectedModel,
      max_tokens: maxOutputTokens,
      system: instructions,
      messages: [{ role: "user", content: prompt }]
    };
  } else {
    headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
    body = {
      model: selectedModel,
      messages: [
        { role: "system", content: instructions },
        { role: "user", content: safeImages.length
          ? [{ type: "text", text: prompt }, ...safeImages.map(image => ({ type: "image_url", image_url: { url: "data:" + image.mimeType + ";base64," + image.data } }))]
          : prompt }
      ],
      ...(provider === "groq" && selectedModel === "openai/gpt-oss-20b"
        ? { response_format: { type: "json_object" } }
        : {
            response_format: responseSchema && provider === "groq"
              ? { type: "json_schema", json_schema: { name: "astrion_evo_response", strict: true, schema: responseSchema } }
              : { type: "json_object" }
          }),
      ...(provider === "groq" ? {
        max_completion_tokens: maxOutputTokens,
        ...(selectedModel === "openai/gpt-oss-20b" ? { reasoning_effort: "low", include_reasoning: false } : {})
      } : { max_tokens: maxOutputTokens }),
      ...(provider === "openrouter" ? { reasoning: { effort: "minimal" } } : {}),
      stream: false
    };
  }
  return { url: config.endpoint, options: { method: "POST", headers, body: JSON.stringify(body), signal } };
}

export function extractProviderText(provider, data) {
  if (provider === "cloudflare") {
    if (typeof data?.result?.response === "string") return data.result.response.trim();
    const cloudflareContent = data?.result?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.message?.content;
    return typeof cloudflareContent === "string" ? cloudflareContent.trim() : "";
  }
  if (provider === "openai") {
    if (typeof data?.output_text === "string" && data.output_text.trim()) return data.output_text;
    const parts = [];
    for (const item of data?.output || []) {
      if (item.type !== "message") continue;
      for (const part of item.content || []) {
        if (part.type === "output_text" && typeof part.text === "string") parts.push(part.text);
      }
    }
    return parts.join("\n").trim();
  }
  if (provider === "anthropic") {
    return (data?.content || []).filter(part => part.type === "text" && typeof part.text === "string")
      .map(part => part.text).join("\n").trim();
  }
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) return content.filter(part => typeof part?.text === "string").map(part => part.text).join("\n").trim();
  return "";
}

export async function requestModelPlan({ provider = "openai", apiKey, model, instructions, input, images = [], fetchImpl = fetch, signal, maxOutputTokens = 350, responseSchema, env = process.env } = {}) {
  if (typeof instructions !== "string" || !instructions.trim()) {
    throw new TypeError("Trusted model instructions are required.");
  }
  let rawInput;
  try {
    rawInput = typeof input === "string" ? input : JSON.stringify(input);
  } catch {
    throw new TypeError("Model input must be serializable.");
  }
  if (typeof rawInput !== "string") throw new TypeError("Model input must be serializable.");
  const guardedInput = evaluateAiProposal({
    provider,
    action: "summarize",
    source: "document",
    content: rawInput,
  });
  if (guardedInput.decision !== "allow_untrusted_data" || !("content" in guardedInput) || typeof guardedInput.content !== "string") {
    throw new Error("AI Security Guardian blocked provider input: " + guardedInput.reason + ".");
  }
  const request = buildProviderRequest({ provider, apiKey, model, instructions, input: guardedInput.content, images, signal, maxOutputTokens, responseSchema, env });
  const response = await fetchImpl(request.url, request.options);
  if (!response.ok) {
    const status = response.status;
    let providerDetail = "";
    try {
      const payload = typeof response.json === "function" ? await response.json() : null;
      const providerError = payload?.error ?? payload;
      const rawDetail = typeof providerError?.message === "string" ? providerError.message
        : typeof providerError?.code === "string" ? providerError.code
          : typeof providerError?.type === "string" ? providerError.type : "";
      providerDetail = rawDetail
        .replace(/Bearer\s+[^\s,;]+/gi, "Bearer [redacted]")
        .replace(/(?:sk-|key-|token-)[A-Za-z0-9_-]{12,}/gi, "[redacted]")
        .replace(/[\r\n\t]+/g, " ")
        .slice(0, 240);
    } catch {
      // Provider error bodies are optional; never let diagnostics mask the HTTP failure.
    }
    const prefix = `${provider} provider request failed (HTTP ${status})`;
    const error = new Error(status === 401 || status === 403
      ? `${prefix}: the configured API key was rejected.`
      : status === 429 ? `${prefix}: rate limit or quota reached.`
      : `${prefix}.${providerDetail ? ` Provider detail: ${providerDetail}` : ""}`);
    error.statusCode = status === 429 ? 429 : 502;
    error.provider = provider;
    throw error;
  }
  const data = await response.json();
  const output = extractProviderText(provider, data);
  const choice = data?.choices?.[0];
  if (choice?.finish_reason === "length") {
    const error = new Error(provider + " response was truncated (finish_reason=length; output_length=" +
      output.length + "; completion_tokens=" + String(data?.usage?.completion_tokens ?? "unknown") + ").");
    error.provider = provider;
    error.statusCode = 502;
    throw error;
  }
  if (!output) {
    const choice = data?.choices?.[0];
    const message = choice?.message;
    const content = message?.content;
    const contentType = Array.isArray(content) ? "array" : content === null ? "null" : typeof content;
    const contentLength = typeof content === "string" ? content.length
      : Array.isArray(content) ? content.length : 0;
    const diagnostic = [
      "finish_reason=" + String(choice?.finish_reason ?? "unknown"),
      "content_type=" + contentType,
      "content_length=" + contentLength,
      "reasoning_present=" + Boolean(message?.reasoning),
      "refusal_present=" + Boolean(message?.refusal),
      "tool_calls_present=" + Boolean(message?.tool_calls?.length)
    ].join(", ");
    const error = new Error(provider + " returned no plan text (" + diagnostic + ").");
    error.provider = provider;
    error.statusCode = 502;
    throw error;
  }
  const guardedOutput = evaluateAiProposal({
    provider,
    action: "classify",
    source: "model",
    content: output,
  });
  if (guardedOutput.decision !== "allow_untrusted_data" || !("content" in guardedOutput) || typeof guardedOutput.content !== "string") {
    throw new Error("AI Security Guardian blocked provider output: " + guardedOutput.reason + ".");
  }
  return guardedOutput.content;
}
