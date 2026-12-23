import http from "node:http";
import { readFile, writeFile, unlink } from "node:fs/promises";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { connectBrowserless, isBrowserlessHostAllowed, isBrowserlessConnectionAlive, isBrowserContextUsable } from "./browserless-provider.mjs";
import { validatePublicUrl, assertPublicResolution } from "./network-policy.mjs";
import { validateAction, isBlockedButton, isBlockedLink, isSensitiveInput, assertApprovalPage } from "./policy.mjs";
import { createPinnedConnectProxy } from "./pinned-proxy.mjs";
import { generateNextAction } from "./planner.mjs";
import { createRemoteOrigin, isAllowedOrigin } from "./origin-policy.mjs";
import { createCsrfToken, isJsonContentType, isValidCsrfToken } from "./csrf-policy.mjs";
import { INTERACTIVE_CONTEXT_POLICY, blockPageWebSockets } from "./browser-guard.mjs";
import { GitHubAppReadOnlyClient } from "./github-app-client.mjs";

const REMOTE_MODE = process.env.ASTRION_BROWSER_REMOTE === "1" || process.env.CODESPACES === "true";
const HOST = REMOTE_MODE ? "0.0.0.0" : "127.0.0.1";
const PORT = Number(process.env.ASTRION_BROWSER_PORT || 41739);
const ORIGINS = new Set(["http://127.0.0.1:41739", "http://localhost:41739"]);
const REMOTE_ORIGIN = createRemoteOrigin({
  codespaceName: process.env.CODESPACE_NAME,
  forwardingDomain: process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN,
  port: PORT
});
const TOKEN = crypto.randomBytes(32).toString("hex");
const TOKEN_FILE = "/tmp/astrion-evo-api-token";
await writeFile(TOKEN_FILE, TOKEN, { mode: 0o600 });
// Separate secret a person types once; only someone with Codespace access can read it.
const ACCESS_KEY = crypto.randomBytes(16).toString("hex");
const PAIRING_TOKEN = crypto.randomBytes(32).toString("hex");
const PAIRING_EXPIRES_AT = Date.now() + 10 * 60_000;
let pairingTokenUsed = false;
const ACCESS_KEY_FILE = process.env.ASTRION_ACCESS_KEY_FILE || "/tmp/astrion-evo-access-key";
await writeFile(ACCESS_KEY_FILE, ACCESS_KEY, { mode: 0o600 });
const loginAttempts = [];
const LOGIN_CSRF_TOKEN = crypto.randomBytes(32).toString("hex");
const PROFILE = process.env.ASTRION_BROWSER_PROFILE || path.join(os.homedir(), ".astrion", "browser-profile");
const UI_FILE = new URL("./index.html", import.meta.url);
const approvals = new Map();
const plannerRequests = [];
let context;
let page;
let pinnedProxy;
let remoteBrowser;
let activeBrowserProvider = "local";
let stopped = false;
const websocketGuardedPages = new WeakSet();
const guardedContexts = new WeakSet();
let githubAppClient;
function getGitHubAppClient() {
  if (githubAppClient) return githubAppClient;
  const appId = process.env.ASTRION_GITHUB_APP_ID || "";
  const privateKey = process.env.ASTRION_GITHUB_PRIVATE_KEY || "";
  const installationId = process.env.ASTRION_GITHUB_INSTALLATION_ID || "";
  if (!appId || !privateKey || !installationId) return null;
  githubAppClient = new GitHubAppReadOnlyClient({ appId, privateKey, installationId });
  return githubAppClient;
}

