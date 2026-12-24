# E.V.O. Guardian — Recovery Scorecard

**Status:** baseline not yet measured. Targets below are proposals, not achieved service levels.

## Core measures

| Measure | Proposed target | Current result | Evidence |
|---|---:|---|---|
| Critical assets inventoried | 100% | Not measured | Asset register |
| Critical assets with 2 independent copies | 100% | Unknown | Backup manifests and provider separation |
| Critical restore tests passed | 100% | 0 verified in this Guardian baseline | Restore reports |
| Critical snapshot integrity | 100% manifest match | Not measured | SHA-256 verification |
| Knowledge/source RPO | <=24 hours | Not measured | Snapshot timestamps |
| Essential access RTO | <=24 hours | Not measured | Timed restore drill |
| Minimal development environment RTO | <=72 hours | Not measured | Clean rebuild drill |
| Critical assets with owner and recovery runbook | 100% | Not measured | Asset register |
| Critical/high security findings unresolved | 0 before release | Not measured | SENTINEL review |
| Unapproved spending or external side effects | 0 | 0 from this documentation-only foundation work | Approval/audit log |

## Evidence required to mark a backup protected

- Source asset and exact version/commit/snapshot identifier
- Destination provider/system and proof it is independent of the primary failure domain
- Encryption method and access-control owner (no secret values)
- Creation timestamp, file count, byte count and SHA-256 manifest
- Integrity verification result
- Restore environment and restore date
- Test command/procedure and outcome
- Semantic validation (tests, schema checks, key files readable)
- RPO/RTO measured
- Reviewer and unresolved limitations

## Recovery drill log

| Drill ID | Scenario | Start/end | Data version | RPO | RTO | Result | Defects / follow-up |
|---|---|---|---|---|---|---|---|
| — | No drills completed yet | — | — | — | — | Not tested | Establish a safe isolated restore target |

## Severity levels

- **SEV-1 / existential:** likely loss of all usable copies, owner control, or ability to rebuild. Stop nonessential changes; preserve evidence; founder approval required for recovery actions.
- **SEV-2 / critical:** primary service unavailable, suspected compromise, or critical backup/restore failure. Isolate affected path and follow incident runbook.
- **SEV-3 / major:** one component degraded but independent copy and workaround exist. Prioritise repair and verify.
- **SEV-4 / minor:** documentation drift, noncritical dependency issue or recoverable inconvenience. Track to a deadline.

## Release gate

Guardian must not describe ASTRION as protected or disaster-recovery-ready until:
- All critical assets are inventoried.
- Independent copies are proven, not assumed.
- Restore drills pass in an isolated environment.
- Recovery objectives are measured.
- Secrets, ownership, privacy, permissions and dependencies have been reviewed.
- Founder access and stop controls remain independent of Guardian.
