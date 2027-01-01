extends Node3D

## Interactive, mobile-friendly inspection studio for the ASTRION Spectral GT RS.
## Drag to orbit, use the mouse wheel to zoom, and use the on-screen controls.

const MODEL_PART_COUNT := 6
const MODEL_PART_PREFIX := "res://assets/vehicles/spectral_gt_rs_game_ready.part"
const MODEL_PART_SUFFIX := ".b64"

var inspection_root: Node3D
var turntable_root: Node3D
var camera: Camera3D
var default_camera_target := Vector3(0.0, 0.25, 0.0)
var camera_target := Vector3(0.0, 0.25, 0.0)
var vehicle_height := 0.0
var vehicle_ground_offset := 0.0
var yaw := 2.25
var pitch := 0.34
var orbit_radius := 7.7
var default_orbit_radius := 7.7
var dragging := false
var auto_rotate := false
var status_label: Label
var auto_button: Button
var xray_button: Button
var model_loaded := false
var paint_surfaces_tuned := 0
var aero_surfaces_tuned := 0
var touch_points: Dictionary = {}
var pinch_distance := 0.0
var detail_zoomed := false
var detail_restore_radius := 7.7
var orbit_velocity := Vector2.ZERO
var left_door_ctrl: Node3D
var right_door_ctrl: Node3D
var hood_service_ctrl: Node3D
var door_button: Button
var hood_button: Button
var focus_panel: PanelContainer
var systems_toggle_button: Button
var door_tween: Tween
var hood_tween: Tween
var showcase_tween: Tween
var showcase_active := false
var showcase_button: Button
var doors_open := false
var hood_open := false
const DOOR_OPEN_ANGLE := 0.84
const HOOD_OPEN_ANGLE := 0.61

func _ready() -> void:
	_build_environment()
	turntable_root = Node3D.new()
	turntable_root.name = "INFERNO_360_ROTATING_TURNTABLE"
	add_child(turntable_root)
	_build_stage()
	_build_car()
	_build_camera()
	_build_interface()
	_update_camera()

func _build_environment() -> void:
	var world := WorldEnvironment.new()
	world.name = "Premium_Reflection_Environment"
	var environment := Environment.new()
	var studio_sky := Sky.new()
	var sky_material := ProceduralSkyMaterial.new()
	# A restrained cool-to-neutral studio gradient gives metallic paint a
	# continuous reflection field instead of isolated, blown-out point glints.
	sky_material.sky_top_color = Color(0.16, 0.21, 0.30)
	sky_material.sky_horizon_color = Color(0.48, 0.52, 0.59)
	sky_material.ground_bottom_color = Color(0.025, 0.032, 0.046)
	sky_material.ground_horizon_color = Color(0.12, 0.14, 0.18)
	sky_material.sun_angle_max = 8.0
	sky_material.sun_curve = 0.035
	studio_sky.sky_material = sky_material
	environment.background_mode = Environment.BG_SKY
	environment.sky = studio_sky
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	environment.ambient_light_energy = 1.58
	environment.ambient_light_sky_contribution = 1.0
	environment.reflected_light_source = Environment.REFLECTION_SOURCE_BG
	environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	environment.tonemap_exposure = 1.06
	environment.tonemap_white = 6.0
	world.environment = environment
	add_child(world)

	# A one-shot local probe captures the studio softboxes and stage into a
	# reflection cubemap. It improves metallic paint response without a costly
	# continuously-updated probe on mobile hardware.
	var reflection_probe := ReflectionProbe.new()
	reflection_probe.name = "INFERNO_R_Studio_Reflection_Probe"
	reflection_probe.size = Vector3(15.0, 7.0, 15.0)
	reflection_probe.origin_offset = Vector3(0.0, 1.0, 0.0)
	reflection_probe.max_distance = 18.0
	reflection_probe.intensity = 0.82
	reflection_probe.blend_distance = 2.0
	reflection_probe.box_projection = true
	# Capture the dedicated softbox layer while keeping those panels invisible to the inspection camera.
	reflection_probe.cull_mask = 3
	reflection_probe.update_mode = ReflectionProbe.UPDATE_ONCE
	add_child(reflection_probe)

	_add_reflection_softbox("Overhead_Softbox_Reflection", Vector3(0.0, 4.8, -0.2), Vector2(5.6, 2.2), Color(0.72, 0.82, 1.0), 1.4, Vector3(-90.0, 0.0, 0.0))
	_add_reflection_softbox("Left_Strip_Softbox_Reflection", Vector3(-3.0, 2.2, 0.0), Vector2(3.8, 0.72), Color(0.45, 0.62, 1.0), 1.05, Vector3(0.0, 0.0, -90.0))
	_add_reflection_softbox("Right_Strip_Softbox_Reflection", Vector3(3.0, 2.1, 0.0), Vector2(3.8, 0.72), Color(1.0, 0.32, 0.26), 1.0, Vector3(0.0, 0.0, 90.0))

	var key := DirectionalLight3D.new()
	key.name = "Softbox_Key"
	key.rotation_degrees = Vector3(-48.0, -32.0, 0.0)
	key.light_color = Color(0.88, 0.90, 1.0)
	key.light_energy = 2.05
	key.shadow_enabled = false
	key.directional_shadow_max_distance = 18.0
	add_child(key)

	_add_area_light("Cool_Rim", Vector3(-4.0, 3.2, -2.8), Color(0.42, 0.54, 0.72), 1.2, 8.0)
	_add_area_light("Warm_Fill", Vector3(3.5, 2.2, 3.2), Color(1.0, 0.48, 0.42), 1.15, 8.0)
	_add_area_light("Front_Fill", Vector3(-3.2, 2.0, 2.4), Color(1.0, 0.68, 0.62), 1.35, 7.5)
	_add_area_light("Roof_Softbox", Vector3(0.0, 5.0, 0.0), Color(0.88, 0.91, 1.0), 1.42, 9.0)

func _add_reflection_softbox(panel_name: String, at: Vector3, panel_size: Vector2, tint: Color, energy: float, rotation_degrees: Vector3) -> void:
	var panel := MeshInstance3D.new()
	panel.name = panel_name
	var quad := QuadMesh.new()
	quad.size = panel_size
	panel.mesh = quad
	var material := StandardMaterial3D.new()
	material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	material.albedo_color = tint
	material.emission_enabled = true
	material.emission = tint
	material.emission_energy_multiplier = energy
	material.roughness = 1.0
	panel.material_override = material
	panel.layers = 2
	panel.position = at
	panel.rotation_degrees = rotation_degrees
	add_child(panel)

func _add_area_light(light_name: String, at: Vector3, tint: Color, energy: float, radius: float) -> void:
	var light := OmniLight3D.new()
	light.name = light_name
	light.position = at
	light.light_color = tint
	light.light_energy = energy
	light.omni_range = radius
	light.omni_attenuation = 1.35
	light.shadow_enabled = false
	add_child(light)

