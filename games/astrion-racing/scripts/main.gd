extends Node3D

## Procedural oval circuit with a placeholder car, chase camera and touch HUD.
## Replace primitive geometry with original art assets in later milestones.

const ROAD_WIDTH := 18.0
const TRACK_RADIUS_X := 112.0
const TRACK_RADIUS_Z := 158.0
const TRACK_SEGMENTS := 128
const ACCELERATION := 6.0 # m/s^2: progressive arcade acceleration
const MAX_SPEED := 75.0 # 270 km/h provisional cap
const RACE_LAPS := 3
const BRAKE_POWER := 28.0 # m/s^2; braking stops instead of reversing
const COAST_DECELERATION := 6.0
const STEERING_RATE := 2.0
const TAU := PI * 2.0
const BicycleDynamics = preload("res://scripts/lab/bicycle_dynamics.gd")
const PHYSICS_STEP := 1.0 / 60.0

var speed := 0.0
var steering := 0.0
var track_angle := 0.0
var lateral_offset := 0.0
var physics_parameters: Dictionary = BicycleDynamics.default_parameters()
var physics_state: Dictionary = BicycleDynamics.default_state()
var physics_accumulator := 0.0
var lateral_velocity := 0.0
var nitro_charge := 100.0
var damage := 0.0
var collision_cooldown := 0.0
var car: Node3D
var camera: Camera3D
var speed_label: Label
var lap_label: Label
var race_elapsed := 0.0
var lap_started_at := 0.0
var completed_laps := 0
var best_lap_time := -1.0
var world_environment: Environment
var sun: DirectionalLight3D
var pause_button: Button
var difficulty_button: Button
var difficulty_level := 1
var paused := false
var touch_accelerate := false
var touch_brake := false
var touch_left := false
var touch_right := false
var touch_drift := false
var touch_nitro := false
var opponent_cars: Array[Node3D] = []
var opponent_angles: Array[float] = []
var opponent_speeds: Array[float] = [48.0, 52.0, 56.0]
const AI_SPEED_PRESETS: Array[Array] = [[40.0, 44.0, 48.0], [48.0, 52.0, 56.0], [54.0, 58.0, 62.0]]
var opponent_offsets: Array[float] = [-3.4, 0.0, 3.4]
var race_position_label: Label
var nitro_label: Label
var damage_label: Label
var nitro_flames: Array[MeshInstance3D] = []
var player_wheel_meshes: Array[MeshInstance3D] = []
var player_front_wheel_pivots: Array[Node3D] = []
var spectral_wheel_pivots: Array[Node3D] = []
var spectral_front_wheel_pivots: Array[Node3D] = []
var spectral_model_root: Node3D
var spectral_animation_player: AnimationPlayer
var spectral_asset_loaded := false
var opponent_wheel_meshes: Array[Array] = []
var race_finished := false
var finish_panel: PanelContainer
var finish_label: Label
var _box_material_cache: Dictionary = {}

static func resolve_steering_input(left_action: float, right_action: float, left_touch: bool, right_touch: bool) -> float:
	# Positive steering means left. The oval's side vector points to the driver's left.
	var input_value := left_action - right_action
	input_value += (1.0 if left_touch else 0.0) - (1.0 if right_touch else 0.0)
	return clampf(input_value, -1.0, 1.0)

static func calculate_speed(current_speed: float, throttle: float, brake_input: float, delta: float) -> float:
	# Brake takes priority if both pedals are held.
	if brake_input > 0.0:
		return move_toward(current_speed, 0.0, BRAKE_POWER * brake_input * delta)
	if throttle > 0.0:
		return minf(current_speed + ACCELERATION * throttle * delta, MAX_SPEED)
	return move_toward(current_speed, 0.0, COAST_DECELERATION * delta)

func _ready() -> void:
	physics_parameters["max_speed"] = MAX_SPEED
	physics_state = BicycleDynamics.default_state()
	physics_state["position"] = Vector2(0.0, -TRACK_RADIUS_Z)
	physics_state["heading"] = PI * 0.5
	_build_world()
	_build_track()
	_build_scenery()
	_build_distant_landscape()
	_build_start_arch()
	_build_car()
	_build_opponents()
	_build_hud()
	_update_car_pose(0.0)
	_build_camera()
	_apply_quality(_resolve_auto_quality())

func _build_camera() -> void:
	# The main scene is procedural, so it must create its own active camera.
	# Parent it to the player car so the chase view follows the circuit automatically.
	camera = Camera3D.new()
	camera.name = "PlayerChaseCamera"
	# Tighter, lower chase framing gives the hero GT real screen presence while
	# retaining enough road ahead for steering and mobile race readability.
	camera.position = Vector3(1.45, 3.65, 7.9)
	camera.fov = 56.0
	camera.near = 0.08
	camera.far = 720.0
	car.add_child(camera)
	camera.look_at(car.global_position + Vector3(0.0, 0.72, -1.55), Vector3.UP)
	camera.current = true

func _build_world() -> void:
	var world := WorldEnvironment.new()
	world_environment = Environment.new()
	world_environment.background_mode = Environment.BG_SKY
	world_environment.sky = Sky.new()
	var sky_material := ProceduralSkyMaterial.new()
	sky_material.sky_top_color = Color(0.12, 0.25, 0.46)
	sky_material.sky_horizon_color = Color(0.68, 0.78, 0.86)
	sky_material.ground_bottom_color = Color(0.075, 0.11, 0.12)
	sky_material.ground_horizon_color = Color(0.28, 0.34, 0.32)
	sky_material.sun_angle_max = 24.0
	sky_material.sun_curve = 0.18
	world_environment.sky.sky_material = sky_material
	world_environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	world_environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	world_environment.ambient_light_color = Color(0.55, 0.64, 0.78)
	world_environment.ambient_light_energy = 0.72
	world.environment = world_environment
	add_child(world)

	sun = DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-48.0, -28.0, 0.0)
	sun.light_energy = 1.25
	sun.light_color = Color(1.0, 0.94, 0.84)
	sun.shadow_enabled = true
	add_child(sun)

func _build_track() -> void:
	var ground := MeshInstance3D.new()
	var ground_mesh := PlaneMesh.new()
	ground_mesh.size = Vector2(600.0, 600.0)
	ground.mesh = ground_mesh
	ground.position.y = -0.45
	ground.material_override = _material(Color(0.075, 0.22, 0.12), 0.95)
	add_child(ground)

	var road := MeshInstance3D.new()
	road.mesh = _make_oval_road_mesh()
	road.material_override = _material(Color(0.12, 0.13, 0.15), 0.9)
	add_child(road)

	# Alternating racing kerbs make the track edges readable from the chase camera.
	var kerb_red := MeshInstance3D.new()
	kerb_red.name = "TrackKerbRed"
	kerb_red.mesh = _make_kerb_mesh(0)
	var kerb_red_material := _material(Color(0.82, 0.045, 0.055), 0.78)
	kerb_red_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	kerb_red.material_override = kerb_red_material
	add_child(kerb_red)

	var kerb_white := MeshInstance3D.new()
	kerb_white.name = "TrackKerbWhite"
	kerb_white.mesh = _make_kerb_mesh(1)
	var kerb_white_material := _material(Color(0.92, 0.91, 0.84), 0.78)
	kerb_white_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	kerb_white.material_override = kerb_white_material
	add_child(kerb_white)

	var barriers := MeshInstance3D.new()
	barriers.mesh = _make_barrier_mesh()
	var barrier_material := _material(Color(0.78, 0.8, 0.84), 0.55)
	barrier_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	barriers.material_override = barrier_material
	add_child(barriers)

	var markings := MeshInstance3D.new()
	markings.mesh = _make_center_markings_mesh()
	markings.material_override = _material(Color(0.92, 0.91, 0.82), 0.65)
	add_child(markings)

	var finish_line := MeshInstance3D.new()
	finish_line.mesh = _make_finish_line_mesh()
	finish_line.material_override = _material(Color(0.96, 0.96, 0.9), 0.5)
	add_child(finish_line)

func _make_oval_road_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	for index in range(TRACK_SEGMENTS):
		var angle := TAU * float(index) / float(TRACK_SEGMENTS)
		var next_angle := TAU * float(index + 1) / float(TRACK_SEGMENTS)
		var center := _oval_point(angle)
		var next_center := _oval_point(next_angle)
		var side := _oval_side(angle)
		var next_side := _oval_side(next_angle)
		vertices.append(center + side * ROAD_WIDTH * 0.5 + Vector3.UP * 0.02)
		vertices.append(center - side * ROAD_WIDTH * 0.5 + Vector3.UP * 0.02)
		vertices.append(next_center + next_side * ROAD_WIDTH * 0.5 + Vector3.UP * 0.02)
		vertices.append(next_center - next_side * ROAD_WIDTH * 0.5 + Vector3.UP * 0.02)
		for unused in range(4):
			normals.append(Vector3.UP)
		var base := index * 4
		indices.append_array(PackedInt32Array([base, base + 1, base + 2, base + 1, base + 3, base + 2]))
	return _array_mesh(vertices, normals, indices)

