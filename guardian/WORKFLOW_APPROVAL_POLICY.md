# Guardian — Privileged Workflow Approval Policy

**Status:** Proposed for review  
**Scope:** GitHub Actions workflows that write credentials, start remote execution, create compute resources, or delete diagnostic evidence.

## Operating rules

1. Privileged workflows must be manually dispatched; editing or pushing a workflow file must never execute its privileged job automatically.
2. A typed confirmation input must default to false and gate the job that performs the side effect.
3. Confirmation inputs are operator acknowledgements only. They are not equivalent to an independent reviewer or protected-environment approval.
4. Before enabling GitHub Environment reviewers, verify repository plan support, environment configuration, and an actual test run. Do not assume a named environment is protected merely because a workflow references it.
5. Credentials must remain in GitHub Secrets or an approved secret broker. Never print values, encode them into logs/artifacts, or place them in repository files.
6. Codespaces secret synchronization and remote bootstrap require an explicit operator decision because they transfer backend credentials into a remote execution environment.
7. Codespace creation must be explicitly acknowledged because it consumes limited account resources.
8. Diagnostic run deletion requires an explicit run ID, reason, and confirmation. Preserve incident evidence before deletion; deleting a run is irreversible and may destroy forensic material.
9. Keep token permissions minimal and action references pinned to reviewed full commit SHAs. These remain separate remediation tasks.
10. Do not automatically merge this pull request or run privileged workflows as part of validation.

## Changes proposed in this pull request

- Removed push triggers from the Codespaces secret bridge, remote bootstrap, emergency log cleanup, and browser-agent Codespace creation workflows.
- Added boolean confirmation inputs defaulting to false and job-level guards.
- Changed diagnostic cleanup to require an explicit numeric run ID and a non-empty reason, and to verify the target run belongs to this repository before deletion.
- No secrets were read, rotated, copied, or changed.
- No Codespace was started, stopped, created, or deleted.
- No diagnostic run was deleted.

## Remaining limitations

- GitHub Environment required-reviewer protection is not configured or verified by this change.
- Repository branch protection/ruleset status remains unverified because the connected integration could not read the branch-protection endpoint.
- The confirmation inputs do not prevent an authorised repository actor from dispatching the workflow.
- Mutable third-party action tags remain a separate hardening task.
- Token scopes and expiry remain unknown because secret values and token metadata were not accessed.

## Validation requirements before merge

- Inspect the diff and verify only intended trigger/input/guard changes.
- Run repository workflow syntax and quality checks.
- Confirm the four workflows have no push event and their privileged jobs are guarded by their corresponding boolean input.
- Confirm diagnostic cleanup cannot target another repository's run.
- Review any validation failure before merge; do not weaken checks merely to obtain a green result.
