import { createHash } from "node:crypto";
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

// Use the small public JPEG referenced by Groq's official vision documentation.
// This verifies image understanding only; it is not a video frame or playback test.
const imageUrl = "https://upload.wikimedia.org/wikipedia/commons/thumb/f/f2/LPU-v1-die.jpg/320px-LPU-v1-die.jpg";
const imageResponse = await fetch(imageUrl, { signal: AbortSignal.timeout(20000) });
if (!imageResponse.ok) throw new Error("Could not fetch the public vision smoke image (HTTP " + imageResponse.status + ").");
const contentType = String(imageResponse.headers.get("content-type") || "").split(";")[0].toLowerCase();
if (!["image/jpeg", "image/png"].includes(contentType)) throw new Error("The public smoke image did not have a supported JPEG/PNG content type.");
const imageBytes = Buffer.from(await imageResponse.arrayBuffer());
if (!imageBytes.length || imageBytes.length > 1_000_000) throw new Error("The public smoke image exceeded the one-megabyte bound or was empty.");
const frame = {
  dataUrl: "data:" + contentType + ";base64," + imageBytes.toString("base64"),
  videoTitle: "Groq official vision documentation sample image (not video)",
  videoUrl: imageUrl,
  timeSeconds: 0,
  sha256: createHash("sha256").update(imageBytes).digest("hex")
};
const result = await requestFreeVisionAnalysis({
  prompt: "This is a provider connectivity smoke test using one public still image, not a video. Describe only directly visible objects and scene details. Return one visualObservations entry for this frame. Do not claim motion, video playback, dialogue or events.",
  frames: [frame],
  env: { ASTRION_GROQ_API_KEY: apiKey, ASTRION_GROQ_FREE_TIER_CONFIRMED: "true" }
});
const report = {
  status: result.status,
  provider: result.provider || null,
  model: result.model || null,
  mode: result.mode || null,
  visualObservations: result.analysis?.visualObservations || [],
  evidenceType: "public-still-image-provider-smoke-not-video",
  imageSha256: frame.sha256,
  billing: "free-tier-only-configured",
  message: result.message || null
};
console.log(JSON.stringify(report, null, 2));
if (result.status !== "analyzed" || result.provider !== "groq_free" ||
    !Array.isArray(result.analysis?.visualObservations) ||
    result.analysis.visualObservations.length !== 1) {
  throw new Error("Live Groq free-tier visual provider verification failed: " + result.status + ". " + String(result.message || ""));
}
