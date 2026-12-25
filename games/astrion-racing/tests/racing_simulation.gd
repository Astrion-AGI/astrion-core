extends SceneTree

## Deterministic, headless whole-race simulation.
## This exercises the real scene script without requiring a phone or downloading an APK.

const STEP := 1.0 / 60.0
const SIMULATION_SECONDS := 30.0
const RacingMain = preload("res://scripts/main.gd")

var _failed := false

func _initialize() -> void:
	call_deferred("_run_simulation")

func _run_simulation() -> void:
	var race: Variant = load("res://scenes/main.tscn").instantiate()
	root.add_child(race)
	race.set_process(false)

	_assert(race.car != null, "Player vehicle must be constructed.")
	_assert(race.camera != null and race.camera.current, "A live chase camera must be active.")
	_assert(race.opponent_cars.size() == 3, "The baseline race must contain three opponents.")
	_assert(race.speed_label != null and race.lap_label != null, "Race HUD must be constructed.")
	_assert(race.world_environment != null and race.sun != null, "World lighting must be constructed.")

	var red_kerb := race.find_child("TrackKerbRed", true, false) as MeshInstance3D
	var white_kerb := race.find_child("TrackKerbWhite", true, false) as MeshInstance3D
	_assert(red_kerb != null and red_kerb.mesh.get_surface_count() > 0, "Red racing kerbs must have generated geometry.")
	_assert(white_kerb != null and white_kerb.mesh.get_surface_count() > 0, "White racing kerbs must have generated geometry.")
	var red_kerb_vertices: PackedVector3Array = red_kerb.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
	_assert(red_kerb_vertices.size() >= 2000, "Racing kerbs must use fine enough stripes to read as curb blocks.")
	var sky_material := race.world_environment.sky.sky_material as ProceduralSkyMaterial
	_assert(sky_material != null and sky_material.sky_top_color != Color.BLACK, "The world must use a deliberate sky gradient.")
	var canopies := race.find_child("TreeCanopies", true, false) as MultiMeshInstance3D
	_assert(canopies != null and canopies.multimesh.use_colors, "Instanced tree canopies must support per-instance variation.")
	_assert(race._box_material_cache.size() < 25, "Primitive vehicle parts must reuse shared PBR materials.")

	var start_position: Vector3 = race.car.position
	var start_opponents: Array = race.opponent_angles.duplicate()

	# Run a full deterministic throttle segment at 60 fixed steps per simulated second.
	race.touch_accelerate = true
	for frame in range(int(SIMULATION_SECONDS / STEP)):
		race._process(STEP)

	print("ASTRION physics diagnostic: speed=%.4f state_speed=%.4f accumulator=%.8f position=%s track_angle=%.5f touch=%s" % [race.speed, race.physics_state["longitudinal_speed"], race.physics_accumulator, race.physics_state["position"], race.track_angle, race.touch_accelerate])
	_assert(race.speed > 0.0, "Throttle must accelerate the player.")
	_assert(race.speed <= RacingMain.MAX_SPEED, "Simulation must never exceed the speed cap.")
	_assert(race.completed_laps >= 1, "A sustained race simulation must complete at least one lap.")
	_assert(race.car.position.distance_to(start_position) > 1.0, "Player vehicle must move through the world.")
	_assert(race.opponent_angles[0] > start_opponents[0], "AI opponents must advance during the race.")
	_assert(race.lap_label.text.contains("LAP"), "Lap HUD must remain populated.")

	# Verify steering produces a lateral response and does not escape the road.
	var previous_offset: float = race.lateral_offset
	race.touch_left = true
	for frame in range(30):
		race._process(STEP)
	race.touch_left = false
	_assert(race.lateral_offset > previous_offset, "Left steering must move the car toward the left side.")

	# Verify a sustained brake input slows the car without reversing it.
	var speed_before_braking: float = race.speed
	race.touch_accelerate = false
	race.touch_brake = true
	for frame in range(120):
		race._process(STEP)
	race.touch_brake = false
	_assert(race.speed < speed_before_braking, "Brake input must reduce speed.")
	_assert(race.speed >= 0.0, "Braking must never reverse the vehicle.")

	# Force a controlled barrier contact and verify speed loss plus lateral clamping.
	var barrier_limit := RacingMain.ROAD_WIDTH * 0.5 - 2.0
	var barrier_position: Vector2 = race.physics_state["position"]
	var barrier_angle := atan2(barrier_position.y / RacingMain.TRACK_RADIUS_Z, barrier_position.x / RacingMain.TRACK_RADIUS_X)
	var barrier_center: Vector3 = race._oval_point(barrier_angle)
	var barrier_side: Vector3 = race._oval_side(barrier_angle)
	var barrier_side_2d := Vector2(barrier_side.x, barrier_side.z)
	race.physics_state["position"] = Vector2(barrier_center.x, barrier_center.z) + barrier_side_2d * barrier_limit
	race.physics_state["longitudinal_speed"] = 40.0
	race.speed = 40.0
	race.lateral_offset = barrier_limit
	race.steering = 1.0
	race.touch_left = true
	race._process(STEP)
	race.touch_left = false
	_assert(race.lateral_offset <= RacingMain.ROAD_WIDTH * 0.5 - 2.0, "Barrier contact must clamp lateral position.")
	_assert(race.speed < 40.0, "Barrier contact must cost speed.")

	# Validate a complete three-lap race from a fresh start, including the finish overlay.
	race.queue_free()
	var finish_race: Variant = load("res://scenes/main.tscn").instantiate()
	root.add_child(finish_race)
	finish_race.set_process(false)
	finish_race.touch_accelerate = true
	for frame in range(60 * 60):
		if finish_race.race_finished:
			break
		finish_race._process(STEP)
	_assert(finish_race.race_finished, "A three-lap race must end automatically when the player completes the target laps.")
	_assert(finish_race.completed_laps == RacingMain.RACE_LAPS, "The race must finish on the configured lap count.")
	_assert(finish_race._get_race_position() == 1, "The balanced opponent field must allow the player to win the three-lap race.")
	_assert(finish_race.finish_panel.visible, "The race-complete overlay must be visible at the finish.")
	_assert(finish_race.finish_label.text.contains("POSITION 1/4"), "The finish overlay must report the final position.")
	_assert(finish_race.speed_label.text.contains("0 km/h"), "The speed HUD must show zero after the finish.")
	_assert(finish_race.lap_label.text.contains("LAP 03 COMPLETE"), "The lap HUD must show the completed race distance instead of a fourth lap.")
	var finished_time: float = finish_race.race_elapsed
	finish_race.touch_accelerate = true
	for frame in range(120):
		finish_race._process(STEP)
	_assert(is_equal_approx(finish_race.race_elapsed, finished_time), "Race time must stop after the finish.")
	_assert(is_zero_approx(finish_race.speed), "Player speed must remain zero after the finish.")

	if _failed:
		push_error("ASTRION Racing simulation failed: one or more assertions failed.")
		race.queue_free()
		quit(1)
		return

	print("ASTRION visual budget: red_kerb_vertices=%d shared_box_materials=%d" % [red_kerb_vertices.size(), race._box_material_cache.size()])
	print("ASTRION Racing simulation passed: scene construction, camera, HUD, lighting, kerbs, foliage variation, shared materials, AI movement, full lap, steering, braking and barrier response.")
	race.queue_free()
	quit(0)

func _assert(condition: bool, message: String) -> void:
	if not condition:
		push_error("ASTRION Racing simulation failed: " + message)
		_failed = true