func _make_kerb_mesh(color_index: int) -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	# Subdivide each track segment into four curb blocks for a realistic racing pattern.
	var stripe_count := TRACK_SEGMENTS * 4
	for stripe_index in range(stripe_count):
		if stripe_index % 2 != color_index:
			continue
		var angle_a := TAU * float(stripe_index) / float(stripe_count)
		var angle_b := TAU * float(stripe_index + 1) / float(stripe_count)
		for side_sign in [-1.0, 1.0]:
			var side_a: Vector3 = _oval_side(angle_a) * side_sign
			var side_b: Vector3 = _oval_side(angle_b) * side_sign
			var inner_a: Vector3 = _oval_point(angle_a) + side_a * (ROAD_WIDTH * 0.5 - 0.05) + Vector3.UP * 0.075
			var outer_a: Vector3 = _oval_point(angle_a) + side_a * (ROAD_WIDTH * 0.5 + 1.05) + Vector3.UP * 0.075
			var inner_b: Vector3 = _oval_point(angle_b) + side_b * (ROAD_WIDTH * 0.5 - 0.05) + Vector3.UP * 0.075
			var outer_b: Vector3 = _oval_point(angle_b) + side_b * (ROAD_WIDTH * 0.5 + 1.05) + Vector3.UP * 0.075
			var base := vertices.size()
			vertices.append_array(PackedVector3Array([inner_a, outer_a, inner_b, outer_b]))
			for unused in range(4):
				normals.append(Vector3.UP)
			indices.append_array(PackedInt32Array([base, base + 1, base + 2, base + 1, base + 3, base + 2]))
	return _array_mesh(vertices, normals, indices)

func _make_barrier_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	for side_sign in [-1.0, 1.0]:
		for index in range(TRACK_SEGMENTS):
			var angle := TAU * float(index) / float(TRACK_SEGMENTS)
			var next_angle := TAU * float(index + 1) / float(TRACK_SEGMENTS)
			var edge_a: Vector3 = _oval_point(angle) + _oval_side(angle) * side_sign * ROAD_WIDTH * 0.5
			var edge_b: Vector3 = _oval_point(next_angle) + _oval_side(next_angle) * side_sign * ROAD_WIDTH * 0.5
			var inward: Vector3 = -_oval_side(angle) * side_sign
			var base := vertices.size()
			vertices.append(edge_a + Vector3.UP * 0.03)
			vertices.append(edge_b + Vector3.UP * 0.03)
			vertices.append(edge_a + Vector3.UP * 1.0)
			vertices.append(edge_b + Vector3.UP * 1.0)
			for unused in range(4):
				normals.append(inward)
			indices.append_array(PackedInt32Array([base, base + 1, base + 2, base + 1, base + 3, base + 2]))
	return _array_mesh(vertices, normals, indices)

func _make_center_markings_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()
	for index in range(0, TRACK_SEGMENTS, 4):
		var angle_a := TAU * (float(index) + 0.25) / float(TRACK_SEGMENTS)
		var angle_b := TAU * (float(index) + 1.8) / float(TRACK_SEGMENTS)
		var center_a := _oval_point(angle_a) + Vector3.UP * 0.055
		var center_b := _oval_point(angle_b) + Vector3.UP * 0.055
		var side_a := _oval_side(angle_a) * 0.12
		var side_b := _oval_side(angle_b) * 0.12
		var base := vertices.size()
		vertices.append(center_a + side_a)
		vertices.append(center_a - side_a)
		vertices.append(center_b + side_b)
		vertices.append(center_b - side_b)
		for unused in range(4):
			normals.append(Vector3.UP)
		indices.append_array(PackedInt32Array([base, base + 1, base + 2, base + 1, base + 3, base + 2]))
	return _array_mesh(vertices, normals, indices)

func _make_finish_line_mesh() -> ArrayMesh:
	var angle := -PI * 0.5
	var center := _oval_point(angle) + Vector3.UP * 0.05
	var side := _oval_side(angle) * ROAD_WIDTH * 0.5
	var tangent := _oval_tangent(angle) * 0.9
	var vertices := PackedVector3Array([
		center + side + tangent,
		center - side + tangent,
		center + side - tangent,
		center - side - tangent
	])
	var normals := PackedVector3Array([Vector3.UP, Vector3.UP, Vector3.UP, Vector3.UP])
	var indices := PackedInt32Array([0, 2, 1, 1, 2, 3])
	return _array_mesh(vertices, normals, indices)

func _array_mesh(vertices: PackedVector3Array, normals: PackedVector3Array, indices: PackedInt32Array) -> ArrayMesh:
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_INDEX] = indices
	var result := ArrayMesh.new()
	result.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return result

func _oval_point(angle: float) -> Vector3:
	return Vector3(TRACK_RADIUS_X * cos(angle), 0.0, TRACK_RADIUS_Z * sin(angle))

func _oval_tangent(angle: float) -> Vector3:
	return Vector3(-TRACK_RADIUS_X * sin(angle), 0.0, TRACK_RADIUS_Z * cos(angle)).normalized()

func _oval_side(angle: float) -> Vector3:
	var tangent := _oval_tangent(angle)
	# Positive lateral offset and positive steering both mean the driver's left.
	return Vector3(-tangent.z, 0.0, tangent.x)

func _build_scenery() -> void:
	# Instanced low-poly trees keep scenery draw calls low on mobile.
	var trunk_mesh := CylinderMesh.new()
	trunk_mesh.top_radius = 0.24
	trunk_mesh.bottom_radius = 0.42
	trunk_mesh.height = 4.0
	trunk_mesh.radial_segments = 6

	var crown_mesh := SphereMesh.new()
	crown_mesh.radius = 2.1
	crown_mesh.height = 4.2
	crown_mesh.radial_segments = 8
	crown_mesh.rings = 4

	var tree_count := TRACK_SEGMENTS
	var trunks := MultiMesh.new()
	trunks.transform_format = MultiMesh.TRANSFORM_3D
	trunks.mesh = trunk_mesh
	trunks.instance_count = tree_count

	var crowns := MultiMesh.new()
	crowns.transform_format = MultiMesh.TRANSFORM_3D
	crowns.mesh = crown_mesh
	# Configure optional instance channels before allocating the instance buffer.
	crowns.use_colors = true
	crowns.instance_count = tree_count
	var foliage_tones: Array[Color] = [
		Color(0.055, 0.25, 0.105),
		Color(0.075, 0.31, 0.13),
		Color(0.105, 0.34, 0.15),
		Color(0.065, 0.285, 0.17)
	]

	var instance_index := 0
	for index in range(0, TRACK_SEGMENTS, 2):
		var angle := TAU * float(index) / float(TRACK_SEGMENTS)
		for side_sign in [-1.0, 1.0]:
			var tree_position: Vector3 = _oval_point(angle) + _oval_side(angle) * side_sign * (ROAD_WIDTH * 0.5 + 22.0)
			var scale_factor := 1.0 + float((index + instance_index) % 3) * 0.08
			var trunk_transform := Transform3D(Basis().scaled(Vector3(scale_factor, scale_factor, scale_factor)), tree_position + Vector3.UP * 2.0)
			var crown_transform := Transform3D(Basis().scaled(Vector3(scale_factor, scale_factor, scale_factor)), tree_position + Vector3.UP * 5.0)
			trunks.set_instance_transform(instance_index, trunk_transform)
			crowns.set_instance_transform(instance_index, crown_transform)
			crowns.set_instance_color(instance_index, foliage_tones[(index + instance_index) % foliage_tones.size()])
			instance_index += 1

	var trunk_instance := MultiMeshInstance3D.new()
	trunk_instance.name = "TreeTrunks"
	trunk_instance.multimesh = trunks
	trunk_instance.material_override = _material(Color(0.22, 0.12, 0.07), 0.95)
	add_child(trunk_instance)

	var crown_instance := MultiMeshInstance3D.new()
	crown_instance.name = "TreeCanopies"
	crown_instance.multimesh = crowns
	var foliage_material := _material(Color.WHITE, 0.92)
	foliage_material.vertex_color_use_as_albedo = true
	crown_instance.material_override = foliage_material
	add_child(crown_instance)

func _build_distant_landscape() -> void:
	# Layered low-poly mountains give the circuit a real horizon instead of an empty green plane.
	var mountain_mesh := CylinderMesh.new()
	mountain_mesh.top_radius = 0.0
	mountain_mesh.bottom_radius = 28.0
	mountain_mesh.height = 48.0
	mountain_mesh.radial_segments = 7
	mountain_mesh.rings = 1
	var mountain_instances := MultiMesh.new()
	mountain_instances.transform_format = MultiMesh.TRANSFORM_3D
	mountain_instances.use_colors = true
	mountain_instances.mesh = mountain_mesh
	mountain_instances.instance_count = 24
	var mountain_colors: Array[Color] = [
		Color(0.19, 0.25, 0.31), Color(0.23, 0.29, 0.34),
		Color(0.27, 0.32, 0.36), Color(0.16, 0.22, 0.29)
	]
	for index in range(24):
		var angle := TAU * float(index) / 24.0
		var height_scale := 0.72 + float((index * 7) % 9) * 0.075
		var width_scale := 0.78 + float((index * 5) % 6) * 0.09
		var mountain_position := Vector3(cos(angle) * 258.0, 23.0 * height_scale - 0.5, sin(angle) * 258.0)
		var mountain_basis := Basis().scaled(Vector3(width_scale, height_scale, width_scale))
		mountain_instances.set_instance_transform(index, Transform3D(mountain_basis, mountain_position))
		mountain_instances.set_instance_color(index, mountain_colors[index % mountain_colors.size()])
	var mountains := MultiMeshInstance3D.new()
	mountains.name = "DistantMountainRing"
	mountains.multimesh = mountain_instances
	var mountain_material := _material(Color.WHITE, 1.0)
	mountain_material.vertex_color_use_as_albedo = true
	mountains.material_override = mountain_material
	add_child(mountains)

	# Slim paired circuit light poles add scale and recognizable race-venue detail.
	var pole_mesh := CylinderMesh.new()
	pole_mesh.top_radius = 0.09
	pole_mesh.bottom_radius = 0.16
	pole_mesh.height = 12.0
	pole_mesh.radial_segments = 6
	var pole_instances := MultiMesh.new()
	pole_instances.transform_format = MultiMesh.TRANSFORM_3D
	pole_instances.mesh = pole_mesh
	pole_instances.instance_count = 16
	var fixture_mesh := BoxMesh.new()
	fixture_mesh.size = Vector3(1.8, 0.28, 0.62)
	var fixture_instances := MultiMesh.new()
	fixture_instances.transform_format = MultiMesh.TRANSFORM_3D
	fixture_instances.mesh = fixture_mesh
	fixture_instances.instance_count = 16
	for index in range(8):
		var angle := TAU * float(index) / 8.0
		for side_index in range(2):
			var instance_index := index * 2 + side_index
			var side_sign := -1.0 if side_index == 0 else 1.0
			var pole_position := _oval_point(angle) + _oval_side(angle) * side_sign * (ROAD_WIDTH * 0.5 + 13.0)
			pole_instances.set_instance_transform(instance_index, Transform3D(Basis(), pole_position + Vector3.UP * 6.0))
			fixture_instances.set_instance_transform(instance_index, Transform3D(Basis(), pole_position + Vector3.UP * 12.0))
	var poles := MultiMeshInstance3D.new()
	poles.name = "CircuitLightPoles"
	poles.multimesh = pole_instances
	poles.material_override = _material(Color(0.24, 0.29, 0.34), 0.48)
	add_child(poles)
	var fixtures := MultiMeshInstance3D.new()
	fixtures.name = "CircuitLightFixtures"
	fixtures.multimesh = fixture_instances
	var fixture_material := _material(Color(0.7, 0.82, 1.0), 0.28)
	fixture_material.emission_enabled = true
	fixture_material.emission = Color(0.32, 0.48, 0.72)
	fixture_material.emission_energy_multiplier = 0.7
	fixtures.material_override = fixture_material
	add_child(fixtures)

