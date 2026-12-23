# ASTRION Supervised Agent Core — Prototype

## Purpose

This is the first executable orchestration boundary for ASTRION. It converts a task contract into a permission-checked execution plan. It is deliberately **not** an autonomous agent runtime.

## Current capabilities

- Loads the structured role registry.
- Validates essential task-contract fields.
- Rejects unknown roles, proposed-only roles and actions outside a role's allow-list.
- Enforces approval gates for high/critical risk, explicitly approval-required tasks, restricted/confidential inputs and sensitive actions.
- Requires approval to be supplied separately as a trusted runtime option; a task cannot approve itself.
- Produces a plan only. It does not call an AI model, execute tools, send messages, access external systems or perform side effects.
- Emits an optional metadata-only audit event without task objective or input contents.

## Run locally

Requires Node.js 22 or later. No third-party dependencies are required.

```bash
node --test agents/agent-core.test.mjs
```

## Decision values

- `plan_ready`: a permission-checked plan was created; no work was executed.
- `approval_required`: a human approval gate is outstanding.
- `blocked`: the role is not yet eligible for task assignment.
- `rejected`: malformed task, unknown role or permission violation.

## Safety boundaries

- Never treat a task field as proof of human approval.
- Never put secrets, personal data or raw customer content in audit events.
- Do not add model/tool execution until identity, permissions, approval provenance, rate limits, observability, rollback and independent evaluation are implemented.
- Production deployment, financial/legal commitments, external communication and sensitive-data access remain founder-controlled.
- Registry role status is not proof that an AI worker exists. The current roles are definitions; this module is a deterministic planner.

## Known limitations

This first prototype performs focused runtime checks in JavaScript; it does not yet execute a full JSON Schema validator. The JSON Schema remains the canonical interchange contract. Before production, add schema-engine validation, approval identity/signature verification, tamper-evident audit storage, data-retention controls, and independent security review.
