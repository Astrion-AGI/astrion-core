import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { createPinnedConnectProxy, closePinnedConnectProxy } from "./remote-proxy.mjs";
import { validateRemoteUrl, parsePublicHttpsUrl, resolvePublicAddresses } from "./remote-policy.mjs";
import { runVideoResearchSession } from "./video-research-session.mjs";

const targetUrl = process.env.EVO_VIDEO_SMOKE_URL || "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4";
let browser;
let proxy;
await mkdir("evo-result", { recursive: true });
try {
  const validated = await validateRemoteUrl(targetUrl);
  proxy = createPinnedConnectProxy();
  await new Promise((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(0, "127.0.0.1", resolve);
  });
  const browserEnv = {
    PATH: process.env.PATH || "",
    HOME: process.env.HOME || "/tmp",
    LANG: process.env.LANG || "C.UTF-8",
    LC_ALL: process.env.LC_ALL || "C.UTF-8",
    TMPDIR: process.env.RUNNER_TEMP || "/tmp"
  };
  browser = await chromium.launch({
    headless: true,
    chromiumSandbox: true,
    env: browserEnv,
    proxy: { server: `http://127.0.0.1:${proxy.address().port}`, bypass: "<-loopback>" },
    args: ["--disable-dev-shm-usage", "--disable-background-networking", "--disable-webrtc"]
  });
  const context = await browser.newContext({
    serviceWorkers: "block",
    ignoreHTTPSErrors: false,
    acceptDownloads: false,
    javaScriptEnabled: true
  });
  context.setDefaultNavigationTimeout(25000);
  context.setDefaultTimeout(10000);
  await context.route("**/*", async route => {
    try {
      await validateRemoteUrl(route.request().url());
      await route.continue();
    } catch {
      await route.abort("blockedbyclient");
    }
  });
  const common = {
    context,
    maxVideos: 1,
    validateUrl: parsePublicHttpsUrl,
    assertPublicResolution: async host => resolvePublicAddresses("https://" + host + "/"),
    blockWebSockets: page => page.routeWebSocket("**/*", socket => socket.close()),
    env: { ASTRION_EVO_TEST_MODE: "true" }
  };
  const result = await runVideoResearchSession({ ...common, targetUrl: validated.href });
  const hlsTargetUrl = process.env.EVO_HLS_SMOKE_URL || "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8";
  const hlsValidated = await validateRemoteUrl(hlsTargetUrl);
  const hlsResult = await runVideoResearchSession({ ...common, targetUrl: hlsValidated.href });
  const dashTargetUrl = process.env.EVO_DASH_SMOKE_URL || "https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd";
  const dashValidated = await validateRemoteUrl(dashTargetUrl);
  const dashResult = await runVideoResearchSession({ ...common, targetUrl: dashValidated.href });
  const youtubeTargetUrl = process.env.EVO_YOUTUBE_SMOKE_URL || "https://www.youtube.com/watch?v=B3PyUUN703A";
  const youtubeValidated = await validateRemoteUrl(youtubeTargetUrl);
  let youtubeResult = { videos: [], transcripts: [], frameEvidence: [], errors: [] };
  try {
    youtubeResult = await runVideoResearchSession({ ...common, targetUrl: youtubeValidated.href });
  } catch (error) {
    youtubeResult.errors.push({ url: youtubeValidated.href, error: String(error?.message || error).slice(0, 300) });
  }
  const directFrames = result.frameEvidence.reduce((sum, item) => sum + item.frameCount, 0);
  const hlsFrames = hlsResult.frameEvidence.reduce((sum, item) => sum + item.frameCount, 0);
  const dashFrames = dashResult.frameEvidence.reduce((sum, item) => sum + item.frameCount, 0);
  const youtubeMovingFrames = youtubeResult.frameEvidence.reduce((sum, item) => sum + (item.frames || []).filter(frame => frame.evidenceType !== "thumbnail").length, 0);
  const youtubeThumbnails = youtubeResult.frameEvidence.reduce((sum, item) => sum + (item.frames || []).filter(frame => frame.evidenceType === "thumbnail").length, 0);
  await writeFile("evo-result/video-smoke.json", JSON.stringify({ direct: result, hls: hlsResult, dash: dashResult, youtube: youtubeResult }, null, 2), { mode: 0o600 });
  console.log("E.V.O. direct HTML5 video evidence:", JSON.stringify({
    targetUrl: validated.href,
    title: result.videos[0]?.title || "",
    platform: result.videos[0]?.platform || "",
    frameEvidence: result.frameEvidence,
    fallbackStatus: result.videos[0]?.frameFallbackStatus || "",
    errors: result.errors
  }));
  console.log("E.V.O. direct HLS video evidence:", JSON.stringify({
    targetUrl: hlsValidated.href,
    title: hlsResult.videos[0]?.title || "",
    platform: hlsResult.videos[0]?.platform || "",
    frameEvidence: hlsResult.frameEvidence,
    fallbackStatus: hlsResult.videos[0]?.frameFallbackStatus || "",
    errors: hlsResult.errors
  }));
  console.log("E.V.O. direct DASH video evidence:", JSON.stringify({
    targetUrl: dashValidated.href,
    title: dashResult.videos[0]?.title || "",
    platform: dashResult.videos[0]?.platform || "",
    frameEvidence: dashResult.frameEvidence,
    fallbackStatus: dashResult.videos[0]?.frameFallbackStatus || "",
    errors: dashResult.errors
  }));
  console.log("E.V.O. YouTube public player evidence:", JSON.stringify({
    targetUrl: youtubeValidated.href,
    title: youtubeResult.videos[0]?.title || "",
    accessStatus: youtubeResult.videos[0]?.accessStatus || "",
    transcriptCount: youtubeResult.transcripts.length,
    movingFrameCount: youtubeMovingFrames,
    thumbnailCount: youtubeThumbnails,
    frameEvidence: youtubeResult.frameEvidence,
    embedDiagnostics: youtubeResult.videos[0]?.youtubeEmbedDiagnostics || [],
    frameFallbackStatus: youtubeResult.videos[0]?.frameFallbackStatus || "",
    errors: youtubeResult.errors
  }));
  if (directFrames < 1) throw new Error("The public HTML5 smoke did not produce an actual timed video frame.");
  if (hlsFrames < 1) throw new Error("The public HLS smoke did not produce an actual timed video frame.");
  if (dashFrames < 1) throw new Error("The public DASH smoke did not produce an actual timed video frame.");
  if (youtubeResult.frameEvidence.some(item => (item.frames || []).some(frame => frame.evidenceType === "thumbnail") && item.frameCount > 0)) {
    throw new Error("A YouTube thumbnail was counted as a moving video frame.");
  }
} catch (error) {
  console.error("E.V.O. live video smoke failed:", error?.message || error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (proxy) await closePinnedConnectProxy(proxy);
}
