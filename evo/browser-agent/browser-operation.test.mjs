import test from "node:test";
import assert from "node:assert/strict";
import { runCancellableBrowserOperation } from "./browser-operation.mjs";

test("closes the active page and clears approvals when the command lease is lost", async () => {
  const controller = new AbortController();
  let closed = 0, cleared = 0, release;
  const page = { isClosed: () => false, close: async () => { closed++; } };
  const pending = runCancellableBrowserOperation({
    signal: controller.signal, page, clearApprovals: () => cleared++,
    operation: () => new Promise(resolve => { release = resolve; })
  });
  await Promise.resolve();
  controller.abort(new Error("lease lost"));
  await assert.rejects(() => pending, /lease lost/);
  assert.equal(closed, 1);
  assert.equal(cleared, 1);
  release?.("late result");
});

test("does not start a browser operation with an already-aborted lease", async () => {
  const controller = new AbortController();
  controller.abort(new Error("expired"));
  let started = false;
  await assert.rejects(() => runCancellableBrowserOperation({
    signal: controller.signal, operation: async () => { started = true; }
  }), /expired/);
  assert.equal(started, false);
});

test("preserves a successful result while the lease remains active", async () => {
  const result = await runCancellableBrowserOperation({ operation: async () => ({ ok: true }) });
  assert.deepEqual(result, { ok: true });
});
