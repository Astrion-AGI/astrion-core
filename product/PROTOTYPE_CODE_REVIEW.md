# ASTRION Prototype — Code Review and QA Execution Record

**Review date:** 16 December 2026  
**Scope:** Static code inspection of `prototype/index.html` and execution of `product/quote-calculator.test.mjs`.  
**Important:** This is not a full browser/device accessibility or end-to-end test.

## 1. Executed automated test

The quote arithmetic module and its existing test file were retrieved from the feature branch and run with Node's test runner in an isolated local folder.

**Result: 10 passed, 0 failed.**

Coverage includes:
- untaxed and taxed calculations;
- zero quantity and zero price;
- negative values;
- tax above and below allowed bounds;
- non-finite inputs;
- rounding;
- fractional quantities;
- arithmetic overflow.

The tests validate the deterministic arithmetic helper only. They do not validate the browser UI, local date behaviour, currency display, tax law, or real quote correctness.

## 2. Static code review findings

### Finding P-01 — Status changes are applied before Save
**Status: Fixed in feature branch**  
Removed the immediate mutation handler. The selected status is now applied when Save Changes is clicked, alongside the follow-up date. Browser interaction testing is still required.

### Finding P-02 — “Quotes drafted” metric counts status values
**Status: Fixed in feature branch**  
Renamed the metric to “Enquiries marked quoted” (and translated it in French). The underlying count remains a pipeline-status count, not a quote-object count.

### Finding P-03 — Quote total is not linked to a saved enquiry quote
**Severity:** Medium  
The quote builder calculates and displays a total, but there is no persistent quotation record, line-item list, approval state or link between a quote and a lead.

**Recommendation:** Keep it clearly labelled as a calculator demo. In the next version, create a quote draft object linked to an enquiry, with itemised lines, currency, assumptions, tax label, version and approval status.

### Finding P-04 — Prototype changes are memory-only
**Severity:** Low for demo; release blocker for production  
Enquiries and status changes exist only in JavaScript memory and reset on refresh.

**Recommendation:** Keep synthetic data only in the public demo. Do not represent the current prototype as a persistent business application.

### Finding P-05 — Browser clipboard permission is environment-dependent
**Severity:** Low  
The copy action uses the Clipboard API and may fail in unsupported or insecure browser contexts. A failure message is provided.

**Recommendation:** Test on target mobile browsers and provide a manual-select fallback.

## 3. Positive static observations

- The prototype prominently warns users that it is simulated and not real AI.
- It tells users not to enter real customer personal data.
- It has no external message-sending action.
- User-supplied text is escaped before insertion into enquiry table markup.
- Quote calculations are delegated to a deterministic helper with bounds checks.
- English/French interface strings are present.
- Responsive CSS breakpoints and visible keyboard focus styles are present.

These observations are based on source inspection, not a complete security or accessibility audit.

## 4. Not yet tested

- Browser rendering at 360px, 768px and desktop widths.
- Keyboard-only interaction and screen-reader behaviour.
- Actual clipboard behaviour on Android Chrome and desktop browsers.
- Language switching through every UI state.
- Follow-up date boundary cases across time zones and daylight-saving changes.
- HTML/script payloads in all user-controlled fields.
- Full enquiry create/search/filter/edit flows in a real browser.
- Real-device performance and visual overflow.
- Any backend, authentication, HubSpot or AI integration (none is connected).

## 5. Release decision

P-01 and P-02 were corrected in the feature branch. P-03 remains open: there is no persistent quote entity, line-item model or approval lifecycle. **Prototype remains demo-only.** The arithmetic helper's existing tests pass, but browser/device QA remains outstanding.
