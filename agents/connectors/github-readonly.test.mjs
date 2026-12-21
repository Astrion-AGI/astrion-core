import test from "node:test";
import assert from "node:assert/strict";
import { GitHubReadOnlyConnector } from "./github-readonly.mjs";

function mockFetch({ status = 200, body = [] } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { fetchImpl, calls };
}

test("requires a token and never accepts an empty credential", () => {
  assert.throws(() => new GitHubReadOnlyConnector(), /token is required/);
  assert.throws(() => new GitHubReadOnlyConnector({ token: " " }), /token is required/);
});

test("repository lookup uses a fixed GitHub API host and GET only", async () => {
  const { fetchImpl, calls } = mockFetch({ body: { full_name: "Astrion-AGI/astrion-core" } });
  const connector = new GitHubReadOnlyConnector({ token: "test-secret", fetchImpl });
  const result = await connector.getRepository("Astrion-AGI/astrion-core");
  assert.equal(result.full_name, "Astrion-AGI/astrion-core");
  assert.equal(calls[0].options.method, "GET");
  assert.equal(new URL(calls[0].url).hostname, "api.github.com");
  assert.equal(calls[0].options.redirect, "error");
  assert.equal(calls[0].options.headers.Authorization, "Bearer test-secret");
});

test("rejects unsafe repository identifiers before making a request", async () => {
  const { fetchImpl, calls } = mockFetch();
  const connector = new GitHubReadOnlyConnector({ token: "test-secret", fetchImpl });
  await assert.rejects(connector.getRepository("https://evil.example/steal"));
  await assert.rejects(connector.listOpenPullRequests("../other"));
  assert.equal(calls.length, 0);
});

test("open pull request listing is bounded and explicitly read-only", async () => {
  const { fetchImpl, calls } = mockFetch({ body: [{ number: 24 }] });
  const connector = new GitHubReadOnlyConnector({ token: "test-secret", fetchImpl });
  const prs = await connector.listOpenPullRequests("Astrion-AGI/astrion-core", { limit: 10 });
  assert.equal(prs[0].number, 24);
  assert.match(calls[0].url, /state=open/);
  assert.match(calls[0].url, /per_page=10/);
  assert.equal(calls[0].options.method, "GET");
  await assert.rejects(connector.listOpenPullRequests("Astrion-AGI/astrion-core", { limit: 100 }));
});

test("open issue listing excludes pull requests", async () => {
  const { fetchImpl } = mockFetch({ body: [
    { number: 1, title: "Issue" },
    { number: 2, title: "PR", pull_request: { url: "https://api.github.com/..." } },
  ] });
  const connector = new GitHubReadOnlyConnector({ token: "test-secret", fetchImpl });
  const issues = await connector.listOpenIssues("Astrion-AGI/astrion-core");
  assert.deepEqual(issues.map(issue => issue.number), [1]);
});

test("errors do not expose response body or token", async () => {
  const { fetchImpl } = mockFetch({ status: 403, body: { message: "secret-token-leak" } });
  const connector = new GitHubReadOnlyConnector({ token: "test-secret", fetchImpl });
  await assert.rejects(connector.getRepository("Astrion-AGI/astrion-core"), error => {
    assert.equal(error.message.includes("test-secret"), false);
    assert.equal(error.message.includes("secret-token-leak"), false);
    return error.message.includes("HTTP 403");
  });
});
