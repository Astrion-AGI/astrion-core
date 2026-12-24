# E.V.O. Guardian — Asset Register

**Purpose:** identify what ASTRION must preserve and how to recover it.  
**Rule:** unknown is a valid status; never mark an asset protected without evidence.  
**Security:** do not enter passwords, API keys, access tokens, private keys, recovery codes, identity documents or customer personal data here.

## Status vocabulary
- **Verified:** checked directly during the current review; include date and evidence.
- **Partial:** some components checked, important gaps remain.
- **Unknown:** not yet checked.
- **At risk:** known weakness or single point of failure.
- **Protected:** independent copy exists and a restore test passed.
- **Not applicable:** reason recorded.

## Inventory

| Asset / system | Criticality | Current known location | Owner/control | Independent copy | Restore test | Status / next action |
|---|---|---|---|---|---|---|
| Main source repository | Critical | GitHub: Astrion-AGI/astrion-core | GitHub org/account access previously verified; recheck | Unknown | Not tested | At risk until independent Git bundle/mirror verified |
| Public website repository | Important | GitHub: Astrion-AGI/Astrion-AGI.github.io | Recheck | Unknown | Not tested | Unknown |
| Canonical project memory | Critical | ASTRION_PROJECT_MEMORY.md in main repo | Repo access | Unknown outside GitHub | Not tested | At risk |
| E.V.O. architecture and agent specifications | Critical | EVO_ARCHITECTURE.md, agents/ | Repo access | Unknown outside GitHub | Not tested | At risk |
| E.V.O. dashboard/source | Important | evo/ in main repo | Repo access | Unknown outside GitHub | Not tested | Unknown |
| Supabase schema and migrations | Critical | Supabase project jrkcehrkgqxueveklpsw; repository migrations | Project access | Export not verified | Not tested | At risk |
| E.V.O. shared records | Important | Supabase public.evo_records | Project access | Export not verified | Not tested | At risk; synthetic-only |
| Supabase private task/control queues | Important | Supabase private schema | Service access | Export not verified | Not tested | At risk; do not expose payloads/secrets |
| GitHub Actions workflows | Important | .github/workflows/ | Repo access | Source is in GitHub | Not tested elsewhere | Partial |
| Domains and DNS | Critical | Public site domain/GitHub Pages; registrar unknown | Unknown | DNS export unknown | Not tested | Unknown |
| Email and recovery accounts | Critical | Provider/account details not recorded here | Founder-controlled; verify | Recovery path unknown | Not tested | Unknown; do not record credentials |
| Provider/API credentials | Critical | Secret stores only; exact inventory must not expose values | Founder/admin control | Recovery/rotation path unknown | Not tested | Unknown; inventory names/owners only |
| IP, authorship and licence evidence | Critical | Git history, project records; formal register absent | Founder/legal owner to verify | Unknown | Not applicable | At risk; provenance and licence audit needed |
| Research and datasets | Important | Repository/project sources; full inventory pending | Varies | Unknown | Not tested | Unknown |
| Build and restore instructions | Critical | Repo docs/workflows; completeness unverified | Engineering | Unknown | Not tested | Partial |
| Payment/finance provider access | Important | Provider accounts; current state must be rechecked | Founder | Recovery path unknown | Not tested | Unknown |

## Required fields for every new asset

- Stable asset ID and human-readable name
- Criticality and data classification
- Legal/operational owner (verified, not assumed)
- Primary provider, account and region (never credentials)
- Dependencies and failure modes
- Export format and last successful export
- Backup location, encryption and access owner
- SHA-256 manifest / integrity evidence
- Last successful restore test and measured RPO/RTO
- Retention/deletion requirements
- Cost and renewal date
- Recovery runbook and responsible role
- Evidence links, verification date and confidence

## Inventory policy

1. Begin read-only.
2. Record only metadata needed for continuity.
3. Never fetch or print secret values.
4. Separate synthetic and real data; do not export real personal data without a reviewed lawful basis and explicit approval.
5. Mark each unknown clearly; do not infer that a service's presence means its data is backed up.
6. Reconcile this register after every material architecture, account, provider or ownership change.
