# Independent source mirror bootstrap

This is a one-time, non-destructive bootstrap for a dedicated repository on a Git host other than GitHub. It mirrors Git refs and full Git object history from the canonical public repository, then verifies the destination advertisement against the source.

## Requirements

- Create a **new, empty** repository on an independently operated Git host (for example GitLab). Do not import or mirror into a repository that already contains data.
- On the GitLab mirror project, add a **project-scoped SSH deploy key** with write access. Do not use a personal access token, account SSH key, or broad group credential.
- Generate the deploy key specifically for this mirror. Store its private half only as the protected secret `ASTRION_MIRROR_SSH_PRIVATE_KEY` in the trusted execution environment. Add the public half to the GitLab project's deploy keys and enable write access.
- Obtain the GitLab SSH host key from GitLab's official published SSH host-key fingerprints and verify its fingerprint independently before adding the matching known-hosts line as the protected secret `ASTRION_MIRROR_KNOWN_HOSTS`. GitLab's published ED25519 line is shown below; its documented SHA256 fingerprint is `SHA256:eUXGGm1YGsMAS7vkcx6JOJdOGHPem5gQp4taiCfCLB8`. Never trust an unverified `ssh-keyscan` result.
- The destination host must not be GitHub or a GitHub subdomain.

## Environment

- `ASTRION_MIRROR_URL`: SSH clone URL in the form `ssh://git@gitlab.com/group/project.git`.
- `ASTRION_MIRROR_SSH_PRIVATE_KEY`: the dedicated project deploy key's private key, stored only as a secret.
- `ASTRION_MIRROR_KNOWN_HOSTS`: a verified known-hosts entry for the destination host, stored only as a secret. For GitLab.com, the current published ED25519 entry is:

  ```text
  gitlab.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAfuCHKVTjquxvt6CM6tdG4SLp1Btn/nOeHHE5UOzRdf
  ```

The public source clone and integrity check run without destination credentials. The SSH key is written only to a temporary file with owner-only permissions; SSH uses `IdentitiesOnly=yes`, `BatchMode=yes`, and `StrictHostKeyChecking=yes` with the pinned known-hosts file. The script never logs the key and removes its temporary files on exit.

## Run

From a trusted Linux shell with Node.js and Git installed:

```bash
node evo/recovery/bootstrap-independent-mirror.mjs
```

The command refuses a non-empty destination. It runs `git clone --bare --no-single-branch`, `git fsck --full --strict`, pushes all refs, then compares every advertised destination ref and object ID with the local source mirror. A mismatch fails the operation.

## Scope and limitations

The bootstrap is a one-time, non-destructive initialization. After the first mirror is populated, `.github/workflows/independent-git-mirror.yml` performs bounded push-and-verify runs on updates to `main` and once daily. It uses normal branch/tag pushes (no force and no deletion), and therefore intentionally retains remote refs if they are later deleted from GitHub. This workflow requires the three protected GitHub Actions secrets above and still depends on GitHub Actions being available for scheduling; it is not the only recovery layer.

This is not a complete independent worker or state backup service. It does not change the canonical GitHub repository or any branch. It does not mirror Git LFS payloads, submodule contents, GitHub Actions artifacts, issues, pull requests, secrets, or external database state. Those need separate recovery plans and tests.

Do not declare the independent source layer operational until a real destination has been created, the bootstrap succeeds, and a fresh clone from that destination passes `git fsck --full --strict` and expected-commit/ref checks. The bootstrap command is not a substitute for an independently scheduled mirror freshness check.
