# ASTRION Prototype QA — 16 December 2026

**Status:** Partial QA completed; not production-ready.  
**Scope:** Static source review, targeted code correction, and deterministic quote-calculator unit tests. No independent cross-browser or real-device testing is claimed.

## Executed checks

### Quote arithmetic unit tests

Executed the existing Node.js test suite against the repository's quote-calculator module and test file.

**Result: 10 passed, 0 failed.** The latest GitHub Actions run on commit `6a6205befaa2286d042cd361cb3e1603043e2c29` completed successfully; its log confirms 10 tests passed and none failed.

Covered:
- untaxed quote;
- tax calculation;
- zero quantity/price;
- negative quantity and price rejection;
- tax lower/upper bounds;
- non-finite input rejection;
- two-decimal rounding;
- fractional service quantity;
- arithmetic overflow rejection.

These tests validate the deterministic helper only. They do not prove tax compliance, currency-specific precision, complete UI correctness, or production security.

## Source review findings

Reviewed the prototype HTML, quote-calculator module, quote-calculator tests, and backend architecture proposal.

### Additional source-level checks

- Checked the English/French translation dictionaries: 54 keys in each, with no missing keys in either language.
- Checked every `data-i18n` and `data-i18n-placeholder` reference against the English dictionary: no missing markup translations.
- Checked static HTML IDs: no duplicate IDs found.
- These are source-level checks only; they do not replace browser, keyboard, screen-reader or mobile-device testing.

### Corrections committed

Found that the language toggle translated the enquiry workspace status selector but left the enquiry-list status filter in English. Updated the language-switch function to translate all filter options in English and French.

Commit: `98beafc25889724958d4365d078e2beeaad5dbcc` — bilingual filter translation.

A second workflow correction stages the selected pipeline status until the user presses **Save**, avoiding an apparent save action after the status has already changed in memory. Commit: `6a6205befaa2286d042cd361cb3e1603043e2c29`.

### Remaining QA risks

1. **No browser/device verification:** desktop, Android mobile, tablet and keyboard-only testing remain outstanding.
2. **Language parity:** the new filter translation fix needs a real browser regression test; review all labels, prompts, status states and empty/error messages in both languages.
3. **Currency handling:** the demo accepts any three-letter currency code and formats all amounts to two decimals. Currency-specific decimal rules and validation are not implemented.
4. **Quote arithmetic:** floating-point arithmetic is acceptable for this limited demo test but production quote persistence should use integer minor units or a decimal library with currency-specific precision and explicit rounding policy.
5. **Tax:** the UI correctly warns users to verify tax, but no jurisdictional tax engine or legal tax calculation exists.
6. **Data persistence:** edits exist only in browser memory/session; there is no backend or durable storage.
7. **Security:** synthetic demo data only. No authentication, tenant isolation, API security, production data retention, deletion/export, or independent security testing.
8. **AI:** reply drafting is deterministic template text, not connected to an AI model.
9. **Accessibility:** source includes focus-visible styles and an aria-live feedback region, but a full screen-reader/keyboard audit is still needed.
10. **Workflow semantics:** status updates are applied immediately in memory while the Save button saves only the follow-up/status state; user expectations should be tested and clarified.

## Release decision

**Prototype demonstration only. Not approved for real customer data or paid production pilots.**

Before a supervised pilot:
- run independent desktop and Android browser QA;
- test the French language fix;
- validate all quote edge cases and currency handling;
- add backend, authentication, tenant isolation and auditability;
- complete privacy/security review and data export/deletion;
- define AI provider, server-side secrets, output validation, usage limits and human approval;
- ensure the product can operate manually if AI fails.

No live customer data should be entered into the current static prototype.
