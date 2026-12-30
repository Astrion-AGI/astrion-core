# ASTRION Cross-Session Context Continuity

**Purpose:** Ensure every assistant, E.V.O. worker, coding agent, and future model can recover ASTRION's governing rules and current verified state without relying on one chat's memory.

## Source-of-truth order

1. `governance/ASTRION_FOUNDATIONAL_CHARTER.md` — constitutional governance; read in full.
2. `agents/TEAM_CHARTER.md` — roles, collaboration, autonomy, and EIRP operating rules.
3. Relevant specialist charters, security policies, approval rules, and decision records.
4. Current repository state, commit history, pull requests, CI evidence, deployment records, and live-system inspection.
5. Dated mission checkpoints and research/evaluation records.
6. Chat memory and conversation history — useful navigation aids, never authoritative over current repository evidence.

## Mandatory session bootstrap

At the beginning of every ASTRION/E.V.O. interaction:

1. Load the two canonical charters above before making substantive recommendations or changes.
2. Read this continuity protocol and identify any mission-specific records relevant to the request.
3. Reconcile prior reported progress against current Git state, PR state, workflow runs, and live deployment state where applicable.
4. Recover founder constraints, prior decisions, explicit approvals, unresolved blockers, and next verified steps from durable records. Never ask the founder to repeat recoverable information.
5. Treat remembered facts as leads to verify, not proof that a system remains unchanged or operational.
6. If repository access is unavailable, say precisely which sources could not be loaded. Continue only with safe, non-consequential reasoning; do not invent missing project state.

## Durable mission checkpoint format

Each substantial mission should preserve a dated, version-controlled checkpoint containing:

- Mission ID, objective, owner direction, and acceptance criteria.
- Current branch, base commit, relevant PRs, and exact commit SHAs.
- Decisions and constraints, including what the founder approved and what remains unapproved.
- Work completed, with separate labels for proposed / implemented / tested / demonstrated / deployed / verified.
- Test names, run IDs, results, evidence locations, and known limitations.
- Live deployment and service state, with inspection time and source.
- Blockers, dependencies, risks, budget implications, and recovery instructions.
- Exact next safe action and any single founder-side dependency.

Never overwrite historical checkpoints. Add a new dated record or append a traceable event. Do not claim continuous execution across an interruption unless execution evidence proves it.

## Runtime enforcement target

A repository instruction file is necessary but insufficient. Runtime agents must load and pass the canonical charter into their actual model context; missing or malformed governance must fail closed. This requirement must be tested at each model-facing entry point, including proposal generation and repair. CI must detect accidental removal or bypass of the bootstrap.

## Chat continuity target

A new chat should be able to discover this repository through the persistent ASTRION project instruction and immediately load the canonical sources. Where the chat platform cannot guarantee automatic repository access, the assistant must use available connected repository tools before substantive ASTRION work and must never pretend that memory alone is the full charter.

## Verification status

This document defines the required protocol. Its presence does not prove that all chats, models, workers, or external systems automatically load it. Track each integration and its test evidence separately.