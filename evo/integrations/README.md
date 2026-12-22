# E.V.O. direct revenue integrations

## Purpose

E.V.O. is the control plane for ASTRION's opportunity discovery, application tracking, assignment planning, deadline management, and earnings ledger. Each platform has its own adapter and permission policy. TinyFish is optional and is not the centre of this design.

## Current verified position

| Platform | E.V.O. native connection | Allowed now |
|---|---|---|
| Upwork | Not connected. The ChatGPT Upwork connector is separate from this independent application. Native API access is gated by Upwork approval and account eligibility. | Track opportunities, applications, assignments and earnings locally; use the approved ChatGPT connector for supervised discovery. No scraping, automated proposals or submissions. |
| YPAI | No public contributor API verified. YPAI advertises API/SDK integration for technology partners, which is a separate programme. | Track contributor opportunities, applications, assignments and earnings locally; use the contributor portal manually. |
| Mindrift | No contributor API verified. Platform rules prohibit automated task completion unless the individual task expressly allows it. | Track opportunities, task details, deadlines and earnings. Human performs the task and submission unless task-specific permission explicitly allows assistance. |

## Design

- registry.mjs is the fail-closed capability registry.
- The E.V.O. web app stores revenue opportunity records as ordinary tenant-scoped E.V.O. artifacts.
- No platform password, session cookie, API key, payout credential, identity document, or payment detail belongs in E.V.O. records.
- Native API adapters must be implemented only after the platform grants the relevant access and the exact allowed scopes are known.
- Browser automation is a fallback only when the platform permits it. It must never bypass CAPTCHA, identity checks, access controls, or platform policy.
- The model may help evaluate public opportunity descriptions and prepare drafts, but it cannot approve or submit applications, accept contracts, perform platform tasks, or change payout settings.
- An external action requires a user-specific, exact-action approval and must not be retried blindly after an uncertain outcome.

## Why the first implementation is a tracker

Upwork's published API eligibility requirements include verified identity, verified payment method, a profile with valid details, at least $25,000 in lifetime earnings/spend, and a 90% Job Success Score for freelancers/agencies. Upwork also says its API is for personal/internal use and does not support commercial use. We therefore do not assume ASTRION can obtain a native API key.

YPAI's public partner material describes API/SDK integration for technology partners, not a public self-service API for individual contributors. That route is not treated as a contributor connector.

Mindrift's published rules prohibit automated task completion unless the individual task expressly permits it. The registry therefore denies automated execution by default.

## Activation gates

1. Verify platform terms and applicant eligibility.
2. Obtain explicit platform-issued API credentials or approved integration permission, if offered.
3. Define minimum OAuth scopes and data retention.
4. Add server-side secret storage; never expose provider credentials to browser code.
5. Add read-only adapter tests and tenant isolation tests.
6. Ask the user before enabling live reads, external submissions, or any paid operation.

## Verification

Run: node --test evo/integrations/registry.test.mjs

This branch does not deploy the Supabase function, create database migrations, store credentials, connect accounts, or perform external website actions.


## YPAI contributor API access request

- Contacted YPAI at its published contact address, `contact@ypai.ai`, on 2026-12-23.
- Requested confirmation of an officially supported contributor-facing API, OAuth integration, webhook, or approved export.
- Requested read-only access only: the contributor's own opportunities/invitations, assignment status, deadlines, and earnings/payout status where supported.
- Explicitly excluded task completion, work submission, offer acceptance, payout changes, scraping, and access to other contributors' data.
- Status: **awaiting YPAI response**. No API endpoint, credentials, scopes, or permission have been established.
- Do not implement a live YPAI adapter or display YPAI as connected until written authorization and technical documentation are verified.
- If no API is available, evaluate only YPAI-approved notification/export methods; otherwise keep E.V.O.'s tracker user-maintained.
