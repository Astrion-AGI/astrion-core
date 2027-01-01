# ASTRION LBD Automotive Vehicle Builder

## Mission

Build and improve the ASTRION INFERNO RED virtual race car using **Little Big Data (LBD)** collected by VIE from small, carefully selected automotive-video samples. LBD means a collection of small, traceable evidence records—not a claim that a few video frames constitute a complete vehicle dataset.

The game remains a racing game: the usual circuit is the startup experience and the red hero car appears in the race. The 360° studio is an inspection tool, not a replacement startup screen.

## Pipeline

1. **VIE capture** — inspect permitted public playback or an owner-selected, already-authenticated shared video tab. Preserve source URL, source title, capture mode, timestamp type, frame dimensions and SHA-256. A capture offset must never be mislabeled as the video's playback timestamp.
2. **LBD extraction** — create one small observation record per useful frame or transcript segment. Keep raw observations separate from interpretations. Record what is visible, what is inferred, confidence, and what remains unknown.
3. **Evidence review** — reject records with missing provenance, invalid hashes/timestamps, unsupported claims, or unclear vehicle identity. Keep blocked/no-frame sessions as access outcomes, not as automotive evidence.
4. **Engineering synthesis** — group accepted records by vehicle, component, maneuver and context. Convert repeatable observations into parameter candidates with units, uncertainty, source-record IDs and an explicit evidence basis.
5. **Vehicle Builder** — map supported candidates to the existing Godot vehicle configuration. Never overwrite a known-good parameter merely because one clip suggests a different value. Unsupported parameters remain marked unknown or retain their documented game baseline.
6. **Simulation and iteration** — run deterministic handling, braking, acceleration, steering, stability and whole-race regressions. Compare candidate builds against the baseline and retain a change only when tests demonstrate an improvement without regressions.

## What video can and cannot establish

Video can support observations such as visible body configuration, wheel count, relative ride-height change, body roll, pitch, yaw, wheel slip cues, braking-light activation, steering input/output cues, and the sequence of driver actions—provided the relevant evidence is actually visible.

Video alone normally cannot establish exact engine torque, gear ratios, suspension geometry, spring/damper coefficients, tire compound, mass distribution, aerodynamic coefficients or braking force. Treat those as **unknown** unless supported by readable instrumentation, reliable specifications, telemetry, measurement, or a clearly documented engineering estimate.

Do not infer absolute speed, distance, acceleration or dimensions from pixels without a calibrated reference and a stated measurement method. Distinguish direct observation from model-based inference.

## LBD record contract

The companion `lbd-observation.schema.json` defines one evidence record. Store records as JSON objects (one per line in an eventual JSONL dataset), retaining stable record IDs and source provenance. `scripts/research/lbd_observation_validator.gd` enforces the core provenance/evidence rules at runtime, with `tests/lbd_observation_validator_regression.gd` covering valid records and common evidence-integrity failures. `scripts/research/vie_lbd_importer.gd` converts VIE `buildFrameLecture()` output into pending LBD records: analyzed visual samples retain frame hashes, player-time/capture-offset semantics, and explicit `context.cameraView` provenance when VIE supplies a recognized angle (`onboard`, `chase`, `trackside`, `pit`, `studio`, `gameplay_chase`, `front`, `front_three_quarter`, `side`, `opposite_side`, `rear_three_quarter`, `rear`, or `top`); missing or unrecognized labels remain `unknown`. Camera provenance is taken only from structured frame metadata, never guessed from video titles. Structured automotive observations are joined to the exact matching frame hash and timestamp (including visible-instrument measurements, units and methods), transcript segments remain transcript claims, and unverified frames are skipped. `scripts/research/vie_automotive_lbd_pipeline.gd` connects import and persistence in one local operation and reports imported, rejected, skipped and deduplicated counts. Imported records never self-approve. `scripts/research/lbd_dataset_store.gd` persists validated records to an append-only JSONL file under Godot `user://lbd/automotive-observations.jsonl`, deduplicates stable record IDs, rejects malformed records, and preserves the previous dataset if a write fails. No cloud upload is performed. `tests/vie_lbd_importer_regression.gd` and `tests/lbd_dataset_store_regression.gd` cover ingestion and local persistence. `scripts/research/lbd_vehicle_candidate_builder.gd` proposes parameter candidates only from accepted, directly observed, method-described readings with matching units across at least two independent video sources. It uses median aggregation and a bounded observed-range uncertainty estimate; pending, AI-interpreted, transcript-only, unit-mismatched or single-source data cannot calibrate the car. Candidate outputs remain `proposed` and never alter production physics. `tests/lbd_vehicle_candidate_builder_regression.gd` covers these constraints. `lbd-vehicle-parameter-candidate.schema.json` defines an auditable engineering candidate linked to one or more accepted observation IDs. Do not store credentials, cookies, private account data, or unapproved private footage.

Minimum acceptance rules:

- source URL is HTTPS and the capture mode is explicit;
- timestamp value is finite and timestamp type is explicit (`player_time`, `capture_offset`, or `transcript_time`);
- every frame record has a SHA-256 digest, MIME type and plausible dimensions;
- observation text is non-empty and confidence is between 0 and 1;
- every numeric measurement has a unit and a stated method;
- observed facts and inferred hypotheses are labelled separately;
- rejected/blocked/no-frame sources never enter the accepted evidence pool.

VIE's current session budget is bounded (up to five selected videos and six visual frames shared across a session). Accumulate evidence across multiple sessions; do not overstate coverage as continuous video review.

## First build sequence

1. Preserve the current INFERNO RED car, circuit startup and existing tests as the baseline.
2. Collect the first VIE automotive LBD batch from permitted footage: exterior configuration, corner entry/apex/exit, braking, acceleration and visible suspension/body response.
3. Review and accept only records with valid provenance.
4. Produce a first evidence ledger and a parameter-candidate report. If the batch does not support a physical parameter, leave it unknown.
5. Implement only evidence-supported changes in a separate candidate configuration. The existing `scripts/lab/bicycle_dynamics.gd` is explicitly a benchmark model, not the production controller; use it for isolated parameter experiments before deciding whether any validated result should affect the game controller.
6. Run the existing headless Godot regressions plus targeted parameter sweeps. Keep the current baseline available for direct comparison.
7. At a meaningful milestone, perform one short Galaxy A07 acceptance test; avoid repeated APK downloads for every iteration.

## Current status (2027-01-01)

- Existing INFERNO RED hero car and 360° inspection studio are present in the repository.
- The VIE sampled-video lecture implementation is under review in PR #530; YouTube playback is still blocked/unverified in the hosted runner, and Android screen-share capture has not yet been demonstrated on the founder's device.
- No verified automotive LBD batch has been accepted yet. The observation and parameter-candidate schemas establish the ingestion/engineering contract; they do not claim that VIE has already trained or calibrated the car.
- No production database, paid service, or external asset dependency is required for this initial pipeline.

## Definition of done

The first LBD-driven car iteration is complete only when the repository contains (a) accepted, provenance-checked LBD records, (b) a parameter-candidate report that links each change to those records and states uncertainty, (c) an isolated vehicle configuration, and (d) passing deterministic simulation/regression evidence against the preserved baseline.
