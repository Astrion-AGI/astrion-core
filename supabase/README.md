# ASTRION Supabase development backend

**Status:** Connected development project `jrkcehrkgqxueveklpsw`; all three database migrations are applied and the `api` Edge Function is deployed (version 4). Use synthetic data only.

## Components

- `config.toml`: configures the `api` function. Gateway JWT verification is disabled so its health route is public; protected routes must retain the manual bearer-token verification in `api/index.ts`.
- `migrations/202612160001_initial_tenant_core.sql`: tenants, memberships, enquiries, initial RPC and RLS.
- `migrations/202612160002_security_hardening.sql`: private privileged helpers, invoker-rights public tenant RPC, restricted function grants and optimized RLS predicates.
- `migrations/20261216171712_index_foreign_key_lookup_paths.sql`: indexes `memberships.user_id` and `enquiries.created_by` to cover foreign-key lookup paths.
- `functions/api/index.ts`: public health route plus authenticated enquiry list/create/update routes. It calls `auth.getUser()` and uses the caller's bearer token for Postgres requests.
- `functions/api/_shared/validation.ts`: validation module bundled with the deployed function.
- `functions/_shared/validation.ts` and `validation_test.ts`: canonical validation source and Deno unit tests.

## Current deployment

- Supabase region: Europe (`eu-west-1`); PostgreSQL 17.
- Frontend config: `prototype/backend-config.js` contains only the project URL and publishable key. Publishable keys are public by design; never put a secret/service-role key in browser code or GitHub.
- CORS: exact allowlist includes `https://astrion-agi.github.io`, plus optional comma-separated `ASTRION_ALLOWED_ORIGINS`. Never use wildcard origins.
- The API does not call an AI provider, send customer messages, or process payments.
- No real customer data has been entered.

## API

- `GET /functions/v1/api/health` — non-sensitive health response; no user session required.
- `GET /functions/v1/api/enquiries?tenant_id=<uuid>` — authenticated; returns at most 100 rows visible under RLS.
- `POST /functions/v1/api/enquiries` — authenticated; validates and creates an enquiry.
- `PATCH /functions/v1/api/enquiries/<uuid>` — authenticated; updates only status and/or follow-up timestamp.

All protected routes require a valid user access token. The function verifies the token with Supabase Auth and never uses a service-role credential. Keep the manual authentication check if changing the gateway `verify_jwt` setting.

## Tenant onboarding

After sign-up/sign-in, call `create_tenant({ tenant_name, tenant_language })` using the authenticated Supabase client. The public function runs with invoker rights and delegates the privileged atomic creation to a secured function in the non-exposed `private` schema. RLS—not the client-supplied tenant UUID—enforces membership.

## Tests and verification

- GitHub Actions runs a live Supabase API health/CORS smoke test, Deno validation tests, prototype source tests, quote tests, Cassia tests, and PostgreSQL tenant-isolation tests.
- The PostgreSQL job applies every migration in `supabase/migrations/` in order before running `supabase/tests/tenant_isolation.test.sql`. The complete five-job workflow including the first two migrations passed in [run 49856076947](https://github.com/Astrion-AGI/astrion-core/actions/runs/49856076947).
- All six jobs, including the live health/CORS smoke test, passed in [run 49856291714](https://github.com/Astrion-AGI/astrion-core/actions/runs/49856291714).
- A live transaction test was run against the hosted development database using synthetic users. It exercised tenant creation, own-tenant insert, cross-tenant read/update denial, and direct membership-write denial. The transaction was rolled back; a follow-up query confirmed zero rows remain in all three application tables.
- Supabase issues/advisors returned no findings at warning severity or above after hardening.
- The complete latest six-job workflow passed; the PostgreSQL job applied the full ordered migration chain and verified tenant isolation.

## Prototype and release limits

The prototype auth adapter supports email sign-up/sign-in, one workspace per account, and enquiry list/create/update. Access tokens remain in module memory and disappear on refresh. Use a dedicated synthetic test account; do not use customer data.

This is a development scaffold, not production-ready infrastructure. Before a supervised pilot, complete browser-origin CORS and hosted Auth end-to-end tests, account export/deletion, retention rules, rate limiting, audit logging, abuse controls, monitoring, backup/restore, incident response, and SENTINEL review. Do not upgrade the Supabase plan or incur paid infrastructure without founder approval. Free projects may pause after inactivity and lack production-grade backup guarantees.
