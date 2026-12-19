# E.V.O. Shared Persistence — Migration 1

This migration adds public.evo_records to the existing ASTRION development Supabase project.

Each record belongs to a workspace tenant and has a creator, type, title, JSON payload, tags and timestamps. Supported types: memory, decision, feedback, evaluation, experiment and artifact.

Access rules:
- Authenticated workspace members may read records in their tenant.
- A member may create a record only as themselves.
- Only the creator may update or delete their own record.
- RLS and least-privilege grants apply. No anonymous access.
- Payloads are JSON objects capped at 20 KB; titles and tags are bounded.

The schema stores records in Supabase but does not yet connect the browser console or expose an API. Do not store secrets or sensitive personal data.

The independent model gateway is at evo/core/model-gateway.ts. It defines a provider-neutral adapter interface, an input/output/cost policy and a deterministic mock adapter. No provider API call or API key is used. The mock is explicitly labelled and cannot be mistaken for a real model.

## Deployment and verification — 19 December 2026

The migration was successfully applied to the existing Supabase development project. The recorded migration version is 20261219212637 (evo_shared_core). The table is visible in public schema with RLS enabled and currently contains zero rows.

The API Edge Function api is active at version 14 and includes authenticated GET, POST, PATCH and DELETE routes under /evo-records. It uses the caller's bearer token and existing workspace membership helper; row-level security is the database enforcement boundary.

A synthetic two-user/two-workspace SQL test passed in a transaction that was rolled back. It verified cross-tenant reads, updates and inserts are denied, while the record creator can update and delete their own record.

The E.V.O. console and auth client source are now connected to these endpoints. The user must sign in with their existing ASTRION account. The session is memory-only; a page refresh requires signing in again. Browser end-to-end testing with the founder's real account remains outstanding.

Supabase's security advisor reports leaked-password protection is disabled. This should be enabled before public onboarding. Keep this environment limited to synthetic development records until all security, privacy, backup/restore and release checks are completed.