func _build_start_arch() -> void:
	var arch := Node3D.new()
	arch.name = "ASTRIONStartFinishArch"
	arch.position = Vector3(0.0, 0.0, -TRACK_RADIUS_Z)
	add_child(arch)
	var pillar_material := _material(Color(0.025, 0.045, 0.075), 0.32)
	pillar_material.metallic = 0.55
	var accent_material := _material(Color(0.04, 0.55, 0.95), 0.24)
	accent_material.metallic = 0.35
	accent_material.emission_enabled = true
	accent_material.emission = Color(0.02, 0.22, 0.8)
	accent_material.emission_energy_multiplier = 1.4
	for x in [-11.0, 11.0]:
		var pillar := MeshInstance3D.new()
		var pillar_mesh := BoxMesh.new()
		pillar_mesh.size = Vector3(1.0, 8.0, 0.9)
		pillar.mesh = pillar_mesh
		pillar.position = Vector3(0.0, 4.0, x)
		pillar.material_override = pillar_material
		arch.add_child(pillar)
		var accent := MeshInstance3D.new()
		var accent_mesh := BoxMesh.new()
		accent_mesh.size = Vector3(1.08, 7.4, 0.12)
		accent.mesh = accent_mesh
		accent.position = Vector3(0.0, 4.0, x - signf(x) * 0.48)
		accent.material_override = accent_material
		arch.add_child(accent)
	var beam := MeshInstance3D.new()
	var beam_mesh := BoxMesh.new()
	beam_mesh.size = Vector3(1.2, 1.0, 23.0)
	beam.mesh = beam_mesh
	beam.position = Vector3(0.0, 8.0, 0.0)
	beam.material_override = pillar_material
	arch.add_child(beam)
	var sign := MeshInstance3D.new()
	var sign_mesh := BoxMesh.new()
	sign_mesh.size = Vector3(0.12, 0.58, 11.0)
	sign.mesh = sign_mesh
	sign.position = Vector3(-0.68, 8.0, 0.0)
	sign.material_override = accent_material
	arch.add_child(sign)

func _add_sculpted_gt_body(parent: Node3D) -> MeshInstance3D:
	# Continuous multi-station body loft: a low nose, wide shoulders, pinched waist
	# and muscular rear haunches. The 10-point section keeps the silhouette smooth
	# without a high polygon cost on mobile.
	var stations: Array[Dictionary] = [
		{"z": -2.38, "w": 0.52, "bottom": 0.02, "shoulder": 0.22, "top": 0.43},
		{"z": -2.12, "w": 0.78, "bottom": -0.04, "shoulder": 0.31, "top": 0.49},
		{"z": -1.62, "w": 0.94, "bottom": -0.10, "shoulder": 0.38, "top": 0.53},
		{"z": -0.92, "w": 1.00, "bottom": -0.13, "shoulder": 0.40, "top": 0.54},
		{"z": -0.20, "w": 1.01, "bottom": -0.14, "shoulder": 0.42, "top": 0.57},
		{"z": 0.72, "w": 1.04, "bottom": -0.13, "shoulder": 0.43, "top": 0.59},
		{"z": 1.48, "w": 1.06, "bottom": -0.09, "shoulder": 0.40, "top": 0.55},
		{"z": 2.02, "w": 0.91, "bottom": -0.02, "shoulder": 0.34, "top": 0.49},
		{"z": 2.34, "w": 0.62, "bottom": 0.04, "shoulder": 0.25, "top": 0.43}
	]
	var section_points := 10
	# Interpolate extra longitudinal stations, then share indexed vertices so
	# generated normals are smooth across the shell instead of flat per triangle.
	var loft_stations: Array[Dictionary] = []
	for station_index in range(stations.size() - 1):
		var station_a: Dictionary = stations[station_index]
		var station_b: Dictionary = stations[station_index + 1]
		for subdivision in range(3):
			var blend := float(subdivision) / 3.0
			loft_stations.append({
				"z": lerpf(float(station_a["z"]), float(station_b["z"]), blend),
				"w": lerpf(float(station_a["w"]), float(station_b["w"]), blend),
				"bottom": lerpf(float(station_a["bottom"]), float(station_b["bottom"]), blend),
				"shoulder": lerpf(float(station_a["shoulder"]), float(station_b["shoulder"]), blend),
				"top": lerpf(float(station_a["top"]), float(station_b["top"]), blend)
			})
	loft_stations.append(stations[stations.size() - 1])

	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	for station in loft_stations:
		for point in _gt_body_ring(station):
			surface.add_vertex(point)
	for station_index in range(loft_stations.size() - 1):
		for point_index in range(section_points):
			var next_index := (point_index + 1) % section_points
			var a0 := station_index * section_points + point_index
			var a1 := station_index * section_points + next_index
			var b0 := (station_index + 1) * section_points + point_index
			var b1 := (station_index + 1) * section_points + next_index
			surface.add_index(a0)
			surface.add_index(a1)
			surface.add_index(b1)
			surface.add_index(a0)
			surface.add_index(b1)
			surface.add_index(b0)
	surface.generate_normals()
	var body_mesh := MeshInstance3D.new()
	body_mesh.name = "ASTRION_GT_ContinuousSculptedBody"
	body_mesh.mesh = surface.commit()
	var paint := _material(Color(0.025, 0.19, 0.62), 0.2)
	paint.metallic = 0.72
	paint.clearcoat_enabled = true
	paint.clearcoat = 1.0
	paint.clearcoat_roughness = 0.12
	paint.metallic_specular = 0.9
	body_mesh.material_override = paint
	parent.add_child(body_mesh)
	return body_mesh

func _gt_body_ring(station: Dictionary) -> Array[Vector3]:
	var width: float = station["w"]
	var bottom: float = station["bottom"]
	var shoulder: float = station["shoulder"]
	var top: float = station["top"]
	var z: float = station["z"]
	var points: Array[Vector3] = [
		Vector3(-width * 0.66, bottom, z),
		Vector3(-width, bottom + 0.10, z),
		Vector3(-width, shoulder, z),
		Vector3(-width * 0.78, shoulder + 0.15, z),
		Vector3(-width * 0.48, top, z),
		Vector3(width * 0.48, top, z),
		Vector3(width * 0.78, shoulder + 0.15, z),
		Vector3(width, shoulder, z),
		Vector3(width, bottom + 0.10, z),
		Vector3(width * 0.66, bottom, z)
	]
	return points

func _add_gt_glass_panel(parent: Node3D, panel_name: String, corners: PackedVector3Array, material: StandardMaterial3D) -> MeshInstance3D:
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	surface.add_vertex(corners[0])
	surface.add_vertex(corners[1])
	surface.add_vertex(corners[2])
	surface.add_vertex(corners[0])
	surface.add_vertex(corners[2])
	surface.add_vertex(corners[3])
	surface.generate_normals()
	var panel := MeshInstance3D.new()
	panel.name = panel_name
	panel.mesh = surface.commit()
	panel.material_override = material
	parent.add_child(panel)
	return panel

