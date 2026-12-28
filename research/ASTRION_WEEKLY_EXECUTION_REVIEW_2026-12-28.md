# ASTRION Weekly Execution Review — 28 December 2026

**Status:** Active engineering progress; a material E.V.O. authorization risk was discovered; product and commercial release remain blocked.
**Scope:** Current main-branch code and CI, live Supabase metadata/advisors, E.V.O. control authorization, Racing engineering signals, US-first discovery, current competitor pricing, payment eligibility and legal/security gates.
**Safety:** Repository-only write. No customer contact, email, CRM mutation, spend, production deployment, live payment credentials, mainnet wallet/payment, or legal/financial commitment.

## Executive summary

The main-branch quality workflow passed **all nine jobs** on 28 December (run [52199067141](https://github.com/Astrion-AGI/astrion-core/actions/runs/52199067141)). The scheduled E.V.O. Hosted Control Worker also completed successfully in run [52240542882](https://github.com/Astrion-AGI/astrion-core/actions/runs/52240542882). These results show the workflows executed successfully; they do not prove autonomous engineering output is correct or that the Racing game is at release quality.

A fresh live Supabase advisor check found a **potentially critical authorization design flaw** in the E.V.O. command interface. Four public SECURITY DEFINER RPCs are executable by the authenticated role. Their bodies check whether the caller has any `public.memberships` row with role `owner`. The normal tenant-creation flow grants the creator an owner membership. Consequently, a newly authenticated user able to create their own workspace may satisfy the same generic owner check and submit allowlisted E.V.O. commands. The functions bind commands/results to the caller's user ID, which limits cross-user reads, but does not establish that the caller is the ASTRION founder/operator. This is a code-level authorization concern requiring immediate remediation and verification before treating the E.V.O. hosted command lane as founder-only.

The advisor identifies:
- `evo_authorize_hosted_worker_wake(uuid)`
- `evo_enqueue_workspace_command(text,jsonb)`
- `evo_get_owner_engineering_task(text)`
- `evo_get_workspace_command(uuid)`

The live definitions all use SECURITY DEFINER and grant EXECUTE to `authenticated`. Their internal ownership checks are not equivalent to a trusted operator identity. The current owner-task test checks non-owner denial, but it does not test a second ordinary user who creates their own tenant and thereby becomes an owner. The existing test therefore misses this boundary case.

**Do not treat this as confirmed external exploitation.** No unauthorized invocation was attempted. This is a static authorization-path finding corroborated by live function definitions, grants, advisor output and the repository's tenant-owner model. No live database change was made.

## 1. Current repository and CI

- Repository: [Astrion-AGI/astrion-core](https://github.com/Astrion-AGI/astrion-core).
- Latest main commit checked: `ba656ed937a0e098f5f224339df94457c55592cf`.
- Quality workflow: [run 52199067141](https://github.com/Astrion-AGI/astrion-core/actions/runs/52199067141), completed successfully on 28 December 2026.
- Nine passing jobs: privileged workflow syntax/policy lint; prototype tests; deployed Supabase API smoke tests; PostgreSQL tenant-isolation tests; backend validation; quote calculator tests; E.V.O. Codespace agent tests; Cassia webhook tests; E.V.O. repository-health reporter tests.
- API smoke coverage verifies public health and exact CORS origin plus rejection of missing/invalid bearer tokens. It does not test a valid signed-in browser lifecycle or E.V.O. operator authorization.
- Scheduled E.V.O. hosted worker run [52240542882](https://github.com/Astrion-AGI/astrion-core/actions/runs/52240542882) completed successfully. This is a workflow success signal, not independent proof that all queued work was safe, correct or merged.
- Open Racing-related PR [#436](https://github.com/Astrion-AGI/astrion-core/pull/436) documents the circuit factory geometry integration contract and is stacked on PR #435. Its own description explicitly says no live scene migration, no banking-aware frames, no per-sample width/surface zones, no device test, merge or release. Keep it as staged engineering work, not a completed Racing milestone.

## 2. Supabase live deployment and advisor review

Project `astrion-business-assistant` (`jrkcehrkgqxueveklpsw`) is ACTIVE_HEALTHY in `eu-west-1`, PostgreSQL 17.12. The live migration history now contains **29 entries**, including E.V.O. hosted control, task, Racing dispatch and browser-command migrations through 27 December. This supersedes the earlier five-migration snapshot.

Four public tables were inspected with verbose metadata:
- `tenants`: RLS enabled, 1 row
- `memberships`: RLS enabled, 1 row
- `enquiries`: RLS enabled, 5 rows
- `evo_records`: RLS enabled, 3 rows

These counts are not customer traction. The five enquiries are previously classified synthetic. E.V.O. record contents were not inspected. No database writes occurred in this review.

Current advisor findings:
- **Warning:** four authenticated SECURITY DEFINER E.V.O. RPCs listed above. Investigate and fix the founder/operator authorization boundary.
- **Warning:** leaked-password protection disabled. Supabase documentation says this feature is available on Pro and above, so it is not an actionable Free-plan toggle. Do not upgrade: Pro exceeds the existing USD 20/month infrastructure ceiling. Compensating controls include strong password requirements, email confirmation, rate limits/CAPTCHA, and secure recovery; verify what the current plan actually supports.
- **Info:** five private E.V.O. tables have RLS enabled but no policies. They are in the non-exposed `private` schema and have client-role table privileges revoked; this can be intentional service-role-only design. Keep checking grants and schema exposure.
- **Info:** two unindexed foreign keys remain: `private.evo_control_commands.requested_by` and `public.evo_records.created_by`. A source-only index migration exists for the latter but has not been applied to the live project. The private queue index requires workload-aware evaluation.
- **Info:** four unused indexes. With very low row counts and no real workload, do not drop them solely from the advisor notice.
- No health-category issue was reported.

Remediation design recommendation: introduce a dedicated, non-user-self-assignable operator identity boundary (for example, a server-managed `app_metadata` claim or a private operator allowlist administered only by a trusted service role). Keep owner membership as an additional business/workspace check, not as proof of founder identity. Rework all four RPCs consistently; add regression tests proving a newly registered user can create a tenant but cannot enqueue, authorize, or read privileged E.V.O. control/task records. Test the positive founder/operator case and user-bound result isolation. Review all other control RPCs for the same assumption. **Do not apply a live migration until the revised test suite and owner approval are complete.**

## 3. Product and customer discovery

The product remains a hypothesis: an English/French enquiry-to-quotation assistant that captures enquiries, identifies known/missing facts, drafts replies, prepares editable quotations from business-approved prices and tracks manual follow-ups. Human approval remains required for all external messages and quotations.

- First discovery market: **United States**.
- Other priority markets: **Canada, Western Europe and Australia**.
- **Tunisia is not a target customer market.**
- Product languages: **English and French**.
- Segments still under comparison: home/property services and small B2B service providers.
- No verified completed interviews, pilots, paid customers, revenue or willingness-to-pay evidence was found in the reviewed project material. The existing 30-company US candidate list is research-only, not a verified prospect list or permission to contact.

Highest-value commercial learning remains five consent-based US interviews across the two segments, followed by a decision memo comparing frequency/severity of the workflow pain, current workaround, measurable cost, buyer authority, adoption friction and budget. No outreach was sent.

## 4. Competitor pricing refresh — official public pages checked 28 December

| Vendor | Current observed US entry | Important qualification |
|---|---:|---|
| Jobber | $22/mo effective annual promotional rate; then $29/mo | Promotion applies to new customers and is advertised through 31 Dec 2026; annual prepayment |
| Housecall Pro | $59/mo | Basic, one user, billed annually |
| HoneyBook | $30/mo | Starter, billed annually |
| Bonsai | $9/user/mo Basic; $19/user/mo Essentials | Annual rates; monthly equivalents shown by Bonsai are $15 and $25 |
| Pipedrive | $14/seat/mo Lite; $39/seat/mo Growth | Annual billing |

Sources: [Jobber pricing](https://www.getjobber.com/pricing/), [Housecall Pro pricing](https://www.housecallpro.com/pricing/), [HoneyBook pricing](https://www.honeybook.com/pricing), [Bonsai pricing detail](https://www.hellobonsai.com/blog/crm-for-freelancers), [Pipedrive pricing](https://www.pipedrive.com/en/pricing).

These are changing vendor prices, not perfectly comparable products. Jobber's $22 is a limited promotional effective rate, not its enduring list price. ASTRION's proposed $19/month remains an unvalidated hypothesis and must not be marketed as an available plan. ASTRION has materially narrower scope than Jobber/Housecall Pro and must not claim to replace their full field-service operations.

## 5. Payment eligibility and provider fit

Merchant-country eligibility and buyer-country eligibility are separate checks.

- **Paddle:** its supplier-country page does not list Tunisia among unsupported supplier jurisdictions, which is a positive screening signal only—not approval. Payouts are monthly, with a minimum threshold of $100; wire transfer and Payoneer are documented. Obtain written confirmation of the founder's precise seller classification, Tunisia payout route, banking/Payoneer compatibility and any applicable fees before relying on it. [Supplier eligibility](https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported) · [Payout schedule and methods](https://www.paddle.com/help/manage/get-paid/when-and-how-do-i-get-paid).
- **CoinGate:** its supported merchant-country list does not include Tunisia. Treat it as unavailable unless the provider confirms otherwise in writing. [Supported countries](https://coingate.com/supported-countries).
- **NOWPayments:** its FAQ broadly says global except where prohibited, but the current Terms of Service search result contains a prohibited-jurisdiction clause that excludes US residents/citizens and other major ASTRION buyer markets. This is a serious buyer-market mismatch; do not integrate until the exact current terms and buyer restrictions are resolved in writing. [FAQ](https://nowpayments.io/help/about-nowpayments/about) · [Terms](https://nowpayments.io/doc/fd-tos.pdf?v=1.3).
- **Cassia:** technically supports invoice APIs and signed webhooks, with fulfilment after `invoice.confirmed`; its published rate is 1% of received payments. It remains an unverified vendor candidate, not an approved merchant or legally cleared payment route. Continue testnet-only development; no API key, wallet, mainnet transaction or live checkout was used. [Docs](https://cassiapay.com/docs) · [Webhook lifecycle](https://cassiapay.com/docs/webhooks/receiving) · [Published fees](https://cassiapay.com/).
- **Stripe:** opening an account in another country requires a genuine legal entity, tax ID, physical location, phone, ID, working website and physical bank account in that country. Do not use a borrowed address or nominee workaround. [Stripe requirements](https://support.stripe.com/questions/requirements-to-open-a-stripe-account-in-another-country?locale=en-US).

No provider was approved or connected for live payment acceptance. No live credentials or mainnet crypto activity occurred.

## 6. Remaining launch gates

1. **Resolve the E.V.O. operator authorization defect** before allowing the hosted worker to consume commands from a publicly accessible authenticated RPC surface.
2. Full signed-in browser E2E: signup, email confirmation, sign-in, session expiry/refresh, recovery, tenant CRUD, logout.
3. Independent review of deployed API/RLS/functions, secret handling, worker trust boundary, SSRF/DNS rebinding, replay/idempotency and audit trails.
4. Rate limits, abuse controls, structured monitoring, alerting, request correlation and incident response.
5. Data export, deletion, retention and tested backup restoration.
6. Legal/privacy review for intended buyer markets and actual founder operating jurisdiction; support/contact details and final seller disclosures.
7. Five real customer interviews before selecting the beachhead or validating the $19 price.
8. Payment-provider written eligibility and payout confirmation before any live payment design.

## Evidence classifications

- **Live verified:** Supabase project status, PostgreSQL version/region, migration history, table/RLS metadata, advisor findings and current function definitions/grants.
- **CI verified:** nine-job main quality workflow, PostgreSQL 16 test shim/migration tests, Deno and Node test suites, API health/CORS/invalid-token smoke tests. CI tests are not production security certification.
- **Scheduled workflow verified:** E.V.O. hosted worker run completed successfully; individual task output and business correctness are not inferred from the green status alone.
- **Mock/synthetic:** PostgreSQL isolation and E.V.O. owner-task tests use synthetic identities and rollback transactions; quote/Cassia tests use deterministic or mocked inputs. No live payment flow was exercised.
- **Hypotheses:** $19/month entry, $39/month later tier, target segment choice and customer value proposition.
- **Not verified:** customer demand, customer outcomes, real AI workflow, production security, legal clearance, provider onboarding, live checkout or payment acceptance.

## Single highest-value next step

**Implement and test a trusted ASTRION-operator identity gate across every E.V.O. hosted-control RPC.** This is the immediate security priority because the current generic workspace-owner check can be self-satisfied by ordinary authenticated users who create a tenant. Only after the regression suite proves that boundary should the founder approve applying the migration to the live Supabase project.