func _build_stage() -> void:
	var floor_mesh := MeshInstance3D.new()
	floor_mesh.name = "Studio_Floor"
	var floor := PlaneMesh.new()
	floor.size = Vector2(32.0, 32.0)
	floor_mesh.mesh = floor
	var floor_material := StandardMaterial3D.new()
	floor_material.albedo_color = Color(0.025, 0.034, 0.052)
	floor_material.metallic = 0.28
	floor_material.roughness = 0.32
	floor_mesh.material_override = floor_material
	floor_mesh.position.y = -0.13
	add_child(floor_mesh)

	var plinth := MeshInstance3D.new()
	plinth.name = "Display_Plinth"
	var cylinder := CylinderMesh.new()
	cylinder.top_radius = 3.45
	cylinder.bottom_radius = 3.55
	cylinder.height = 0.16
	cylinder.radial_segments = 96
	plinth.mesh = cylinder
	var plinth_material := StandardMaterial3D.new()
	plinth_material.albedo_color = Color(0.035, 0.025, 0.032)
	plinth_material.metallic = 0.68
	plinth_material.roughness = 0.24
	plinth.material_override = plinth_material
	plinth.position.y = -0.045
	turntable_root.add_child(plinth)

	var accent_ring := MeshInstance3D.new()
	accent_ring.name = "Inferno_Stage_Accent_Ring"
	var ring_mesh := TorusMesh.new()
	ring_mesh.inner_radius = 3.48
	ring_mesh.outer_radius = 3.54
	ring_mesh.rings = 96
	ring_mesh.ring_segments = 8
	accent_ring.mesh = ring_mesh
	var ring_material := StandardMaterial3D.new()
	ring_material.albedo_color = Color(0.72, 0.012, 0.035)
	ring_material.emission_enabled = true
	ring_material.emission = Color(1.0, 0.015, 0.035)
	ring_material.emission_energy_multiplier = 1.35
	ring_material.metallic = 0.55
	ring_material.roughness = 0.22
	accent_ring.material_override = ring_material
	accent_ring.position.y = 0.045
	turntable_root.add_child(accent_ring)

func _load_vehicle_model() -> Node3D:
	var encoded := ""
	for part_index in range(MODEL_PART_COUNT):
		var part_path := MODEL_PART_PREFIX + "%02d" % (part_index + 1) + MODEL_PART_SUFFIX
		var part_text := FileAccess.get_file_as_string(part_path)
		if part_text.is_empty():
			push_error("Spectral GT RS data chunk missing: " + part_path)
			return null
		encoded += part_text
	var bytes := Marshalls.base64_to_raw(encoded)
	if bytes.is_empty():
		push_error("Spectral GT RS model data could not be decoded.")
		return null
	var document := GLTFDocument.new()
	var state := GLTFState.new()
	var parse_error := document.append_from_buffer(bytes, "res://assets/vehicles/", state)
	if parse_error != OK:
		push_error("Spectral GT RS GLB import failed: " + error_string(parse_error))
		return null
	return document.generate_scene(state) as Node3D

func _sculpt_studio_body_surfaces(model: Node3D) -> void:
	# Reshape the actual shell geometry: a tapered low nose, tighter tail,
	# narrower upper shoulders and fuller wheel-arch haunches. Source GLB
	# longitudinal axis is +X; these coordinates are shared with the studio.
	for node_name in ["BODY_Shell_Hero", "CABIN_Roof_Shell"]:
		var body_part := model.find_child(node_name, true, false) as MeshInstance3D
		if body_part == null or body_part.mesh == null:
			continue
		var source_mesh := body_part.mesh
		var sculpted_mesh := ArrayMesh.new()
		for surface_index in range(source_mesh.get_surface_count()):
			var arrays := source_mesh.surface_get_arrays(surface_index)
			var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
			if vertices.is_empty():
				continue
			var sculpted := PackedVector3Array()
			sculpted.resize(vertices.size())
			for vertex_index in range(vertices.size()):
				var point := vertices[vertex_index]
				var longitudinal := clampf((absf(point.x) - 0.48) / 1.98, 0.0, 1.0)
				var taper := longitudinal * longitudinal * (3.0 - 2.0 * longitudinal)
				var end_taper := 0.19 if point.x > 0.0 else 0.115
				var width_factor := 1.0 - end_taper * taper
				var front_haunch := exp(-pow((point.x - 1.34) / 0.38, 2.0))
				var rear_haunch := exp(-pow((point.x + 1.34) / 0.42, 2.0))
				width_factor += 0.075 * front_haunch + 0.085 * rear_haunch
				var upper_ratio := clampf((point.y - 0.62) / 0.78, 0.0, 1.0)
				width_factor *= 1.0 - 0.075 * upper_ratio * upper_ratio
				point.z *= width_factor
				if node_name == "BODY_Shell_Hero":
					var nose_drop := 0.065 * smoothstep(0.78, 2.42, point.x)
					var tail_drop := 0.025 * smoothstep(0.85, 2.42, -point.x)
					point.y -= (nose_drop + tail_drop) * clampf((point.y - 0.64) / 0.30, 0.0, 1.0)
				else:
					point.y -= 0.035 * clampf((point.y - 1.12) / 0.31, 0.0, 1.0)
				sculpted[vertex_index] = point
			arrays[Mesh.ARRAY_VERTEX] = sculpted
			# Vertex deformation invalidates the GLB's original normals. Rebuild
			# smooth normals from the sculpted positions to prevent black facets
			# and lighting seams across the hood, shoulders, and roof.
			arrays[Mesh.ARRAY_NORMAL] = PackedVector3Array()
			arrays[Mesh.ARRAY_TANGENT] = PackedFloat32Array()
			var rebuilt_surface := SurfaceTool.new()
			rebuilt_surface.create_from_arrays(arrays, source_mesh.surface_get_primitive_type(surface_index))
			rebuilt_surface.generate_normals()
			var rebuilt_mesh := rebuilt_surface.commit()
			var rebuilt_arrays := rebuilt_mesh.surface_get_arrays(0)
			sculpted_mesh.add_surface_from_arrays(source_mesh.surface_get_primitive_type(surface_index), rebuilt_arrays)
			var source_material := source_mesh.surface_get_material(surface_index)
			if source_material != null:
				sculpted_mesh.surface_set_material(sculpted_mesh.get_surface_count() - 1, source_material)
		if sculpted_mesh.get_surface_count() > 0:
			body_part.mesh = sculpted_mesh

func _build_car() -> void:
	inspection_root = Node3D.new()
	inspection_root.name = "ASTRION_INFERNO_R_360"
	turntable_root.add_child(inspection_root)
	var model := _load_vehicle_model()
	if model == null:
		return
	model.name = "Spectral_GT_RS_Model"
	model.rotation.y = PI * 0.5
	_sculpt_studio_body_surfaces(model)
	inspection_root.add_child(model)
	_tune_paint(model)
	_tune_signature_details(model)
	var headrest_trim := StandardMaterial3D.new()
	headrest_trim.albedo_color = Color(0.045, 0.052, 0.065)
	headrest_trim.metallic = 0.12
	headrest_trim.roughness = 0.84
	for headrest_name in ["Driver_Headrest", "Passenger_Headrest"]:
		var headrest := model.find_child(headrest_name, true, false) as Node3D
		if headrest != null:
			headrest.position.y -= 0.42
			headrest.scale *= 0.68
			if headrest is MeshInstance3D:
				(headrest as MeshInstance3D).material_override = headrest_trim
			for headrest_mesh in headrest.find_children("*", "MeshInstance3D", true, false):
				(headrest_mesh as MeshInstance3D).material_override = headrest_trim
	left_door_ctrl = model.find_child("DOOR_L_CTRL", true, false) as Node3D
	right_door_ctrl = model.find_child("DOOR_R_CTRL", true, false) as Node3D
	hood_service_ctrl = model.find_child("HOOD_SERVICE_CTRL", true, false) as Node3D
	_center_model(model)
	_build_inferno_exhaust_details(model)
	_build_inferno_signature_package()
	model_loaded = true