func _build_car() -> void:
	car = Node3D.new()
	car.name = "ASTRIONHeroGT"
	add_child(car)

	# Premium GT shell replaces the old sphere-based body silhouette.
	_add_sculpted_gt_body(car)
	for x in [-0.94, 0.94]:
		for z in [-1.38, 1.38]:
			_add_ellipsoid_part(car, "WheelArch", Vector3(0.34, 0.34, 0.76), Vector3(x, 0.08, z), Color(0.035, 0.28, 0.82), 0.24, 0.58)
	_add_box_part(car, Vector3(1.98, 0.22, 4.25), Vector3(0.0, -0.12, 0.05), Color(0.025, 0.03, 0.045), 0.62)
	# Aero details: splitter, grille, side skirts and rear diffuser.
	_add_box_part(car, Vector3(2.12, 0.1, 0.3), Vector3(0.0, -0.17, -2.2), Color(0.012, 0.016, 0.022), 0.42, 0.35)
	_add_box_part(car, Vector3(0.92, 0.15, 0.065), Vector3(0.0, 0.02, -2.32), Color(0.008, 0.012, 0.018), 0.82)
	for x in [-0.68, 0.68]:
		_add_box_part(car, Vector3(0.38, 0.2, 0.07), Vector3(x, 0.04, -2.31), Color(0.012, 0.018, 0.024), 0.72)
		_add_box_part(car, Vector3(0.11, 0.045, 0.075), Vector3(x, -0.09, -2.29), Color(0.65, 0.78, 0.92), 0.22, 0.35)
		_add_box_part(car, Vector3(0.13, 0.16, 3.15), Vector3(x * 1.01, -0.16, 0.05), Color(0.018, 0.024, 0.032), 0.58, 0.28)
	_add_box_part(car, Vector3(1.7, 0.14, 0.28), Vector3(0.0, -0.17, 2.23), Color(0.012, 0.016, 0.022), 0.48, 0.42)
	for x in [-0.62, -0.22, 0.22, 0.62]:
		_add_box_part(car, Vector3(0.055, 0.15, 0.3), Vector3(x, -0.19, 2.24), Color(0.08, 0.09, 0.105), 0.48, 0.55)
	var exhaust_material := _material(Color(0.34, 0.39, 0.45), 0.24)
	exhaust_material.metallic = 0.92
	for x in [-0.48, 0.48]:
		var exhaust := MeshInstance3D.new()
		var exhaust_mesh := CylinderMesh.new()
		exhaust_mesh.top_radius = 0.095
		exhaust_mesh.bottom_radius = 0.095
		exhaust_mesh.height = 0.18
		exhaust_mesh.radial_segments = 12
		exhaust.mesh = exhaust_mesh
		exhaust.rotation_degrees.x = 90.0
		exhaust.position = Vector3(x, -0.02, 2.34)
		exhaust.material_override = exhaust_material
		car.add_child(exhaust)
	_add_ellipsoid_part(car, "SculptedFrontHood", Vector3(1.94, 0.18, 1.42), Vector3(0.0, 0.43, -1.45), Color(0.035, 0.28, 0.82), 0.22, 0.58)
	_add_ellipsoid_part(car, "SculptedRearDeck", Vector3(1.88, 0.16, 0.94), Vector3(0.0, 0.42, 1.63), Color(0.035, 0.28, 0.82), 0.22, 0.58)

	# Deep side intake blades, hood extraction channels and carbon aero details.
	var carbon := _material(Color(0.009, 0.014, 0.023), 0.31)
	carbon.metallic = 0.58
	var accent := _material(Color(0.035, 0.58, 1.0), 0.2)
	accent.metallic = 0.62
	accent.emission_enabled = true
	accent.emission = Color(0.012, 0.16, 0.42)
	accent.emission_energy_multiplier = 0.7
	for side_sign in [-1.0, 1.0]:
		_add_box_part(car, Vector3(0.30, 0.16, 0.68), Vector3(side_sign * 0.91, 0.28, 0.72), Color(0.006, 0.012, 0.022), 0.25, 0.52, Vector3(0.0, 0.0, side_sign * -8.0))
		var intake_lip := _add_box_part(car, Vector3(0.035, 0.045, 0.48), Vector3(side_sign * 1.015, 0.28, 0.73), Color(0.12, 0.62, 1.0), 0.2, 0.45)
		intake_lip.material_override = accent
		_add_box_part(car, Vector3(0.055, 0.035, 1.08), Vector3(side_sign * 0.73, 0.545, -1.36), Color(0.008, 0.025, 0.055), 0.3, 0.42)
		_add_box_part(car, Vector3(0.06, 0.035, 0.92), Vector3(side_sign * 0.73, 0.545, -1.36), Color(0.11, 0.58, 0.98), 0.24, 0.5, Vector3(0.0, 0.0, side_sign * 2.0))
		_add_box_part(car, Vector3(0.10, 0.16, 0.82), Vector3(side_sign * 0.96, -0.04, 0.05), Color(0.012, 0.018, 0.028), 0.3, 0.68)
	# Front splitter, rear diffuser strakes and a raised two-plane rear wing.
	var front_splitter := _add_box_part(car, Vector3(2.22, 0.055, 0.42), Vector3(0.0, -0.24, -2.27), Color(0.008, 0.012, 0.019), 0.28, 0.62)
	front_splitter.material_override = carbon
	_add_box_part(car, Vector3(1.98, 0.07, 0.34), Vector3(0.0, -0.20, 2.28), Color(0.008, 0.012, 0.019), 0.28, 0.62)
	for x in [-0.72, -0.36, 0.0, 0.36, 0.72]:
		_add_box_part(car, Vector3(0.045, 0.12, 0.42), Vector3(x, -0.23, 2.20), Color(0.12, 0.15, 0.19), 0.32, 0.72)
	var rear_wing := _add_box_part(car, Vector3(2.0, 0.055, 0.30), Vector3(0.0, 1.04, 1.91), Color(0.012, 0.018, 0.028), 0.24, 0.64)
	rear_wing.material_override = carbon
	_add_box_part(car, Vector3(1.82, 0.045, 0.22), Vector3(0.0, 1.10, 1.91), Color(0.04, 0.10, 0.17), 0.22, 0.58)
	# Narrow continuous LED signatures make the nose and tail read at night.
	var led_front := _material(Color(0.58, 0.84, 1.0), 0.18)
	led_front.emission_enabled = true
	led_front.emission = Color(0.32, 0.68, 1.0)
	led_front.emission_energy_multiplier = 2.1
	_add_box_part(car, Vector3(1.30, 0.045, 0.035), Vector3(0.0, 0.30, -2.36), Color(0.4, 0.72, 1.0), 0.18, 0.1)
	var led_rear := _material(Color(0.95, 0.035, 0.045), 0.16)
	led_rear.emission_enabled = true
	led_rear.emission = Color(1.0, 0.012, 0.02)
	led_rear.emission_energy_multiplier = 2.4
	_add_box_part(car, Vector3(1.55, 0.055, 0.04), Vector3(0.0, 0.30, 2.36), Color(0.95, 0.025, 0.035), 0.18, 0.1)

	# Ice-silver ASTRION livery breaks up the large blue body panels with a continuous visual theme.
	var livery := _material(Color(0.78, 0.88, 0.98), 0.18)
	livery.metallic = 0.72
	livery.clearcoat_enabled = true
	livery.clearcoat = 0.85
	for stripe_x in [-0.17, 0.17]:
		var hood_stripe := _add_box_part(car, Vector3(0.072, 0.022, 1.16), Vector3(stripe_x, 0.615, -1.47), Color.WHITE, 0.18, 0.72)
		hood_stripe.material_override = livery
		var roof_stripe := _add_box_part(car, Vector3(0.072, 0.018, 1.28), Vector3(stripe_x, 1.225, 0.12), Color.WHITE, 0.18, 0.72)
		roof_stripe.material_override = livery
		var rear_stripe := _add_box_part(car, Vector3(0.072, 0.02, 0.72), Vector3(stripe_x, 0.585, 1.64), Color.WHITE, 0.18, 0.72)
		rear_stripe.material_override = livery

	var rear_plate := _add_box_part(car, Vector3(0.78, 0.17, 0.035), Vector3(0.0, 0.12, 2.385), Color(0.012, 0.025, 0.045), 0.32, 0.5)
	rear_plate.name = "ASTRIONRearPlate"
	var rear_badge := Label3D.new()
	rear_badge.name = "ASTRIONRearBadge"
	rear_badge.text = "ASTRION"
	rear_badge.font_size = 28
	rear_badge.pixel_size = 0.0024
	rear_badge.modulate = Color(0.48, 0.78, 1.0)
	rear_badge.outline_size = 3
	rear_badge.outline_modulate = Color(0.008, 0.018, 0.032)
	rear_badge.position = Vector3(0.0, 0.12, 2.41)
	rear_badge.rotation_degrees.y = 180.0
	car.add_child(rear_badge)

	# A lower, tapered canopy creates a recognisable sports-coupe silhouette.
	var canopy := _add_ellipsoid_part(car, "DarkGlassCanopy", Vector3(1.5, 0.62, 1.92), Vector3(0.0, 0.68, 0.1), Color(0.018, 0.045, 0.075), 0.12, 0.3)
	var canopy_material := _material(Color(0.018, 0.052, 0.082, 0.74), 0.1)
	canopy_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	canopy_material.metallic = 0.34
	canopy_material.clearcoat_enabled = true
	canopy_material.clearcoat = 1.0
	canopy_material.clearcoat_roughness = 0.06
	canopy.material_override = canopy_material

	# A visible two-seat cockpit gives the glass canopy depth instead of a black void.
	var seat_material := _material(Color(0.012, 0.018, 0.028), 0.78)
	var seat_accent := _material(Color(0.025, 0.16, 0.28), 0.48)
	for seat_x in [-0.39, 0.39]:
		var seat_base := _add_box_part(car, Vector3(0.43, 0.14, 0.58), Vector3(seat_x, 0.28, 0.24), Color(0.012, 0.018, 0.028), 0.78)
		seat_base.name = "GTBucketSeatBase"
		seat_base.material_override = seat_material
		var seat_back := _add_box_part(car, Vector3(0.42, 0.56, 0.16), Vector3(seat_x, 0.58, 0.53), Color(0.012, 0.018, 0.028), 0.78, 0.0, Vector3(-9.0, 0.0, 0.0))
		seat_back.name = "GTBucketSeatBack"
		seat_back.material_override = seat_material
		var seat_stripe := _add_box_part(car, Vector3(0.055, 0.34, 0.025), Vector3(seat_x, 0.58, 0.435), Color(0.025, 0.16, 0.28), 0.48)
		seat_stripe.material_override = seat_accent
	var dashboard := _add_box_part(car, Vector3(1.3, 0.15, 0.24), Vector3(0.0, 0.56, -0.73), Color(0.012, 0.022, 0.035), 0.34, 0.28)
	dashboard.name = "GTWraparoundDashboard"
	var steering_column := MeshInstance3D.new()
	var steering_column_mesh := CylinderMesh.new()
	steering_column_mesh.top_radius = 0.035
	steering_column_mesh.bottom_radius = 0.035
	steering_column_mesh.height = 0.28
	steering_column.mesh = steering_column_mesh
	steering_column.rotation_degrees.x = 90.0
	steering_column.position = Vector3(0.0, 0.59, -0.56)
	steering_column.material_override = seat_material
	car.add_child(steering_column)
	var steering_wheel := MeshInstance3D.new()
	steering_wheel.name = "GTLeatherSteeringWheel"
	var steering_wheel_mesh := TorusMesh.new()
	steering_wheel_mesh.inner_radius = 0.105
	steering_wheel_mesh.outer_radius = 0.145
	steering_wheel_mesh.rings = 12
	steering_wheel_mesh.ring_segments = 24
	steering_wheel.mesh = steering_wheel_mesh
	steering_wheel.rotation_degrees.y = 90.0
	steering_wheel.position = Vector3(0.0, 0.64, -0.67)
	steering_wheel.material_override = seat_accent
	car.add_child(steering_wheel)

	# Layered smoked glazing gives the canopy readable windshield and side-window planes.
	var glazing := _material(Color(0.018, 0.052, 0.082), 0.12)
	glazing.metallic = 0.42
	glazing.clearcoat_enabled = true
	glazing.clearcoat = 1.0
	glazing.clearcoat_roughness = 0.08
	glazing.cull_mode = BaseMaterial3D.CULL_DISABLED
	_add_gt_glass_panel(car, "PanoramicFrontWindshield", PackedVector3Array([
		Vector3(-0.69, 0.57, -0.91), Vector3(0.69, 0.57, -0.91),
		Vector3(0.53, 1.13, -0.39), Vector3(-0.53, 1.13, -0.39)
	]), glazing)
	_add_gt_glass_panel(car, "RearHatchGlass", PackedVector3Array([
		Vector3(-0.65, 0.58, 1.02), Vector3(0.65, 0.58, 1.02),
		Vector3(0.51, 1.12, 0.48), Vector3(-0.51, 1.12, 0.48)
	]), glazing)
	for side_sign in [-1.0, 1.0]:
		_add_gt_glass_panel(car, "DriverSideQuarterGlass" if side_sign < 0.0 else "PassengerSideQuarterGlass", PackedVector3Array([
			Vector3(side_sign * 0.77, 0.62, -0.68), Vector3(side_sign * 0.77, 0.62, 0.91),
			Vector3(side_sign * 0.64, 1.08, 0.56), Vector3(side_sign * 0.64, 1.08, -0.42)
		]), glazing)
		_add_box_part(car, Vector3(0.075, 0.11, 0.08), Vector3(side_sign * 1.02, 0.62, -0.62), Color(0.018, 0.026, 0.04), 0.28, 0.6)
		_add_box_part(car, Vector3(0.075, 0.11, 0.08), Vector3(side_sign * 0.99, 0.62, 0.95), Color(0.018, 0.026, 0.04), 0.28, 0.6)
	_add_box_part(car, Vector3(1.42, 0.38, 0.07), Vector3(0.0, 0.72, -0.88), Color(0.06, 0.13, 0.2), 0.12, 0.25, Vector3(-18.0, 0.0, 0.0))
	_add_box_part(car, Vector3(1.38, 0.34, 0.07), Vector3(0.0, 0.72, 1.1), Color(0.06, 0.13, 0.2), 0.12, 0.25, Vector3(18.0, 0.0, 0.0))

	_add_box_part(car, Vector3(2.02, 0.16, 0.22), Vector3(0.0, -0.03, -2.3), Color(0.018, 0.02, 0.026), 0.48)
	_add_box_part(car, Vector3(2.02, 0.18, 0.24), Vector3(0.0, -0.04, 2.3), Color(0.018, 0.02, 0.026), 0.48)
	_add_box_part(car, Vector3(0.12, 0.025, 1.1), Vector3(0.0, 0.55, -1.52), Color(0.86, 0.9, 0.98), 0.3, 0.2)

	var headlight_material := _material(Color(0.7, 0.86, 1.0), 0.18)
	headlight_material.emission_enabled = true
	headlight_material.emission = Color(0.65, 0.82, 1.0)
	headlight_material.emission_energy_multiplier = 1.2
	for x in [-0.68, 0.68]:
		var headlight := MeshInstance3D.new()
		var headlight_mesh := BoxMesh.new()
		headlight_mesh.size = Vector3(0.42, 0.1, 0.05)
		headlight.mesh = headlight_mesh
		headlight.position = Vector3(x, 0.27, -2.31)
		headlight.material_override = headlight_material
		car.add_child(headlight)

	# Real forward light cones make the GT headlights functional without shadow-map cost.
	for x in [-0.68, 0.68]:
		var headlamp := SpotLight3D.new()
		headlamp.name = "AdaptiveLEDHeadlampLeft" if x < 0.0 else "AdaptiveLEDHeadlampRight"
		headlamp.position = Vector3(x, 0.25, -2.34)
		headlamp.spot_range = 34.0
		headlamp.spot_angle = 26.0
		headlamp.light_energy = 1.25
		headlamp.light_color = Color(0.72, 0.86, 1.0)
		headlamp.light_size = 0.12
		headlamp.shadow_enabled = false
		car.add_child(headlamp)

	var taillight_material := _material(Color(0.8, 0.025, 0.035), 0.2)
	taillight_material.emission_enabled = true
	taillight_material.emission = Color(0.7, 0.015, 0.02)
	for x in [-0.7, 0.7]:
		var taillight := MeshInstance3D.new()
		var taillight_mesh := BoxMesh.new()
		taillight_mesh.size = Vector3(0.42, 0.12, 0.05)
		taillight.mesh = taillight_mesh
		taillight.position = Vector3(x, 0.28, 2.31)
		taillight.material_override = taillight_material
		car.add_child(taillight)

	for x in [-1.0, 1.0]:
		_add_box_part(car, Vector3(0.2, 0.13, 0.28), Vector3(x * 1.03, 0.62, -0.42), Color(0.025, 0.035, 0.05), 0.22, 0.35)
		_add_box_part(car, Vector3(0.09, 0.28, 0.1), Vector3(x * 0.58, 0.76, 1.82), Color(0.025, 0.03, 0.04), 0.5)
	_add_box_part(car, Vector3(2.12, 0.12, 0.34), Vector3(0.0, 0.92, 1.82), Color(0.025, 0.03, 0.04), 0.35, 0.35)

	var tire_material := _material(Color(0.018, 0.02, 0.025), 0.96)
	var tire_tread_material := _material(Color(0.032, 0.037, 0.044), 0.94)
	var tire_sidewall_material := _material(Color(0.026, 0.031, 0.038), 0.72)
	var rim_material := _material(Color(0.52, 0.58, 0.66), 0.24)
	rim_material.metallic = 0.88
	for x in [-1.0, 1.0]:
		for z in [-1.38, 1.38]:
			# Front wheel assemblies pivot as a unit, so steering is visible from the chase camera.
			var wheel_mount := Node3D.new()
			wheel_mount.name = "FrontSteeringPivot" if z < 0.0 else "RearWheelMount"
			wheel_mount.position = Vector3(x, -0.12, z)
			car.add_child(wheel_mount)
			if z < 0.0:
				player_front_wheel_pivots.append(wheel_mount)
			var tire := MeshInstance3D.new()
			var tire_mesh := CylinderMesh.new()
			tire_mesh.top_radius = 0.39
			tire_mesh.bottom_radius = 0.39
			tire_mesh.height = 0.28
			tire_mesh.radial_segments = 32
			tire.mesh = tire_mesh
			tire.rotation_degrees.z = 90.0
			tire.material_override = tire_material
			wheel_mount.add_child(tire)
			player_wheel_meshes.append(tire)

			# Directional tread blocks are instanced as one mesh per tire for low draw-call cost.
			var tread_mesh := BoxMesh.new()
			tread_mesh.size = Vector3(0.17, 0.052, 0.026)
			var tread_batch := MultiMesh.new()
			tread_batch.transform_format = MultiMesh.TRANSFORM_3D
			tread_batch.mesh = tread_mesh
			tread_batch.instance_count = 28
			for tread_index in range(28):
				var tread_angle := TAU * float(tread_index) / 28.0
				var tread_basis := Basis(Vector3.RIGHT, tread_angle)
				var tread_position := Vector3(0.0, cos(tread_angle) * 0.382, sin(tread_angle) * 0.382)
				tread_batch.set_instance_transform(tread_index, Transform3D(tread_basis, tread_position))
			var tread_instance := MultiMeshInstance3D.new()
			tread_instance.name = "DirectionalTireTread"
			tread_instance.multimesh = tread_batch
			tread_instance.material_override = tire_tread_material
			wheel_mount.add_child(tread_instance)

			var sidewall := MeshInstance3D.new()
			var sidewall_mesh := TorusMesh.new()
			sidewall_mesh.inner_radius = 0.285
			sidewall_mesh.outer_radius = 0.325
			sidewall_mesh.rings = 8
			sidewall_mesh.ring_segments = 28
			sidewall.mesh = sidewall_mesh
			sidewall.rotation_degrees.y = 90.0
			sidewall.position.x = signf(x) * 0.125
			sidewall.material_override = tire_sidewall_material
			wheel_mount.add_child(sidewall)

			var rim := MeshInstance3D.new()
			var rim_mesh := TorusMesh.new()
			rim_mesh.inner_radius = 0.135
			rim_mesh.outer_radius = 0.235
			rim_mesh.rings = 16
			rim_mesh.ring_segments = 32
			rim.mesh = rim_mesh
			rim.rotation_degrees.y = 90.0
			rim.position = Vector3(x * 0.01, 0.0, 0.0)
			rim.material_override = rim_material
			wheel_mount.add_child(rim)

			# Forged multi-spoke wheel, ventilated brake rotor and contrasting caliper.
			var spoke_material := _material(Color(0.19, 0.23, 0.29), 0.2)
			spoke_material.metallic = 0.94
			var spoke_mesh := BoxMesh.new()
			spoke_mesh.size = Vector3(0.045, 0.31, 0.052)
			var spoke_batch := MultiMesh.new()
			spoke_batch.transform_format = MultiMesh.TRANSFORM_3D
			spoke_batch.mesh = spoke_mesh
			spoke_batch.instance_count = 10
			for spoke_index in range(10):
				var spoke_basis := Basis(Vector3.RIGHT, TAU * float(spoke_index) / 10.0)
				spoke_batch.set_instance_transform(spoke_index, Transform3D(spoke_basis, Vector3(x * 0.155, 0.0, 0.0)))
			var spokes := MultiMeshInstance3D.new()
			spokes.name = "ForgedTenSpokeWheelBatch"
			spokes.multimesh = spoke_batch
			spokes.material_override = spoke_material
			wheel_mount.add_child(spokes)

			var hub := MeshInstance3D.new()
			var hub_mesh := CylinderMesh.new()
			hub_mesh.top_radius = 0.085
			hub_mesh.bottom_radius = 0.085
			hub_mesh.height = 0.075
			hub_mesh.radial_segments = 24
			hub.mesh = hub_mesh
			hub.rotation_degrees.z = 90.0
			hub.position.x = x * 0.19
			hub.material_override = rim_material
			wheel_mount.add_child(hub)

			var rotor := MeshInstance3D.new()
			rotor.name = "VentilatedBrakeRotor"
			var rotor_mesh := TorusMesh.new()
			rotor_mesh.inner_radius = 0.205
			rotor_mesh.outer_radius = 0.255
			rotor_mesh.rings = 12
			rotor_mesh.ring_segments = 32
			rotor.mesh = rotor_mesh
			rotor.rotation_degrees.y = 90.0
			rotor.position.x = x * 0.065
			rotor.material_override = _material(Color(0.29, 0.32, 0.36), 0.34)
			wheel_mount.add_child(rotor)

			var caliper := MeshInstance3D.new()
			caliper.name = "PerformanceBrakeCaliper"
			var caliper_mesh := BoxMesh.new()
			caliper_mesh.size = Vector3(0.105, 0.19, 0.12)
			caliper.mesh = caliper_mesh
			caliper.position = Vector3(x * 0.205, 0.16, 0.025)
			caliper.material_override = _material(Color(0.82, 0.055, 0.025), 0.26)
			wheel_mount.add_child(caliper)

			player_wheel_meshes.append(rim)


	# Twin reactive nitro plumes: emissive cones are cheap enough for mobile and
	# make the boost state readable from the chase camera.
	var flame_material := _material(Color(0.12, 0.62, 1.0), 0.22)
	flame_material.emission_enabled = true
	flame_material.emission = Color(0.08, 0.48, 1.0)
	flame_material.emission_energy_multiplier = 3.0
	for x in [-0.48, 0.48]:
		var flame := MeshInstance3D.new()
		flame.name = "NitroFlame"
		var flame_mesh := CylinderMesh.new()
		flame_mesh.top_radius = 0.015
		flame_mesh.bottom_radius = 0.16
		flame_mesh.height = 0.72
		flame_mesh.radial_segments = 8
		flame.mesh = flame_mesh
		flame.rotation_degrees.x = 90.0
		flame.position = Vector3(x, -0.02, 2.78)
		flame.material_override = flame_material
		flame.visible = false
		car.add_child(flame)
		nitro_flames.append(flame)

	_install_spectral_gt_model()


