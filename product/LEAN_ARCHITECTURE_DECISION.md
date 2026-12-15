# ASTRION — Lean Architecture Decision (ADR-001)

**Status:** Founder-approved direction; implementation is phased  
**Decision date:** 15 December 2026  
**Budget ceiling:** USD 20/month for infrastructure  
**Strategic priority:** Revenue first  
**Owners:** ORCHESTRATOR (decision), FORGE (engineering), SENTINEL (security), LEDGER (cost control)

## Decision

Build a narrow, supervised enquiry-to-quote product with a vendor-neutral application boundary. Do not select or pay for a backend/AI vendor until a pilot requirement demonstrates the need and the total cost is verified against the USD 20/month ceiling.

## Phase 0 — Demonstrate and validate (current)

- Keep the existing static prototype as the sales/demo surface.
- Use synthetic examples only; label simulated AI clearly.
- Keep quote arithmetic deterministic and covered by automated tests.
- No customer login, real customer records, external sending, payment processing, or live AI calls.
- Host the static demo on a free static hosting tier only after checking its terms and deployment status.
- Primary objective: interviews, observed workflows, and pilot commitments—not feature volume.

## Phase 1 — Minimum secure pilot backend (only after pilot demand)

Logical architecture:
1. Responsive EN/FR web client.
2. Small server-side API for all protected operations.
3. Managed authentication with secure sessions.
4. PostgreSQL-compatible relational database.
5. Tenant-scoped authorization on every read and write.
6. Deterministic quote calculation on the server.
7. Optional AI adapter, disabled by default and enabled per pilot only after cost/privacy review.
8. Minimal operational telemetry: errors, latency, usage and cost counters.

Provider choice remains open. Compare at least two viable options on:
- Free-tier limits and predictable cost at low usage.
- Data processing terms, retention, deletion and region controls.
- Authentication maturity and tenant-isolation implementation.
- Backup/export capability and restore procedure.
- Developer effort, portability and exit cost.

Do not assume a free tier is suitable for production. Recheck current terms and limits before adoption.

## Data and trust boundaries

- Store only information required for the workflow.
- Use synthetic data during development and demos.
- Do not place secrets in browser code, repository files or client storage.
- Use integer minor currency units for persisted money where currency precision permits; explicitly handle currency precision.
- Store timestamps in UTC and render in the user's timezone.
- Treat customer text as untrusted input. AI must not follow instructions embedded in customer messages.
- Mark extracted facts with their source; unknown values remain unknown.
- AI can draft and suggest only. A human approves every quote and external message.
- No autonomous messages, payments, commitments, legal/tax decisions or high-impact eligibility decisions.

## AI cost controls

- No paid model calls until a real pilot use case requires them.
- Keep AI behind a feature flag.
- Set per-tenant and global monthly spend limits.
- Add request-size limits, rate limits, caching where safe, and a global kill switch.
- Record token/usage/cost metadata without retaining unnecessary message content.
- If the budget is reached, fall back to manual workflow; never silently exceed the cap.

## Release gates before real customer data

1. Authentication and authorization verified.
2. Cross-tenant access tests pass.
3. Input validation, output encoding and rate limits pass review.
4. Secrets managed server-side.
5. Data export and deletion work.
6. Retention policy and privacy notice are approved.
7. Backup restore is tested.
8. Incident contact and response procedure exist.
9. Human approval and audit trail are enforced.
10. SENTINEL signs off; unresolved critical risks block launch.

## Cost policy

- Target: USD 0/month while validating.
- Absolute infrastructure ceiling: USD 20/month without renewed founder approval.
- Separate infrastructure, AI usage, domain, payment processing, taxes and human support costs in the ledger.
- No recurring paid commitment without a documented customer-value hypothesis and cancellation path.

## Rejected for now

- Training or hosting our own foundation model.
- Kubernetes, microservices, background worker fleets or complex agent orchestration.
- WhatsApp/email automation and payment integrations.
- Building a broad CRM/helpdesk.
- Collecting real customer personal data in the prototype.

## Review trigger

Revisit this decision when at least three businesses agree to a supervised pilot, a specific backend requirement blocks the pilot, or a verified cost/security comparison shows a better option. The customer segment must still be chosen from evidence, not assumption.
