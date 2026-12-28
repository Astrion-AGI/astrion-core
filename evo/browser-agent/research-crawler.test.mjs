import test from "node:test";
import assert from "node:assert/strict";
import { buildResearchSeeds, classifyResearchAccess, clampResearchLimits, isReadableResearchContentType, normalizeResearchUrl, normalizeSearchResultUrl, normalizeTextResearchContent, selectResearchLinks } from "./research-crawler.mjs";

test("normalizes HTTPS URLs and removes tracking parameters", () => {
  assert.equal(normalizeResearchUrl("https://example.com/docs?a=1&utm_source=news#section"), "https://example.com/docs?a=1");
});

test("rejects non-HTTPS, credentials, nonstandard ports and local hosts", () => {
  assert.equal(normalizeResearchUrl("http://example.com"), null);
  assert.equal(normalizeResearchUrl("https://user:pass@example.com"), null);
  assert.equal(normalizeResearchUrl("https://example.com:8443"), null);
  assert.equal(normalizeResearchUrl("https://printer.local"), null);
});

test("skips common binary asset URLs without rejecting HTML routes", () => {
  assert.equal(normalizeResearchUrl("https://example.com/assets/car.webp"), null);
  assert.equal(normalizeResearchUrl("https://example.com/archive.pdf"), "https://example.com/archive.pdf");
  assert.equal(normalizeResearchUrl("https://example.com/docs/v4.4"), "https://example.com/docs/v4.4");
});

test("resolves relative links and removes duplicate and visited URLs", () => {
  const links = [
    { text: "API reference", url: "/api" },
    { text: "API reference duplicate", url: "https://example.com/api#top" },
    { text: "External research", url: "https://research.example.org/paper" },
    { text: "Insecure", url: "http://bad.example" }
  ];
  const selected = selectResearchLinks(links, "https://example.com/start", new Set(["https://example.com/api"]));
  assert.deepEqual(selected.map(item => item.url), ["https://research.example.org/paper"]);
});

test("normalizes whitespace in labels and rejects empty labels", () => {
  const selected = selectResearchLinks([
    { text: "  API\n  documentation   reference ", url: "/docs" },
    { text: "   ", url: "/empty" }
  ], "https://example.com/start");
  assert.equal(selected.length, 1);
  assert.equal(selected[0].text, "API documentation reference");
});

test("unwraps DuckDuckGo and Bing search result redirects to validated HTTPS destinations", () => {
  assert.equal(normalizeSearchResultUrl("https://html.duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fpaper", "https://html.duckduckgo.com/html/"), "https://example.org/paper");
  assert.equal(normalizeSearchResultUrl("https://www.bing.com/ck/a?u=a1aHR0cHM6Ly9leGFtcGxlLm9yZy9wYXBlcg&ntb=1", "https://www.bing.com/search"), "https://example.org/paper");
  assert.equal(normalizeSearchResultUrl("https://www.bing.com/ck/a?u=a1aHR0cDovL2V4YW1wbGUub3JnLw", "https://www.bing.com/search"), null);
});

test("prioritizes external search results and keeps known same-origin redirect wrappers", () => {
  const selected = selectResearchLinks([
    { text: "Privacy", url: "https://html.duckduckgo.com/privacy" },
    { text: "About", url: "https://html.duckduckgo.com/about" },
    { text: "Result documentation", url: "https://docs.example.org/guide" },
    { text: "Redirected result", url: "https://html.duckduckgo.com/l/?uddg=https%3A%2F%2Fpaper.example.org%2F" }
  ], "https://html.duckduckgo.com/search?q=test", new Set(), 10, true);
  assert.equal(selected[0].url, "https://docs.example.org/guide");
  assert.ok(selected.some(item => item.url === "https://paper.example.org/"));
  assert.ok(!selected.some(item => item.url.endsWith("/privacy") || item.url.endsWith("/about")));
});

test("prioritizes useful same-origin pages while retaining useful external sources", () => {
  const selected = selectResearchLinks([
    { text: "Home", url: "https://example.com/home" },
    { text: "API documentation", url: "https://example.com/docs" },
    { text: "Research paper", url: "https://paper.example.net/abc" }
  ], "https://example.com/start");
  assert.equal(selected[0].url, "https://example.com/docs");
  assert.equal(selected[1].url, "https://example.com/home");
  assert.equal(selected[2].url, "https://paper.example.net/abc");
});

test("bounds page and text budgets", () => {
  assert.deepEqual(clampResearchLimits(99, 99999), { maxPages: 12, maxTextChars: 12000 });
  assert.deepEqual(clampResearchLimits(-4, 10), { maxPages: 1, maxTextChars: 1000 });
});

