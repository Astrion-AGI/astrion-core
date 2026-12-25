import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildIsolatedTestEnvironment, runUntrustedTestsInSandbox } from "./test-sandbox.mjs";

test("isolated test environment contains only explicit non-secret variables", () => {
  const env = buildIsolatedTestEnvironment({
    home: "/tmp/evo-test-home",
    tmp: "/tmp/evo-test-tmp",
    playwrightBrowsersPath: "/opt/playwright",
    pathValue: "/usr/bin:/bin"
  });
  assert.deepEqual(Object.keys(env).sort(), [
    "CI", "HOME", "NODE_ENV", "PATH", "PLAYWRIGHT_BROWSERS_PATH", "TEMP", "TMP", "TMPDIR"
  ]);
  assert.equal(env.ASTRION_SUPABASE_BACKEND_KEY, undefined);
  assert.equal(env.ASTRION_GROQ_API_KEY, undefined);
  assert.equal(env.ASTRION_CODESPACES_TOKEN, undefined);
});

test("runs untrusted test files as nobody without access to a protected runner file", async t => {
  if (process.platform !== "linux" || process.getuid?.() === 65534) {
    t.skip("The integration test runs only from a privileged Linux CI/worker parent.");
    return;
  }
  const root = await mkdtemp(path.join(os.tmpdir(), "astrion-evo-sandbox-test-"));
  const source = path.join(root, "source");
  const protectedDirectory = path.join(root, "private");
  const protectedFile = path.join(protectedDirectory, "worker-secret.txt");
  try {
    await mkdir(source, { recursive: true });
    await mkdir(protectedDirectory, { recursive: true, mode: 0o700 });
    await writeFile(protectedFile, "never expose this", { mode: 0o600 });
    const testSource = [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'import { readFile, writeFile } from "node:fs/promises";',
      'import { createConnection } from "node:net";',
      'test("runs with the nobody identity and no worker credentials", async () => {',
      '  assert.equal(process.getuid(), 65534);',
      '  assert.equal(process.env.ASTRION_SUPABASE_BACKEND_KEY, undefined);',
      '  assert.equal(process.env.ASTRION_GROQ_API_KEY, undefined);',
      '  assert.equal(process.env.ASTRION_CODESPACES_TOKEN, undefined);',
      '  await assert.rejects(readFile(' + JSON.stringify(protectedFile) + '), { code: "EACCES" });',
      '  await assert.rejects(new Promise((resolve, reject) => {',
      '    const socket = createConnection({ host: "1.1.1.1", port: 443 });',
      '    socket.setTimeout(500);',
      '    socket.once("connect", () => { socket.destroy(); resolve(); });',
      '    socket.once("error", reject);',
      '    socket.once("timeout", () => { socket.destroy(); reject(new Error("network timeout")); });',
      '  }), /ENETUNREACH|EHOSTUNREACH|ECONNREFUSED|network timeout/);',
      '  await writeFile(".sandbox-write-proof", "isolated");',
      '});'
    ].join("\n");
    await writeFile(path.join(source, "untrusted.test.mjs"), testSource);
    const result = await runUntrustedTestsInSandbox({
      sourceDirectory: source,
      taskId: "task-sandbox-integration-01",
      testFiles: ["untrusted.test.mjs"],
      timeoutMs: 30_000,
      playwrightBrowsersPath: ""
    });
    assert.equal(result.passed, true, result.stderr + result.stdout + result.error);
    assert.equal(result.sandboxed, true);
    assert.equal(result.identity, "uid:65534");
    assert.equal(result.network, "loopback-only");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
