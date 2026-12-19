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
