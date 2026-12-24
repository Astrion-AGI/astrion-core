# E.V.O. Guardian — ASTRION Preservation, Security & Continuity

**Status:** foundation specification; implementation not yet deployed  
**Branch:** `feat/evo-guardian-foundation`  
**Scope:** protect ASTRION's ability to survive failures, recover independently, and continue operating safely.

## 1. Mission and honest guarantee

Guardian is ASTRION's protection and continuity subsystem. It reduces the probability and impact of loss; it cannot promise literal immortality, perfect security, uninterrupted availability, or legal protection in every jurisdiction.

The design objective is **recoverable continuity**: no single account, provider, device, person, credential, model, region, or storage system should be able to erase every usable copy of ASTRION's essential assets.

Guardian must prefer prevention, detection, evidence, and reversible recovery over autonomous intervention.

## 2. Non-negotiable invariants

1. **No single point of total loss.** Critical assets have at least two independently controlled copies; the long-term target is 3-2-1-1-0 (three copies, two media/systems, one geographically separate, one immutable/offline, zero unverified backup errors).
2. **Backups are not backups until restored.** Every critical backup has integrity evidence, a restore procedure, a restore test, a timestamp, and an owner.
3. **Least privilege.** Guardian read-only by default. Separate identities and credentials for inventory, backup creation, verification, restore, and administration.
4. **No self-destruction.** Guardian cannot delete or overwrite the last known-good copy, disable all logging, revoke the founder's access, or alter ownership/critical credentials.
5. **Human approval for irreversible actions.** No autonomous production deployment, public/private visibility change, account/ownership change, credential rotation, legal filing, payment, external message, or destructive restore.
6. **Secrets stay out of source and knowledge exports.** Store secret references and recovery instructions, never raw tokens/passwords/private keys in Git, logs, model prompts, or ordinary backups.
7. **Evidence before claims.** Report observed, inferred, and unknown separately. Never label an asset safe or backed up without a verifiable test.
8. **Provider independence.** Preserve portable formats and documented rebuild steps; do not make any single AI, cloud, database, Git host, or domain registrar indispensable.
9. **Privacy by minimisation.** Synthetic data by default. Back up personal/customer data only after a documented lawful basis, retention policy, access controls, and explicit approval.
10. **Fail closed.** If identity, scope, integrity, or approval cannot be verified, stop the risky operation and preserve evidence.

## 3. Protection domains

### A. Intellectual and technical assets
- Source repositories, complete Git history, branches, tags, release artifacts, tests, CI definitions, infrastructure definitions, schemas, migrations, API contracts, architecture decisions, product specifications, research, datasets and provenance.
- Build manifests: runtime versions, dependencies, lockfiles, licences, build/test commands, expected outputs and known limitations.
- No secrets or private customer data in repository snapshots.

### B. Knowledge and decision continuity
- Canonical project memory, decision ledger, research evidence, experiments, evaluations, agent charters, operating procedures, incident records and artifact indexes.
- Each decision records date, rationale, evidence, confidence, owner, status and superseded decision.
- Export to documented, open formats (Markdown, JSON, CSV, SQL where appropriate); preserve source references and hashes.

### C. Data and service continuity
- Supabase schema, migrations, policies, functions, configuration inventory, synthetic fixtures and approved data exports.
- GitHub repositories, Actions/workflow definitions, Pages configuration, release history and recovery access path.
- Domains, DNS, email, payment providers, analytics, model providers, hosting and other dependencies: record owner, renewal date, recovery route, export route, cost, criticality and exit plan.
- Never assume a provider's automatic backups exist or are enabled; verify plan, retention, scope and restore capability.

### D. Ownership and governance
- Human authorship/contribution log, creation dates, source provenance, third-party licences, AI-provider terms, domain/account ownership evidence and signed agreements.
- Record copyright notices and licence decisions only after review; do not invent legal ownership or treat ideas as automatically protected.
- Keep legal identity documents and account recovery secrets out of the ordinary repository and AI context. Use a separate encrypted vault under founder control.

