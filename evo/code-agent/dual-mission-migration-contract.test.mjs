import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sprintSql = await readFile(new URL("../../supabase/migrations/20261228140000_dmp_dual_mission_sprints.sql", import.meta.url), "utf8");
const commandSql = await readFile(new URL("../../supabase/migrations/20261228150000_dmp_hosted_command_lane.sql", import.meta.url), "utf8");

test("DMP tables remain private, RLS-enabled and unavailable to API/service roles", () => {
  for (const table of ["evo_dmp_sprints", "evo_dmp_sprint_events", "evo_dmp_guardian_audit_records"]) {
    assert.ok(sprintSql.includes("CREATE TABLE IF NOT EXISTS private." + table));
    assert.ok(sprintSql.includes("ALTER TABLE private." + table + " ENABLE ROW LEVEL SECURITY"));
    assert.ok(sprintSql.includes("REVOKE ALL ON private." + table + " FROM PUBLIC, anon, authenticated"));
    assert.ok(sprintSql.includes("REVOKE ALL ON private." + table + " FROM service_role"));
  }
});

test("each DMP persistence RPC is service-role-only and pins search_path", () => {
  const names = [
    "evo_create_dmp_sprint", "evo_get_dmp_sprint", "evo_update_dmp_sprint",
    "evo_list_active_dmp_sprints", "evo_get_dmp_guardian_audit_records",
    "evo_append_dmp_guardian_audit"
  ];
  for (const name of names) {
    const start = sprintSql.indexOf("CREATE OR REPLACE FUNCTION public." + name);
    assert.notEqual(start, -1, name + " must exist");
    const end = sprintSql.indexOf("$$;", start);
    assert.notEqual(end, -1, name + " must have a closed function body");
    const definition = sprintSql.slice(start, end + 3);
    assert.match(definition, /SECURITY DEFINER/i);
    assert.match(definition, /SET search_path = pg_catalog, private(?:, auth)?/i);
    assert.match(definition, /auth\.role\(\)[\s\S]*?service_role/i);
    const grants = sprintSql.slice(end + 3, end + 1200);
    assert.match(grants, new RegExp("REVOKE ALL ON FUNCTION public\\." + name + "\\\\("));
    assert.match(grants, /FROM PUBLIC, anon, authenticated/);
    assert.match(grants, new RegExp("GRANT EXECUTE ON FUNCTION public\\." + name + "\\\\("));
    assert.match(grants, /TO service_role/);
  }
});

test("DMP commands are routed to the hosted controller, never the Codespace worker", () => {
  const controllerStart = commandSql.indexOf("CREATE OR REPLACE FUNCTION public.evo_claim_controller_command");
  const codespaceStart = commandSql.indexOf("CREATE OR REPLACE FUNCTION public.evo_claim_command");
  assert.notEqual(controllerStart, -1);
  assert.notEqual(codespaceStart, -1);
  const controller = commandSql.slice(controllerStart);
  const codespace = commandSql.slice(codespaceStart, controllerStart);
  for (const command of ["dmp_start", "dmp_resume", "dmp_status"]) {
    assert.ok(controller.includes("'" + command + "'"), command + " must be controller-allowlisted");
    assert.ok(!codespace.includes("'" + command + "'"), command + " must not be claimed by Codespace worker");
  }
});
