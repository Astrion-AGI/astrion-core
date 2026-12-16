# ASTRION — Execution Backlog
**Updated:** 16 December 2026  
**Status:** Active  
**Purpose:** turn the current strategy into trackable work with evidence-based release gates.

## Operating rule
The founder's instruction is to pursue the strongest evidence-backed, risk-adjusted path to success. Specialist roles are coordinated workstreams, not autonomous deployed agents. The founder retains approval over spending, legal commitments, customer outreach, partnerships, and production releases.



## Market decision — first geography
**Decision (16 December 2026): United States first for customer discovery.** Tunisia is not a target market for the initial customer-validation programme. The founder's concern is that local payment availability, purchasing power, and administrative friction could make it a poor first commercial test. The US is selected provisionally because it offers a large software-buying market, established online payment practices, and strong potential pricing; this is a market-entry hypothesis, not proof of product demand.

- Recruit and interview US businesses remotely; no physical presence is required for discovery.
- Keep Canada, the UK, Western Europe, and Australia as secondary markets for later comparison/expansion.
- Keep product languages English and French. The initial US outreach and demo should be English-first; French remains a product capability for later markets and suitable US/Canadian users.
- Compare the two product segments within the US before selecting a niche. Do not assume home services or B2B services has won.
- Research sources: UK Government software-market analysis identifies the US as the main target export market for surveyed UK software firms due to demand and pricing; Intuit's 2026 AI Impact Report reports regular AI use among surveyed US small/midsize businesses reached 77% by January 2026. These are directional market signals, not evidence that ASTRION customers will buy.



## Founder-side payment and legal feasibility gate
Serving US customers does **not** automatically mean ASTRION can receive their payments from Tunisia. Stripe's official supported-country list does not include Tunisia; Stripe also requires a genuine legal entity, tax ID, physical address, phone, and physical bank account in the country used for a foreign Stripe account. PayPal's official payout country table marks Tunisia as send-only, so it must not be treated as a confirmed receiving route. Before any paid pilot or subscription launch, LEDGER must compare compliant merchant-of-record/payment options available to the founder, verify payout to a Tunisian bank, fees, currency conversion, tax reporting, and local legal requirements. No borrowed address, nominee account, false residency, or circumvention of provider checks.

## Current verified baseline
- Brand and repository exist; ASTRION is an early-stage project.
- First product hypothesis: bilingual English/French enquiry-to-quotation assistant for small service businesses.
- Two unvalidated beachhead candidates: home/property services and small B2B service providers.
- Interactive browser prototype exists and uses synthetic/sample data with simulated drafting.
- Quote arithmetic has a deterministic module and test file; the automated test suite's scope is limited to that arithmetic.
- Customer interview materials and a 30-day go-to-market plan exist; no customer interviews or pilots are claimed completed.
- HubSpot contains an ASTRION company record. Existing sample contacts/deals are demo data, not prospects.
- No secure production backend, authentication, tenant isolation, real AI integration, or live customer data workflow is claimed.

## Priority 0 — Protect focus and truth
| Task | Owner | Acceptance evidence | Status |
|---|---|---|---|
| Keep claims limited to verified capabilities and measured outcomes | ORCHESTRATOR + SENTINEL | Public copy reviewed against repo evidence | Ongoing |
| Keep all customer-facing messages as drafts until human approval | SENTINEL + FORGE | No autonomous send path in MVP | Required |
| Keep real personal/customer data out of the static demo | SENTINEL | Synthetic-data notice visible; no backend persistence | Required |
| Preserve sample/demo CRM records as non-prospect data | LEDGER + PULSE | CRM lists distinguish samples from real leads | Required |