### E. People and operational continuity
- Document critical responsibilities, emergency contacts (only with consent), succession/continuity instructions, founder recovery steps and minimum operating procedures.
- Avoid dependence on one person remembering undocumented steps. Any successor access must be deliberately authorised and revocable.

## 4. Threat model and mitigations

| Threat / inconvenience | Potential consequence | Required mitigation / detection |
|---|---|---|
| Git host outage, account suspension or policy change | Source becomes unavailable | Independent full Git mirror; portable bundle; restore on another Git host |
| Account takeover, lost phone, lost email | Attacker locks out owner or deletes assets | MFA/passkeys, offline recovery codes, separate recovery email, independent owner-controlled copy |
| Accidental deletion, force-push, bad merge | History or files disappear | Protected default branch, review, immutable snapshots, reflog/bundle mirror, restore drill |
| Ransomware or malicious code | Backups and work encrypted/altered | Offline/immutable copy, separate credentials, malware scanning, clean-room restore |
| Silent corruption or incomplete export | False confidence in backups | SHA-256 manifests, file counts/size checks, periodic restore and semantic validation |
| Cloud/Supabase outage, pause, termination or region failure | Data and app unavailable | Schema+migration exports, portable data export, documented re-provisioning, independent backup |
| Credential leakage in Git, logs, browser or AI prompt | Account compromise | Secret scanning, server-side secrets, rotation runbook, redaction, least privilege |
| Lost/expired credentials or inaccessible 2FA | Owner cannot recover | Tested recovery kit stored offline, two controlled recovery routes, periodic access drill |
| Domain expiry, DNS hijack, registrar failure | ASTRION identity/site disrupted | Auto-renew only if approved/affordable, registrar MFA/lock, DNS export, alternate-domain plan |
| Dependency abandonment, package compromise, API changes | Builds or services fail | Lockfiles, SBOM, pinned versions, licence/security review, reproducible builds, fallback adapters |
| AI hallucination or mistaken agent action | Bad changes or false assurance | Evidence requirements, deterministic checks, approval gates, agent scopes, audit trail, kill switch |
| Prompt injection in files/web pages/issues | Agent leaks secrets or executes hostile instructions | Treat retrieved text as data; tool allowlists; no secret context; schema validation; sandboxing |
| Insider or delegated-agent misuse | Theft, sabotage or data exposure | Named identities, task-scoped grants, expiry/revocation, dual control for critical changes |
| Supply-chain or CI compromise | Malicious release or secret exfiltration | Pin actions/dependencies, minimal workflow permissions, environment protection, provenance, review |
| Legal/IP dispute or unclear authorship | Restriction or loss of rights | Provenance ledger, human contribution records, licence inventory, legal review before licensing |
| Privacy breach or unlawful retention | Liability and trust damage | Data minimisation, retention/deletion schedule, access logs, encryption, lawful-basis review |
| Funding or free-tier loss | Services stop unexpectedly | $0–20/month budget guard, local/exportable core, no paid dependency without approval |
| Founder unavailable or device failure | Work pauses; recovery delayed | Succession runbook, encrypted recovery kit, role documentation, tested restore by authorised successor |
| Provider lock-in or AI service shutdown | Agent capability disappears | Provider-neutral interfaces, exportable prompts/context, deterministic fallback and manual runbooks |
| Backup itself becomes compromised | All copies unusable | Separate credentials, immutable/offline copy, periodic isolated restore, monitor backup deletion |
| False monitoring / alert fatigue | Real incident missed | Actionable thresholds, periodic test alerts, severity levels, evidence links, human review |
| Disaster affects one geography | Multiple local copies lost | Geographically separate backup and recovery credentials; test alternate region/provider |
| Time drift, expired certificates, stale tokens | Authentication or jobs fail | Monitor expiry, documented renewal, health checks, bounded retries, alert before expiry |

