# VILFORGE INFERNO R specialist team

## Team contract

VILFORGE now defines eight engineering specialist roles. They are specialist capabilities coordinated by the existing engineering pipeline, not eight independent autonomous agents or new model endpoints.

| Specialist | Responsibility | Required proof |
|---|---|---|
| AeroForge | Aerodynamics and aero balance | Evidence-linked downforce/drag hypotheses and speed/cornering comparisons |
| DynamicsForge | Tires, suspension, steering, braking and weight transfer | Deterministic cornering, braking and stability regressions |
| PowerForge | Powertrain, torque delivery, gearing and thermal behavior | Acceleration, speed and thermal comparisons |
| StructureForge | Chassis, mass distribution, rigidity and materials | Plausible mass/structure assumptions and handling regression |
| TelemetryForge | Lap timing, speed, braking, cornering and stability metrics | Reproducible baseline/candidate metric reports |
| SimForge | Deterministic simulation and parameter sweeps | Repeatable scenarios and regression evidence |
| VisualForge | 3D body, materials, lighting, cockpit and rendering | Desktop/mobile captures and frame-time evidence |
| TestForge | Adversarial and independent validation | Attempt to falsify claimed improvements and report regressions |

## DMP integration

DMP receives four bounded Mission-B workstreams, each combining two related specialists:

1. AeroForge + DynamicsForge
2. PowerForge + StructureForge
3. TelemetryForge + SimForge
4. VisualForge + TestForge

Each descriptor has stable sprint and engineering task IDs, an exact repository/base ref, an explicit source-path allowlist and a test-suite identity. The DMP bridge accepts only the registered key/path/suite combination. Work remains owner-scoped and checkpointed by DMP leases.

## VILFORGE handoffs

- VIE supplies provenance-checked observations. Video-only guesses cannot establish hidden physical parameters.
- QUADRA reviews source-bound proposals using all four configured providers; an incomplete panel remains pending.
- LBD separates observation, inference and unknowns; numeric candidates need units, methods, uncertainty and source records.
- FORGE changes remain isolated and require owner approval of the exact proposal.
- CONTINUUM must persist the relevant mission/task/source-bound stage receipts.
- GUARDIAN remains independent of QUADRA and blocks completion when its own review/audit evidence is unavailable or invalid.

## Runtime truth and activation boundary

The specialist roster and DMP task descriptors are implemented as orchestration metadata and bounded workstream handlers. The eight specialists are **not** independently runnable agents; no dedicated specialist-specific model workers are claimed by this change. DMP still uses the existing E.V.O. engineering proposal path and VILFORGE/QUADRA gates.

This change does not launch a DMP sprint, apply the staged CONTINUUM migration, enable hosted production flags, run paid provider calls, approve FORGE changes, promote the car baseline, merge, deploy or release. Those actions remain separately gated. DMP and specialist workstream execution must be reported only when a real persisted sprint and its task receipts are observed.
