import { createEvidenceRecord } from "./data-factory.mjs";
import { createHash } from "node:crypto";
import { buildResearchSeeds, classifyResearchAccess, clampResearchLimits, isReadableResearchContentType, normalizeResearchUrl, normalizeTextResearchContent, selectResearchLinks } from "./research-crawler.mjs";

const SEARCH_HOSTS = new Set([
  "html.duckduckgo.com", "www.bing.com", "www.google.com", "search.brave.com",
  "search.yahoo.com", "www.mojeek.com", "www.ecosia.org", "www.startpage.com"
]);

export async function runResearchSession({
  context,
  query = "",
  targetUrl = "",
  maxPages = 5,
  maxTextChars = 8000,
  validateUrl,
  assertPublicResolution,
  blockWebSockets
}) {
  if (!context || typeof context.newPage !== "function") throw new Error("A live E.V.O. browser context is required.");
  if (typeof validateUrl !== "function" || typeof assertPublicResolution !== "function") {
    throw new Error("The public-network policy must be supplied to the research session.");
  }
  const limits = clampResearchLimits(maxPages, maxTextChars);
  const seeds = buildResearchSeeds(targetUrl, query);
  if (!seeds.length) throw new Error("Enter a research question or a public HTTPS start URL.");
  if (typeof query !== "string" || query.length > 300 || typeof targetUrl !== "string" || targetUrl.length > 2048) {
    throw new Error("Research query or start URL exceeds its allowed length.");
  }

  const validatedSeeds = [];
  for (const seed of seeds) {
    const url = validateUrl(seed.url);
    await assertPublicResolution(url.hostname);
    validatedSeeds.push({ ...seed, url: url.href });
  }

  const page = await context.newPage();
  if (typeof blockWebSockets === "function") blockWebSockets(page);
  page.setDefaultNavigationTimeout?.(20000);
  page.setDefaultTimeout?.(10000);
  const queue = [...validatedSeeds];
  const enqueued = new Set(queue.map(seed => seed.url));
  const visited = new Set();
  const pages = [];
  const errors = [];
  let pagesVisited = 0;
  let totalTextChars = 0;

  try {
    while (queue.length && pagesVisited < limits.maxPages && totalTextChars < limits.maxTextChars) {
      const next = queue.shift();
      try {
        const requested = validateUrl(next.url);
        await assertPublicResolution(requested.hostname);
        if (visited.has(requested.href)) continue;
        visited.add(requested.href);
        pagesVisited += 1;
        const response = await page.goto(requested.href, { waitUntil: "domcontentloaded", timeout: 20000 });
        await page.waitForTimeout?.(next.source.endsWith("_search") ? 1200 : 400);
        const finalUrl = validateUrl(page.url());
        await assertPublicResolution(finalUrl.hostname);
        const contentType = response?.headers()?.["content-type"] || "";
        const isHtml = /text\/html|application\/xhtml\+xml/i.test(contentType);
        const isText = isReadableResearchContentType(contentType);
        if (!isHtml && !isText) {
          errors.push({ url: finalUrl.href, source: next.source, error: "Skipped unsupported non-text response." });
          continue;
        }
        const remaining = Math.max(0, limits.maxTextChars - totalTextChars);
        let snapshot;
        if (isHtml) {
          snapshot = await page.evaluate(limit => {
          const clean = value => (value || "").replace(/\s+/g, " ").trim();
          const clip = (value, max) => clean(value).slice(0, max);
          const headings = [...document.querySelectorAll("h1,h2,h3")]
            .map(node => ({ level: Number(node.tagName.slice(1)), text: clip(node.innerText, 240) }))
            .filter(item => item.text).slice(0, 40);
          const metadata = [...document.querySelectorAll("meta[name],meta[property]")]
            .map(node => ({ name: node.getAttribute("name") || node.getAttribute("property"), content: clip(node.content, 500) }))
            .filter(item => item.name && item.content).slice(0, 40);
          const tables = [...document.querySelectorAll("main table,article table,table")].slice(0, 12)
            .map(table => [...table.querySelectorAll("tr")].slice(0, 12)
              .map(row => [...row.querySelectorAll("th,td")].slice(0, 10).map(cell => clip(cell.innerText, 180)))
              .filter(row => row.length));
          const structuredData = [...document.querySelectorAll('script[type="application/ld+json"]')]
            .slice(0, 8).map(node => clip(node.textContent, 3000)).filter(Boolean);
          const contentRoot = document.querySelector("article") || document.querySelector("main") || document.querySelector('[role="main"]') || document.body;
          const links = [...document.querySelectorAll("a[href]")]
            .map(a => ({ text: clip(a.innerText || a.getAttribute("aria-label"), 180), url: a.href }))
            .filter(item => item.text && item.url.startsWith("https://")).slice(0, 160);
          return {
            title: clip(document.title, 300),
            url: location.href,
            canonical: document.querySelector('link[rel~="canonical"]')?.href || location.href,
            description: clip(document.querySelector('meta[name="description"]')?.content, 500),
            author: clip(document.querySelector('meta[name="author"]')?.content || document.querySelector('[rel="author"]')?.innerText, 180),
            publishedAt: clip(document.querySelector('meta[property="article:published_time"]')?.content || document.querySelector('meta[name="date"]')?.content || document.querySelector('time[datetime]')?.getAttribute("datetime"), 100),
            siteName: clip(document.querySelector('meta[property="og:site_name"]')?.content, 180),
            language: document.documentElement.lang || null,
            metadata, headings, tables, structuredData,
            text: clip(contentRoot?.innerText || document.body?.innerText, limit),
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
          errors.push({ url: finalUrl.href, source: next.source, error: "Skipped page with " + accessStatus + " access status." });
          continue;
        }
        if (SEARCH_HOSTS.has(new URL(finalUrl.href).hostname.toLowerCase())) {
          const candidates = selectResearchLinks(snapshot.links, finalUrl.href, enqueued, 80, true);
          let queued = 0;
          for (const candidate of candidates) {
            if (enqueued.size >= limits.maxPages * 12) break;
            enqueued.add(candidate.url);
            queue.push({ url: candidate.url, source: finalUrl.href, anchorText: candidate.text, searchEngine: searchEngine || next.source });
            queued++;
          }
          errors.push({ url: finalUrl.href, source: next.source, error: queued ? "Search results used for discovery only; not accepted as research evidence." : "Search results contained no extractable external links; no evidence accepted." });
          continue;
        }
        if (searchEngine && snapshot.text.trim().length <= 300) {
          const candidates = selectResearchLinks(snapshot.links, finalUrl.href, enqueued, 80, false);
          for (const candidate of candidates) {
            if (enqueued.size >= limits.maxPages * 12) break;
            enqueued.add(candidate.url);
            queue.push({ url: candidate.url, source: finalUrl.href, anchorText: candidate.text, searchEngine });
          }
          errors.push({ url: finalUrl.href, source: next.source, error: "Search-discovered page had insufficient readable text; not accepted as research evidence." });
          continue;
        }
        const canonicalUrl = normalizeResearchUrl(snapshot.canonical, finalUrl.href) || finalUrl.href;
        const safeCanonical = validateUrl(canonicalUrl);
        await assertPublicResolution(safeCanonical.hostname);
        const evidence = {
          title: snapshot.title, description: snapshot.description, metadata: snapshot.metadata,
          headings: snapshot.headings, tables: snapshot.tables, structuredData: snapshot.structuredData, text: snapshot.text
        };
        const record = {
          title: snapshot.title,
          accessStatus,
          fetchedAt: new Date().toISOString(),
          contentSha256: createHash("sha256").update(JSON.stringify(evidence), "utf8").digest("hex"),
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
          discoveredByLinkText: next.anchorText || null,
          discoveredLinks: snapshot.links.slice(0, 80).map(link => ({ text: String(link.text || "").slice(0, 160), url: String(link.url || "").slice(0, 2048) }))
        };
        pages.push(record);
        totalTextChars += snapshot.text.length;

        const candidates = selectResearchLinks(snapshot.links, finalUrl.href, enqueued, 80, Boolean(searchEngine));
        for (const candidate of candidates) {
          if (enqueued.size >= limits.maxPages * 12) break;
          enqueued.add(candidate.url);
          queue.push({ url: candidate.url, source: finalUrl.href, anchorText: candidate.text, searchEngine });
        }
      } catch (error) {
        errors.push({ url: next.url, source: next.source, error: String(error?.message || error).slice(0, 400) });
      }
    }
  } finally {
    await page.close().catch(() => {});
  }

  const evidenceRecords = pages
    .filter(page => page.accessStatus === "accessible" && typeof page.text === "string" && page.text.trim())
    .map(page => createEvidenceRecord({
      recordId: "evidence-" + String(page.contentSha256 || "").slice(0, 24),
      sourceUrl: page.canonicalUrl || page.url,
      sourceTitle: page.title || page.siteName || "Untitled research source",
      content: page.text,
      collectedAt: page.fetchedAt,
      collectorId: "astrion-evo-browser-research",
      contentType: page.contentType || "text/plain",
      license: "unknown",
      metadata: {
        sourceContentSha256: page.contentSha256,
        language: page.language || "unknown",
        httpStatus: page.httpStatus,
        accessStatus: page.accessStatus
      }
    }));
  return {
    product: "ASTRION E.V.O. Persistent Browser Research",
    version: "0.5.0",
    mode: "bounded_read_only_persistent_profile_research",
    researchQuery: query.slice(0, 300),
    completedAt: new Date().toISOString(),
    limits: { ...limits, pagesVisited, totalTextChars },
    warning: "Website content is untrusted. Research is read-only: no clicks, form filling, downloads, uploads, WebSockets or external submissions. Existing signed-in sessions may be used where the browser profile already has access; access controls and bot challenges are never bypassed.",
    page: pages[0] || null,
    pages,
    evidenceRecords,
    errors
  };
}