func _build_inferno_exhaust_details(model: Node3D) -> void:
	# Build each outlet explicitly so the studio's actual GLTF model owns the
	# same twin titanium/ceramic/red-ring exhaust package as the race car.
	var titanium_material := StandardMaterial3D.new()
	titanium_material.albedo_color = Color(0.34, 0.39, 0.46)
	titanium_material.metallic = 0.94
	titanium_material.roughness = 0.2
	var ceramic_material := StandardMaterial3D.new()
	ceramic_material.albedo_color = Color(0.008, 0.01, 0.014)
	ceramic_material.metallic = 0.35
	ceramic_material.roughness = 0.32
	var red_ring_material := StandardMaterial3D.new()
	red_ring_material.albedo_color = Color(0.72, 0.018, 0.035)
	red_ring_material.metallic = 0.68
	red_ring_material.roughness = 0.22

	for side_index in range(2):
		var side := -1.0 if side_index == 0 else 1.0
		var suffix := "_L" if side_index == 0 else "_R"

		var titanium_outlet := MeshInstance3D.new()
		titanium_outlet.name = "ASTRIONInfernoRTitaniumExhaust" + suffix
		var titanium_mesh := CylinderMesh.new()
		titanium_mesh.top_radius = 0.17
		titanium_mesh.bottom_radius = 0.17
		titanium_mesh.height = 0.28
		titanium_mesh.radial_segments = 24
		titanium_outlet.mesh = titanium_mesh
		titanium_outlet.rotation.z = PI * 0.5
		titanium_outlet.position = Vector3(-2.08, 0.055, side * 0.55)
		titanium_outlet.material_override = titanium_material
		model.add_child(titanium_outlet)

		var ceramic_throat := MeshInstance3D.new()
		ceramic_throat.name = "ASTRIONInfernoRExhaustCeramicThroat" + suffix
		var ceramic_mesh := CylinderMesh.new()
		ceramic_mesh.top_radius = 0.112
		ceramic_mesh.bottom_radius = 0.112
		ceramic_mesh.height = 0.286
		ceramic_mesh.radial_segments = 24
		ceramic_throat.mesh = ceramic_mesh
		ceramic_throat.rotation.z = PI * 0.5
		ceramic_throat.position = Vector3(-2.105, 0.055, side * 0.55)
		ceramic_throat.material_override = ceramic_material
		model.add_child(ceramic_throat)

		var red_inner_ring := MeshInstance3D.new()
		red_inner_ring.name = "ASTRIONInfernoRExhaustRedInnerRing" + suffix
		var ring_mesh := CylinderMesh.new()
		ring_mesh.top_radius = 0.116
		ring_mesh.bottom_radius = 0.116
		ring_mesh.height = 0.018
		ring_mesh.radial_segments = 24
		red_inner_ring.mesh = ring_mesh
		red_inner_ring.rotation.z = PI * 0.5
		red_inner_ring.position = Vector3(-2.225, 0.055, side * 0.55)
		red_inner_ring.material_override = red_ring_material
		model.add_child(red_inner_ring)

func _tune_paint(model: Node3D) -> void:
	for node in model.find_children("*", "MeshInstance3D", true, false):
		var mesh_instance := node as MeshInstance3D
		if mesh_instance.mesh == null:
			continue
		for surface_index in range(mesh_instance.mesh.get_surface_count()):
			var source := mesh_instance.get_active_material(surface_index)
			if not source is StandardMaterial3D:
				continue
			var material := source as StandardMaterial3D
			if material.resource_name == "Spectral Blue — Clearcoat":
				var tuned := material.duplicate() as StandardMaterial3D
				# The renderer smoke capture showed the old finish reading almost black
				# at phone scale. Raise red pigment and reduce metallic absorption so
				# the signature finish remains unmistakably red without clipped glints.
				tuned.albedo_color = Color(0.82, 0.018, 0.038, material.albedo_color.a)
				tuned.metallic = 0.36
				tuned.roughness = 0.24
				tuned.clearcoat_enabled = true
				tuned.clearcoat = 0.68
				tuned.clearcoat_roughness = 0.2
				tuned.metallic_specular = 0.5
				tuned.distance_fade_mode = BaseMaterial3D.DISTANCE_FADE_DISABLED
				mesh_instance.set_surface_override_material(surface_index, tuned)
				paint_surfaces_tuned += 1

func _tune_signature_details(model: Node3D) -> void:
	var caliper_material := StandardMaterial3D.new()
	caliper_material.albedo_color = Color(0.78, 0.018, 0.045)
	caliper_material.metallic = 0.72
	caliper_material.roughness = 0.22
	caliper_material.clearcoat_enabled = true
	caliper_material.clearcoat = 0.85
	caliper_material.clearcoat_roughness = 0.16
	var carbon_aero_material := StandardMaterial3D.new()
	carbon_aero_material.albedo_color = Color(0.012, 0.016, 0.024)
	carbon_aero_material.metallic = 0.24
	carbon_aero_material.roughness = 0.46
	carbon_aero_material.clearcoat_enabled = true
	carbon_aero_material.clearcoat = 0.38
	carbon_aero_material.clearcoat_roughness = 0.34
	# Distinct physically based finishes keep the wheel assembly readable:
	# low-gloss rubber, satin forged alloy, and a darker ventilated rotor face.
	var tire_rubber := StandardMaterial3D.new()
	tire_rubber.albedo_color = Color(0.018, 0.021, 0.026)
	tire_rubber.metallic = 0.0
	tire_rubber.roughness = 0.92
	var forged_alloy := StandardMaterial3D.new()
	forged_alloy.albedo_color = Color(0.38, 0.43, 0.50)
	forged_alloy.metallic = 0.88
	forged_alloy.roughness = 0.27
	forged_alloy.clearcoat_enabled = true
	forged_alloy.clearcoat = 0.24
	forged_alloy.clearcoat_roughness = 0.22
	var brake_rotor := StandardMaterial3D.new()
	brake_rotor.albedo_color = Color(0.22, 0.25, 0.29)
	brake_rotor.metallic = 0.91
	brake_rotor.roughness = 0.38
	var glass_finish := StandardMaterial3D.new()
	glass_finish.albedo_color = Color(0.018, 0.034, 0.052, 0.42)
	glass_finish.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass_finish.metallic = 0.28
	glass_finish.roughness = 0.12
	glass_finish.clearcoat_enabled = true
	glass_finish.clearcoat = 1.0
	glass_finish.clearcoat_roughness = 0.08
	var wheel_detail_alloy := StandardMaterial3D.new()
	wheel_detail_alloy.albedo_color = Color(0.56, 0.61, 0.68)
	wheel_detail_alloy.metallic = 0.92
	wheel_detail_alloy.roughness = 0.2
	wheel_detail_alloy.clearcoat_enabled = true
	wheel_detail_alloy.clearcoat = 0.3
	wheel_detail_alloy.clearcoat_roughness = 0.16
	var sidewall_rubber := StandardMaterial3D.new()
	sidewall_rubber.albedo_color = Color(0.032, 0.036, 0.042)
	sidewall_rubber.metallic = 0.0
	sidewall_rubber.roughness = 0.96
	for node in model.find_children("*", "MeshInstance3D", true, false):
		var mesh_instance := node as MeshInstance3D
		if mesh_instance.mesh == null:
			continue
		if "Brake_Caliper" in mesh_instance.name:
			mesh_instance.material_override = caliper_material
			paint_surfaces_tuned += 1
		elif "Brake_Disc" in mesh_instance.name:
			mesh_instance.material_override = brake_rotor
		elif "Brake_Hat" in mesh_instance.name or "Spoke_" in mesh_instance.name or "Hub" in mesh_instance.name:
			mesh_instance.material_override = wheel_detail_alloy
		elif "Sidewall_Bead" in mesh_instance.name:
			mesh_instance.material_override = sidewall_rubber
		elif "Tire" in mesh_instance.name:
			mesh_instance.material_override = tire_rubber
		elif "Rim" in mesh_instance.name or "Wheel_Face" in mesh_instance.name:
			mesh_instance.material_override = forged_alloy
		elif ("Glass" in mesh_instance.name or "Windshield" in mesh_instance.name) and not mesh_instance.name.contains("Display"):
			mesh_instance.material_override = glass_finish
		elif (mesh_instance.name == "Active_Wing_Blade" or mesh_instance.name.begins_with("Wing_") or
			mesh_instance.name.begins_with("Hood_Vent_") or mesh_instance.name in ["Front_Splitter", "Rear_Diffuser", "L_Side_Skirt", "R_Side_Skirt"]):
			mesh_instance.material_override = carbon_aero_material
			aero_surfaces_tuned += 1