const json = (res, status, data) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
};
async function body(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 16_384) throw new Error("Request too large.");
  }
  return raw ? JSON.parse(raw) : {};
}
function hasBearerAuth(req) {
  const supplied = Buffer.from(req.headers.authorization || "");
  const expected = Buffer.from("Bearer " + TOKEN);
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}
function auth(req) {
  if (hasBearerAuth(req)) return true;
  const cookieHeader = req.headers.cookie || "";
  const cookieValue = cookieHeader.split(";").map(part => part.trim()).find(part => part.startsWith("evo_session="))?.slice("evo_session=".length) || "";
  const cookie = Buffer.from(cookieValue);
  const expectedCookie = Buffer.from(TOKEN);
  return cookie.length === expectedCookie.length && crypto.timingSafeEqual(cookie, expectedCookie);
}
function pageReady() {
  if (!page || page.isClosed() || !browserSessionIsHealthy()) {
    page = undefined;
    throw new Error("Browser session expired. Open the website again to reconnect safely.");
  }
  return page;
}
function assertProviderDestination(target) {
  if (activeBrowserProvider !== "browserless") return target;
  if (!isBrowserlessHostAllowed(target.hostname, browserlessAllowedDomains)) {
    throw new Error("This destination is not in E.V.O.'s approved Browserless domain allowlist.");
  }
  return target;
}
let browserlessAllowedDomains = [];

let ensureBrowserPromise;
async function closeBrowserSession({ closeProxy = false } = {}) {
  // Clear shared handles before awaiting provider cleanup. A concurrent request
  // can never reuse a context that is already being closed.
  const oldContext = context;
  const oldBrowser = remoteBrowser;
  const oldProxy = closeProxy ? pinnedProxy : undefined;
  context = undefined;
  page = undefined;
  remoteBrowser = undefined;
  browserlessAllowedDomains = [];
  approvals.clear();
  activeBrowserProvider = "local";
  const cleanup = [];
  if (oldContext) cleanup.push(Promise.resolve().then(() => oldContext.close()));
  if (oldBrowser) cleanup.push(Promise.resolve().then(() => oldBrowser.close()));
  if (oldProxy) {
    pinnedProxy = undefined;
    cleanup.push(new Promise(resolve => oldProxy.close(resolve)));
  }
  await Promise.allSettled(cleanup);
}

function browserSessionIsHealthy() {
  if (!isBrowserContextUsable(context)) return false;
  if (activeBrowserProvider === "browserless" && !isBrowserlessConnectionAlive(remoteBrowser)) return false;
  return true;
}

