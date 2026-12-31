# Independent source mirror bootstrap

This is a one-time, non-destructive bootstrap for a dedicated repository on a Git host other than GitHub. It mirrors Git refs and full Git object history from the canonical public repository, then verifies the destination advertisement against the source.

## Requirements

- Create a **new, empty** repository on an independently operated Git host (for example GitLab). Do not import or mirror into a repository that already contains data.
- On the GitLab mirror project, add a **project-scoped SSH deploy key** with write access. Do not use a personal access token, account SSH key, or broad group credential.
- Generate the deploy key specifically for this mirror. Store its private half only as the protected secret `ASTRION_MIRROR_SSH_PRIVATE_KEY` in the trusted execution environment. Add the public half to the GitLab project's deploy keys and enable write access.
- GitLab.com SSH host verification is pinned in the workflow using GitLab's published ED25519 host key. Its documented SHA256 fingerprint is `SHA256:eUXGGm1YGsMAS7vkcx6JOJdOGHPem5gQp4taiCfCLB8`. Never trust an unverified `ssh-keyscan` result.
- The destination host must not be GitHub or a GitHub subdomain.

## Environment

Only one GitHub Actions secret is required:

- `ASTRION_MIRROR_SSH_PRIVATE_KEY`: the dedicated project deploy key's private key, stored only as a secret.

The destination SSH URL and GitLab.com public host key are pinned directly in `.github/workflows/independent-git-mirror.yml`; neither is secret material.

The public source clone and integrity check run without destination credentials. The SSH key is written only to a temporary file with owner-only permissions; SSH uses `IdentitiesOnly=yes`, `BatchMode=yes`, and `StrictHostKeyChecking=yes` with the pinned known-hosts file. The workflow never logs the key and the runner removes its temporary files at job completion.

## Run

From a trusted Linux shell with Node.js and Git installed:

```bash
node evo/recovery/bootstrap-independent-mirror.mjs
```

The command refuses a non-empty destination. It runs `git clone --bare --no-single-branch`, `git fsck --full --strict`, pushes all refs, then compares every advertised destination ref and object ID with the local source mirror. A mismatch fails the operation.

## Scope and limitations

The bootstrap is a one-time, non-destructive initialization. After the first mirror is populated, `.github/workflows/independent-git-mirror.yml` performs bounded push-and-verify runs on updates to `main` and once daily. It uses normal branch/tag pushes (no force and no deletion), and therefore intentionally retains remote refs if they are later deleted from GitHub. The scheduled workflow still depends on GitHub Actions being available; this mirror is one recovery layer, not the only one.

This is not a complete independent worker or state backup service. It does not change the canonical GitHub repository or any branch. It does not mirror Git LFS payloads, submodule contents, GitHub Actions artifacts, issues, pull requests, secrets, or external database state. Those need separate recovery plans and tests.

Do not declare the independent source layer operational until a real destination has been created, the bootstrap succeeds, and a fresh clone from that destination passes `git fsck --full --strict` and expected-commit/ref checks. The bootstrap command is not a substitute for an independently scheduled mirror freshness check.
