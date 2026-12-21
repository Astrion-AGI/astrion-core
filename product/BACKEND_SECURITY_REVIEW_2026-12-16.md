# ASTRION backend security review — 16 December 2026

**Scope:** Supabase development project, tenant migrations, API Edge Function and browser configuration.  
**Status:** Development security baseline applied and initial live database isolation checks passed. Production readiness is not established.  
**Data policy:** Synthetic data only. Do not use real customer data.

## Implemented controls

- RLS enabled on `public.tenants`, `public.memberships`, and `public.enquiries`.
- Explicit table privilege revocation and minimum grants.
- Tenant membership checks are performed by a privileged helper in a non-exposed `private` schema.
- Tenant creation uses a public invoker-rights RPC wrapper that delegates to a secured internal function.
- Privileged functions use an empty search path and schema-qualified object names.
- Authenticated users can read only their tenant data; enquiry creation requires membership and actor identity; updates require membership and original creator identity.
- Direct client writes to tenants and memberships are not granted.
- API protected routes manually validate bearer tokens with Supabase Auth and use the caller token for database requests. No service-role key is used.
- API body-size and field validation, fixed status allowlist, UTC follow-up validation, no-store responses and exact CORS origin allowlist.
- Frontend stores only the public project URL and publishable key. No secret key is committed.

## Live verification

- Project status: `ACTIVE_HEALTHY`, PostgreSQL 17, Europe region.
- All three migrations are recorded in hosted migration history.
- Confirmed all three application tables exist with RLS enabled.
- Ran a transaction-scoped live test using synthetic test identities. It exercised tenant creation, own-tenant insert, cross-tenant read denial, cross-tenant update denial and direct membership self-assignment denial. No SQL error was returned.
- The test transaction was rolled back. Follow-up query confirmed zero rows remain in tenants, memberships and enquiries.
- Supabase security checks completed without findings at warning severity or above. Two informational unindexed-foreign-key findings were fixed by adding `memberships_user_id_idx` and `enquiries_created_by_idx`; these indexes are currently unused because the project has no production workload.
- API Edge Function `api` is active at version 4. Gateway JWT verification is disabled to keep `/health` public; the function manually validates the bearer token with Supabase Auth before every protected route.

## Remaining blockers before real customer data

1. Full hosted Auth end-to-end test: signup, confirmation email, sign-in, expired/invalid token, logout and recovery.
2. Invoke the deployed health endpoint and protected routes from the actual browser origin; CI now checks health/CORS plus missing and invalid bearer-token rejection. A full signed-in browser flow remains outstanding.
3. Run the full latest CI workflow against all three ordered migrations and confirm a green conclusion.
4. Add rate limiting, abuse controls, structured audit events, monitoring and request correlation.
5. Implement account/data export, deletion, retention, backup and restore procedures.
6. Review authentication settings, email delivery, CAPTCHA/rate limits and account recovery settings.
7. Conduct a second independent review of tenant isolation, privilege grants and function search paths.
8. Complete privacy disclosures, incident response and SENTINEL approval.

## Explicit non-capabilities

The deployed API does not call an AI model, send customer messages, generate or dispatch quotations, or process payments. The prototype is not a production application. Its session is memory-only and ends on refresh. No real customer data should be entered.

## CI

The quality workflow has been updated to apply every SQL migration in order before running PostgreSQL tenant-isolation tests. The full six-job workflow passed, including the ordered PostgreSQL migrations, tenant-isolation tests, Deno validation, prototype tests, quote tests, Cassia tests, and live API health/CORS smoke test: [run 49856291714](https://github.com/Astrion-AGI/astrion-core/actions/runs/49856291714).


## 21 December 2026 — current deployment re-check

The 16 December snapshot above is historical and its zero-row/three-migration/version-4 statements are superseded. A read-only inspection on 21 December confirmed:
- Project active and healthy in `eu-west-1`, PostgreSQL 17.
- Five migrations recorded.
- `api` Edge Function active at version 34; gateway JWT verification disabled to permit the public health route, with manual Supabase Auth bearer-token validation before protected routes.
- RLS enabled on all four current public application tables: tenants, memberships, enquiries and evo_records.
- Current counts: 1 tenant, 1 membership, 5 enquiries (all marked synthetic), 3 E.V.O. records and 1 Auth user. E.V.O. record contents were not inspected.
- Main-branch CI run [50704796726](https://github.com/Astrion-AGI/astrion-core/actions/runs/50704796726) passed six jobs, including PostgreSQL isolation, backend validation, API health/CORS and invalid-token smoke tests, prototype, quote and Cassia tests.

This evidence improves confidence in the development baseline but does not establish production readiness. The outstanding controls listed above remain release blockers, including signed-in browser end-to-end coverage, independent review of the deployed API/RLS, backups and restore, export/deletion, retention, rate limits, monitoring, abuse controls, incident response and legal/privacy review. Synthetic data only.


## 21 December 2026 — advisor follow-up

A current read-only advisor check returned one security warning: leaked-password protection is disabled. It is an Auth configuration setting and was not changed in this repository-only review. Enable/retest before broader onboarding; see [Supabase password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

The performance advisor identified the missing `evo_records.created_by` foreign-key index. A source-only migration and CI assertion were added on 21 December; the hosted database has not been changed. Two unused-index notices are informational given the small development dataset. No health issues were reported.
