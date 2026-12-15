# ASTRION — AI Agents Department

## Purpose
Build a coordinated, specialised and auditable AI-agent capability that supports ASTRION's international product, research and human-benefit mission.

## Source of truth
- [Team charter](TEAM_CHARTER.md) — mission, responsibilities and shared operating rules.
- [Global agent operating model](GLOBAL_AGENT_OPERATING_MODEL.md) — specialist responsibilities, decision rights and phased activation.
- [Agent implementation roadmap](AGENT_IMPLEMENTATION_ROADMAP.md) — staged path from documented roles to supervised workflows.
- [Agent quality standard](AGENT_QUALITY_STANDARD.md) — scorecards, release gates, adversarial testing and continuous improvement.
- [Agent registry](agent-registry.json) — structured role IDs, allowed/prohibited actions and lifecycle status.
- [Task contract schema](task-contract.schema.json) — required fields, risk classification and approval constraints for agent work packets.\n- [Synthetic evaluation cases](evaluations/core-agent-cases.json) — starter adversarial and domain test scenarios, explicitly not yet evaluated.\n- [Registry validator](validate-registry.mjs) and [regression tests](validate-registry.test.mjs) — automated checks on registry integrity, approval boundaries, task schema and evaluation dataset.

## Current status
The repository documents 16 specialist roles. The initial seven roles are documented; additional specialist roles are proposed. The registry and validation utility are code artifacts, but they do not execute agents or provide an autonomous runtime.

## Operating principles
- Specialised responsibilities with one accountable owner per task.
- Human approval for external communication, financial/legal commitments, sensitive-data access and production releases.
- Evidence-backed outputs; no fabricated sources, customers, research or impact claims.
- Continuous evaluation, independent review and least-privilege tools.
- Efficient resource use: add, combine or retire roles according to demonstrated value.
