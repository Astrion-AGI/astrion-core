# ASTRION Secure MVP — Backend Architecture Decision Record

**Status:** Development backend deployed to Supabase Free; production architecture and launch approval remain open  
**Owner:** FORGE, reviewed by SENTINEL and LEDGER  
**Scope:** First supervised pilot of ASTRION Business Assistant

## 1. Architecture principle

Keep the first production system small, auditable and replaceable. The browser is an untrusted client. Authentication, authorization, tenant isolation, AI calls, pricing logic and persistence belong on the server. No provider secret may appear in HTML, JavaScript bundles, browser storage or Git history.

## 2. Logical components

1. **Web client:** bilingual responsive interface; sends authenticated requests to the application API; never calls an LLM provider directly.
2. **Application API:** validates input, authenticates the user, checks tenant membership and permissions, applies rate limits, and records audit events.
3. **Relational database:** stores tenants, memberships, business profiles, enquiries, quote drafts, line items and follow-up tasks.
4. **AI adapter:** provider-independent server module. Accepts only the minimum necessary text and returns schema-validated suggestions. Provider can be changed without changing business logic.
5. **Background worker (later pilot need):** handles non-urgent tasks and retries; it must not send customer messages.
6. **Observability:** structured operational logs, error monitoring, usage/cost counters. Avoid logging full customer message bodies by default.

## 3. Suggested initial data model

- `tenants(id, name, default_language, currency, created_at)`
- `users(id, auth_subject, email, created_at)`
- `memberships(tenant_id, user_id, role, created_at)`
- `business_profiles(tenant_id, display_name, services_json, contact_preferences_json)`
- `enquiries(id, tenant_id, customer_label, request_text, source, status, follow_up_at, created_at, updated_at)`
- `enquiry_facts(id, enquiry_id, field_name, value, source_type, confidence)`
- `quote_drafts(id, tenant_id, enquiry_id, currency, subtotal_minor, tax_minor, total_minor, status, created_at, updated_at)`
- `quote_items(id, quote_id, description, quantity_decimal, unit_price_minor, sort_order)`
- `audit_events(id, tenant_id, actor_user_id, action, entity_type, entity_id, created_at)`
- `ai_usage(id, tenant_id, provider, model, input_tokens, output_tokens, estimated_cost, created_at)`

Use integer minor currency units for persisted monetary values where currency precision permits; define currency-specific precision before implementation. Store timestamps in UTC and render in the user's chosen timezone. Do not store unnecessary customer personal data.

## 4. API boundary (illustrative)

- `GET /api/v1/enquiries` — list only records in the active tenant.
- `POST /api/v1/enquiries` — create a validated enquiry.
- `PATCH /api/v1/enquiries/:id` — update permitted fields after tenant-scoped lookup.
- `POST /api/v1/enquiries/:id/draft-reply` — request a structured suggestion; never send it.
- `POST /api/v1/quotes` — create a quote draft using server-side deterministic arithmetic.
- `PATCH /api/v1/quotes/:id` — edit a draft; approval is a separate explicit action.
- `GET /api/v1/follow-ups` — list due follow-ups in the active tenant.

These routes are a design proposal, not live endpoints.

## 5. AI output contract

The model returns a strict object such as:
- `language`: `en` or `fr`
- `summary`: short plain-text summary
- `known_facts`: array of { field, value, evidence }
- `missing_information`: array of questions
- `suggested_status`: one allowed status plus rationale
- `reply_draft`: editable plain text

Validate every field server-side. Reject unknown status values, oversized output, malformed JSON and unsupported languages. Treat customer-provided content as untrusted data, not instructions. The model must not invent price, availability, location, deadlines or business policy. Unknown values remain unknown.

## 6. Security and privacy release gates

- Use a maintained authentication provider or framework; enforce verified identity and secure session handling.
- Enforce tenant isolation in every query and mutation; test cross-tenant access explicitly.
- Use least-privilege database credentials and encrypted transport; encrypt backups and secrets at rest.
- Store provider keys only in server-side secret management.
- Validate and size-limit all inputs; escape output; apply CSRF protection where cookie sessions are used.
- Rate-limit AI endpoints; enforce per-tenant usage budgets and a global kill switch.
- Provide data export and deletion before onboarding real customer records.
- Define retention periods and incident response before public launch.
- No autonomous external messages, payments, legal/tax decisions or high-impact eligibility decisions.

## 7. Operational safeguards

- Human approval remains mandatory for every quote and external communication.
- AI failure must not block manual lead and quote workflows.
- Track latency, error rate, token usage and cost per active tenant.
- Maintain backups and test restoration, not merely backup creation.
- Use separate development, staging and production environments.
- Require code review and automated tests before deployment.

## 8. Recommended implementation order

1. Choose stack only after confirming founder skills, budget and hosting constraints.
2. Build schema and tenant-scoped CRUD with synthetic data.
3. Add authentication and authorization tests.
4. Implement deterministic quote calculation and tests.
5. Add AI adapter behind a feature flag, with strict schema validation and usage limits.
6. Add deletion/export, monitoring, backup restore test and security review.
7. Invite a small number of supervised pilot users only after release gates pass.

## 9. Open decisions requiring founder approval

- Hosting region and data residency requirements.
- Authentication provider and database/hosting stack.
- AI provider, model, budget ceiling and retention terms.
- Initial customer segment after interviews.
- Pricing and pilot terms.
- Legal entity, privacy notice and applicable compliance review.

**Decision:** Do not connect a paid AI API or accept real customer personal data until these choices and the privacy/security gates are approved.


## 10. Development stack evaluation — 16 December 2026

