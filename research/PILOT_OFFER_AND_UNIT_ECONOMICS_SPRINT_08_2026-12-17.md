# ASTRION Pilot Offer and Unit Economics — Sprint 08
Date: 2026-12-17
Status: internal hypothesis and service design; no customers or validated prices.

## Recommended first offer

**Invoice & Compliance Readiness Desk for Commercial Subcontractors**

One sentence: ASTRION prepares and checks a subcontractor's recurring invoice/pay-application paperwork against the main contractor's checklist, flags missing or inconsistent items, and returns a human-reviewed submission pack plus a deadline/status tracker.

Do not promise faster payment. Promise a more complete, traceable submission process and less administrative rework, measured against the customer's baseline.

## Initial ideal customer profile

- 11–50 employees, with 5–10 as a secondary segment if commercial workload is substantial.
- Specialist commercial subcontractor / trade vendor: electrical, MEP, plumbing, structural steel, façade, fire protection, concrete, drywall, access, restoration, facilities maintenance.
- Regularly works for general contractors, developers, property managers or facilities-management companies.
- At least 2 recurring customer portals or customer-specific invoice requirements; ideally 3+.
- At least 10 invoice/pay-application packets monthly or repeated certificate/compliance renewals.
- Has an owner, finance manager, controller or office manager who personally feels the admin burden.
- Existing accounting system (Xero, QuickBooks, Sage, Jonas, etc.) and a process based on email, PDFs, spreadsheets or customer portals.
- Evidence of operational software spend is a useful budget signal; AI spend is not mandatory for this offer.

Disqualifiers:
- Sole trader / very low invoice volume.
- Primarily residential cash jobs without recurring commercial portal requirements.
- All invoice and compliance work already handled cleanly by an existing platform.
- Wants ASTRION to log in as them, submit legal forms without review, alter payment details, certify insurance coverage, interpret contracts or chase debtors.
- No lawful and viable payment route from Tunisia.

## Scope of a 14-day pilot

**Phase 0 — baseline (customer provides redacted/synthetic samples first)**
- Count packets, portals, missing items, rejection/resubmission causes, admin minutes and deadlines over a representative recent period.
- Confirm customer portal terms and whether any third-party handling is permitted.
- Agree one portal/customer requirement set only.

**Phase 1 — assisted processing**
- Customer sends documents to a controlled intake folder or email address.
- ASTRION extracts invoice number, date, job/project, PO/reference, amount, tax fields, line items, certificate expiry and required attachments.
- Rule-based checks compare documents to the customer's own written checklist and source records.
- AI may help classify/extract text, but all amounts, dates, legal names, bank details and compliance claims are verified by a human.
- Produce a missing-item report, exception list, portal-ready file index and packet cover sheet.
- Customer submits the packet themselves. ASTRION does not log into the customer's portals in pilot 1.
- Customer approves every outward-facing message and every final packet.

**Phase 2 — report**
- Compare admin time per packet, incomplete packet rate, rework/resubmission count, deadline misses and cycle time against baseline.
- Report sample size and limitations; do not claim causality if pilot sample is small or customer process changed concurrently.

## Pricing experiments (hypotheses only)

| Offer | Test price | Included | Purpose |
|---|---:|---|---|
| Paid 14-day pilot | $199–$299 one-time | One customer/portal rule set; up to 10 packets; human-reviewed checklist and exception report | Validate willingness to pay and measure work |
| Starter monthly | $149/month | Up to 10 packets/month; one customer/portal rule set; tracker and expiry reminders | Small recurring volume |
| Growth monthly | $249/month | Up to 25 packets/month; up to 3 customer/portal rule sets; weekly exception report | Target repeatable recurring revenue |
| Additional volume | $5–$10/packet | Only after baseline confirms processing effort | Protect margin |

These are pricing tests, not market prices or validated willingness to pay. Avoid free bespoke implementations. If the first buyer only accepts free, request a short interview and sample data, but do not call it validation.

## Capacity and unit economics

### Delivery time assumptions to validate
- Initial setup: 3–5 hours per customer (checklist mapping, sample extraction, template configuration).
- Packet handling: 5–10 minutes average for clean documents; exception cases may take longer.
- Monthly support/reporting: 30–60 minutes per customer.
- 25 packets/month × 7.5 minutes = 187.5 minutes (~3.1 hours).
- Add 0.75 hours monthly support = ~3.9 hours per Growth customer/month.
- Four Growth customers at $249/month = $996 MRR, requiring roughly 15.6 delivery hours/month plus acquisition, admin and setup.
- Three Growth customers at $249/month = $747 MRR, roughly 11.7 delivery hours/month.
- Two Starter customers at $149 plus two Growth at $249 = $796 MRR, before costs.

These are capacity calculations based on assumptions, not observed throughput. Time every task in the pilot. If exceptions take 20+ minutes per packet, reprice, narrow scope or reject the account.

