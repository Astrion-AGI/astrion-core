import { requestFreeVisionAnalysis } from "./video-research.mjs";

const apiKey = String(process.env.ASTRION_GROQ_API_KEY || "").trim();
const freeTierConfirmed = process.env.ASTRION_GROQ_FREE_TIER_CONFIRMED === "true";
if (!apiKey || !freeTierConfirmed) {
  console.log(JSON.stringify({
    status: "not_verified",
    reason: "Groq key or explicit free-tier confirmation is not configured; no provider request was sent.",
    provider: "groq_free",
    billing: "not_verified"
  }, null, 2));
  process.exit(0);
}

// Synthetic racing scene: verifies the live provider connection and visual response.
// It is NOT a video frame and does NOT verify video playback.
const frame = {
  dataUrl: "data:image/png;base64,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",
  videoTitle: "ASTRION VIE provider smoke fixture (synthetic image, not video)",
  videoUrl: "https://astrion-agi.github.io/",
  timeSeconds: 0,
  sha256: "e".repeat(64)
};
const result = await requestFreeVisionAnalysis({
  prompt: "This is a provider connectivity smoke test using one synthetic image, not a video. Describe only directly visible objects, colors and scene. Return one visualObservations entry for this frame. Do not claim motion, video playback, dialogue or events.",
  frames: [frame],
  env: { ASTRION_GROQ_API_KEY: apiKey, ASTRION_GROQ_FREE_TIER_CONFIRMED: "true" }
});
const report = {
  status: result.status,
  provider: result.provider || null,
  model: result.model || null,
  mode: result.mode || null,
  visualObservations: result.analysis?.visualObservations || [],
  billing: "free-tier-only-configured",
  evidenceType: "synthetic-image-provider-smoke-not-video",
  message: result.message || null
};
console.log(JSON.stringify(report, null, 2));
if (result.status !== "analyzed" || result.provider !== "groq_free" ||
    !Array.isArray(result.analysis?.visualObservations) ||
    result.analysis.visualObservations.length !== 1) {
  throw new Error("Live Groq free-tier visual provider verification failed: " + result.status + ". " + String(result.message || ""));
}
