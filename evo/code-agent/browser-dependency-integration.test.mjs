import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), "astrion-evo-browser-deps-root-"));
const taskId = "task-" + randomUUID();
const taskDirectory = path.join(os.tmpdir(), "astrion-evo-workspaces", taskId);
process.env.ASTRION_WORKSPACE_ROOT = workspaceRoot;

await mkdir(path.join(workspaceRoot, "evo", "browser-agent", "node_modules", "ipaddr.js"), { recursive: true });
await mkdir(path.join(workspaceRoot, "evo", "browser-agent", "node_modules", "playwright"), { recursive: true });
await writeFile(path.join(workspaceRoot, "evo", "browser-agent", "package.json"), JSON.stringify({
  name: "browser-agent-fixture",
  dependencies: { "ipaddr.js": "2.2.0", playwright: "1.57.0" }
}));
await writeFile(path.join(workspaceRoot, "evo", "browser-agent", "node_modules", "ipaddr.js", "package.json"), JSON.stringify({ name: "ipaddr.js", version: "2.2.0" }));
await writeFile(path.join(workspaceRoot, "evo", "browser-agent", "node_modules", "playwright", "package.json"), JSON.stringify({ name: "playwright", version: "1.57.0" }));
await mkdir(path.join(taskDirectory, "evo", "browser-agent"), { recursive: true });
await writeFile(path.join(taskDirectory, "evo", "browser-agent", "dependency-copy.test.mjs"), `import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
const packages = path.resolve("node_modules");
test("copied ipaddr.js package is present", async () => {
  const pkg = JSON.parse(await readFile(path.join(packages, "ipaddr.js", "package.json"), "utf8"));
  assert.equal(pkg.version, "2.2.0");
});
test("copied Playwright package is present", async () => {
  const pkg = JSON.parse(await readFile(path.join(packages, "playwright", "package.json"), "utf8"));
  assert.equal(pkg.version, "1.57.0");
});`);

const { runWorkspaceTests } = await import("./workspace-agent.mjs");

test("isolated runner copies pinned existing dependencies and executes browser-agent tests", async () => {
  try {
    const result = await runWorkspaceTests({ taskId, suite: "browser-agent" });
    assert.equal(result.passed, true, result.output);
    assert.equal(result.dependencySetup?.source, "existing-codespace-dependencies");
    assert.equal(result.dependencySetup?.copied, true);
    assert.match(result.output, /# tests 2/);
    assert.match(result.output, /# pass 2/);
    assert.match(result.output, /# fail 0/);
    assert.match(result.output, /# cancelled 0/);
    const copiedIpaddr = await readFile(path.join(taskDirectory, "node_modules", "ipaddr.js", "package.json"), "utf8");
    const copiedPlaywright = await readFile(path.join(taskDirectory, "node_modules", "playwright", "package.json"), "utf8");
    assert.equal(JSON.parse(copiedIpaddr).version, "2.2.0");
    assert.equal(JSON.parse(copiedPlaywright).version, "1.57.0");
  } finally {
    await rm(taskDirectory, { recursive: true, force: true });
    await rm(workspaceRoot, { recursive: true, force: true });
  }
}, { timeout: 30_000 });