## Priority 1 — Validate the customer problem
| Task | Owner | Acceptance evidence | Status |
|---|---|---|---|
| Build a US-only prospect universe of 30 reachable businesses: 15 home/property, 15 small B2B services | ATLAS + PULSE | Sourced list of US businesses with public business contact route, segment, city/state, and source; no personal data beyond public business contact details | Next |
| Recruit 10–15 owner/manager interviews, aiming for at least 5 per segment | PULSE | Consented interview records using anonymous codes | Not started |
| Conduct the first 5 interviews before expanding feature scope | Founder + ATLAS | Five completed, anonymised interview records | Founder participation needed |
| Observe at least 3 enquiry-to-quote workflows using fictional/redacted examples | NOVA + ATLAS | Workflow maps and time estimates with participant consent | Not started |
| Score both segments using the agreed weighted rubric | ATLAS + ORCHESTRATOR | Evidence-backed segment comparison and confidence notes | Blocked by interviews |
| Decide beachhead, revise, or stop | Founder + ORCHESTRATOR | Written decision memo grounded in interviews | Blocked by evidence |

**Decision gate:** do not commit to niche-specific features or paid acquisition until repeated pain and at least three credible pilot candidates are evidenced.

## Priority 2 — Make the demo persuasive and reliable
| Task | Owner | Acceptance evidence | Status |
|---|---|---|---|
| Run the full prototype QA checklist on mobile and desktop | NOVA + SENTINEL | Dated pass/fail log, device/browser, defect IDs | Not yet independently tested |
| Verify quote arithmetic edge cases and invalid inputs | FORGE + SENTINEL | Automated tests plus manual boundary tests | Existing tests; expand QA |
| Test English/French parity and language-specific status labels | NOVA | Screenshots or test log for all core flows | Pending |
| Test safe rendering of hostile/HTML-like enquiry text | SENTINEL | Text is rendered inertly; no script execution | Pending |
| Produce a 5-minute demo script with one fictional use case | PULSE + NOVA | Reproducible walkthrough and clear simulation disclosure | Next |
| Fix only defects that block comprehension, trust, or core task completion | FORGE | Prioritised defect list and commits | Ongoing |

## Priority 3 — Establish commercial operations
| Task | Owner | Acceptance evidence | Status |
|---|---|---|---|
| Keep ASTRION company record as the CRM parent record | LEDGER | Company record exists | Complete |
| Create a clean prospect process and distinguish real leads from HubSpot samples | PULSE + LEDGER | Approved CRM stages and data hygiene rules | Pending |
| Add only businesses that have been legitimately sourced and contacted/qualified | PULSE | Source, consent/legitimate basis, status and next action recorded | Pending |
| Define a pilot offer after interviews | NOVA + PULSE + LEDGER | Scope, duration, success measures, data terms, price hypothesis | Blocked by evidence |
| Test willingness to pay before fixing list price | LEDGER + PULSE | Price conversations and pilot commitments documented | Blocked by interviews |

No outreach, marketing email, campaign, or contact import is authorised by this backlog. Founder approval is required before customer-facing outreach or bulk data changes.

## Priority 4 — Production engineering and safety
| Task | Owner | Acceptance evidence | Status |
|---|---|---|---|
| Confirm hosting region, budget ceiling, and data-residency needs | Founder + LEDGER | Written constraints | Founder decision needed |
| Select stack only after constraints are known | FORGE | Short architecture comparison with total monthly cost | Blocked |
| Implement authentication and server-side tenant authorization | FORGE + SENTINEL | Automated access-control and cross-tenant tests | Not started |
| Implement tenant-scoped database, backups, export and deletion | FORGE + SENTINEL | Tested migration, restore, export and deletion evidence | Not started |
| Add AI adapter server-side behind a feature flag | FORGE | Secrets never enter browser or Git; schema validation and usage caps | Not started |
| Complete privacy/security review before any real customer data | SENTINEL | No unresolved critical/high findings | Release blocker |
| Complete reliability, accessibility and incident response checks | SENTINEL | Test report and operational runbook | Not started |

## Priority 5 — Sustainable economics and long-term research
| Task | Owner | Acceptance evidence | Status |
|---|---|---|---|
| Model three pricing hypotheses and break-even usage | LEDGER | Cost per task/customer, gross margin and sensitivity table | Next |
| Set a maximum experiment spend before any paid service/API | Founder + LEDGER | Approved spending cap | Founder decision needed |
| Track model cost, support time, retention and contribution margin in pilots | LEDGER | Pilot unit-economics report | After pilot |
| Define one reproducible AI research question after product traction signals | FORGE + SENTINEL | Research plan with baseline, dataset governance and evaluation | Later |
| Fund public-benefit work only after runway, legal and impact safeguards are met | Founder + LEDGER + SENTINEL | Approved budget and measurable beneficiary-led outcome | Later |

