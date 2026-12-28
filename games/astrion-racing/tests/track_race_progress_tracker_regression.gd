extends SceneTree

const Definition = preload("res://scripts/track/track_definition.gd")
const Runtime = preload("res://scripts/track/track_route_runtime.gd")
const Progress = preload("res://scripts/race/track_race_progress_tracker.gd")
const COUNT := 32

func _initialize() -> void:
	_run_regressions()

func _run_regressions() -> void:
	var points: Array[Vector3] = []
	for index in range(COUNT):
		var angle := TAU * float(index) / float(COUNT)
		points.append(Vector3(100.0 * cos(angle), 0.0, 100.0 * sin(angle)))
	var definition := {"version": Definition.CURRENT_VERSION, "road_width": 16.0, "centerline": points, "checkpoints": [0, 8, 16, 24], "sectors": [8, 16, 24]}
	var route: Dictionary = Runtime.build(definition, 1)
	_assert(route["valid"], "Valid route must build for progress tracking.")
	if route["valid"]:
		var total := float(route["total_length"])
		var state: Dictionary = Progress.initialize(route, total - 5.0)
		_assert(state["valid"], "Progress state must initialize near the finish seam.")
		var finish_crossing: Dictionary = Progress.advance(state, route, 5.0, 20.0)
		_assert(finish_crossing["valid"], "A short forward movement across the finish seam must be accepted.")
		if finish_crossing["valid"]:
			_assert(finish_crossing["lap_completed"] and finish_crossing["state"]["lap"] == 1, "Crossing the finish seam must complete exactly one lap.")
			_assert(finish_crossing["distance_delta"] > 9.0 and finish_crossing["distance_delta"] < 11.0, "Seam crossing must accumulate only the travelled distance.")
			_assert(finish_crossing["checkpoint_events"].size() == 1, "Checkpoint zero must trigger once when crossing the finish seam.")
			state = finish_crossing["state"]
		var checkpoint_distance: float = float(route["cumulative_distances"][8])
		var checkpoint_result: Dictionary = Progress.advance(state, route, checkpoint_distance, 200.0)
		_assert(checkpoint_result["valid"], "Forward progress to the next checkpoint must be accepted.")
		if checkpoint_result["valid"]:
			_assert(checkpoint_result["checkpoint_events"].size() == 1 and checkpoint_result["checkpoint_events"][0]["marker_index"] == 8, "The next checkpoint event must be emitted in route order.")
			_assert(checkpoint_result["sector_events"].size() == 1 and checkpoint_result["sector_events"][0]["marker_index"] == 8, "Sector markers must emit independently from checkpoints.")
			state = checkpoint_result["state"]
		var duplicate_result: Dictionary = Progress.advance(state, route, checkpoint_distance, 10.0)
		_assert(duplicate_result["valid"] and duplicate_result["checkpoint_events"].is_empty(), "A stationary update must not duplicate marker events.")
		var teleport_result: Dictionary = Progress.advance(state, route, total * 0.75, 20.0)
		_assert(not teleport_result["valid"], "A discontinuous position jump must be rejected without mutating progress.")
		var wrong_route := route.duplicate(true)
		wrong_route["route_fingerprint"] = "different-route"
		_assert(not Progress.advance(state, wrong_route, checkpoint_distance, 20.0)["valid"], "Progress state must not be reused with another route.")
		_assert(not Progress.advance(state, route, checkpoint_distance, total)["valid"], "A maximum step at least as long as the lap must be rejected.")
	if _failed:
		quit(1)
		return
	print("ASTRION distance-domain race progress regression checks passed")
	quit(0)

var _failed := false
func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("TrackRaceProgressTracker regression failed: " + message)
