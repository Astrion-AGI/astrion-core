import { createHash } from "node:crypto";

const PATHS = Object.freeze({
  "aero-dynamics": [
    "games/astrion-racing/scripts/lab/bicycle_dynamics.gd",
    "games/astrion-racing/scripts/research/lbd_vehicle_candidate_builder.gd",
    "games/astrion-racing/tests/bicycle_dynamics_regression.gd"
  ],
  "power-structure": [
    "games/astrion-racing/scripts/main.gd",
    "games/astrion-racing/tests/racing_regression.gd"
  ],
  "telemetry-simulation": [
    "games/astrion-racing/tests/racing_simulation.gd",
    "games/astrion-racing/tests/vehiclebody_benchmark.gd"
  ],
  "visual-validation": [
    "games/astrion-racing/scripts/spectral_gt_rs_studio.gd",
    "games/astrion-racing/tests/car_studio_regression.gd"
  ]
});

export const VILFORGE_SPECIALISTS = Object.freeze([
  { role: "AEROFORGE", discipline: "aerodynamics", responsibilities: ["downforce", "drag", "underbody airflow", "aero balance"], outputs: ["evidence-linked aerodynamic hypotheses", "parameter candidates with units and uncertainty"], validation: ["speed-band comparisons", "cornering stability", "drag/downforce trade-off"] },
  { role: "DYNAMICFORGE", discipline: "vehicle dynamics", responsibilities: ["tire grip", "suspension", "steering", "weight transfer", "braking"], outputs: ["handling model proposals", "measurable control and setup changes"], validation: ["corner entry/apex/exit", "braking distance", "stability and repeatability"] },
  { role: "POWERFORGE", discipline: "powertrain", responsibilities: ["torque delivery", "gearing", "acceleration", "cooling", "thermal behavior"], outputs: ["powertrain parameter proposals", "thermal and drivability constraints"], validation: ["acceleration bands", "top speed", "thermal stability"] },
  { role: "STRUCTUREFORGE", discipline: "vehicle structure", responsibilities: ["chassis", "mass distribution", "rigidity", "materials"], outputs: ["mass and structural assumptions", "balance constraints"], validation: ["mass-property consistency", "handling regression", "structural plausibility"] },
  { role: "TELEMETRYFORGE", discipline: "performance data", responsibilities: ["lap timing", "speed traces", "braking", "cornering", "stability metrics"], outputs: ["baseline/candidate metric reports", "reproducible telemetry summaries"], validation: ["unit consistency", "same-seed comparisons", "complete metric coverage"] },
  { role: "SIMFORGE", discipline: "simulation", responsibilities: ["deterministic simulation", "parameter sweeps", "scenario coverage", "regression automation"], outputs: ["repeatable experiment plans", "simulation and regression evidence"], validation: ["determinism", "baseline parity", "bounded test coverage"] },
  { role: "VISUALFORGE", discipline: "3D and rendering", responsibilities: ["body geometry", "materials", "lighting", "cockpit", "render performance"], outputs: ["visual implementation proposals", "desktop/mobile capture criteria"], validation: ["render captures", "frame-time budgets", "mobile readability"] },
  { role: "TESTFORGE", discipline: "independent validation", responsibilities: ["adversarial testing", "regression discovery", "physical plausibility", "acceptance criteria"], outputs: ["independent test reports", "blocker and regression findings"], validation: ["attempt to falsify claimed improvements", "no silent baseline promotion"] }
]);

export const VILFORGE_DMP_WORKSTREAMS = Object.freeze([
  { key: "vilforge-aero-dynamics", specialists: ["AEROFORGE", "DYNAMICFORGE"], objective: "Evaluate and improve INFERNO R aerodynamics and vehicle dynamics using only traceable evidence and isolated candidate changes.", suite: "code-agent" },
  { key: "vilforge-power-structure", specialists: ["POWERFORGE", "STRUCTUREFORGE"], objective: "Evaluate INFERNO R powertrain and structural assumptions, preserve unknowns, and propose evidence-bounded improvements.", suite: "code-agent" },
  { key: "vilforge-telemetry-simulation", specialists: ["TELEMETRYFORGE", "SIMFORGE"], objective: "Build repeatable INFERNO R telemetry comparisons, deterministic simulation coverage and baseline-versus-candidate metrics.", suite: "code-agent" },
  { key: "vilforge-visual-validation", specialists: ["VISUALFORGE", "TESTFORGE"], objective: "Improve INFERNO R visual quality while independently testing rendering, mobile performance and regressions.", suite: "browser-agent" }
]);

const ID = /^[a-z0-9][a-z0-9-]{7,63}$/;

export function createVilforgeSpecialistWorkstreams({
  sprintId,
  repository = "Astrion-AGI/astrion-core",
  baseRef = "main",
  context = "ASTRION INFERNO R specialist workstream coordinated by DMP through VILFORGE. VIE supplies provenance-checked observations; QUADRA reviews source-bound proposals; LBD records engineering decisions; FORGE requires exact owner approval; CONTINUUM records durable receipts; GUARDIAN remains independent and fail-closed. Do not claim a specialist is independently runnable unless its handler is registered."
} = {}) {
  if (typeof sprintId !== "string" || !ID.test(sprintId)) throw new Error("A stable DMP sprint ID is required.");
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error("Repository is invalid.");
  if (typeof baseRef !== "string" || !/^[A-Za-z0-9._/-]{1,120}$/.test(baseRef) || baseRef.includes("..") || baseRef.startsWith("-")) throw new Error("Base ref is invalid.");
  if (typeof context !== "string" || !context.trim() || context.length > 2500) throw new Error("DMP context is invalid.");
  const suffix = createHash("sha256").update(sprintId, "utf8").digest("hex").slice(0, 10);
  return VILFORGE_DMP_WORKSTREAMS.map(stream => ({
    sprintTaskId: stream.key + "-" + suffix,
    engineeringTaskId: "engineering-" + stream.key + "-" + suffix,
    workstreamKey: stream.key,
    objective: stream.objective,
    kind: "engineering_task",
    repository,
    baseRef,
    domain: "engineering",
    paths: [...PATHS[stream.key.replace("vilforge-", "")]],
    context: context.trim() + " Specialist roles: " + stream.specialists.join(", ") + ". All changes remain proposals until exact owner approval.",
    evidence: [],
    suite: stream.suite,
    dependencies: []
  }));
}

export const VILFORGE_SPECIALIST_POLICY = Object.freeze({
  missionId: "astrion-inferno-r",
  specialists: VILFORGE_SPECIALISTS.map(item => item.role),
  dmpWorkstreams: VILFORGE_DMP_WORKSTREAMS.map(item => item.key),
  dmpCoordinatesBoundedTasks: true,
  quadraReviewsProposals: true,
  vieEvidenceRequiredForEmpiricalClaims: true,
  lbdRequiresProvenanceAndUncertainty: true,
  forgeRequiresExactOwnerApproval: true,
  continuumRequired: true,
  guardianIndependentAndFailClosed: true,
  baselinePromotionAutomatic: false,
  paidFallback: false
});