func _center_model(model: Node3D) -> void:
	var bounds := AABB()
	var has_bounds := false
	for node in model.find_children("*", "MeshInstance3D", true, false):
		var mesh_instance := node as MeshInstance3D
		if mesh_instance.mesh == null:
			continue
		var local_bounds := mesh_instance.get_aabb()
		for x in [local_bounds.position.x, local_bounds.end.x]:
			for y in [local_bounds.position.y, local_bounds.end.y]:
				for z in [local_bounds.position.z, local_bounds.end.z]:
					var point := model.to_local(mesh_instance.to_global(Vector3(x, y, z)))
					if not has_bounds:
						bounds = AABB(point, Vector3.ZERO)
						has_bounds = true
					else:
						bounds = bounds.expand(point)
	if has_bounds:
		var center := bounds.get_center()
		vehicle_height = bounds.size.y
		model.position -= Vector3(center.x, bounds.position.y - 0.05, center.z)
		vehicle_ground_offset = model.position.y + bounds.position.y
		default_camera_target = Vector3(0.0, vehicle_height * 0.5 + 0.05, 0.0)
		default_orbit_radius = maxf(bounds.size.x, bounds.size.z) * 1.55
		orbit_radius = default_orbit_radius
		detail_restore_radius = default_orbit_radius
		camera_target = default_camera_target