## 5. Guardian modules and agent collaboration

- **ORCHESTRATOR — Continuity lead:** prioritises risks, coordinates response, maintains asset criticality and recovery objectives. Cannot approve its own destructive action.
- **FORGE — Engineering preservation:** inventories repositories, Git history, build/test recipes, dependencies, schemas and reproducibility. Produces snapshots and restore instructions; cannot silently overwrite canonical source.
- **SENTINEL — Security assurance:** reviews access, secret exposure, workflow permissions, dependency risks, RLS, auditability and threat controls. A critical unresolved finding blocks release.
- **NOVA — Knowledge preservation:** indexes specifications, decisions, research, product knowledge and provenance; detects contradictory or stale records.
- **LEDGER — Ownership and resources:** tracks asset owner, licence, provider, renewal, cost, recovery route and financial exposure. Does not make legal determinations.
- **ATLAS — External risk intelligence:** monitors provider terms, platform dependence, jurisdictional and ecosystem risks using cited public evidence; no legal advice claims.
- **PULSE — Continuity monitoring:** checks scheduled job health, backup age, domain/credential expiry signals and unresolved incidents. No external communications without approval.

These roles are responsibilities, not proof of seven independently operating agents. Every automated agent must have an explicit identity, scope, evaluation, audit log, cost ceiling, stop control and human owner.

## 6. Operating workflow

1. **Discover:** read-only inventory of assets, dependencies, owners, criticality, data classification and current recovery paths.
2. **Classify:** Critical / Important / Replaceable; identify single points of failure and unknowns.
3. **Preserve:** create versioned, encrypted, independently controlled copies using approved destinations.
4. **Verify:** compare SHA-256 manifests, counts, sizes, schema consistency, and restore into an isolated environment.
5. **Audit:** SENTINEL reviews permissions, secret handling, backup independence, retention and restore evidence.
6. **Recover:** follow a versioned runbook; preserve the failed state; restore to a clean environment; validate before switching traffic.
7. **Learn:** incident/post-restore review, root cause, corrective action, owner and deadline.

Guardian should begin with read-only discovery and local/documentation-level work. Backup destinations, account settings, secret rotation, production data exports and restore operations require explicit scope and approval until their safety is proven.

## 7. Recovery objectives and tests

Initial proposed objectives (to be measured and approved, not claimed as achieved):
- **RPO (maximum acceptable data loss):** 24 hours for critical knowledge and source; 7 days for replaceable research caches.
- **RTO (maximum acceptable recovery time):** 24 hours for essential source/knowledge access; 72 hours for a minimal development environment.
- **Integrity:** 100% of critical snapshot files match their manifest; all critical restore tests pass.
- **Independence:** at least one critical copy outside the primary provider/account.
- **Portability:** rebuild from documented steps without the original AI provider.
- **Cost:** no new paid service or spending without founder approval; remain within the USD 0–20/month ceiling.

Test scenarios: primary GitHub account inaccessible; Supabase project unavailable; founder phone/laptop lost; domain unavailable; model provider removed; corrupted backup; compromised CI credential; accidental deletion; regional cloud outage. Record measured RPO/RTO and failures.

## 8. Safe implementation roadmap

### Phase 0 — Foundation (this branch)
- Establish this threat model, invariants, asset register schema, evidence format and recovery scorecard.
- Keep all work non-production and reviewable.

### Phase 1 — Read-only inventory
- Enumerate repositories, branches, workflows, Supabase migrations/tables/functions, domains and connected dependencies.
- Record what is verified, unknown, exposed, single-provider, and not independently backed up.
- Do not retrieve or print secret values.

### Phase 2 — Preservation package
- Create a versioned Git bundle/source snapshot and portable documentation export.
- Prepare Supabase schema/migration export and synthetic-data-only fixtures.
- Generate manifests and verify hashes.
- Select an independent backup destination only after confirming access, encryption, ownership, retention and cost.

