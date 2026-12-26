import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { SentryRuntime } from "./runtime.mjs";
import { recordBrowserActionOutcome } from "../browser-agent/sentry-outcomes.mjs";
import { SentrySnapshotStore } from "../browser-agent/sentry-store.mjs";

test("SENTRY evidence and repeated-strategy blocks survive an actual Node process restart", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "astrion-sentry-process-restart-"));
  try {
    const file = path.join(root, "private", "runtime.json");
    const runtime = new SentryRuntime();
    recordBrowserActionOutcome(runtime, { strategy: "submit:approved-form", outcome: "failed" });
    recordBrowserActionOutcome(runtime, { strategy: "submit:approved-form", outcome: "failed" });
    await new SentrySnapshotStore(file).persist(runtime.snapshot());

    const runtimeModule = pathToFileURL(path.resolve("evo/reliability/runtime.mjs")).href;
    const storeModule = pathToFileURL(path.resolve("evo/browser-agent/sentry-store.mjs")).href;
    const script = `
      import assert from "node:assert/strict";
      const { SentryRuntime } = await import(${JSON.stringify(runtimeModule)});
      const { SentrySnapshotStore } = await import(${JSON.stringify(storeModule)});
      const store = new SentrySnapshotStore(process.env.SENTRY_STATE_FILE);
      const restored = await store.load(snapshot => SentryRuntime.restore({ snapshot, verifiedByHost: true }));
      assert.ok(restored instanceof SentryRuntime);
      assert.equal(restored.failureMemory.size, 1);
      const review = restored.review({
        responseText: "The form was submitted.",
        claimInventoryComplete: true,
        claims: [],
        proposedStrategy: "submit:approved-form"
      });
      assert.equal(review.decision, "correct");
      assert.ok(review.findings.some(item => item.code === "REPEATED_FAILED_STRATEGY"));
      process.stdout.write("cross-process restore and repeat-strategy block verified");
    `;
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: process.cwd(),
      env: { ...process.env, SENTRY_STATE_FILE: file },
      encoding: "utf8",
      timeout: 10000
    });
    assert.equal(child.status, 0, child.stderr || child.stdout);
    assert.match(child.stdout, /cross-process restore and repeat-strategy block verified/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
