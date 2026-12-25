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
- [ ] App opens in landscape without a black screen or missing scene.
- [ ] Road, barriers, finish stripe, car and chase camera are visible.
- [ ] GO accelerates while held and stops accelerating on release.
- [ ] Brake slows the car and supports reverse.
- [ ] Left and right steering move the car across the road without leaving the track.
- [ ] Contact with either track barrier reduces speed and does not allow the car to clip through the barrier.
- [ ] Steering and accelerator can be held simultaneously.
- [ ] Pause freezes driving; Resume continues.
- [ ] Restart returns to the initial position and resets lap progress.
- [ ] Lap number increments once after crossing the start/finish line.
- [ ] Current lap timer resets at each valid finish-line crossing and best lap retains the fastest completed lap.
- [ ] Pause freezes the lap timer; Resume continues it; Restart resets lap timing and best lap.
- [ ] HUD and all touch controls remain visible and tappable on the target screen.
- [ ] Auto, Performance, Balanced and Ultra can be selected without a crash.

## Performance checks
- [ ] Run at least 3 minutes in Performance profile on the Galaxy A07.
- [ ] Repeat in Balanced and Ultra only after Performance is stable.
- [ ] Check for sustained frame drops, stutter, thermal throttling and memory growth.
- [ ] Repeat on a more capable Android device before setting it as the Ultra reference.
- [ ] Test the desktop Forward+ renderer separately; Android Compatibility results do not validate PC visuals.

## Current acceptance posture
- CI headless import + scene smoke test: passed.
- Android install, touch input, screen layout, frame-rate and thermal tests: not yet run.
- APK export pipeline: not yet configured or verified.
- Do not describe this prototype as release-ready until the open checks above have evidence.