## Next execution sequence
1. ATLAS/PULSE: prepare a sourced US-only 30-business recruitment list (15 home/property, 15 small B2B services), prioritising independent owner-led firms and public business contact routes.
2. NOVA/FORGE/SENTINEL: execute prototype QA and produce a defect report.
3. PULSE: prepare the five-minute fictional-data demo and interview recruitment copy.
4. LEDGER: prepare a low-cost operating and AI-usage budget with a hard spend ceiling proposal.
5. Founder: conduct the first five interviews; the project cannot honestly validate demand without access to real potential buyers.
6. ORCHESTRATOR: consolidate evidence into a beachhead decision memo.

## Weekly review format
Every weekly review must report:
- Shipped artifacts and commit links.
- Customer evidence collected (not activity vanity metrics).
- Tests run and defects open/closed.
- Spend and projected recurring cost.
- Risks, blockers, and founder decisions required.
- Next week's measurable outcomes.

## Explicit non-goals until evidence changes
- Building a foundation model or claiming AGI.
- Hiring or deploying autonomous agents.
- Launching paid advertising before conversion evidence.
- Sending automated customer messages.
- Accepting real customer records in the static prototype.
- Registering a legal entity, taking payments, or making tax/legal decisions without jurisdiction-specific professional review.


## Engineering checkpoint — live development backend (16 December 2026)

**Deployed and verified:**
- Dedicated Supabase Free development project is healthy in Europe (`eu-west-1`), PostgreSQL 17.
- Three migrations applied: tenant core, security hardening, and foreign-key lookup indexes.
- `tenants`, `memberships`, and `enquiries` exist with RLS enabled; live transaction-scoped synthetic-user tests verified tenant creation, own-tenant writes, cross-tenant read/update denial, and blocked membership self-assignment. Test transaction rolled back; tables remain empty.
- API Edge Function `api` is ACTIVE at version 4. Public health route is unauthenticated by design; all protected routes manually require and verify a bearer token with Supabase Auth and use caller context for RLS.
- Prototype public config points to the project using only the publishable key. No service-role/secret key is in frontend or Git.
- Added indexes for `memberships.user_id` and `enquiries.created_by`; Supabase no longer reports unindexed foreign keys. New indexes are naturally unused while the database is empty.
- Exact-origin public health/CORS smoke test and the previous six-job CI workflow passed in [run 49856291714](https://github.com/Astrion-AGI/astrion-core/actions/runs/49856291714).

**Still not complete / not verified:**
- No independent synthetic-account end-to-end test of signup, email confirmation, login, workspace creation, enquiry CRUD and logout.
- Access-token refresh is now handled in memory before protected requests, with one retry after 401; invalid refresh tokens clear the session. Browser page refresh still ends the session because no persistent token storage is used.
- No production backup/restore, export/deletion, retention, audit log, rate limiting, abuse controls, incident response or independent production security approval.
- No AI provider, real customer communications, billing, checkout or live payments.
- No real customer data. Do not use the development project for customer records.

**Next sequence:**
1. Run a dedicated synthetic-user browser end-to-end test; inspect Supabase Auth email confirmation and recovery settings before enabling any external user onboarding.
2. Fix and test session lifecycle and user-facing error/empty states.
3. Complete the product's missing operational controls and second security review before a supervised pilot.
4. In parallel, founder-led customer discovery in the US must establish a real problem and at least three credible pilot candidates; no outreach is sent without approval.
5. Confirm compliant merchant onboarding and payout route before accepting any payment.
6. Keep production deployment, paid infrastructure and customer data blocked until all release gates pass.

**Evidence and limits:** [deployment report](SUPABASE_DEVELOPMENT_BACKEND_DEPLOYMENT_2026-12-16.md), [security review](BACKEND_SECURITY_REVIEW_2026-12-16.md), and [six-job CI run](https://github.com/Astrion-AGI/astrion-core/actions/runs/49856291714). The last link predates the new index migration; a fresh CI run must pass before the new migration is considered fully CI-verified.
