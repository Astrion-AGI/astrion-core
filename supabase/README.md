# ASTRION Supabase development scaffold

**Status:** Connected development project `jrkcehrkgqxueveklpsw`; tenant schema and security hardening are applied, and the `api` Edge Function is deployed. Synthetic data only.

## Components

- `config.toml`: enables JWT verification at the Supabase Edge Function gateway.
- `migrations/202612160001_initial_tenant_core.sql`: tenants, memberships, enquiries, owner-tenant creation RPC, and row-level security.
- `functions/api/index.ts`: authenticated health and enquiry list/create endpoints.
- `functions/_shared/validation.ts`: pure request validation.
- `functions/_shared/validation_test.ts`: Deno unit tests run in GitHub Actions.

## Development prerequisites

1. Install the Supabase CLI and Deno 2.
2. Create a separate development project only when ready; do not use a production project.
3. Apply the migration with the Supabase CLI after reviewing it.
4. Serve/deploy the `api` function using the CLI.
5. Set `ASTRION_ALLOWED_ORIGINS` to a comma-separated exact list of approved frontend origins. Do not use `*`.
6. Use the public anon key in the browser/function. Never put a service-role key in frontend code or this repository.

Supabase supplies `SUPABASE_URL` and `SUPABASE_ANON_KEY` to deployed Edge Functions. The function forwards the user's bearer token to Supabase Auth and queries Postgres under that user's RLS identity.

## Tenant onboarding

After a user signs in, call the database RPC `create_tenant({ tenant_name, tenant_language })` with the authenticated Supabase client. It creates the tenant and owner membership in one database transaction. The returned tenant UUID can then be used in enquiry API requests. RLS, not the client-supplied UUID, enforces membership.

## API

- `GET /functions/v1/api/health` — non-sensitive health response.
- `GET /functions/v1/api/enquiries?tenant_id=<uuid>` — lists at most 100 records visible under RLS.
- `POST /functions/v1/api/enquiries` — creates a validated enquiry. Body: `{ "tenant_id": "<uuid>", "customer_label": "", "request_text": "...", "language": "en" }`.
- `PATCH /functions/v1/api/enquiries/<uuid>` — updates only `status` and/or `follow_up_at`; row-level security and the creator-only update policy still apply.

All protected routes require a valid Supabase access token. The API does not accept service-role credentials, does not call an AI provider, and does not send messages.

## Test

```sh
deno test supabase/functions/_shared/validation_test.ts
```

The browser prototype includes an optional Supabase Auth adapter (`prototype/auth-client.mjs`) and an intentionally blank public config file (`prototype/backend-config.js`). It supports sign-up/sign-in, a single workspace, and authenticated enquiry list/create/update. Access tokens are memory-only and disappear on refresh; the frontend remains in demo mode until a development project URL and public anon key are configured. Never place a service-role key in browser code.

These are unit tests for input validation and client request/session behaviour only. They do not prove live RLS behaviour.

A two-user/two-tenant database integration script is provided at `supabase/tests/tenant_isolation.test.sql`. On a disposable local Supabase stack, apply migrations and run:

```sh
supabase start
supabase db reset
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/tests/tenant_isolation.test.sql
```

The SQL script uses synthetic `.invalid` email addresses and rolls its transaction back. It is a prepared integration test, not yet executed in this environment. They do not validate PostgreSQL policy behavior, authentication, deployment, CORS in a browser, or tenant isolation against a live project. Those require two independent test users and a dedicated staging project.

## Free-tier and production warning

The current Supabase Free plan is for development only: projects may pause after one week of inactivity and automatic backups are not included. Do not put real customer data in a disposable free project. Supabase Pro currently starts above ASTRION's USD 20/month infrastructure ceiling, so no paid upgrade is approved. See `product/BACKEND_STACK_EVALUATION_2026-12-16.md`.

## Not ready for real customer data

Before a supervised pilot, implement and test: cross-tenant denial, tenant-safe update/delete, export/deletion, rate limiting, audit logging, abuse controls, monitoring, backup/restore, retention policy, privacy disclosures, incident response, and SENTINEL review. No AI calls or payments are connected.


## PostgreSQL tenant-isolation test

GitHub Actions runs `supabase/tests/tenant_isolation.test.sql` against PostgreSQL 16 after applying the migration. The workflow creates a minimal local Auth shim (`auth.users` plus `auth.uid()` reading the JWT subject claim). It verifies cross-tenant read/update/insert denial, prevents direct membership self-assignment, and verifies owner updates to their own enquiry. Latest passing run: [49849893331](https://github.com/Astrion-AGI/astrion-core/actions/runs/49849893331).

This test exercises PostgreSQL RLS and the migration, but it is not a full hosted Supabase test. Hosted Auth, JWT issuance, email confirmation, CORS and deployment still require a dedicated development project.
