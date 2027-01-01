import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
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
    analysisProfile: "automotive",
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
    analysisProfile: result.analysisProfile || "gameplay",
    analysisProvider: result.analysis?.provider || null,
    automotiveObservationCount: Array.isArray(result.analysis?.analysis?.automotiveObservations) ? result.analysis.analysis.automotiveObservations.length : 0,
    lectureStatus: result.lecture?.status || "not_created",
    lectureEntryCount: Array.isArray(result.lecture?.entries) ? result.lecture.entries.length : 0,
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
    const groqVisionConfigured = process.env.ASTRION_GROQ_FREE_TIER_CONFIRMED === "true" &&
      Boolean(String(process.env.ASTRION_GROQ_API_KEY || "").trim());
    const localVisionConfigured = process.env.ASTRION_OLLAMA_LOCAL_CONFIRMED === "true";
    const freeVisionConfigured = groqVisionConfigured || localVisionConfigured;
    if (freeVisionConfigured && result.analysis?.status === "analyzed") {
      const analyzedCount = result.analysis?.analysis?.visualObservations?.length || 0;
      const sampledIndexes = result.analysis?.analysis?.visualObservationFrameIndexes || [];
      assert.ok(analyzedCount > 0 && analyzedCount === sampledIndexes.length &&
        sampledIndexes.every(index => Number.isInteger(index) && index >= 0 && index < frames.length) &&
        new Set(sampledIndexes).size === sampledIndexes.length,
        "Free vision must return grounded observations mapped to distinct exact captured frames.");
      if (result.analysisProfile === "automotive") {
        const automotiveObservations = result.analysis?.analysis?.automotiveObservations || [];
        assert.ok(automotiveObservations.length > 0, "Automotive profile must return at least one frame-linked automotive observation.");
        for (const observation of automotiveObservations) {
          const matchingFrame = frames.find(frame => frame.sha256 === observation.frameSha256);
          assert.ok(matchingFrame, "Automotive observation must reference an exact captured frame hash.");
          assert.ok(Math.abs(Number(matchingFrame.timeSeconds) - Number(observation.frameTimestampSeconds)) <= 0.02,
            "Automotive observation timestamp must match its exact captured frame.");
          assert.ok(typeof observation.statement === "string" && observation.statement.trim().length > 0,
            "Automotive observation must contain a grounded visible statement.");
        }
        console.log("VIE AUTOMOTIVE EVIDENCE ANALYSIS PASSED — " + automotiveObservations.length + " frame-linked observations; hashes and timestamps verified.");
        const lectureOutput = String(process.env.ASTRION_VIE_LECTURE_OUTPUT || "").trim();
        assert.ok(result.lecture && Array.isArray(result.lecture.entries), "Automotive analysis must produce a structured VIE lecture for LBD.");
        if (lectureOutput) {
          await writeFile(lectureOutput, JSON.stringify(result.lecture, null, 2), { mode: 0o600 });
          console.log("VIE LECTURE ARTIFACT WRITTEN — " + lectureOutput + " (" + result.lecture.entries.length + " frame entries).");
        }
      }
    } else if (freeVisionConfigured && ["quota_limited", "provider_unavailable", "invalid_model_output"].includes(result.analysis?.status) &&
      process.env.ASTRION_ALLOW_FREE_VISION_PROVIDER_FAILURE === "true") {
      console.log("VIE LIVE VISION NOT VERIFIED — free provider status=" + String(result.analysis?.status) + "; playback and frame capture passed; no paid fallback was attempted.");
    } else if (freeVisionConfigured) {
      throw new Error("Configured free vision provider returned " + String(result.analysis?.status || "no status") +
        "; no paid fallback was attempted.");
    }
    console.log("VIE LIVE WATCH ACCEPTANCE PASSED — " + target.platform + " " + target.kind +
      (freeVisionConfigured && result.analysis?.status === "analyzed"
        ? " — FREE VISION ANALYSIS PASSED via " + String(result.analysis?.provider || "free provider") + " (" + (result.analysis?.analysis?.visualObservations?.length || 0) + "/" + frames.length + " frames; exact frame index recorded)"
        : freeVisionConfigured
          ? " — playback passed; FREE VISION NOT VERIFIED (" + String(result.analysis?.status || "no status") + ")"
          : " — playback only; free vision not configured"));
  }
} finally {
  await context?.close().catch(() => {});
  await browser?.close().catch(() => {});
  await new Promise(resolve => proxy.close(() => resolve()));
}