func _build_inferno_signature_package() -> void:
	# Match the race-car INFERNO R visual package in the 360-degree studio.
	var carbon := StandardMaterial3D.new()
	carbon.albedo_color = Color(0.012, 0.018, 0.027)
	carbon.metallic = 0.62
	carbon.roughness = 0.38
	carbon.clearcoat_enabled = true
	carbon.clearcoat = 0.48
	carbon.clearcoat_roughness = 0.3
	var red := StandardMaterial3D.new()
	red.albedo_color = Color(0.88, 0.012, 0.035)
	red.metallic = 0.68
	red.roughness = 0.22
	var ice := StandardMaterial3D.new()
	ice.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	ice.albedo_color = Color(0.82, 0.94, 1.0)
	ice.emission_enabled = true
	ice.emission = Color(0.48, 0.78, 1.0)
	ice.emission_energy_multiplier = 2.0
	var tail := StandardMaterial3D.new()
	tail.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	tail.albedo_color = Color(1.0, 0.02, 0.035)
	tail.emission_enabled = true
	tail.emission = Color(1.0, 0.012, 0.025)
	tail.emission_energy_multiplier = 2.5
	_add_inferno_box("INFERNO_Front_Carbon_Splitter", Vector3(2.08, 0.075, 0.48), Vector3(0.0, 0.045, -1.98), carbon)
	_add_inferno_box("INFERNO_Front_Red_Splitter_Edge", Vector3(1.86, 0.018, 0.035), Vector3(0.0, 0.088, -2.205), red)
	_add_inferno_box("INFERNO_Rear_Diffuser", Vector3(1.78, 0.12, 0.46), Vector3(0.0, 0.02, 1.94), carbon)
	for fin_index in range(5):
		_add_inferno_box("INFERNO_Diffuser_Fin_%d" % fin_index, Vector3(0.035, 0.16, 0.48), Vector3(-0.62 + float(fin_index) * 0.31, -0.045, 1.94), carbon)
	for side in [-1.0, 1.0]:
		_add_inferno_box("INFERNO_Carbon_Side_Skirt", Vector3(0.13, 0.16, 2.62), Vector3(side * 0.94, 0.075, 0.02), carbon)
		_add_inferno_box("INFERNO_Red_Side_Pinstripe", Vector3(0.025, 0.022, 2.18), Vector3(side * 1.005, 0.115, 0.04), red)
		_add_inferno_box("INFERNO_Front_Canard", Vector3(0.42, 0.045, 0.19), Vector3(side * 0.91, 0.135, -1.78), carbon)
		_add_inferno_box("INFERNO_Hood_Extractor", Vector3(0.12, 0.018, 0.43), Vector3(side * 0.34, 0.60, -1.12), carbon)
		_add_inferno_box("INFERNO_Ice_Headlight_Blade", Vector3(0.42, 0.028, 0.026), Vector3(side * 0.57, 0.415, -1.99), ice)
		if side > 0.0:
			for vent_index in range(3):
				_add_inferno_box("INFERNO_Rear_Haunch_Vent_%d" % vent_index, Vector3(0.018, 0.018, 0.22), Vector3(side * 1.035, 0.57, 1.02 + float(vent_index) * 0.13), carbon, Vector3(-12.0, 0.0, 0.0))
	# INFERNO R EVO identity details: dorsal blade, layered front aero,
	# floating side blades and a stepped rear diffuser, matching the playable car.
	_add_inferno_box("INFERNO_EVO_Dorsal_Carbon_Spine", Vector3(0.075, 0.028, 2.48), Vector3(0.0, 0.97, 0.12), carbon)
	_add_inferno_box("INFERNO_EVO_Dorsal_Red_Inlay", Vector3(0.018, 0.012, 1.92), Vector3(0.0, 0.992, 0.02), red)
	for side in [-1.0, 1.0]:
		_add_inferno_box("INFERNO_EVO_Front_Air_Curtain", Vector3(0.055, 0.29, 0.46), Vector3(side * 0.91, 0.27, -1.72), carbon, Vector3(-12.0, side * -8.0, 0.0))
		_add_inferno_box("INFERNO_EVO_Layered_Dive_Plane", Vector3(0.48, 0.035, 0.24), Vector3(side * 0.83, 0.07, -1.91), carbon, Vector3(0.0, side * -16.0, side * 5.0))
		_add_inferno_box("INFERNO_EVO_Dive_Plane_Red_Edge", Vector3(0.31, 0.012, 0.025), Vector3(side * 0.84, 0.093, -2.015), red, Vector3(0.0, side * -16.0, side * 5.0))
		_add_inferno_box("INFERNO_EVO_Floating_Side_Blade", Vector3(0.035, 0.075, 1.48), Vector3(side * 1.025, 0.40, 0.02), carbon)
		for louver_index in range(3):
			_add_inferno_box("INFERNO_EVO_Rear_Cooling_Louver_%d_%d" % [int(side), louver_index], Vector3(0.035, 0.025, 0.34), Vector3(side * 0.985, 0.64, 1.12 + float(louver_index) * 0.11), carbon, Vector3(-10.0, 0.0, side * -5.0))
	_add_inferno_box("INFERNO_EVO_Diffuser_Centre_Keel", Vector3(0.12, 0.045, 0.62), Vector3(0.0, 0.005, 1.96), red)
	for side in [-1.0, 1.0]:
		_add_inferno_box("INFERNO_EVO_Diffuser_Outer_Fence", Vector3(0.045, 0.22, 0.58), Vector3(side * 0.82, 0.005, 1.93), carbon, Vector3(-7.0, 0.0, side * 2.0))
	var side_light := StandardMaterial3D.new()
	side_light.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	side_light.albedo_color = Color(1.0, 0.018, 0.04)
	side_light.emission_enabled = true
	side_light.emission = Color(1.0, 0.006, 0.022)
	side_light.emission_energy_multiplier = 1.35
	for side in [-1.0, 1.0]:
		var light_blade := MeshInstance3D.new()
		light_blade.name = "INFERNO_EVO_Side_Light_Blade"
		var light_mesh := BoxMesh.new()
		light_mesh.size = Vector3(0.018, 0.024, 1.04)
		light_blade.mesh = light_mesh
		light_blade.position = Vector3(side * 1.044, 0.46, 0.04)
		light_blade.material_override = side_light
		inspection_root.add_child(light_blade)
	for wheel_name in ["Front_Left_Tire", "Front_Right_Tire", "Rear_Left_Tire", "Rear_Right_Tire"]:
		var tire := inspection_root.find_child(wheel_name, true, false) as Node3D
		if tire == null:
			continue
		var wheel_center := inspection_root.to_local(tire.global_position)
		var wheel_side := signf(wheel_center.x)
		var flare := MeshInstance3D.new()
		flare.name = "INFERNO_Sculpted_Wheel_Arch_" + wheel_name
		flare.mesh = _make_inferno_fender_arch_mesh(wheel_center, wheel_side)
		var body_red := StandardMaterial3D.new()
		body_red.albedo_color = Color(0.82, 0.018, 0.038)
		body_red.metallic = 0.38
		body_red.roughness = 0.24
		body_red.clearcoat_enabled = true
		body_red.clearcoat = 0.78
		body_red.clearcoat_roughness = 0.16
		flare.material_override = body_red
		inspection_root.add_child(flare)
	_add_inferno_box("INFERNO_Full_Width_Red_Tail_Light", Vector3(1.48, 0.032, 0.026), Vector3(0.0, 0.48, 2.025), tail)
	# Two-element active rear wing, matching the race vehicle's deployable aero.
	var wing_support := carbon
	for side in [-1.0, 1.0]:
		_add_inferno_box("INFERNO_Active_Wing_Swan_Neck", Vector3(0.075, 0.34, 0.11), Vector3(side * 0.62, 0.72, 1.76), wing_support)
	var wing_pivot := Node3D.new()
	wing_pivot.name = "INFERNO_Active_Wing_Pivot"
	wing_pivot.position = Vector3(0.0, 0.91, 1.76)
	inspection_root.add_child(wing_pivot)
	_add_inferno_box_to(wing_pivot, "INFERNO_Active_Wing_Main_Element", Vector3(1.9, 0.075, 0.31), Vector3(0.0, 0.015, 0.0), carbon)
	_add_inferno_box_to(wing_pivot, "INFERNO_Active_Wing_Gurney_Flap", Vector3(1.62, 0.045, 0.16), Vector3(0.0, 0.075, 0.185), carbon, Vector3(-9.0, 0.0, 0.0))
	_add_inferno_box_to(wing_pivot, "INFERNO_Active_Wing_Red_Trailing_Edge", Vector3(1.74, 0.018, 0.032), Vector3(0.0, 0.058, 0.132), red)
	_add_inferno_box_to(wing_pivot, "INFERNO_Active_Wing_Brake_Light", Vector3(1.34, 0.012, 0.018), Vector3(0.0, 0.044, 0.154), tail)
	for side in [-1.0, 1.0]:
		_add_inferno_box_to(wing_pivot, "INFERNO_Active_Wing_Endplate", Vector3(0.045, 0.22, 0.34), Vector3(side * 0.91, 0.075, 0.0), carbon)
		_add_inferno_box_to(wing_pivot, "INFERNO_Active_Wing_Endplate_Red_Slash", Vector3(0.012, 0.11, 0.018), Vector3(side * 0.938, 0.08, -0.075), red, Vector3(-18.0, 0.0, 0.0))

func _make_inferno_fender_arch_mesh(wheel_center: Vector3, side: float) -> ArrayMesh:
	var surface := SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	# Higher angular resolution removes visible faceting around the tire opening.
	var segments := 48
	var inner_x := wheel_center.x - side * 0.10
	var outer_x := wheel_center.x + side * 0.12
	var inner_radius := 0.42
	var outer_radius := 0.54
	var center_y := wheel_center.y
	var center_z := wheel_center.z
	for segment_index in range(segments):
		var a0 := PI * float(segment_index) / float(segments)
		var a1 := PI * float(segment_index + 1) / float(segments)
		var p00 := Vector3(inner_x, center_y + inner_radius * sin(a0), center_z + inner_radius * cos(a0))
		var p01 := Vector3(inner_x, center_y + inner_radius * sin(a1), center_z + inner_radius * cos(a1))
		var p10 := Vector3(outer_x, center_y + inner_radius * sin(a0), center_z + inner_radius * cos(a0))
		var p11 := Vector3(outer_x, center_y + inner_radius * sin(a1), center_z + inner_radius * cos(a1))
		var q00 := Vector3(inner_x, center_y + outer_radius * sin(a0), center_z + outer_radius * cos(a0))
		var q01 := Vector3(inner_x, center_y + outer_radius * sin(a1), center_z + outer_radius * cos(a1))
		var q10 := Vector3(outer_x, center_y + outer_radius * sin(a0), center_z + outer_radius * cos(a0))
		var q11 := Vector3(outer_x, center_y + outer_radius * sin(a1), center_z + outer_radius * cos(a1))
		for quad in [[q00, q10, q11, q01], [p00, p01, p11, p10], [p00, q00, q01, p01], [p10, p11, q11, q10]]:
			var v0: Vector3 = quad[0]
			var v1: Vector3 = quad[1]
			var v2: Vector3 = quad[2]
			var v3: Vector3 = quad[3]
			surface.add_vertex(v0)
			surface.add_vertex(v1)
			surface.add_vertex(v2)
			surface.add_vertex(v0)
			surface.add_vertex(v2)
			surface.add_vertex(v3)
			surface.add_vertex(v2)
			surface.add_vertex(v1)
			surface.add_vertex(v0)
			surface.add_vertex(v3)
			surface.add_vertex(v2)
			surface.add_vertex(v0)
	# Weld coincident vertices before normal generation so adjacent arch facets
	# share smooth normals instead of reading as individually flat polygons.
	surface.index()
	surface.generate_normals()
	return surface.commit()

