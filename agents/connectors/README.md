# ASTRION service connectors

Connectors are narrow, service-specific adapters. Each one has its own credential and permission scope. ChatGPT's connected-app session is not shared with the independent ASTRION runtime.

## GitHub read-only

`github-readonly.mjs` supports:
- Repository metadata.
- Open pull requests.
- Open issues (pull requests filtered out).

It uses a fixed API host, GET-only requests, redirect rejection, bounded list sizes and redacted errors. GitHub Actions uses its short-lived token with read-only permissions for CI.

## HubSpot read-only

`hubspot-readonly.mjs` supports:
- Bounded listing of company records.
- Reading one company by numeric record ID.
- Only allowlisted business properties: name, domain, industry, employee count, city and country.

It uses the fixed HubSpot API host, GET-only requests, redirect rejection, bounded responses and redacted errors. A separate HubSpot Private App or OAuth credential with `crm.objects.companies.read` is required. See [HUBSPOT.md](./HUBSPOT.md).

## Credential rules

- Keep credentials in a server-side secret manager or environment.
- Never hardcode, commit, print or expose credentials in browser/mobile code.
- Never reuse ChatGPT cookies, sessions or private connector tokens.
- Grant only the scopes needed by the specific adapter.
- Do not add write methods until a separate review, approval flow, idempotency and audit controls exist.

## Tests

```bash
node --test agents/connectors/github-readonly.test.mjs agents/connectors/hubspot-readonly.test.mjs
```
