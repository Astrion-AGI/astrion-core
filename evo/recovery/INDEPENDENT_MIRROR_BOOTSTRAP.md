# Independent source mirror bootstrap

This is a one-time, non-destructive bootstrap for a dedicated repository on a Git host other than GitHub. It mirrors Git refs and full Git object history from the canonical public repository, then verifies the destination advertisement against the source.

## Requirements

- Create a **new, empty** repository on an independently operated Git host (for example Codeberg or GitLab). Do not import or mirror into a repository that already contains data.
- Use a narrowly scoped repository-write token for that single destination repository. Prefer a token with repository contents write access only.
- Store the destination URL and authorization header in the execution environment's secret manager. Never place a token in the URL, source code, command line, workflow output, or Git config committed to the repository.
- The destination host must not be GitHub or a GitHub subdomain.

## Environment

- `ASTRION_MIRROR_URL`: HTTPS clone URL of the empty destination repository.
- `ASTRION_MIRROR_AUTH_HEADER`: secret value such as `Authorization: Bearer <token>` or `Authorization: Basic <base64-credential>`. Do not paste the value into chat or a shell command. Configure it directly as a protected secret in the execution environment.

The bootstrap implementation only passes the authorization header to the destination `ls-remote` and `push` processes. The public source clone and integrity check run without destination credentials. The script never logs the header and removes its temporary mirror checkout on exit.

## Run

From a trusted Linux shell with Node.js and Git installed:

```bash
node evo/recovery/bootstrap-independent-mirror.mjs
```

The command refuses a non-empty destination. It runs `git clone --mirror`, `git fsck --full --strict`, pushes all refs, then compares every advertised destination ref and object ID with the source. A mismatch fails the operation.

## Scope and limitations

This is a bootstrap, not yet an automated ongoing mirror service. It does not change the canonical GitHub repository or any branch. It does not mirror Git LFS payloads, submodule contents, GitHub Actions artifacts, issues, pull requests, secrets, or external database state. Those need separate recovery plans and tests.

Do not declare the independent source layer operational until a real destination has been created, the bootstrap succeeds, and a fresh clone from that destination passes `git fsck --full --strict` and expected-commit/ref checks. The bootstrap command is not a substitute for an independently scheduled mirror freshness check.
