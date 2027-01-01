# Independent Git mirror setup (Layer 1)

**Current state (2026-12-31):** The Codeberg destination and GitHub Actions credentials are configured. The first post-merge synchronization and branch/tag object-ID verification succeeded in [workflow run 52863122808](https://github.com/Astrion-AGI/astrion-core/actions/runs/52863122808). A clean independent clone and restore drill have not yet been completed.

## Mirror destination

- Codeberg repository: https://codeberg.org/Astrion/astrion-core
- Clone URL: https://codeberg.org/Astrion/astrion-core.git
- Canonical repository: https://github.com/Astrion-AGI/astrion-core

The mirror is a recovery replica. GitHub `main` remains canonical. Never push changes from Codeberg back to GitHub without first reviewing ownership and divergence.

## Credential handling

The repository Actions secrets are configured:
- `CODEBERG_MIRROR_URL`
- `CODEBERG_USERNAME`
- `CODEBERG_TOKEN`

Secret values must never be pasted into chat, committed, printed in logs, or copied into a backup manifest. If credentials need rotation, do it through the provider UI and update the GitHub secret directly.

## Automation and evidence

The workflow runs after pushes to canonical `main`, nightly, or by manual dispatch. It:
- Checks out complete Git history and tags.
- Requires the three configured secrets and validates the HTTPS Codeberg destination.
- Pushes branches and tags using ordinary non-force Git pushes. It never uses `--mirror`, `--force`, or deletion refspecs.
- Compares every canonical branch and tag object ID against the Codeberg remote after the push.

First successful post-merge run:
- Run ID: `52863122808`
- Result: `success`
- Job: `Verify and update independent Git mirror`
- All steps, including remote ref verification, completed successfully.
- Canonical merge commit at the time of the run: `ece3d6e9ec18f5749cd58f9eeb9d238343b2284a`

A successful sync proves the workflow could push and compare refs at that time. It does not prove a clean-room restore, recovery of uncommitted work, or backup of GitHub metadata, Actions artifacts, Supabase data, secrets, or external files.

## Required restore drill

1. Use a fresh, independent workspace that does not depend on the primary Codespace.
2. Clone `https://codeberg.org/Astrion/astrion-core.git`.
3. Verify the expected canonical commit and all required tags/branches.
4. Run Git object integrity checks and compare the recovered refs with the recorded manifest.
5. Recover a selected non-production task from the clone and run its deterministic checks.
6. Record the workspace/provider, exact commit, refs, commands, checksums, test results, and elapsed recovery time in a non-secret verification receipt.
7. Do not push from the recovery clone to canonical until branch ownership and divergence are reviewed.

## Important scope limitation

This is a Git-history mirror only. It does not copy issues, pull requests, releases, Actions artifacts, Actions secrets, Supabase data, workspace files that were never committed, or agent runtime state. Those are separate resilience workstreams.
