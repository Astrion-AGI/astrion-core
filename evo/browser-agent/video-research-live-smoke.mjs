import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { chromium } from "playwright";
import { createPinnedConnectProxy } from "./pinned-proxy.mjs";
import { validatePublicUrl, assertPublicResolution, isBrowserInternalUrl } from "./network-policy.mjs";
import { INTERACTIVE_CONTEXT_POLICY, blockPageWebSockets } from "./browser-guard.mjs";
import { runVideoResearchSession } from "./video-research-session.mjs";

const targetUrl = process.env.ASTRION_LIVE_VIDEO_TEST_URL || "https://youtu.be/B3PyUUN703A";
const headed = process.env.ASTRION_VIDEO_SMOKE_HEADED === "1";
const manualRetry = headed && process.env.ASTRION_VIDEO_SMOKE_MANUAL_RETRY === "1";
const profile = process.env.ASTRION_VIDEO_SMOKE_PROFILE || path.join(os.homedir(), ".astrion", "video-smoke-profile");
const proxy = createPinnedConnectProxy();
await new Promise((resolve, reject) => {
  proxy.once("error", reject);
  proxy.listen(0, "127.0.0.1", resolve);
});
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    headless: !headed,
    args: ["--no-sandbox", "--disable-background-networking", "--disable-sync", "--no-first-run", "--disable-webrtc"],
    proxy: { server: "http://127.0.0.1:" + proxy.address().port, bypass: "<-loopback>" },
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
      await route.continue();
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
      await route.abort("blockedbyclient");
    }
  });
  const runResearch = () => runVideoResearchSession({
    context,
    targetUrl,
    maxVideos: 1,
    validateUrl: validatePublicUrl,
    assertPublicResolution,
    blockWebSockets: page => {
      console.log("E.V.O. live browser state", JSON.stringify({
        pageClosed: page.isClosed(),
        contextPages: context.pages().length,
        browserConnected: context.browser()?.isConnected() ?? true
      }));
      blockPageWebSockets(page);
    },
    env: {},
    discover: async () => ({ pages: [], limits: { pagesVisited: 0 } })
  });
  let result = await runResearch();
  if (manualRetry && result.videos?.[0]?.accessStatus === "platform_verification_required") {
    const manualPage = await context.newPage();
    blockPageWebSockets(manualPage);
    try {
      await manualPage.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
      const rl = createInterface({ input: stdin, output: stdout });
      try {
        await rl.question("The visible YouTube tab is ready for your manual action. If you choose, complete YouTube's normal sign-in/verification yourself in that tab, then press Enter to retry once. E.V.O. will not solve or bypass the challenge. ");
      } finally {
        rl.close();
      }
    } finally {
      await manualPage.close().catch(() => {});
    }
    result = await runResearch();
  }
  const video = result.videos?.[0];
  console.log("E.V.O. live YouTube evidence", JSON.stringify({
    video,
    analysisStatus: result.analysis?.status,
    transcripts: (result.transcripts || []).map(item => ({
      source: item.source,
      language: item.language,
      characters: item.text?.length || 0,
      timestampedSegments: item.segments?.length || 0,
      sha256: item.sha256
    })),
    frameEvidence: result.frameEvidence,
    errors: result.errors,
    blockedRequests
  }));
  assert.ok(video, "YouTube video metadata must be returned");
  if (video.accessStatus === "platform_verification_required") {
    assert.equal(video.frameCaptureStatus, "blocked_by_platform_challenge");
    assert.ok(result.errors.some(error => /did not bypass the challenge/i.test(error.error)));
    assert.equal(result.frameEvidence.length, 0, "No frame evidence may be claimed after a platform verification challenge.");
    if (video.transcriptStatus === "available") {
      assert.ok(result.transcripts.length >= 1, "A successful public-caption fallback must include timestamped transcript evidence.");
      assert.ok(result.transcripts[0].segments.length >= 1);
    } else {
      assert.equal(result.transcripts.length, 0, "Unavailable public captions must not be invented.");
    }
    console.log(JSON.stringify({
      status: "safely_blocked",
      reason: "YouTube requires sign-in verification; no challenge bypass was attempted.",
      title: video.title
    }));
  } else if (video.accessStatus === "metadata_incomplete") {
    assert.equal(video.frameCaptureStatus, "not_attempted");
    assert.equal(result.frameEvidence.length, 0, "Metadata-only pages must not be represented as watched video.");
    assert.equal(result.transcripts.length, 0, "No transcript may be invented when caption evidence is unavailable.");
    assert.equal(result.analysis.status, "insufficient_media");
    assert.ok(result.errors.some(error => /metadata was unavailable/i.test(error.error)));
    console.log(JSON.stringify({
      status: "partial_metadata_unavailable",
      reason: "The page did not expose usable player metadata; E.V.O. captured no transcript or frames."
    }));
  } else if (video.accessStatus !== "accessible") {
    assert.equal(result.frameEvidence.length, 0, "Blocked pages must not be represented as watched video.");
    assert.equal(result.transcripts.length, 0, "Blocked pages must not produce unverified transcript evidence.");
    assert.equal(result.analysis.status, "insufficient_media");
    console.log(JSON.stringify({
      status: "safely_blocked",
      accessStatus: video.accessStatus,
      reason: "The source was not accessible; E.V.O. returned no transcript or frame claims."
    }));
  } else {
    assert.ok(video.title && video.title !== "- YouTube", "An accessible playable video must expose a title");
    assert.ok(result.frameEvidence?.length, "The live player must yield rendered frame evidence");
    const frames = result.frameEvidence.flatMap(set => set.frames || []);
    assert.ok(frames.length >= 1, "At least one rendered video frame must be captured");
    assert.ok(frames.every(frame => /^[a-f0-9]{64}$/.test(frame.sha256)), "Every captured frame must have a SHA-256 hash");
    assert.ok(frames.every(frame => Number.isFinite(frame.timeSeconds)), "Every captured frame must have a timestamp");
    assert.ok(frames.every(frame => Number.isInteger(frame.width) && frame.width >= 2 && Number.isInteger(frame.height) && frame.height >= 2), "Every captured frame must come from a decoded video surface with real dimensions");
    console.log(JSON.stringify({
      status: "passed",
      title: video.title,
      platform: video.platform,
      frameCount: frames.length,
      timestamps: frames.map(frame => frame.timeSeconds),
      transcriptStatus: video.transcriptStatus
    }));
  }
  await context.close();
} finally {
  if (context) await context.close().catch(() => {});
  await new Promise(resolve => proxy.close(resolve));
}