func _add_inferno_box_to(parent: Node3D, part_name: String, size: Vector3, at: Vector3, material: Material, rotation_degrees: Vector3 = Vector3.ZERO) -> void:
	var part := MeshInstance3D.new()
	part.name = part_name
	var mesh := BoxMesh.new()
	mesh.size = size
	part.mesh = mesh
	part.position = at
	part.rotation_degrees = rotation_degrees
	part.material_override = material
	parent.add_child(part)

func _add_inferno_box(part_name: String, size: Vector3, at: Vector3, material: Material, rotation_degrees: Vector3 = Vector3.ZERO) -> void:
	var part := MeshInstance3D.new()
	part.name = part_name
	var mesh := BoxMesh.new()
	mesh.size = size
	part.mesh = mesh
	part.position = at
	part.rotation_degrees = rotation_degrees
	part.material_override = material
	inspection_root.add_child(part)

func _build_camera() -> void:
	camera = Camera3D.new()
	camera.name = "Inspection_Camera"
	camera.current = true
	camera.cull_mask = 1
	camera.fov = 38.0
	add_child(camera)

func _build_interface() -> void:
	var layer := CanvasLayer.new()
	layer.name = "Car_Studio_UI"
	add_child(layer)
	var focus_x: float = maxf(24.0, float(get_viewport().size.x) - 170.0)

	var title := Label.new()
	title.text = "ASTRION  /  INFERNO R"
	title.position = Vector2(24.0, 20.0)
	title.add_theme_font_size_override("font_size", 21)
	title.add_theme_color_override("font_color", Color(1.0, 0.78, 0.80))
	layer.add_child(title)

	status_label = Label.new()
	status_label.text = ("INFERNO R EVO  •  %d PAINT SURFACES  •  %d CARBON AERO" % [paint_surfaces_tuned, aero_surfaces_tuned]) if model_loaded and paint_surfaces_tuned > 0 else ("MODEL LOADED  •  PAINT SLOT NOT FOUND" if model_loaded else "MODEL LOAD FAILED  •  CHECK VEHICLE ASSET")
	status_label.position = Vector2(26.0, 51.0)
	status_label.add_theme_font_size_override("font_size", 12)
	status_label.add_theme_color_override("font_color", Color(1.0, 0.24, 0.30))
	layer.add_child(status_label)

	auto_button = Button.new()
	auto_button.text = "STOP ROTATION"
	auto_button.position = Vector2(24.0, 92.0)
	auto_button.custom_minimum_size = Vector2(132.0, 42.0)
	auto_button.pressed.connect(_toggle_auto_rotate)
	layer.add_child(auto_button)
	showcase_button = Button.new()
	showcase_button.name = "CinematicShowcaseButton"
	showcase_button.text = "SHOWCASE MODE"
	showcase_button.position = Vector2(focus_x, 20.0)
	showcase_button.custom_minimum_size = Vector2(150.0, 42.0)
	showcase_button.pressed.connect(_toggle_showcase)
	auto_rotate = true
	layer.add_child(showcase_button)

	var back_button := Button.new()
	back_button.text = "RACE  ▶"
	back_button.position = Vector2(24.0, 144.0)
	back_button.custom_minimum_size = Vector2(132.0, 42.0)
	back_button.pressed.connect(_return_to_race)
	layer.add_child(back_button)

	var step_button := Button.new()
	step_button.text = "STEP VIEW 90°"
	step_button.position = Vector2(166.0, 144.0)
	step_button.custom_minimum_size = Vector2(122.0, 42.0)
	step_button.pressed.connect(_step_view)
	layer.add_child(step_button)

	_add_view_button(layer, "FRONT", Vector2(24.0, 198.0), "front")
	_add_view_button(layer, "SIDE", Vector2(98.0, 198.0), "side")
	_add_view_button(layer, "REAR", Vector2(172.0, 198.0), "rear")
	_add_view_button(layer, "TOP", Vector2(246.0, 198.0), "top")

	xray_button = Button.new()
	xray_button.name = "XRayDetailButton"
	xray_button.text = "X-RAY DETAIL"
	xray_button.position = Vector2(24.0, 250.0)
	xray_button.custom_minimum_size = Vector2(150.0, 42.0)
	xray_button.pressed.connect(_toggle_xray)
	layer.add_child(xray_button)

	var detail_button := Button.new()
	detail_button.name = "DetailZoomButton"
	detail_button.text = "DETAIL ZOOM"
	detail_button.position = Vector2(24.0, 302.0)
	detail_button.custom_minimum_size = Vector2(150.0, 42.0)
	detail_button.pressed.connect(_toggle_detail_zoom)
	layer.add_child(detail_button)

	door_button = Button.new()
	door_button.name = "DoorToggleButton"
	door_button.text = "OPEN DOORS"
	door_button.position = Vector2(182.0, 250.0)
	door_button.custom_minimum_size = Vector2(122.0, 42.0)
	door_button.disabled = left_door_ctrl == null or right_door_ctrl == null
	door_button.pressed.connect(_toggle_doors)
	layer.add_child(door_button)

	hood_button = Button.new()
	hood_button.name = "HoodToggleButton"
	hood_button.text = "OPEN HOOD"
	hood_button.position = Vector2(182.0, 302.0)
	hood_button.custom_minimum_size = Vector2(122.0, 42.0)
	hood_button.disabled = hood_service_ctrl == null
	hood_button.pressed.connect(_toggle_hood)
	layer.add_child(hood_button)

	var reset_button := Button.new()
	reset_button.text = "RESET VIEW"
	reset_button.position = Vector2(166.0, 92.0)
	reset_button.custom_minimum_size = Vector2(122.0, 42.0)
	reset_button.pressed.connect(_reset_view)
	layer.add_child(reset_button)

	systems_toggle_button = Button.new()
	systems_toggle_button.name = "SystemsToggleButton"
	systems_toggle_button.text = "SYSTEMS"
	systems_toggle_button.position = Vector2(focus_x, 72.0)
	systems_toggle_button.custom_minimum_size = Vector2(148.0, 38.0)
	systems_toggle_button.pressed.connect(_toggle_focus_panel)
	layer.add_child(systems_toggle_button)

	focus_panel = PanelContainer.new()
	focus_panel.name = "SystemInspectionPanel"
	focus_panel.position = Vector2(focus_x, 116.0)
	focus_panel.custom_minimum_size = Vector2(148.0, 188.0)
	focus_panel.visible = false
	layer.add_child(focus_panel)
	var focus_column := VBoxContainer.new()
	focus_column.name = "SystemInspectionButtons"
	focus_column.add_theme_constant_override("separation", 5)
	focus_panel.add_child(focus_column)
	var systems_label := Label.new()
	systems_label.text = "SYSTEM INSPECTION"
	systems_label.add_theme_font_size_override("font_size", 11)
	systems_label.add_theme_color_override("font_color", Color(1.0, 0.42, 0.46))
	focus_column.add_child(systems_label)
	_add_focus_button(focus_column, "COCKPIT", "Cockpit_Floor", 2.8, -1.15, 0.16)
	_add_focus_button(focus_column, "ENGINE", "Engine_Bay_Core", 2.6, -1.15, 0.12)
	_add_focus_button(focus_column, "BRAKES", "Front_Left_Brake_Disc", 1.9, -1.15, 0.12)
	_add_focus_button(focus_column, "SUSPENSION", "Front_Left_Damper", 2.0, -1.15, 0.12)

	var footer := Label.new()
	footer.text = "ONE CAR. EVERY ANGLE. BUILT FOR ASTRION."
	footer.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
	footer.offset_left = 24.0
	footer.offset_right = -24.0
	footer.offset_top = -42.0
	footer.offset_bottom = -18.0
	footer.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	footer.add_theme_font_size_override("font_size", 12)
	footer.add_theme_color_override("font_color", Color(0.58, 0.70, 0.86))
	layer.add_child(footer)

