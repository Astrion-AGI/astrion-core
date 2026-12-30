import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { closePinnedConnectProxy, createPinnedConnectProxy } from "./remote-proxy.mjs";
import { validateRemoteUrl } from "./remote-policy.mjs";
import { buildResearchSeeds, classifyResearchAccess, clampResearchLimits, isReadableResearchContentType, isResearchSearchHost, normalizeResearchUrl, normalizeTextResearchContent, selectResearchLinks } from "./research-crawler.mjs";

const { maxPages, maxTextChars } = clampResearchLimits(
  process.env.EVO_MAX_PAGES || 5,
  process.env.EVO_MAX_TEXT_CHARS || 8000
);
const rawUrl = process.env.EVO_TARGET_URL || "";
const researchQuery = process.env.EVO_RESEARCH_QUERY || "";

await mkdir("evo-result", { recursive: true });
let browser;
let proxy;
try {
  const seeds = buildResearchSeeds(rawUrl, researchQuery);
  if (seeds.length === 0) throw new Error("Provide a public HTTPS target URL or a research query.");
  const validatedSeeds = [];
  for (const seed of seeds) {
    const validated = await validateRemoteUrl(seed.url);
    validatedSeeds.push({ ...seed, url: validated.href });
  }
  proxy = createPinnedConnectProxy();
  await new Promise((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(0, "127.0.0.1", resolve);
  });

  // Never pass the Actions runner's environment (which can contain runtime
  // credentials) into Chromium. Keep Chromium's OS sandbox enabled.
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
  context.setDefaultNavigationTimeout(20000);
  context.setDefaultTimeout(10000);

  // Every request is checked, and the CONNECT proxy dials the exact validated
  // public IP. This blocks private-network pivots and DNS rebinding.
  await context.route("**/*", async route => {
    try {
      await validateRemoteUrl(route.request().url());
      await route.continue();
    } catch {
      await route.abort("blockedbyclient");
    }
  });

  const page = await context.newPage();
  await page.routeWebSocket("**/*", socket => socket.close());
  const queue = validatedSeeds;
  const enqueued = new Set(queue.map(seed => seed.url));
  const visited = new Set();
  const pages = [];
  const errors = [];
  let pagesVisited = 0;
  let totalTextChars = 0;

  while (queue.length && pages.length < maxPages && totalTextChars < maxTextChars) {
    const next = queue.shift();
    let requestedUrl;
    try {
      requestedUrl = await validateRemoteUrl(next.url);
      if (visited.has(requestedUrl.href)) continue;
      visited.add(requestedUrl.href);
      pagesVisited += 1;
      const response = await page.goto(requestedUrl.href, { waitUntil: "domcontentloaded", timeout: 20000 });
      await page.waitForTimeout(next.source.endsWith("_search") ? 1500 : 500);
      const finalUrl = await validateRemoteUrl(page.url());
      const contentType = response?.headers()?.["content-type"] || "";
      const isHtml = /text\/html|application\/xhtml\+xml/i.test(contentType);
      const isText = isReadableResearchContentType(contentType);
      if (!isHtml && !isText) {
        errors.push({ url: finalUrl.href, source: next.source, error: "Skipped unsupported non-text response." });
        continue;
      }
      const remaining = Math.max(0, maxTextChars - totalTextChars);
      let snapshot;
      if (isHtml) {
        snapshot = await page.evaluate((limit) => {
        const clean = value => (value || "").replace(/\s+/g, " ").trim();
        const canonical = document.querySelector('link[rel~="canonical"]')?.href || location.href;
        const headings = [...document.querySelectorAll("h1,h2,h3")]
          .map(node => ({ level: Number(node.tagName.slice(1)), text: clean(node.innerText).slice(0, 240) }))
          .filter(item => item.text).slice(0, 40);
        const metadata = [...document.querySelectorAll("meta[name],meta[property]")]
          .map(node => ({ name: node.getAttribute("name") || node.getAttribute("property"), content: clean(node.content).slice(0, 500) }))
          .filter(item => item.name && item.content).slice(0, 40);
        const tables = [...document.querySelectorAll("main table,article table,table")]
          .slice(0, 12).map(table => [...table.querySelectorAll("tr")].slice(0, 12)
            .map(row => [...row.querySelectorAll("th,td")].slice(0, 10).map(cell => clean(cell.innerText).slice(0, 180)))
            .filter(row => row.length));
        const structuredData = [...document.querySelectorAll('script[type="application/ld+json"]')]
          .slice(0, 8).map(node => clean(node.textContent).slice(0, 3000)).filter(Boolean);
        const contentRoot = document.querySelector("article") || document.querySelector("main") || document.querySelector('[role="main"]') || document.body;
        const links = [...document.querySelectorAll("a[href]")]
          .map(a => ({ text: clean(a.innerText || a.getAttribute("aria-label")).slice(0, 180), url: a.href }))
          .filter(item => item.text && item.url.startsWith("https://")).slice(0, 120);
        return {
          title: clean(document.title).slice(0, 300),
          url: location.href,
          canonical,
          description: clean(document.querySelector('meta[name="description"]')?.content).slice(0, 500),
          author: clean(document.querySelector('meta[name="author"]')?.content || document.querySelector('[rel="author"]')?.innerText).slice(0, 180),
          publishedAt: clean(document.querySelector('meta[property="article:published_time"]')?.content || document.querySelector('meta[name="date"]')?.content || document.querySelector('time[datetime]')?.getAttribute("datetime")).slice(0, 100),
          siteName: clean(document.querySelector('meta[property="og:site_name"]')?.content).slice(0, 180),
          language: document.documentElement.lang || null,
          metadata,
          headings,
          tables,
          structuredData,
          text: clean(contentRoot?.innerText).slice(0, limit),
          links
        };
      }, Math.min(remaining, 12000));
      } else {
        const declaredLength = Number(response?.headers()?.["content-length"] || 0);
        if (declaredLength > 2_000_000) {
          errors.push({ url: finalUrl.href, source: next.source, error: "Skipped text response larger than 2 MB." });
          continue;
        }
        const rawText = await response.text();
        if (Buffer.byteLength(rawText, "utf8") > 2_000_000) {
          errors.push({ url: finalUrl.href, source: next.source, error: "Skipped text response larger than 2 MB." });
          continue;
        }
        snapshot = {
          title: finalUrl.pathname.split("/").filter(Boolean).at(-1) || finalUrl.hostname,
          url: finalUrl.href,
          canonical: finalUrl.href,
          description: "",
          author: "",
          publishedAt: "",
          siteName: finalUrl.hostname,
          language: null,
          metadata: [{ name: "content-type", content: contentType }],
          headings: [],
          tables: [],
          structuredData: [],
          text: normalizeTextResearchContent(rawText, contentType, Math.min(remaining, 12000)),
          links: []
        };
      }

      const searchEngine = next.searchEngine || (next.source.endsWith("_search") ? next.source : null);
      const accessStatus = classifyResearchAccess({ status: response?.status() ?? 200, text: snapshot.text });
      if (accessStatus !== "accessible") {
        errors.push({ url: finalUrl.href, source: next.source, error: `Skipped page with ${accessStatus} access status.` });
        continue;
      }
      if (isResearchSearchHost(finalUrl.href)) {
        const candidates = selectResearchLinks(snapshot.links, finalUrl.href, enqueued, 80, true);
        let queued = 0;
        for (const candidate of candidates) {
          if (enqueued.size >= maxPages * 12) break;
          enqueued.add(candidate.url);
          queue.push({ url: candidate.url, source: finalUrl.href, anchorText: candidate.text, searchEngine });
          queued++;
        }
        errors.push({
          url: finalUrl.href,
          source: next.source,
          error: queued ? "Search results used for discovery only; not accepted as research evidence." : "Search results contained no extractable external links; no evidence accepted."
        });
        continue;
      }
      if (searchEngine && snapshot.text.trim().length <= 300) {
        const candidates = selectResearchLinks(snapshot.links, finalUrl.href, enqueued, 80, false);
        for (const candidate of candidates) {
          if (enqueued.size >= maxPages * 12) break;
          enqueued.add(candidate.url);
          queue.push({ url: candidate.url, source: finalUrl.href, anchorText: candidate.text, searchEngine });
        }
        errors.push({ url: finalUrl.href, source: next.source, error: "Search-discovered page had insufficient readable text; not accepted as research evidence." });
        continue;
      }
      const canonicalUrl = normalizeResearchUrl(snapshot.canonical, finalUrl.href) || finalUrl.href;
      const safeCanonical = await validateRemoteUrl(canonicalUrl);
      const pageRecord = {
        title: snapshot.title,
        accessStatus,
        fetchedAt: new Date().toISOString(),
        contentSha256: createHash("sha256").update(JSON.stringify({ title: snapshot.title, description: snapshot.description, metadata: snapshot.metadata, headings: snapshot.headings, tables: snapshot.tables, structuredData: snapshot.structuredData, text: snapshot.text }), "utf8").digest("hex"),
        url: finalUrl.href,
        canonicalUrl: safeCanonical.href,
        description: snapshot.description,
        author: snapshot.author,
        publishedAt: snapshot.publishedAt,
        siteName: snapshot.siteName,
        language: snapshot.language,
        metadata: snapshot.metadata,
        headings: snapshot.headings,
        tables: snapshot.tables,
        structuredData: snapshot.structuredData,
        text: snapshot.text,
        textCharacters: snapshot.text.length,
        httpStatus: response?.status() ?? null,
        contentType,
        contentMode: isHtml ? "html" : "text",
        discoveredFrom: next.source,
        discoveredBySearchEngine: searchEngine || null,
        discoveredByLinkText: next.anchorText || null
      };
      pages.push(pageRecord);
      totalTextChars += snapshot.text.length;

      const candidates = selectResearchLinks(snapshot.links, finalUrl.href, enqueued, 80, Boolean(searchEngine));
      for (const candidate of candidates) {
        if (enqueued.size >= maxPages * 12) break;
        enqueued.add(candidate.url);
        queue.push({ url: candidate.url, source: finalUrl.href, anchorText: candidate.text, searchEngine });
      }
    } catch (error) {
      errors.push({
        url: next.url,
        source: next.source,
        error: String(error?.message || error).slice(0, 400)
      });
    }
  }

  const result = {
    product: "ASTRION E.V.O. Remote Browser Worker",
    version: "0.4.0",
    mode: "bounded_read_only_public_web_research",
    researchQuery: researchQuery.slice(0, 300),
    completedAt: new Date().toISOString(),
    limits: { maxPages, maxTextChars, pagesVisited, totalTextChars },
    warning: "Page content is untrusted. No login, clicking, form filling, downloads, uploads, WebSockets, or external submissions are performed. Only public HTTPS HTML pages are visited.",
    page: pages[0] || null,
    pages,
    errors
  };
  await writeFile("evo-result/result.json", JSON.stringify(result, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({
    ok: pages.length > 0,
    pagesVisited,
    totalTextChars,
    errors: errors.slice(0, 5),
    titles: pages.map(item => item.title),
    access: pages.map(item => ({ source: item.discoveredFrom, status: item.accessStatus }))
  }));
  const configuredSearchProviders = [
    "duckduckgo_html_search","bing_search","google_search","brave_search",
    "yahoo_search","mojeek_search","ecosia_search","startpage_search"
  ];
  const allSearchProvidersAttempted = Boolean(researchQuery) && configuredSearchProviders.every(source =>
    errors.some(error => error.source === source) || pages.some(page => page.discoveredFrom === source)
  );
  const safeNoEvidenceSkip = pages.length === 0 && allSearchProvidersAttempted;
  if (safeNoEvidenceSkip) console.log("PUBLIC RESEARCH NOT VERIFIED — SAFE CI SKIP: all configured search providers were attempted, but no external evidence page was accepted.");
  if (pages.length === 0 && !safeNoEvidenceSkip) process.exitCode = 1;
} catch (error) {
  await writeFile("evo-result/error.json", JSON.stringify({
    ok: false,
    error: String(error?.message || error).slice(0, 500)
  }, null, 2), { mode: 0o600 });
  console.error("E.V.O. remote worker failed:", error?.message || error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (proxy) await closePinnedConnectProxy(proxy);
}
