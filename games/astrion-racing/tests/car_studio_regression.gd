extends SceneTree

const StudioScene = preload("res://scenes/spectral_gt_rs_studio.tscn")

var _failed := false

func _initialize() -> void:
	call_deferred("_run_regressions")

func _run_regressions() -> void:
	print("CAR STUDIO REGRESSION: instantiate scene")
	var studio = StudioScene.instantiate()
	if studio == null:
		push_error("CAR STUDIO REGRESSION: scene instantiation failed.")
		quit(1)
		return
	print("CAR STUDIO REGRESSION: add scene to tree")
	root.add_child(studio)
	var watchdog := create_timer(120.0)
	watchdog.timeout.connect(func():
		push_error("CAR STUDIO REGRESSION: scene readiness exceeded the 120-second watchdog.")
		quit(1)
	)
	await process_frame
	await process_frame
	watchdog.timeout.disconnect(watchdog.timeout.get_connections()[0].callable) if watchdog.timeout.get_connections().size() > 0 else null

	_assert(studio.model_loaded, "The hero-car studio must load the actual GLB model.")
	_assert(studio.paint_surfaces_tuned > 0, "The studio must find and tune Inferno Red paint or signature brake details.")
	_assert(studio.get_node_or_null("Car_Studio_UI/DetailZoomButton") is Button, "The studio must expose the close-up inspection control.")
	_assert(studio.get_node_or_null("Car_Studio_UI/XRayDetailButton") is Button, "The studio must expose the X-ray inspection control.")
	_assert(studio.get_node_or_null("Car_Studio_UI/ViewPreset_FRONT") is Button, "The studio must expose the front camera preset.")
	_assert(studio.get_node_or_null("Car_Studio_UI/ViewPreset_SIDE") is Button, "The studio must expose the side camera preset.")
	_assert(studio.get_node_or_null("Car_Studio_UI/ViewPreset_REAR") is Button, "The studio must expose the rear camera preset.")
	_assert(studio.get_node_or_null("Car_Studio_UI/ViewPreset_TOP") is Button, "The studio must expose the top camera preset.")

	var original_radius: float = studio.orbit_radius
	studio._toggle_detail_zoom()
	_assert(studio.detail_zoomed and is_equal_approx(studio.orbit_radius, 5.4), "Detail Zoom must move the camera closer.")
	_assert((studio.get_node("Car_Studio_UI/DetailZoomButton") as Button).text == "FIT CAR", "The zoom control must offer a clear restore action.")
	studio._toggle_detail_zoom()
	_assert(not studio.detail_zoomed and is_equal_approx(studio.orbit_radius, original_radius), "Fit Car must restore the exact previous camera distance.")

	studio._set_view("front")
	_assert(is_equal_approx(studio.yaw, -PI * 0.5), "Front preset must orient the car toward the camera.")
	studio._set_view("side")
	_assert(is_zero_approx(studio.yaw), "Side preset must produce a side-on inspection angle.")
	studio._set_view("rear")
	_assert(is_equal_approx(studio.yaw, PI * 0.5), "Rear preset must expose the back of the car.")
	studio._set_view("top")
	_assert(studio.pitch > 1.0, "Top preset must look down onto the roof and cabin.")

	studio._reset_view()
	studio.dragging = true
	var drag_event := InputEventMouseMotion.new()
	drag_event.relative = Vector2(30.0, 0.0)
	studio._unhandled_input(drag_event)
	studio.dragging = false
	var yaw_after_drag: float = studio.yaw
	var orbit_speed_before: float = studio.orbit_velocity.length()
	studio._process(0.1)
	_assert(not is_equal_approx(studio.yaw, yaw_after_drag), "A released orbit drag must carry a short, smooth camera glide.")
	_assert(studio.orbit_velocity.length() < orbit_speed_before, "Camera orbit inertia must decay rather than continue indefinitely.")

	var model: Node3D = studio.inspection_root.get_node("Spectral_GT_RS_Model")
	var body: Node = model.find_child("BODY_Shell_Hero", true, false)
	if body != null:
		studio._toggle_xray()
		_assert(not body.visible, "X-ray inspection must hide the exterior shell.")
		studio._toggle_xray()
		_assert(body.visible, "Restore Body must reveal the exterior shell again.")
	else:
		_assert(false, "The imported hero car must expose its named body shell for X-ray inspection.")

	studio._reset_view()
	_assert(is_equal_approx(studio.orbit_radius, 8.2) and is_equal_approx(studio.pitch, 0.28), "Reset View must restore the default inspection framing.")

	if _failed:
		push_error("ASTRION car studio regression checks failed")
		quit(1)
	else:
		print("ASTRION car studio regression checks passed")
		quit(0)

func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("CAR STUDIO REGRESSION: " + message)
