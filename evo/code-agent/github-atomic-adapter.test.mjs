import test from "node:test";
import assert from "node:assert/strict";
import { createGitHubAtomicAdapter } from "./github-atomic-adapter.mjs";

const sha1 = "1".repeat(40);
const sha2 = "2".repeat(40);
const sha3 = "3".repeat(40);
const sha4 = "4".repeat(40);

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

test("resolves branch to exact commit and tree using read-only API calls", async () => {
  const fake = fakeFetch([
    { body: { object: { sha: sha1 } } },
    { body: { tree: { sha: sha2 }, parents: [{ sha: sha4 }] } }
  ]);
  const adapter = createGitHubAtomicAdapter({ token: "test-token", fetchImpl: fake.fetchImpl });
  assert.deepEqual(await adapter.resolveRef("Astrion-AGI/astrion-core", "main"), {
    sha: sha1, treeSha: sha2, parentShas: [sha4]
  });
  assert.match(fake.calls[0].url, /git\/ref\/heads\/main$/);
  assert.match(fake.calls[1].url, new RegExp("git/commits/" + sha1 + "$"));
  assert.equal(fake.calls[0].options.headers.Authorization, "Bearer test-token");
});

test("reads base64 file content and treats only 404 as absent", async () => {
  const fake = fakeFetch([
    { body: { encoding: "base64", content: Buffer.from("export const ok = true;").toString("base64"), sha: sha3 } },
    { status: 404, body: { message: "Not Found" } }
  ]);
  const adapter = createGitHubAtomicAdapter({ token: "test-token", fetchImpl: fake.fetchImpl });
  assert.deepEqual(await adapter.readFile("Astrion-AGI/astrion-core", "main", "evo/test.mjs"), {
    sha: sha3, content: "export const ok = true;"
  });
  assert.equal(await adapter.readFile("Astrion-AGI/astrion-core", "main", "evo/missing.mjs"), null);
});

test("creates one validated tree, commit, and task branch", async () => {
  const fake = fakeFetch([
    { body: { sha: sha2 } },
    { body: { sha: sha3 } },
    { body: { ref: "refs/heads/evo/task-task-12345678" } }
  ]);
  const adapter = createGitHubAtomicAdapter({ token: "test-token", fetchImpl: fake.fetchImpl });
  assert.deepEqual(await adapter.createTree("Astrion-AGI/astrion-core", [
    { path: "evo/test.mjs", mode: "100644", type: "blob", content: "export const ok = true;" }
  ], sha1), { sha: sha2 });
  assert.deepEqual(await adapter.createCommit("Astrion-AGI/astrion-core", "evo: safe change", sha2, sha1), { sha: sha3 });
  assert.deepEqual(await adapter.createBranch("Astrion-AGI/astrion-core", "evo/task-task-12345678", sha3), {
    branch: "evo/task-task-12345678"
  });
  assert.equal(fake.calls[0].options.method, "POST");
  assert.equal(fake.calls[0].options.redirect, "error");
  assert.equal(JSON.parse(fake.calls[0].options.body).base_tree, sha1);
  assert.deepEqual(JSON.parse(fake.calls[1].options.body).parents, [sha1]);
  assert.deepEqual(JSON.parse(fake.calls[2].options.body), {
    ref: "refs/heads/evo/task-task-12345678", sha: sha3
  });
});

test("requires token and refuses alternate API origins", () => {
  assert.throws(() => createGitHubAtomicAdapter({ token: "" }), /token is required/);
  assert.throws(() => createGitHubAtomicAdapter({
    token: "test-token", apiBase: "https://example.com"
  }), /only permits the official HTTPS GitHub API/);
});

test("rejects unsafe repository paths, branches and tree entries before requests", async () => {
  const fake = fakeFetch([]);
  const adapter = createGitHubAtomicAdapter({ token: "test-token", fetchImpl: fake.fetchImpl });
  await assert.rejects(adapter.readFile("Astrion-AGI/astrion-core", "main", "../secret"), /path is unsafe/);
  await assert.rejects(adapter.createBranch("Astrion-AGI/astrion-core", "main", sha1), /evo\/task-/);
  await assert.rejects(adapter.createTree("Astrion-AGI/astrion-core", [
    { path: ".github/workflows/deploy.yml", mode: "100644", type: "blob", content: "bad" }
  ], sha1), /outside the E.V.O. coding allowlist/);
  assert.equal(fake.calls.length, 0);
});

test("does not leak the token in API failure errors", async () => {
  const fake = fakeFetch([{ status: 403, body: { message: "Resource not accessible by integration" } }]);
  const adapter = createGitHubAtomicAdapter({ token: "very-secret-token", fetchImpl: fake.fetchImpl });
  await assert.rejects(adapter.resolveRef("Astrion-AGI/astrion-core", "main"), error => {
    assert.match(error.message, /GitHub API 403/);
    assert.doesNotMatch(error.message, /very-secret-token/);
    return true;
  });
});
