extends SceneTree

const Route = preload("res://scripts/track/track_definition.gd")
const Planner = preload("res://scripts/track/track_surface_zone_planner.gd")
const COUNT := 64

func _initialize() -> void:
	_run_regressions()

func _run_regressions() -> void:
	var points: Array[Vector3] = []
	for index in range(COUNT):
		var angle := TAU * float(index) / float(COUNT)
		points.append(Vector3(100.0 * cos(angle), 0.0, 140.0 * sin(angle)))
	var definition := {"version": Route.CURRENT_VERSION, "road_width": 18.0, "centerline": points, "checkpoints": [0, 16, 32, 48], "sectors": [21, 42]}
	var empty: Dictionary = Planner.build(definition, [])
	_assert(empty["valid"], "A route without special zones must receive default asphalt spans.")
	_assert(empty["span_count"] == COUNT, "An unzoned route must have one span per centerline segment.")
	var total_length: float = empty["route_length"]
	var zones: Array[Dictionary] = [
		{"start_distance": 20.0, "end_distance": 55.0, "surface_id": "wet_asphalt", "grip_multiplier": 0.72},
		{"start_distance": 140.0, "end_distance": 175.0, "surface_id": "gravel", "grip_multiplier": 0.48}
	]
	var result: Dictionary = Planner.build(definition, zones)
	_assert(result["valid"], "Valid surface zones must produce spans.")
	if result["valid"]:
		var covered_length := 0.0
		var wet_length := 0.0
		var gravel_length := 0.0
		for span in result["spans"]:
			var length: float = span["end_distance"] - span["start_distance"]
			covered_length += length
			if span["surface_id"] == "wet_asphalt":
				wet_length += length
				_assert(is_equal_approx(span["grip_multiplier"], 0.72), "Wet surface grip must be preserved.")
			elif span["surface_id"] == "gravel":
				gravel_length += length
				_assert(is_equal_approx(span["grip_multiplier"], 0.48), "Gravel grip must be preserved.")
			else:
				_assert(span["surface_id"] == "asphalt", "Unzoned route spans must default to asphalt.")
			_assert(span["start_t"] >= 0.0 and span["end_t"] <= 1.0 and span["end_t"] > span["start_t"], "Every span must remain inside its source segment.")
		_assert(is_equal_approx(covered_length, total_length), "Surface spans must cover the full closed route without gaps.")
		_assert(is_equal_approx(wet_length, 35.0), "Wet zone length must be exact.")
		_assert(is_equal_approx(gravel_length, 35.0), "Gravel zone length must be exact.")
		var reordered: Array[Dictionary] = [zones[1], zones[0]]
		var repeat: Dictionary = Planner.build(definition, reordered)
		_assert(result["surface_fingerprint"] == repeat["surface_fingerprint"], "Zone ordering must not change the stable fingerprint.")
	_assert(not Planner.build(definition, [{"start_distance": 10.0, "end_distance": 40.0, "surface_id": "wet", "grip_multiplier": 0.7}, {"start_distance": 30.0, "end_distance": 50.0, "surface_id": "gravel", "grip_multiplier": 0.5}])["valid"], "Overlapping zones must be rejected.")
	_assert(not Planner.build(definition, [{"start_distance": 0.0, "end_distance": total_length + 1.0, "surface_id": "wet", "grip_multiplier": 0.7}])["valid"], "Out-of-route zones must be rejected.")
	_assert(not Planner.build(definition, [{"start_distance": 0.0, "end_distance": 10.0, "surface_id": "", "grip_multiplier": 0.7}])["valid"], "Empty surface IDs must be rejected.")
	_assert(not Planner.build(definition, [{"start_distance": 0.0, "end_distance": 10.0, "surface_id": "wet", "grip_multiplier": 2.5}])["valid"], "Out-of-range grip must be rejected.")
	_assert(not Planner.build(definition, [{"start_distance": NAN, "end_distance": 10.0, "surface_id": "wet", "grip_multiplier": 0.7}])["valid"], "Non-finite zone distances must be rejected.")
	_assert(not Planner.build(definition, [{"start_distance": 0.0, "end_distance": 10.0, "surface_id": "wet", "grip_multiplier": NAN}])["valid"], "Non-finite grip values must be rejected.")
	if _failed:
		quit(1)
		return
	print("ASTRION track surface zone planner regression checks passed")
	quit(0)

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("TrackSurfaceZonePlanner regression failed: " + message)
