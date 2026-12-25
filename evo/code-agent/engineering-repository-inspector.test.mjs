import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createEngineeringRepositoryInspector } from "./engineering-repository-inspector.mjs";

function blob(content) {
  return createHash("sha1")
    .update("blob " + Buffer.byteLength(content, "utf8") + "\0")
    .update(content, "utf8").digest("hex");
}

test("inspects only bounded allowlisted source files and verifies Git blob identities", async () => {
  const contents = {
    "evo/code-agent/engineering-command-handler.mjs": "export function handleTask() {}\n",
    "evo/code-agent/engineering-command-handler.test.mjs": "import test from 'node:test';\n",
    "agents/worker.mjs": "export const worker = true;\n"
  };
  const entries = [
    ...Object.entries(contents).map(([path, content]) => ({
      path, sha: blob(content), size: Buffer.byteLength(content), type: "blob"
    })),
    { path: ".github/workflows/deploy.yml", sha: "a".repeat(40), size: 10, type: "blob" },
    { path: "supabase/migrations/private.sql", sha: "b".repeat(40), size: 10, type: "blob" },
    { path: "evo/.env", sha: "c".repeat(40), size: 10, type: "blob" },
    { path: "package.json", sha: "d".repeat(40), size: 10, type: "blob" }
  ];
  const adapter = {
    async listTree() { return { commitSha: "1".repeat(40), treeSha: "2".repeat(40), entries }; },
    async readFile(_repo, _ref, path) { return { sha: blob(contents[path]), content: contents[path] }; }
  };
  const inspect = createEngineeringRepositoryInspector({ adapterFactory: () => adapter });
  const result = await inspect({
    repository: "Astrion-AGI/astrion-core",
    baseRef: "main",
    objective: "Fix the engineering command handler and its tests.",
    token: "read-token"
  });
  assert.equal(result.inspectedFileCount, 3);
  assert.equal(result.writesPerformed, false);
  assert.equal(result.externalOperationsAllowed, false);
  assert.ok(result.files.every(file => Object.hasOwn(contents, file.path)));
  assert.ok(result.repositoryContext.length < 12_000);
});

test("fails closed on truncated trees and mismatched file blobs", async () => {
  const truncated = createEngineeringRepositoryInspector({
    adapterFactory: () => ({
      async listTree() { return { truncated: true }; },
      async readFile() { throw new Error("must not read"); }
    })
  });
  await assert.rejects(truncated({
    repository: "Astrion-AGI/astrion-core", baseRef: "main", objective: "Inspect code", token: "x"
  }), /does not support read-only tree/);

  const mismatch = createEngineeringRepositoryInspector({
    adapterFactory: () => ({
      async listTree() {
        return {
          commitSha: "1".repeat(40), treeSha: "2".repeat(40),
          entries: [{ path: "evo/sample.mjs", sha: "a".repeat(40), size: 4 }]
        };
      },
      async readFile() { return { sha: "b".repeat(40), content: "oops" }; }
    })
  });
  await assert.rejects(mismatch({
    repository: "Astrion-AGI/astrion-core", baseRef: "main", objective: "Inspect code", token: "x"
  }), /No eligible source files/);
});
