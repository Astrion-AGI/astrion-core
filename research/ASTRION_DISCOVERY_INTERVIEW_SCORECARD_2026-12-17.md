# ASTRION — Discovery Interview Scorecard
**Research track:** Invoice & Compliance Readiness Desk for Commercial Subcontractors  
**Version:** 1.0 — 17 December 2026  
**Status:** Research instrument; no customer validation has yet occurred.

## Purpose
Test whether small and midsized commercial subcontractors have a frequent, costly, insufficiently solved workflow around invoice preparation, purchase-order matching, customer portal requirements and supporting compliance documents.

Do not lead the interviewee toward the proposed solution. Ask about the last real occurrence, not hypothetical interest. Do not request confidential documents, portal credentials, bank details, personal data or customer names.

## 15-minute interview guide

### A. Role and context (2 min)
1. What is your role, and which parts of finance, commercial administration or project paperwork do you personally handle?
2. Roughly how many active projects and main-contractor/customer relationships do you support at a time?

### B. Current workflow (4 min)
3. Please walk me through the most recent invoice from completion of work to submission and acceptance.
4. What documents or checks are required before an invoice can be submitted (PO, application, timesheets, delivery evidence, insurance/certificates, forms)?
5. How many different customer portals or submission formats do you deal with?
6. Which steps are manual, repeated, or handled in spreadsheets/email?

### C. Frequency and cost (4 min)
7. In a typical month, approximately how many invoices or payment applications do you prepare?
8. In the last 30 days, how many were delayed, rejected, corrected or resubmitted because of missing or inconsistent information?
9. For the most recent example, what caused it and how much staff time did the correction take?
10. Does this create measurable costs: admin hours, delayed billing, missed application windows, deductions, disputes or delayed cash collection? Separate direct evidence from estimates.

### D. Existing solutions and budget (3 min)
11. What software, outsourced service or internal process do you currently use? Which parts are paid for, and approximately what does it cost (optional)?
12. What have you already tried to improve this workflow? Why did it succeed or fail?
13. Who owns the budget and who would approve a change?

### E. Test urgency and willingness to pay (2 min)
14. If you could change one part of this process next month, what would you change first, and why?
15. Have you paid to solve this exact problem before? What did you buy and what outcome did you get?
16. What would need to be true for a small, controlled trial to be worth considering? Do not quote a price unless the interviewee asks; record their unprompted price/budget statements verbatim.

## Evidence capture
For each interview, record:
- Company, country, date; respondent role (avoid unnecessary personal details).
- Project count band; monthly invoice volume band; number of customer portals.
- Current process and software; evidence of paid AI/automation (verified / reported / public signal / unknown).
- Exceptions in last 30 days; minutes per exception; consequence; source (direct recall / estimate / documentary evidence not collected).
- Current workaround and switching barriers.
- Economic buyer, budget ownership, procurement/security requirements.
- Unprompted willingness-to-pay statement and exact context.
- Follow-up permission and next step.
- Researcher confidence: high / medium / low, with reason.

## Scoring rubric (0–4; score only what was evidenced)
| Dimension | 0 | 2 | 4 |
|---|---|---|---|
| Pain frequency | No recent occurrence | Monthly | Weekly or more |
| Economic impact | No identifiable cost | Some staff time/rework | Quantified material cost or cash-flow impact |
| Workflow fit | No relevant portal/document workflow | Some relevant steps | Repeated cross-customer checks and packet preparation |
| Existing spend | No spend/evidence | Adjacent paid tools | Paid solution/service for this exact workflow |
| Buyer access | No identified owner | Influencer identified | Budget owner engaged |
| Urgency | No priority | Considering improvement | Active search / deadline / budget |
| Willingness to pay | Rejects paid solution | Conditional/unclear | Prior spend or explicit credible budget for this outcome |

**Important:** A high score is not a validated purchase probability. Do not average missing evidence as zero; mark unknown. Preserve verbatim quotes and contradictory evidence.

## Qualification and disqualification signals
**Strong positive:** recent specific example; repeat frequency; measured time/cost; buyer can name a budget owner; current workaround is painful; prior spend on the same problem; willingness to evaluate a narrow pilot.

**Weak signal:** generic interest in AI, compliments, survey completion, “send me information,” or willingness to take another call without a concrete pain example.

**Negative:** few invoices, one simple portal, low exception rate, existing system solves it well, no measurable consequence, no buyer access, unacceptable data/security requirements, or no realistic legal/payment route.

## Post-interview coding
Use one row per company and one row per workflow/exception. Keep reported, inferred and externally verified values in separate fields. Never invent missing values.

Suggested columns:
`company_id,country,sector,respondent_role,project_count_band,monthly_invoice_band,portal_count,exceptions_30d,minutes_per_exception,impact_type,impact_amount,currency,evidence_type,current_tools,paid_ai_status,budget_owner,urgency,willingness_to_pay_verbatim,followup_permission,dimension_scores,confidence,notes`

## Decision gate after five interviews
Five interviews are qualitative discovery, not an econometric sample. Do not fit logistic regression or claim market-wide conversion rates from n=5.

Proceed to a paid-pilot test only if:
- At least 3 of 5 describe a recent, concrete and recurring problem (not just general admin burden);
- At least 2 quantify meaningful time/cost or cash-flow consequences;
- At least 2 identify a reachable budget owner or prior spend on the workflow;
- At least 1 expresses credible willingness to evaluate a paid, narrowly scoped pilot;
- No unresolved critical privacy, security, legal or payment blocker makes delivery infeasible.

If the gate fails, revise or abandon the niche and compare against the MSP cohort. Passing the gate permits a controlled pilot offer; it does not prove product-market fit.

## Research ethics and safety
- Participation is voluntary; no pressure or repeated follow-up after refusal.
- No recording without explicit permission.
- No confidential documents or customer-identifying information.
- Do not claim ASTRION has customers, validated results or production-grade AI.
- Keep synthetic demonstration data clearly labelled as fictional.
