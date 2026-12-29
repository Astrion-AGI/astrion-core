extends SceneTree

const Route = preload("res://scripts/track/track_definition.gd")
const Scenery = preload("res://scripts/track/scenery_anchor_generator.gd")
const Planner = preload("res://scripts/track/scenery_batch_planner.gd")
const Builder = preload("res://scripts/track/scenery_multimesh_builder.gd")
const COUNT := 128

func _initialize() -> void:
	_run_regressions()

func _run_regressions() -> void:
	var points: Array[Vector3] = []
	for index in range(COUNT):
		var angle := TAU * float(index) / float(COUNT)
		points.append(Vector3(112.0 * cos(angle), 0.0, 158.0 * sin(angle)))
	var definition := {"version": Route.CURRENT_VERSION, "road_width": 18.0, "centerline": points, "checkpoints": [0, 32, 64, 96], "sectors": [42, 85]}
	var anchors: Dictionary = Scenery.build(definition, 24.0, 18.0)
	_assert(anchors["valid"], "Valid route must produce anchor input.")
	if not anchors["valid"]:
		quit(1)
		return
	var assets: Array[String] = ["lamp_modular", "tree_cypress", "barrier_sign"]
	var result: Dictionary = Planner.build(anchors, assets, 64)
	_assert(result["valid"], "Valid anchors and asset catalog must produce batches.")
	if result["valid"]:
		_assert(result["instance_count"] == anchors["anchor_count"], "Batch plan must preserve every placement.")
		_assert(result["batch_count"] > 0, "Batch plan must emit at least one batch.")
		for batch in result["batches"]:
			_assert(batch["asset_id"] in assets, "Every batch must reference a catalog asset.")
			_assert(batch["transforms"].size() <= 64, "No batch may exceed its configured instance limit.")
		var repeat: Dictionary = Planner.build(anchors, assets, 64)
		_assert(result["batch_fingerprint"] == repeat["batch_fingerprint"], "Identical inputs must reproduce the batch fingerprint.")
		_assert(result["batches"].size() == repeat["batches"].size(), "Identical inputs must reproduce batch grouping.")
		if not result["batches"].is_empty():
			_assert(result["batches"][0]["transforms"][0].is_equal_approx(repeat["batches"][0]["transforms"][0]), "Identical inputs must reproduce instance transforms.")
	_assert(not Planner.build({"valid": false}, assets)["valid"], "Invalid anchor output must be rejected.")
	var malformed := {"valid": true, "anchors": [{"transform": Transform3D(Basis.IDENTITY, Vector3(NAN, 0.0, 0.0)), "side": 1}], "placement_fingerprint": "bad"}
	_assert(not Planner.build(malformed, assets, 64)["valid"], "Non-finite transforms must be rejected.")
	_assert(not Planner.build(anchors, [], 64)["valid"], "Empty asset catalogs must be rejected.")
	_assert(not Planner.build(anchors, assets, 8)["valid"], "Undersized batches must be rejected.")
	_assert(not Planner.build(anchors, ["duplicate", "duplicate"])["valid"], "Duplicate asset IDs must be rejected.")
	var mesh_catalog := {
		"lamp_modular": BoxMesh.new(),
		"tree_cypress": SphereMesh.new(),
		"barrier_sign": CylinderMesh.new()
	}
	var built: Dictionary = Builder.build(result, mesh_catalog)
	_assert(built["valid"], "Valid batch plans and mesh catalogs must materialize into MultiMesh nodes.")
	if built["valid"]:
		var root: Node3D = built["root"]
		_assert(root.get_child_count() == result["batch_count"], "One MultiMeshInstance3D must be created for each bounded batch.")
		_assert(built["instance_count"] == anchors["anchor_count"], "Runtime materialization must preserve every planned instance.")
		var materialized_count := 0
		for child in root.get_children():
			_assert(child is MultiMeshInstance3D, "Every runtime batch must be a MultiMeshInstance3D.")
			if child is MultiMeshInstance3D:
				var multi: MultiMesh = child.multimesh
				_assert(multi.transform_format == MultiMesh.TRANSFORM_3D, "Scenery batches must use full 3D transforms.")
				_assert(multi.instance_count <= 64, "Runtime batches must preserve the configured planner cap.")
				materialized_count += multi.instance_count
		_assert(materialized_count == anchors["anchor_count"], "Runtime MultiMesh counts must equal source anchor count.")
		root.free()
	_assert(not Builder.build(result, {})["valid"], "Missing mesh resources must be rejected.")
	var malformed_plan := {"valid": true, "batches": [{"asset_id": "lamp_modular", "transforms": [Transform3D(Basis.IDENTITY, Vector3(NAN, 0.0, 0.0))]}]}
	_assert(not Builder.build(malformed_plan, mesh_catalog)["valid"], "Non-finite runtime transforms must be rejected.")
	if _failed:
		quit(1)
		return
	print("ASTRION scenery batch planner regression checks passed")
	quit(0)

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("SceneryBatchPlanner regression failed: " + message)
