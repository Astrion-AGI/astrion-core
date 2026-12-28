extends Node3D
class_name HarbourlineCircuitPreview

const Route = preload("res://scripts/track/signature_circuit_definition.gd")
const Factory = preload("res://scripts/track/track_factory_runtime.gd")
const SceneryAnchors = preload("res://scripts/track/scenery_anchor_generator.gd")
const SceneryPlanner = preload("res://scripts/track/scenery_batch_planner.gd")

func _ready() -> void:
	_build_environment()
	var definition: Dictionary = Route.build_definition()
	var anchors: Dictionary = SceneryAnchors.build(definition, 38.0, 34.0)
	if not anchors.get("valid", false):
		_fail_preview("Scenery anchor generation failed: " + str(anchors.get("errors", [])))
		return
	var asset_ids: Array[String] = ["harbour_tower", "foundry_silo", "district_lamp"]
	var batch_plan: Dictionary = SceneryPlanner.build(anchors, asset_ids, 128)
	if not batch_plan.get("valid", false):
		_fail_preview("Scenery batch planning failed: " + str(batch_plan.get("errors", [])))
		return
	var catalog := _build_scenery_catalog()
	var factory_result: Dictionary = Factory.build(definition, {
		"subdivisions_per_segment": 2,
		"road_material": _material(Color(0.12, 0.14, 0.17), 0.9),
		"kerb_red_material": _material(Color(0.82, 0.075, 0.045), 0.72),
		"kerb_white_material": _material(Color(0.88, 0.89, 0.86), 0.75),
		"runoff_material": _material(Color(0.29, 0.31, 0.32), 0.96),
		"scenery_batch_result": batch_plan,
		"scenery_mesh_catalog": catalog
	})
	if not factory_result.get("valid", false):
		_fail_preview("Circuit factory failed: " + str(factory_result.get("errors", [])))
		return
	var circuit_root: Node3D = factory_result["root"]
	circuit_root.name = "HarbourlineCircuit"
	add_child(circuit_root)
	_build_barriers(circuit_root, factory_result["barrier_paths"])
	_build_checkpoint_visuals(circuit_root)
	_build_finish_line(circuit_root, definition)
	set_meta("preview_valid", true)
	set_meta("route_id", definition["route_id"])
	set_meta("route_length_metres", anchors["route_length"])
	set_meta("road_sample_count", factory_result["road_sample_count"])
	set_meta("scenery_instance_count", factory_result["scenery_instance_count"])
	set_meta("barrier_instance_count", circuit_root.get_node("HarbourlineBarriers").multimesh.instance_count)

func _build_environment() -> void:
	var environment := Environment.new()
	environment.background_mode = Environment.BG_COLOR
	environment.background_color = Color(0.025, 0.045, 0.085)
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.ambient_light_color = Color(0.42, 0.48, 0.62)
	environment.ambient_light_energy = 0.7
	var world := WorldEnvironment.new()
	world.name = "HarbourlineDuskEnvironment"
	world.environment = environment
	add_child(world)
	var ground := MeshInstance3D.new()
	ground.name = "HarbourlineGround"
	var ground_mesh := PlaneMesh.new()
	ground_mesh.size = Vector2(1600.0, 1400.0)
	ground.mesh = ground_mesh
	ground.position = Vector3(0.0, -24.0, 0.0)
	ground.material_override = _material(Color(0.035, 0.055, 0.075), 1.0)
	add_child(ground)
	var sun := DirectionalLight3D.new()
	sun.name = "WarmDuskSun"
	sun.rotation_degrees = Vector3(-48.0, -28.0, 0.0)
	sun.light_color = Color(1.0, 0.72, 0.5)
	sun.light_energy = 1.55
	sun.shadow_enabled = true
	add_child(sun)
	var camera := Camera3D.new()
	camera.name = "HarbourlineOverviewCamera"
	camera.position = Vector3(0.0, 790.0, 1080.0)
	camera.look_at(Vector3.ZERO, Vector3.UP)
	camera.fov = 55.0
	camera.far = 5000.0
	camera.current = true
	add_child(camera)

func _build_scenery_catalog() -> Dictionary:
	var tower_material := _material(Color(0.16, 0.2, 0.28), 0.8)
	var silo_material := _material(Color(0.29, 0.32, 0.34), 0.9)
	var lamp_material := _material(Color(0.52, 0.48, 0.36), 0.65)
	var tower := BoxMesh.new()
	tower.size = Vector3(16.0, 44.0, 16.0)
	tower.material = tower_material
	var silo := CylinderMesh.new()
	silo.top_radius = 6.0
	silo.bottom_radius = 8.0
	silo.height = 26.0
	silo.radial_segments = 12
	silo.material = silo_material
	var lamp := BoxMesh.new()
	lamp.size = Vector3(2.0, 18.0, 2.0)
	lamp.material = lamp_material
	return {"harbour_tower": tower, "foundry_silo": silo, "district_lamp": lamp}

