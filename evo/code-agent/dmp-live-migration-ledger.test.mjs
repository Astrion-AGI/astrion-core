import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const manifest = JSON.parse(await readFile(new URL("./dmp-live-migration-manifest.json", import.meta.url), "utf8"));
const migrationDirectory = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));

test("repository migrations map exactly to the live ledger plus thirteen explicitly staged files", async () => {
  const actual = (await readdir(migrationDirectory)).filter(name => name.endsWith(".sql")).sort();
  const expectedLive = manifest.live.map(row => row.version + "_" + row.name + ".sql").sort();
  const expected = [...expectedLive, ...manifest.repositoryOnly].sort();
  assert.equal(manifest.live.length, 36);
  assert.deepEqual(actual, expected);
  assert.equal(manifest.repositoryOnly.length, 13);
  assert.ok(manifest.repositoryOnly.includes("20261229100000_restore_authenticated_private_schema_usage.sql"));
  assert.ok(manifest.repositoryOnly.includes("20261229130000_evo_worker_presence_heartbeat.sql"));
  assert.ok(manifest.repositoryOnly.includes("20261229170000_add_video_research_command_queue.sql"));
  assert.ok(manifest.repositoryOnly.includes("20261228120000_evo_hosted_research_command.sql"));
});

test("every recovered live migration matches its recorded database statement SHA-256 and byte length", async () => {
  for (const row of manifest.live) {
    const filename = row.version + "_" + row.name + ".sql";
    const body = await readFile(path.join(migrationDirectory, filename));
    assert.equal(body.length, row.bytes, filename + " byte length differs from the live ledger");
    assert.equal(createHash("sha256").update(body).digest("hex"), row.sha256, filename + " differs from live SQL");
  }
});

test("staged hosted command constraint keeps workspace apply/test terminal-only", async () => {
  const sql = await readFile(path.join(migrationDirectory, "20261230110000_restore_research_and_dmp_command_allowlist.sql"), "utf8");
  const allowlist = sql.match(/command = ANY \(ARRAY\[([\s\S]*?)\]::text\[\]\)\s+OR\s+\(/);
  assert.ok(allowlist, "command constraint must contain a separately guarded terminal-only clause");
  assert.doesNotMatch(allowlist[1], /workspace_apply|workspace_test/);
  assert.match(sql, /command = ANY \(ARRAY\['workspace_apply','workspace_test'\]::text\[\]\)\s+AND status = ANY \(ARRAY\['completed','failed','dead_letter'\]::text\[\]\)/);
});

test("the duplicate Racing dispatch ledger entries are byte-identical and replay-safe by source identity", async () => {
  const first = await readFile(path.join(migrationDirectory, "20261226195737_evo_hosted_racing_dispatch.sql"));
  const second = await readFile(path.join(migrationDirectory, "20261227130913_evo_hosted_racing_dispatch.sql"));
  assert.deepEqual(second, first);
  const sql = first.toString("utf8").toLowerCase();
  assert.ok(sql.includes("create or replace function"));
  assert.ok(sql.includes("revoke all on function"));
  assert.ok(sql.includes("grant execute on function"));
});
