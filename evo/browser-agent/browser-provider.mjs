/**
 * Selects a local persistent Chromium profile or a managed remote CDP browser.
 * The remote endpoint must be supplied as a secret environment variable.
 */
export async function connectBrowserSession(chromium, options = {}) {
  const endpoint = options.remoteEndpoint?.trim();
  if (endpoint) {
    let parsed;
    try { parsed = new URL(endpoint); } catch { throw new Error("ASTRION_BROWSER_WS_ENDPOINT must be a valid WebSocket URL."); }
    if (parsed.protocol !== "wss:") throw new Error("Remote browser endpoint must use wss://.");
    const browser = await chromium.connectOverCDP(endpoint, { timeout: 20_000 });
    const context = browser.contexts()[0];
    if (!context) {
      await browser.close().catch(() => {});
      throw new Error("Remote browser provider returned no default browser context.");
    }
    return { browser, context, mode: "remote" };
  }
  const context = await chromium.launchPersistentContext(options.profile, {
    headless: !!options.headless,
    viewport: options.viewport,
    proxy: options.proxy,
    args: ["--disable-background-networking", "--disable-sync", "--no-first-run", "--disable-webrtc"]
  });
  return { browser: null, context, mode: "local" };
}
