# ASTRION — HubSpot-First CRM Integration Plan

**Status:** Approved direction; implementation not yet connected  
**Target:** First supervised pilot of ASTRION Business Assistant  
**Connector strategy:** HubSpot first, provider-independent CRM adapter boundary

## 1. Decision

HubSpot is the first supported CRM integration. The application must not become dependent on HubSpot-specific business logic: define a stable internal CRM interface and implement HubSpot behind it. Future connectors can implement the same interface.

HubSpot remains the customer's CRM system of record for contacts, companies and deals. ASTRION stores its own enquiry analysis, qualification rationale, draft replies, quote drafts and AI audit metadata. Only explicitly approved fields and actions are synchronized.

## 2. Scope for the first integration

### Include
- Connect and disconnect a HubSpot portal using OAuth.
- Identify the connected portal and show connection health.
- Read/search contacts and companies needed to avoid duplicates.
- Create or update a contact/company only after an explicit user action.
- Create or update a deal only after explicit user approval.
- Associate a deal with the correct contact and company only after the user confirms the association.
- Store HubSpot object IDs in ASTRION records for idempotent synchronization.
- Display sync status, last successful sync, errors and retry controls.
- Start with manual or user-triggered sync; no background bulk writes.

### Exclude from v0.1
- Automatic email, WhatsApp, SMS or social sending.
- Automatic creation of CRM records from every enquiry.
- Bulk imports or bulk writes.
- Pipeline/stage changes without user confirmation.
- HubSpot custom objects, custom properties and workflow activation.
- Bidirectional conflict resolution beyond a clearly displayed manual refresh.
- Any write to the connected founder portal during development.

## 3. Internal adapter contract

Business logic calls an internal interface, never HubSpot endpoints directly:

- `getConnectionStatus(tenantId)`
- `searchContacts(tenantId, criteria)`
- `getContact(tenantId, externalId)`
- `upsertContact(tenantId, approvedContact)`
- `searchCompanies(tenantId, criteria)`
- `upsertCompany(tenantId, approvedCompany)`
- `createDeal(tenantId, approvedDeal)`
- `updateDeal(tenantId, externalId, approvedChanges)`
- `associateObjects(tenantId, approvedAssociation)`

Every method must enforce tenant ownership, validate input, log an audit event and return a normalized result. The HubSpot adapter handles OAuth tokens, API pagination, rate limits, retries and provider-specific errors.

## 4. Initial field mapping

Use existing standard HubSpot properties wherever possible. Do not create custom properties for the first pilot.

| ASTRION concept | HubSpot object | HubSpot property | Sync rule |
|---|---|---|---|
| Contact first/last name | Contact | `firstname`, `lastname` | Approved contact sync |
| Email | Contact | `email` | Required for reliable matching when available |
| Preferred language | Contact | `hs_language` | Map only supported known values |
| Job title | Contact | `jobtitle` | Optional |
| Industry | Contact | `industry` | Optional; do not infer silently |
| Company name | Company | `name` | Approved company sync |
| Website/domain | Company | `website`, `domain` | Normalize domain before matching |
| Country | Company | `country` | Optional |
| Industry | Company | `industry` | Optional |
| Employee count | Company | `numberofemployees` | Optional; only when provided/verified |
| Opportunity name | Deal | `dealname` | Approved deal creation |
| Pipeline and stage | Deal | `pipeline`, `dealstage` | Must use valid IDs from the connected portal |
| Estimated value | Deal | `amount` | Only a user-confirmed amount and currency |
| Opportunity summary | Deal | `description` | Avoid unnecessary personal or sensitive details |

ASTRION-only fields—qualification score, evidence, missing information, AI draft, quote line items, follow-up logic and AI usage—remain in ASTRION's database. Do not overload HubSpot's standard fields or place private message contents in deal descriptions.

## 5. OAuth and security requirements

Before implementation, create a dedicated HubSpot developer app for ASTRION. The ChatGPT HubSpot connection is not the application's OAuth authorization and does not provide ASTRION with reusable API credentials.

- Use OAuth authorization-code flow with state validation and exact redirect URI allowlisting.
- Request only the minimum scopes needed for the enabled features; validate the exact scopes against current HubSpot app documentation before deployment.
- Store access and refresh tokens encrypted server-side; never in browser storage, source code or logs.
- Keep tokens and portal IDs tenant-scoped. Never reuse one portal's token for another tenant.
- Support token refresh, revocation, disconnect and deletion of stored credentials.
- Verify webhook signatures if webhooks are introduced later.
- Enforce least privilege, rate limits, input validation and audit logging.
- Do not log access tokens, refresh tokens or full customer message bodies.

## 6. Matching, idempotency and conflict handling

1. Prefer a stored HubSpot object ID for records previously synchronized.
2. For a new contact, search by normalized email before proposing creation.
3. For a company, search by normalized domain; if absent, use an exact company-name review rather than fuzzy auto-merge.
4. Never merge records automatically based only on a similar name.
5. Persist an external mapping with tenant ID, provider, portal ID, object type, external object ID and internal record ID.
6. Use idempotency keys for create operations where supported; otherwise re-check before retrying an uncertain create.
7. If the CRM and ASTRION disagree, show the conflicting fields and ask the user which value to keep. Do not silently overwrite.

## 7. Human approval and audit trail

Before every CRM write, show:
- object type and target record;
- current value and proposed value for each changed field;
- related contact/company associations;
- pipeline and stage where applicable;
- whether a record will be created or updated.

Require an explicit approval action. Record the approver, timestamp, tenant, action, object IDs, changed field names and API outcome. A failed or partial operation must be visible and safely retryable.

## 8. Test plan

Use a dedicated HubSpot developer test account with synthetic records—not the founder's connected portal.

- OAuth success, denied consent, invalid state, token refresh and disconnect.
- Contact matching by email; company matching by domain.
- Duplicate and ambiguous-match handling.
- Create/update approval gate and association confirmation.
- Valid and invalid pipeline/stage IDs.
- Rate limiting, timeout, retry and uncertain-create behaviour.
- Tenant isolation and token isolation.
- No secret leakage in browser bundles, logs or Git.
- Audit event creation for every write.
- Manual CRM workflow remains usable if HubSpot is unavailable.

## 9. Implementation sequence

1. Create a dedicated HubSpot developer test app and test portal.
2. Confirm exact OAuth scopes and redirect URL.
3. Implement encrypted token storage and connection status.
4. Implement read-only contact/company search.
5. Implement approved contact/company writes.
6. Implement approved deal creation and explicit associations.
7. Add sync history, error handling and integration tests.
8. Complete security review before any real customer pilot.

## 10. Current portal discovery (read-only)

The connected founder portal is named **Astrion AGI**. Its onboarding flag is incomplete and the previously inspected CRM contained two contacts and one deal, including sample records. These are not validated ASTRION prospects.

Property discovery confirmed that the portal exposes standard fields relevant to the mapping above, including contact `hs_language`, `jobtitle`, `industry`; company `name`, `website`, `domain`, `country`, `industry`, `numberofemployees`; and deal `dealname`, `pipeline`, `dealstage`, `amount`, `description`.

No CRM records, properties, pipelines, stages, workflows or associations were changed during this discovery.

## 11. Release gates

Do not enable a real customer connection until:
- a dedicated developer test portal and app exist;
- OAuth scopes and privacy terms are reviewed;
- token storage and tenant isolation tests pass;
- approval gates and audit logs work;
- the customer can disconnect and request data deletion;
- pilot terms and support ownership are defined.

**Decision:** HubSpot is the first connector; the CRM adapter remains replaceable. The first implementation is read-first and human-approved, not autonomous.