### Gross margin sensitivity (before founder labour, tax and payment fees)
Illustrative monthly Growth customer at $249:
- If variable software/API cost is $5 and payment/FX cost is $10, cash contribution before labour = $234 (94%).
- If 3.9 hours of founder time are valued at $15/hour, labour cost = $58.50; contribution after valued labour = $175.50 (70.5%).
- At 8 hours/month because of complex exceptions, labour cost = $120; contribution after the same variable costs = $114 (45.8%).
- Therefore the unit-economic control is not AI token cost; it is exception handling and customer support time.

The $5/$10/$15 assumptions are illustrative only. Payment and API fees must be verified before launch. Keep initial tool spend under the founder's $20/month ceiling; use synthetic/manual workflow until payment and demand gates pass.

## Simple break-even and revenue target
- $500 MRR can be reached arithmetically with 2 Growth customers ($498) plus a small add-on or 4 Starter customers ($596).
- $1,000 MRR requires 4 Growth customers ($996) or a mixed package.
- This is a revenue arithmetic target, not a forecast that 2–4 buyers can be acquired in a given period.
- The first paid pilot is a separate proof point. Do not treat one-off pilot revenue as MRR.

## Demo specification (synthetic data only)

Build a simple, static workflow demo:
1. Three synthetic invoices: one clean; one missing PO; one with amount mismatch.
2. Two synthetic purchase orders / job references.
3. One synthetic certificate of insurance with a visible expiry date.
4. One customer-specific portal checklist.
5. One example rejection reason.
6. Output: extracted fields, confidence markers, mismatch flags, missing documents, expiry alert, ready-to-submit checklist, human approval state, and status tracker.

The interface must say "Concept demo — synthetic data only — not a live portal integration." No external API key in the frontend, no live company data, no real documents, no portal login.

## Data protection and operational controls

- Start with redacted or synthetic data; obtain explicit written permission before any real documents.
- Minimize collection: no bank account details, worker identity documents or unrelated personal data.
- Store documents only for an agreed period; provide deletion confirmation after pilot.
- Separate tenants and access; least privilege; encrypt in transit and at rest.
- Never let an LLM make final decisions on payment amount, tax, contractual entitlement, insurance coverage, lien waiver validity, legal compliance or bank details.
- Preserve original files and audit trail; do not silently alter originals.
- Customer approves packet and submission. Customer performs portal upload in pilot 1.
- Verify terms of service and client permissions before any future portal integration or browser automation.

## Tunisia payment gate

Potential routes are not approved:
- Payoneer Payment Request is intended for eligible users and commercial business transactions for goods/services. Its terms prohibit consumer payments and restrict requests to amounts actually due; availability is conditional. This fits B2B service invoices conceptually, but account eligibility, country onboarding, service category, fees, withdrawal to a Tunisian bank and local compliance still require confirmation.
- Paddle is intended for software/apps/digital products; do not use it to collect human-delivered service invoices. It may be considered later for ASTRION SaaS after direct approval and payout verification.
- Stripe and Wise should not be assumed available to a Tunisian resident/entity.
- Tunisian foreign exchange rules require proper documentation and handling through authorized intermediaries; a BCT circular states service exports must be invoiced with measurable units and the contract should identify parties, dates/duration and detailed nature of service. The exact rule applicable to this proposed service, business form and receiving method must be confirmed with the user's bank/accountant.
- No payment test, account opening or transaction was performed.

Sources:
- Payoneer Payment Request: https://www.payoneer.com/payment-request/
- Payoneer terms (eligible Payment Request, commercial business transactions): https://pubs.payoneer.com/legal/PayoneerTermsAndConditionsINC_Feb2026.htm
- BCT Circular 2016-09 (service transfers, invoices/contracts): https://www.cbf.org.tn/wp-content/uploads/2023/01/09-Circulaire-de-la-BCT-aux-intermediaires-agrees-n%C2%B02016-09-du-30-decembre-2016.pdf
- BCT exchange regulation overview: https://www.bct.gov.tn/bct/siteprod/page.jsp?id=67&idAccor=5&la=AN
- Paddle seller support: https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported-by-paddle
- Stripe global availability: https://stripe.com/global
- Wise supported-country page: https://wise.com/help/articles/2813542/where-do-i-need-to-live-to-hold-money-with-wise

## Decision gates before launch

1. At least 3 of 5 interviewees confirm the same repeated workflow problem, with measured time or rejection cost.
2. At least 2 qualified buyers agree to a paid pilot or sign a written paid-pilot proposal; polite interest is not enough.
3. At least one pilot can be delivered without portal credentials or direct submission.
4. The pilot demonstrates measurable time saved or reduced avoidable rework with no material data/security incident.
5. Payment method is approved for this service and founder's legal/business status by Payoneer (if selected), Tunisian bank and qualified accountant/adviser.
6. Contribution margin remains positive after valuing founder time.
7. Only then build a reusable SaaS product or deeper integrations.

## Next execution sequence

- Finish a synthetic demo and internal test.
- Qualify the 15 named construction vendor candidates and replace weak profiles with better-evidenced firms.
- Build five interview questions and sample selection across trades/countries.
- Request founder approval before contacting anyone.
- Test payment eligibility separately from product demand; no transaction without approval.

No outreach, customer interviews, payment tests, account setup, spending, or legal commitments have been made.
