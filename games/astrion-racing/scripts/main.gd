extends Node3D

## First playable foundation: procedural track, placeholder car and chase camera.
## The scene intentionally uses primitives until original art assets are ready.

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
var world_environment: Environment
var sun: DirectionalLight3D
var pause_button: Button
var paused := false
var touch_accelerate := false
var touch_brake := false
var touch_left := false
var touch_right := false
var selected_quality := 0

func _ready() -> void:
	_build_world()
	_build_track()
	_build_car()
	_build_hud()
	_apply_quality(_resolve_auto_quality())

func _build_world() -> void:
	var world := WorldEnvironment.new()
	world_environment = Environment.new()
	world_environment.background_mode = Environment.BG_SKY
	world_environment.sky = Sky.new()
	world_environment.sky.sky_material = ProceduralSkyMaterial.new()
	world_environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	world_environment.ambient_light_color = Color(0.55, 0.64, 0.78)
	world_environment.ambient_light_energy = 0.65
	world.environment = world_environment
	add_child(world)

	sun = DirectionalLight3D.new()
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

	var hud := Control.new()
	hud.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(hud)

	var info_panel := PanelContainer.new()
	info_panel.position = Vector2(24.0, 24.0)
	info_panel.custom_minimum_size = Vector2(300.0, 52.0)
	hud.add_child(info_panel)

	var info_column := VBoxContainer.new()
	info_panel.add_child(info_column)
	speed_label = Label.new()
	speed_label.text = "ASTRION RACING  |  0 km/h"
	speed_label.add_theme_font_size_override("font_size", 22)
	info_column.add_child(speed_label)

	var top_bar := HBoxContainer.new()
	top_bar.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	top_bar.position = Vector2(-390.0, 24.0)
	top_bar.size = Vector2(366.0, 48.0)
	hud.add_child(top_bar)

	var quality_selector := OptionButton.new()
	quality_selector.custom_minimum_size = Vector2(150.0, 44.0)
	quality_selector.add_item("Auto quality", 0)
	quality_selector.add_item("Performance", 1)
	quality_selector.add_item("Balanced", 2)
	quality_selector.add_item("Ultra", 3)
	quality_selector.selected = 0
	quality_selector.item_selected.connect(_on_quality_selected)
	top_bar.add_child(quality_selector)

	pause_button = Button.new()
	pause_button.text = "Pause"
	pause_button.custom_minimum_size = Vector2(92.0, 44.0)
	pause_button.pressed.connect(_toggle_pause)
	top_bar.add_child(pause_button)

	var restart_button := Button.new()
	restart_button.text = "Restart"
	restart_button.custom_minimum_size = Vector2(92.0, 44.0)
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
	pedal_group.offset_left = -224.0
	pedal_group.offset_top = -112.0
	pedal_group.offset_right = -24.0
	pedal_group.offset_bottom = -20.0
	hud.add_child(pedal_group)
	_add_hold_button(pedal_group, "Brake", _set_touch_brake)
	_add_hold_button(pedal_group, "GO", _set_touch_accelerate)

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

func _on_quality_selected(index: int) -> void:
	selected_quality = index
	_apply_quality(_resolve_auto_quality() if index == 0 else index)

func _resolve_auto_quality() -> int:
	# Conservative mobile default; the current A07 is a test device, not a graphics ceiling.
	return 1 if OS.get_name() == "Android" else 2

func _apply_quality(profile: int) -> void:
	# Performance avoids real-time directional shadows; higher profiles enable them.
	sun.shadow_enabled = profile >= 2
	world_environment.ambient_light_energy = 0.8 if profile == 1 else 0.65 if profile == 2 else 0.72

func _toggle_pause() -> void:
	paused = not paused
	pause_button.text = "Resume" if paused else "Pause"

func _restart_race() -> void:
	get_tree().reload_current_scene()

func _process(delta: float) -> void:
	if paused:
		return

	var throttle := maxf(Input.get_action_strength("accelerate"), 1.0 if touch_accelerate else 0.0)
	var brake_input := maxf(Input.get_action_strength("brake"), 1.0 if touch_brake else 0.0)
	var steer_input := Input.get_action_strength("steer_right") - Input.get_action_strength("steer_left")
	steer_input = clampf(steer_input + (1.0 if touch_right else 0.0) - (1.0 if touch_left else 0.0), -1.0, 1.0)

	if throttle > 0.0:
		speed = minf(speed + ACCELERATION * throttle * delta, MAX_SPEED)
	elif brake_input > 0.0:
		speed = move_toward(speed, -MAX_SPEED * 0.25, BRAKE_POWER * brake_input * delta)
	else:
		speed = move_toward(speed, 0.0, 10.0 * delta)

	steering = move_toward(steering, steer_input, STEERING_RATE * 2.0 * delta)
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