test("recognizes readable text, JSON, XML and CSV research responses", () => {
  for (const type of ["text/plain", "text/csv", "text/markdown", "application/json", "application/ld+json", "application/xml", "application/rss+xml"]) {
    assert.equal(isReadableResearchContentType(type), true, type);
  }
  assert.equal(isReadableResearchContentType("application/pdf"), false);
  assert.equal(isReadableResearchContentType("image/png"), false);
  assert.equal(normalizeTextResearchContent('{"name":"ASTRION"}', "application/json", 100), '{\n  "name": "ASTRION"\n}');
  assert.equal(normalizeTextResearchContent("alpha,beta\\n1,2", "text/csv", 100), "alpha,beta\\n1,2");
});

test("classifies access challenges and unavailable sources without disguising them as evidence", () => {
  assert.equal(classifyResearchAccess({ status: 403, text: "Forbidden" }), "challenge");
  assert.equal(classifyResearchAccess({ status: 429, text: "Too many requests" }), "challenge");
  assert.equal(classifyResearchAccess({ status: 200, text: "If this persists, please email us." }), "challenge");
  assert.equal(classifyResearchAccess({ status: 200, text: "Verify you're not a bot" }), "challenge");
  assert.equal(classifyResearchAccess({ status: 503, text: "Service unavailable" }), "unavailable");
  assert.equal(classifyResearchAccess({ status: 200, text: "A useful article with normal content." }), "accessible");
});

test("creates a public search seed and preserves an optional direct source", () => {
  const seeds = buildResearchSeeds("https://example.com/", "  Godot vehicle suspension  ");
  assert.equal(seeds.length, 11);
  assert.equal(seeds[0].source, "duckduckgo_html_search");
  assert.equal(new URL(seeds[0].url).searchParams.get("q"), "Godot vehicle suspension");
  assert.equal(seeds[1].source, "bing_search");
  assert.equal(new URL(seeds[1].url).searchParams.get("q"), "Godot vehicle suspension");
  assert.equal(seeds[2].source, "google_search");
  assert.equal(new URL(seeds[2].url).searchParams.get("q"), "Godot vehicle suspension");
  assert.equal(seeds[3].source, "brave_search");
  assert.equal(new URL(seeds[3].url).searchParams.get("q"), "Godot vehicle suspension");
  assert.equal(seeds[4].source, "yahoo_search");
  assert.equal(new URL(seeds[4].url).searchParams.get("p"), "Godot vehicle suspension");
  assert.equal(seeds[5].source, "mojeek_search");
  assert.equal(new URL(seeds[5].url).searchParams.get("q"), "Godot vehicle suspension");
  assert.equal(seeds[6].source, "ecosia_search");
  assert.equal(new URL(seeds[6].url).searchParams.get("q"), "Godot vehicle suspension");
  assert.equal(seeds[7].source, "startpage_search");
  assert.equal(new URL(seeds[7].url).searchParams.get("query"), "Godot vehicle suspension");
  assert.equal(seeds[8].source, "youtube_video_search");
  assert.equal(new URL(seeds[8].url).searchParams.get("search_query"), "Godot vehicle suspension");
  assert.equal(seeds[9].source, "twitch_channel_search");
  assert.equal(new URL(seeds[9].url).searchParams.get("term"), "Godot vehicle suspension");
  assert.equal(seeds[10].url, "https://example.com/");
  assert.equal(seeds[10].source, "user_supplied_start_url");
});

test("bounds search queries and supports query-only research", async () => {
  const seeds = buildResearchSeeds("", "x".repeat(500));
  assert.equal(seeds.length, 10);
  for (const seed of seeds) {
    const url = new URL(seed.url);
    const queryKey = seed.source === "yahoo_search" ? "p" : seed.source === "startpage_search" ? "query" : seed.source === "youtube_video_search" ? "search_query" : seed.source === "twitch_channel_search" ? "term" : "q";
    assert.equal(url.searchParams.get(queryKey).length, 300);
  }
  assert.equal(buildResearchSeeds("", "").length, 0);
});


test("includes dedicated YouTube and Twitch discovery for research queries", () => {
  const seeds = buildResearchSeeds("", "Asphalt Legends car review");
  assert.ok(seeds.some(seed => seed.source === "youtube_video_search" && new URL(seed.url).hostname === "www.youtube.com"));
  assert.ok(seeds.some(seed => seed.source === "twitch_channel_search" && new URL(seed.url).hostname === "www.twitch.tv"));
});