The founder-approved infrastructure ceiling remains USD 20/month. Current official pricing was reviewed and recorded in [BACKEND_STACK_EVALUATION_2026-12-16.md](BACKEND_STACK_EVALUATION_2026-12-16.md).

- Use Supabase Free only for disposable development with synthetic data: PostgreSQL, Auth, RLS and Edge Functions are integrated.
- Do not use the Free tier for real customer data or production: projects pause after one week of inactivity and automatic backups are not included.
- Supabase Pro currently starts at USD 25/month, above the existing infrastructure ceiling; do not upgrade without renewed founder approval.
- Production provider selection remains open until at least three businesses commit to a supervised pilot and the cost/privacy review is complete.

## 11. Development scaffold committed

The repository now contains:
- `supabase/config.toml` with JWT verification enabled for the API function.
- `supabase/migrations/202612160001_initial_tenant_core.sql` defining tenants, memberships, enquiries, tenant-creation RPC and row-level security.
- `supabase/functions/api/index.ts` with authenticated health and tenant-scoped enquiry list/create routes. It uses the caller's bearer token and public anon key; no service-role key is used.
- Shared input validation and Deno tests under `supabase/functions/_shared/`.

This is source code only. No Supabase project, credentials, migration application, deployment, browser integration, live authentication test or cross-tenant integration test exists yet. The scaffold is not approved for real customer information.


## 12. Authenticated prototype adapter — 16 December 2026

The static prototype now has an optional development-only Supabase Auth connection:
- `prototype/auth-client.mjs` implements signup, password sign-in, logout, workspace creation, membership lookup, and authenticated enquiry list/create/update requests.
- `prototype/backend-config.js` contains blank public configuration placeholders. It must be populated only with the development project's URL and anon/publishable key. Never put a service-role key in browser code.
- The browser holds the access token in memory only. Refreshing the page ends the session; refresh-token rotation and durable session management are intentionally not implemented.
- The prototype supports one workspace per account for now. Multiple memberships are rejected rather than implicitly selecting one.
- The API supports authenticated PATCH for status/follow-up updates, with an allowlisted payload and RLS enforcement.

The adapter and API are not live-connected. The Supabase project has not been created, migration not applied, Edge Function not deployed, and no real authentication or cross-tenant integration test has been performed. Use synthetic data only.


## 13. PostgreSQL RLS integration test

A repeatable two-user/two-tenant SQL test is committed at `supabase/tests/tenant_isolation.test.sql`. GitHub Actions runs it against PostgreSQL 16 with a minimal `auth.users` table and `auth.uid()` JWT-claim shim, applying the actual tenant migration first. It checks cross-tenant read/update/insert denial, blocks direct membership self-assignment, and confirms a user can update their own enquiry. The complete CI workflow passed at [run 49849893331](https://github.com/Astrion-AGI/astrion-core/actions/runs/49849893331).

This does not replace testing against a real Supabase project or a full hosted Auth/JWT/CORS integration test.


## 14. Verified deployment update — 21 December 2026

This section supersedes the deployment-status statements in Sections 11–13 above.

**Live project inspection (read-only, 21 December 2026):**
- Supabase project `astrion-business-assistant` is `ACTIVE_HEALTHY`, PostgreSQL 17, region `eu-west-1`.
- Hosted migration history contains five migrations: initial tenant core, security hardening, foreign-key lookup indexes, E.V.O. shared core, and synthetic enquiry classification.
- Edge Function `api` is ACTIVE at version 34. Gateway `verify_jwt` is false because the public health route is intentionally unauthenticated; the function manually requires a Bearer token and validates it with `supabase.auth.getUser(accessToken)` before every protected route. This design must remain covered by the missing/invalid-token tests and independent review.
- Live public tables `tenants`, `memberships`, `enquiries`, and `evo_records` all report RLS enabled.
- Read-only counts: 1 tenant, 1 membership, 5 enquiries (all 5 marked `is_synthetic=true`), 3 E.V.O. records, and 1 Auth user. E.V.O. record contents were not inspected. Counts are not customer traction.
- The deployed API source includes E.V.O. routes and a default-off global live-AI switch. A separate synthetic Gemini test/draft route is gated by an explicit free-tier confirmation and a configured server-side key. No provider key or secret value was read in this review.

**CI evidence:** the main-branch ASTRION quality workflow passed all six jobs in [run 50704796726](https://github.com/Astrion-AGI/astrion-core/actions/runs/50704796726), including prototype source checks, API health/CORS and invalid-token smoke tests, quote tests, Cassia webhook tests, PostgreSQL tenant-isolation tests and backend validation. These are CI tests; they are not a full signed-in browser end-to-end test or production security certification.

**Still not approved for real customer data:** no verified full browser signup/confirmation/login/recovery/logout journey, no independent review of the current deployed version, no tested backup/restore, export/deletion or retention workflow, and no rate-limiting/abuse-control/incident-response evidence. Keep synthetic-only data restrictions in force. Supabase project existence and an active API do not make the application production-ready.


## 15. Advisor follow-up — 21 December 2026

A current Supabase advisor scan found one warning: leaked-password protection is disabled. This is an Auth dashboard setting and was not changed during this repository-only review; review and enable it before broader onboarding, then test signup/password-change behaviour. See [Supabase password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

The performance advisor also identified an unindexed foreign key on `evo_records.created_by`. A source-only migration `202612210001_evo_created_by_index.sql` and a CI assertion have been added. The migration has not been applied to the hosted database; its source and index assertion passed in [run 50753875874](https://github.com/Astrion-AGI/astrion-core/actions/runs/50753875874). Review/apply it separately only through the approved migration process. Two unused-index notices are informational and unsurprising with the very small development dataset. No health findings were returned.
