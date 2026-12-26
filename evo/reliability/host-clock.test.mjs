import test from "node:test";
import assert from "node:assert/strict";
import { nextHostTimestamp, observeHostTimestamp } from "./host-clock.mjs";

test("host event timestamps are strictly increasing within a process", () => {
  const first = Date.parse(nextHostTimestamp());
  const second = Date.parse(nextHostTimestamp());
  const third = Date.parse(nextHostTimestamp());
  assert.ok(second > first);
  assert.ok(third > second);
});

test("restored authenticated history advances the host event clock", () => {
  const restoredAt = "2000-01-01T00:00:00.000Z";
  observeHostTimestamp(restoredAt);
  assert.ok(Date.parse(nextHostTimestamp()) > Date.parse(restoredAt));
});

test("invalid restored timestamps are rejected", () => {
  assert.throws(() => observeHostTimestamp("not-a-date"), /invalid/);
});
