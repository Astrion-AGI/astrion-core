import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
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

const videoUrl = "https://upload.wikimedia.org/wikipedia/commons/7/7f/Ken_Miles_Le_Mans_1966.webm";
const videoTitle = "Ken Miles Le Mans 1966 (CC0)";
const timestamps = [12];
const frames = [];
for (const timeSeconds of timestamps) {
  const imageBytes = await readFile("./frames/frame-" + timeSeconds + ".jpg");
  if (!imageBytes.length || imageBytes.length > 1_000_000) {
    throw new Error("Extracted video frame at " + timeSeconds + "s exceeded the one-megabyte bound or was empty.");
  }
  frames.push({
    dataUrl: "data:image/jpeg;base64," + imageBytes.toString("base64"),
    videoTitle,
    videoUrl,
    timeSeconds,
    sha256: createHash("sha256").update(imageBytes).digest("hex")
  });
}
const result = await requestFreeVisionAnalysis({
  prompt: "Analyze this timestamped frame extracted from a public-domain racing video. Return exactly one visualObservations entry for this frame. Describe only directly visible vehicles, people, track, camera framing and environment. Do not infer motion or events between sampled frames, and do not invent audio or dialogue.",
  frames,
  env: { ASTRION_GROQ_API_KEY: apiKey, ASTRION_GROQ_FREE_TIER_CONFIRMED: "true" }
});
const report = {
  status: result.status,
  provider: result.provider || null,
  model: result.model || null,
  mode: result.mode || null,
  sourceVideo: videoUrl,
  sourceLicense: "CC0 1.0 Universal Public Domain Dedication (Wikimedia Commons)",
  frameTimestampsSeconds: timestamps,
  visualObservations: result.analysis?.visualObservations || [],
  frameSha256: frames.map(frame => frame.sha256),
  evidenceType: "one-real-frame-extracted-from-public-racing-video",
  billing: "free-tier-only-configured",
  message: result.message || null
};
if (["quota_limited", "invalid_model_output"].includes(result.status)) {
  report.status = "not_verified_" + result.status;
  report.message = "Groq free-tier vision did not provide a usable response for this run; no paid fallback was attempted.";
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}
console.log(JSON.stringify(report, null, 2));
if (result.status !== "analyzed" || result.provider !== "groq_free" ||
    !Array.isArray(result.analysis?.visualObservations) ||
    result.analysis.visualObservations.length !== frames.length) {
  throw new Error("Live Groq free-tier video-frame analysis failed: " + result.status + ". " + String(result.message || ""));
}