func _find_spectral_nodes_with_prefix(root: Node, prefix: String) -> Array[Node3D]:
	var matches: Array[Node3D] = []
	for child in root.get_children():
		if child is Node3D and String(child.name).begins_with(prefix):
			matches.append(child as Node3D)
		matches.append_array(_find_spectral_nodes_with_prefix(child, prefix))
	return matches


func _group_spectral_wheel(model: Node3D, label: String, pivot_name: String) -> Node3D:
	var anchor := model.find_child(label + "_Tire", true, false) as Node3D
	if anchor == null:
		push_warning("Spectral GT RS wheel anchor missing: " + label)
		return null
	var members := _find_spectral_nodes_with_prefix(model, label + "_")
	if members.is_empty():
		return null
	var pivot := Node3D.new()
	pivot.name = pivot_name
	model.add_child(pivot)
	pivot.global_transform = Transform3D(model.global_transform.basis, anchor.global_position)
	for member in members:
		var preserved_transform := member.global_transform
		var old_parent := member.get_parent()
		old_parent.remove_child(member)
		pivot.add_child(member)
		member.global_transform = preserved_transform
	return pivot


func _install_spectral_gt_model() -> void:
	var asset_path := "res://assets/vehicles/spectral_gt_rs_game_ready.glb"
	if not ResourceLoader.exists(asset_path):
		push_warning("Pinned Spectral GT RS asset is not present; using the procedural hero fallback.")
		return
	var packed_model := load(asset_path) as PackedScene
	if packed_model == null:
		push_warning("Spectral GT RS GLB did not import as a PackedScene; using the procedural hero fallback.")
		return
	spectral_model_root = Node3D.new()
	spectral_model_root.name = "SpectralGTVisualRoot"
	spectral_model_root.position.y = -0.65
	spectral_model_root.scale = Vector3(1.08, 1.08, 1.08)
	spectral_model_root.rotation_degrees.y = 90.0
	car.add_child(spectral_model_root)
	var model := packed_model.instantiate() as Node3D
	if model == null:
		spectral_model_root.queue_free()
		spectral_model_root = null
		return
	model.name = "SpectralGTRSModel"
	spectral_model_root.add_child(model)

	var wheel_specs := [
		["Front_Left", "SpectralFrontLeftWheelPivot", true],
		["Front_Right", "SpectralFrontRightWheelPivot", true],
		["Rear_Left", "SpectralRearLeftWheelPivot", false],
		["Rear_Right", "SpectralRearRightWheelPivot", false]
	]
	for spec in wheel_specs:
		var wheel_pivot := _group_spectral_wheel(model, spec[0], spec[1])
		if wheel_pivot == null:
			spectral_model_root.queue_free()
			spectral_model_root = null
			spectral_wheel_pivots.clear()
			spectral_front_wheel_pivots.clear()
			push_warning("Spectral GT RS wheel hierarchy was incomplete; using procedural hero fallback.")
			return
		spectral_wheel_pivots.append(wheel_pivot)
		if spec[2]:
			spectral_front_wheel_pivots.append(wheel_pivot)

	var astrion_badge := Label3D.new()
	astrion_badge.name = "ASTRIONHeroRearBadge"
	astrion_badge.text = "ASTRION"
	astrion_badge.font_size = 28
	astrion_badge.pixel_size = 0.0024
	astrion_badge.modulate = Color(0.48, 0.78, 1.0)
	astrion_badge.outline_size = 3
	astrion_badge.outline_modulate = Color(0.008, 0.018, 0.032)
	astrion_badge.position = Vector3(-2.54, 0.58, 0.0)
	astrion_badge.rotation_degrees.y = 90.0
	spectral_model_root.add_child(astrion_badge)

	var imported_animation_players := model.find_children("*", "AnimationPlayer", true, false)
	if not imported_animation_players.is_empty():
		spectral_animation_player = imported_animation_players[0] as AnimationPlayer
	var legacy := Node3D.new()
	legacy.name = "LegacyProceduralHeroFallback"
	car.add_child(legacy)
	for child in car.get_children():
		if child == legacy or child == spectral_model_root or child is SpotLight3D or child.name == "NitroFlame":
			continue
		car.remove_child(child)
		legacy.add_child(child)
	legacy.visible = false
	spectral_asset_loaded = true


