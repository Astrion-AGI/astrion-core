extends Control

const TRACK_SAMPLES := 96
const TRACK_COLOR := Color(0.22, 0.42, 0.58, 0.92)
const PLAYER_COLOR := Color(0.12, 0.88, 1.0, 1.0)
const RIVAL_COLORS: Array[Color] = [
	Color(1.0, 0.2, 0.16, 1.0),
	Color(1.0, 0.68, 0.12, 1.0),
	Color(0.16, 0.9, 0.48, 1.0)
]

var player_progress := 0.0
var rival_progress: Array[float] = []
var _cached_size := Vector2.ZERO
var _cached_center := Vector2.ZERO
var _cached_radius := Vector2.ZERO
var _cached_outer := PackedVector2Array()
var _cached_inner := PackedVector2Array()
var _cached_centerline := PackedVector2Array()
var _cached_flow_arrows: Array[PackedVector2Array] = []
var _route_centerline := PackedVector2Array()
var _route_bounds_min := Vector2.ZERO
var _route_bounds_max := Vector2.ZERO

func _ready() -> void:
	resized.connect(_rebuild_track_geometry)
	_rebuild_track_geometry()

func set_route_definition(definition: Dictionary) -> void:
	_route_centerline.clear()
	for value in definition.get("centerline", []):
		if value is Vector3:
			_route_centerline.append(Vector2(value.x, value.z))
	if _route_centerline.size() < 8:
		_route_centerline.clear()
	else:
		_route_bounds_min = _route_centerline[0]
		_route_bounds_max = _route_centerline[0]
		for point in _route_centerline:
			_route_bounds_min = Vector2(minf(_route_bounds_min.x, point.x), minf(_route_bounds_min.y, point.y))
			_route_bounds_max = Vector2(maxf(_route_bounds_max.x, point.x), maxf(_route_bounds_max.y, point.y))
	_rebuild_track_geometry()

func _map_route_point(point: Vector2) -> Vector2:
	var span := _route_bounds_max - _route_bounds_min
	var available := Vector2(maxf(size.x - 28.0, 1.0), maxf(size.y - 28.0, 1.0))
	var scale_factor := minf(available.x / maxf(span.x, 1.0), available.y / maxf(span.y, 1.0))
	var center_world := (_route_bounds_min + _route_bounds_max) * 0.5
	return _cached_center + Vector2(point.x - center_world.x, -(point.y - center_world.y)) * scale_factor

func _route_world_point(progress: float) -> Vector2:
	if _route_centerline.is_empty():
		return Vector2.ZERO
	var sample_position := fposmod(progress, 1.0) * float(_route_centerline.size())
	var lower := int(floor(sample_position)) % _route_centerline.size()
	var upper := (lower + 1) % _route_centerline.size()
	return _route_centerline[lower].lerp(_route_centerline[upper], sample_position - floor(sample_position))

func _route_world_tangent(progress: float) -> Vector2:
	var step := 0.5 / float(maxi(_route_centerline.size(), 1))
	return (_route_world_point(progress + step) - _route_world_point(progress - step)).normalized()

func _progress_point(progress_angle: float) -> Vector2:
	if not _route_centerline.is_empty():
		return _map_route_point(_route_world_point(progress_angle / TAU))
	return _track_point(progress_angle, _cached_center, _cached_radius)

func _progress_tangent(progress_angle: float) -> Vector2:
	if not _route_centerline.is_empty():
		var tangent := _route_world_tangent(progress_angle / TAU)
		return Vector2(tangent.x, -tangent.y).normalized()
	return Vector2(cos(progress_angle) * _cached_radius.x, sin(progress_angle) * _cached_radius.y).normalized()

