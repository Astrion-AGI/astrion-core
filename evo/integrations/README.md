# E.V.O. direct revenue integrations

## Purpose

E.V.O. is the control plane for ASTRION's opportunity discovery, application tracking, assignment planning, deadline management, and earnings ledger. Each platform has its own adapter and permission policy. TinyFish is optional and is not the centre of this design.

## Current verified position

| Platform | Current account / API state | Direct E.V.O. route |
|---|---|---|
| Contra | User is authenticated through the ChatGPT Contra connector. Contra officially offers a hosted MCP server for compatible clients. This does **not** mean E.V.O. is connected. | Best first candidate: implement a server-side MCP client and separate OAuth consent for E.V.O.; start read-only. |
| Upwork | User's freelancer account is authenticated through the ChatGPT Upwork connector. E.V.O. cannot reuse that connector's session. Current profile data shows zero completed jobs and zero feedback. | Official API is approval-gated. Published eligibility includes $25,000 lifetime earnings/spend, verified payment method, identity verification, valid profile details and 90% Job Success Score. Do not spend or attempt to bypass eligibility. Keep ChatGPT connector as supervised discovery. |
| YPAI | Contributor API request sent to YPAI on 2026-12-23; response pending. Partner API/SDK programme is not evidence of contributor-account API access. | Wait for written confirmation of a contributor-facing read-only API, webhook or export. |
| Mindrift | The contributor marketplace is at mindrift.ai. No official contributor-facing API has been verified. | Tracker plus approved notifications/exports only. No scraping or automated website interaction. |
| Fiverr | Official Public API exists, but Fiverr requires an application review and issues client credentials/scopes only after approval. No E.V.O. credentials or OAuth grant exist. | Prepare a least-privilege read-only application; implement only after approval. |

## Design and security

- registry.mjs is the fail-closed capability registry.
- The E.V.O. web app stores revenue opportunity records as ordinary tenant-scoped E.V.O. artifacts.
- No platform password, session cookie, API key, payout credential, identity document, or payment detail belongs in E.V.O. records.
- Provider tokens must be stored server-side only, encrypted, tenant-bound and revocable. Never expose tokens to browser code or GitHub.
- Native API/MCP adapters must be implemented only after the platform grants the relevant access and the exact allowed scopes are known.
- Browser automation is not a substitute for an API or OAuth grant. It must never bypass CAPTCHA, identity checks, access controls, or platform policy.
- The model may help evaluate public opportunity descriptions and prepare drafts, but it cannot approve or submit applications, accept contracts, perform platform tasks, or change payout settings.
- An external action requires a user-specific, exact-action approval and must not be retried blindly after an uncertain outcome.

## Platform-specific findings

### Contra

Contra's official MCP page confirms a hosted Streamable HTTP option, OAuth for hosted/team deployments, and prepare/confirm gates for write actions. The connected ChatGPT account is separate from E.V.O.; no ChatGPT cookie or token is copied.

The PR now contains:
- `supabase/functions/contra-mcp`: a separate Edge Function with user-JWT and tenant-membership checks, OAuth authorization-code + PKCE, single-use hashed state, ten-minute transaction expiry, AES-GCM encryption of provider tokens, server-only service-role storage, refresh-token handling, and local disconnect.
- `evo_provider_connections` and `evo_oauth_transactions` migration tables. Browser roles receive no table grants; the Edge Function is the only intended access path.
- A Streamable HTTP MCP client with an explicit read-only allowlist: `whoami` and `list_job_feed`. No apply, message, profile edit, contract, invoice, payment, or other write tool is exposed.
- E.V.O. UI controls to start OAuth, check connection status, load the read-only job feed, and disconnect.
- Fail-closed configuration validation and unit tests.

**Not activated:** Contra's exact hosted MCP endpoint, OAuth authorization/token endpoints, client ID, redirect registration, and permitted read-only scopes have not yet been supplied/verified for ASTRION. They must be obtained from Contra's official connection/developer instructions. Until then, the UI reports setup pending and the authorization endpoint refuses to start. Do not guess these values or enable broad scopes.

Required server-side environment names (values must never be committed): `CONTRA_MCP_URL`, `CONTRA_OAUTH_AUTHORIZE_URL`, `CONTRA_OAUTH_TOKEN_URL`, `CONTRA_OAUTH_CLIENT_ID`, optional `CONTRA_OAUTH_CLIENT_SECRET`, `CONTRA_OAUTH_REDIRECT_URI`, `CONTRA_OAUTH_SCOPES`, `CONTRA_OAUTH_SCOPES_APPROVED_READ_ONLY=true`, `ASTRION_INTEGRATION_ENCRYPTION_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. The redirect URI must be exactly `https://jrkcehrkgqxueveklpsw.supabase.co/functions/v1/contra-mcp/callback` for the current Supabase project.

Official reference: https://contra.com/features/mcp

### Upwork

Upwork's official API help says personal/internal API access is reviewed and requires (among other criteria) $25,000 lifetime earnings/spend, verified payment method, identity verification, valid profile details and a 90% Job Success Score for freelancers/agencies. Its API help also says commercial API use is not supported. The connected ChatGPT Upwork integration is separate from E.V.O.; do not present it as a direct E.V.O. connection.

Official references:
- https://support.upwork.com/hc/en-us/articles/115015857647-How-to-request-an-API-key-from-Upwork
- https://support.upwork.com/hc/en-us/articles/115015933448-API-authentication-and-security

### YPAI

- Contacted YPAI at its published contact address, `contact@ypai.ai`, on 2026-12-23.
- Requested confirmation of an officially supported contributor-facing API, OAuth integration, webhook, or approved export.
- Requested read-only access only: the contributor's own opportunities/invitations, assignment status, deadlines, and earnings/payout status where supported.
- Explicitly excluded task completion, work submission, offer acceptance, payout changes, scraping, and access to other contributors' data.
- Status: **awaiting YPAI response**. No API endpoint, credentials, scopes, or permission have been established.
- Do not implement a live YPAI adapter or display YPAI as connected until written authorization and technical documentation are verified.
- If no API is available, evaluate only YPAI-approved notification/export methods; otherwise keep E.V.O.'s tracker user-maintained.

### Mindrift

The contributor opportunity platform is https://mindrift.ai/. Its public contributor pages describe AI-training opportunities, task access and payout partners, but no contributor-facing account API was verified. A separate service at https://www.mindrift.art/ exposes an API for paid model-generation services; it is not the Mindrift contributor task platform and must not be used as a false connector. Never confuse those services or incur generation charges for this project.

Official references:
- https://mindrift.ai/
- https://mindrift.ai/faq
- https://docs.mindrift.art/authentication (separate model-generation product only)

### Fiverr

Fiverr's official public API uses OAuth 2.0/PKCE, but app registration is not self-service. Fiverr reviews access requests and issues credentials and allowed scopes only after approval. No credentials have been requested or stored.

Official references:
- https://www.fiverr.com/docs
- https://www.fiverr.com/docs/get-access

## Activation gates

1. Verify platform terms and applicant eligibility.
2. Obtain explicit platform-issued API credentials or approved integration permission, if offered.
3. Define minimum OAuth scopes and data retention.
4. Add server-side secret storage; never expose provider credentials to browser code.
5. Add read-only adapter tests and tenant isolation tests.
6. Ask the user before enabling live reads, external submissions, or any paid operation.

## Verification

Run: `node --test evo/integrations/registry.test.mjs`

This branch adds the Contra Edge Function, configuration, tests and a SQL migration file, but does not apply the migration, deploy the function, configure secrets, store credentials, complete OAuth authorization, or perform external website actions.
