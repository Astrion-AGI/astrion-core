import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createPinnedConnectProxy } from "./pinned-proxy.mjs";
import { validatePublicUrl, assertPublicResolution, isBrowserInternalUrl } from "./network-policy.mjs";
import { INTERACTIVE_CONTEXT_POLICY, blockPageWebSockets } from "./browser-guard.mjs";
import { runVideoResearchSession } from "./video-research-session.mjs";

const targetUrl = String(process.env.ASTRION_LIVE_VIDEO_TEST_URL || "https://www.youtube.com/watch?v=ZieW_OSkuiQ").trim();
if (!/^https:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)[A-Za-z0-9_-]{11}(?:[?&#].*)?$/i.test(targetUrl)) {
  throw new Error("Live VIE acceptance accepts one public YouTube video URL only.");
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
    viewport: { width: 1280, height: 800 }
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
    watchSeconds: 60,
    validateUrl: validatePublicUrl,
    assertPublicResolution,
    blockWebSockets: blockPageWebSockets,
    env: {},
    discover: async () => ({ pages: [], limits: { pagesVisited: 0 } })
  });
  const video = result.videos?.[0];
  const playback = video?.playbackObservation || null;
  const frames = result.frameEvidence?.flatMap(set => set.frames || []) || [];
  const report = {
    product: result.product,
    targetUrl,
    title: video?.title || "",
    accessStatus: video?.accessStatus || "not_found",
    playbackStatus: playback?.status || "not_attempted",
    playbackStarted: Boolean(playback?.started),
    playbackSecondsObserved: Number(playback?.advancedSeconds || 0),
    framesCapturedDuringPlayback: frames.length,
    frameTimestamps: frames.map(frame => frame.timeSeconds),
    transcriptStatus: video?.transcriptStatus || "not_available",
    analysisStatus: result.analysis?.status || "not_run",
    mediaElementState: video?.playbackState || null,
    playerErrorText: video?.playerErrorText || "",
    networkFailures: video?.networkFailures || [],
    frameCaptureStatus: video?.frameCaptureStatus || "not_attempted",
    blockedRequests,
    errors: result.errors
  };
  console.log(JSON.stringify(report, null, 2));

  assert.ok(video, "YouTube video metadata must be returned");
  if (video.accessStatus === "platform_verification_required") {
    const message = "YouTube requires sign-in verification in this ephemeral browser session; VIE did not bypass it. Playback remains unverified here.";
    if (process.env.ASTRION_ALLOW_PLATFORM_CHALLENGE_SKIP === "true") {
      assert.equal(Boolean(playback?.started), false, "A platform challenge must not be reported as playback.");
      assert.equal(Number(playback?.advancedSeconds || 0), 0, "A platform challenge must not report observed playback time.");
      assert.equal(frames.length, 0, "A platform challenge must not produce accepted frame evidence.");
      console.log("VIE LIVE WATCH NOT VERIFIED — SAFE CI SKIP: " + message);
    } else {
      throw new Error(message);
    }
  } else if (video.accessStatus === "metadata_incomplete" && !video.title && process.env.ASTRION_ALLOW_PLATFORM_CHALLENGE_SKIP === "true") {
    assert.equal(Boolean(playback?.started), false, "Incomplete metadata must not be reported as playback.");
    assert.equal(frames.length, 0, "Incomplete metadata must not produce accepted frame evidence.");
    console.log("VIE LIVE WATCH NOT VERIFIED — SAFE CI SKIP: YouTube returned insufficient metadata in this ephemeral browser session; no playback or frame evidence was accepted.");
  } else if (playback?.status === "media_not_ready" && playback.started === false &&
      (Number(video?.playbackState?.readyState) || 0) < 2 && frames.length === 0 &&
      process.env.ASTRION_ALLOW_PLATFORM_CHALLENGE_SKIP === "true") {
    assert.equal(playback?.started, false, "Unavailable media must not be reported as playback.");
    assert.equal(frames.length, 0, "Unavailable media must not produce accepted frame evidence.");
    console.log("VIE LIVE WATCH NOT VERIFIED — SAFE CI SKIP: YouTube exposed its public page, but this ephemeral runner did not receive decodable media; no playback or frame evidence was accepted.");
  } else {
    assert.ok(video.title && video.title !== "- YouTube", "The public YouTube title must be extracted");
    assert.equal(playback?.started, true, "The actual YouTube media element must start playback");
    assert.equal(playback?.status, "playback_observed", "The video currentTime must advance during observation");
    assert.ok(Number(playback.advancedSeconds) >= 5, "At least five seconds of real playback must be observed");
    assert.equal(playback.playbackWindowRequestedSeconds, 60, "The live acceptance must exercise the configured 60-second observation window");
    assert.ok(frames.length >= 2, "At least two rendered frames must be captured while the video is playing");
    assert.ok(frames.every(frame => /^[a-f0-9]{64}$/.test(frame.sha256)), "Every captured frame must have a SHA-256 hash");
    assert.ok(frames.every(frame => Number.isFinite(frame.timeSeconds)), "Every captured frame must have a timestamp");
    assert.ok(frames.every((frame, index) => index === 0 || frame.timeSeconds >= frames[index - 1].timeSeconds), "Frame timestamps must be chronological");
    console.log("VIE LIVE WATCH ACCEPTANCE PASSED");
  }
} finally {
  await context?.close().catch(() => {});
  await browser?.close().catch(() => {});
  await new Promise(resolve => proxy.close(() => resolve()));
}
