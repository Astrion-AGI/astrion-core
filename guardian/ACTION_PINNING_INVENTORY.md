# Guardian — Immutable GitHub Action Pin Inventory

**Reviewed:** 2026-12-24  
**Repository:** `Astrion-AGI/astrion-core`  
**Scope:** every external `uses:` reference in `.github/workflows/*.yml`.

All external action references are pinned to full 40-character commit SHAs. The SHAs below were resolved from the named upstream Git tag/reference and the corresponding GitHub commit API response reported a valid verified signature before this change.

| Action | Original reference | Pinned commit SHA | Signature |
|---|---|---|---|
| `actions/checkout` | `v4` | `11d5960a326750d5838078e36cf38b85af677262` | Verified |
| `actions/setup-node` | `v4` | `49933ea5288caeca8642d1e84afbd3f7d6820020` | Verified |
| `actions/setup-python` | `v5` | `a26af69be951a213d495a4c3e4e4022e16d87065` | Verified |
| `actions/upload-artifact` | `v4` | `ea165f8d65b6e75b540449e92b4886f43607fa02` | Verified |
| `actions/setup-go` | `v5` | `40f1582b2485089dde7abd97c1529aa768e1baff` | Verified |
| `denoland/setup-deno` | `v2.0.5` | `22d081ff2d3a40755e97629de92e3bcbfa7cf2ed` | Verified |

## Maintenance rule

- Never introduce a floating branch or version tag for an external action.
- For an update, resolve the intended upstream release/tag to a full commit SHA, inspect the change and verify the upstream commit signature.
- Update this inventory and run the complete repository CI before merge.
- The `guardian/check-action-pins.mjs` policy check scans every workflow file and fails if an external `uses:` reference is not pinned to a full 40-character hexadecimal commit SHA.
- A SHA pin makes the selected code immutable; it does not prove that the action's code is vulnerability-free. Continue monitoring advisories and review updates deliberately.

This inventory covers GitHub Actions references only. It does not pin package-manager dependencies, container images, Go modules, or remote scripts invoked by workflow shell commands; those require separate supply-chain controls.
