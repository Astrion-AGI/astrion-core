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
  const signatures = new Map([
    ["evo_create_dmp_sprint", "jsonb"],
    ["evo_get_dmp_sprint", "text"],
    ["evo_update_dmp_sprint", "text, integer, jsonb"],
    ["evo_list_active_dmp_sprints", "integer"],
    ["evo_get_dmp_guardian_audit_records", "text"],
    ["evo_append_dmp_guardian_audit", "text, text, jsonb, text"]
  ]);
  for (const [name, signature] of signatures) {
    const start = sprintSql.indexOf("CREATE OR REPLACE FUNCTION public." + name);
    assert.notEqual(start, -1, name + " must exist");
    const end = sprintSql.indexOf("$$;", start);
    assert.notEqual(end, -1, name + " must have a closed function body");
    const definition = sprintSql.slice(start, end + 3);
    assert.match(definition, /SECURITY DEFINER/i);
    assert.match(definition, /SET search_path = pg_catalog, private(?:, auth)?/i);
    assert.ok(definition.includes("auth.role()") && definition.includes("service_role"), name + " must enforce service-role identity");
    const revoke = "REVOKE ALL ON FUNCTION public." + name + "(" + signature + ") FROM PUBLIC, anon, authenticated;";
    const grant = "GRANT EXECUTE ON FUNCTION public." + name + "(" + signature + ") TO service_role;";
    assert.ok(sprintSql.includes(revoke), name + " must revoke public/API execution");
    assert.ok(sprintSql.includes(grant), name + " must grant only service-role execution");
  }
});

test("DMP commands are hosted-controller eligible and excluded from Codespace claiming", () => {
  const controllerStart = commandSql.indexOf("CREATE OR REPLACE FUNCTION public.evo_claim_controller_command");
  const codespaceStart = commandSql.indexOf("CREATE OR REPLACE FUNCTION public.evo_claim_command");
  assert.notEqual(controllerStart, -1);
  assert.notEqual(codespaceStart, -1);
  const controller = commandSql.slice(controllerStart);
  const codespace = commandSql.slice(codespaceStart, controllerStart);
  assert.ok(codespace.includes("command <> ALL(lifecycle_commands || controller_commands)"), "Codespace lane must exclude the controller command allowlist");
  for (const command of ["dmp_start", "dmp_resume", "dmp_status"]) {
    assert.ok(controller.includes("'" + command + "'"), command + " must be controller-allowlisted");
    assert.ok(codespace.includes("'" + command + "'"), command + " must be explicitly excluded through controller_commands");
  }
});
