extends RefCounted
class_name TrackFactoryRuntime

## Composes validated circuit geometry into a scene subtree.
## Materials and optional scenery meshes are supplied by the caller.
const MeshGenerator = preload("res://scripts/track/track_mesh_generator.gd")
const RunoffGenerator = preload("res://scripts/track/track_runoff_generator.gd")
const SceneryBuilder = preload("res://scripts/track/scenery_multimesh_builder.gd")
const SplineSampler = preload("res://scripts/track/track_spline_sampler.gd")
const CurveImporter = preload("res://scripts/track/track_curve_importer.gd")

static func build(definition: Dictionary, options: Dictionary = {}) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	var root := Node3D.new()
	root.name = "ASTRIONGeneratedCircuit"
	var subdivisions := int(options.get("subdivisions_per_segment", 1))
	var geometry_definition: Dictionary = definition.duplicate(true)
	if subdivisions > 1:
		var spline: Dictionary = SplineSampler.build(definition, subdivisions)
		if not spline["valid"]:
			root.free()
			return {"valid": false, "errors": spline["errors"]}
		geometry_definition["centerline"] = spline["centerline"]
		geometry_definition["checkpoints"] = spline["checkpoints"]
		geometry_definition["sectors"] = spline["sectors"]
	var road_result: Dictionary = MeshGenerator.build_road(definition, subdivisions)
	if not road_result["valid"]:
		root.free()
		return {"valid": false, "errors": road_result["errors"]}
	var road := MeshInstance3D.new()
	road.name = "GeneratedRoad"
	road.mesh = road_result["mesh"]
	_apply_material(road, options.get("road_material"))
	root.add_child(road)

	var collision_body := StaticBody3D.new()
	collision_body.name = "GeneratedRoadCollision"
	var collision_shape := CollisionShape3D.new()
	collision_shape.name = "RoadConcaveCollision"
	var concave := ConcavePolygonShape3D.new()
	concave.set_faces(road_result["collision_faces"])
	collision_shape.shape = concave
	collision_body.add_child(collision_shape)
	root.add_child(collision_body)

	var kerb_result: Dictionary = MeshGenerator.build_kerbs(
		geometry_definition,
		float(options.get("kerb_width", 1.0)),
		float(options.get("kerb_height", 0.12)),
		float(options.get("stripe_length", 3.0))
	)
	if not kerb_result["valid"]:
		root.free()
		return {"valid": false, "errors": kerb_result["errors"]}
	var kerbs := MeshInstance3D.new()
	kerbs.name = "GeneratedKerbs"
	kerbs.mesh = kerb_result["mesh"]
	_apply_surface_material(kerbs, 0, options.get("kerb_red_material"))
	_apply_surface_material(kerbs, 1, options.get("kerb_white_material"))
	root.add_child(kerbs)

	var runoff_result: Dictionary = RunoffGenerator.build(
		geometry_definition,
		float(options.get("runoff_width", 5.0)),
		float(options.get("runoff_drop", 0.015))
	)
	if not runoff_result["valid"]:
		root.free()
		return {"valid": false, "errors": runoff_result["errors"]}
	var runoff := MeshInstance3D.new()
	runoff.name = "GeneratedRunoff"
	runoff.mesh = runoff_result["mesh"]
	_apply_material(runoff, options.get("runoff_material"))
	root.add_child(runoff)

	var gate_result: Dictionary = MeshGenerator.build_checkpoint_gates(geometry_definition, float(options.get("gate_height", 8.0)))
	if not gate_result["valid"]:
		root.free()
		return {"valid": false, "errors": gate_result["errors"]}
	var gates_root := Node3D.new()
	gates_root.name = "GeneratedCheckpointGates"
	for gate_index in range(gate_result["gates"].size()):
		var gate: Dictionary = gate_result["gates"][gate_index]
		var marker := Node3D.new()
		marker.name = "Checkpoint_%02d" % gate_index
		marker.transform = gate["transform"]
		marker.set_meta("sample_index", int(gate["sample_index"]))
		marker.set_meta("width", float(gate["width"]))
		marker.set_meta("height", float(gate["height"]))
		gates_root.add_child(marker)
	root.add_child(gates_root)

	var barrier_result: Dictionary = MeshGenerator.build_barrier_paths(geometry_definition)
	if not barrier_result["valid"]:
		root.free()
		return {"valid": false, "errors": barrier_result["errors"]}

	var scenery_instance_count := 0
	if options.has("scenery_batch_result") or options.has("scenery_mesh_catalog"):
		if not options.has("scenery_batch_result") or not options.has("scenery_mesh_catalog"):
			root.free()
			return {"valid": false, "errors": ["scenery_batch_result and scenery_mesh_catalog must be provided together"]}
		var scenery_result: Dictionary = SceneryBuilder.build(options["scenery_batch_result"], options["scenery_mesh_catalog"])
		if not scenery_result["valid"]:
			root.free()
			return {"valid": false, "errors": scenery_result["errors"]}
		root.add_child(scenery_result["root"])
		scenery_instance_count = int(scenery_result["instance_count"])

	return {
		"valid": true,
		"root": root,
		"road_sample_count": int(road_result["sample_count"]),
		"road_triangle_count": int(road_result["triangle_count"]),
		"collision_face_count": int(road_result["collision_faces"].size()),
		"kerb_surface_count": int(kerb_result["surface_count"]),
		"runoff_surface_count": int(runoff_result["surface_count"]),
		"checkpoint_count": int(gate_result["gates"].size()),
		"barrier_guide_count": int(barrier_result["left_points"].size() + barrier_result["right_points"].size()),
		"barrier_paths": barrier_result,
		"scenery_instance_count": scenery_instance_count,
		"route_fingerprint": TrackDefinition.fingerprint(definition)
	}

static func build_from_curve(
	curve: Curve3D,
	road_width: float,
	sample_spacing: float = 4.0,
	checkpoint_distances: Array[float] = [],
	sector_distances: Array[float] = [],
	options: Dictionary = {}
) -> Dictionary:
	var imported: Dictionary = CurveImporter.build(curve, road_width, sample_spacing, checkpoint_distances, sector_distances)
	if not imported["valid"]:
		return imported
	var result: Dictionary = build(imported["definition"], options)
	if result["valid"]:
		result["source_route_fingerprint"] = imported["route_fingerprint"]
		result["imported_sample_count"] = imported["sample_count"]
		result["imported_sample_spacing"] = imported["sample_spacing"]
	return result

static func _apply_material(instance: MeshInstance3D, material: Variant) -> void:
	if material is Material:
		instance.material_override = material

static func _apply_surface_material(instance: MeshInstance3D, surface_index: int, material: Variant) -> void:
	if material is Material and surface_index < instance.mesh.get_surface_count():
		instance.set_surface_override_material(surface_index, material)