func _build_barriers(circuit_root: Node3D, paths: Dictionary) -> void:
	var left_points: PackedVector3Array = paths["left_points"]
	var right_points: PackedVector3Array = paths["right_points"]
	var left_tangents: PackedVector3Array = paths["left_tangents"]
	var right_tangents: PackedVector3Array = paths["right_tangents"]
	var barrier_mesh := BoxMesh.new()
	barrier_mesh.size = Vector3(0.55, 1.8, 4.2)
	barrier_mesh.material = _material(Color(0.22, 0.25, 0.29), 0.84)
	var multimesh := MultiMesh.new()
	multimesh.transform_format = MultiMesh.TRANSFORM_3D
	multimesh.mesh = barrier_mesh
	multimesh.instance_count = left_points.size() + right_points.size()
	var instance_index := 0
	for index in range(left_points.size()):
		multimesh.set_instance_transform(instance_index, Transform3D(Basis.looking_at(left_tangents[index], Vector3.UP), left_points[index]))
		instance_index += 1
	for index in range(right_points.size()):
		multimesh.set_instance_transform(instance_index, Transform3D(Basis.looking_at(right_tangents[index], Vector3.UP), right_points[index]))
		instance_index += 1
	var barriers := MultiMeshInstance3D.new()
	barriers.name = "HarbourlineBarriers"
	barriers.multimesh = multimesh
	circuit_root.add_child(barriers)

func _build_checkpoint_visuals(circuit_root: Node3D) -> void:
	var gates := circuit_root.get_node_or_null("GeneratedCheckpointGates") as Node3D
	if gates == null:
		return
	var frame_material := _material(Color(0.95, 0.62, 0.2), 0.55)
	for gate in gates.get_children():
		var width := float(gate.get_meta("width", 24.0))
		var height := float(gate.get_meta("height", 8.0))
		var post_mesh := BoxMesh.new()
		post_mesh.size = Vector3(0.55, height, 0.55)
		var beam_mesh := BoxMesh.new()
		beam_mesh.size = Vector3(width, 0.6, 0.7)
		var left_post := MeshInstance3D.new()
		left_post.name = "GateLeftPost"
		left_post.mesh = post_mesh
		left_post.material_override = frame_material
		left_post.position = Vector3(-width * 0.5, 0.0, 0.0)
		gate.add_child(left_post)
		var right_post := MeshInstance3D.new()
		right_post.name = "GateRightPost"
		right_post.mesh = post_mesh
		right_post.material_override = frame_material
		right_post.position = Vector3(width * 0.5, 0.0, 0.0)
		gate.add_child(right_post)
		var beam := MeshInstance3D.new()
		beam.name = "GateBeam"
		beam.mesh = beam_mesh
		beam.material_override = frame_material
		beam.position = Vector3(0.0, height * 0.5, 0.0)
		gate.add_child(beam)

func _build_finish_line(circuit_root: Node3D, definition: Dictionary) -> void:
	var points: Array = definition["centerline"]
	var tangent: Vector3 = (points[1] - points[points.size() - 1]).normalized()
	var side: Vector3 = Vector3.UP.cross(tangent).normalized()
	var bank_degrees := float(definition["bank_angles_degrees"][0])
	side = side.rotated(tangent, deg_to_rad(bank_degrees)).normalized()
	var road_normal := tangent.cross(side).normalized()
	var finish_mesh := BoxMesh.new()
	finish_mesh.size = Vector3(float(definition["road_width"]) + 2.0, 0.12, 2.2)
	var finish_line := MeshInstance3D.new()
	finish_line.name = "HarbourlineStartFinishLine"
	finish_line.mesh = finish_mesh
	finish_line.material_override = _material(Color(0.92, 0.93, 0.88), 0.55)
	finish_line.transform = Transform3D(Basis.looking_at(tangent, road_normal), points[0] + road_normal * 0.08)
	circuit_root.add_child(finish_line)

func _material(color: Color, roughness: float) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = roughness
	return material

func _fail_preview(message: String) -> void:
	set_meta("preview_valid", false)
	set_meta("preview_error", message)
	push_error("Harbourline preview: " + message)
