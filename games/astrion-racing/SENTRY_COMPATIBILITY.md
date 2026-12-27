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
- The latest 0.x release identified (0.6.1, June 2025) supports only Windows, Linux, and macOS according to its own README; it is not a viable Android solution. The 1.x/2.x line adds Android support but requires Godot 4.5 or later.

## Safe integration sequence

1. Preserve Godot 4.4.1 until a separate engine-upgrade compatibility branch passes all current headless simulations, render/import checks, and Android ARM64 export.
2. The 0.6.1 SDK is not an Android option. The viable Sentry path is a controlled Godot 4.5+ upgrade followed by the official 2.x Android Gradle integration. Do not mix SDK versions or silently replace export templates.
3. Keep the DSN out of source control. Inject it only through an explicitly configured build secret or local developer setting; a blank DSN must leave monitoring disabled.
4. Review data minimization before enabling reports: exclude credentials, personal identifiers, and unnecessary player/device data. Use sampling and explicit release configuration.
5. Add a CI smoke test that proves the addon loads and Android export succeeds before enabling any network reporting. Test event delivery only in an isolated Sentry test project after the owner supplies/configures a DSN.

## Sources

- Sentry Godot SDK README and version compatibility: https://github.com/getsentry/sentry-godot/tree/2.6.1
- Sentry Godot SDK 2.6.1 release: https://github.com/getsentry/sentry-godot/releases/tag/2.6.1
- Official Android export requirements: https://docs.sentry.io/platforms/godot/configuration/android/
- Official Godot SDK setup and features: https://docs.sentry.io/platforms/godot/

## Decision

Do not integrate Sentry 2.x into the current Godot 4.4.1 branch. Keep the existing zero-cost deterministic CI checks as the active quality gate until a controlled Godot 4.5+ upgrade is separately validated. Then integrate the current Sentry 2.x Android SDK with Gradle and a secret-injected DSN.