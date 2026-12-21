# HubSpot read-only connector

This adapter uses HubSpot's official CRM Objects API with a server-side Private App token or OAuth access token.

## Supported operations
- List company records with a bounded page size.
- Read one company by numeric record ID.
- Request only the allowlisted company properties: name, domain, industry, employee count, city and country.

The adapter uses a fixed API host, GET-only requests, redirect rejection, bounded responses, and redacted errors. It does not create or update CRM records, contacts, deals, notes, or messages.

## Required authorization
For a Private App, grant only the read scope `crm.objects.companies.read`. Store the token as a server-side secret such as `HUBSPOT_ACCESS_TOKEN`; never commit it or put it in client/browser code. An OAuth app should request the equivalent least-privilege scope and use a proper refresh-token lifecycle.

This is a separate authorization from ChatGPT's HubSpot connection. No HubSpot credential is configured or accessed by this PR.

## Test
```bash
node --test agents/connectors/hubspot-readonly.test.mjs
```
