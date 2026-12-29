import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { createPinnedConnectProxy, closePinnedConnectProxy } from "./remote-proxy.mjs";
import { validateRemoteUrl, parsePublicHttpsUrl, resolvePublicAddresses } from "./remote-policy.mjs";
import { runVideoResearchSession } from "./video-research-session.mjs";

const targetUrl = process.env.EVO_VIDEO_SMOKE_URL || "https://player.vimeo.com/video/76979871";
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
  const result = await runVideoResearchSession({
    context,
    targetUrl: validated.href,
    maxVideos: 1,
    validateUrl: parsePublicHttpsUrl,
    assertPublicResolution: async host => resolvePublicAddresses("https://" + host + "/"),
    blockWebSockets: page => page.routeWebSocket("**/*", socket => socket.close()),
    env: { ASTRION_EVO_TEST_MODE: "true" }
  });
  const diagnostics = [];
  if (result.frameEvidence.reduce((sum, item) => sum + item.frameCount, 0) < 1) {
    const probe = await context.newPage();
    try {
      await probe.routeWebSocket("**/*", socket => socket.close());
      await probe.goto(validated.href, { waitUntil: "domcontentloaded", timeout: 20000 });
      await probe.waitForTimeout(3000);
      for (const frame of probe.frames().slice(0, 16)) {
        const state = await frame.evaluate(() => ({
          frameUrl: location.href,
          videos: [...document.querySelectorAll("video")].slice(0, 4).map(video => ({
            duration: Number(video.duration),
            currentTime: Number(video.currentTime),
            readyState: Number(video.readyState),
            networkState: Number(video.networkState),
            paused: Boolean(video.paused),
            videoWidth: Number(video.videoWidth),
            videoHeight: Number(video.videoHeight),
            sourceCount: video.querySelectorAll("source").length,
            currentSrcHost: (() => { try { return new URL(video.currentSrc).hostname; } catch { return ""; } })()
          }))
        })).catch(error => ({ frameUrl: frame.url(), error: String(error?.message || error).slice(0, 160) }));
        diagnostics.push(state);
        const video = frame.locator("video").first();
        if (await video.count().catch(() => 0) > 0) {
          await video.evaluate(async element => {
            element.muted = true;
            try {
              await Promise.race([
                element.play().catch(() => {}),
                new Promise(resolve => setTimeout(resolve, 1500))
              ]);
            } catch {}
          }).catch(() => {});
          await probe.waitForTimeout(1800);
          const afterPlay = await video.evaluate(element => ({
            readyState: element.readyState,
            currentTime: element.currentTime,
            videoWidth: element.videoWidth,
            videoHeight: element.videoHeight
          })).catch(error => ({ error: String(error?.message || error).slice(0, 120) }));
          let screenshotBytes = 0;
          try { screenshotBytes = (await video.screenshot({ type: "jpeg", quality: 48, timeout: 5000 })).length; } catch (error) { afterPlay.screenshotError = String(error?.message || error).slice(0, 160); }
          diagnostics[diagnostics.length - 1].afterPlay = afterPlay;
          diagnostics[diagnostics.length - 1].screenshotBytes = screenshotBytes;
        }
      }
    } finally {
      await probe.close().catch(() => {});
    }
  }
  await writeFile("evo-result/video-smoke.json", JSON.stringify({ result, diagnostics }, null, 2), { mode: 0o600 });
  const frames = result.frameEvidence.reduce((sum, item) => sum + item.frameCount, 0);
  console.log("E.V.O. live video evidence:", JSON.stringify({
    targetUrl: validated.href,
    selectedVideos: result.videos.length,
    title: result.videos[0]?.title || "",
    platform: result.videos[0]?.platform || "",
    frameEvidence: result.frameEvidence,
    transcriptCount: result.transcripts.length,
    frameFallbackStatus: result.videos[0]?.frameFallbackStatus || "",
    publicProgressiveSourceCount: result.videos[0]?.publicProgressiveSourceCount || 0,
    errors: result.errors,
    analysisStatus: result.analysis.status,
    diagnostics
  }));
  if (frames < 1) throw new Error("The public video smoke did not produce an actual timed video frame; metadata or thumbnails are not sufficient.");
} catch (error) {
  console.error("E.V.O. live video smoke failed:", error?.message || error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (proxy) await closePinnedConnectProxy(proxy);
}