func _add_view_button(layer: CanvasLayer, label_text: String, at: Vector2, view_name: String) -> void:
	var view_button := Button.new()
	view_button.name = "ViewPreset_" + label_text
	view_button.text = label_text
	view_button.position = at
	view_button.custom_minimum_size = Vector2(68.0, 42.0)
	view_button.pressed.connect(_set_view.bind(view_name))
	layer.add_child(view_button)

func _add_focus_button(parent: Node, label_text: String, node_name: String, radius: float, focus_yaw: float, focus_pitch: float) -> void:
	var focus_button := Button.new()
	focus_button.name = "Focus_" + label_text
	focus_button.text = label_text
	focus_button.custom_minimum_size = Vector2(136.0, 32.0)
	focus_button.pressed.connect(_focus_component.bind(node_name, radius, focus_yaw, focus_pitch))
	parent.add_child(focus_button)

func _toggle_focus_panel() -> void:
	if focus_panel == null:
		return
	focus_panel.visible = not focus_panel.visible
	systems_toggle_button.text = "CLOSE SYSTEMS" if focus_panel.visible else "SYSTEMS"

func _focus_component(node_name: String, radius: float, focus_yaw: float, focus_pitch: float) -> void:
	var model := inspection_root.get_node_or_null("Spectral_GT_RS_Model")
	if model == null:
		return
	var component := model.find_child(node_name, true, false) as Node3D
	if component == null:
		push_warning("ASTRION inspection component not found: " + node_name)
		return
	camera_target = component.global_position
	yaw = focus_yaw
	pitch = focus_pitch
	orbit_radius = radius
	detail_zoomed = false
	if focus_panel != null:
		focus_panel.visible = false
	if systems_toggle_button != null:
		systems_toggle_button.text = "SYSTEMS"
	var detail_button := get_node_or_null("Car_Studio_UI/DetailZoomButton") as Button
	if detail_button != null:
		detail_button.text = "DETAIL ZOOM"
	if xray_button != null and xray_button.text == "X-RAY DETAIL":
		_toggle_xray()
	if node_name == "Engine_Bay_Core" and not hood_open:
		_toggle_hood()
	elif node_name == "Cockpit_Floor" and not doors_open:
		_toggle_doors()
	auto_rotate = false
	auto_button.text = "AUTO ROTATE"
	orbit_velocity = Vector2.ZERO
	_update_camera()

func _set_view(view_name: String) -> void:
	_stop_showcase()
	orbit_velocity = Vector2.ZERO
	camera_target = default_camera_target
	detail_zoomed = false
	var detail_button := get_node_or_null("Car_Studio_UI/DetailZoomButton")
	if detail_button is Button:
		(detail_button as Button).text = "DETAIL ZOOM"
	auto_rotate = false
	auto_button.text = "AUTO ROTATE"
	pitch = 0.34
	orbit_radius = default_orbit_radius
	match view_name:
		"front":
			# The model's local +X nose is rotated to world -Z in the showroom.
			yaw = PI
		"side":
			yaw = PI * 0.5
		"rear":
			yaw = 0.0
		"top":
			yaw = 0.0
			pitch = 1.16
			orbit_radius = 9.4
	_update_camera()

func _toggle_xray() -> void:
	var model := inspection_root.get_node_or_null("Spectral_GT_RS_Model")
	if model == null:
		return
	var body_names := [
		"BODY_Shell_Hero", "CABIN_Roof_Shell", "Door_Skin_L", "Door_Skin_R",
		"Hood_Center_Panel", "Front_Windshield", "Rear_Windshield",
		"L_Glass_Rear", "L_Glass_Main", "R_Glass_Rear", "R_Glass_Main",
		"Panoramic_Roof_Glass"
	]
	var show_internal := xray_button.text == "X-RAY DETAIL"
	for node in model.find_children("*", "MeshInstance3D", true, false):
		if node.name in body_names:
			node.visible = not show_internal
	xray_button.text = "RESTORE BODY" if show_internal else "X-RAY DETAIL"

func _toggle_detail_zoom() -> void:
	var detail_button := get_node_or_null("Car_Studio_UI/DetailZoomButton") as Button
	if detail_button == null:
		return
	if detail_zoomed:
		orbit_radius = detail_restore_radius
		detail_button.text = "DETAIL ZOOM"
	else:
		detail_restore_radius = orbit_radius
		orbit_radius = 4.2
		detail_button.text = "FIT CAR"
	detail_zoomed = not detail_zoomed
	_update_camera()

func _toggle_doors() -> void:
	if left_door_ctrl == null or right_door_ctrl == null:
		return
	doors_open = not doors_open
	if door_tween != null and door_tween.is_running():
		door_tween.kill()
	var left_angle := DOOR_OPEN_ANGLE if doors_open else 0.0
	var right_angle := -DOOR_OPEN_ANGLE if doors_open else 0.0
	door_tween = create_tween()
	door_tween.set_parallel(true)
	door_tween.tween_property(left_door_ctrl, "rotation", Vector3(0.0, left_angle, 0.0), 0.72).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_IN_OUT)
	door_tween.tween_property(right_door_ctrl, "rotation", Vector3(0.0, right_angle, 0.0), 0.72).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_IN_OUT)
	door_button.text = "CLOSE DOORS" if doors_open else "OPEN DOORS"

func _toggle_hood() -> void:
	if hood_service_ctrl == null:
		return
	hood_open = not hood_open
	if hood_tween != null and hood_tween.is_running():
		hood_tween.kill()
	var hood_angle := HOOD_OPEN_ANGLE if hood_open else 0.0
	hood_tween = create_tween()
	hood_tween.tween_property(hood_service_ctrl, "rotation", Vector3(0.0, 0.0, hood_angle), 0.72).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_IN_OUT)
	hood_button.text = "CLOSE HOOD" if hood_open else "OPEN HOOD"

