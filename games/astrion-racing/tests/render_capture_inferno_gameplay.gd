extends SceneTree

## Captures the production gameplay scene and the actual player vehicle from multiple camera positions.
## This is not the separate showroom: it instantiates scenes/main.tscn and uses its live car and chase camera.

const SAMPLE_STEP := 6
const MIN_VISIBLE_RATIO := 0.012
const MIN_RED_SAMPLES := 3
const MIN_TOP_CENTER_RED_SAMPLES := 20

func _initialize() -> void:
	call_deferred("_capture_gameplay_vehicle")

func _capture_gameplay_vehicle() -> void:
	var race: Node = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(race)
	# Freeze simulation after _ready has built the real race world, player car, HUD and chase camera.
	race.process_mode = Node.PROCESS_MODE_DISABLED
	await process_frame
	await process_frame
	await process_frame
	await process_frame

	var car := race.get("car") as Node3D
	var camera := race.get("camera") as Camera3D
	if car == null or camera == null or not is_instance_valid(car) or not is_instance_valid(camera):
		push_error("ASTRION in-game vehicle capture failed: production player car or chase camera was not created.")
		quit(1)
		return
	if not camera.is_current():
		camera.make_current()
		await process_frame

	var capture_prefix := OS.get_environment("ASTRION_INFERNO_GAMEPLAY_CAPTURE_PREFIX")
	if capture_prefix.is_empty():
		capture_prefix = "user://astrion-inferno-r-gameplay"

	var original_global_position := camera.global_position
	var original_fov := camera.fov
	var views: Array[Dictionary] = []

	# First image is the untouched production chase-camera composition from the playable game.
	var capture_error := await _save_view(camera, car, "gameplay_chase", capture_prefix, views, false)
	if capture_error != OK:
		quit(1)
		return

	# Preserve the untouched gameplay HUD in the chase frame, then hide only the
	# CanvasLayer overlays for clean engineering inspection angles. This changes
	# capture presentation only; the production gameplay scene is not modified.
	var hud_layers: Array[CanvasLayer] = []
	for node in race.find_children("*", "CanvasLayer", true, false):
		var layer := node as CanvasLayer
		hud_layers.append(layer)
		layer.visible = false

	# Orbit the real gameplay camera around the real player car; the race scene, lighting,
	# materials, scenery and HUD remain the same as the playable game.
	var camera_views := [
		{"name": "front", "offset": Vector3(0.0, 2.25, -5.8), "fov": 38.0},
		{"name": "front_three_quarter", "offset": Vector3(4.6, 2.3, -5.0), "fov": 38.0},
		# The previous 26-degree side view cropped both ends of the car, making
		# component-level VIE inspection unreliable. Back the camera off and use
		# the same moderate lens as the other views so both axles and body panels fit.
		{"name": "side", "offset": Vector3(7.6, 2.1, 0.0), "fov": 38.0},
		{"name": "opposite_side", "offset": Vector3(-6.2, 2.15, 0.0), "fov": 38.0},
		{"name": "rear_three_quarter", "offset": Vector3(4.6, 2.3, 5.0), "fov": 38.0},
		{"name": "rear", "offset": Vector3(0.0, 2.25, 5.8), "fov": 38.0},
		{"name": "top", "offset": Vector3(0.0, 8.2, 0.15), "fov": 42.0}
	]
	for view in camera_views:
		camera.global_position = car.global_position + car.global_transform.basis * view["offset"]
		camera.fov = float(view["fov"])
		var view_up: Vector3 = Vector3.FORWARD if String(view["name"]) == "top" else Vector3.UP
		camera.look_at(car.global_position + Vector3.UP * 0.72, view_up)
		await process_frame
		await process_frame
		capture_error = await _save_view(camera, car, String(view["name"]), capture_prefix, views, true, false, view_up)
		if capture_error != OK:
			quit(1)
			return

	for layer in hud_layers:
		if is_instance_valid(layer):
			layer.visible = true
	camera.global_position = original_global_position
	camera.fov = original_fov
	camera.look_at(car.global_position + (-car.global_transform.basis.z.normalized()) * 10.0 + Vector3.UP * 0.25, Vector3.UP)

	var manifest := {
		"schema": "astrion.inferno.gameplay-visual-inspection.v1",
		"vehicle": "ASTRION INFERNO R",
		"capture_mode": "Production playable main scene; actual player car, race environment, runtime camera and HUD",
		"scene": "res://scenes/main.tscn",
		"source_commit": OS.get_environment("GITHUB_SHA"),
		"evidence_only": true,
		"limitations": [
			"Software-rendered CI capture, not a live capture from the owner's physical Android device.",
			"Camera-orbit views use the production gameplay scene and vehicle, but are inspection views rather than driving footage.",
			"Images do not establish physical dimensions, aerodynamic performance, mass, stiffness or handling."
		],
		"views": views
	}
	var manifest_path := capture_prefix + "-manifest.json"
	var manifest_file := FileAccess.open(manifest_path, FileAccess.WRITE)
	if manifest_file == null:
		push_error("ASTRION in-game vehicle capture failed to write its manifest.")
		quit(1)
		return
	manifest_file.store_string(JSON.stringify(manifest, "\t"))
	manifest_file.close()
	print("ASTRION IN-GAME INFERNO R evidence captured: %d views; manifest=%s" % [views.size(), manifest_path])
	print("ASTRION IN-GAME VEHICLE VISUAL CAPTURE PASSED.")
	race.queue_free()
	quit(0)

		
