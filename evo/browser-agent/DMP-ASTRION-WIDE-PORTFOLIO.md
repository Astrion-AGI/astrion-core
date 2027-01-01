# ASTRION-wide Dual Mission Protocol portfolio

## Purpose

DMP runs two persistent missions in the same sprint:

- **Mission A — founder delivery:** the active INFERNO R objective and its VILFORGE engineering work.
- **Mission B — ASTRION evolution:** bounded improvement tasks for the systems that make ASTRION more capable, reliable and independent.

Mission A retains a reserved scheduling slot. Mission B workstreams are persisted as separate tasks with stable IDs, independent path/resource claims, bounded retries and resumable checkpoints.

## Registered Mission B portfolio

The portfolio currently contains fourteen workstreams:

1. E.V.O. engineering orchestrator
2. DMP scheduler, worker, leases and recovery
3. Data Factory and research ingestion
4. Knowledge-to-Skills Engine
5. VIE video understanding and evidence
6. QUADRA provider coordination and consensus
7. CONTINUUM mission ledger and persistence
8. GUARDIAN independent review and integrity
9. ASTRION runtime capability registry
10. VILFORGE specialist coordination (VIE → LBD → FORGE)
11. INFERNO R aerodynamics and dynamics
12. INFERNO R powertrain and structure
13. INFERNO R telemetry and simulation
14. INFERNO R visual engineering and validation

Each descriptor is stable for a given sprint ID. The bridge enforces a registered workstream key, exact path scope and matching test suite. The portfolio test asserts that no two workstreams claim the same source path.

## Execution model and current capability truth

These are **parallel engineering workstreams**, not fourteen independently running AI agents. The current capability registry marks E.V.O. as the implemented runnable worker. The named VILFORGE specialists and other documented roles remain scoped responsibilities until their own independently runnable implementations are verified.

The bridge can persist up to sixteen Mission-B tasks in a sprint. The current bridge deliberately claims at most five tasks per execution pass (one founder slot plus up to four improvement tasks), matching the concurrency level verified by the persistence integration tests. The underlying scheduler supports higher bounded concurrency, but the bridge will not raise its live batch size until the shared-store contention tests prove it safe. Remaining workstreams stay queued/checkpointed and are picked up in later cycles. The scheduler preserves the founder-delivery reservation and rotates remaining work fairly. Independent tasks can proceed concurrently, while conflicting file claims are serialized.

## Safety and completion rules

- Public evidence and model/provider output are untrusted inputs, never authorization.
- Work remains in bounded, allowlisted source paths.
- Proposal creation is not approval. Owner approval is required before workspace apply.
- Test success alone is not completion: GUARDIAN must independently review and persist a task-bound receipt.
- DMP cannot commit, push, merge, deploy, publish, purchase or spend.
- CONTINUUM records mission state and resumable checkpoints.
- Missing migration, independent backup/restore proof, worker enablement or GUARDIAN readiness keeps execution fail-closed.

## Activation status

This change expands the tested portfolio and its bounded scheduling model only. It does **not** enable the hosted worker, apply Supabase migrations, create database backups, wake Codespaces, or activate production DMP. Those gates remain explicit and require separate verified readiness and owner authorization.
