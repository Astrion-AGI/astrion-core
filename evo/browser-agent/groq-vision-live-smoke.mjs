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
  dataUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABcQERQRDhcUEhQaGBcbIjklIh8fIkYyNSk5UkhXVVFIUE5bZoNvW2F8Yk5QcptzfIeLkpSSWG2grJ+OqoOPko3/2wBDARgaGiIeIkMlJUONXlBejY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY3/wAARCABIAIADASIAAhEBAxEB/8QAGgABAAIDAQAAAAAAAAAAAAAAAAECAwQFBv/EADUQAAICAQEEBQoGAwAAAAAAAAABAgMRBBITIZIFMVNUkRQVIkFRUmFxgdEjMnKxwdJCofD/xAAYAQEBAQEBAAAAAAAAAAAAAAAAAgEDBP/EAB8RAQACAQQDAQAAAAAAAAAAAAABAgMRExQhBCIxEv/aAAwDAQACEQMRAD8A9CACkgAAAAAAAAAAAAAAAAAAAAAAAAAAANpLLeEV3kPfj4gWBXeQ9+PiN5D34+IFgAAAAAAAAU31Xaw5kN9V2sOZAXBTfVdrDmRzOkelZ03bnSuDaWZTfH6IyZiI1ldKTedIdYNqKyzzvnfW9pDkRV9K6xvLshyIncq7cXI77bk8v6IHA86aztIciHnTWdpDkRu7VPEyu3X+az9X8IyHn10lq021ZDi8v0ET501naQ5EN2pxMjvxlsfp/Yynm/Oms7SHIiY9K62KwrIciMnJVseLkejBy+i9brNVc42VqyHrnFY2TqTlGvG8lGOerLwVExPxyvSaTpICm+q7WHMhvqu1hzI1DxWBg2fJqu+U+EvsPJqu+U+EvsGq0VQtqtjj8WK24v2pda/72FKeqXzNimuum6NkdZTmLz1T+xOo0lddjlXqqoxktqCalxXq9RytEzOjthvFLfqVYQlZLZgssmdMoR28xlHONqElJZ+hraeyd9Go0+0o2WJbOeGcPjHPx/gmiq7Q0aiV63e8hsQg+uTyuOPh7TIx9PRPl+3UdMoMemTurcrNTXU88FJPj4Iy7mPf6eWX9SduXTlY0Ancx7/Tyy/qROpKEnHW1SaXBKMuP+htycrGvCqVibWFGPXKTSS+rIsrlW1tJYaymnlP5M15Rt1uhrrq9KyqcnKtdbzjDS9fsE3Zo9DCibStdjnsdewsev5lbfTny/b503dN0jf0fGbo2PTaztLJi13SF3SEoO9QzBNLZWDDRWrq1O3U1weeEZKX8IyeTVd8p8JfYusaR28+a8XtrVrYGDZ8mq75T4S+w8mq75T4S+xbi1wAANmP4+icf86HtL4xfX4P9wCL/NWw1JQjLrRCrinnGfmAWxcAAAABWUIyeWuPtIVcU+rxAAuAAAAA/9k=",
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
