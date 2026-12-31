import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createPinnedConnectProxy } from "./pinned-proxy.mjs";
import { validatePublicUrl, assertPublicResolution, isBrowserInternalUrl } from "./network-policy.mjs";
import { INTERACTIVE_CONTEXT_POLICY, blockPageWebSockets } from "./browser-guard.mjs";
import { runVideoResearchSession } from "./video-research-session.mjs";
import { parseVideoTarget } from "./video-research.mjs";

const targetUrl = String(process.env.ASTRION_LIVE_VIDEO_TEST_URL || "https://www.youtube.com/watch?v=ZieW_OSkuiQ").trim();
const target = parseVideoTarget(targetUrl);
if (!target || !["video", "vod", "clip"].includes(target.kind)) {
  throw new Error("Live VIE acceptance requires one supported public YouTube, Twitch, Vimeo or Dailymotion video, VOD or clip URL.");
}

const proxy = createPinnedConnectProxy();
let browser;
let context;
try {
  await new Promise((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(0, "127.0.0.1", resolve);
  });
  browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-background-networking", "--disable-sync", "--no-first-run", "--disable-webrtc"],
    proxy: { server: "http://127.0.0.1:" + proxy.address().port, bypass: "<-loopback>" }
  });
  context = await browser.newContext({
    ...INTERACTIVE_CONTEXT_POLICY,
    viewport: { width: 640, height: 400 }
  });
  const blockedRequests = [];
  await context.route("**/*", async route => {
    const rawUrl = route.request().url();
    try {
      if (isBrowserInternalUrl(rawUrl)) return route.continue();
      const url = validatePublicUrl(rawUrl);
      await assertPublicResolution(url.hostname);
      return route.continue();
    } catch (error) {
      try {
        const failedUrl = new URL(rawUrl);
        blockedRequests.push({
          host: failedUrl.hostname,
          path: failedUrl.pathname.slice(0, 100),
          reason: String(error?.message || error).slice(0, 180)
        });
        if (blockedRequests.length > 40) blockedRequests.shift();
      } catch {}
      return route.abort("blockedbyclient");
    }
  });

  const result = await runVideoResearchSession({
    context,
    targetUrl,
    maxVideos: 1,
    watchSeconds: 15,
    validateUrl: validatePublicUrl,
    assertPublicResolution,
    blockWebSockets: blockPageWebSockets,
    env: process.env,
    discover: async () => ({ pages: [], limits: { pagesVisited: 0 } })
  });
  const video = result.videos?.[0];
  const playback = video?.playbackObservation || null;
  const frames = result.frameEvidence?.flatMap(set => set.frames || []) || [];
  const report = {
    product: result.product,
    targetUrl,
    platform: target.platform,
    kind: target.kind,
    title: video?.title || "",
    accessStatus: video?.accessStatus || "not_found",
    playbackStatus: playback?.status || "not_attempted",
    playbackStarted: Boolean(playback?.started),
    playbackSecondsObserved: Number(playback?.advancedSeconds || 0),
    framesCapturedDuringPlayback: frames.length,
    frameTimestamps: frames.map(frame => frame.timeSeconds),
    transcriptStatus: video?.transcriptStatus || "not_available",
    analysisStatus: result.analysis?.status || "not_run",
    analyzedFrameCount: Array.isArray(result.analysis?.analysis?.visualObservations)
      ? result.analysis.analysis.visualObservations.length : 0,
    visualObservations: Array.isArray(result.analysis?.analysis?.visualObservations)
      ? result.analysis.analysis.visualObservations.slice(0, 6).map(item => String(item).slice(0, 500)) : [],
    visualObservationFrameIndexes: Array.isArray(result.analysis?.analysis?.visualObservationFrameIndexes)
      ? result.analysis.analysis.visualObservationFrameIndexes.slice(0, 6) : [],
    analysisProvider: String(result.analysis?.provider || ""),
    analysisModel: String(result.analysis?.model || ""),
    analysisMessage: String(result.analysis?.message || "").slice(0, 300),
    mediaElementState: video?.playbackState || null,
    playerErrorText: video?.playerErrorText || "",
    networkFailures: video?.networkFailures || [],
    frameCaptureStatus: video?.frameCaptureStatus || "not_attempted",
    frameCaptureDiagnostics: video?.frameCaptureDiagnostics || null,
    blockedRequests,
    errors: result.errors
  };
  console.log(JSON.stringify(report, null, 2));

  assert.ok(video, "A video record must be returned for the selected public target");
  const playbackVerified = video.accessStatus === "accessible" &&
    playback?.started === true &&
    playback?.status === "playback_observed" &&
    Number(playback?.advancedSeconds || 0) >= 5 &&
    frames.length >= 2 &&
    frames.every(frame => /^[a-f0-9]{64}$/.test(frame.sha256)) &&
    frames.every(frame => Number.isFinite(frame.timeSeconds));
  if (!playbackVerified) {
    const reason = [
      "access=" + String(video.accessStatus || "unknown"),
      "playback=" + String(playback?.status || "not_observed"),
      "advanced=" + Number(playback?.advancedSeconds || 0).toFixed(2) + "s",
      "frames=" + frames.length,
      "playerError=" + String(video.playerErrorText || "none").slice(0, 160)
    ].join("; ");
    if (process.env.ASTRION_ALLOW_PLATFORM_CHALLENGE_SKIP === "true") {
      console.log("VIE LIVE WATCH NOT VERIFIED — SAFE CI SKIP (" + target.platform + " " + target.kind + "): " + reason);
    } else {
      throw new Error("Live playback acceptance failed for " + target.platform + " " + target.kind + ": " + reason);
    }
  } else {
    assert.ok(video.title, "The public video title must be extracted");
    assert.ok(frames.every((frame, index) => index === 0 || frame.timeSeconds >= frames[index - 1].timeSeconds),
      "Frame timestamps must be chronological");
    const freeVisionConfigured =
      (process.env.ASTRION_GROQ_FREE_TIER_CONFIRMED === "true" && Boolean(String(process.env.ASTRION_GROQ_API_KEY || "").trim())) ||
      (process.env.ASTRION_OPENROUTER_FREE_TIER_CONFIRMED === "true" && Boolean(String(process.env.ASTRION_OPENROUTER_API_KEY || "").trim())) ||
      (process.env.ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED === "true" && Boolean(String(process.env.ASTRION_CLOUDFLARE_API_TOKEN || "").trim()) && /^[a-f0-9]{32}$/i.test(String(process.env.ASTRION_CLOUDFLARE_ACCOUNT_ID || ""))) ||
      process.env.ASTRION_OLLAMA_LOCAL_CONFIRMED === "true";
    if (freeVisionConfigured && result.analysis?.status === "analyzed") {
      const analyzedCount = result.analysis?.analysis?.visualObservations?.length || 0;
      if (["frames_only_groq_sampled", "frames_only_ollama_sampled"].includes(result.analysis?.mode)) {
        const sampledIndexes = result.analysis?.analysis?.visualObservationFrameIndexes || [];
        assert.ok(analyzedCount === sampledIndexes.length && sampledIndexes.length >= 1 &&
          sampledIndexes.every((value, index) => Number.isInteger(value) && value >= 0 && value < frames.length &&
            (index === 0 || value > sampledIndexes[index - 1])),
          "Sampled free vision must map every observation to a unique, chronological captured frame.");
      } else {
        assert.equal(analyzedCount, frames.length,
          "Free vision must return one grounded observation for every submitted captured frame.");
      }
    } else if (freeVisionConfigured && result.analysis?.status === "quota_limited") {
      console.log("VIE LIVE VISION NOT VERIFIED — all confirmed free vision routes reported quota limits; no paid fallback was attempted.");
    } else if (freeVisionConfigured) {
      throw new Error("Configured free vision returned " + String(result.analysis?.status || "no status") +
        ": " + String(result.analysis?.message || "no diagnostic") + "; no paid fallback was attempted.");
    }
    console.log("VIE LIVE WATCH ACCEPTANCE PASSED — " + target.platform + " " + target.kind +
      (freeVisionConfigured && result.analysis?.status === "analyzed" ? " — FREE VISION ANALYSIS PASSED (" + (result.analysis?.analysis?.visualObservations?.length || 0) + "/" + frames.length + " frames; grounded frame evidence recorded)" : freeVisionConfigured ? " — playback passed; free vision unavailable or quota-limited and explicitly not verified" : " — playback only; free vision not configured"));
  }
} finally {
  await context?.close().catch(() => {});
  await browser?.close().catch(() => {});
  await new Promise(resolve => proxy.close(() => resolve()));
}
