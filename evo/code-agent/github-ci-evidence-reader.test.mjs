import test from "node:test";
import assert from "node:assert/strict";
import { createGitHubCiEvidenceReader } from "./github-ci-evidence-reader.mjs";

function fakeFetch(responses) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    const next = responses.shift();
    if (!next) throw new Error("Unexpected GitHub API call.");
    return {
      ok: next.status ? next.status >= 200 && next.status < 300 : true,
      status: next.status || 200,
      async json() { return next.body; }
    };
  };
  return { calls, fetchImpl };
}

test("fetches run and job evidence using read-only authenticated requests", async () => {
  const run = { id: 123, name: "ASTRION quality checks", status: "completed", conclusion: "success" };
  const jobs = [{ id: 1, name: "E.V.O. Codespace workspace agent tests", status: "completed", conclusion: "success" }];
  const fake = fakeFetch([{ body: run }, { body: { jobs } }]);
  const reader = createGitHubCiEvidenceReader({ token: "test-token", fetchImpl: fake.fetchImpl });
  const result = await reader.fetchEvidence({ repository: "Astrion-AGI/astrion-core", runId: 123 });
  assert.deepEqual(result, { run, jobs });
  assert.equal(fake.calls.length, 2);
  assert.ok(fake.calls.every(call => call.options.method === "GET"));
  assert.ok(fake.calls.every(call => call.options.redirect === "error"));
  assert.ok(fake.calls.every(call => call.options.headers.Authorization === "Bearer test-token"));
  assert.match(fake.calls[1].url, /actions\/runs\/123\/jobs\?per_page=100$/);
});

test("finds only the ASTRION quality run for the exact execution commit", async () => {
  const sha = "a".repeat(40);
  const fake = fakeFetch([{ body: { workflow_runs: [
    { id: 12, name: "Other workflow", head_sha: sha, event: "push", created_at: "2026-12-25T20:00:00Z" },
    { id: 13, name: "ASTRION quality checks", head_sha: "b".repeat(40), event: "push", created_at: "2026-12-25T20:02:00Z" },
    { id: 14, name: "ASTRION quality checks", head_sha: sha, event: "push", status: "in_progress", created_at: "2026-12-25T20:01:00Z" },
    { id: 15, name: "ASTRION quality checks", workflow_id: 455643523, path: ".github/workflows/quality.yml", repository: { full_name: "Astrion-AGI/astrion-core" }, head_sha: sha, event: "pull_request", status: "completed", conclusion: "success", created_at: "2026-12-25T20:03:00Z" }
  ] } }]);
  const reader = createGitHubCiEvidenceReader({ token: "test-token", fetchImpl: fake.fetchImpl });
  assert.deepEqual(await reader.findLatestQualityRun({ repository: "Astrion-AGI/astrion-core", commitSha: sha }), {
    runId: 15, status: "completed", conclusion: "success"
  });
  assert.match(fake.calls[0].url, /head_sha=/);
  assert.equal(fake.calls[0].options.method, "GET");
});

test("refuses CI discovery for malformed commits and missing exact-commit runs", async () => {
  const fake = fakeFetch([{ body: { workflow_runs: [] } }]);
  const reader = createGitHubCiEvidenceReader({ token: "test-token", fetchImpl: fake.fetchImpl });
  await assert.rejects(reader.findLatestQualityRun({ repository: "Astrion-AGI/astrion-core", commitSha: "bad" }), /commit SHA/);
  await assert.rejects(reader.findLatestQualityRun({ repository: "Astrion-AGI/astrion-core", commitSha: "a".repeat(40) }), /No ASTRION quality workflow run/);
});

test("rejects invalid run IDs and repositories before API access", async () => {
  const fake = fakeFetch([]);
  const reader = createGitHubCiEvidenceReader({ token: "test-token", fetchImpl: fake.fetchImpl });
  await assert.rejects(reader.fetchEvidence({ repository: "Astrion-AGI/astrion-core", runId: 0 }), /run ID/);
  await assert.rejects(reader.fetchEvidence({ repository: "../repo", runId: 123 }), /owner\/name/);
  assert.equal(fake.calls.length, 0);
});

test("rejects oversized or malformed job payloads", async () => {
  const fake = fakeFetch([{ body: {} }, { body: { jobs: "not-an-array" } }]);
  const reader = createGitHubCiEvidenceReader({ token: "test-token", fetchImpl: fake.fetchImpl });
  await assert.rejects(reader.fetchEvidence({ repository: "Astrion-AGI/astrion-core", runId: 123 }), /invalid or oversized/);
});

test("requires token and official GitHub API origin", () => {
  assert.throws(() => createGitHubCiEvidenceReader({ token: "" }), /token is required/);
  assert.throws(() => createGitHubCiEvidenceReader({
    token: "test-token", apiBase: "https://example.com"
  }), /only permits the official HTTPS GitHub API/);
});