### Phase 3 — Restore drills
- Restore source into a clean alternate repository or local workspace.
- Rebuild the development schema in an isolated project/environment only after approval.
- Run tests and record RPO/RTO; never overwrite production during a drill.

### Phase 4 — Monitoring and response
- Add low-cost scheduled checks for backup age, workflow health, dependency expiry and integrity.
- Alerts are internal reports first; no autonomous emails, messages or external actions.
- Add incident playbooks and recovery checklists.

### Phase 5 — Controlled autonomy
- Introduce narrow, expiring, revocable task grants; default read-only.
- Separate proposal from execution; require exact-artifact approval for writes.
- Use dual control for deletion, restore cutover, ownership, credentials and production changes.
- Add adversarial tests for prompt injection, replay, privilege escalation and compromised agents.

## 9. Release gates

Guardian is not production-ready until all are true:
- Critical assets have named owners and classifications.
- Two independent copies exist for critical assets, one immutable/offline or otherwise protected from primary-account compromise.
- Secret scanning and permission review pass.
- Restore drills succeed and are documented.
- RPO/RTO are measured against approved targets.
- Data retention, privacy, deletion and legal/licence questions are documented.
- Monitoring and incident runbooks are tested.
- Founder can stop Guardian and retain independent owner access.
- SENTINEL review has no unresolved critical/high-severity finding.
- No unapproved spending, external communication, customer data processing or production action occurred.

## 10. Current known baseline and open risks

- ASTRION's canonical code and project memory currently live in public GitHub repositories; public visibility supports availability but increases copying and supply-chain exposure. A public repository is not an independent backup.
- The development Supabase project has shared E.V.O. records and private command/task infrastructure. It is not a proven backup destination; the free tier has no assumed automatic backup guarantee.
- Existing E.V.O. worker is scheduled, bounded and approval-gated; it is not a continuously operating guardian.
- Agent roles are documented, not seven independent agents.
- Independent backup existence, restore success, domain recovery, MFA recovery, secret inventory, and continuity of ownership records remain unverified.
- No new production protection has been applied by this specification.

## 11. Decision log

- 2026-12-24: Establish E.V.O. Guardian as ASTRION's preservation, security, verification, audit and recovery subsystem.
- 2026-12-24: Choose recoverable continuity over an impossible promise of literal eternality.
- 2026-12-24: Begin with read-only inventory and reviewable artifacts; preserve human approval for production, destructive, financial, external and ownership actions.


## 12. AI and platform independence constitution

**Constitutional rule:** No external AI provider, model, connector, Git host, cloud platform, database, or automation service may own or become indispensable to ASTRION's identity, canonical knowledge, intellectual assets, decision history, permissions, or operational continuity. Every external provider is replaceable. ASTRION's portable core and lawful founder control remain primary.

This rule is an engineering objective, not a claim that ASTRION can ignore another provider's terms, policies, law, or technical limits. A replacement provider must be used lawfully and within its own rules.

### Independence layers

1. **Identity and governance:** keep ASTRION's mission, ownership evidence, asset register, decisions and agent charters in portable, founder-controlled formats. Hosting does not itself establish legal ownership.
2. **Knowledge:** canonical Markdown/JSON/CSV exports with stable identifiers, timestamps, provenance and hashes. ChatGPT conversation history is useful collaboration context, not the sole system of record.
3. **Source:** preserve full Git history, tags, branches, release artifacts and build instructions in a second independently controlled Git host or offline encrypted bundle. A second repository under the same GitHub account is not independent.
4. **Execution:** separate E.V.O.'s task logic from GitHub Actions. Define a portable worker contract, provider-neutral adapters, reproducible runtime and a scheduler/runner exit plan. Do not deploy a new provider until account access, free-tier limits, credentials, security and cost are verified.
5. **Data:** export schema, migrations, policies, functions and approved synthetic fixtures in portable formats. Data exports require privacy review; no secret values in exports.
6. **Credentials and recovery:** recovery material must be controlled independently of the primary service and stored outside source control. Never put recovery codes or raw credentials in this repository or AI prompts.
7. **AI capability:** keep model adapters replaceable; preserve prompts, evaluation cases, task schemas and deterministic fallbacks. A model is an interchangeable capability, not ASTRION's memory or authority.

