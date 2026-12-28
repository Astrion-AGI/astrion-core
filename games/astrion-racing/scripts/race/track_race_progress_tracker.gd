extends RefCounted
class_name TrackRaceProgressTracker

## Deterministic distance-domain checkpoint, sector and lap event tracker.
static func initialize(route: Dictionary, start_distance: float = 0.0) -> Dictionary:
	if not route.get("valid", false):
		return {"valid": false, "errors": ["route must be valid"]}
	var total_length := float(route.get("total_length", 0.0))
	if not is_finite(total_length) or total_length <= 0.0 or not is_finite(start_distance):
		return {"valid": false, "errors": ["route length and start distance must be finite"]}
	return {
		"valid": true,
		"last_distance": fposmod(start_distance, total_length),
		"lap": 0,
		"total_distance": 0.0,
		"checkpoint_count": 0,
		"sector_count": 0,
		"route_fingerprint": route.get("route_fingerprint", "")
	}

static func advance(
	state: Dictionary,
	route: Dictionary,
	current_distance: float,
	max_step_distance: float = 80.0
) -> Dictionary:
	if not route.get("valid", false) or not state.get("valid", false):
		return {"valid": false, "errors": ["route and progress state must be valid"]}
	var total_length := float(route.get("total_length", 0.0))
	if not is_finite(total_length) or total_length <= 0.0 or not is_finite(current_distance):
		return {"valid": false, "errors": ["route length and current distance must be finite"]}
	if str(state.get("route_fingerprint", "")) != str(route.get("route_fingerprint", "")):
		return {"valid": false, "errors": ["progress state belongs to a different route"]}
	if not is_finite(max_step_distance) or max_step_distance <= 0.0 or max_step_distance >= total_length:
		return {"valid": false, "errors": ["max_step_distance must be positive and smaller than route length"]}
	var previous := fposmod(float(state.get("last_distance", 0.0)), total_length)
	var current := fposmod(current_distance, total_length)
	var delta := fposmod(current - previous, total_length)
	if delta > max_step_distance:
		return {"valid": false, "errors": ["distance discontinuity exceeds max_step_distance"], "state": state.duplicate(true)}
	var checkpoint_events := _crossed_markers(route, route.get("checkpoints", []), previous, delta, total_length)
	var sector_events := _crossed_markers(route, route.get("sectors", []), previous, delta, total_length)
	var next_state := state.duplicate(true)
	var wrapped := current + 0.0001 < previous and delta > 0.0
	if wrapped:
		next_state["lap"] = int(next_state.get("lap", 0)) + 1
	next_state["last_distance"] = current
	next_state["total_distance"] = float(next_state.get("total_distance", 0.0)) + delta
	next_state["checkpoint_count"] = int(next_state.get("checkpoint_count", 0)) + checkpoint_events.size()
	next_state["sector_count"] = int(next_state.get("sector_count", 0)) + sector_events.size()
	return {
		"valid": true,
		"state": next_state,
		"distance_delta": delta,
		"wrapped": wrapped,
		"lap_completed": wrapped,
		"checkpoint_events": checkpoint_events,
		"sector_events": sector_events
	}

static func _crossed_markers(route: Dictionary, marker_indices: Array, previous: float, delta: float, total_length: float) -> Array[Dictionary]:
	var events: Array[Dictionary] = []
	var cumulative: Array = route["cumulative_distances"]
	for marker_index_value in marker_indices:
		var marker_index := int(marker_index_value)
		if marker_index < 0 or marker_index >= route["sample_count"]:
			continue
		var marker_distance := float(cumulative[marker_index])
		var distance_from_previous := fposmod(marker_distance - previous, total_length)
		if distance_from_previous > 0.0001 and distance_from_previous <= delta + 0.0001:
			events.append({
				"marker_index": marker_index,
				"route_distance": marker_distance,
				"distance_from_previous": distance_from_previous
			})
	events.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return float(a["distance_from_previous"]) < float(b["distance_from_previous"])
	)
	return events
