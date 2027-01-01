extends SceneTree

const GarageScene = preload("res://scenes/garage.tscn")

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	root.size = Vector2i(853, 384)
	var garage := GarageScene.instantiate()
	if garage == null:
		push_error("INFERNO GARAGE REGRESSION: scene failed to instantiate")
		quit(1)
		return
	root.add_child(garage)
	await process_frame
	await process_frame
	if not garage.model_loaded:
		push_error("INFERNO GARAGE REGRESSION: INFERNO R model did not load")
		quit(1)
		return
	if garage.turntable_root == null or garage.inspection_root == null:
		push_error("INFERNO GARAGE REGRESSION: rotating turntable or car root is missing")
		quit(1)
		return
	if garage.inspection_root.get_parent() != garage.turntable_root:
		push_error("INFERNO GARAGE REGRESSION: car is not mounted on the rotating platform")
		quit(1)
		return
	if garage.get_node_or_null("Car_Studio_UI/RaceButton") == null:
		push_error("INFERNO GARAGE REGRESSION: RACE control is missing")
		quit(1)
		return
	var before: float = float(garage.turntable_root.rotation.y)
	garage._process(1.0)
	if is_equal_approx(before, float(garage.turntable_root.rotation.y)):
		push_error("INFERNO GARAGE REGRESSION: platform does not rotate automatically")
		quit(1)
		return
	print("ASTRION INFERNO R garage regression passed")
	quit(0)
