# ASTRION backend stack evaluation — 16 December 2026

**Status:** Development recommendation only; no provider account or project created.
**Constraint:** Founder-approved infrastructure ceiling remains USD 20/month. Do not incur recurring charges without renewed approval.

## Decision for the current phase

Use **Supabase Free as a development-only scaffold** for PostgreSQL, authentication and Edge Functions, with synthetic data only. Do not upgrade to Supabase Pro or onboard real customer data yet. Keep the production hosting decision open until the project has at least three businesses committed to a supervised pilot and the cost/privacy review is complete.

Why this is the least-complex current fit:
- One platform supplies Postgres, Auth, row-level security and Edge Functions.
- Current Free plan lists 500 MB database, 50,000 monthly active users, 5 GB egress, 1 GB file storage and 500,000 Edge Function invocations.
- Critical limitation: Free projects pause after one week of inactivity and have no automatic backups. That is acceptable only for disposable development data, not a customer-facing production service.
- Current Pro starts at USD 25/month, above ASTRION's USD 20/month ceiling before any other infrastructure. Therefore do not select Pro now.

## Comparison

| Option | Current public entry point | Fit and trade-off |
|---|---:|---|
| Supabase Free | USD 0/month | Integrated Postgres + Auth + Edge Functions; free projects pause after 7 days and lack automatic backups. Recommended for development only. |
| Supabase Pro | USD 25/month | Daily backups retained 7 days and no free-tier pause; exceeds current USD 20 infrastructure ceiling. Not approved. |
| Neon Free | USD 0/month | 1 GB/project, 100 CU-hours/project, 5 GB egress; scales to zero after 5 minutes. Strong Postgres option, but separate auth and API hosting increase integration work. |
| Render | Free tiers / paid compute | Could host Node services, but adds another platform and a separate auth/database decision. Not selected for this phase. |

Pricing and limits checked against official provider pages on 16 December 2026; they can change and must be rechecked before account creation or production use.

## Security boundaries for this scaffold

- Supabase Edge Function JWT verification is enabled in configuration.
- The function uses the caller's bearer token and anon key, never a service-role key.
- Postgres row-level security is the actual tenant boundary; API filters are not treated as authorization.
- Tenant creation is a database RPC that creates the owner membership atomically.
- Enquiry text is capped at 8,000 characters; customer labels at 120.
- CORS allowlist is explicit and must be configured for the eventual frontend origin.
- No AI provider, payment provider, external messaging or customer-data import is connected.
- Only synthetic development data is permitted until all release gates pass.

## Not yet proven

No Supabase project has been created, no migration has been applied, no Edge Function has been deployed, and no auth/RLS integration test has run against a real Supabase instance. Deno unit tests cover only pure input validation. The existing static prototype is not connected to this API.

## Gate before any real pilot

1. Confirm three genuine businesses want a supervised pilot.
2. Recheck vendor terms, processing region, DPA, retention, deletion and export.
3. Decide whether the budget ceiling changes; obtain explicit approval before paid upgrade.
4. Apply migration to a dedicated staging project and run cross-tenant tests using two separate test users.
5. Configure a verified production domain and exact CORS allowlist.
6. Add rate limiting, monitoring, backup/restore, incident process and deletion/export.
7. Complete SENTINEL security review and legal/privacy review.
8. Only then consider real customer records or payments.

## Sources

- Supabase pricing: https://supabase.com/pricing
- Supabase database-only cost FAQ (updated 27 October 2026): https://supabase.com/kb/faqs/platform/database-only-cost
- Neon plans: https://neon.com/docs/introduction/plans
- Render pricing: https://render.com/pricing
