import test from "node:test";
import assert from "node:assert/strict";
import { collectRepositoryHealth, renderMarkdown } from "./repository-health.mjs";

function response(data) {
  return { ok: true, status: 200, json: async () => data, text: async () => "" };
}

test("collects bounded read-only repository health data", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/repos/acme/demo")) {
      return response({ full_name: "acme/demo", default_branch: "main", html_url: "https://github.com/acme/demo", private: true });
    }
    if (String(url).includes("/pulls?")) {
      return response([{ number: 7, title: "Safe PR", draft: true, updated_at: "2026-01-01", html_url: "https://github.com/acme/demo/pull/7" }]);
    }
    if (String(url).includes("/issues?")) {
      return response([
        { number: 8, title: "Issue", updated_at: "2026-01-02", html_url: "https://github.com/acme/demo/issues/8" },
        { number: 9, title: "PR-shaped issue", pull_request: {}, updated_at: "2026-01-03", html_url: "https://github.com/acme/demo/pull/9" },
      ]);
    }
    if (String(url).includes("/actions/runs?")) {
      return response({ workflow_runs: [
        { name: "Quality", head_branch: "main", conclusion: "failure", created_at: "2026-01-04", html_url: "https://github.com/acme/demo/actions/runs/1" },
        { name: "Green", head_branch: "main", conclusion: "success", created_at: "2026-01-05", html_url: "https://github.com/acme/demo/actions/runs/2" },
      ] });
    }
    throw new Error("Unexpected API request");
  };

  const report = await collectRepositoryHealth({ owner: "acme", repo: "demo", token: "test-token", fetchImpl });
  assert.deepEqual(report.counts, {
    open_pull_requests: 1,
    open_issues: 1,
    recent_workflow_runs: 2,
    recent_failed_workflow_runs: 1,
  });
  assert.equal(report.open_issues[0].number, 8);
  assert.equal(report.recent_failed_workflow_runs[0].conclusion, "failure");
  assert.equal(calls.length, 4);
  assert.ok(calls.every((call) => call.options.headers.authorization === "Bearer test-token"));
});

test("rejects missing credentials and malformed repository selectors", async () => {
  await assert.rejects(
    collectRepositoryHealth({ owner: "acme", repo: "demo", token: "" }),
    /Valid owner, repo and token/
  );
  await assert.rejects(
    collectRepositoryHealth({ owner: "acme/demo", repo: "demo", token: "token" }),
    /Valid owner, repo and token/
  );
});

test("renders a useful report and states its limits", () => {
  const markdown = renderMarkdown({
    repository: { full_name: "acme/demo", default_branch: "main" },
    generated_at: "2026-01-01T00:00:00.000Z",
    counts: { open_pull_requests: 0, open_issues: 0, recent_workflow_runs: 0, recent_failed_workflow_runs: 0 },
    open_pull_requests: [],
    open_issues: [],
    recent_failed_workflow_runs: [],
    limitations: ["Read-only inventory."],
  });
  assert.match(markdown, /E\.V\.O\. repository health/);
  assert.match(markdown, /No unsuccessful runs found/);
  assert.match(markdown, /Read-only inventory/);
});
