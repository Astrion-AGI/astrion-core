# ASTRION Spectral GT RS — 360° Car Studio

## Purpose
A dedicated, lightweight Godot inspection scene for the existing CC0 Spectral GT RS hero asset. This begins the car-first production phase: one hero vehicle receives focused visual, mechanical and presentation work before circuit expansion resumes.

## Current viewer controls
- Android: drag one finger across the screen to orbit with damped release inertia; pinch with two fingers to zoom without rotating.
- Desktop: click and drag to orbit with damped release inertia; mouse wheel to zoom.
- Front / Side / Rear / Top: jump directly to a useful inspection angle.
- X-Ray Detail: hide the exterior shell, roof, doors, hood and glass to reveal the cockpit, engine bay, suspension and brake hardware; Restore Body returns the exterior.
- Detail Zoom / Fit Car: move into a closer inspection distance while preserving the current viewing angle, then restore the previous framing.
- Open / Close Doors: animate both door pivots outward together to expose the cockpit, then return them to their closed position.
- Open / Close Hood: animate the service hood on its hinge to expose the front service area, then close it.
- System Inspection: a collapsed SYSTEMS menu reveals focused cockpit, engine bay, front brake disc and suspension-damper inspection on demand; it anchors to the viewport edge and is bounds-tested at phone landscape resolution. cockpit/engine modes also open the corresponding panels and enable X-Ray Detail.
- Step View 90°: jump to the next quarter-turn for deliberate angle inspection.
- Auto Rotate: slow continuous orbit.
- Cinematic Showcase: a timed, smooth front → side → rear → front three-quarter reveal, followed by slow automatic rotation; touch or mouse input immediately takes control and stops the sequence.
- Reset View: restore the presentation angle and camera distance.

## Open the scene
Open the Godot project at `games/astrion-racing/project.godot`, then run:
`res://scenes/spectral_gt_rs_studio.tscn`

The scene reconstructs the existing locally stored six-part CC0 GLB at runtime, adds an illuminated Inferno Red stage ring, tunes the body to a brighter premium metallic red, converts the active rear wing assembly to dark carbon aero, colors brake calipers signature red, and reports the actual red and carbon surfaces changed. Detail Zoom preserves the current camera angle and restores the prior camera distance when toggled off. It does not require a network request or external model service.

## Production focus
1. Verify full 360° silhouette and proportion quality.
2. Refine the premium INFERNO RED paint, carbon-fibre active aero, glass, wheel/brake detail, lights and cockpit.
3. Continue refining close-up framing and inspection of interior and mechanical components.
4. Polish studio navigation and presentation, then verify the integrated front-end route.
5. Profile draw calls, materials, texture memory and frame time on the Galaxy A07 at a meaningful milestone.

## Honest validation boundary
The integrated studio now has deterministic interaction checks for model loading, finish tuning, view presets, X-ray, detail zoom, camera reset and orbit inertia. CI also captures a software-rendered studio preview and builds a debug APK. These automated checks do not replace a final on-device visual/performance acceptance test or prove final premium asset quality.

## Detailed vehicle component inventory

The bundled hero asset is already authored as separate named meshes, not one undifferentiated body:

- **Exterior and aero:** main body shell, roof shell, front/rear fender lips, glass panels, pillars, shoulder and lower sculpt lines, door handles, side skirts, side air outlets and intake strakes, mirror assemblies, roof trim, grille bars, splitter, canards, rear diffuser and fins, wing posts, active wing blade and endplates.
- **Wheels and brakes:** four individual tire assemblies, sidewall beads, brake discs and hats, brake calipers, rim bases, six-spoke groups, hubs and caps, plus tread-block details.
- **Cockpit:** steering wheel, dashboard core and accent, center display, vents, digital gauge cluster, shift selector, driver/passenger seat bases and backs, bolsters, headrests, shoulder belts, door panels and accents, rear-view mirror.
- **Mechanical systems:** front/rear subframes, upper/lower control arms, toe links, dampers and caps, coil springs, brake lines, engine-bay core and cover, intake runners, twin turbo components, radiator core and fins.
- **Lighting and identity:** separate headlight housings, main lamps and LED elements, tail-light housings, bars and accents, side/rear badges and rear plate details.

The X-Ray Detail control selectively hides the exterior shell, glazing and selected panels so the existing cockpit and mechanical assemblies can be inspected. The door and hood controls animate the actual named pivot nodes in the bundled GLB; they do not use a separate placeholder model. The four system-focus controls resolve named GLB nodes at runtime and move the camera target to each component's actual world position, rather than using approximate fixed camera points. Detail Zoom provides a closer camera distance while preserving the current angle. Further work will refine component-specific close-up framing, functional animation and material detail.

### Multi-angle visual regression

The Godot software-rendered CI capture verifies the default closed-door/closed-hood showroom pose and saves front, side, rear, and top views at both desktop and phone-sized viewports. Each angle must render a visible Inferno Red vehicle; all generated PNGs are uploaded together as the `astrion-inferno-red-car-studio` artifact. This is an automated renderer smoke test, not a substitute for physical Galaxy A07 performance and touch acceptance.

The default showroom framing is a front three-quarter view; FRONT, SIDE, REAR and TOP presets are aligned to the modeled vehicle nose and tail.


## Premium reflection and paint pass

The studio uses a restrained procedural sky as the metallic reflection field, with balanced cool rim and warm fill lighting. Inferno Red body paint uses a controlled metallic/clearcoat response to preserve red body colour and avoid clipped white hotspots. The deterministic studio regression verifies the sky-reflection environment and body-paint roughness/metallic bounds. This improves the studio presentation only; it is not a claim of physically accurate ray-traced reflections or device profiling.

### Mobile-readable Inferno Red calibration

The rendered desktop and phone-sized captures exposed that the earlier paint read too dark at reduced viewport scale. The current calibrated body response is:
- Base pigment: `(0.82, 0.018, 0.038)` — saturated premium red rather than near-black crimson.
- Metallic: `0.38` — retains a metallic character without depending on strong environment reflections to show the red pigment.
- Roughness: `0.24`; clearcoat: `0.66`; clearcoat roughness: `0.20` — controlled studio highlights without deliberately chasing clipped white hotspots.

The car-studio regression now checks these material bounds, and the multi-angle capture saves desktop and phone-sized front/side/rear/top evidence. These are software-renderer visual checks only; Galaxy A07 frame-time, thermal and physical-display acceptance remain unmeasured and are deferred to the agreed milestone.
