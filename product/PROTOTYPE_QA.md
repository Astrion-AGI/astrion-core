# ASTRION Prototype QA & Release Checklist

**Version:** 0.2  
**Status:** Test plan prepared; browser/device execution still required  
**Test data:** Synthetic only

## Critical functional checks

| Area | Test | Expected result |
|---|---|---|
| Enquiries | Create with fictional name and request | New record appears and can be opened |
| Validation | Cancel either creation prompt | No partial record is created |
| Search | Search by customer, request and detail | Matching rows only |
| Filter | Select each pipeline status | Only matching records appear |
| Status | Change status, then save | Dashboard counts and row status update |
| Follow-up | Set past, today and future dates | Due count uses the current local date; Won/Lost excluded |
| Language | Switch EN ↔ FR | Navigation, labels, statuses and generated reply switch |
| Reply | Generate for selected enquiry | Draft uses selected enquiry; no external send action exists |
| Quote | Quantity 2 × price 25, tax 20% | Total is 60.00 |
| Quote | Negative quantity/price or tax above 100% | Total is not presented as a valid quote |
| Quote | Invalid currency code | Falls back to EUR display label |
| Privacy | Inspect browser network and storage | No customer data sent to a server or persisted |
| Safety | Enter HTML-like text in demo enquiry | Text displays as text, not executable markup |
| Responsive | Test 360px, 768px and desktop widths | No critical overflow; controls remain usable |
| Accessibility | Keyboard-only navigation | Interactive controls reachable and visibly focused |

## Release blockers

- Any external message send or payment action.
- Any API key or secret in client-side code.
- Any real personal data submitted to the static prototype.
- Cross-tenant data exposure in a future backend.
- Incorrect quote arithmetic or silent invalid inputs.
- Unlabelled simulated AI or unsupported claims about accuracy.

## Current known limitations

- Prototype data exists only in browser memory and resets on refresh.
- No backend, authentication, database, real AI or persistent storage.
- Quote arithmetic is an indicative estimate, not tax/accounting advice.
- Browser/device testing has not yet been completed by an independent tester.
- The sample follow-up dates are blank by default to avoid hard-coded dates.

## Execution record

Record each test with date, browser/device, tester, result, defect ID and retest status. Do not mark a test passed until it has actually been executed.
