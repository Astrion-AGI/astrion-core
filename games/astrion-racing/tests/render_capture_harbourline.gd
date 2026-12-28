extends SceneTree

## Captures the standalone Harbourline blockout with the same real OpenGL Compatibility path as the game scene.
const SAMPLE_STEP := 8
const MIN_VISIBLE_RATIO := 0.025

func _initialize() -> void:
	call_deferred("_capture_frame")

func _capture_frame() -> void:
	var preview: Variant = load("res://scenes/harbourline_preview.tscn").instantiate()
	root.add_child(preview)
	await process_frame
	await process_frame
	await process_frame
	var image: Image = root.get_viewport().get_texture().get_image()
	if image == null or image.is_empty():
		push_error("Harbourline render capture failed: viewport returned an empty image.")
		quit(1)
		return
	var capture_path := OS.get_environment("ASTRION_HARBOURLINE_CAPTURE_PATH")
	if capture_path.is_empty():
		capture_path = "user://astrion-harbourline-preview.png"
	var save_error := image.save_png(capture_path)
	if save_error != OK:
		push_error("Harbourline render capture failed to save PNG: %s" % error_string(save_error))
		quit(1)
		return
	var visible_pixels := 0
	var sample_count := 0
	for y in range(0, image.get_height(), SAMPLE_STEP):
		for x in range(0, image.get_width(), SAMPLE_STEP):
			var pixel := image.get_pixel(x, y)
			var luminance := pixel.r * 0.2126 + pixel.g * 0.7152 + pixel.b * 0.0722
			if luminance > 0.12:
				visible_pixels += 1
			sample_count += 1
	var visible_ratio := float(visible_pixels) / float(maxi(sample_count, 1))
	print("Harbourline preview frame: %dx%d visible_ratio=%.3f path=%s" % [image.get_width(), image.get_height(), visible_ratio, capture_path])
	if not preview.get_meta("preview_valid", false) or visible_ratio < MIN_VISIBLE_RATIO:
		push_error("Harbourline render capture failed: preview is invalid or the rendered frame is mostly dark.")
		quit(1)
		return
	print("ASTRION Harbourline rendered-frame smoke test passed.")
	preview.queue_free()
	quit(0)
