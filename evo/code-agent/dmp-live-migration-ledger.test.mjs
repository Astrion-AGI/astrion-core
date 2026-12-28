import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";

const manifest = JSON.parse(await readFile(new URL("./dmp-live-migration-manifest.json", import.meta.url), "utf8"));
const migrationDirectory = new URL("../../supabase/migrations/", import.meta.url);

test("repository migrations map exactly to the live ledger plus three explicitly staged files", async () => {
  const actual = (await readdir(migrationDirectory)).filter(name => name.endsWith(".sql")).sort();
  const expectedLive = manifest.live.map(row => row.version + "_" + row.name + ".sql").sort();
  const expected = [...expectedLive, ...manifest.repositoryOnly].sort();
  assert.equal(manifest.live.length, 30);
  assert.deepEqual(actual, expected);
  assert.equal(manifest.repositoryOnly.length, 3);
});

test("every recovered live migration matches its recorded database statement SHA-256 and byte length", async () => {
  for (const row of manifest.live) {
    const filename = row.version + "_" + row.name + ".sql";
    const body = await readFile(new URL(filename, migrationDirectory));
    assert.equal(body.length, row.bytes, filename + " byte length differs from the live ledger");
    assert.equal(createHash("sha256").update(body).digest("hex"), row.sha256, filename + " differs from live SQL");
  }
});

test("the duplicate Racing dispatch ledger entries are byte-identical and replay-safe by source identity", async () => {
  const first = await readFile(new URL("20261226195737_evo_hosted_racing_dispatch.sql", migrationDirectory));
  const second = await readFile(new URL("20261227130913_evo_hosted_racing_dispatch.sql", migrationDirectory));
  assert.deepEqual(second, first);
  const sql = first.toString("utf8").toLowerCase();
  assert.ok(sql.includes("create or replace function"));
  assert.ok(sql.includes("revoke all on function"));
  assert.ok(sql.includes("grant execute on function"));
});
