# Apollo read-only People Search connector

This adapter uses Apollo's official People API Search endpoint:
`POST https://api.apollo.io/api/v1/mixed_people/api_search`.

## Supported operation
- Search new prospects using bounded job-title, seniority, person-location, employer-location, company-size and keyword filters.
- Maximum 25 people per page and page number capped at 20.
- Return only selected professional profile and company fields.
- Deliberately discard email addresses, phone numbers and all unapproved response properties.

Apollo documents People Search as zero-credit and confirms that this endpoint does not return email addresses or phone numbers. Access still depends on workspace eligibility, API-key scopes and rate limits. A free account may require a work-email registration and additional eligibility. See the official [People Search reference](https://docs.apollo.io/reference/people-api-search).

## Required authorization
Create a dedicated, endpoint-scoped Apollo API key with access only to People API Search. Apollo API keys are sent in the `x-api-key` header; do not use Bearer authentication for API keys. Store the key only in a server-side secret manager as `APOLLO_API_KEY`. Never commit it, put it in browser/mobile code, or paste it into chat.

This is a separate authorization from ChatGPT's Apollo connection. No Apollo credential has been configured or accessed by this PR. The adapter does not enrich contacts, consume enrichment credits, create records, enroll sequences, send email, or write to Apollo.

## Test
```bash
node --test agents/connectors/apollo-readonly.test.mjs
```

## Official references
- [Apollo authentication](https://docs.apollo.io/reference/authentication)
- [Apollo People Search](https://docs.apollo.io/reference/people-api-search)
- [Apollo API guide](https://docs.apollo.io/reference/apollo-api)