func _build_opponents() -> void:
	# Three lightweight original AI cars keep the first race readable on mobile.
	var colors: Array[Color] = [
		Color(0.82, 0.08, 0.07),
		Color(0.96, 0.62, 0.04),
		Color(0.08, 0.62, 0.36)
	]
	var start_angles: Array[float] = [0.55, 1.1, 1.65]
	for index in range(colors.size()):
		var opponent_wheels: Array[MeshInstance3D] = []
		var opponent := Node3D.new()
		_add_ellipsoid_part(opponent, "OpponentSculptedBody", Vector3(1.98, 0.54, 4.34), Vector3(0.0, 0.12, 0.0), colors[index], 0.25, 0.46)
		_add_ellipsoid_part(opponent, "OpponentGlassCanopy", Vector3(1.42, 0.58, 1.82), Vector3(0.0, 0.62, 0.12), Color(0.018, 0.045, 0.075), 0.12, 0.28)
		_add_box_part(opponent, Vector3(1.72, 0.12, 0.42), Vector3(0.0, 0.43, -1.62), colors[index].lightened(0.18), 0.28, 0.35)
		var tire_material := _material(Color(0.018, 0.02, 0.025), 0.96)
		var rim_material := _material(Color(0.48, 0.54, 0.62), 0.26)
		rim_material.metallic = 0.82
		for x in [-0.96, 0.96]:
			for z in [-1.28, 1.28]:
				var tire := MeshInstance3D.new()
				var tire_mesh := CylinderMesh.new()
				tire_mesh.top_radius = 0.36
				tire_mesh.bottom_radius = 0.36
				tire_mesh.height = 0.26
				tire_mesh.radial_segments = 10
				tire.mesh = tire_mesh
				tire.rotation_degrees.z = 90.0
				tire.position = Vector3(x, -0.12, z)
				tire.material_override = tire_material
				opponent.add_child(tire)
				opponent_wheels.append(tire)

				var rim := MeshInstance3D.new()
				var rim_mesh := CylinderMesh.new()
				rim_mesh.top_radius = 0.19
				rim_mesh.bottom_radius = 0.19
				rim_mesh.height = 0.28
				rim_mesh.radial_segments = 10
				rim.mesh = rim_mesh
				rim.rotation_degrees.z = 90.0
				rim.position = Vector3(x * 1.01, -0.12, z)
				rim.material_override = rim_material
				opponent.add_child(rim)
				opponent_wheels.append(rim)
		add_child(opponent)
		opponent_cars.append(opponent)
		opponent_wheel_meshes.append(opponent_wheels)
		opponent_angles.append(start_angles[index])
		_update_opponent_pose(index)

