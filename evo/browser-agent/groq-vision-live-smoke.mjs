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
  dataUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAsICAoIBwsKCQoNDAsNERwSEQ8PESIZGhQcKSQrKigkJyct",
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
