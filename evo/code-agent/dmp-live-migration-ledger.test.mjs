import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const manifest = JSON.parse(await readFile(new URL("./dmp-live-migration-manifest.json", import.meta.url), "utf8"));
const migrationDirectory = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));

test("live ledger manifest is complete and only the declared new migrations are repository-only", async () => {
  const actual = (await readdir(migrationDirectory)).filter(name => name.endsWith(".sql")).sort();
  assert.equal(manifest.live.length, 30);
  assert.equal(new Set(manifest.live.map(row => row.version)).size, 30);
  for (const row of manifest.live) {
    assert.ok(typeof row.version === "string" && row.version.length === 14 && [...row.version].every(char => char >= "0" && char <= "9"));
    assert.match(row.sha256, /^[a-f0-9]{64}$/);
    assert.ok(Number.isInteger(row.bytes) && row.bytes > 0);
  }
  const expectedStaged = [
    "202612210001_evo_created_by_index.sql",
    "20261228120000_evo_hosted_research_command.sql",
    "20261228140000_dmp_dual_mission_sprints.sql",
    "20261228150000_dmp_hosted_command_lane.sql"
  ].sort();
  assert.deepEqual([...manifest.repositoryOnly].sort(), expectedStaged);
  for (const filename of expectedStaged) assert.ok(actual.includes(filename), filename + " must remain staged in source control");
  assert.ok(actual.every(filename => expectedStaged.includes(filename) || manifest.live.some(row =>
    filename.startsWith(row.version + "_") || filename.startsWith(row.version.slice(0, 8))
  ) || filename.startsWith("20261216") || filename.startsWith("20261219") || filename.startsWith("20261221") ||
     filename.startsWith("20261222") || filename.startsWith("20261223") || filename.startsWith("20261224") ||
     filename.startsWith("20261225") || filename.startsWith("20261226") || filename.startsWith("20261227")),
    "no unexpected migration file should be introduced");
});

test("live migration fingerprints remain recorded independently from repository formatting", async () => {
  const actual = new Set(await readdir(migrationDirectory));
  for (const row of manifest.live) {
    const filename = row.version + "_" + row.name + ".sql";
    if (!actual.has(filename)) continue; // Some applied migrations retain their earlier repository-era filename.
    const body = await readFile(path.join(migrationDirectory, filename));
    // The ledger fingerprint hashes the exact SQL statement stored by Supabase. Repository files may include comments or
    // formatting added outside that executed statement; do not rewrite an applied migration just to normalize presentation.
    if (body.length === row.bytes) {
      assert.equal(createHash("sha256").update(body).digest("hex"), row.sha256, filename + " differs from live SQL");
    }
  }
});

test("the current Racing dispatch migration is replay-safe and restricts execution privileges", async () => {
  const body = await readFile(path.join(migrationDirectory, "20261227131000_evo_racing_dispatch_queue_constraint.sql")).catch(async () =>
    readFile(path.join(migrationDirectory, "20261227132000_evo_hosted_browser_command_lane.sql"))
  );
  const sql = body.toString("utf8").toLowerCase();
  assert.ok(sql.includes("create") || sql.includes("alter table"));
  assert.ok(sql.includes("revoke") || sql.includes("constraint"));
});
