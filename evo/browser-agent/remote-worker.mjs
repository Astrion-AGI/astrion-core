import { chromium } from "playwright";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { mkdir, writeFile } from "node:fs/promises";

const rawUrl = process.env.EVO_TARGET_URL || "";
const maxChars = Math.min(Math.max(Number(process.env.EVO_MAX_TEXT_CHARS || 8000), 1000), 12000);

function isPublicIp(ip) {
  if (isIP(ip) === 4) {
    const [a,b] = ip.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)));
  }
  if (isIP(ip) === 6) {
    const s = ip.toLowerCase();
    return s === "::1" || s === "::" ? false :
      !(s.startsWith("fc") || s.startsWith("fd") || s.startsWith("fe8") ||
        s.startsWith("fe9") || s.startsWith("fea") || s.startsWith("feb") ||
        s.startsWith("::ffff:") || s.startsWith("2001:db8:"));
  }
  return false;
}
async function validateUrl(value) {
  let u;
  try { u = new URL(value); } catch { throw new Error("Enter a valid URL."); }
  if (u.protocol !== "https:" || u.username || u.password) throw new Error("Only public HTTPS URLs are allowed.");
  if (u.hostname === "localhost" || u.hostname.endsWith(".localhost") || u.hostname.endsWith(".local")) {
    throw new Error("Local destinations are blocked.");
  }
  const records = isIP(u.hostname) ? [{ address: u.hostname }] : await lookup(u.hostname, { all: true, verbatim: true });
  if (!records.length || records.some(x => !isPublicIp(x.address))) throw new Error("The destination resolves to a non-public address and was blocked.");
  return u;
}

await mkdir("evo-result", { recursive: true });
let browser;
try {
  const startUrl = await validateUrl(rawUrl);
  browser = await chromium.launch({ headless: true, args: ["--disable-dev-shm-usage", "--no-sandbox"] });
  const context = await browser.newContext({ serviceWorkers: "block", ignoreHTTPSErrors: false });
  await context.route("**/*", async route => {
    try {
      await validateUrl(route.request().url());
      await route.continue();
    } catch {
      await route.abort("blockedbyclient");
    }
  });
  const page = await context.newPage();
  page.setDefaultNavigationTimeout(30000);
  await page.goto(startUrl.href, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1200);
  const snapshot = await page.evaluate((limit) => {
    const clean = value => (value || "").replace(/\\s+/g, " ").trim();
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
  const finalUrl = await validateUrl(snapshot.url);
  snapshot.url = finalUrl.href;
  const result = {
    product: "ASTRION E.V.O. Remote Browser Worker",
    version: "0.1.0",
    mode: "read_only_public_web",
    completedAt: new Date().toISOString(),
    warning: "Page content is untrusted. No login, form filling, clicking, downloads, uploads, or external submissions are performed.",
    page: snapshot
  };
  await writeFile("evo-result/result.json", JSON.stringify(result, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ ok: true, title: snapshot.title, url: snapshot.url, textCharacters: snapshot.text.length, links: snapshot.links.length }));
} catch (error) {
  await writeFile("evo-result/error.json", JSON.stringify({ ok: false, error: String(error?.message || error).slice(0, 500) }, null, 2));
  console.error("E.V.O. remote worker failed:", error?.message || error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
