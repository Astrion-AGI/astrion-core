import { requestGeminiYoutubeAnalysis } from "./gemini-video-analysis.mjs";

const targetUrl = String(
  process.env.ASTRION_LIVE_VIDEO_TEST_URL || "https://www.youtube.com/watch?v=ZieW_OSkuiQ"
).trim();

if (!process.env.ASTRION_GEMINI_API_KEY || process.env.ASTRION_GEMINI_FREE_TIER_CONFIRMED !== "true") {
  console.log(JSON.stringify({
    status: "not_verified",
    reason: "Gemini API key or explicit free-tier confirmation is unavailable; no request was sent.",
    targetUrl
  }, null, 2));
  process.exit(2);
}

const result = await requestGeminiYoutubeAnalysis({
  targetUrl,
  query: "Analyze the video itself. Report its scenes, key moments, visual actions and spoken content with approximate timestamps. Separate direct observations from interpretation and list limitations."
});

const report = {
  status: result.status,
  source: result.source || null,
  sourceUrl: result.sourceUrl || targetUrl,
  provider: result.provider || null,
  model: result.model || null,
  title: result.analysis?.title || null,
  summary: result.analysis?.summary || null,
  keyMoments: (result.analysis?.keyMoments || []).slice(0, 10),
  sceneCount: result.analysis?.scenes?.length || 0,
  spokenContentCount: result.analysis?.spokenContent?.length || 0,
  limitations: result.analysis?.limitations || [],
  verification: result.verification || null,
  usage: result.usage || null,
  billing: result.billing || "not_verified",
  message: result.message || null
};
console.log(JSON.stringify(report, null, 2));

if (result.status !== "analyzed") {
  throw new Error("Direct Gemini YouTube analysis was not verified: " + result.status + ". " + String(result.message || ""));
}
