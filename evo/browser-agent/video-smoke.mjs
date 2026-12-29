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
