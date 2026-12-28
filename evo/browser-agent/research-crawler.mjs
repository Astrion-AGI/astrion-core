const TRACKING_PARAMETERS = /^(utm_[a-z0-9_]+|fbclid|gclid|mc_cid|mc_eid|ref_src)$/i;
const NON_HTML_SUFFIXES = /\.(?:png|jpe?g|gif|webp|svg|ico|mp[34]|zip|gz|7z|exe|dmg|apk|woff2?|ttf|otf)$/i;

export function normalizeResearchUrl(raw, baseUrl) {
  let url;
  try {
    url = baseUrl ? new URL(raw, baseUrl) : new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
  if (!url.hostname || url.hostname === "localhost" || url.hostname.endsWith(".localhost") || url.hostname.endsWith(".local")) return null;
  if (NON_HTML_SUFFIXES.test(url.pathname)) return null;
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAMETERS.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}

export function selectResearchLinks(links, currentUrl, visited = new Set(), limit = 30, preferExternal = false) {
  const current = new URL(currentUrl);
  const candidates = [];
  const seen = new Set(visited);
  for (const link of Array.isArray(links) ? links : []) {
    const href = normalizeResearchUrl(link?.url || link?.href || "", currentUrl);
    const label = String(link?.text || link?.label || "").replace(/\s+/g, " ").trim().slice(0, 180);
    if (!href || !label || seen.has(href)) continue;
    seen.add(href);
    const target = new URL(href);
    const sameOrigin = target.origin === current.origin;
    const redirectPath = /^\/(?:l|url|sp\/click|RU)(?:\/|$)/i.test(target.pathname) || ["uddg", "url", "RU", "u"].some(key => target.searchParams.has(key));
    if (preferExternal && sameOrigin && !redirectPath) continue;
    const usefulLabel = /about|research|documentation|docs|guide|reference|benchmark|paper|specification|release|changelog|architecture|security|performance|vehicle|physics|license|source|project|repository|features|api/i.test(label);
    const originScore = preferExternal ? (sameOrigin ? 50 : 100) : (sameOrigin ? 100 : 0);
    const score = originScore + (usefulLabel ? 30 : 0) + Math.min(label.length, 80) / 80;
    candidates.push({ url: href, text: label, score, sameOrigin });
  }
  candidates.sort((a, b) => b.score - a.score || a.url.localeCompare(b.url));
  return candidates.slice(0, Math.max(0, Math.min(100, limit))).map(({ url, text, sameOrigin }) => ({ url, text, sameOrigin }));
}

export function clampResearchLimits(maxPages, maxTextChars) {
  const pages = Number.isFinite(Number(maxPages)) ? Math.trunc(Number(maxPages)) : 5;
  const chars = Number.isFinite(Number(maxTextChars)) ? Math.trunc(Number(maxTextChars)) : 8000;
  return {
    maxPages: Math.min(Math.max(pages, 1), 12),
    maxTextChars: Math.min(Math.max(chars, 1000), 12000)
  };
}

export function buildResearchSeeds(targetUrl, researchQuery) {
  const seeds = [];
  const query = String(researchQuery || "").trim().slice(0, 300);
  const target = String(targetUrl || "").trim();
  if (query) {
    const duckDuckGoUrl = new URL("https://html.duckduckgo.com/html/");
    duckDuckGoUrl.searchParams.set("q", query);
    seeds.push({ url: duckDuckGoUrl.href, source: "duckduckgo_html_search", query });
    const bingUrl = new URL("https://www.bing.com/search");
    bingUrl.searchParams.set("q", query);
    seeds.push({ url: bingUrl.href, source: "bing_search", query });
    const googleUrl = new URL("https://www.google.com/search");
    googleUrl.searchParams.set("q", query);
    seeds.push({ url: googleUrl.href, source: "google_search", query });
    const braveUrl = new URL("https://search.brave.com/search");
    braveUrl.searchParams.set("q", query);
    seeds.push({ url: braveUrl.href, source: "brave_search", query });
    const yahooUrl = new URL("https://search.yahoo.com/search");
    yahooUrl.searchParams.set("p", query);
    seeds.push({ url: yahooUrl.href, source: "yahoo_search", query });
    const mojeekUrl = new URL("https://www.mojeek.com/search");
    mojeekUrl.searchParams.set("q", query);
    seeds.push({ url: mojeekUrl.href, source: "mojeek_search", query });
    const ecosiaUrl = new URL("https://www.ecosia.org/search");
    ecosiaUrl.searchParams.set("q", query);
    seeds.push({ url: ecosiaUrl.href, source: "ecosia_search", query });
    const startpageUrl = new URL("https://www.startpage.com/sp/search");
    startpageUrl.searchParams.set("query", query);
    seeds.push({ url: startpageUrl.href, source: "startpage_search", query });
  }
  if (target) seeds.push({ url: target, source: "user_supplied_start_url" });
  return seeds;
}
