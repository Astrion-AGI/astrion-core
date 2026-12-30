import { createCapabilityRegistry } from "./dual-mission-runtime.mjs";

const DOCUMENTED_ONLY_ROLES = Object.freeze([
  "FORGE", "SENTINEL", "NOVA", "LEDGER", "ATLAS", "PULSE"
]);

export function createAstrionRuntimeCapabilityRegistry({
  evoWorkerRunnable = false,
  revision = 1,
  updatedAt = new Date().toISOString()
} = {}) {
  if (typeof evoWorkerRunnable !== "boolean") throw new Error("E.V.O. runtime availability must be explicit.");
  const entries = [{
    role: "EVO",
    implemented: true,
    runnable: evoWorkerRunnable,
    entrypoint: "evo/browser-agent/control-worker.mjs",
    capabilities: [
      "supervised_browser_control",
      "read_only_public_research",
      "read_only_browser_inspection",
      "engineering_task_orchestration",
      "product_engineering_proposals",
      "racing_engineering_proposals",
      "coordinated_code_proposals",
      "multi_provider_ai_coordination",
      "domain_skill_registry",
      "evidence_record_pipeline",
      "provenance_verified_knowledge_base",
      "knowledge_to_skill_proposals",
      "independent_skill_review",
      "bounded_autonomous_code_proposals",
      "sentry_supervised_continuous_worker",
      "codespaces",
      "github_actions"
    ]
  }, {
    role: "ORCHESTRATOR",
    implemented: true,
    runnable: false,
    entrypoint: "evo/code-agent/orchestrator-agent.mjs",
    capabilities: [
      "mission_dag_validation",
      "dual_mission_sprint_planning",
      "dependency_aware_scheduling_preview",
      "resource_conflict_avoidance",
      "founder_capacity_reservation",
      "bounded_agent_role_selection"
    ]
  }, ...DOCUMENTED_ONLY_ROLES.map(role => ({
    role,
    implemented: false,
    runnable: false,
    entrypoint: null,
    capabilities: []
  }))];
  return createCapabilityRegistry(entries, { revision, updatedAt });
}

export const ASTRION_RUNTIME_AGENT_POLICY = Object.freeze({
  implementedAgentRoles: Object.freeze(["EVO", "ORCHESTRATOR"]),
  documentedOnlyRoles: DOCUMENTED_ONLY_ROLES,
  guardianIsIndependentOversightNotADelegatedAgent: true,
  orchestratorRuntimeNotYetHosted: true
});
