# Guardian continuity decision record

**Date:** 2026-12-24  
**Project:** ASTRION / E.V.O. Guardian  
**Status:** Guardian foundation and privileged-workflow safeguards are merged to `main`; independent data recovery remains incomplete.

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
9. Database exports containing Auth or user/session material require encryption, access restriction, retention policy and explicit data-handling approval before they are created or uploaded to a third-party destination.

## Current implementation state

- Guardian architecture, asset register, recovery scorecard, recovery runbook, independence plan and security findings are merged to `main`.
- PR #113 (Guardian foundation) was merged earlier.
- PR #114, `security(guardian): gate privileged workflows behind manual confirmation`, was merged by squash on 2026-12-24. Merge commit: `af1671019c426709086da597cb24e743e2126e03`.
- PR #114 passed nine CI jobs against its final head. Sensitive workflows now require explicit manual confirmation inputs. These inputs are operator acknowledgements, not independent reviewer approval.
- The Guardian source-preservation workflow successfully generated and verified a Git bundle archive; it is a temporary source-only artifact, not a complete disaster-recovery copy.
- Supabase organization `Astrion-AGI` is on the Free plan. The project is healthy, but automatic daily backups are not assumed on this plan. Current Supabase documentation recommends regular CLI database exports and off-site backups for Free projects.
- Live metadata review found four public and four private application tables, RLS enabled on all eight, zero Storage buckets and zero Storage object metadata rows. No full database export or alternate database restore has been completed. CLI dumps exclude managed Auth/Storage schemas, so they cannot be treated as complete Supabase account backups.
- A database export path is blocked by lack of an available dump/download operation in the connected tools and lack of a verified database connection string in the execution environment. No secret was retrieved or exposed. Supabase CLI dumps also exclude managed Auth/Storage schemas; separate recovery procedures are required for those services.
- Independent Git hosting, durable off-provider archive, alternate database restore and alternate E.V.O. scheduler remain unverified.

## Immediate next engineering sequence

1. Add a reviewed database backup runbook that separates schema, roles, data and Storage, encrypts sensitive dumps and requires checksum/restore validation.
2. Obtain an approved secure database connection method without exposing credentials in chat, source control or logs.
3. Create an encrypted, off-provider database export and verify its integrity; keep it out of GitHub source archives.
4. Restore schema and synthetic fixtures in an isolated compatible database; validate RLS, grants, functions, triggers and application tests.
5. Complete a full fresh Git source archive after the latest main-branch changes and move it to separately controlled durable storage.
6. Design and test a portable E.V.O. worker contract and alternate scheduler using a harmless idempotent health check.
7. Complete SENTINEL security review before any production rollout.

## Verification rule

A capability is not marked complete because a document describes it. Mark it complete only after the operation succeeds and evidence (timestamp, source, destination, hashes, test result and measured recovery time) is recorded.
