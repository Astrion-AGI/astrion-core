import { mkdir, readFile, writeFile, chmod } from "node:fs/promises";
import path from "node:path";

/**
 * Browserless Session API adapter.
 *
 * Browserless persists cookies/localStorage/cache for the session TTL, even
 * when Playwright closes its CDP connection and the remote Chrome process exits.
 * It does NOT preserve a live page/process with Playwright processKeepAlive.
 */
export async function connectBrowserSession(chromium, options = {}) {
  const endpoint = options.remoteEndpoint?.trim();
  const token = options.browserlessToken?.trim();
  if (endpoint || token) {
    if (endpoint) throw new Error("Static remote WebSocket endpoints are deprecated; use the Browserless Session API.");
    if (!token) throw new Error("ASTRION_BROWSERLESS_TOKEN is required.");
    const apiOrigin = options.browserlessApiOrigin || "https://production-sfo.browserless.io";
    const apiUrl = new URL(apiOrigin);
    if (apiUrl.protocol !== "https:" || !apiUrl.hostname.endsWith(".browserless.io")) {
      throw new Error("Browserless API origin must be an HTTPS Browserless host.");
    }
    const sessionFile = options.sessionFile;
    if (!sessionFile) throw new Error("A private Browserless session state file is required.");
    await mkdir(path.dirname(sessionFile), { recursive: true, mode: 0o700 });

    const request = options.fetchImpl || fetch;
    async function createSession() {
      const url = new URL("/session", apiUrl);
      url.searchParams.set("token", token);
      const response = await request(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ttl: options.ttlMs || 86_400_000, headless: true, browser: "chromium" })
      });
      if (!response.ok) {
        const detail = (await response.text()).replace(/\\s+/g, " ").trim().slice(0, 400);
        throw new Error(`Browserless session creation failed (${response.status})${detail ? `: ${detail}` : "."}`);
      }
      const session = await response.json();
      if (!session?.connect?.startsWith("wss://") || !session?.stop?.startsWith("https://")) {
        throw new Error("Browserless returned an invalid session response.");
      }
      const state = { id: session.id, connect: session.connect, stop: session.stop, expiresAt: Date.now() + session.ttl };
      await writeFile(sessionFile, JSON.stringify(state), { mode: 0o600 });
      await chmod(sessionFile, 0o600);
      return state;
    }

    let state;
    try {
      state = JSON.parse(await readFile(sessionFile, "utf8"));
      if (!state.connect?.startsWith("wss://") || !state.stop?.startsWith("https://") || state.expiresAt <= Date.now() + 30_000) state = await createSession();
    } catch {
      state = await createSession();
    }

    let browser;
    try {
      browser = await chromium.connectOverCDP(state.connect, { timeout: 20_000 });
    } catch {
      // The saved session may have expired or been terminated; create one fresh session.
      state = await createSession();
      browser = await chromium.connectOverCDP(state.connect, { timeout: 20_000 });
    }
    const context = browser.contexts()[0];
    if (!context) {
      await browser.close().catch(() => {});
      throw new Error("Browserless session returned no default browser context.");
    }
    return { browser, context, mode: "browserless-session", sessionId: state.id };
  }

  const context = await chromium.launchPersistentContext(options.profile, {
    headless: !!options.headless,
    viewport: options.viewport,
    proxy: options.proxy,
    args: ["--disable-background-networking", "--disable-sync", "--no-first-run", "--disable-webrtc"]
  });
  return { browser: null, context, mode: "local" };
}
