import { mkdir, readFile, writeFile, chmod } from "node:fs/promises";
import path from "node:path";

const BROWSERLESS_HOSTS = new Set([
  "production-sfo.browserless.io",
  "production-lon.browserless.io",
  "production-ams.browserless.io"
]);

function browserlessUrl(raw, protocol, hostname) {
  let url;
  try { url = new URL(raw); } catch { return false; }
  return url.protocol === protocol && url.hostname === hostname &&
    (!url.port || url.port === "443") && !url.username && !url.password &&
    !url.hash && url.pathname !== "/";
}

function validSessionState(state, hostname) {
  return !!state && typeof state.id === "string" && state.id.length > 0 &&
    Number.isFinite(state.expiresAt) && state.expiresAt > Date.now() + 30_000 &&
    browserlessUrl(state.connect, "wss:", hostname) &&
    browserlessUrl(state.stop, "https:", hostname);
}

/**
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
    let apiUrl;
    try { apiUrl = new URL(apiOrigin); } catch { throw new Error("Browserless API origin is invalid."); }
    if (apiUrl.protocol !== "https:" || !BROWSERLESS_HOSTS.has(apiUrl.hostname) ||
        (apiUrl.port && apiUrl.port !== "443") || apiUrl.username || apiUrl.password ||
        apiUrl.pathname !== "/" || apiUrl.search || apiUrl.hash) {
      throw new Error("Browserless API origin must be an approved HTTPS Browserless host (approved HTTPS shared-cloud Browserless host).");
    }

    const sessionFile = options.sessionFile;
    if (!sessionFile) throw new Error("A private Browserless session state file is required.");
    const profileDir = path.dirname(sessionFile);
    await mkdir(profileDir, { recursive: true, mode: 0o700 });
    await chmod(profileDir, 0o700);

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
        const detail = (await response.text()).replace(/\s+/g, " ").replaceAll(token, "[redacted]").trim().slice(0, 400);
        throw new Error(`Browserless session creation failed (${response.status})${detail ? `: ${detail}` : "."}`);
      }
      const session = await response.json();
      const ttl = Number(session?.ttl ?? options.ttlMs ?? 86_400_000);
      if (typeof session?.id !== "string" || !session.id ||
          !Number.isFinite(ttl) || ttl <= 0 ||
          !browserlessUrl(session?.connect, "wss:", apiUrl.hostname) ||
          !browserlessUrl(session?.stop, "https:", apiUrl.hostname)) {
        throw new Error("Browserless returned an invalid or unexpected session response.");
      }
      const state = { id: session.id, connect: session.connect, stop: session.stop, expiresAt: Date.now() + ttl };
      await writeFile(sessionFile, JSON.stringify(state), { mode: 0o600 });
      await chmod(sessionFile, 0o600);
      return state;
    }

    let state;
    try {
      state = JSON.parse(await readFile(sessionFile, "utf8"));
      if (!validSessionState(state, apiUrl.hostname)) state = await createSession();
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
