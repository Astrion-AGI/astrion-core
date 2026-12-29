extends SceneTree

## Captures the actual Inferno Red 360-degree studio in software OpenGL CI.

const SAMPLE_STEP := 6
const MIN_VISIBLE_RATIO := 0.025
const MIN_RED_SAMPLES := 40

func _initialize() -> void:
	call_deferred("_capture_studio")

func _capture_studio() -> void:
	var requested_size := OS.get_environment("ASTRION_CAR_STUDIO_VIEWPORT_SIZE")
	if not requested_size.is_empty():
		var dimensions := requested_size.split("x")
		if dimensions.size() == 2:
			var target_size := Vector2i(int(dimensions[0]), int(dimensions[1]))
			root.size = target_size
			root.get_viewport().size = target_size
			DisplayServer.window_set_size(target_size)
			await process_frame
	var studio: Node = load("res://scenes/spectral_gt_rs_studio.tscn").instantiate()
	root.add_child(studio)
	await process_frame
	await process_frame
	await process_frame
	await process_frame

	if not studio.model_loaded:
		push_error("ASTRION car studio render failed: hero model did not load.")
		quit(1)
		return

	if studio.doors_open or studio.hood_open or studio.detail_zoomed:
		push_error("ASTRION car studio render failed: default showroom pose must be closed and fitted.")
		quit(1)
		return

	if not requested_size.is_empty():
		studio._toggle_focus_panel()
		await process_frame
		var focus_names := ["COCKPIT", "ENGINE", "BRAKES", "SUSPENSION"]
		for focus_name in focus_names:
			var focus_button := studio.get_node_or_null("Car_Studio_UI/SystemInspectionPanel/SystemInspectionButtons/Focus_" + focus_name) as Button
			if focus_button == null:
				push_error("Phone-sized car studio is missing focus control: " + focus_name)
				quit(1)
				return
			var focus_rect := focus_button.get_global_rect()
			if focus_rect.position.x + focus_rect.size.x > root.get_viewport().size.x or focus_rect.position.y + focus_rect.size.y > root.get_viewport().size.y:
				push_error("Phone-sized car studio focus control is clipped: " + focus_name)
				quit(1)
				return
		studio._toggle_focus_panel()
		await process_frame

	var image: Image = root.get_viewport().get_texture().get_image()
	if image == null or image.is_empty():
		push_error("ASTRION car studio render failed: viewport returned an empty image.")
		quit(1)
		return

	var capture_path := OS.get_environment("ASTRION_CAR_STUDIO_CAPTURE_PATH")
	if capture_path.is_empty():
		capture_path = "user://astrion-inferno-red-car-studio.png"
	var save_error := image.save_png(capture_path)
	if save_error != OK:
		push_error("ASTRION car studio render failed to save PNG: %s" % error_string(save_error))
		quit(1)
		return

	var visible_pixels := 0
	var red_samples := 0
	var sample_count := 0
	for y in range(0, image.get_height(), SAMPLE_STEP):
		for x in range(0, image.get_width(), SAMPLE_STEP):
			var pixel := image.get_pixel(x, y)
			var luminance := pixel.r * 0.2126 + pixel.g * 0.7152 + pixel.b * 0.0722
			if luminance > 0.12:
				visible_pixels += 1
			if pixel.r > 0.16 and pixel.r > pixel.g * 1.25 and pixel.r > pixel.b * 1.15:
				red_samples += 1
			sample_count += 1

	var visible_ratio := float(visible_pixels) / float(maxi(sample_count, 1))
	print("ASTRION INFERNO RED studio frame: %dx%d visible_ratio=%.3f red_samples=%d path=%s" % [
		image.get_width(), image.get_height(), visible_ratio, red_samples, capture_path
	])
	if visible_ratio < MIN_VISIBLE_RATIO or red_samples < MIN_RED_SAMPLES:
		push_error("ASTRION car studio render failed: the frame is dark or the red hero finish is not visibly rendered.")
		quit(1)
		return

	for view_name in ["front", "side", "rear", "top"]:
		studio.call("_set_view", view_name)
		if view_name == "front" and studio.camera.position.z >= studio.camera_target.z:
			push_error("ASTRION car studio render failed: FRONT preset is not looking toward the vehicle nose.")
			quit(1)
			return
		if view_name == "side" and studio.camera.position.x <= studio.camera_target.x:
			push_error("ASTRION car studio render failed: SIDE preset is not a side-on view.")
			quit(1)
			return
		if view_name == "rear" and studio.camera.position.z <= studio.camera_target.z:
			push_error("ASTRION car studio render failed: REAR preset is not looking toward the vehicle tail.")
			quit(1)
			return
		await process_frame
		await process_frame
		var view_image: Image = root.get_viewport().get_texture().get_image()
		if view_image == null or view_image.is_empty():
			push_error("ASTRION car studio render failed: empty " + view_name + " view.")
			quit(1)
			return
		var view_red_samples := 0
		for y in range(0, view_image.get_height(), SAMPLE_STEP):
			for x in range(0, view_image.get_width(), SAMPLE_STEP):
				var pixel := view_image.get_pixel(x, y)
				if pixel.r > 0.16 and pixel.r > pixel.g * 1.25 and pixel.r > pixel.b * 1.15:
					view_red_samples += 1
		if view_red_samples < 10:
			push_error("ASTRION car studio render failed: " + view_name + " view lost the Inferno Red hero car.")
			quit(1)
			return
		var view_path: String = capture_path.get_basename() + "-" + view_name + ".png"
		if view_image.save_png(view_path) != OK:
			push_error("ASTRION car studio render failed to save " + view_name + " view.")
			quit(1)
			return

	print("ASTRION INFERNO RED car studio visual smoke test passed.")
	studio.queue_free()
	quit(0)
