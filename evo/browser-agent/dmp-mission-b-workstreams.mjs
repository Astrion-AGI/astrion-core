import { createHash } from "node:crypto";

const ID = /^[a-z0-9][a-z0-9-]{7,63}$/;

// Mission B is a portfolio, not a second single-agent task. Every registered
// subsystem receives its own stable task, resource claims and test suite.
// All tasks currently execute through the verified E.V.O. worker; specialist
// names remain workstream scopes, not claims of independently runnable agents.
const STREAMS = Object.freeze([
  {
    key: "evo-orchestrator",
    objective: "Improve E.V.O. engineering orchestration, task planning and supervised execution.",
    paths: ["evo/code-agent/engineering-orchestrator.mjs", "evo/code-agent/orchestrator-agent.mjs"],
    suite: "code-agent"
  },
  {
    key: "dmp-runtime",
    objective: "Improve DMP scheduling, leases, recovery, fairness and parallel mission execution.",
    paths: ["evo/code-agent/dual-mission-runtime.mjs", "evo/code-agent/dual-mission-worker.mjs"],
    suite: "code-agent"
  },
  {
    key: "data-factory",
    objective: "Improve the reusable Data Factory and evidence-backed research ingestion pipeline.",
    paths: ["evo/browser-agent/data-factory.mjs", "evo/browser-agent/research-session.mjs"],
    suite: "browser-agent"
  },
  {
    key: "kse",
    objective: "Improve the Knowledge-to-Skills Engine, provenance and independent skill review.",
    paths: ["evo/code-agent/knowledge-skill-engine.mjs", "evo/code-agent/knowledge-skill-engine.test.mjs"],
    suite: "code-agent"
  },
  {
    key: "vie",
    objective: "Improve VIE video understanding, timestamped evidence and observation quality.",
    paths: ["evo/browser-agent/video-research-session.mjs", "evo/browser-agent/video-research.mjs"],
    suite: "browser-agent"
  },
  {
    key: "quadra-coordination",
    objective: "Improve QUADRA provider coordination, consensus quality and evidence-bound review.",
    paths: ["evo/code-agent/vilforge-quadra.mjs", "evo/code-agent/vilforge-quadra.test.mjs"],
    suite: "code-agent"
  },
  {
    key: "continuum-ledger",
    objective: "Improve CONTINUUM mission checkpoints, durable ledger integrity and recovery continuity.",
    paths: ["evo/code-agent/vilforge-continuum.mjs", "evo/code-agent/vilforge-continuum-store.mjs"],
    suite: "code-agent"
  },
  {
    key: "guardian-integrity",
    objective: "Improve independent GUARDIAN review receipts, verification and fail-closed oversight.",
    paths: ["evo/code-agent/vilforge-guardian-review.mjs", "evo/security/dmp-guardian-worker.mjs"],
    suite: "code-agent"
  },
  {
    key: "capability-registry",
    objective: "Keep the ASTRION capability registry accurate and distinguish implemented, runnable and documented-only roles.",
    paths: ["evo/code-agent/astrion-agent-registry.mjs"],
    suite: "code-agent"
  },
  {
    key: "vilforge-specialists",
    objective: "Improve VILFORGE specialist boundaries, task contracts and VIE-to-LBD-to-FORGE coordination.",
    paths: ["evo/code-agent/vilforge-specialist-team.mjs", "evo/code-agent/vilforge-specialist-team.test.mjs"],
    suite: "code-agent"
  },
  {
    key: "vilforge-aero-dynamics",
    objective: "Improve INFERNO R aero and vehicle dynamics using measured, repeatable engineering evidence.",
    paths: ["games/astrion-racing/scripts/lab/bicycle_dynamics.gd", "games/astrion-racing/scripts/research/lbd_vehicle_candidate_builder.gd", "games/astrion-racing/tests/bicycle_dynamics_regression.gd"],
    suite: "code-agent"
  },
  {
    key: "vilforge-power-structure",
    objective: "Improve INFERNO R powertrain, mass distribution and structural engineering with regression evidence.",
    paths: ["games/astrion-racing/scripts/main.gd", "games/astrion-racing/tests/racing_regression.gd"],
    suite: "code-agent"
  },
  {
    key: "vilforge-telemetry-simulation",
    objective: "Improve INFERNO R telemetry, deterministic simulation and performance benchmarking.",
    paths: ["games/astrion-racing/tests/racing_simulation.gd", "games/astrion-racing/tests/vehiclebody_benchmark.gd"],
    suite: "code-agent"
  },
  {
    key: "vilforge-visual-validation",
    objective: "Improve INFERNO R visual quality and repeatable studio/render validation.",
    paths: ["games/astrion-racing/scripts/spectral_gt_rs_studio.gd", "games/astrion-racing/tests/car_studio_regression.gd"],
    suite: "browser-agent"
  }
]);

export function createMissionBWorkstreamDescriptors({
  sprintId,
  repository = "Astrion-AGI/astrion-core",
  baseRef = "main",
  context = "Mission B portfolio. Preserve founder delivery capacity, Law Zero, owner approval gates and evidence-backed checkpoints. Each workstream is a bounded E.V.O.-executed task; named specialists are not assumed to be independently runnable.",
  evidence = []
} = {}) {
  if (typeof sprintId !== "string" || !ID.test(sprintId)) throw new Error("Mission-B plan requires a stable DMP sprint ID.");
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error("Mission-B plan repository is invalid.");
  if (typeof baseRef !== "string" || !/^[A-Za-z0-9._/-]{1,120}$/.test(baseRef) || baseRef.includes("..") || baseRef.startsWith("-")) throw new Error("Mission-B plan base ref is invalid.");
  if (typeof context !== "string" || !context.trim() || context.length > 2500) throw new Error("Mission-B plan context is invalid.");
  if (!Array.isArray(evidence) || evidence.length > 12 || evidence.some(item => typeof item !== "string" || !item.trim() || item.length > 700)) throw new Error("Mission-B plan evidence is invalid.");
  const suffix = createHash("sha256").update(sprintId, "utf8").digest("hex").slice(0, 10);
  return STREAMS.map(stream => ({
    sprintTaskId: "mission-b-" + stream.key + "-" + suffix,
    workstreamKey: stream.key,
    engineeringTaskId: "engineering-" + stream.key + "-" + suffix,
    objective: stream.objective,
    kind: "engineering_task",
    repository,
    baseRef,
    domain: "engineering",
    paths: [...stream.paths],
    context: context.trim(),
    evidence: [...evidence],
    suite: stream.suite,
    dependencies: []
  }));
}

export const DMP_MISSION_B_WORKSTREAM_KEYS = Object.freeze(STREAMS.map(stream => stream.key));
export const DMP_MISSION_B_WORKSTREAM_COUNT = STREAMS.length;
