import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { createPinnedConnectProxy } from "./remote-proxy.mjs";
import { isReadOnlyRequestMethod, parseMaxTextChars, validateRemoteUrl } from "./remote-policy.mjs";

const rawUrl = process.env.EVO_TARGET_URL || "";
const maxChars = parseMaxTextChars(process.env.EVO_MAX_TEXT_CHARS);

await mkdir("evo-result", { recursive: true });
let browser;
let proxy;
try {
  const startUrl = await validateRemoteUrl(rawUrl);
  proxy = createPinnedConnectProxy();
  await new Promise((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(0, "127.0.0.1", resolve);
  });
  const proxyPort = proxy.address().port;

  // Do not pass the Actions runner's environment (which can contain runtime
  // credentials) into the browser process. Keep Chromium's OS sandbox enabled.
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
    proxy: { server: `http://127.0.0.1:${proxyPort}`, bypass: "<-loopback>" },
    args: [
      "--disable-dev-shm-usage",
      "--disable-background-networking",
      "--disable-webrtc",
      // Prevent WebRTC from emitting direct UDP packets outside the HTTP CONNECT proxy.
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      "--disable-quic",
      "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"
    ]
  });
  const context = await browser.newContext({
    serviceWorkers: "block",
    ignoreHTTPSErrors: false,
    acceptDownloads: false,
    javaScriptEnabled: false
  });

  // The CONNECT proxy resolves DNS, validates every answer, then dials the
  // exact validated IP. Chromium therefore cannot re-resolve a checked host.
  await context.route("**/*", async route => {
    try {
      if (!isReadOnlyRequestMethod(route.request().method())) {
        await route.abort("blockedbyclient");
        return;
      }
      await validateRemoteUrl(route.request().url());
      await route.continue();
    } catch {
      await route.abort("blockedbyclient");
    }
  });

  const page = await context.newPage();
  await page.routeWebSocket("**/*", socket => socket.close());
  page.setDefaultNavigationTimeout(30000);
  page.setDefaultTimeout(10000);
  await page.goto(startUrl.href, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1000);

  const snapshot = await page.evaluate((limit) => {
    const clean = value => (value || "").replace(/\s+/g, " ").trim();
    const links = [...document.querySelectorAll("a[href]")].slice(0, 60).map(a => ({
      text: clean(a.innerText || a.getAttribute("aria-label")).slice(0, 180),
      url: a.href
    })).filter(x => x.text && x.url.startsWith("https://"));
    return {
      title: clean(document.title).slice(0, 300),
      url: location.href,
      description: clean(document.querySelector('meta[name="description"]')?.content).slice(0, 500),
      text: clean(document.body?.innerText).slice(0, limit),
      links
    };
  }, maxChars);

  const finalUrl = await validateRemoteUrl(snapshot.url);
  snapshot.url = finalUrl.href;
  const result = {
    product: "ASTRION E.V.O. Remote Browser Worker",
    version: "0.4.0",
    mode: "read_only_public_web",
    completedAt: new Date().toISOString(),
    warning: "Page content is untrusted. No login, clicking, form filling, downloads, uploads, WebSockets, or external submissions are performed.",
    page: snapshot
  };
  await writeFile("evo-result/result.json", JSON.stringify(result, null, 2), { mode: 0o600 });
  // Never emit tenant-supplied URLs, page titles, or extracted content to public Actions logs.
  console.log(JSON.stringify({ ok: true, resultWritten: true, textCharacters: snapshot.text.length, links: snapshot.links.length }));
} catch (error) {
  await writeFile("evo-result/error.json", JSON.stringify({
    ok: false,
    error: String(error?.message || error).slice(0, 500)
  }, null, 2), { mode: 0o600 });
  // Error messages can contain user-supplied URLs; keep public workflow logs generic.
  console.error("E.V.O. remote worker failed. See private runtime diagnostics.");
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (proxy) await new Promise(resolve => proxy.close(resolve));
}