async function ensureBrowser() {
  if (ensureBrowserPromise) return ensureBrowserPromise;
  ensureBrowserPromise = (async () => {
    if (context && !browserSessionIsHealthy()) {
      await closeBrowserSession();
    }
    if (!context) {
      if (String(process.env.ASTRION_BROWSER_PROVIDER || "local").trim().toLowerCase() === "browserless") {
        const connected = await connectBrowserless({ chromium });
        remoteBrowser = connected.browser;
        browserlessAllowedDomains = connected.config.allowedDomains;
        activeBrowserProvider = "browserless";
        remoteBrowser.on("disconnected", () => {
          if (remoteBrowser === connected.browser) {
            // The provider may drop a session without closing the Playwright
            // context object. Invalidate both handles so the next navigation
            // establishes a fresh, isolated session.
            context = undefined;
            page = undefined;
            remoteBrowser = undefined;
            approvals.clear();
          }
        });
        try {
          context = await remoteBrowser.newContext({
            acceptDownloads: false,
            serviceWorkers: "block",
            viewport: { width: 1440, height: 900 }
          });
        } catch {
          await closeBrowserSession();
          throw new Error("Could not create an isolated Browserless browser context.");
        }
        context.setDefaultTimeout(8000);
        context.on("close", () => {
          if (context === activeContext) {
            context = undefined;
            page = undefined;
            approvals.clear();
            // A context can close while its CDP browser remains connected.
            // Close that orphaned provider session instead of leaking it when
            // the next navigation creates a replacement connection.
            const closedContextBrowser = remoteBrowser;
            remoteBrowser = undefined;
            if (closedContextBrowser) void closedContextBrowser.close().catch(() => {});
          }
        });
        const activeContext = context;
        // Browserless runs in a third-party network. Intercept every request and
        // allow only approved HTTPS platform hosts; redirects and subresources
        // are checked independently rather than trusting the initial URL.
        await context.route("**/*", async route => {
          try {
            const target = validatePublicUrl(route.request().url());
            if (!isBrowserlessHostAllowed(target.hostname, browserlessAllowedDomains)) {
              await route.abort("blockedbyclient");
              return;
            }
            await route.continue();
          } catch {
            await route.abort("blockedbyclient");
          }
        });
      } else {
        activeBrowserProvider = "local";
        if (!pinnedProxy) {
          pinnedProxy = createPinnedConnectProxy();
          await new Promise((resolve, reject) => {
            pinnedProxy.once("error", reject);
            pinnedProxy.listen(0, "127.0.0.1", resolve);
          });
        }
        context = await chromium.launchPersistentContext(PROFILE, {
          headless: REMOTE_MODE,
          ...INTERACTIVE_CONTEXT_POLICY,
          viewport: { width: 1440, height: 900 },
          proxy: { server: `http://127.0.0.1:${pinnedProxy.address().port}`, bypass: "<-loopback>" },
          args: ["--disable-background-networking", "--disable-sync", "--no-first-run", "--disable-webrtc"]
        });
        context.setDefaultTimeout(8000);
        await context.route("**/*", async route => {
          try {
            const u = validatePublicUrl(route.request().url());
            await assertPublicResolution(u.hostname);
            await route.continue();
          } catch {
            await route.abort("blockedbyclient");
          }
        });
      }
    }
    if (!browserSessionIsHealthy()) {
      await closeBrowserSession();
      throw new Error("Browser session closed during initialization. Retry navigation once.");
    }
    let pages;
    try { pages = context.pages(); } catch {
      await closeBrowserSession();
      throw new Error("Browser context closed during initialization. Retry navigation once.");
    }
    page = page && !page.isClosed() ? page : (pages[0] || await context.newPage());
    const guardPage = activePage => {
      if (websocketGuardedPages.has(activePage)) return;
      blockPageWebSockets(activePage);
      websocketGuardedPages.add(activePage);
      activePage.on("close", () => { if (page === activePage) page = undefined; });
    };
    guardPage(page);
    if (!guardedContexts.has(context)) {
      context.on("page", guardPage);
      guardedContexts.add(context);
    }
    stopped = false;
  })();
  try { await ensureBrowserPromise; }
  finally { ensureBrowserPromise = undefined; }
}
async function inspect() {
  const p = pageReady();
  const snapshot = await p.evaluate(() => {
    const visible = el => {
      const s = getComputedStyle(el), r = el.getBoundingClientRect();
      return s.visibility !== "hidden" && s.display !== "none" && r.width > 0 && r.height > 0;
    };
    const clip = (s, max = 240) => (s || "").replace(/\s+/g, " ").trim().slice(0, max);
    const links = [...document.querySelectorAll("a[href]")].filter(visible).slice(0,80).map(a => ({
      text: clip(a.innerText || a.getAttribute("aria-label")), href: a.href
    }));
    const buttons = [...document.querySelectorAll("button,[role=button],input[type=button],input[type=submit]")].filter(visible).slice(0,80).map(b => ({
      text: clip(b.innerText || b.getAttribute("aria-label") || b.value), type: b.type || "", disabled: !!b.disabled
    }));
    const fields = [...document.querySelectorAll("input:not([type=password]),textarea,select,[contenteditable=true]")].filter(visible).slice(0,80).map((e,i) => ({
      label: clip(e.labels?.[0]?.innerText || e.getAttribute("aria-label") || e.getAttribute("placeholder") || e.name || e.id || "Field " + (i+1)),
      kind: e.tagName.toLowerCase() === "select" ? "select" : e.tagName.toLowerCase() === "textarea" ? "textarea" : e.getAttribute("type") || "text",
      disabled: !!e.disabled
    }));
    return { title: document.title, url: location.href, text: clip(document.body?.innerText, 5000), links, buttons, fields };
  });
  return snapshot;
}
async function locatorFor(p, target, kind) {
  const roles = kind === "button" ? ["button"] : kind === "link" ? ["link"] : ["textbox", "combobox"];
  for (const role of roles) {
    const l = p.getByRole(role, { name: target, exact: true });
    if (await l.count() === 1) return l;
  }
  const label = p.getByLabel(target, { exact: true });
  if (await label.count() === 1) return label;
  const placeholder = p.getByPlaceholder(target, { exact: true });
  if (await placeholder.count() === 1) return placeholder;
  throw new Error("Could not identify exactly one visible element with that label. No action was taken.");
}
async function prepare(actionInput) {
  const action = validateAction(actionInput);
  const p = pageReady();
  let locator;
  if (action.type === "click") {
    locator = await locatorFor(p, action.target, "button");
    const meta = await locator.evaluate(el => ({ text: (el.innerText || el.getAttribute("aria-label") || "").trim(), type: el.type || "", href: el.getAttribute("href") || "" }));
    if (isBlockedButton(meta)) throw new Error("This control is classified as an external-commit or destructive action and is blocked.");
  } else if (action.type === "open_link") {
    locator = await locatorFor(p, action.target, "link");
    const meta = await locator.evaluate(el => ({ text: (el.innerText || el.getAttribute("aria-label") || "").trim(), href: el.href, download: el.hasAttribute("download") }));
    if (isBlockedLink(meta)) throw new Error("This link is classified as a submission, download, destructive or external-commit action and is blocked.");
    const destination = assertProviderDestination(validatePublicUrl(meta.href));
    await assertPublicResolution(destination.hostname);
    action.destination = destination.href;
  } else {
    locator = await locatorFor(p, action.target, "field");
    const meta = await locator.evaluate(el => ({ label: el.labels?.[0]?.innerText || el.getAttribute("aria-label") || el.getAttribute("placeholder") || "", type: el.getAttribute("type") || "", name: el.getAttribute("name") || "", autocomplete: el.getAttribute("autocomplete") || "" }));
    if (isSensitiveInput(meta) || /hidden|file/i.test(meta.type)) {
      throw new Error("Sensitive or non-text input fields are blocked in this version.");
    }
  }
  const id = crypto.randomBytes(18).toString("hex");
  approvals.set(id, { action, pageUrl: p.url(), expires: Date.now() + 60_000 });
  return { approvalId: id, action, expiresInSeconds: 60, message: "Review this exact action in the dashboard, then explicitly approve it." };
}
async function execute(id) {
  const item = approvals.get(id);
  approvals.delete(id);
  if (!item || item.expires < Date.now()) throw new Error("Approval is missing or expired. Prepare the action again.");
  const p = pageReady(), a = item.action;
  assertApprovalPage(p.url(), item.pageUrl);
  // Re-check the live DOM at execution time: a page can mutate a field after
  // approval was prepared without changing its URL.
  if (a.type === "click") {
    const locator = await locatorFor(p, a.target, "button");
    const meta = await locator.evaluate(el => ({ text: (el.innerText || el.getAttribute("aria-label") || "").trim(), type: el.type || "", href: el.getAttribute("href") || "" }));
    if (isBlockedButton(meta)) throw new Error("The control changed into a blocked action after approval. Prepare again.");
    await locator.click();
  }
  if (a.type === "open_link") {
    const locator = await locatorFor(p, a.target, "link");
    const meta = await locator.evaluate(el => ({ text: (el.innerText || el.getAttribute("aria-label") || "").trim(), href: el.href, download: el.hasAttribute("download") }));
    if (isBlockedLink(meta) || meta.href !== a.destination) throw new Error("The link changed after approval or is now blocked. Prepare the action again.");
    const destination = assertProviderDestination(validatePublicUrl(meta.href));
    await assertPublicResolution(destination.hostname);
    await p.goto(destination.href, { waitUntil: "domcontentloaded", timeout: 30_000 });
  }
  if (a.type === "fill" || a.type === "select") {
    const locator = await locatorFor(p, a.target, "field");
    const meta = await locator.evaluate(el => ({ label: el.labels?.[0]?.innerText || el.getAttribute("aria-label") || el.getAttribute("placeholder") || "", type: el.getAttribute("type") || "", name: el.getAttribute("name") || "", autocomplete: el.getAttribute("autocomplete") || "" }));
    if (isSensitiveInput(meta) || /hidden|file/i.test(meta.type)) throw new Error("The field became sensitive after approval. No data was entered.");
    if (a.type === "fill") await locator.fill(a.value);
    else await locator.selectOption({ label: a.value });
  }
  return { completed: true, action: a, page: await inspect() };
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  const originAllowed = !origin || isAllowedOrigin(origin, { remoteMode: REMOTE_MODE, remoteOrigin: REMOTE_ORIGIN, localOrigins: ORIGINS });
  if (origin && originAllowed) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "Origin");
    res.setHeader("access-control-allow-headers", "authorization,content-type,x-evo-csrf");
    res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
  }
  // Cross-origin preflights are denied. Same-origin browser requests do not preflight.
  if (req.method === "OPTIONS") {
    if (!origin || !originAllowed) return json(res, 403, { error: "Cross-origin preflight denied." });
    return res.writeHead(204).end();
  }
  // Every state-changing request, including login, requires a non-simple JSON request
  // and a secret CSRF header. This safely handles Codespaces rewriting Origin to localhost
  // without trusting X-Forwarded-Host or other proxy-supplied headers.
  if (req.method === "POST") {
    if (!isJsonContentType(req.headers["content-type"])) {
      return json(res, 403, { error: "JSON content type required for state-changing requests." });
    }
    // Trusted server-to-server calls authenticate with the private bearer token and
    // do not use ambient browser cookies, so they do not need a CSRF proof.
    if (req.url === "/login" || !hasBearerAuth(req)) {
      const expectedCsrf = req.url === "/login" ? LOGIN_CSRF_TOKEN : createCsrfToken(TOKEN);
      if (!isValidCsrfToken(req.headers["x-evo-csrf"], expectedCsrf)) {
        return json(res, 403, { error: "CSRF validation failed. Reload the dashboard and sign in again." });
      }
    }
  }
  // GET requests remain protected by strict Origin validation. POST requests are
  // protected by the secret CSRF token above, not by untrusted forwarded headers.
  if (origin && !originAllowed && req.method !== "POST") return json(res, 403, {
    error: "Origin not allowed.",
    receivedOrigin: origin,
    expectedOrigin: REMOTE_ORIGIN,
    remoteMode: REMOTE_MODE,
    requestHost: req.headers.host || null,
    forwardedHost: req.headers["x-forwarded-host"] || null
  });
  if (req.url === "/health" && req.method === "GET") return json(res, 200, { service: "ASTRION E.V.O. Browser Agent", version: "0.3.5", mode: REMOTE_MODE ? "codespaces" : "local", status: "online", authenticated: false });
  if (req.url === "/diagnostics" && req.method === "GET" && auth(req)) return json(res, 200, {
    service: "ASTRION E.V.O. Browser Agent",
    version: "0.3.5",
    status: stopped ? "stopped" : "online",
    mode: REMOTE_MODE ? "codespaces" : "local",
    host: HOST,
    port: PORT,
    uptimeSeconds: Math.floor(process.uptime()),
    browserOpen: !!(page && !page.isClosed() && browserSessionIsHealthy()),
    browserProvider: activeBrowserProvider,
    browserSessionHealthy: browserSessionIsHealthy(),
    plannerConfigured: !!(process.env.ASTRION_OPENAI_API_KEY || process.env.OPENAI_API_KEY),
    codespacesEnvironmentDetected: process.env.CODESPACES === "true",
    codespaceNamePresent: !!process.env.CODESPACE_NAME,
    forwardingDomainPresent: !!process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN,
    requestHost: req.headers.host || null,
    forwardedHost: req.headers["x-forwarded-host"] || null,
    forwardedProto: req.headers["x-forwarded-proto"] || null,
    dashboardOriginConfigured: !!REMOTE_ORIGIN,
    dashboardOriginMatchesRequest: origin ? origin === REMOTE_ORIGIN : null,
    dashboardOriginCheck: origin ? (origin === REMOTE_ORIGIN ? "matched" : "mismatch") : "not-provided",
    portListening: !!server.address()
  });
  if ((req.url === "/ui" || req.url === "/") && req.method === "GET") {
    const html = (await readFile(UI_FILE, "utf8")).replace("__EVO_LOGIN_CSRF_TOKEN__", LOGIN_CSRF_TOKEN);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "permissions-policy": "camera=(), microphone=(), geolocation=()", "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" });
    return res.end(html);
  }
  if (req.url === "/login" && req.method === "POST") {
    const now = Date.now();
    while (loginAttempts.length && loginAttempts[0] < now - 60_000) loginAttempts.shift();
    if (loginAttempts.length >= 10) return json(res, 429, { error: "Too many attempts. Wait one minute." });
    loginAttempts.push(now);
    try {
      const { key, pairingToken } = await body(req);
      const supplied = Buffer.from(String(key || "").trim());
      const expected = Buffer.from(ACCESS_KEY);
      const keyValid = supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
      const suppliedPairing = Buffer.from(String(pairingToken || "").trim());
      const expectedPairing = Buffer.from(PAIRING_TOKEN);
      const pairingValid = !pairingTokenUsed && Date.now() <= PAIRING_EXPIRES_AT && suppliedPairing.length === expectedPairing.length && crypto.timingSafeEqual(suppliedPairing, expectedPairing);
      if (!keyValid && !pairingValid) return json(res, 401, { error: "Invalid or expired pairing link/access key." });
      if (pairingValid) pairingTokenUsed = true;
    } catch {
      return json(res, 400, { error: "Invalid request." });
    }
    res.setHeader("set-cookie", `evo_session=${TOKEN}; Path=/; HttpOnly; SameSite=Strict${REMOTE_MODE ? "; Secure" : ""}`);
    return json(res, 200, { ok: true, csrfToken: createCsrfToken(TOKEN) });
  }
  if (!auth(req)) return json(res, 401, { error: "Unauthorized. Enter the dashboard access key." });
  try {
    if (req.url === "/integrations/github/status" && req.method === "GET") {
      const configured = Boolean(
        process.env.ASTRION_GITHUB_APP_ID &&
        process.env.ASTRION_GITHUB_PRIVATE_KEY &&
        process.env.ASTRION_GITHUB_INSTALLATION_ID
      );
      let privateKey = { valid: false, type: null, modulusLength: null, errorCode: null };
      if (configured) {
        try {
          const parsedKey = crypto.createPrivateKey(getGitHubAppClient().privateKey);
          privateKey = {
            valid: true,
            type: parsedKey.asymmetricKeyType || null,
            modulusLength: parsedKey.asymmetricKeyDetails?.modulusLength || null,
            errorCode: null
          };
        } catch (error) {
          privateKey.errorCode = String(error?.code || "KEY_PARSE_FAILED").slice(0, 80);
        }
      }
      return json(res, 200, {
        provider: "github",
        configured,
        privateKey,
        mode: "read-only",
        permissionsRequired: ["Metadata: read-only", "Contents: read-only", "Issues: read-only", "Pull requests: read-only", "Actions: read-only"],
        writesEnabled: false,
        message: !configured
          ? "GitHub App credentials are not configured on this server."
          : privateKey.valid
            ? "GitHub App private key parses successfully; repository access can be tested."
            : "GitHub App private key is present but could not be parsed. Secret contents are never returned."
      });
    }
    if (req.url === "/integrations/github/repositories" && req.method === "GET") {
      const client = getGitHubAppClient();
      if (!client) return json(res, 503, { error: "GitHub App credentials are not configured." });
      return json(res, 200, await client.listRepositories());
    }
    const githubPath = new URL(req.url, "http://127.0.0.1").pathname;
    const githubResource = githubPath.match(/^\/integrations\/github\/repos\/([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})\/(issues|pulls|workflows)$/);
    if (githubResource && req.method === "GET") {
      const client = getGitHubAppClient();
      if (!client) return json(res, 503, { error: "GitHub App credentials are not configured." });
      const [, owner, repo, resource] = githubResource;
      const state = new URL(req.url, "http://127.0.0.1").searchParams.get("state") || "open";
      if (resource === "issues") return json(res, 200, { issues: await client.listIssues(owner, repo, state) });
      if (resource === "pulls") return json(res, 200, { pullRequests: await client.listPullRequests(owner, repo, state) });
      return json(res, 200, { workflowRuns: await client.listWorkflowRuns(owner, repo) });
    }
    if (req.url === "/csrf" && req.method === "GET") return json(res, 200, { csrfToken: createCsrfToken(TOKEN) });
    if (req.url === "/status" && req.method === "GET") return json(res, 200, { status: stopped ? "stopped" : "ready", browserOpen: !!(page && !page.isClosed()), currentUrl: page && !page.isClosed() ? page.url() : null, profile: activeBrowserProvider === "browserless" ? "ephemeral-browserless" : (REMOTE_MODE ? "persistent-codespace" : "persistent-local"),
    browserProvider: activeBrowserProvider, aiPlannerConfigured: !!(process.env.ASTRION_OPENAI_API_KEY || process.env.OPENAI_API_KEY), aiModel: process.env.ASTRION_EVO_MODEL || "gpt-6.2-sol" });
    if (req.url === "/navigate" && req.method === "POST") {
      const { url } = await body(req), target = validatePublicUrl(url);
      approvals.clear();
      await ensureBrowser();
      assertProviderDestination(target);
      await assertPublicResolution(target.hostname);
      await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 30_000 });
      return json(res, 200, { page: await inspect() });
    }
    if (req.url === "/inspect" && req.method === "GET") return json(res, 200, { page: await inspect() });
    if (req.url === "/plan" && req.method === "POST") {
      const now = Date.now();
      while (plannerRequests.length && plannerRequests[0] < now - 60_000) plannerRequests.shift();
      if (plannerRequests.length >= 8) {
        const error = new Error("E.V.O. planner rate limit reached. Wait one minute before another request.");
        error.statusCode = 429;
        throw error;
      }
      plannerRequests.push(now);
      const { goal } = await body(req);
      const plan = await generateNextAction({ goal, page: await inspect() });
      return json(res, 200, plan);
    }
    if (req.url === "/prepare" && req.method === "POST") {
      const input = await body(req);
      // Accept both the current direct action shape and the older control-worker
      // wrapper shape so a Codespace can update the server before restarting its worker.
      const actionInput = input && typeof input === "object" && !Array.isArray(input) &&
        input.action && typeof input.action === "object" && !Array.isArray(input.action)
        ? input.action : input;
      return json(res, 200, await prepare(actionInput));
    }
    if (req.url === "/execute" && req.method === "POST") {
      const { approvalId } = await body(req);
      return json(res, 200, await execute(approvalId));
    }
    if (req.url === "/stop" && req.method === "POST") {
      stopped = true;
      if (ensureBrowserPromise) await ensureBrowserPromise.catch(() => {});
      await closeBrowserSession({ closeProxy: true });
      return json(res, 200, { stopped: true });
    }
    return json(res, 404, { error: "Unknown endpoint." });
  } catch (error) {
    return json(res, error.statusCode || 400, { error: String(error?.message || error).slice(0,500) });
  }
});

