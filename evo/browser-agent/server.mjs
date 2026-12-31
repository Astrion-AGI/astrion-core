import http from "node:http";
import { readFile, writeFile, unlink } from "node:fs/promises";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { validatePublicUrl, assertPublicResolution, isBrowserInternalUrl } from "./network-policy.mjs";
import { validateAction, isBlockedButton, isBlockedLink, isSensitiveInput, assertApprovalPage } from "./policy.mjs";
import { createPinnedConnectProxy } from "./pinned-proxy.mjs";
import { generateNextAction } from "./planner.mjs";
import { getProviderConfiguration } from "./model-providers.mjs";
import { coordinateTask, createCoordinatorStore } from "./multi-ai-coordinator.mjs";
import { createRemoteOrigin, isAllowedOrigin } from "./origin-policy.mjs";
import { createCsrfToken, isJsonContentType, isValidCsrfToken } from "./csrf-policy.mjs";
import { INTERACTIVE_CONTEXT_POLICY, blockPageWebSockets } from "./browser-guard.mjs";
import { GitHubAppReadOnlyClient } from "./github-app-client.mjs";
import { CodespacesLifecycleClient } from "./codespaces-client.mjs";
import { runResearchSession } from "./research-session.mjs";
import { runVideoResearchSession } from "./video-research-session.mjs";
import { buildGameplayAnalysisPrompt, parseVideoTarget, requestFreeVisionAnalysis } from "./video-research.mjs";
import { requestFreeSpeechTranscription } from "./video-speech-transcription.mjs";
import { classifyResearchAccess } from "./research-crawler.mjs";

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
const researchRequests = [];
const videoResearchRequests = [];
const frameAnalysisRequests = [];
const audioTranscriptionRequests = [];
const coordinatorRequests = [];
const coordinatorStore = createCoordinatorStore();
let context;
let page;
let supervisedVideoChallenge = null;
let pinnedProxy;
let stopped = false;
let browserInitialization;
const websocketGuardedPages = new WeakSet();
let githubAppClient;
let codespacesClient;
function getCodespacesClient() {
  if (codespacesClient) return codespacesClient;
  const token = process.env.ASTRION_CODESPACES_TOKEN || "";
  if (!token || !process.env.CODESPACE_NAME) return null;
  codespacesClient = new CodespacesLifecycleClient({
    token,
    owner: process.env.ASTRION_GITHUB_OWNER || "Astrion-AGI",
    repo: process.env.ASTRION_GITHUB_REPO || "astrion-core",
    codespaceName: process.env.CODESPACE_NAME
  });
  return codespacesClient;
}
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
async function body(req, maxBytes = 16_384) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > maxBytes) throw new Error("Request too large.");
    chunks.push(buffer);
  }
  return total ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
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
  if (!page || page.isClosed()) throw new Error("Browser is not ready. Restart the E.V.O. browser service.");
  return page;
}
async function ensureBrowser() {
  if (browserInitialization) return browserInitialization;
  browserInitialization = (async () => {
    // A context can become disconnected while the HTTP server remains healthy.
    // Probe it before reusing it; a closed context cannot create a replacement page.
    if (context) {
      try {
        context.pages();
      } catch {
        context = undefined;
        page = undefined;
      }
    }
    if (!context) {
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
      const activeContext = context;
      activeContext.once("close", () => {
        if (context === activeContext) {
          context = undefined;
          page = undefined;
        }
      });
      context.setDefaultTimeout(8000);
      await context.route("**/*", async route => {
        try {
          const rawUrl = route.request().url();
          // New Playwright pages begin at about:blank; blob/data documents are
          // browser-local and do not create network destinations. Let them load,
          // while continuing to pin and validate every external HTTPS request.
          if (isBrowserInternalUrl(rawUrl)) return route.continue();
          const u = validatePublicUrl(rawUrl);
          await assertPublicResolution(u.hostname);
          await route.continue();
        } catch {
          await route.abort("blockedbyclient");
        }
      });
    }
    page = page && !page.isClosed() ? page : (context.pages()[0] || await context.newPage());
    if (!websocketGuardedPages.has(page)) {
      blockPageWebSockets(page);
      websocketGuardedPages.add(page);
      const activePage = page;
      activePage.on("close", () => { if (page === activePage) page = undefined; });
    }
    stopped = false;
  })();
  try {
    await browserInitialization;
  } finally {
    browserInitialization = undefined;
  }
}
async function inspect() {
  const p = pageReady();
  const snapshot = await p.evaluate(() => {
    const visible = el => {
      const s = getComputedStyle(el), r = el.getBoundingClientRect();
      return s.visibility !== "hidden" && s.display !== "none" && r.width > 0 && r.height > 0;
    };
    const clip = (s, max = 240) => (s || "").replace(/\s+/g, " ").trim().slice(0, max);
    const metadata = [...document.querySelectorAll("meta[name],meta[property]")]
      .map(node => ({ name: node.getAttribute("name") || node.getAttribute("property"), content: clip(node.content, 500) }))
      .filter(item => item.name && item.content).slice(0,40);
    const headings = [...document.querySelectorAll("h1,h2,h3")]
      .map(node => ({ level: Number(node.tagName.slice(1)), text: clip(node.innerText) }))
      .filter(item => item.text).slice(0,40);
    const tables = [...document.querySelectorAll("main table,article table,table")].slice(0,12)
      .map(table => [...table.querySelectorAll("tr")].slice(0,12)
        .map(row => [...row.querySelectorAll("th,td")].slice(0,10).map(cell => clip(cell.innerText,180)))
        .filter(row => row.length));
    const structuredData = [...document.querySelectorAll('script[type="application/ld+json"]')]
      .slice(0,8).map(node => clip(node.textContent,3000)).filter(Boolean);
    const contentRoot = document.querySelector("article") || document.querySelector("main") || document.querySelector('[role="main"]') || document.body;
    const links = [...document.querySelectorAll("a[href]")].filter(visible).slice(0,120).map(a => ({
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
    const text = clip(contentRoot?.innerText, 12000);
    return {
      title: document.title, url: location.href,
      description: clip(document.querySelector('meta[name="description"]')?.content,500),
      author: clip(document.querySelector('meta[name="author"]')?.content || document.querySelector('[rel="author"]')?.innerText),
      publishedAt: clip(document.querySelector('meta[property="article:published_time"]')?.content || document.querySelector('meta[name="date"]')?.content || document.querySelector('time[datetime]')?.getAttribute("datetime"),100),
      siteName: clip(document.querySelector('meta[property="og:site_name"]')?.content),
      language: document.documentElement.lang || null,
      metadata, headings, tables, structuredData, text, links, buttons, fields
    };
  });
  snapshot.accessStatus = classifyResearchAccess({ text: snapshot.text });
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
    const destination = validatePublicUrl(meta.href);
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
    const destination = validatePublicUrl(meta.href);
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
  if (req.url === "/health" && req.method === "GET") {
    // Public health is intentionally limited to non-sensitive service and planner
    // configuration metadata. Browser state, visited URLs, host details and actions
    // remain behind the normal authenticated diagnostics/API boundary.
    const planner = getProviderConfiguration();
    return json(res, 200, {
      service: "ASTRION E.V.O. Browser Agent",
      version: "0.5.0",
      mode: REMOTE_MODE ? "codespaces" : "local",
      status: "online",
      authenticated: false,
      planner: {
        provider: planner.provider,
        supported: planner.supported,
        configured: planner.configured,
        model: planner.model
      }
    });
  }
  if (req.url === "/diagnostics" && req.method === "GET" && auth(req)) {
    const planner = getProviderConfiguration();
    return json(res, 200, {
    service: "ASTRION E.V.O. Browser Agent",
    version: "0.3.6",
    status: stopped ? "stopped" : "online",
    mode: REMOTE_MODE ? "codespaces" : "local",
    host: HOST,
    port: PORT,
    uptimeSeconds: Math.floor(process.uptime()),
    browserOpen: !!(page && !page.isClosed()),
    currentUrl: page && !page.isClosed() ? page.url() : null,
    plannerConfigured: planner.configured || (
      process.env.ASTRION_EVO_FREE_PROVIDER === "openrouter" &&
      process.env.ASTRION_OPENROUTER_FREE_TIER_CONFIRMED === "true" &&
      Boolean(process.env.ASTRION_OPENROUTER_API_KEY?.trim())?.trim()
    ) || (
      process.env.ASTRION_EVO_FREE_PROVIDER === "groq" &&
      process.env.ASTRION_GROQ_FREE_TIER_CONFIRMED === "true" &&
      Boolean(process.env.ASTRION_GROQ_API_KEY?.trim())?.trim()
    ),
    freeTierPlanner: {
      provider: ["groq", "openrouter"].includes(process.env.ASTRION_EVO_FREE_PROVIDER) ? process.env.ASTRION_EVO_FREE_PROVIDER : null,
      ready: process.env.ASTRION_EVO_FREE_PROVIDER === "openrouter"
        ? process.env.ASTRION_OPENROUTER_FREE_TIER_CONFIRMED === "true" && Boolean(process.env.ASTRION_OPENROUTER_API_KEY?.trim())
        : process.env.ASTRION_EVO_FREE_PROVIDER === "groq"
          ? process.env.ASTRION_GROQ_FREE_TIER_CONFIRMED === "true" && Boolean(process.env.ASTRION_GROQ_API_KEY?.trim())
          : false
    },
    plannerProvider: planner.provider,
    plannerProviderSupported: planner.supported,
    plannerModel: planner.model,
    plannerCredentialVariable: planner.credentialVariable,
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
  }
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
    if (req.url === "/integrations/codespaces/status" && req.method === "GET") {
      const client = getCodespacesClient();
      if (!client) return json(res, 200, { configured: false, message: "Add ASTRION_CODESPACES_TOKEN with Codespaces lifecycle permission to enable lifecycle management." });
      try {
        return json(res, 200, { configured: true, codespace: await client.status() });
      } catch (error) {
        return json(res, 502, { configured: true, error: String(error?.message || error).slice(0, 300) });
      }
    }
    if (req.url === "/integrations/codespaces/control" && req.method === "POST") {
      const { action, confirmation } = await body(req);
      const expected = { start: "START", stop: "STOP", restart: "RESTART" }[action];
      if (!expected || confirmation !== expected) return json(res, 400, { error: "Explicit lifecycle confirmation is required." });
      const client = getCodespacesClient();
      if (!client) return json(res, 503, { error: "Codespaces lifecycle token is not configured." });
      return json(res, 202, await client.control(action));
    }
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
    if (req.url === "/video-research/supervised-challenge" && req.method === "GET") {
      const active = Boolean(supervisedVideoChallenge?.active && supervisedVideoChallenge.page && !supervisedVideoChallenge.page.isClosed());
      if (!active) return json(res, 200, { active: false });
      const challenge = supervisedVideoChallenge;
      const viewport = challenge.page.viewportSize?.();
      if (!viewport?.width || !viewport?.height) return json(res, 200, { active: false });
      try {
        const screenshot = await challenge.page.screenshot({ type: "jpeg", quality: 55, fullPage: false, timeout: 3000 });
        return json(res, 200, {
          active: true,
          targetUrl: challenge.targetUrl,
          elapsedSeconds: Math.max(0, Math.floor((Date.now() - challenge.startedAt) / 1000)),
          width: viewport.width,
          height: viewport.height,
          imageDataUrl: "data:image/jpeg;base64," + screenshot.toString("base64")
        });
      } catch {
        return json(res, 200, { active: false });
      }
    }
    if (req.url === "/video-research/supervised-challenge-action" && req.method === "POST") {
      const input = await body(req, 1024);
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          Object.keys(input).some(key => !["action", "x", "y"].includes(key)) || input.action !== "click" ||
          !Number.isFinite(input.x) || !Number.isFinite(input.y) || input.x < 0 || input.x > 1 || input.y < 0 || input.y > 1) {
        throw new Error("Supervised challenge input accepts only a normalized manual click within the displayed browser viewport.");
      }
      const challenge = supervisedVideoChallenge;
      if (!challenge?.active || !challenge.page || challenge.page.isClosed() || parseVideoTarget(challenge.targetUrl)?.platform !== "youtube") {
        return json(res, 409, { error: "No active YouTube verification challenge is waiting for owner input." });
      }
      const viewport = challenge.page.viewportSize?.();
      if (!viewport?.width || !viewport?.height) throw new Error("The supervised browser viewport is unavailable.");
      await challenge.page.mouse.click(Math.min(viewport.width - 1, Math.round(input.x * viewport.width)),
        Math.min(viewport.height - 1, Math.round(input.y * viewport.height)));
      return json(res, 200, { accepted: true, action: "manual_click" });
    }
    if (req.url === "/status" && req.method === "GET") {
      const planner = getProviderConfiguration();
      const groqReady = process.env.ASTRION_GROQ_FREE_TIER_CONFIRMED === "true" && Boolean(process.env.ASTRION_GROQ_API_KEY?.trim());
      const openrouterReady = process.env.ASTRION_OPENROUTER_FREE_TIER_CONFIRMED === "true" && Boolean(process.env.ASTRION_OPENROUTER_API_KEY?.trim());
      const clodReady = process.env.ASTRION_CLOD_FREE_TIER_CONFIRMED === "true" && Boolean(process.env.ASTRION_CLOD_API_KEY?.trim());
      const cloudflareReady = process.env.ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED === "true" && Boolean(process.env.ASTRION_CLOUDFLARE_API_TOKEN?.trim()) && /^[a-f0-9]{32}$/i.test(process.env.ASTRION_CLOUDFLARE_ACCOUNT_ID || "");
      return json(res, 200, { status: stopped ? "stopped" : "ready", browserOpen: !!(page && !page.isClosed()), currentUrl: page && !page.isClosed() ? page.url() : null, profile: REMOTE_MODE ? "persistent-codespace" : "persistent-local", aiPlannerConfigured: planner.configured, aiProvider: planner.provider, aiProviderSupported: planner.supported, aiModel: planner.model, aiCredentialVariable: planner.credentialVariable, coordinator: { ready: groqReady && openrouterReady && clodReady && cloudflareReady, groqReady, openrouterReady, clodReady, cloudflareReady, mode: "groq-planner_then_parallel_openrouter_clod_cloudflare_reviews" } });
    }
    if (req.url === "/coordinator/status" && req.method === "GET") {
      const groqReady = process.env.ASTRION_GROQ_FREE_TIER_CONFIRMED === "true" && Boolean(process.env.ASTRION_GROQ_API_KEY?.trim());
      const openrouterReady = process.env.ASTRION_OPENROUTER_FREE_TIER_CONFIRMED === "true" && Boolean(process.env.ASTRION_OPENROUTER_API_KEY?.trim());
      const clodReady = process.env.ASTRION_CLOD_FREE_TIER_CONFIRMED === "true" && Boolean(process.env.ASTRION_CLOD_API_KEY?.trim());
      const cloudflareReady = process.env.ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED === "true" && Boolean(process.env.ASTRION_CLOUDFLARE_API_TOKEN?.trim()) && /^[a-f0-9]{32}$/i.test(process.env.ASTRION_CLOUDFLARE_ACCOUNT_ID || "");
      return json(res, 200, { ready: groqReady && openrouterReady && clodReady && cloudflareReady, groqReady, openrouterReady, clodReady, cloudflareReady, providers: { planner: "groq/openai-gpt-oss-20b", reviewer: "openrouter/openrouter-free", auditor: "clod/gemma-4-31b-it", finalAuditor: "cloudflare/@cf/zai-org/glm-4.7-flash" }, executionEnabled: false, ownerApprovalRequired: true, clodDailySafetyCap: 10, cloudflareDailySafetyCap: 10 });
    }
    if (req.url === "/coordinator/history" && req.method === "GET") {
      return json(res, 200, { records: await coordinatorStore.list(20) });
    }
    if (req.url === "/coordinator" && req.method === "POST") {
      const now = Date.now();
      while (coordinatorRequests.length && coordinatorRequests[0] < now - 5 * 60_000) coordinatorRequests.shift();
      if (coordinatorRequests.length >= 3) {
        const error = new Error("E.V.O. coordinator limit reached. Wait five minutes before another four-provider run.");
        error.statusCode = 429;
        throw error;
      }
      const input = await body(req);
      if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => key !== "task")) {
        throw new Error("Coordinator request must contain only a task object.");
      }
      coordinatorRequests.push(now);
      const result = await coordinateTask({ task: input.task, store: coordinatorStore });
      return json(res, 200, result);
    }
    if (req.url === "/navigate" && req.method === "POST") {
      const { url } = await body(req), target = validatePublicUrl(url);
      approvals.clear();
      await ensureBrowser();
      await assertPublicResolution(target.hostname);
      await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 30_000 });
      return json(res, 200, { page: await inspect() });
    }
    if (req.url === "/inspect" && req.method === "GET") { await ensureBrowser(); return json(res, 200, { page: await inspect() }); }
    if (req.url === "/research" && req.method === "POST") {
      const input = await body(req);
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          Object.keys(input).some(key => !["query", "targetUrl", "maxPages", "maxTextChars"].includes(key))) {
        throw new Error("Research accepts only query, targetUrl, maxPages and maxTextChars.");
      }
      const now = Date.now();
      while (researchRequests.length && researchRequests[0] < now - 60_000) researchRequests.shift();
      if (researchRequests.length >= 3) {
        const error = new Error("E.V.O. research rate limit reached. Wait one minute before another run.");
        error.statusCode = 429;
        throw error;
      }
      researchRequests.push(now);
      await ensureBrowser();
      const result = await runResearchSession({
        context,
        query: input.query ?? "",
        targetUrl: input.targetUrl ?? "",
        maxPages: input.maxPages ?? 5,
        maxTextChars: input.maxTextChars ?? 8000,
        validateUrl: validatePublicUrl,
        assertPublicResolution,
        blockWebSockets: blockPageWebSockets
      });
      return json(res, 200, result);
    }
    if (req.url === "/video-transcription/status" && req.method === "GET") {
      return json(res, 200, {
        configured: process.env.ASTRION_GROQ_FREE_TIER_CONFIRMED === "true" &&
          typeof process.env.ASTRION_GROQ_API_KEY === "string" && process.env.ASTRION_GROQ_API_KEY.trim().length > 0,
        provider: "groq_free",
        model: "whisper-large-v3-turbo",
        maxChunkSeconds: 60,
        maxVideoSeconds: 900
      });
    }
    if (req.url === "/video-transcription" && req.method === "POST") {
      const input = await body(req, 2_800_000);
      const allowedKeys = ["audioBase64", "mimeType", "videoTitle", "videoUrl", "timeOffsetSeconds", "durationSeconds", "language"];
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          Object.keys(input).some(key => !allowedKeys.includes(key)) ||
          typeof input.audioBase64 !== "string" || input.audioBase64.length > 2_400_000 ||
          typeof input.mimeType !== "string" || input.mimeType.length > 64 ||
          typeof input.timeOffsetSeconds !== "number" || !Number.isFinite(input.timeOffsetSeconds) ||
          input.timeOffsetSeconds < 0 || input.timeOffsetSeconds > 900 ||
          typeof input.durationSeconds !== "number" || !Number.isFinite(input.durationSeconds) ||
          input.durationSeconds < 1 || input.durationSeconds > 60 ||
          (input.videoTitle !== undefined && (typeof input.videoTitle !== "string" || input.videoTitle.length > 160)) ||
          (input.videoUrl !== undefined && (typeof input.videoUrl !== "string" || input.videoUrl.length > 2048)) ||
          (input.language !== undefined && (typeof input.language !== "string" || !/^[a-z]{2}$/i.test(input.language)))) {
        throw new Error("Speech transcription requires one bounded audio chunk (up to 60 seconds), valid MIME type and timestamp offset.");
      }
      if (input.videoUrl) {
        let source;
        try { source = new URL(input.videoUrl); } catch { throw new Error("Video evidence URL is invalid."); }
        if (source.protocol !== "https:" || source.username || source.password) throw new Error("Video evidence URL must be public HTTPS.");
      }
      const now = Date.now();
      while (audioTranscriptionRequests.length && audioTranscriptionRequests[0] < now - 60_000) audioTranscriptionRequests.shift();
      if (audioTranscriptionRequests.length >= 10) {
        const error = new Error("E.V.O. speech transcription is limited to ten chunks per minute.");
        error.statusCode = 429;
        throw error;
      }
      audioTranscriptionRequests.push(now);
      const result = await requestFreeSpeechTranscription({
        audioBase64: input.audioBase64,
        mimeType: input.mimeType,
        videoTitle: input.videoTitle || "",
        videoUrl: input.videoUrl || "",
        timeOffsetSeconds: input.timeOffsetSeconds,
        durationSeconds: input.durationSeconds,
        language: input.language,
        env: process.env
      });
      return json(res, 200, result);
    }
    if (req.url === "/video-research" && req.method === "POST") {
      const input = await body(req, 2_800_000);
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          Object.keys(input).some(key => !["query", "targetUrl", "maxVideos", "watchSeconds", "frameEvidence", "supervisedChallengeWaitSeconds"].includes(key))) {
        throw new Error("Video research accepts query, targetUrl, maxVideos, watchSeconds, bounded frameEvidence and supervisedChallengeWaitSeconds.");
      }
      if (typeof (input.query ?? "") !== "string" || (input.query ?? "").length > 240 ||
          typeof (input.targetUrl ?? "") !== "string" || (input.targetUrl ?? "").length > 2048 ||
          (input.maxVideos !== undefined && (!Number.isInteger(input.maxVideos) || input.maxVideos < 1 || input.maxVideos > 5)) ||
          (input.watchSeconds !== undefined && (!Number.isInteger(input.watchSeconds) || input.watchSeconds < 5 || input.watchSeconds > 600)) ||
          (input.supervisedChallengeWaitSeconds !== undefined && (!Number.isInteger(input.supervisedChallengeWaitSeconds) || input.supervisedChallengeWaitSeconds < 0 || input.supervisedChallengeWaitSeconds > 180))) {
        throw new Error("Video research inputs exceed their safe limits.");
      }
      if (input.frameEvidence !== undefined) {
        if (!Array.isArray(input.frameEvidence) || input.frameEvidence.length < 1 || input.frameEvidence.length > 6) throw new Error("Frame evidence must contain one to six images.");
        let totalFrameChars = 0;
        const frames = input.frameEvidence.map(frame => {
          if (!frame || typeof frame !== "object" || Array.isArray(frame) ||
              Object.keys(frame).some(key => !["videoTitle","videoUrl","timeSeconds","sha256","dataUrl"].includes(key)) ||
              typeof frame.dataUrl !== "string" || frame.dataUrl.length > 600000 ||
              !/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(frame.dataUrl) ||
              !Number.isFinite(frame.timeSeconds) || frame.timeSeconds < 0 || frame.timeSeconds > 86400 ||
              typeof frame.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(frame.sha256) ||
              (frame.videoTitle !== undefined && (typeof frame.videoTitle !== "string" || frame.videoTitle.length > 180)) ||
              (frame.videoUrl !== undefined && (typeof frame.videoUrl !== "string" || frame.videoUrl.length > 2048))) {
            throw new Error("Frame evidence failed validation.");
          }
          totalFrameChars += frame.dataUrl.length;
          const encoded = frame.dataUrl.slice(frame.dataUrl.indexOf(",") + 1);
          const bytes = Buffer.from(encoded, "base64");
          const jpeg = frame.dataUrl.startsWith("data:image/jpeg;") && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
          const png = frame.dataUrl.startsWith("data:image/png;") && bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
          if (bytes.length > 400000 || (!jpeg && !png) || crypto.createHash("sha256").update(bytes).digest("hex") !== frame.sha256.toLowerCase()) throw new Error("Frame evidence image signature, hash or size did not match.");
          return { ...frame };
        });
        if (totalFrameChars > 2400000) throw new Error("Frame evidence exceeds the 2.4 MB limit.");
        const now = Date.now();
        while (frameAnalysisRequests.length && frameAnalysisRequests[0] < now - 60_000) frameAnalysisRequests.shift();
        if (frameAnalysisRequests.length >= 1) {
          const error = new Error("E.V.O. captured-frame analysis is limited to one session per minute.");
          error.statusCode = 429;
          throw error;
        }
        frameAnalysisRequests.push(now);
        const prompt = buildGameplayAnalysisPrompt({
          query: input.query || "Analyze the gameplay shown in the user-consented Android screen captures.",
          videos: [{ url: input.targetUrl || frames[0].videoUrl || "user-consented Android screen capture", title: frames[0].videoTitle || "Captured video frames" }],
          transcripts: []
        });
        const analysis = await requestFreeVisionAnalysis({ prompt, frames, env: process.env });
        return json(res, 200, {
          source: "android_screen_capture",
          accessStatus: "user_captured_frames",
          frameCaptureStatus: "captured",
          frameEvidence: frames.map(frame => ({ timeSeconds: frame.timeSeconds, sha256: frame.sha256, videoTitle: frame.videoTitle || "", videoUrl: frame.videoUrl || "" })),
          analysisStatus: analysis.status,
          analysis: analysis.analysis,
          message: analysis.message || "Captured frames were processed."
        });
      }
      const now = Date.now();
      while (videoResearchRequests.length && videoResearchRequests[0] < now - 60_000) videoResearchRequests.shift();
      if (videoResearchRequests.length >= 1) {
        const error = new Error("E.V.O. video research is limited to one session per minute.");
        error.statusCode = 429;
        throw error;
      }
      videoResearchRequests.push(now);
      await ensureBrowser();
      const result = await runVideoResearchSession({
        context,
        query: input.query ?? "",
        targetUrl: input.targetUrl ?? "",
        maxVideos: input.maxVideos ?? 2,
        watchSeconds: input.watchSeconds ?? 15,
        validateUrl: validatePublicUrl,
        assertPublicResolution,
        blockWebSockets: blockPageWebSockets,
        env: { ...process.env, ASTRION_VIE_SUPERVISED_CHALLENGE_WAIT_SECONDS: String(input.supervisedChallengeWaitSeconds ?? 0) },
        onSupervisedChallenge: challenge => {
          supervisedVideoChallenge = challenge?.active ? challenge : null;
        }
      });
      return json(res, 200, result);
    }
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
      await ensureBrowser();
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
      await ensureBrowser();
      return json(res, 200, await prepare(actionInput));
    }
    if (req.url === "/execute" && req.method === "POST") {
      const { approvalId } = await body(req);
      await ensureBrowser();
      return json(res, 200, await execute(approvalId));
    }
    if (req.url === "/stop" && req.method === "POST") {
      stopped = true; approvals.clear();
      if (context) await context.close();
      context = undefined; page = undefined;
      if (pinnedProxy) await new Promise(resolve => pinnedProxy.close(resolve));
      pinnedProxy = undefined;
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
process.on("SIGINT", async () => {
  if (context) await context.close();
  if (pinnedProxy) await new Promise(resolve => pinnedProxy.close(resolve));
  server.close(() => process.exit(0));
});
process.on("SIGTERM", async () => {
  if (context) await context.close();
  if (pinnedProxy) await new Promise(resolve => pinnedProxy.close(resolve));
  server.close(() => process.exit(0));
});
