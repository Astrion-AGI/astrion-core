extends Node3D

## First playable foundation: procedural track, placeholder car and chase camera.
## Art assets and final vehicle physics are intentionally deferred to later milestones.

const ROAD_LENGTH := 420.0
const ROAD_WIDTH := 18.0
const ACCELERATION := 34.0
const MAX_SPEED := 92.0
const BRAKE_POWER := 58.0
const STEERING_RATE := 2.0

var speed := 0.0
var steering := 0.0
var car: Node3D
var camera: Camera3D
var speed_label: Label

func _ready() -> void:
	_build_world()
	_build_track()
	_build_car()
	_build_hud()

func _build_world() -> void:
	var world := WorldEnvironment.new()
	var environment := Environment.new()
	environment.background_mode = Environment.BG_SKY
	environment.sky = Sky.new()
	environment.sky.sky_material = ProceduralSkyMaterial.new()
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.ambient_light_color = Color(0.55, 0.64, 0.78)
	environment.ambient_light_energy = 0.65
	world.environment = environment
	add_child(world)

	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-48.0, -28.0, 0.0)
	sun.light_energy = 1.15
	sun.shadow_enabled = true
	add_child(sun)

func _build_track() -> void:
	var ground := MeshInstance3D.new()
	var ground_mesh := PlaneMesh.new()
	ground_mesh.size = Vector2(180.0, ROAD_LENGTH + 100.0)
	ground.mesh = ground_mesh
	ground.position = Vector3(0.0, -0.35, -ROAD_LENGTH * 0.5)
	ground.material_override = _material(Color(0.075, 0.22, 0.12), 0.95)
	add_child(ground)

	var road := MeshInstance3D.new()
	var road_mesh := BoxMesh.new()
	road_mesh.size = Vector3(ROAD_WIDTH, 0.5, ROAD_LENGTH)
	road.mesh = road_mesh
	road.position = Vector3(0.0, -0.05, -ROAD_LENGTH * 0.5)
	road.material_override = _material(Color(0.12, 0.13, 0.15), 0.9)
	add_child(road)

	for side in [-1.0, 1.0]:
		var barrier := MeshInstance3D.new()
		var barrier_mesh := BoxMesh.new()
		barrier_mesh.size = Vector3(0.45, 0.8, ROAD_LENGTH)
		barrier.mesh = barrier_mesh
		barrier.position = Vector3(side * (ROAD_WIDTH * 0.5 + 0.25), 0.35, -ROAD_LENGTH * 0.5)
		barrier.material_override = _material(Color(0.78, 0.8, 0.84), 0.55)
		add_child(barrier)

	for index in range(1, 42):
		var dash := MeshInstance3D.new()
		var dash_mesh := BoxMesh.new()
		dash_mesh.size = Vector3(0.22, 0.025, 4.0)
		dash.mesh = dash_mesh
		dash.position = Vector3(0.0, 0.215, -float(index) * 10.0)
		dash.material_override = _material(Color(0.92, 0.91, 0.82), 0.65)
		add_child(dash)

func _build_car() -> void:
	car = Node3D.new()
	car.position = Vector3(0.0, 0.65, -5.0)
	add_child(car)

	var body := MeshInstance3D.new()
	var body_mesh := BoxMesh.new()
	body_mesh.size = Vector3(2.0, 0.65, 4.0)
	body.mesh = body_mesh
	body.position.y = 0.15
	body.material_override = _material(Color(0.04, 0.34, 0.88), 0.28)
	car.add_child(body)

	var cabin := MeshInstance3D.new()
	var cabin_mesh := BoxMesh.new()
	cabin_mesh.size = Vector3(1.55, 0.62, 1.8)
	cabin.mesh = cabin_mesh
	cabin.position = Vector3(0.0, 0.72, 0.25)
	cabin.material_override = _material(Color(0.055, 0.09, 0.14), 0.12)
	car.add_child(cabin)

	for x in [-0.92, 0.92]:
		for z in [-1.25, 1.25]:
			var wheel := MeshInstance3D.new()
			var wheel_mesh := CylinderMesh.new()
			wheel_mesh.top_radius = 0.38
			wheel_mesh.bottom_radius = 0.38
			wheel_mesh.height = 0.24
			wheel.mesh = wheel_mesh
			wheel.rotation_degrees.z = 90.0
			wheel.position = Vector3(x, -0.12, z)
			wheel.material_override = _material(Color(0.025, 0.025, 0.03), 0.98)
			car.add_child(wheel)

	camera = Camera3D.new()
	camera.position = Vector3(0.0, 5.2, 11.5)
	camera.rotation_degrees = Vector3(-17.0, 0.0, 0.0)
	camera.current = true
	car.add_child(camera)

func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	var panel := PanelContainer.new()
	panel.position = Vector2(24.0, 24.0)
	layer.add_child(panel)
	speed_label = Label.new()
	speed_label.text = "ASTRION RACING  |  0 km/h"
	speed_label.add_theme_font_size_override("font_size", 22)
	panel.add_child(speed_label)

func _process(delta: float) -> void:
	var throttle := Input.get_action_strength("accelerate")
	var brake_input := Input.get_action_strength("brake")
	var steer_input := Input.get_action_strength("steer_right") - Input.get_action_strength("steer_left")

	if throttle > 0.0:
		speed = minf(speed + ACCELERATION * throttle * delta, MAX_SPEED)
	elif brake_input > 0.0:
		speed = move_toward(speed, -MAX_SPEED * 0.25, BRAKE_POWER * brake_input * delta)
	else:
		speed = move_toward(speed, 0.0, 10.0 * delta)

	steering = move_toward(steering, steer_input, 4.0 * delta)
	car.position.z -= speed * delta * 0.22
	car.position.x = clampf(car.position.x + steering * (0.8 + absf(speed) / MAX_SPEED) * delta * 8.0, -6.5, 6.5)
	car.rotation.y = lerpf(car.rotation.y, -steering * 0.16, 5.0 * delta)

	if car.position.z < -ROAD_LENGTH + 12.0:
		car.position.z = -5.0

	speed_label.text = "ASTRION RACING  |  %d km/h" % int(absf(speed) * 3.6)

func _material(color: Color, roughness: float) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = roughness
	return material
