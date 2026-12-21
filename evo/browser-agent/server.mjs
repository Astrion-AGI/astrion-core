import http from "node:http";
import { readFile } from "node:fs/promises";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { connectBrowserSession } from "./browser-provider.mjs";
import { validatePublicUrl, assertPublicResolution } from "./network-policy.mjs";
import { validateAction, isBlockedButton, assertApprovalPage } from "./policy.mjs";
import { createPinnedConnectProxy } from "./pinned-proxy.mjs";

const REMOTE_MODE = process.env.ASTRION_BROWSER_REMOTE === "1" || process.env.CODESPACES === "true";
const HOST = REMOTE_MODE ? "0.0.0.0" : "127.0.0.1";
const PORT = Number(process.env.ASTRION_BROWSER_PORT || 41739);
const ORIGINS = new Set(["http://127.0.0.1:41739", "http://localhost:41739"]);
const REMOTE_ORIGIN = process.env.CODESPACE_NAME && process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
  ? `https://${process.env.CODESPACE_NAME}-${PORT}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
  : null;
function isAllowedOrigin(origin) {
  if (!REMOTE_MODE) return ORIGINS.has(origin);
  return !!REMOTE_ORIGIN && origin === REMOTE_ORIGIN;
}
const TOKEN = crypto.randomBytes(32).toString("hex");
const PROFILE = process.env.ASTRION_BROWSER_PROFILE || path.join(os.homedir(), ".astrion", "browser-profile");
const UI_FILE = new URL("./index.html", import.meta.url);
const approvals = new Map();
let context;
let remoteBrowser;
let page;
let pinnedProxy;
let stopped = false;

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
function auth(req) {
  const supplied = Buffer.from(req.headers.authorization || "");
  const expected = Buffer.from("Bearer " + TOKEN);
  const bearer = supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  const cookieHeader = req.headers.cookie || "";
  const cookieValue = cookieHeader.split(";").map(part => part.trim()).find(part => part.startsWith("evo_session="))?.slice("evo_session=".length) || "";
  const cookie = Buffer.from(cookieValue);
  const session = cookie.length === expected.length && crypto.timingSafeEqual(cookie, expected);
  return bearer || session;
}
function pageReady() {
  if (!page || page.isClosed()) throw new Error("Browser is not ready. Restart the E.V.O. browser service.");
  return page;
}
async function ensureBrowser() {
  if (!context) {
  const useBrowserless = !!process.env.ASTRION_BROWSERLESS_TOKEN;
  if (process.env.ASTRION_BROWSER_WS_ENDPOINT) {
    throw new Error("Static remote WebSocket endpoints are disabled; configure the Browserless Session API instead.");
  }
  if (!useBrowserless && !pinnedProxy) {
    pinnedProxy = createPinnedConnectProxy();
    await new Promise((resolve, reject) => {
      pinnedProxy.once("error", reject);
      pinnedProxy.listen(0, "127.0.0.1", resolve);
    });
  }
  const session = await connectBrowserSession(chromium, {
    remoteEndpoint: process.env.ASTRION_BROWSER_WS_ENDPOINT,
    browserlessToken: process.env.ASTRION_BROWSERLESS_TOKEN,
    browserlessApiOrigin: process.env.ASTRION_BROWSERLESS_API_ORIGIN,
    sessionFile: path.join(path.dirname(PROFILE), "browserless-session.json"),
    profile: PROFILE,
    headless: REMOTE_MODE,
    viewport: { width: 1440, height: 900 },
    proxy: useBrowserless ? undefined : { server: `http://127.0.0.1:${pinnedProxy.address().port}`, bypass: "<-loopback>" }
  });
  context = session.context;
  remoteBrowser = session.browser;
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
  page = page && !page.isClosed() ? page : (context.pages()[0] || await context.newPage());
  stopped = false;
  page.on("close", () => { page = undefined; });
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
  } else {
    locator = await locatorFor(p, action.target, "field");
    const meta = await locator.evaluate(el => ({ type: el.getAttribute("type") || "", name: el.getAttribute("name") || "", autocomplete: el.getAttribute("autocomplete") || "" }));
    if (/password|hidden|file|email|tel|number|date|payment|cc-|one-time-code/i.test([meta.type,meta.name,meta.autocomplete].join(" "))) {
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
  const p = pageReady(), a = validateAction(item.action);
  assertApprovalPage(p.url(), item.pageUrl);
  if (a.type === "click") {
    const locator = await locatorFor(p, a.target, "button");
    const meta = await locator.evaluate(el => ({ text: (el.innerText || el.getAttribute("aria-label") || "").trim(), type: el.type || "", href: el.getAttribute("href") || "" }));
    if (isBlockedButton(meta)) throw new Error("The control became blocked after approval. No action was taken.");
    await locator.click();
  } else {
    const locator = await locatorFor(p, a.target, "field");
    const meta = await locator.evaluate(el => ({
      type: el.getAttribute("type") || "",
      name: el.getAttribute("name") || "",
      autocomplete: el.getAttribute("autocomplete") || ""
    }));
    if (/password|hidden|file|email|tel|number|date|payment|cc-|one-time-code/i.test([meta.type, meta.name, meta.autocomplete].join(" "))) {
      throw new Error("The field became sensitive or non-text after approval. No action was taken.");
    }
    if (a.type === "fill") await locator.fill(a.value);
    if (a.type === "select") await locator.selectOption({ label: a.value });
  }
  return { completed: true, action: a, page: await inspect() };
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "Origin");
    res.setHeader("access-control-allow-headers", "authorization,content-type");
    res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
  }
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  if (origin && !isAllowedOrigin(origin)) return json(res, 403, { error: "Origin not allowed." });
  if (req.url === "/health" && req.method === "GET") return json(res, 200, { service: "ASTRION E.V.O. Browser Agent", version: "0.3.1", mode: REMOTE_MODE ? "codespaces" : "local", status: "online", authenticated: false });
  if ((req.url === "/ui" || req.url === "/") && req.method === "GET") {
    const html = await readFile(UI_FILE);
    const cookie = `evo_session=${TOKEN}; Path=/; HttpOnly; SameSite=Strict${REMOTE_MODE ? "; Secure" : ""}`;
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "set-cookie": cookie });
    return res.end(html);
  }
  if (!auth(req)) return json(res, 401, { error: "Unauthorized. Enter the local access token shown in the agent terminal." });
  try {
    if (req.url === "/status" && req.method === "GET") return json(res, 200, { status: stopped ? "stopped" : "ready", browserOpen: !!(page && !page.isClosed()), currentUrl: page && !page.isClosed() ? page.url() : null, profile: remoteBrowser ? "managed-remote-provider" : (REMOTE_MODE ? "persistent-codespace" : "persistent-local"), provider: remoteBrowser ? "browserless-session" : "local" });
    if (req.url === "/navigate" && req.method === "POST") {
      const { url } = await body(req), target = validatePublicUrl(url);
      approvals.clear();
      await ensureBrowser();
      await assertPublicResolution(target.hostname);
      await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 30_000 });
      return json(res, 200, { page: await inspect() });
    }
    if (req.url === "/inspect" && req.method === "GET") return json(res, 200, { page: await inspect() });
    if (req.url === "/prepare" && req.method === "POST") return json(res, 200, await prepare(await body(req)));
    if (req.url === "/execute" && req.method === "POST") {
      const { approvalId } = await body(req);
      return json(res, 200, await execute(approvalId));
    }
    if (req.url === "/stop" && req.method === "POST") {
      stopped = true; approvals.clear();
      if (remoteBrowser) await remoteBrowser.close();
      else if (context) await context.close();
      remoteBrowser = undefined; context = undefined; page = undefined;
      if (pinnedProxy) await new Promise(resolve => pinnedProxy.close(resolve));
      pinnedProxy = undefined;
      return json(res, 200, { stopped: true });
    }
    return json(res, 404, { error: "Unknown endpoint." });
  } catch (error) {
    return json(res, 400, { error: String(error?.message || error).slice(0,500) });
  }
});

server.listen(PORT, HOST, async () => {
  console.log("\\nASTRION E.V.O. — BROWSER AGENT");
  console.log("Mode: " + (REMOTE_MODE ? "GitHub Codespaces (headless, private forwarded port)" : "local desktop"));
  console.log("Dashboard: " + (REMOTE_ORIGIN || ("http://127.0.0.1:" + PORT)) + "/ui");
  console.log("Local API: http://" + HOST + ":" + PORT);
  console.log("Access token (keep private; paste into the dashboard): " + TOKEN);
  console.log("Persistent browser profile: " + PROFILE);
  console.log("No browser opens until you start a navigation task.");
});
process.on("SIGINT", async () => {
  if (remoteBrowser) await remoteBrowser.close();
  else if (context) await context.close();
  if (pinnedProxy) await new Promise(resolve => pinnedProxy.close(resolve));
  server.close(() => process.exit(0));
});
process.on("SIGTERM", async () => {
  if (remoteBrowser) await remoteBrowser.close();
  else if (context) await context.close();
  if (pinnedProxy) await new Promise(resolve => pinnedProxy.close(resolve));
  server.close(() => process.exit(0));
});
