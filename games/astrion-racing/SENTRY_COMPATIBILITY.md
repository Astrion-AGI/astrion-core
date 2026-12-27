# Sentry Compatibility Gate — ASTRION Racing

Status: researched, not integrated.

## Verified project baseline

- ASTRION Racing CI currently uses Godot 4.4.1.
- Android builds are validated through the existing debug ARM64 export workflow.
- No Sentry addon, DSN, or external telemetry transport is currently configured.

## Official Sentry findings (checked 2026-12-27)

- Sentry Godot SDK 2.6.1 is the latest stable release identified during this check.
- The official SDK README states that all 1.x and 2.x releases require Godot 4.5 or later. The 0.x releases support Godot 4.3 or later.
- Sentry's Android integration requires Godot's Gradle build system: install the Android build template and enable **Use Gradle Build** in the Android export preset.
- The current ASTRION baseline (Godot 4.4.1) therefore cannot safely adopt the current 2.x SDK without an engine-version change. Do not copy the addon into the project or claim Sentry is active.
- The 0.x compatibility line is a possible research path, but Android support, native library packaging, and current maintenance/security status must be verified against the exact release before use.

## Safe integration sequence

1. Preserve Godot 4.4.1 until a separate engine-upgrade compatibility branch passes all current headless simulations, render/import checks, and Android ARM64 export.
2. In parallel, evaluate the latest maintained Sentry 0.x release against Godot 4.4.1, including Android ARM64 native binaries and Gradle requirements. Do not mix SDK versions or silently replace export templates.
3. Keep the DSN out of source control. Inject it only through an explicitly configured build secret or local developer setting; a blank DSN must leave monitoring disabled.
4. Review data minimization before enabling reports: exclude credentials, personal identifiers, and unnecessary player/device data. Use sampling and explicit release configuration.
5. Add a CI smoke test that proves the addon loads and Android export succeeds before enabling any network reporting. Test event delivery only in an isolated Sentry test project after the owner supplies/configures a DSN.

## Sources

- Sentry Godot SDK README and version compatibility: https://github.com/getsentry/sentry-godot/tree/2.6.1
- Sentry Godot SDK 2.6.1 release: https://github.com/getsentry/sentry-godot/releases/tag/2.6.1
- Official Android export requirements: https://docs.sentry.io/platforms/godot/configuration/android/
- Official Godot SDK setup and features: https://docs.sentry.io/platforms/godot/

## Decision

Do not integrate Sentry 2.x into the current Godot 4.4.1 branch. Keep the existing zero-cost deterministic CI checks as the active monitoring/quality gate while the 0.x compatibility option and a controlled Godot 4.5 upgrade are evaluated.