import test from "node:test";
import assert from "node:assert/strict";
import { getTinyFishStatus, tinyFishSearch, tinyFishFetch } from "./tinyfish-client.mjs";

const key = "test_tinyfish_api_key_123456789";

function response(data, ok = true, status = 200) {
  return { ok, status, text: async () => JSON.stringify(data) };
}

test("status never exposes the API key and reports read-only capabilities", () => {
  const status = getTinyFishStatus({ TINYFISH_API_KEY: key });
  assert.equal(status.configured, true);
  assert.equal(status.writesEnabled, false);
  assert.equal(status.authenticatedBrowserEnabled, false);
  assert.equal(JSON.stringify(status).includes(key), false);
  assert.equal(getTinyFishStatus({}).configured, false);
});

test("TinySearch sends the API key only in the header and bounds query parameters", async () => {
  let captured;
  const result = await tinyFishSearch({ query: "industrial automation", page: 2, location: "US" }, {
    env: { TINYFISH_API_KEY: key },
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return response({ query: "industrial automation", results: [] });
    }
  });
  assert.equal(new URL(captured.url).hostname, "api.search.tinyfish.ai");
  assert.equal(new URL(captured.url).searchParams.get("page"), "2");
  assert.equal(captured.options.headers["X-API-Key"], key);
  assert.equal(captured.options.redirect, "error");
  assert.deepEqual(result.results, []);
});

test("TinySearch rejects malformed input before making a request", async () => {
  let called = false;
  await assert.rejects(tinyFishSearch({ query: " " }, { env: { TINYFISH_API_KEY: key }, fetchImpl: async () => { called = true; } }));
  await assert.rejects(tinyFishSearch({ query: "x", page: 11 }, { env: { TINYFISH_API_KEY: key }, fetchImpl: async () => { called = true; } }));
  assert.equal(called, false);
});

test("TinyFetch is public HTTPS only and never forwards credentials or browser state", async () => {
  let captured;
  await tinyFishFetch({ urls: ["https://example.com/docs"], format: "markdown" }, {
    env: { TINYFISH_API_KEY: key },
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return response({ results: [{ url: "https://example.com/docs", title: "Example", text: "Public page" }], errors: [] });
    }
  });
  assert.equal(captured.url, "https://api.fetch.tinyfish.ai/");
  assert.deepEqual(JSON.parse(captured.options.body), {
    urls: ["https://example.com/docs"], format: "markdown", links: false, image_links: false
  });
  assert.equal(captured.options.headers.cookie, undefined);
  assert.equal(captured.options.headers.authorization, undefined);
  for (const url of ["http://example.com", "https://127.0.0.1", "https://user:pass@example.com", "https://localhost/admin", "https://example.com:8443"]) {
    await assert.rejects(tinyFishFetch({ urls: [url] }, { env: { TINYFISH_API_KEY: key }, fetchImpl: async () => response({}) }));
  }
});

test("TinyFetch limits batch size and output format", async () => {
  await assert.rejects(tinyFishFetch({ urls: [] }, { env: { TINYFISH_API_KEY: key } }));
  await assert.rejects(tinyFishFetch({ urls: Array(6).fill("https://example.com") }, { env: { TINYFISH_API_KEY: key } }));
  await assert.rejects(tinyFishFetch({ urls: ["https://example.com"], format: "exe" }, { env: { TINYFISH_API_KEY: key } }));
});

test("missing key, upstream errors, malformed JSON and oversized responses fail safely", async () => {
  await assert.rejects(tinyFishSearch({ query: "example" }, { env: {} }), /not configured/);
  await assert.rejects(tinyFishSearch({ query: "example" }, {
    env: { TINYFISH_API_KEY: key }, fetchImpl: async () => response({ error: "bad" }, false, 402)
  }), error => error.statusCode === 402 && !error.message.includes(key));
  await assert.rejects(tinyFishSearch({ query: "example" }, {
    env: { TINYFISH_API_KEY: key }, fetchImpl: async () => ({ ok: true, status: 200, text: async () => "not-json" })
  }), /invalid JSON/);
  await assert.rejects(tinyFishSearch({ query: "example" }, {
    env: { TINYFISH_API_KEY: key }, fetchImpl: async () => ({ ok: true, status: 200, text: async () => "x".repeat(2_000_001) })
  }), /2 MB/);
});