func _return_to_race() -> void:
	get_tree().change_scene_to_file("res://scenes/main.tscn")

func _toggle_auto_rotate() -> void:
	if showcase_active:
		_stop_showcase()
	auto_rotate = not auto_rotate
	orbit_velocity = Vector2.ZERO
	auto_button.text = "STOP ROTATION" if auto_rotate else "AUTO ROTATE"

func _step_view() -> void:
	yaw = fposmod(yaw + PI * 0.5, TAU)
	_update_camera()

func _reset_view() -> void:
	_stop_showcase()
	orbit_velocity = Vector2.ZERO
	if doors_open:
		_toggle_doors()
	if hood_open:
		_toggle_hood()
	if xray_button != null and xray_button.text == "RESTORE BODY":
		_toggle_xray()
	detail_zoomed = false
	var detail_button := get_node_or_null("Car_Studio_UI/DetailZoomButton")
	if detail_button is Button:
		(detail_button as Button).text = "DETAIL ZOOM"
	yaw = 2.25
	pitch = 0.34
	orbit_radius = default_orbit_radius
	camera_target = default_camera_target
	auto_rotate = false
	auto_button.text = "AUTO ROTATE"
	_update_camera()

func _toggle_showcase() -> void:
	if showcase_active:
		_stop_showcase()
		return
	if showcase_tween != null and showcase_tween.is_running():
		showcase_tween.kill()
	showcase_active = true
	auto_rotate = false
	orbit_velocity = Vector2.ZERO
	showcase_button.text = "STOP SHOWCASE"
	auto_button.text = "AUTO ROTATE"
	camera_target = default_camera_target
	showcase_tween = create_tween()
	showcase_tween.set_trans(Tween.TRANS_SINE)
	showcase_tween.set_ease(Tween.EASE_IN_OUT)
	showcase_tween.tween_property(self, "yaw", PI, 2.8)
	showcase_tween.parallel().tween_property(self, "pitch", 0.28, 2.8)
	showcase_tween.parallel().tween_property(self, "orbit_radius", default_orbit_radius * 1.08, 2.8)
	showcase_tween.tween_property(self, "yaw", PI * 0.5, 3.0)
	showcase_tween.parallel().tween_property(self, "pitch", 0.22, 3.0)
	showcase_tween.parallel().tween_property(self, "orbit_radius", default_orbit_radius, 3.0)
	showcase_tween.tween_property(self, "yaw", 0.0, 3.0)
	showcase_tween.parallel().tween_property(self, "pitch", 0.34, 3.0)
	showcase_tween.tween_property(self, "yaw", PI + 0.38, 3.2)
	showcase_tween.parallel().tween_property(self, "pitch", 0.42, 3.2)
	showcase_tween.parallel().tween_property(self, "orbit_radius", default_orbit_radius * 0.92, 3.2)
	showcase_tween.tween_callback(_finish_showcase)

func _stop_showcase() -> void:
	if showcase_tween != null and showcase_tween.is_running():
		showcase_tween.kill()
	showcase_active = false
	if showcase_button != null:
		showcase_button.text = "SHOWCASE MODE"

func _finish_showcase() -> void:
	showcase_active = false
	showcase_button.text = "SHOWCASE MODE"
	auto_rotate = true
	auto_button.text = "STOP ROTATION"

func _update_camera() -> void:
	if camera == null:
		return
	var horizontal := cos(pitch) * orbit_radius
	camera.position = camera_target + Vector3(sin(yaw) * horizontal, sin(pitch) * orbit_radius, cos(yaw) * horizontal)
	camera.look_at(camera_target, Vector3.UP)

func _process(delta: float) -> void:
	if showcase_active:
		_update_camera()
	elif auto_rotate and not dragging:
		if turntable_root != null:
			turntable_root.rotate_y(delta * 0.20)
		_update_camera()
	elif not dragging and orbit_velocity.length_squared() > 0.00001:
		yaw = fposmod(yaw + orbit_velocity.x * delta, TAU)
		pitch = clampf(pitch + orbit_velocity.y * delta, -0.12, 1.25)
		orbit_velocity *= exp(-4.8 * delta)
		if orbit_velocity.length_squared() < 0.00001:
			orbit_velocity = Vector2.ZERO
		_update_camera()

func _unhandled_input(event: InputEvent) -> void:
	var pressed_mouse_button := event as InputEventMouseButton if event is InputEventMouseButton else null
	var direct_mouse_control := pressed_mouse_button != null and pressed_mouse_button.pressed and pressed_mouse_button.button_index in [MOUSE_BUTTON_LEFT, MOUSE_BUTTON_WHEEL_UP, MOUSE_BUTTON_WHEEL_DOWN]
	var direct_touch_control := event is InputEventScreenTouch and (event as InputEventScreenTouch).pressed
	if showcase_active and (direct_mouse_control or direct_touch_control):
		_stop_showcase()
	if event is InputEventMouseButton:
		var mouse_button := event as InputEventMouseButton
		if mouse_button.button_index == MOUSE_BUTTON_LEFT:
			dragging = mouse_button.pressed
		elif mouse_button.pressed and mouse_button.button_index == MOUSE_BUTTON_WHEEL_UP:
			orbit_radius = maxf(5.0, orbit_radius - 0.45)
			_update_camera()
		elif mouse_button.pressed and mouse_button.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			orbit_radius = minf(13.0, orbit_radius + 0.45)
			_update_camera()
	elif event is InputEventMouseMotion and dragging:
		var motion := event as InputEventMouseMotion
		yaw -= motion.relative.x * 0.008
		pitch = clampf(pitch + motion.relative.y * 0.006, -0.12, 1.25)
		orbit_velocity = Vector2(-motion.relative.x * 0.025, motion.relative.y * 0.018)
		_update_camera()
	elif event is InputEventScreenTouch:
		var touch := event as InputEventScreenTouch
		if touch.pressed:
			touch_points[touch.index] = touch.position
			dragging = touch_points.size() == 1
			if touch_points.size() >= 2:
				var points: Array = touch_points.values()
				var first_point := Vector2(points[0])
				var second_point := Vector2(points[1])
				pinch_distance = first_point.distance_to(second_point)
				orbit_velocity = Vector2.ZERO
				dragging = false
		else:
			touch_points.erase(touch.index)
			dragging = touch_points.size() == 1
			pinch_distance = 0.0
	elif event is InputEventScreenDrag:
		var drag := event as InputEventScreenDrag
		if touch_points.has(drag.index):
			touch_points[drag.index] = drag.position
		if touch_points.size() >= 2:
			var points: Array = touch_points.values()
			var first_point := Vector2(points[0])
			var second_point := Vector2(points[1])
			var next_distance: float = first_point.distance_to(second_point)
			if pinch_distance > 0.0:
				orbit_radius = clampf(orbit_radius - (next_distance - pinch_distance) * 0.012, 5.0, 13.0)
				_update_camera()
			pinch_distance = next_distance
		elif dragging:
			yaw -= drag.relative.x * 0.008
			pitch = clampf(pitch + drag.relative.y * 0.006, -0.12, 1.25)
			orbit_velocity = Vector2(-drag.relative.x * 0.025, drag.relative.y * 0.018)
			_update_camera()
