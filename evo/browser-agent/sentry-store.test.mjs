import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SentryRuntime } from "../reliability/runtime.mjs";
import { recordBrowserActionOutcome } from "./sentry-outcomes.mjs";
import { SentrySnapshotStore } from "./sentry-store.mjs";

test("SENTRY store restores trusted browser failure history after a fresh store instance", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "astrion-sentry-store-"));
  try {
    const file = path.join(root, "protected", "runtime.json");
    await mkdir(path.dirname(file), { recursive: true, mode: 0o777 });
    await chmod(path.dirname(file), 0o777);
    const firstRuntime = new SentryRuntime();
    recordBrowserActionOutcome(firstRuntime, { strategy: "click:Save draft", outcome: "failed" });
    recordBrowserActionOutcome(firstRuntime, { strategy: "click:Save draft", outcome: "failed" });
    const firstStore = new SentrySnapshotStore(file);
    await firstStore.persist(firstRuntime.snapshot());

    const restoredRuntime = new SentryRuntime();
    const secondStore = new SentrySnapshotStore(file);
    const loaded = await secondStore.load(snapshot => SentryRuntime.restore({ snapshot, verifiedByHost: true }));
    assert.ok(loaded instanceof SentryRuntime);
    const review = loaded.review({
      responseText: "Save draft",
      claimInventoryComplete: true,
      claims: [],
      proposedStrategy: "click:Save draft"
    });
    assert.equal(review.decision, "correct");
    assert.ok(review.findings.some(item => item.code === "REPEATED_FAILED_STRATEGY"));
    assert.equal(restoredRuntime.failureMemory.size, 0);
    assert.match(await readFile(file, "utf8"), /"schemaVersion":2/);
    assert.equal((await stat(path.dirname(file))).mode & 0o777, 0o700);
    assert.equal((await stat(file)).mode & 0o777, 0o600);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("SENTRY store returns null only for a missing snapshot and fails closed on corruption", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "astrion-sentry-corrupt-"));
  try {
    const file = path.join(root, "runtime.json");
    const store = new SentrySnapshotStore(file);
    assert.equal(await store.load(() => assert.fail("missing state must not invoke restore")), null);
    await writeFile(file, "{broken", { mode: 0o600 });
    await assert.rejects(store.load(() => assert.fail("corrupt state must not invoke restore")), /refusing unsafe reset/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("SENTRY store recovers its write queue after a failed atomic rename", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "astrion-sentry-retry-"));
  try {
    const file = path.join(root, "runtime.json");
    await mkdir(file);
    const store = new SentrySnapshotStore(file);
    await assert.rejects(store.persist({ schemaVersion: 2, evidence: [], failures: [], calibration: [] }));
    await rm(file, { recursive: true, force: true });
    const runtime = new SentryRuntime();
    recordBrowserActionOutcome(runtime, { strategy: "open_link:Docs", outcome: "success" });
    await store.persist(runtime.snapshot());
    assert.equal(JSON.parse(await readFile(file, "utf8")).evidence.length, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
