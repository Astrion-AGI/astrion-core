# Independent Git mirror setup (Layer 1)

**Current state:** automation is authored on the resilience branch. The Codeberg destination, credentials, first mirror push, and restore drill are not yet configured or verified.

## Why this is a push mirror

Codeberg no longer offers new automatic pull-mirror creation for arbitrary external hosting. Its documentation recommends manual mirroring. ASTRION therefore uses GitHub Actions to push canonical Git branches and tags to Codeberg. See the Codeberg FAQ: https://docs.codeberg.org/getting-started/faq/

## One-time owner setup

1. Sign in to https://codeberg.org/ (create an account if needed).
2. Create an empty repository named `astrion-core` in the chosen Codeberg namespace. Do not add a README, license, or .gitignore; the first sync should populate it.
3. Generate a Codeberg access token with repository write access, scoped as narrowly as the platform permits. Never paste the token into chat or commit it.
4. In GitHub, open https://github.com/Astrion-AGI/astrion-core/settings/secrets/actions and add these repository Actions secrets:
   - `CODEBERG_MIRROR_URL`: `https://codeberg.org/<your-namespace>/astrion-core.git`
   - `CODEBERG_USERNAME`: your Codeberg username
   - `CODEBERG_TOKEN`: the Codeberg access token
5. Once the workflow is merged to the canonical default branch, run **Actions → Independent Git mirror → Run workflow** once. Then inspect the job log for the final ref-verification success message.

## Safety properties

- Runs after updates to canonical `main`, nightly, or manually.
- Pushes Git branches and tags only.
- Uses ordinary, non-force Git pushes. It never uses `--mirror`, `--force`, or deletion refspecs. A divergent or conflicting ref fails rather than overwriting the destination.
- Checks every canonical branch and tag against the Codeberg remote object ID after the push.
- The token is stored only as a GitHub Actions secret and passed to a temporary askpass helper on an ephemeral runner. It is never written into the repository or printed by the workflow.
- No issues, pull requests, releases, Actions secrets, Supabase data, or other GitHub metadata are copied by Git; this is a Git-history mirror only.

## Recovery drill

From a fresh machine or independent workspace, clone the Codeberg URL and verify the expected commit SHA and tags. Compare the clone with the canonical repository when GitHub access returns. Do not push from the recovery clone to canonical until branch ownership and divergence are reviewed.

## Important limitation

Until the owner creates the Codeberg destination and configures the three GitHub secrets, the workflow cannot authenticate or mirror anything. This document and workflow are implementation preparation, not proof of a completed backup.
