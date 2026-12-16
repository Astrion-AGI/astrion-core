# ASTRION Supabase Development Backend Deployment Report — 2026-12-16

## Outcome

The dedicated Supabase development project is connected and healthy. The initial tenant-scoped schema, security-hardening migration, and foreign-key lookup indexes have been applied. The authenticated API Edge Function is deployed and active.

- Project ref: `jrkcehrkgqxueveklpsw`
- Project name: `astrion-business-assistant`
- Region: `eu-west-1` (Europe)
- Database: PostgreSQL 17
- Plan: Free
- Edge Function: `api`, version 5, status ACTIVE
- Gateway JWT verification: disabled so the health route can be public; all protected routes manually require a Bearer token and verify it with `auth.getUser()`.
- Public frontend configuration now contains only the project URL and publishable key. No secret/service-role key is stored in GitHub.

## Applied migrations

1. `202612160001_initial_tenant_core`
   - `public.tenants`, `public.memberships`, `public.enquiries`
   - RLS enabled on all three tables
   - Tenant creation RPC
   - Creator-scoped enquiry update policy
   - Explicit table grants and constraints
2. `202612160002_security_hardening`
   - Moves privileged membership and tenant-creation routines into the non-exposed `private` schema
   - Public tenant-creation RPC uses invoker rights and calls the internal secured function
   - Restricts function execution grants
   - Uses scalar subqueries for auth checks in RLS policies

3. `20261216171712_index_foreign_key_lookup_paths`
   - Adds indexes on `public.memberships(user_id)` and `public.enquiries(created_by)` to cover the two unindexed foreign-key paths.

## Verification completed

- Supabase reports project status `ACTIVE_HEALTHY`.
- Confirmed all three application tables exist and RLS is enabled.
- Confirmed all three migrations are recorded in Supabase migration history.
- Ran a transaction-scoped live database test with synthetic users and data. It exercised tenant creation, own-tenant insertion, cross-tenant read denial, cross-tenant update denial, and direct membership self-assignment denial. The transaction was rolled back.
- Follow-up query confirmed zero rows in tenants, memberships, and enquiries. No test customer data remains.
- Supabase project issues/advisors returned no current security findings at warning severity or above after hardening. The two foreign-key index warnings were resolved; the new indexes are currently reported as unused because the development database has no workload.
- Edge Function is ACTIVE at version 4; gateway JWT verification is disabled for the public health route, while protected routes manually require and validate a Bearer token.
- The complete five-job quality workflow, including both ordered migrations and PostgreSQL tenant-isolation tests, passed: [run 49856076947](https://github.com/Astrion-AGI/astrion-core/actions/runs/49856076947). The latest six-job workflow, including the live public-health/CORS smoke test, passed in full: [run 49856291714](https://github.com/Astrion-AGI/astrion-core/actions/runs/49856291714).

## Important limitations

- No real customer data has been entered.
- Live Supabase Auth sign-up/sign-in and email confirmation have not yet been exercised using an independent test account.
- The browser prototype is configured with the public project URL and publishable key, but a full browser-origin end-to-end test has not been completed.
- The public health route and exact GitHub Pages CORS origin passed a live external smoke test in GitHub Actions. CI now also checks that protected enquiry routes reject missing and invalid bearer tokens. Successful authenticated browser CRUD still needs end-to-end testing.
- The API does not call an AI model, send messages, create payment sessions, or process payments.
- The current prototype holds access tokens in memory only; refreshing the page ends the session.
- This is a development scaffold, not a production-ready or customer-data-ready service.
- Free plan projects may pause after inactivity and do not provide the backup/recovery assurances required for production.

## Next release gates

1. Confirm the latest GitHub Actions workflow passes.
2. Exercise signup, email confirmation, sign-in, tenant creation and enquiry CRUD with a dedicated synthetic test account.
3. Verify browser CORS from the actual hosted prototype origin.
4. Add rate limiting, audit logging, account export/deletion, retention, monitoring, backup/restore and abuse controls.
5. Complete SENTINEL privacy/security review before any real customer data.
6. Keep production hosting selection open until cost and pilot evidence are reviewed. Do not upgrade the Supabase plan or incur paid infrastructure without founder approval.
