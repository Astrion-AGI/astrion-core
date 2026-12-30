import test from "node:test";
import assert from "node:assert/strict";
import { runResearchSession } from "./research-session.mjs";
import { verifyEvidenceRecord } from "./data-factory.mjs";

function fakeContext(snapshot = {}, contentType = "text/html; charset=utf-8", rawText = "") {
  let currentUrl = "about:blank";
  let closed = false;
  let navigations = 0;
  let websocketGuarded = 0;
  const page = {
    setDefaultNavigationTimeout() {},
    setDefaultTimeout() {},
    async goto(url) { currentUrl = url; navigations += 1; return { headers: () => ({ "content-type": contentType }), status: () => 200, text: async () => rawText }; },
    async waitForTimeout() {},
    url() { return currentUrl; },
    async evaluate() { return {
      title: "Example Domain",
      url: currentUrl,
      canonical: currentUrl,
      description: "Example page",
      author: "",
      publishedAt: "",
      siteName: "Example",
      language: "en",
      metadata: [{ name: "description", content: "Example page" }],
      headings: [{ level: 1, text: "Example Domain" }],
      tables: [],
      structuredData: [],
      text: snapshot.text || "Example Domain. This domain is for use in illustrative examples in documents.",
      links: snapshot.links || []
    }; },
    async close() { closed = true; }
  };
  return {
    context: { async newPage() { return page; } },
    page,
    state: () => ({ currentUrl, closed, navigations, websocketGuarded })
  };
}

test("rejects empty research requests before opening a browser tab", async () => {
  let opened = false;
  await assert.rejects(runResearchSession({
    context: { async newPage() { opened = true; } },
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {}
  }), /Enter a research question/);
  assert.equal(opened, false);
});

test("rejects insecure targets before opening a browser tab", async () => {
  let opened = false;
  await assert.rejects(runResearchSession({
    context: { async newPage() { opened = true; } },
    targetUrl: "http://example.com/",
    validateUrl: value => { const url = new URL(value); if (url.protocol !== "https:") throw new Error("Only HTTPS"); return url; },
    assertPublicResolution: async () => {}
  }), /Only HTTPS/);
  assert.equal(opened, false);
});

test("extracts bounded JSON and text responses without requiring an HTML DOM", async () => {
  const fake = fakeContext({}, "application/json; charset=utf-8", '{"project":"ASTRION","ready":true}');
  const result = await runResearchSession({
    context: fake.context,
    targetUrl: "https://example.com/data.json",
    maxPages: 1,
    maxTextChars: 1000,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {}
  });
  assert.equal(result.pages.length, 1);
  assert.equal(result.pages[0].contentMode, "text");
  assert.match(result.pages[0].text, /"project": "ASTRION"/);
  assert.equal(result.pages[0].metadata[0].content, "application/json; charset=utf-8");
  assert.equal(fake.state().closed, true);
});

test("search engine pages are discovery-only and never accepted as Data Factory evidence", async () => {
  const fake = fakeContext({ text: "Example Domain search shell", links: [] });
  const result = await runResearchSession({
    context: fake.context,
    query: "Example Domain",
    maxPages: 12,
    maxTextChars: 12000,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {}
  });
  assert.equal(result.pages.length, 0);
  assert.equal(result.evidenceRecords.length, 0);
  assert.equal(result.limits.pagesVisited, 8);
  assert.equal(result.errors.length, 8);
  assert.ok(result.errors.every(error => error.error.includes("Search results")));
});

test("rejects thin search-discovered pages instead of recording empty shells as evidence", async () => {
  const fake = fakeContext({
    text: "Only a short shell.",
    links: [{ text: "Example Domain technical report", url: "https://example.org/short" }]
  });
  const result = await runResearchSession({
    context: fake.context,
    query: "Example Domain",
    maxPages: 12,
    maxTextChars: 12000,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {}
  });
  assert.equal(result.pages.length, 0);
  assert.equal(result.evidenceRecords.length, 0);
  assert.equal(result.limits.pagesVisited, 9);
  assert.ok(result.errors.some(error => error.error.includes("insufficient readable text")));
});

test("runs a bounded read-only research session in the supplied persistent context", async () => {
  const fake = fakeContext();
  const validated = [];
  const guarded = [];
  const result = await runResearchSession({
    context: fake.context,
    targetUrl: "https://example.com/",
    maxPages: 99,
    maxTextChars: 99999,
    validateUrl: value => { const url = new URL(value); if (url.protocol !== "https:") throw new Error("Only HTTPS"); return url; },
    assertPublicResolution: async host => { validated.push(host); },
    blockWebSockets: page => { guarded.push(page); }
  });
  assert.equal(result.mode, "bounded_read_only_persistent_profile_research");
  assert.equal(result.limits.maxPages, 12);
  assert.equal(result.limits.maxTextChars, 12000);
  assert.equal(result.pages.length, 1);
  assert.equal(result.pages[0].title, "Example Domain");
  assert.equal(result.pages[0].accessStatus, "accessible");
  assert.match(result.pages[0].contentSha256, /^[a-f0-9]{64}$/);
  assert.equal(result.evidenceRecords.length, 1);
  assert.equal(verifyEvidenceRecord(result.evidenceRecords[0]), true);
  assert.equal(result.evidenceRecords[0].sourceUrl, "https://example.com/");
  assert.equal(result.pages[0].discoveredFrom, "user_supplied_start_url");
  assert.deepEqual(guarded, [fake.page]);
  assert.ok(validated.includes("example.com"));
  assert.equal(fake.state().closed, true);
  assert.equal(fake.state().navigations, 1);
});
