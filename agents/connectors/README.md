# ASTRION service connectors

## First connector: GitHub read-only

`github-readonly.mjs` supports only fixed-host GitHub REST GET requests:
- Read repository metadata.
- List open pull requests.
- List open issues (pull requests filtered out).

It rejects arbitrary hosts, rejects redirects, bounds list sizes, uses GET only, and does not include secrets or response bodies in errors.

## Credentials

Pass a narrowly scoped GitHub token from an environment/secret manager. Never hardcode it, commit it, place it in browser JavaScript, or reuse ChatGPT's private connector session. GitHub Actions can provide its short-lived `GITHUB_TOKEN` with read-only workflow permissions.

## Tests

```bash
node --test agents/connectors/github-readonly.test.mjs
```

This connector is not a general-purpose HTTP client and has no write methods. Add a separate reviewed adapter for each service and each action scope.
