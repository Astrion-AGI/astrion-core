# SENTRY trusted evidence registry

The `SentryEvidenceRegistry` is a host-side append-only index. The controlled application should hold the registry privately and call its recording methods only after it observes an actual tool response, CI result, or verifies an artifact. Pass `snapshot()` into `evaluateSentry()`.

- `recordToolResult`: records the real result returned by a connected tool.
- `recordCiRun`: records the actual GitHub Actions conclusion.
- `recordArtifact`: requires an explicit host-side verification flag.
- `snapshot`: exposes only reference and evidence kind to the evaluator.
- `auditSnapshot`: exposes observer, outcome, and host-assigned recording timestamp for audit logs.
- Recording timestamps are assigned inside the registry by a shared monotonic host clock; caller-supplied timestamps are ignored. This keeps evidence recorded immediately after a prediction strictly later even within the same wall-clock millisecond. Authenticated snapshot restoration preserves original timestamps and advances the host clock.

The registry rejects duplicate references, unsupported evidence kinds, unverified artifacts, and capacity overflow. Failed CI is retained as evidence but is not accepted as successful completion evidence.

**Security boundary:** this module does not cryptographically authenticate the caller. The host must keep the registry object and mutation methods outside model access. A model must never be able to invoke registry methods, choose trusted evidence references, or supply a fabricated tool/CI result. For multi-process or remote deployment, place registry writes behind a separately authenticated host service.
