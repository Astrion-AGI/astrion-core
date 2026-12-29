extends SceneTree

const Route = preload("res://scripts/track/track_definition.gd")
const Sampler = preload("res://scripts/track/track_spline_sampler.gd")
const COUNT := 64

func _initialize() -> void:
	_run_regressions()

func _run_regressions() -> void:
	var points: Array[Vector3] = []
	for index in range(COUNT):
		var angle := TAU * float(index) / float(COUNT)
		points.append(Vector3(100.0 * cos(angle), 2.5 * sin(angle), 140.0 * sin(angle)))
	var definition := {"version": Route.CURRENT_VERSION, "road_width": 16.0, "centerline": points, "checkpoints": [0, 16, 32, 48], "sectors": [21, 42]}
	var result: Dictionary = Sampler.build(definition, 4)
	_assert(result["valid"], "Valid closed routes must produce a spline.")
	if result["valid"]:
		var sampled: Array = result["centerline"]
		_assert(sampled.size() == COUNT * 4, "Spline sampling must produce the configured deterministic sample count.")
		_assert(sampled[0].is_equal_approx(points[0]), "Spline sampling must preserve the first route anchor exactly.")
		_assert(result["route_fingerprint"] == Route.fingerprint(definition), "Spline output must identify its source route.")
		_assert(result["checkpoints"] == [0, 64, 128, 192], "Checkpoint sample indices must map exactly into the denser spline.")
		_assert(result["sectors"] == [84, 168], "Sector sample indices must map exactly into the denser spline.")
		var repeat: Dictionary = Sampler.build(definition, 4)
		_assert(result["sampling_fingerprint"] == repeat["sampling_fingerprint"], "Identical spline inputs must have identical fingerprints.")
		_assert(sampled == repeat["centerline"], "Identical spline inputs must reproduce identical samples.")
		var travelled := 0.0
		for index in range(sampled.size()):
			var current: Vector3 = sampled[index]
			var following: Vector3 = sampled[(index + 1) % sampled.size()]
			_assert(is_finite(current.x) and is_finite(current.y) and is_finite(current.z), "Spline samples must be finite.")
			_assert(current.distance_to(following) > 0.001, "Spline samples must not collapse to duplicate points.")
			travelled += current.distance_to(following)
		_assert(travelled > 0.0, "Closed spline must have positive travelled length.")
		_assert(sampled.size() > points.size(), "Resampling must increase geometry resolution.")
		var incoming: Vector3 = (sampled[0] - sampled[sampled.size() - 1]).normalized()
		var outgoing: Vector3 = (sampled[1] - sampled[0]).normalized()
		_assert(incoming.dot(outgoing) > 0.95, "Spline tangent must remain continuous across the start/finish seam.")
	_assert(not Sampler.build(definition, 0)["valid"], "Zero subdivisions must be rejected.")
	_assert(not Sampler.build(definition, 17)["valid"], "Excessive subdivisions must be rejected.")
	_assert(not Sampler.build({"version": -1}, 4)["valid"], "Invalid source routes must be rejected.")
	if _failed:
		quit(1)
		return
	print("ASTRION closed-track spline sampler regression checks passed")
	quit(0)

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("TrackSplineSampler regression failed: " + message)
