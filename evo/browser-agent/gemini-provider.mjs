const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/";

export function buildGeminiRequest({ apiKey, model = "gemini-2.5-flash", systemInstruction, input, signal, env = process.env } = {}) {
  const key = (apiKey ?? env.ASTRION_GEMINI_API_KEY)?.trim();
  if (typeof key !== "string" || !key.trim()) {
    const error = new Error("Gemini is not configured. Add ASTRION_GEMINI_API_KEY to the trusted server environment.");
    error.statusCode = 503;
    throw error;
  }
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(model)) throw new TypeError("Invalid Gemini model identifier.");
  const prompt = typeof input === "string" ? input : JSON.stringify(input);
  if (typeof prompt !== "string") throw new TypeError("Gemini input must be serializable text or JSON.");
  if (Buffer.byteLength(prompt, "utf8") > 48_000) throw new TypeError("Gemini input exceeds 48 KB.");
  return { url: ENDPOINT + encodeURIComponent(model) + ":generateContent",
    options: { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: String(systemInstruction || "").slice(0, 8000) }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", maxOutputTokens: 2048 } }), signal } };
}

export function extractGeminiText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.filter(part => typeof part?.text === "string").map(part => part.text).join("\n").slice(0, 12_000);
}

export async function requestGemini({ apiKey, model, systemInstruction, input, fetchImpl = fetch, signal, env = process.env } = {}) {
  const request = buildGeminiRequest({ apiKey, model, systemInstruction, input, signal, env });
  const response = await fetchImpl(request.url, request.options);
  if (!response.ok) {
    const status = response.status;
    const error = new Error(status === 429 ? "Gemini quota or rate limit reached." :
      status === 401 || status === 403 ? "Gemini rejected the configured API key." : `Gemini request failed (HTTP ${status}).`);
    error.statusCode = status === 429 ? 429 : 502;
    throw error;
  }
  const text = extractGeminiText(await response.json());
  if (!text) throw new Error("Gemini returned no text.");
  return text;
}
