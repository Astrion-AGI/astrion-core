extends SceneTree

## Captures a real OpenGL Compatibility frame in CI.
## Unlike headless logic tests, this verifies the scene produces visible pixels.

const SAMPLE_STEP := 8
const MIN_VISIBLE_RATIO := 0.03

func _initialize() -> void:
	call_deferred("_capture_frame")

func _capture_frame() -> void:
	var race: Variant = load("res://scenes/main.tscn").instantiate()
	root.add_child(race)
	race.set_process(false)

	# Let the viewport and RenderingServer finish at least two frames.
	await process_frame
	await process_frame
	await process_frame

	print("ASTRION render capture: reading the rendered viewport.")
	var image: Image = root.get_viewport().get_texture().get_image()
	if image == null or image.is_empty():
		push_error("ASTRION render capture failed: viewport returned an empty image.")
		quit(1)
		return

	var capture_path := OS.get_environment("ASTRION_CAPTURE_PATH")
	if capture_path.is_empty():
		capture_path = "user://astrion-racing-visual-smoke.png"
	print("ASTRION render capture: saving %dx%d pixels to %s." % [image.get_width(), image.get_height(), capture_path])
	var save_error := image.save_png(capture_path)
	if save_error != OK:
		push_error("ASTRION render capture failed to save PNG: %s" % error_string(save_error))
		quit(1)
		return

	var visible_pixels := 0
	var red_pixels := 0
	var blue_pixels := 0
	var sample_count := 0
	for y in range(0, image.get_height(), SAMPLE_STEP):
		for x in range(0, image.get_width(), SAMPLE_STEP):
			var pixel := image.get_pixel(x, y)
			var luminance := pixel.r * 0.2126 + pixel.g * 0.7152 + pixel.b * 0.0722
			if luminance > 0.12:
				visible_pixels += 1
			if pixel.r > 0.22 and pixel.r > pixel.g * 1.35 and pixel.r > pixel.b * 1.2:
				red_pixels += 1
			if pixel.b > 0.18 and pixel.b > pixel.r * 1.15 and pixel.b > pixel.g * 1.02:
				blue_pixels += 1
			sample_count += 1

	var visible_ratio := float(visible_pixels) / float(maxi(sample_count, 1))
	print("ASTRION rendered frame: %dx%d visible_ratio=%.3f red_samples=%d blue_samples=%d path=%s" % [
		image.get_width(), image.get_height(), visible_ratio, red_pixels, blue_pixels, capture_path
	])
	if visible_ratio < MIN_VISIBLE_RATIO:
		push_error("ASTRION render capture failed: rendered frame is mostly dark/empty.")
		quit(1)
		return

	race.call("_toggle_camera_mode")
	await process_frame
	await process_frame
	await process_frame
	var cockpit_image: Image = root.get_viewport().get_texture().get_image()
	if cockpit_image == null or cockpit_image.is_empty():
		push_error("ASTRION cockpit capture failed: viewport returned an empty image.")
		quit(1)
		return
	var cockpit_path := OS.get_environment("ASTRION_COCKPIT_CAPTURE_PATH")
	if cockpit_path.is_empty():
		cockpit_path = "user://astrion-racing-cockpit-smoke.png"
	var cockpit_save_error := cockpit_image.save_png(cockpit_path)
	if cockpit_save_error != OK:
		push_error("ASTRION cockpit capture failed to save PNG: %s" % error_string(cockpit_save_error))
		quit(1)
		return
	var cockpit_visible_pixels := 0
	var cockpit_sample_count := 0
	for y in range(0, cockpit_image.get_height(), SAMPLE_STEP):
		for x in range(0, cockpit_image.get_width(), SAMPLE_STEP):
			var pixel := cockpit_image.get_pixel(x, y)
			var luminance := pixel.r * 0.2126 + pixel.g * 0.7152 + pixel.b * 0.0722
			if luminance > 0.12:
				cockpit_visible_pixels += 1
			cockpit_sample_count += 1
	var cockpit_visible_ratio := float(cockpit_visible_pixels) / float(maxi(cockpit_sample_count, 1))
	print("ASTRION cockpit frame: %dx%d visible_ratio=%.3f path=%s" % [
		cockpit_image.get_width(), cockpit_image.get_height(), cockpit_visible_ratio, cockpit_path
	])
	if cockpit_visible_ratio < MIN_VISIBLE_RATIO:
		push_error("ASTRION cockpit capture failed: cockpit view is mostly dark/empty.")
		quit(1)
		return
	print("ASTRION cockpit-view visual smoke test passed.")
	print("ASTRION rendered-frame visual smoke test passed.")
	race.queue_free()
	quit(0)
