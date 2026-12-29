extends SceneTree

const Route = preload("res://scripts/track/signature_circuit_definition.gd")
const STEP := 1.0 / 60.0
const RUN_FRAMES := 1

var _failed := false

func _initialize() -> void:
	call_deferred("_run_harbourline_race")

func _run_harbourline_race() -> void:
	var race: Variant = load("res://scenes/main.tscn").instantiate()
	root.add_child(race)
	await process_frame
	await process_frame
	race.set_process(false)
	_assert(race.active_track_id == Route.ROUTE_ID, "The playable scene must select the exact Harbourline route identifier.")
	_assert(race.active_route_sampler != null, "The live race must own a configured arc-length route sampler.")
	_assert(float(race.active_route_sampler.get("total_length")) > 1500.0, "The live route must expose its measured circuit length.")
	var circuit: Variant = race.find_child("ASTRIONHarbourlinePlayableCircuit", true, false)
	_assert(circuit is Node3D, "The generated Harbourline circuit must be attached to the playable scene.")
	if circuit != null:
		_assert(circuit.find_child("GeneratedRoad", true, false) is MeshInstance3D, "The playable route must contain its generated road surface.")
		_assert(circuit.find_child("GeneratedRoadCollision", true, false) is StaticBody3D, "The playable route must contain generated road collision.")
		var gates: Variant = circuit.find_child("GeneratedCheckpointGates", true, false)
		_assert(gates != null and gates.get_child_count() == 4, "The live circuit must expose all four authored checkpoint gates.")
		var visible_gates: Variant = circuit.find_child("HarbourlineCheckpointVisuals", true, false)
		_assert(visible_gates != null and visible_gates.get_child_count() == 4, "All four checkpoint gates must have visible bank-aligned frames.")
		var scenery_root: Variant = circuit.find_child("ASTRIONSceneryMultiMesh", true, false)
		_assert(scenery_root != null and scenery_root.get_child_count() == 5, "The live circuit must include five bounded MultiMesh scenery batches.")
		_assert(race.player_wheel_spin_pivots.size() == 4 and race.player_wheel_rest_positions.size() == 4, "The hero car must retain four independently animated wheel assemblies.")
		if race.player_wheel_spin_pivots.size() == 4 and race.player_wheel_rest_positions.size() == 4:
			race.previous_speed = 0.0
			race.speed = 0.0
			for _frame in range(12):
				race.speed += 0.75
				race._update_car_pose(STEP)
			var acceleration_front := 0.0
			var acceleration_rear := 0.0
			for wheel_index in range(4):
				var wheel_offset: float = race.player_wheel_spin_pivots[wheel_index].position.y - race.player_wheel_rest_positions[wheel_index].y
				if race.player_wheel_spin_pivots[wheel_index].name.begins_with("Front"):
					acceleration_front += wheel_offset * 0.5
				else:
					acceleration_rear += wheel_offset * 0.5
			_assert(acceleration_front < 0.0 and acceleration_rear > 0.0, "Acceleration must extend the front and compress the rear suspension.")
			race.previous_speed = race.speed
			for _frame in range(12):
				race.speed = maxf(race.speed - 0.75, 0.0)
				race._update_car_pose(STEP)
			var braking_front := 0.0
			var braking_rear := 0.0
			for wheel_index in range(4):
				var wheel_offset: float = race.player_wheel_spin_pivots[wheel_index].position.y - race.player_wheel_rest_positions[wheel_index].y
				if race.player_wheel_spin_pivots[wheel_index].name.begins_with("Front"):
					braking_front += wheel_offset * 0.5
				else:
					braking_rear += wheel_offset * 0.5
			_assert(braking_front > 0.0 and braking_rear < 0.0, "Braking must compress the front and extend the rear suspension.")
		if scenery_root != null:
			for scenery_batch in scenery_root.get_children():
				_assert(scenery_batch is MultiMeshInstance3D and scenery_batch.multimesh.instance_count > 0, "Every scenery batch must contain real instanced city/industrial geometry.")
				if scenery_batch is MultiMeshInstance3D and scenery_batch.multimesh.mesh is PrimitiveMesh:
					var mesh_bounds: AABB = scenery_batch.multimesh.mesh.get_aabb()
					var transform_buffer: PackedFloat32Array = RenderingServer.multimesh_get_buffer(scenery_batch.multimesh.get_rid())
					_assert(transform_buffer.size() == scenery_batch.multimesh.instance_count * 12, "Every Harbourline scenery instance must have a complete 3D transform buffer.")
					for instance_index in range(scenery_batch.multimesh.instance_count):
						var data_index := instance_index * 12
						var origin_y: float = transform_buffer[data_index + 7]
						var vertical_scale: float = transform_buffer[data_index + 5]
						var ground_contact := origin_y + mesh_bounds.position.y * vertical_scale
						var scenery_top := origin_y + mesh_bounds.end.y * vertical_scale
						_assert(ground_contact >= -30.0, "Harbourline scenery geometry must clear the playable terrain plane.")
						_assert(scenery_top > ground_contact + 1.0, "Harbourline scenery must retain positive vertical extent above its placement point.")
		if visible_gates != null:
			for gate_frame in visible_gates.get_children():
				_assert(gate_frame.get_child_count() == 3, "Each checkpoint frame must contain two posts and one header.")
	_assert(race.find_child("HarbourlineSafetyBarriers", true, false) is MeshInstance3D, "The playable circuit must include its safety barrier mesh.")
	_assert(race.find_child("HarbourlineStartGrid", true, false) is MeshInstance3D, "The playable circuit must include the generated start grid.")
	var selector: Variant = race.find_child("CircuitSelector", true, false)
	_assert(selector is OptionButton and selector.item_count == 2 and selector.selected == 1, "The live HUD must expose Harbourline as a selectable circuit.")
	var minimap: Variant = race.find_child("RaceMinimap", true, false)
	_assert(minimap != null and minimap._route_centerline.size() == Route.build_definition()["centerline"].size(), "The live minimap must use the authored Harbourline route rather than an oval fallback.")
	_assert(minimap._cached_outer.size() == 97 and minimap._cached_flow_arrows.size() == 8, "The route minimap must precompute bounded geometry and directional markers.")
	var start_point: Vector3 = race._oval_point(-PI * 0.5)
	var sampled_start: Vector3 = race.active_route_sampler.call("point_at_progress", 0.0)
	_assert(start_point.distance_to(sampled_start) < 0.01, "The player progress origin and generated road start must agree.")
	_assert(race.opponent_cars.size() == 3 and race.opponent_speed_profiles.size() == 3, "Three AI rivals must receive route-specific speed profiles.")
	if race.racing_audio != null:
		race.racing_audio.set_paused(true)
	race.race_started = true
	race.countdown_remaining = 0.0
	race.go_flash_remaining = 0.0
	race.touch_accelerate = true
	var starting_angle: float = race.track_angle
	for frame in range(RUN_FRAMES):
		print("Harbourline simulation entering frame %d." % frame)
		race._process(STEP)
		print("Harbourline simulation completed frame %d." % frame)
		if frame % 60 == 0:
			print("Harbourline simulation checkpoint: frame=%d speed=%.3f angle=%.4f" % [frame, float(race.speed), float(race.track_angle)])
			_assert(race.car.position.is_finite(), "The player car must remain finite while following the banked route.")
			for opponent in race.opponent_cars:
				_assert(opponent.position.is_finite(), "Every AI rival must remain finite while following the banked route.")
	print("Harbourline runtime metrics: speed=%.3f angle=%.3f paused=%s started=%s throttle=%s" % [
		float(race.speed), float(race.track_angle), str(race.paused), str(race.race_started), str(race.touch_accelerate)
	])
	_assert(race.speed > 10.0, "The player powertrain must accelerate on the generated Harbourline circuit.")
	_assert(race.track_angle > starting_angle + 0.1, "Player lap progress must advance on the generated route.")
	_assert(race.opponent_angles.size() == 3 and race.opponent_angles.any(func(value): return float(value) > 0.0), "AI rivals must advance on the Harbourline route.")
	_assert(is_equal_approx(minimap.player_progress, race.track_angle), "The minimap must track live Harbourline player progress.")
	_assert(race._get_race_position() >= 1 and race._get_race_position() <= 4, "Race position must remain valid after route-based movement.")
	if _failed:
		push_error("ASTRION Harbourline playable regression failed.")
		race.queue_free()
		quit(1)
		return
	print("ASTRION Harbourline playable race regression passed after %d frames." % RUN_FRAMES)
	race.queue_free()
	await process_frame
	quit(0)

func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("Harbourline playable regression failed: " + message)
