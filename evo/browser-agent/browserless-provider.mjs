const REGIONS = Object.freeze({
  sfo: "production-sfo.browserless.io",
  lon: "production-lon.browserless.io",
  ams: "production-ams.browserless.io"
});

const DEFAULT_ALLOWED_DOMAINS = Object.freeze([
  "contra.com",
  "upwork.com",
  "ypai.ai",
  "mindrift.ai",
  "fiverr.com"
]);

export function getBrowserProviderConfig(env = {}) {
  const provider = String(env.ASTRION_BROWSER_PROVIDER || "local").trim().toLowerCase();
  if (!["local", "browserless"].includes(provider)) {
    throw new Error("Unsupported browser provider. Choose local or browserless.");
  }
  if (provider === "local") {
    return Object.freeze({ provider, ephemeral: false, allowedDomains: [] });
  }

  const token = String(env.ASTRION_BROWSERLESS_TOKEN || "").trim();
  if (!/^[A-Za-z0-9_-]{16,256}$/.test(token)) {
    throw new Error("Browserless is selected, but its server-side token is missing or invalid.");
  }
  const region = String(env.ASTRION_BROWSERLESS_REGION || "sfo").trim().toLowerCase();
  if (!Object.hasOwn(REGIONS, region)) {
    throw new Error("Unsupported Browserless region. Choose sfo, lon, or ams.");
  }
  const timeoutRaw = Number(env.ASTRION_BROWSERLESS_TIMEOUT_MS || 110000);
  const timeoutMs = Number.isSafeInteger(timeoutRaw)
    ? Math.max(30000, Math.min(115000, timeoutRaw))
    : 110000;
  const extraDomains = String(env.ASTRION_BROWSER_ALLOWED_HOSTS || "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  const allowedDomains = [...new Set([...DEFAULT_ALLOWED_DOMAINS, ...extraDomains])];
  if (allowedDomains.some(domain => !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))) {
    throw new Error("Browserless allowed-host configuration contains an invalid domain.");
  }
  return Object.freeze({
    provider,
    region,
    host: REGIONS[region],
    token,
    timeoutMs,
    ephemeral: true,
    allowedDomains: Object.freeze(allowedDomains)
  });
}

export function isBrowserlessHostAllowed(hostname, allowedDomains) {
  const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
  if (!host || !Array.isArray(allowedDomains)) return false;
  return allowedDomains.some(domain => host === domain || host.endsWith("." + domain));
}

export function createBrowserlessWebSocketUrl(config) {
  if (!config || config.provider !== "browserless" || !REGIONS[config.region] ||
      config.host !== REGIONS[config.region] || !/^[A-Za-z0-9_-]{16,256}$/.test(config.token || "")) {
    throw new Error("Invalid Browserless provider configuration.");
  }
  const url = new URL("wss://" + config.host + "/");
  url.searchParams.set("token", config.token);
  url.searchParams.set("timeout", String(config.timeoutMs));
  return url.toString();
}

export async function connectBrowserless({ chromium, env = process.env }) {
  if (!chromium || typeof chromium.connectOverCDP !== "function") {
    throw new TypeError("A Playwright Chromium connector is required.");
  }
  const config = getBrowserProviderConfig({ ...env, ASTRION_BROWSER_PROVIDER: "browserless" });
  const endpoint = createBrowserlessWebSocketUrl(config);
  try {
    const browser = await chromium.connectOverCDP(endpoint, { timeout: 15000 });
    return { browser, config };
  } catch {
    // Never propagate the WebSocket URL: it contains the provider token.
    throw new Error("Browserless connection failed. Check the server-side token, region, and available session quota.");
  }
}

export const BROWSERLESS_DEFAULT_ALLOWED_DOMAINS = DEFAULT_ALLOWED_DOMAINS;

/** Return false for missing, disconnected, or throwing Browserless handles. */
export function isBrowserlessConnectionAlive(browser) {
  if (!browser || typeof browser.isConnected !== "function") return false;
  try { return browser.isConnected() === true; } catch { return false; }
}

/** A closed Playwright context can throw from pages(); treat it as unusable. */
export function isBrowserContextUsable(context) {
  if (!context || typeof context.pages !== "function") return false;
  try { return Array.isArray(context.pages()); } catch { return false; }
}