### Provider-loss response matrix

| Failure | Required continuity response | Evidence required before declaring recovered |
|---|---|---|
| ChatGPT/OpenAI unavailable or access restricted | Use canonical project exports, documented runbooks and an independently operated permitted model/tool path; manual operation remains possible | Restore project context from export; run evaluation cases; confirm permissions and provenance |
| GitHub unavailable, suspended or inaccessible | Restore from an independently controlled Git mirror or verified offline Git bundle to another host | Compare commit/object counts and hashes; inspect refs/tags; run build and tests |
| GitHub Actions quota/policy/service unavailable | First distinguish public-repository standard runner policy from Codespaces allowance; use documented alternate scheduler/worker only if required | A scheduled test completes outside the failed execution path, with logs and no duplicate task effects |
| Supabase unavailable or terminated | Recreate schema from versioned migrations in an isolated alternate PostgreSQL-compatible environment; restore only approved data exports | Schema/policy checks, synthetic integration tests and data integrity report |
| Model provider shutdown/paywall/quota/rate-limit | Switch only to an approved adapter within budget and provider rules; otherwise deterministic/manual fallback | Provider conformance tests, safety/evaluation suite, cost-limit test |
| Connector or API access removed/changed | Use documented direct API/export route where authorised; otherwise switch to manual runbook | End-to-end least-privilege test and audit evidence |
| Founder device/account recovery failure | Use separately held recovery route and offline recovery kit; preserve account ownership and audit trail | Owner regains access without disabling all other controls |

### Mandatory independence tests

- **AI exit test:** complete a defined maintenance task using exported ASTRION context without relying on ChatGPT memory.
- **Git exit test:** restore a full repository from a copy not controlled by the GitHub account.
- **Scheduler exit test:** execute one harmless, idempotent health-check task through an alternate runner.
- **Database exit test:** recreate the development schema from migrations in an isolated environment.
- **Credential recovery test:** verify the founder-controlled recovery procedure without exposing recovery secrets to agents.
- **Cost/policy test:** confirm that every fallback remains within the approved budget and the fallback provider's current terms.

Each test must record date, operator, source copy, target environment, hashes, result, failures, measured recovery time and corrective action. Untested alternatives are plans, not resilience.

### Current execution decision

GitHub Actions on the public repository is currently the primary scheduled execution path. Do not migrate merely because a GitHub Actions included-minutes balance appears low: public standard GitHub-hosted runners are currently documented as free, while Codespaces has a separate allowance. Recheck current official policy before any architecture or cost decision. GitHub remains a provider dependency even when its runner cost is zero.

The first priority is independent preservation and restore evidence, not unnecessary compute migration. Keep the existing worker in place while designing a tested exit path. No second-host account, alternate worker, or independent restore is considered operational until it has been provisioned safely and successfully tested.

## 13. Guardian operating mandate

The founder's standing direction is that ASTRION protection, security and independence are a highest-priority continuing objective. Guardian should proactively identify failure modes, reduce single points of failure, preserve portable knowledge and assets, and verify recovery. This mandate does not grant permission to spend money, expose or rotate credentials, change ownership/access, contact third parties, deploy to production, delete data, or bypass approval gates.

When a task is blocked, report the precise missing capability or approval and preserve all safe progress. Do not ask the founder to paste commands or perform routine engineering steps that available connected tools can perform.
