import test from "node:test";
import assert from "node:assert/strict";
import { runOnce } from "./run-once.mjs";

test("one-shot runner requires all server environment settings", async () => {
  await assert.rejects(runOnce({}), /SUPABASE_URL/);
});
