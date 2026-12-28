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

export function normalizeSearchResultUrl(raw, baseUrl) {
  const normalized = normalizeResearchUrl(raw, baseUrl);
  if (!normalized) return null;
  const url = new URL(normalized);
  const host = url.hostname.toLowerCase();
  let target = null;
  if (host.endsWith("duckduckgo.com") && url.pathname.startsWith("/l")) {
    target = url.searchParams.get("uddg");
  } else if (host === "www.bing.com" && url.pathname === "/ck/a") {
    const token = url.searchParams.get("u") || "";
    if (token.startsWith("a1")) {
      try { target = Buffer.from(token.slice(2), "base64url").toString("utf8"); } catch {}
    }
  } else if (host === "www.google.com" && url.pathname === "/url") {
    target = url.searchParams.get("q") || url.searchParams.get("url");
  } else if (host === "www.startpage.com" && /click/i.test(url.pathname)) {
    target = url.searchParams.get("url") || url.searchParams.get("u");
  } else if (host.endsWith("search.yahoo.com")) {
    target = url.searchParams.get("RU");
  }
  return target ? normalizeResearchUrl(target) : normalized;
}

export function selectResearchLinks(links, currentUrl, visited = new Set(), limit = 30, preferExternal = false) {
  const current = new URL(currentUrl);
  const candidates = [];
  const seen = new Set(visited);
  for (const link of Array.isArray(links) ? links : []) {
    const href = preferExternal ? normalizeSearchResultUrl(link?.url || link?.href || "", currentUrl) : normalizeResearchUrl(link?.url || link?.href || "", currentUrl);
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

export function isReadableResearchContentType(contentType) {
  return /text\/(?:plain|csv|markdown|xml|javascript)|application\/(?:json|ld\+json|xml|rss\+xml|atom\+xml|yaml|x-yaml|javascript)/i.test(String(contentType || ""));
}

export function normalizeTextResearchContent(raw, contentType, limit) {
  let text = String(raw || "").replace(/^\uFEFF/, "");
  if (/json/i.test(String(contentType || ""))) {
    try { text = JSON.stringify(JSON.parse(text), null, 2); } catch {}
  }
  return text.slice(0, Math.max(0, Number(limit) || 0));
}

export function classifyResearchAccess({ status = 200, text = "" } = {}) {
  const code = Number(status);
  if ([401, 403, 407, 429].includes(code) ||
      /unusual traffic|verif(?:y|ying) (that )?you(?:'| a)re (?:human|not a bot)|confirm (that )?you(?:'| a)re not a robot|captcha|automated requests|automated queries|robot check|bot detection|security challenge|access denied|access temporarily suspended|if this persists,? please email us|too many requests|rate limit|403\s*-\s*forbidden/i.test(String(text).slice(0, 2400))) {
    return "challenge";
  }
  if (Number.isFinite(code) && code >= 500) return "unavailable";
  return "accessible";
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
    const youtubeUrl = new URL("https://www.youtube.com/results");
    youtubeUrl.searchParams.set("search_query", query);
    seeds.push({ url: youtubeUrl.href, source: "youtube_video_search", query });
    const twitchUrl = new URL("https://www.twitch.tv/search");
    twitchUrl.searchParams.set("term", query);
    seeds.push({ url: twitchUrl.href, source: "twitch_channel_search", query });
  }
  if (target) seeds.push({ url: target, source: "user_supplied_start_url" });
  return seeds;
}
