# Guardian — Immutable GitHub Action Pin Inventory

**Reviewed:** 2026-12-24 (Node.js 24 runtime refresh)  
**Repository:** `Astrion-AGI/astrion-core`  
**Scope:** every external `uses:` reference in `.github/workflows/*.yml`.

All external action references are pinned to full 40-character commit SHAs. The five JavaScript-based GitHub Actions use releases whose action metadata declares the Node.js 24 runtime; `denoland/setup-deno` already uses Node.js 24. The SHAs below were resolved from the named upstream Git tag/reference and the corresponding GitHub commit API response reported a valid verified signature before this change.

| Action | Original reference | Pinned commit SHA | Signature |
|---|---|---|---|
| `actions/checkout` | `v7.0.1` | `3d3c42e5aac5ba805825da76410c181273ba90b1` | Verified |
| `actions/setup-node` | `v7.2.0` | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | Verified |
| `actions/setup-python` | `v7.1.0` | `6d4fd22b20465ccc0f7354476588e8df7c9ca0e0` | Verified |
| `actions/upload-artifact` | `v7.0.2` | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | Verified |
| `actions/setup-go` | `v7.1.0` | `d8cbb8045d7f43706b9177cceb36c1f91a6644d5` | Verified |
| `denoland/setup-deno` | `v2.0.5` | `22d081ff2d3a40755e97629de92e3bcbfa7cf2ed` | Verified |

## Maintenance rule

- Never introduce a floating branch or version tag for an external action.
- For an update, resolve the intended upstream release/tag to a full commit SHA, inspect the change and verify the upstream commit signature.
- Update this inventory and run the complete repository CI before merge.
- The `guardian/check-action-pins.mjs` policy check scans every workflow file and fails if an external `uses:` reference is not pinned to a full 40-character hexadecimal commit SHA.
- A SHA pin makes the selected code immutable; it does not prove that the action's code is vulnerability-free. Continue monitoring advisories and review updates deliberately.

This inventory covers GitHub Actions references only. It does not pin package-manager dependencies, container images, Go modules, or remote scripts invoked by workflow shell commands; those require separate supply-chain controls.
