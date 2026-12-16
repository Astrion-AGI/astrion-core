# ASTRION backend security review — 16 December 2026

**Scope:** static review of the committed Supabase development scaffold.  
**Status:** one permission-hardening issue fixed in source; live database behaviour remains unverified.  
**Data policy:** synthetic data only. Do not deploy to a production project or use real customer data.

## Finding closed in source

### Explicit table grants
Supabase projects can apply default privileges to newly created tables. The initial migration enabled RLS and then granted the intended access, but did not first revoke any broader default table grants. RLS remains the primary row-level boundary, but relying on implicit default privileges is unnecessary risk.

**Change committed:** the migration now explicitly revokes all table privileges on `tenants`, `memberships`, and `enquiries` from `anon` and `authenticated`, then grants only:
- `authenticated`: SELECT on tenants;
- `authenticated`: SELECT on memberships;
- `authenticated`: SELECT, INSERT, UPDATE on enquiries.

Tenant creation remains through the security-definer `create_tenant` RPC. Direct client writes to tenant and membership tables are not granted.

## Remaining release blockers

1. **No live RLS test:** two independent users in two tenants must be tested against a disposable Supabase project. Verify that cross-tenant SELECT, INSERT and UPDATE fail, and that a user cannot create or alter another user's membership.
2. **Migration not applied:** source changes are not proof of deployed database state. Apply only to a fresh, dedicated development project after review. If this migration is ever applied elsewhere, use a new forward migration for later changes; do not rewrite migration history.
3. **No auth integration test:** signup, login, expired sessions, logout and account recovery are not verified.
4. **No rate limiting:** public abuse protection and per-user quotas are not implemented.
5. **No data lifecycle controls:** export, deletion, retention and backup/restore are not implemented or tested.
6. **API operational hardening:** add structured non-sensitive audit events, request correlation, monitoring, safe error handling and a documented incident process.
7. **Frontend remains disconnected:** the browser prototype is still local demo state. No Supabase URL, anon key or user session is configured.
8. **AI and payments remain disconnected:** no model calls, customer message sending, checkout, webhook endpoint or live payment is active.

## Verification completed

- GitHub Actions ran the Deno input-validation tests.
- GitHub Actions ran Cassia payment-module tests.
- GitHub Actions ran deterministic quote-calculator tests.
- A new prototype-source test checks JavaScript syntax and guards against the Save-button handler being swallowed by a line comment.
- The prototype Save-button handler was restored after the review found it had been commented out.

Automated source tests do not replace browser QA, PostgreSQL RLS tests, penetration testing or independent security review.

## Next engineering gate

Build the authenticated frontend adapter and database integration tests in a development-only environment. Do not connect real customer data until the cross-tenant tests, privacy/data-lifecycle controls and SENTINEL review are complete.


## Follow-up implementation — 16 December 2026

The development source now includes an optional browser-side authentication adapter and authenticated enquiry persistence:
- Sign-up/sign-in/logout use Supabase Auth endpoints with the public anon key.
- Access tokens are held in module memory only; a page refresh ends the session. No token is written to localStorage, sessionStorage, cookies, or Git.
- The browser uses the caller's bearer token for tenant membership lookup and the authenticated Edge Function API.
- First-time users can create one workspace through the security-definer RPC. The current prototype deliberately blocks accounts with multiple memberships rather than silently selecting a workspace.
- Enquiries can be listed, created, and updated (status and follow-up timestamp only). The update route validates an allowlist and relies on RLS plus the creator-only update policy.
- CORS now permits PATCH while continuing to require an exact configured origin.
- `prototype/backend-config.js` is intentionally blank. No Supabase project URL or anon key is configured.

**Automated verification:** GitHub Actions run [49848867717](https://github.com/Astrion-AGI/astrion-core/actions/runs/49848867717) completed successfully, including prototype/auth-client tests, backend validation tests, Cassia tests, and quote-calculator tests.

**Still unverified:** no real Supabase Auth flow, confirmation email, RPC, database migration, RLS behaviour, browser CORS request, or persistent write has been executed. The adapter is source-complete for the current narrow workflow but cannot connect until a dedicated development project is configured. Synthetic data only.


### PostgreSQL tenant-isolation test result

The two-tenant SQL test now runs in GitHub Actions against PostgreSQL 16 with a minimal local Auth-schema/JWT-claim shim. It verifies cross-tenant enquiry reads are hidden, cross-tenant updates affect zero rows, cross-tenant inserts are rejected, direct membership self-assignment is denied, and a user can update their own enquiry. The full workflow passed: [run 49849893331](https://github.com/Astrion-AGI/astrion-core/actions/runs/49849893331).

This is meaningful database/RLS integration evidence, but it is **not** a live Supabase Auth test. The shim does not reproduce every Supabase platform behaviour, email confirmation, JWT issuance, hosted CORS, or production configuration. Those remain open.