func _update_opponent_pose(index: int) -> void:
	var angle := opponent_angles[index] - PI * 0.5
	var tangent := _oval_tangent(angle)
	var center := _oval_point(angle)
	var side := _oval_side(angle)
	opponent_cars[index].position = center + side * opponent_offsets[index] + Vector3.UP * 0.65
	opponent_cars[index].rotation.y = atan2(-tangent.x, -tangent.z)

func _update_opponent_poses(delta: float) -> void:
	for index in range(opponent_cars.size()):
		var angle := opponent_angles[index] - PI * 0.5
		var derivative := Vector3(-TRACK_RADIUS_X * sin(angle), 0.0, TRACK_RADIUS_Z * cos(angle))
		var local_radius := maxf(derivative.length(), 1.0)
		opponent_angles[index] += opponent_speeds[index] * delta / local_radius
		var wheel_step := opponent_speeds[index] * delta / 0.36
		for wheel in opponent_wheel_meshes[index]:
			wheel.rotation.x += wheel_step
		_update_opponent_pose(index)

func _get_race_position() -> int:
	var opponents_ahead := 0
	for opponent_angle in opponent_angles:
		if opponent_angle > track_angle:
			opponents_ahead += 1
	return opponents_ahead + 1

func _add_ellipsoid_part(parent: Node3D, part_name: String, size: Vector3, position: Vector3, color: Color, roughness: float, metallic: float = 0.0) -> MeshInstance3D:
	var part := MeshInstance3D.new()
	part.name = part_name
	var mesh := SphereMesh.new()
	mesh.radius = 0.5
	mesh.height = 1.0
	mesh.radial_segments = 24
	mesh.rings = 12
	part.mesh = mesh
	part.scale = size
	part.position = position
	part.material_override = _cached_box_material(color, roughness, metallic)
	parent.add_child(part)
	return part

func _add_box_part(parent: Node3D, size: Vector3, position: Vector3, color: Color, roughness: float, metallic: float = 0.0, rotation_degrees: Vector3 = Vector3.ZERO) -> MeshInstance3D:
	var part := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = size
	part.mesh = mesh
	part.position = position
	part.rotation_degrees = rotation_degrees
	part.material_override = _cached_box_material(color, roughness, metallic)
	parent.add_child(part)
	return part

func _cached_box_material(color: Color, roughness: float, metallic: float) -> StandardMaterial3D:
	# Primitive vehicle parts with identical PBR values share one material resource.
	var cache_key := "%s|%.3f|%.3f" % [color.to_html(true), roughness, metallic]
	if _box_material_cache.has(cache_key):
		return _box_material_cache[cache_key] as StandardMaterial3D
	var material := _material(color, roughness)
	material.metallic = metallic
	_box_material_cache[cache_key] = material
	return material

func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)

	var hud := Control.new()
	hud.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(hud)

	var info_panel := PanelContainer.new()
	info_panel.position = Vector2(24.0, 24.0)
	info_panel.custom_minimum_size = Vector2(400.0, 142.0)
	hud.add_child(info_panel)

	var info_column := VBoxContainer.new()
	info_panel.add_child(info_column)
	speed_label = Label.new()
	speed_label.text = "ASTRION RACING  |  0 km/h  |  LAP 01"
	speed_label.add_theme_font_size_override("font_size", 22)
	info_column.add_child(speed_label)
	lap_label = Label.new()
	lap_label.text = "LAP 01  |  TIME 00:00.00  |  BEST --:--.--"
	lap_label.add_theme_font_size_override("font_size", 16)
	info_column.add_child(lap_label)
	race_position_label = Label.new()
	race_position_label.text = "POSITION 4/4"
	race_position_label.add_theme_font_size_override("font_size", 16)
	info_column.add_child(race_position_label)
	nitro_label = Label.new()
	nitro_label.text = "NITRO 100%"
	nitro_label.add_theme_font_size_override("font_size", 16)
	info_column.add_child(nitro_label)
	damage_label = Label.new()
	damage_label.text = "DAMAGE 0%"
	damage_label.add_theme_font_size_override("font_size", 16)
	info_column.add_child(damage_label)

	var top_bar := HBoxContainer.new()
	top_bar.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	top_bar.position = Vector2(-424.0, 24.0)
	top_bar.size = Vector2(400.0, 48.0)
	hud.add_child(top_bar)

	var quality_selector := OptionButton.new()
	quality_selector.custom_minimum_size = Vector2(112.0, 44.0)
	quality_selector.add_item("Auto quality", 0)
	quality_selector.add_item("Performance", 1)
	quality_selector.add_item("Balanced", 2)
	quality_selector.add_item("Ultra", 3)
	quality_selector.selected = 0
	quality_selector.item_selected.connect(_on_quality_selected)
	top_bar.add_child(quality_selector)

	difficulty_button = Button.new()
	difficulty_button.text = "AI: NORMAL"
	difficulty_button.custom_minimum_size = Vector2(100.0, 44.0)
	difficulty_button.pressed.connect(_cycle_difficulty)
	top_bar.add_child(difficulty_button)

	pause_button = Button.new()
	pause_button.text = "Pause"
	pause_button.custom_minimum_size = Vector2(84.0, 44.0)
	pause_button.pressed.connect(_toggle_pause)
	top_bar.add_child(pause_button)

	var restart_button := Button.new()
	restart_button.text = "Restart"
	restart_button.custom_minimum_size = Vector2(84.0, 44.0)
	restart_button.pressed.connect(_restart_race)
	top_bar.add_child(restart_button)

	var steering_group := HBoxContainer.new()
	steering_group.anchor_top = 1.0
	steering_group.anchor_bottom = 1.0
	steering_group.offset_left = 24.0
	steering_group.offset_top = -112.0
	steering_group.offset_right = 224.0
	steering_group.offset_bottom = -20.0
	hud.add_child(steering_group)
	_add_hold_button(steering_group, "◀", _set_touch_left)
	_add_hold_button(steering_group, "▶", _set_touch_right)

	var pedal_group := HBoxContainer.new()
	pedal_group.anchor_left = 1.0
	pedal_group.anchor_top = 1.0
	pedal_group.anchor_right = 1.0
	pedal_group.anchor_bottom = 1.0
	pedal_group.offset_left = -416.0
	pedal_group.offset_top = -112.0
	pedal_group.offset_right = -24.0
	pedal_group.offset_bottom = -20.0
	hud.add_child(pedal_group)
	_add_hold_button(pedal_group, "NITRO", _set_touch_nitro)
	_add_hold_button(pedal_group, "DRIFT", _set_touch_drift)
	_add_hold_button(pedal_group, "Brake", _set_touch_brake)
	_add_hold_button(pedal_group, "GO", _set_touch_accelerate)

	finish_panel = PanelContainer.new()
	finish_panel.anchor_left = 0.5
	finish_panel.anchor_top = 0.5
	finish_panel.anchor_right = 0.5
	finish_panel.anchor_bottom = 0.5
	finish_panel.offset_left = -190.0
	finish_panel.offset_top = -90.0
	finish_panel.offset_right = 190.0
	finish_panel.offset_bottom = 90.0
	finish_panel.visible = false
	hud.add_child(finish_panel)
	finish_label = Label.new()
	finish_label.text = "RACE COMPLETE"
	finish_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	finish_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	finish_label.add_theme_font_size_override("font_size", 26)
	finish_label.custom_minimum_size = Vector2(360.0, 150.0)
	finish_panel.add_child(finish_label)

func _add_hold_button(parent: HBoxContainer, caption: String, callback: Callable) -> void:
	var button := Button.new()
	button.text = caption
	button.custom_minimum_size = Vector2(92.0, 76.0)
	button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	button.add_theme_font_size_override("font_size", 22)
	button.button_down.connect(callback.bind(true))
	button.button_up.connect(callback.bind(false))
	parent.add_child(button)

func _set_touch_left(value: bool) -> void:
	touch_left = value

func _set_touch_right(value: bool) -> void:
	touch_right = value

func _set_touch_brake(value: bool) -> void:
	touch_brake = value

func _set_touch_accelerate(value: bool) -> void:
	touch_accelerate = value

func _set_touch_drift(value: bool) -> void:
	touch_drift = value

func _set_touch_nitro(value: bool) -> void:
	touch_nitro = value

func _on_quality_selected(index: int) -> void:
	_apply_quality(_resolve_auto_quality() if index == 0 else index)

func _cycle_difficulty() -> void:
	_set_difficulty((difficulty_level + 1) % AI_SPEED_PRESETS.size())

