import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from "node:fs/promises";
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

test("rejects a symlink as the untrusted test source root", async t => {
  if (process.platform !== "linux") {
    t.skip("The Linux sandbox boundary is enforced only on Linux.");
    return;
  }
  const root = await mkdtemp(path.join(os.tmpdir(), "astrion-evo-sandbox-link-test-"));
  const source = path.join(root, "source");
  const alias = path.join(root, "source-link");
  try {
    await mkdir(source, { recursive: true });
    await symlink(source, alias, "dir");
    await assert.rejects(
      () => runUntrustedTestsInSandbox({
        sourceDirectory: alias,
        taskId: "task-sandbox-symlink-01",
        testFiles: ["untrusted.test.mjs"]
      }),
      /real directory, not a symlink/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects unbounded sandbox timeouts", async () => {
  if (process.platform !== "linux") return;
  const root = await mkdtemp(path.join(os.tmpdir(), "astrion-evo-sandbox-timeout-test-"));
  try {
    await assert.rejects(
      () => runUntrustedTestsInSandbox({
        sourceDirectory: root,
        taskId: "task-sandbox-timeout-01",
        testFiles: ["untrusted.test.mjs"],
        timeoutMs: 180_001
      }),
      /bounded source directory, timeout/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("kills the complete sandbox process group when the task lease is aborted", async t => {
  if (process.platform !== "linux" || process.getuid?.() === 65534) {
    t.skip("The process-group integration test requires a privileged Linux parent.");
    return;
  }
  const root = await mkdtemp(path.join(os.tmpdir(), "astrion-evo-sandbox-abort-test-"));
  const source = path.join(root, "source");
  const controller = new AbortController();
  try {
    await mkdir(source, { recursive: true });
    await writeFile(path.join(source, "long-running.test.mjs"), [
      'import test from "node:test";',
      'test("waits until the lease is lost", async () => {',
      '  await new Promise(resolve => setTimeout(resolve, 30_000));',
      '});'
    ].join("\\n"));
    const execution = runUntrustedTestsInSandbox({
      sourceDirectory: source,
      taskId: "task-sandbox-abort-0001",
      testFiles: ["long-running.test.mjs"],
      timeoutMs: 60_000,
      playwrightBrowsersPath: "",
      signal: controller.signal
    });
    const abortTimer = setTimeout(() => controller.abort(new Error("lease lost")), 250);
    try {
      await assert.rejects(execution, /lease lost/);
    } finally {
      clearTimeout(abortTimer);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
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
    await writeFile(path.join(source, ".npmrc"), "//registry.example/:_authToken=do-not-copy");
    await writeFile(path.join(source, "credentials.json"), JSON.stringify({ token: "do-not-copy" }));
    await mkdir(path.join(source, ".github", "workflows"), { recursive: true });
    await writeFile(path.join(source, ".github", "workflows", "deploy.yml"), "do-not-copy");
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
      '  const limits = await readFile("/proc/self/limits", "utf8");',
      '  assert.match(limits, /Max processes\\s+64\\s+64/);',
      '  assert.match(limits, /Max open files\\s+256\\s+256/);',
      '  assert.match(limits, /Max file size\\s+16777216\\s+16777216/);',
      '  assert.match(limits, /Max address space\\s+2147483648\\s+2147483648/);',
      '  await assert.rejects(readFile(' + JSON.stringify(protectedFile) + '), { code: "EACCES" });',
      '  await assert.rejects(readFile(".npmrc"), { code: "ENOENT" });',
      '  await assert.rejects(readFile("credentials.json"), { code: "ENOENT" });',
      '  await assert.rejects(readFile(".github/workflows/deploy.yml"), { code: "ENOENT" });',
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