func _save_view(camera: Camera3D, car: Node3D, view_name: String, capture_prefix: String, views: Array[Dictionary], aim_at_car: bool = true, hud_visible: bool = true, up_direction: Vector3 = Vector3.UP) -> Error:
	if aim_at_car:
		camera.look_at(car.global_position + Vector3.UP * 0.72, up_direction)
	await process_frame
	await process_frame
	var image := root.get_viewport().get_texture().get_image()
	if image == null or image.is_empty():
		push_error("ASTRION in-game vehicle capture failed: empty " + view_name + " frame.")
		return ERR_CANT_CREATE
	var visible_samples := 0
	var red_samples := 0
	var center_red_samples := 0
	var total_samples := 0
	for y in range(0, image.get_height(), SAMPLE_STEP):
		for x in range(0, image.get_width(), SAMPLE_STEP):
			var pixel := image.get_pixel(x, y)
			var luminance := pixel.r * 0.2126 + pixel.g * 0.7152 + pixel.b * 0.0722
			if luminance > 0.12:
				visible_samples += 1
			if pixel.r > 0.16 and pixel.r > pixel.g * 1.2 and pixel.r > pixel.b * 1.1:
				red_samples += 1
				if x >= image.get_width() * 0.25 and x <= image.get_width() * 0.75 and y >= image.get_height() * 0.2 and y <= image.get_height() * 0.8:
					center_red_samples += 1
			total_samples += 1
	var visible_ratio := float(visible_samples) / float(maxi(total_samples, 1))
	# A blank sky-gradient can pass the global red-pixel test due to warm background
	# tones. The top view must also contain red vehicle pixels in the central car ROI.
	var top_center_valid := view_name != "top" or center_red_samples >= MIN_TOP_CENTER_RED_SAMPLES
	if visible_ratio < MIN_VISIBLE_RATIO or red_samples < MIN_RED_SAMPLES or not top_center_valid:
		push_error("ASTRION in-game vehicle capture failed: " + view_name + " does not visibly contain the red hero car (visible=%.3f red=%d center_red=%d)." % [visible_ratio, red_samples, center_red_samples])
		return ERR_INVALID_DATA
	var image_path := capture_prefix + "-" + view_name + ".png"
	var save_error := image.save_png(image_path)
	if save_error != OK:
		push_error("ASTRION in-game vehicle capture could not save " + view_name + ": " + error_string(save_error))
		return save_error
	var analysis_image_path := capture_prefix + "-" + view_name + ".jpg"
	var analysis_save_error := image.save_jpg(analysis_image_path, 0.82)
	if analysis_save_error != OK:
		push_error("ASTRION in-game vehicle capture could not save analysis JPEG " + view_name + ": " + error_string(analysis_save_error))
		return analysis_save_error
	views.append({
		"view": view_name,
		"image": image_path.get_file(),
		"analysis_image": analysis_image_path.get_file(),
		"width": image.get_width(),
		"height": image.get_height(),
		"visible_ratio": snappedf(visible_ratio, 0.001),
		"red_samples": red_samples,
		"center_red_samples": center_red_samples,
		"red_samples_required": true,
		"top_center_red_samples_required": MIN_TOP_CENTER_RED_SAMPLES if view_name == "top" else 0,
		"hud_visible": hud_visible
	})
	print("ASTRION in-game view %s: %dx%d visible=%.3f red_samples=%d" % [view_name, image.get_width(), image.get_height(), visible_ratio, red_samples])
	return OK
