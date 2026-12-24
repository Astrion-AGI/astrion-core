# Guardian continuity decision record

**Date:** 2026-12-24  
**Project:** ASTRION / E.V.O. Guardian  
**Status:** Recorded in the Guardian foundation branch; not merged or deployed.

## Founder direction

The founder assigned the assistant an ongoing responsibility to help protect ASTRION and make it independent and secure, requested that the discussion be preserved, and directed implementation to begin.

## Decisions recorded

1. E.V.O. Guardian is the preservation, security, verification, audit and recovery subsystem for ASTRION.
2. The engineering target is recoverable continuity, not a false promise of literal eternity or perfect security.
3. ASTRION must not depend on one AI provider, model, connector, Git host, cloud platform, database, device or credential for its identity, memory, intellectual assets or ability to recover.
4. ChatGPT conversation context is a collaboration channel, not ASTRION's only system of record.
5. Critical knowledge and technical assets must be portable, integrity-checked and restorable outside their primary provider.
6. The first resilience priority is independent preservation and tested restoration. Do not migrate a functioning service merely to react to a misunderstood quota warning.
7. All alternative providers must be checked for current access, terms, security, cost and actual restore/execution capability before being treated as a fallback.
8. No spending, external outreach, credential changes, ownership changes, destructive action, production deployment or approval-gate bypass is authorised by this general mandate.

## Current implementation state

- Existing Guardian foundation documents are on branch `feat/evo-guardian-foundation`.
- The architecture document now includes an AI/platform independence constitution, provider-loss response matrix, mandatory independence tests and operating mandate.
- The foundation is isolated from `main` on `feat/evo-guardian-foundation`; draft PR #113 was opened and marked ready for review. It remains unmerged; no production deployment occurred.
- Independent mirror, alternate scheduler, off-provider backup and restore drills remain unimplemented/unverified.
- The first read-only inventory and SENTINEL workflow/Supabase metadata review are recorded in `guardian/ASSET_REGISTER.md` and `guardian/SECURITY_FINDINGS.md`.

## Immediate next engineering sequence

1. Finish read-only inventory of repositories, workflows, Supabase schema/migrations and critical dependencies.
2. Produce a portable source preservation package and SHA-256 manifest.
3. Identify an independently controlled backup destination and confirm its access, encryption, retention and cost before writing to it.
4. Design a portable E.V.O. worker contract and test an alternate scheduler with a harmless idempotent health check.
5. Conduct isolated Git and database restore drills; record measured recovery objectives.
6. Complete SENTINEL security review before any production rollout.

## Verification rule

A capability is not marked complete because a document describes it. Mark it complete only after the operation succeeds and evidence (timestamp, source, destination, hashes, test result and measured recovery time) is recorded.