func _set_difficulty(index: int) -> void:
	difficulty_level = clampi(index, 0, AI_SPEED_PRESETS.size() - 1)
	opponent_speeds.assign(AI_SPEED_PRESETS[difficulty_level])
	if difficulty_button != null:
		var names := ["EASY", "NORMAL", "HARD"]
		difficulty_button.text = "AI: " + names[difficulty_level]

func _resolve_auto_quality() -> int:
	# Conservative mobile default; the A07 is a test target, not a graphics ceiling.
	return 1 if OS.get_name() == "Android" else 2

func _apply_quality(profile: int) -> void:
	# Performance avoids real-time directional shadows; higher profiles enable them.
	sun.shadow_enabled = profile >= 2
	world_environment.ambient_light_energy = 0.8 if profile == 1 else 0.65 if profile == 2 else 0.72

func _toggle_pause() -> void:
	if race_finished:
		return
	paused = not paused
	pause_button.text = "Resume" if paused else "Pause"

func _finish_race() -> void:
	race_finished = true
	speed = 0.0
	touch_accelerate = false
	touch_brake = false
	touch_left = false
	touch_right = false
	touch_drift = false
	touch_nitro = false
	lateral_velocity = 0.0
	physics_state["longitudinal_speed"] = 0.0
	physics_state["lateral_speed"] = 0.0
	physics_state["yaw_rate"] = 0.0
	pause_button.disabled = true
	speed_label.text = "ASTRION RACING  |  0 km/h"
	lap_label.text = "LAP %02d COMPLETE  |  RACE TIME %s" % [RACE_LAPS, _format_race_time(race_elapsed)]
	finish_label.text = "RACE COMPLETE\nPOSITION %d/%d\nTIME %s" % [_get_race_position(), opponent_cars.size() + 1, _format_race_time(race_elapsed)]
	finish_panel.visible = true

func _restart_race() -> void:
	get_tree().reload_current_scene()

func _step_player_physics(throttle: float, brake_input: float, steer_input: float, drift: bool, nitro: bool, delta: float) -> void:
	physics_accumulator += minf(delta, 0.1)
	while physics_accumulator + 0.0000001 >= PHYSICS_STEP:
		var angle := track_angle - PI * 0.5
		var derivative := Vector3(-TRACK_RADIUS_X * sin(angle), 0.0, TRACK_RADIUS_Z * cos(angle))
		var local_radius := maxf(derivative.length(), 1.0)
		# The validated bicycle model supplies mass, engine force, braking and aerodynamic drag.
		# Lateral control stays in track coordinates so the player always races the oval.
		physics_state["position"] = Vector2.ZERO
		physics_state["heading"] = 0.0
		physics_state["lateral_speed"] = 0.0
		physics_state["yaw_rate"] = 0.0
		physics_state = BicycleDynamics.step(physics_state, {
			"throttle": throttle,
			"brake": brake_input,
			"steer": 0.0,
			"drift": false
		}, physics_parameters, PHYSICS_STEP)
		speed = float(physics_state["longitudinal_speed"])
		track_angle += speed * PHYSICS_STEP / local_radius

		# Arcade lateral inertia: drift mode lowers lateral grip and lets the rear slide longer.
		var lateral_grip := 0.52 if drift else 1.0
		var target_lateral_velocity := steer_input * (2.0 + speed * 0.06) * (1.0 if drift else 0.72)
		lateral_velocity = move_toward(
			lateral_velocity, target_lateral_velocity, 16.0 * lateral_grip * PHYSICS_STEP
		)
		lateral_offset += lateral_velocity * PHYSICS_STEP
		var lateral_limit := ROAD_WIDTH * 0.5 - 2.0
		var clamped_offset := clampf(lateral_offset, -lateral_limit, lateral_limit)
		if not is_equal_approx(lateral_offset, clamped_offset):
			lateral_offset = clamped_offset
			lateral_velocity = -lateral_velocity * 0.15
			damage = minf(damage + 18.0 * PHYSICS_STEP, 100.0)
			physics_state["longitudinal_speed"] = move_toward(
				float(physics_state["longitudinal_speed"]), 0.0, 30.0 * PHYSICS_STEP
			)
			speed = float(physics_state["longitudinal_speed"])
		physics_accumulator = maxf(physics_accumulator - PHYSICS_STEP, 0.0)

func _resolve_vehicle_collisions(delta: float) -> void:
	collision_cooldown = maxf(collision_cooldown - delta, 0.0)
	if collision_cooldown > 0.0:
		return
	var player_position := Vector2(car.position.x, car.position.z)
	var side := _oval_side(track_angle - PI * 0.5)
	var side_2d := Vector2(side.x, side.z)
	for opponent in opponent_cars:
		var opponent_position := Vector2(opponent.position.x, opponent.position.z)
		if player_position.distance_to(opponent_position) >= 3.1:
			continue
		var impact_direction := (opponent_position - player_position).normalized()
		var impact_side := signf(impact_direction.dot(side_2d))
		lateral_velocity -= impact_side * 3.0
		lateral_offset = clampf(lateral_offset - impact_side * 0.35, -ROAD_WIDTH * 0.5 + 2.0, ROAD_WIDTH * 0.5 - 2.0)
		speed = move_toward(speed, 0.0, 12.0)
		physics_state["longitudinal_speed"] = speed
		damage = minf(damage + 12.0, 100.0)
		collision_cooldown = 0.65
		return

func _update_car_pose(_delta: float) -> void:
	var angle := track_angle - PI * 0.5
	var tangent := _oval_tangent(angle)
	var center := _oval_point(angle)
	var side := _oval_side(angle)
	car.position = center + side * lateral_offset + Vector3.UP * 0.65
	car.rotation.y = atan2(-tangent.x, -tangent.z) - steering * 0.12 - lateral_velocity * 0.01

func _process(delta: float) -> void:
	if paused or race_finished:
		return

	var throttle := maxf(Input.get_action_strength("accelerate"), 1.0 if touch_accelerate else 0.0)
	var brake_input := maxf(Input.get_action_strength("brake"), 1.0 if touch_brake else 0.0)
	var steer_input := resolve_steering_input(
		Input.get_action_strength("steer_left"),
		Input.get_action_strength("steer_right"),
		touch_left,
		touch_right
	)

	var nitro_requested := touch_nitro or Input.is_key_pressed(KEY_SPACE)
	var nitro_active := nitro_requested and throttle > 0.0 and nitro_charge > 0.0
	if nitro_active:
		nitro_charge = maxf(nitro_charge - 28.0 * delta, 0.0)
	else:
		nitro_charge = minf(nitro_charge + 10.0 * delta, 100.0)
	physics_parameters["max_speed"] = MAX_SPEED * (1.2 if nitro_active else 1.0)
	physics_parameters["max_engine_force"] = 8500.0 * (1.75 if nitro_active else 1.0) * (1.0 - damage * 0.002)

	race_elapsed += delta
	steering = move_toward(steering, steer_input, STEERING_RATE * 2.0 * delta)
	if spectral_asset_loaded:
		for wheel_pivot in spectral_front_wheel_pivots:
			wheel_pivot.rotation.y = -steering * 0.42
	else:
		for wheel_pivot in player_front_wheel_pivots:
			wheel_pivot.rotation.y = -steering * 0.42
	_step_player_physics(throttle, brake_input, steering, touch_drift or Input.is_key_pressed(KEY_SHIFT), nitro_active, delta)
	_update_car_pose(delta)
	# A restrained speed FOV ramp adds velocity feedback without expensive post effects.
	var target_fov := 56.0 + (8.0 if nitro_active else clampf(speed / MAX_SPEED, 0.0, 1.0) * 4.0)
	camera.fov = lerpf(camera.fov, target_fov, minf(delta * 4.0, 1.0))
	for flame in nitro_flames:
		flame.visible = nitro_active
	# Rotate the wheel meshes from travelled distance; no animation nodes or physics bodies needed.
	var player_wheel_step := speed * delta / 0.39
	if spectral_asset_loaded:
		# Imported Spectral GT wheel axles are local Z after glTF's Y-up conversion.
		for wheel_pivot in spectral_wheel_pivots:
			wheel_pivot.rotation.z += player_wheel_step
	else:
		for wheel in player_wheel_meshes:
			wheel.rotation.x += player_wheel_step
	_update_opponent_poses(delta)
	_resolve_vehicle_collisions(delta)
	var crossed_lap := int(floor(maxf(track_angle, 0.0) / TAU))
	if crossed_lap > completed_laps:
		completed_laps = crossed_lap
		var finished_lap_time := race_elapsed - lap_started_at
		if best_lap_time < 0.0 or finished_lap_time < best_lap_time:
			best_lap_time = finished_lap_time
		lap_started_at = race_elapsed

	var lap_number := completed_laps + 1
	var current_lap_time := race_elapsed - lap_started_at
	speed_label.text = "ASTRION RACING  |  %d km/h" % int(absf(speed) * 3.6)
	lap_label.text = "LAP %02d  |  TIME %s  |  BEST %s" % [lap_number, _format_race_time(current_lap_time), "--:--.--" if best_lap_time < 0.0 else _format_race_time(best_lap_time)]
	race_position_label.text = "POSITION %d/%d" % [_get_race_position(), opponent_cars.size() + 1]
	nitro_label.text = "NITRO %d%%" % int(round(nitro_charge))
	damage_label.text = "DAMAGE %d%%" % int(round(damage))
	if completed_laps >= RACE_LAPS:
		_finish_race()

func _format_race_time(seconds: float) -> String:
	var centiseconds := int(floor(seconds * 100.0))
	var minutes := int(centiseconds / 6000)
	var whole_seconds := int(centiseconds / 100) % 60
	var hundredths := centiseconds % 100
	return "%02d:%02d.%02d" % [minutes, whole_seconds, hundredths]

func _material(color: Color, roughness: float) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = roughness
	return material
