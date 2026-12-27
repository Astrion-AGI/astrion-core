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

func set_race_state(player_angle: float, opponent_angles: Array[float]) -> void:
	player_progress = fposmod(player_angle, TAU)
	rival_progress = opponent_angles.duplicate()
	queue_redraw()

func _track_point(progress: float, center: Vector2, radius: Vector2) -> Vector2:
	return center + Vector2(sin(progress) * radius.x, -cos(progress) * radius.y)

func _draw() -> void:
	var center := size * 0.5 + Vector2(0.0, 3.0)
	var radius := Vector2(maxf(size.x * 0.34, 1.0), maxf(size.y * 0.32, 1.0))
	var outer := PackedVector2Array()
	var inner := PackedVector2Array()
	for sample in range(TRACK_SAMPLES + 1):
		var angle := TAU * float(sample) / float(TRACK_SAMPLES)
		outer.append(_track_point(angle, center, radius + Vector2(7.0, 7.0)))
		inner.append(_track_point(angle, center, radius - Vector2(7.0, 7.0)))
	draw_polyline(outer, Color(0.07, 0.12, 0.2, 0.95), 13.0, true)
	draw_polyline(inner, Color(0.07, 0.12, 0.2, 0.95), 13.0, true)
	draw_polyline(outer, TRACK_COLOR, 1.2, true)
	draw_polyline(inner, TRACK_COLOR, 1.2, true)
	# Start/finish marker at the top of the circuit.
	var start_point := _track_point(0.0, center, radius)
	draw_line(start_point + Vector2(-5.0, 0.0), start_point + Vector2(5.0, 0.0), Color(0.95, 0.96, 1.0), 2.0, true)
	for index in range(rival_progress.size()):
		var rival_point := _track_point(rival_progress[index], center, radius)
		var rival_color := RIVAL_COLORS[index % RIVAL_COLORS.size()]
		draw_circle(rival_point, 4.0, Color(0.015, 0.025, 0.045, 0.95))
		draw_circle(rival_point, 2.8, rival_color)
	var player_point := _track_point(player_progress, center, radius)
	var tangent := Vector2(cos(player_progress) * radius.x, sin(player_progress) * radius.y).normalized()
	var normal := Vector2(-tangent.y, tangent.x)
	var marker := PackedVector2Array([
		player_point + tangent * 7.0,
		player_point - tangent * 4.5 + normal * 4.0,
		player_point - tangent * 4.5 - normal * 4.0
	])
	draw_colored_polygon(marker, PLAYER_COLOR)
	draw_polyline(PackedVector2Array([marker[0], marker[1], marker[2], marker[0]]), Color.WHITE, 1.0, true)