server.on("error", error => {
  console.error("E.V.O. server listener error:", error?.code || error?.message || error);
  process.exitCode = 1;
  if (error?.code === "EADDRINUSE") console.error("Port is already occupied. Check the recorded E.V.O. PID and forwarded port configuration.");
});
server.listen(PORT, HOST, async () => {
  console.log("\\nASTRION E.V.O. — BROWSER AGENT");
  console.log("Mode: " + (REMOTE_MODE ? "GitHub Codespaces (headless, private forwarded port)" : "local desktop"));
  console.log("Dashboard: " + (REMOTE_ORIGIN || ("http://127.0.0.1:" + PORT)) + "/ui");
  if (REMOTE_MODE && REMOTE_ORIGIN) console.log("Phone pairing link (one use, expires in 10 minutes; do not share): " + REMOTE_ORIGIN + "/ui#evo_pair=" + PAIRING_TOKEN);
  console.log("Local API: http://" + HOST + ":" + PORT);
  console.log("Private browser session cookie initialized; no API token is printed.");
  console.log("Persistent browser profile: " + PROFILE);
  console.log("No browser opens until you start a navigation task.");
});
async function shutdownBrowserResources() {
  if (ensureBrowserPromise) await ensureBrowserPromise.catch(() => {});
  await closeBrowserSession({ closeProxy: true });
}
process.on("SIGINT", async () => {
  await shutdownBrowserResources();
  server.close(() => process.exit(0));
});
process.on("SIGTERM", async () => {
  await shutdownBrowserResources();
  server.close(() => process.exit(0));
});
