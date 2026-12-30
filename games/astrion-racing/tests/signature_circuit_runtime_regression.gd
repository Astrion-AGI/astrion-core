extends SceneTree

const Route = preload("res://scripts/track/signature_circuit_definition.gd")
const Runtime = preload("res://scripts/track/signature_circuit_runtime.gd")
const RacingMain = preload("res://scripts/main.gd")

func _initialize() -> void:
	var definition: Dictionary = Route.build_definition()
	var runtime = Runtime.new()
	var configured: Dictionary = runtime.configure(definition, 2)
	_assert(configured.get("valid", false), "Harbourline must configure an arc-length runtime sampler.")
	if not configured.get("valid", false):
		quit(1)
		return
	_assert(int(configured["sample_count"]) == 512, "Runtime sampler must use the validated two-subdivision spline.")
	_assert(float(configured["total_length"]) > 1500.0 and float(configured["total_length"]) < 4000.0, "Runtime sampler must preserve the circuit design length.")
	_assert(runtime.point_at_progress(0.0).distance_to(runtime.point_at_progress(1.0)) < 0.001, "Route sampling must close exactly at the lap seam.")
	_assert(runtime.point_at_progress(0.0).distance_to(definition["centerline"][0]) < 1.0, "The start progress must align with the authored start marker.")
	for index in range(128):
		var progress := float(index) / 128.0
		var point: Vector3 = runtime.point_at_progress(progress)
		var tangent: Vector3 = runtime.tangent_at_progress(progress)
		var side: Vector3 = runtime.side_at_progress(progress)
		var bank := runtime.bank_radians_at_progress(progress)
		var expected_driver_left := Vector3.UP.cross(tangent).normalized().rotated(tangent, bank).normalized()
		var chassis_left := Basis(Vector3.UP, RacingMain.calculate_player_heading_yaw(tangent)) * Vector3.LEFT
		var radius := runtime.curvature_radius_at_progress(progress)
		_assert(point.is_finite(), "Every sampled route point must remain finite.")
		_assert(absf(tangent.length() - 1.0) < 0.001, "Every route tangent must be normalized.")
		_assert(absf(side.length() - 1.0) < 0.001, "Every banked side vector must be normalized.")
		_assert(absf(tangent.dot(side)) < 0.001, "The banked road side must remain orthogonal to the tangent.")
		_assert(side.dot(expected_driver_left) > 0.99, "Positive lateral offset must point to the driver's left, matching the touch steering arrows.")
		_assert(chassis_left.dot(Vector3.UP.cross(tangent).normalized()) > 0.999, "The rendered chassis left axis must agree with the active Harbourline sampler's positive lateral axis at every sampled heading.")
		_assert(is_finite(bank) and absf(bank) <= deg_to_rad(18.0), "Interpolated banking must stay inside the shared route contract.")
		_assert(is_finite(radius) and radius >= 1.0, "Curvature radius must be finite and positive.")
		var next_point: Vector3 = runtime.point_at_progress(progress + 1.0 / 128.0)
		_assert(point.distance_to(next_point) > 0.1 and point.distance_to(next_point) < 80.0, "Arc-length samples must advance smoothly without gaps.")
	_assert(absf(runtime.average_radius() * TAU - float(configured["total_length"])) < 0.001, "Normalized lap phase must map to the measured route length.")
	if _failed:
		quit(1)
	else:
		print("ASTRION Harbourline runtime sampler regression passed.")
		quit(0)

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("Harbourline runtime sampler regression failed: " + message)
