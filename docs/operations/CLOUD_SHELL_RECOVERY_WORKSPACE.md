# Layer 2 — Google Cloud Shell recovery workspace

**Purpose:** a browser-based, separately hosted, no-charge interactive workspace candidate for read-only recovery and bounded engineering tasks. It is not a permanent worker or complete Codespaces replacement.

## Cost and limits (official sources checked 2026-12-31)

- Cloud Shell is free for users with a Google Cloud account: https://cloud.google.com/shell/pricing
- Default weekly quota: 50 interactive hours; sessions end after 40 minutes idle or 12 hours.
- Persistent home storage: 5 GB; Google may delete it after 120 days without access.
- Intended for interactive use, not non-interactive background workloads.
- Do not enable APIs, create Google Cloud resources, start Cloud Workstations, attach a payment method, or activate a billing trial for this path.
- If launch requires billing activation, stop. Do not proceed.

Sources: https://docs.cloud.google.com/shell/docs/quotas-limits ; https://docs.cloud.google.com/shell/docs/how-cloud-shell-works ; https://docs.cloud.google.com/shell/docs/editor-overview

## Independence and limitations

Cloud Shell uses Google-managed compute separate from GitHub Codespaces, but still depends on Google account access and network availability. The Codeberg mirror is a separate source dependency. The Open-in-Cloud-Shell repository launcher allowlists GitHub/Bitbucket URLs; clone ASTRION's public Codeberg mirror manually. No token is needed for read-only cloning.

## Minimal recovery procedure

1. Open https://shell.cloud.google.com/ using an existing Google account. Do not create a billing account or enable paid services.
2. Confirm Cloud Shell starts and inspect its displayed weekly quota. If billing activation is requested, stop.
3. In the terminal run:
   `git clone https://codeberg.org/Astrian/astrion-core.git ~/astrion-core`
4. Run:
   `bash ~/astrion-core/scripts/ops/verify-cloud-shell-recovery.sh ~/astrion-core`
5. Confirm `ASTRION_CLOUD_SHELL_RECOVERY=PASS`, record the commit SHA, and open the cloned folder in Cloud Shell Editor.

The verifier checks the exact Codeberg remote, Git object integrity, HEAD equality with mirror `main`, optional `ASTRION_EXPECTED_COMMIT`, and clean worktree state. It never pushes, accesses credentials, creates cloud resources, or mutates the remote.

## Acceptance gates

| Gate | Required evidence | Status |
|---|---|---|
| Cost | Free status, visible quota, no billing activation | Official limits checked; account unchecked |
| Independent compute | Cloud Shell launched separately from Codespaces | Owner launched Cloud Shell |
| Source recovery | Fresh Codeberg clone and Git integrity check | Live clone, checkout, remote tracking, clean worktree, and fsck passed; verifier script pending owner run |
| Workspace usability | Repository opened in Cloud Shell Editor | Pending |
| Task continuation | One bounded non-destructive test | Pending |
| Exit/recovery | Checkpoint retained after session close | Pending |

**Fail closed:** if Cloud Shell is unavailable, quota is exhausted/unclear, or billing activation is requested, do not switch to a paid product. Layer 2 remains unverified until the remaining live gates pass.