func _rebuild_track_geometry() -> void:
	_cached_size = size
	_cached_center = size * 0.5 + Vector2(0.0, 3.0)
	_cached_radius = Vector2(maxf(size.x * 0.34, 1.0), maxf(size.y * 0.32, 1.0))
	_cached_outer.clear()
	_cached_inner.clear()
	_cached_centerline.clear()
	_cached_flow_arrows.clear()
	if not _route_centerline.is_empty():
		for sample in range(TRACK_SAMPLES + 1):
			var progress := float(sample) / float(TRACK_SAMPLES)
			var center_point := _map_route_point(_route_world_point(progress))
			var tangent := _progress_tangent(progress * TAU)
			var normal := Vector2(-tangent.y, tangent.x)
			_cached_centerline.append(center_point)
			_cached_outer.append(center_point + normal * 4.2)
			_cached_inner.append(center_point - normal * 4.2)
		for arrow_index in range(8):
			var progress := float(arrow_index) / 8.0
			var arrow_center := _map_route_point(_route_world_point(progress))
			var tangent := _progress_tangent(progress * TAU)
			var normal := Vector2(-tangent.y, tangent.x)
			_cached_flow_arrows.append(PackedVector2Array([
				arrow_center + tangent * 4.0,
				arrow_center - tangent * 3.0 + normal * 2.8,
				arrow_center - tangent * 3.0 - normal * 2.8
			]))
		queue_redraw()
		return
	for sample in range(TRACK_SAMPLES + 1):
		var angle := TAU * float(sample) / float(TRACK_SAMPLES)
		_cached_outer.append(_track_point(angle, _cached_center, _cached_radius + Vector2(7.0, 7.0)))
		_cached_inner.append(_track_point(angle, _cached_center, _cached_radius - Vector2(7.0, 7.0)))
		_cached_centerline.append(_track_point(angle, _cached_center, _cached_radius))
	for arrow_index in range(8):
		var angle := TAU * float(arrow_index) / 8.0
		var arrow_center := _track_point(angle, _cached_center, _cached_radius)
		var tangent := Vector2(cos(angle) * _cached_radius.x, sin(angle) * _cached_radius.y).normalized()
		var normal := Vector2(-tangent.y, tangent.x)
		_cached_flow_arrows.append(PackedVector2Array([
			arrow_center + tangent * 4.0,
			arrow_center - tangent * 3.0 + normal * 2.8,
			arrow_center - tangent * 3.0 - normal * 2.8
		]))
	queue_redraw()

func set_race_state(player_angle: float, opponent_angles: Array) -> void:
	player_progress = fposmod(player_angle, TAU)
	# Keep the rival buffer allocated across frames; resize only when the grid size changes.
	if rival_progress.size() != opponent_angles.size():
		rival_progress.resize(opponent_angles.size())
	for index in range(opponent_angles.size()):
		rival_progress[index] = float(opponent_angles[index])
	queue_redraw()

func _track_point(progress: float, center: Vector2, radius: Vector2) -> Vector2:
	return center + Vector2(sin(progress) * radius.x, -cos(progress) * radius.y)

func _draw() -> void:
	if _cached_size != size or _cached_outer.is_empty():
		_rebuild_track_geometry()
	var center := _cached_center
	var radius := _cached_radius
	# Circuit geometry is cached on resize; the 60 Hz draw only updates moving markers.
	draw_polyline(_cached_outer, Color(0.07, 0.12, 0.2, 0.95), 13.0, true)
	draw_polyline(_cached_inner, Color(0.07, 0.12, 0.2, 0.95), 13.0, true)
	draw_polyline(_cached_outer, TRACK_COLOR, 1.2, true)
	draw_polyline(_cached_inner, TRACK_COLOR, 1.2, true)
	draw_polyline(_cached_centerline, Color(0.48, 0.67, 0.78, 0.34), 0.8, true)
	for arrow in _cached_flow_arrows:
		draw_line(arrow[1], arrow[0], Color(0.42, 0.7, 0.83, 0.72), 1.4, true)
		draw_line(arrow[0], arrow[2], Color(0.42, 0.7, 0.83, 0.72), 1.4, true)
	var start_point := _progress_point(0.0)
	draw_line(start_point + Vector2(-5.0, 0.0), start_point + Vector2(5.0, 0.0), Color(0.95, 0.96, 1.0), 2.0, true)
	for index in range(rival_progress.size()):
		var rival_point := _progress_point(rival_progress[index])
		var rival_color := RIVAL_COLORS[index % RIVAL_COLORS.size()]
		draw_circle(rival_point, 4.0, Color(0.015, 0.025, 0.045, 0.95))
		draw_circle(rival_point, 2.8, rival_color)
	var player_point := _progress_point(player_progress)
	var tangent := _progress_tangent(player_progress)
	var normal := Vector2(-tangent.y, tangent.x)
	var marker := PackedVector2Array([
		player_point + tangent * 7.0,
		player_point - tangent * 4.5 + normal * 4.0,
		player_point - tangent * 4.5 - normal * 4.0
	])
	draw_colored_polygon(marker, PLAYER_COLOR)
	draw_polyline(PackedVector2Array([marker[0], marker[1], marker[2], marker[0]]), Color.WHITE, 1.0, true)
