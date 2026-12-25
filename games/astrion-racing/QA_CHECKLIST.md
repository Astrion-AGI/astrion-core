# ASTRION Racing — device QA checklist

This checklist is for the first Android debug APK. It is not evidence that the current build has passed device testing.

## Device and build record
Record before each test:
- Device model and Android version.
- APK version/commit SHA.
- Renderer actually selected by Godot.
- Screen resolution and orientation.
- Average FPS and worst sustained FPS.
- Crashes, freezes, visual defects, heat and battery behaviour.

## Functional checks
- [ ] Install the CI debug APK on the Galaxy A07 and confirm the app opens in landscape without a black screen or missing scene.
- [ ] Road, barriers, finish stripe, car and chase camera are visible.
- [ ] GO accelerates while held and stops accelerating on release.
- [ ] Brake slows the car and supports reverse.
- [ ] Left and right steering move the car across the road without leaving the track.
- [ ] Contact with either track barrier reduces speed and does not allow the car to clip through the barrier.
- [ ] Steering and accelerator can be held simultaneously.
- [ ] Three AI opponents are visible and follow the circuit without leaving the road.
- [ ] Race position starts at 4/4 and updates correctly as the player overtakes or is overtaken.
- [ ] Pause freezes driving; Resume continues.
- [ ] Restart returns to the initial position and resets lap progress.
- [ ] Lap number increments once after crossing the start/finish line.
- [ ] Current lap timer resets at each valid finish-line crossing and best lap retains the fastest completed lap.
- [ ] Pause freezes the lap timer; Resume continues it; Restart resets lap timing and best lap.
- [ ] HUD and all touch controls remain visible and tappable on the target screen.
- [ ] Auto, Performance, Balanced and Ultra can be selected without a crash.

## Performance checks
- [ ] Run at least 3 minutes in Performance profile on the Galaxy A07 with all three AI opponents active.
- [ ] Repeat in Balanced and Ultra only after Performance is stable.
- [ ] Check for sustained frame drops, stutter, thermal throttling and memory growth.
- [ ] Repeat on a more capable Android device before setting it as the Ultra reference.
- [ ] Test the desktop Forward+ renderer separately; Android Compatibility results do not validate PC visuals.

## Current acceptance posture
- CI headless import + scene smoke test: passed.
- Android install, touch input, screen layout, frame-rate and thermal tests: not yet run.
- Android ARM64 debug APK export: passed in GitHub Actions run #32; signature, ZIP integrity and package ID verified. On-device installation and runtime checks remain open.
- Do not describe this prototype as release-ready until the open checks above have evidence.

## Cloud build record
- GitHub Actions run #32: https://github.com/Astrion-AGI/astrion-core/actions/runs/51715424014
- Artifact: astrion-racing-android-debug (expires 2027-01-01).
- Package: com.astrion.racing, version 0.1.0, ARM64 debug build.
- APK SHA-256: fc0d16c9902d29492bb4c316ac1f50cad1d067985a05b737bf1aa676f3975679.
- No Android device test has been performed yet.

## Latest AI-race cloud build
- GitHub Actions run: https://github.com/Astrion-AGI/astrion-core/actions/runs/51716006398
- Artifact download: https://github.com/Astrion-AGI/astrion-core/actions/runs/51716006398/artifacts/17821392252
- Package: com.astrion.racing, version 0.1.0, ARM64 debug build.
- APK SHA-256: ed26d8dedca03ab0729ff8bbcff8426768853640bfd4aeaa554af31d4b0db6f2.
- Physical-device validation remains pending.
