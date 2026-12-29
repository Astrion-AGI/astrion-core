# ASTRION Spectral GT RS — 360° Car Studio

## Purpose
A dedicated, lightweight Godot inspection scene for the existing CC0 Spectral GT RS hero asset. This begins the car-first production phase: one hero vehicle receives focused visual, mechanical and presentation work before circuit expansion resumes.

## Current viewer controls
- Android: drag one finger across the screen to orbit; pinch with two fingers to zoom.
- Desktop: click and drag to orbit; mouse wheel to zoom.
- Front / Side / Rear / Top: jump directly to a useful inspection angle.
- X-Ray Detail: hide the exterior shell, roof, doors, hood and glass to reveal the cockpit, engine bay, suspension and brake hardware; Restore Body returns the exterior.
- Detail Zoom / Fit Car: move into a closer inspection distance while preserving the current viewing angle, then restore the previous framing.
- Step View 90°: jump to the next quarter-turn for deliberate angle inspection.
- Auto Rotate: slow continuous orbit.
- Reset View: restore the presentation angle and camera distance.

## Open the scene
Open the Godot project at `games/astrion-racing/project.godot`, then run:
`res://scenes/spectral_gt_rs_studio.tscn`

The scene reconstructs the existing locally stored six-part CC0 GLB at runtime, adds an illuminated Inferno Red stage ring, tunes visible brake calipers to signature red, and reports how many paint/accent surfaces were actually changed. Detail Zoom preserves the current camera angle and restores the prior camera distance when toggled off. It does not require a network request or external model service.

## Production focus
1. Verify full 360° silhouette and proportion quality.
2. Refine the deep metallic INFERNO RED paint, glass, wheel/brake detail, lights, cockpit and active aero.
3. Add a close inspection mode for interior and mechanical components.
4. Integrate the studio into the game's front-end once the isolated viewer passes headless import and interaction review.
5. Profile draw calls, materials, texture memory and frame time on the Galaxy A07 at a meaningful milestone.

## Honest validation boundary
This first milestone adds the scene and touch/mouse orbit controls. It does not claim a rendered-device visual pass or final premium asset quality. Headless Godot import and scene smoke tests must pass before calling the viewer validated.

## Detailed vehicle component inventory

The bundled hero asset is already authored as separate named meshes, not one undifferentiated body:

- **Exterior and aero:** main body shell, roof shell, front/rear fender lips, glass panels, pillars, shoulder and lower sculpt lines, door handles, side skirts, side air outlets and intake strakes, mirror assemblies, roof trim, grille bars, splitter, canards, rear diffuser and fins, wing posts, active wing blade and endplates.
- **Wheels and brakes:** four individual tire assemblies, sidewall beads, brake discs and hats, brake calipers, rim bases, six-spoke groups, hubs and caps, plus tread-block details.
- **Cockpit:** steering wheel, dashboard core and accent, center display, vents, digital gauge cluster, shift selector, driver/passenger seat bases and backs, bolsters, headrests, shoulder belts, door panels and accents, rear-view mirror.
- **Mechanical systems:** front/rear subframes, upper/lower control arms, toe links, dampers and caps, coil springs, brake lines, engine-bay core and cover, intake runners, twin turbo components, radiator core and fins.
- **Lighting and identity:** separate headlight housings, main lamps and LED elements, tail-light housings, bars and accents, side/rear badges and rear plate details.

The X-Ray Detail control selectively hides the exterior shell, glazing and selected panels so the existing cockpit and mechanical assemblies can be inspected. This is a first inspection pass; later work will add dedicated close-up framing, functional animation and further material refinement.
