extends SceneTree

const StudioScene = preload("res://scenes/spectral_gt_rs_studio.tscn")

var _failed := false

func _initialize() -> void:
	call_deferred("_run_regressions")

func _run_regressions() -> void:
	root.size = Vector2i(853, 384)
	print("Studio regression: instantiate scene at phone landscape resolution")
	var studio = StudioScene.instantiate()
	if studio == null:
		push_error("CAR STUDIO REGRESSION: scene instantiation failed.")
		quit(1)
		return
	print("Studio regression: add scene to tree")
	root.add_child(studio)
	var watchdog := create_timer(120.0)
	watchdog.timeout.connect(func():
		push_error("CAR STUDIO REGRESSION: scene readiness exceeded the 120-second watchdog.")
		quit(1)
	)
	await process_frame
	await process_frame

	if not studio.has_method("_build_car"):
		push_error("ASTRION car studio regression: studio script did not load or parse.")
		quit(1)
		return
	if not studio.model_loaded:
		push_error("ASTRION car studio regression: hero model did not load.")
		quit(1)
		return
	_assert(studio.model_loaded, "The hero-car studio must load the actual GLB model.")
	_assert(studio.paint_surfaces_tuned > 0, "The studio must find and tune Inferno Red paint or signature brake details.")
	_assert(studio.aero_surfaces_tuned > 0, "The studio must apply a dark carbon finish to the rear aero assembly.")
	_assert(studio.get_node_or_null("Car_Studio_UI/DetailZoomButton") is Button, "The studio must expose the close-up inspection control.")
	_assert(studio.get_node_or_null("Car_Studio_UI/CinematicShowcaseButton") is Button, "The studio must expose an automated cinematic showcase.")
	var showcase_control := studio.get_node("Car_Studio_UI/CinematicShowcaseButton") as Button
	var systems_control := studio.get_node("Car_Studio_UI/SystemsToggleButton") as Button
	_assert(showcase_control.position.x >= 0.0 and showcase_control.position.y >= 0.0 and showcase_control.position.x + showcase_control.custom_minimum_size.x <= 853.0 and showcase_control.position.y + showcase_control.custom_minimum_size.y <= 384.0, "Cinematic showcase control must remain reachable within the phone landscape viewport.")
	_assert(systems_control.position.x + systems_control.custom_minimum_size.x <= 853.0 and systems_control.position.y + systems_control.custom_minimum_size.y <= 384.0, "Systems control must remain reachable within the phone landscape viewport.")
	_assert(studio.get_node_or_null("Car_Studio_UI/XRayDetailButton") is Button, "The studio must expose the X-ray inspection control.")
	_assert(studio.get_node_or_null("Car_Studio_UI/ViewPreset_FRONT") is Button, "The studio must expose the front camera preset.")
	_assert(studio.get_node_or_null("Car_Studio_UI/ViewPreset_SIDE") is Button, "The studio must expose the side camera preset.")
	_assert(studio.get_node_or_null("Car_Studio_UI/ViewPreset_REAR") is Button, "The studio must expose the rear camera preset.")
	_assert(studio.get_node_or_null("Car_Studio_UI/ViewPreset_TOP") is Button, "The studio must expose the top camera preset.")

	_assert(studio.get_node_or_null("Car_Studio_UI/DoorToggleButton") is Button, "The studio must expose animated door controls.")
	_assert(studio.get_node_or_null("Car_Studio_UI/HoodToggleButton") is Button, "The studio must expose a service-hood control.")
	_assert(studio.left_door_ctrl != null and studio.right_door_ctrl != null, "The imported car must expose both door pivots.")
	_assert(studio.hood_service_ctrl != null, "The imported car must expose its service-hood pivot.")
	_assert(not studio.door_button.disabled and not studio.hood_button.disabled, "Door and hood controls must be active for the hero asset.")
	studio._toggle_doors()
	_assert(studio.doors_open and studio.door_button.text == "CLOSE DOORS", "The door control must enter its open state.")
	await create_timer(0.8).timeout
	_assert(abs(studio.left_door_ctrl.rotation.y - 0.84) < 0.02, "The left door must animate to its open hinge angle.")
	_assert(abs(studio.right_door_ctrl.rotation.y + 0.84) < 0.02, "The right door must animate outward in the opposite direction.")
	studio._toggle_doors()
	await create_timer(0.8).timeout
	_assert(not studio.doors_open and abs(studio.left_door_ctrl.rotation.y) < 0.02 and abs(studio.right_door_ctrl.rotation.y) < 0.02, "Both doors must close cleanly.")
	studio._toggle_hood()
	_assert(studio.hood_open and studio.hood_button.text == "CLOSE HOOD", "The service-hood control must enter its open state.")
	await create_timer(0.8).timeout
	_assert(abs(studio.hood_service_ctrl.rotation.z - 0.61) < 0.02, "The hood must animate upward on its service hinge.")
	studio._toggle_hood()
	await create_timer(0.8).timeout
	_assert(not studio.hood_open and abs(studio.hood_service_ctrl.rotation.z) < 0.02, "The service hood must close cleanly.")

	var original_radius: float = studio.orbit_radius
	studio._toggle_detail_zoom()
	_assert(studio.detail_zoomed and is_equal_approx(studio.orbit_radius, 4.2), "Detail Zoom must move the camera closer.")
	_assert((studio.get_node("Car_Studio_UI/DetailZoomButton") as Button).text == "FIT CAR", "The zoom control must offer a clear restore action.")
	studio._toggle_detail_zoom()
	_assert(not studio.detail_zoomed and is_equal_approx(studio.orbit_radius, original_radius), "Fit Car must restore the exact previous camera distance.")

	studio._set_view("front")
	_assert(is_equal_approx(studio.yaw, PI) and studio.camera.position.z < studio.camera_target.z, "Front preset must face the modeled nose toward the camera.")
	studio._set_view("side")
	_assert(is_equal_approx(studio.yaw, PI * 0.5) and studio.camera.position.x > studio.camera_target.x, "Side preset must produce a true side-on inspection angle.")
	studio._set_view("rear")
	_assert(is_zero_approx(studio.yaw) and studio.camera.position.z > studio.camera_target.z, "Rear preset must expose the back of the car.")
	studio._set_view("top")
	_assert(studio.pitch > 1.0, "Top preset must look down onto the roof and cabin.")
	studio._toggle_showcase()
	_assert(studio.showcase_active and studio.showcase_tween != null and studio.showcase_tween.is_running(), "Cinematic showcase must start a timed camera sequence.")
	studio._process(0.1)
	_assert(studio.camera.position.distance_to(studio.camera_target) > 0.0, "Cinematic showcase must keep the inspection camera synchronized with animated framing.")
	studio._stop_showcase()
	_assert(not studio.showcase_active and (studio.get_node("Car_Studio_UI/CinematicShowcaseButton") as Button).text == "SHOWCASE MODE", "Showcase must stop cleanly and restore its control label.")
	studio._toggle_showcase()
	var takeover := InputEventMouseButton.new()
	takeover.button_index = MOUSE_BUTTON_LEFT
	takeover.pressed = true
	studio._unhandled_input(takeover)
	_assert(not studio.showcase_active and studio.dragging, "Direct user orbit input must immediately take over from the cinematic sequence.")
	studio.dragging = false
	studio._toggle_showcase()
	var wheel_zoom := InputEventMouseButton.new()
	wheel_zoom.button_index = MOUSE_BUTTON_WHEEL_UP
	wheel_zoom.pressed = true
	var radius_before_wheel: float = studio.orbit_radius
	studio._unhandled_input(wheel_zoom)
	_assert(not studio.showcase_active and studio.orbit_radius < radius_before_wheel, "Mouse-wheel zoom must interrupt the showcase and immediately apply manual zoom.")

	studio._reset_view()
	studio.dragging = true
	var drag_event := InputEventMouseMotion.new()
	drag_event.relative = Vector2(30.0, 0.0)
	studio._unhandled_input(drag_event)
	studio.dragging = false
	var yaw_after_drag: float = studio.yaw
	var orbit_speed_before: float = studio.orbit_velocity.length()
	studio._process(0.1)
	_assert(not is_equal_approx(studio.yaw, yaw_after_drag), "A released orbit drag must carry a short, smooth camera glide.")
	_assert(studio.orbit_velocity.length() < orbit_speed_before, "Camera orbit inertia must decay rather than continue indefinitely.")

	for signature_part in [
		"INFERNO_Front_Carbon_Splitter",
		"INFERNO_Front_Red_Splitter_Edge",
		"INFERNO_Rear_Diffuser",
		"INFERNO_Full_Width_Red_Tail_Light"
	]:
		_assert(studio.inspection_root.find_child(signature_part, true, false) is MeshInstance3D, "The studio must display the same INFERNO R signature package as the race car: " + signature_part)
	var inferno_tail := studio.inspection_root.find_child("INFERNO_Full_Width_Red_Tail_Light", true, false) as MeshInstance3D
	var inferno_tail_material := inferno_tail.material_override as StandardMaterial3D if inferno_tail != null else null
	_assert(inferno_tail_material != null and inferno_tail_material.emission_enabled, "The studio's full-width INFERNO R tail light must be emissive.")
	for wing_part in [
		"INFERNO_Active_Wing_Main_Element",
		"INFERNO_Active_Wing_Gurney_Flap",
		"INFERNO_Active_Wing_Red_Trailing_Edge",
		"INFERNO_Active_Wing_Brake_Light",
		"INFERNO_Active_Wing_Endplate"
	]:
		_assert(studio.inspection_root.find_child(wing_part, true, false) is MeshInstance3D, "The 360° studio must show the INFERNO R two-element active wing: " + wing_part)
	var wing_brake_light := studio.inspection_root.find_child("INFERNO_Active_Wing_Brake_Light", true, false) as MeshInstance3D
	var wing_brake_material := wing_brake_light.material_override as StandardMaterial3D if wing_brake_light != null else null
	_assert(wing_brake_material != null and wing_brake_material.emission_enabled, "The active rear wing must carry an emissive brake-light signature.")
	var fender_arches: Array[Node] = studio.inspection_root.find_children("INFERNO_Sculpted_Wheel_Arch_*", "MeshInstance3D", true, false)
	_assert(fender_arches.size() == 4, "The INFERNO R studio must show four continuous sculpted wheel-arch flares.")
	var haunch_vents: Array[Node] = studio.inspection_root.find_children("INFERNO_Rear_Haunch_Vent_*", "MeshInstance3D", true, false)
	_assert(haunch_vents.size() == 3, "The rear haunch must show its three cooling-extractor slats.")
	for evo_part in [
		"INFERNO_EVO_Dorsal_Carbon_Spine",
		"INFERNO_EVO_Dorsal_Red_Inlay",
		"INFERNO_EVO_Layered_Dive_Plane",
		"INFERNO_EVO_Floating_Side_Blade",
		"INFERNO_EVO_Diffuser_Centre_Keel",
		"INFERNO_EVO_Side_Light_Blade"
	]:
		_assert(studio.inspection_root.find_child(evo_part, true, false) is MeshInstance3D, "The 360 studio must show the INFERNO R EVO detail: " + evo_part)
	var evo_side_light := studio.inspection_root.find_child("INFERNO_EVO_Side_Light_Blade", true, false) as MeshInstance3D
	var evo_side_material := evo_side_light.material_override as StandardMaterial3D if evo_side_light != null else null
	_assert(evo_side_material != null and evo_side_material.emission_enabled, "The INFERNO R EVO side light blade must remain emissive.");
	var model: Node3D = studio.inspection_root.get_node("Spectral_GT_RS_Model")
	for exhaust_prefix in [
		"ASTRIONInfernoRTitaniumExhaust",
		"ASTRIONInfernoRExhaustCeramicThroat",
		"ASTRIONInfernoRExhaustRedInnerRing"
	]:
		var exhaust_count := _count_mesh_nodes_with_prefix(model, exhaust_prefix)
		_assert(exhaust_count == 2, "The 360 studio must show paired INFERNO R exhaust details: " + exhaust_prefix)
	var left_exhaust := model.get_node_or_null("ASTRIONInfernoRTitaniumExhaust_L") as MeshInstance3D
	var right_exhaust := model.get_node_or_null("ASTRIONInfernoRTitaniumExhaust_R") as MeshInstance3D
	_assert(left_exhaust != null and right_exhaust != null, "The studio must expose named left/right exhaust outlets.")
	if left_exhaust != null and right_exhaust != null:
		_assert(left_exhaust.position.x < -1.5 and right_exhaust.position.x < -1.5 and left_exhaust.position.z < 0.0 and right_exhaust.position.z > 0.0, "Studio exhaust outlets must sit at the GLB rear on opposite sides, not float beside or beneath the car.")
	var world_environment := studio.get_node_or_null("Premium_Reflection_Environment") as WorldEnvironment
	_assert(world_environment != null and world_environment.environment != null, "The hero studio must provide its dedicated reflection environment.")
	_assert(world_environment.environment.background_mode == Environment.BG_SKY and world_environment.environment.sky != null, "Metallic body paint must receive a continuous studio-sky reflection field.")
	_assert(world_environment.environment.ambient_light_energy >= 2.1 and world_environment.environment.tonemap_exposure >= 1.1, "The mobile studio must preserve enough neutral fill to keep red body panels readable.")
	var neutral_body_fill := studio.get_node_or_null("Neutral_Body_Fill") as OmniLight3D
	var upper_side_fill := studio.get_node_or_null("Upper_Side_Fill") as OmniLight3D
	_assert(neutral_body_fill != null and neutral_body_fill.light_energy >= 3.0 and upper_side_fill != null and upper_side_fill.light_energy >= 2.4, "The 360 studio must illuminate the body from camera-side and upper-side fill positions.")
	var body_shell := model.find_child("BODY_Shell_Hero", true, false) as MeshInstance3D
	var body_material := body_shell.get_active_material(0) as StandardMaterial3D if body_shell != null else null
	_assert(body_material != null and body_material.albedo_color.r >= 0.88 and body_material.albedo_color.g < 0.03 and body_material.albedo_color.r > body_material.albedo_color.g * 8.0 and body_material.metallic >= 0.45 and body_material.metallic <= 0.51 and body_material.roughness >= 0.23 and body_material.roughness <= 0.27 and body_material.clearcoat >= 0.88 and body_material.clearcoat <= 0.96, "The 360 studio must match the playable INFERNO R's red pigment, metallic response and clearcoat.")
	var refined_body := body_shell.mesh as ArrayMesh if body_shell != null else null
	_assert(refined_body != null, "The studio hero shell must use the shared refined ArrayMesh.")
	var body_triangle_count := 0
	var degenerate_body_triangle_count := 0
	var body_signed_volume := 0.0
	if refined_body != null:
		for surface_index in range(refined_body.get_surface_count()):
			var body_arrays := refined_body.surface_get_arrays(surface_index)
			var body_vertices: PackedVector3Array = body_arrays[Mesh.ARRAY_VERTEX]
			var body_indices: PackedInt32Array = body_arrays[Mesh.ARRAY_INDEX]
			var body_normals: PackedVector3Array = body_arrays[Mesh.ARRAY_NORMAL]
			_assert(body_indices.size() >= 12 and body_indices.size() % 12 == 0, "Studio shell surfaces must contain four triangles per source face after subdivision.")
			_assert(body_normals.size() == body_vertices.size(), "Studio shell normals must be rebuilt for every refined vertex.")
			for triangle_offset in range(0, body_indices.size(), 3):
				var ia := body_indices[triangle_offset]
				var ib := body_indices[triangle_offset + 1]
				var ic := body_indices[triangle_offset + 2]
				if ia < 0 or ib < 0 or ic < 0 or ia >= body_vertices.size() or ib >= body_vertices.size() or ic >= body_vertices.size():
					degenerate_body_triangle_count += 1
					continue
				var a := body_vertices[ia]
				var b := body_vertices[ib]
				var c := body_vertices[ic]
				body_signed_volume += a.dot(b.cross(c)) / 6.0
				if (b - a).cross(c - a).length_squared() <= 0.000000000001:
					degenerate_body_triangle_count += 1
				body_triangle_count += 1
	_assert(body_triangle_count > 0 and degenerate_body_triangle_count == 0, "The studio shell must retain renderable, non-degenerate subdivided body geometry.")
	_assert(body_signed_volume > 0.0, "The INFERNO R body shell must have outward-facing triangle winding so exterior lighting and back-face visibility are correct.")
	var hood_vent := model.find_child("Hood_Vent_L_1", true, false) as MeshInstance3D
	var splitter := model.find_child("Front_Splitter", true, false) as MeshInstance3D
	_assert(hood_vent != null and hood_vent.material_override is StandardMaterial3D and (hood_vent.material_override as StandardMaterial3D).metallic <= 0.3, "Hood vents must use a dark, low-glare carbon finish.")
	_assert(splitter != null and splitter.material_override is StandardMaterial3D and (splitter.material_override as StandardMaterial3D).roughness >= 0.4, "Front splitter must use the same restrained carbon aero finish.")
	_assert(studio.vehicle_height > 1.0 and is_equal_approx(studio.vehicle_ground_offset, 0.05), "The hero car must be grounded with its wheels above the display plinth.")
	_assert(studio.camera_target.is_equal_approx(studio.default_camera_target), "The hero camera must target the model's computed center.")
	var driver_headrest: Node3D = model.find_child("Driver_Headrest", true, false)
	var passenger_headrest: Node3D = model.find_child("Passenger_Headrest", true, false)
	var roof_glass: Node3D = model.find_child("Panoramic_Roof_Glass", true, false)
	_assert(driver_headrest != null and passenger_headrest != null and roof_glass != null, "The cockpit must retain both modeled headrests and panoramic roof.")
	_assert(driver_headrest.position.y < roof_glass.position.y - 0.25 and passenger_headrest.position.y < roof_glass.position.y - 0.25 and is_equal_approx(driver_headrest.scale.x, 0.68) and is_equal_approx(passenger_headrest.scale.x, 0.68), "Both headrests must sit inside the cockpit below the roofline.")
	var body: Node = model.find_child("BODY_Shell_Hero", true, false)
	if body != null:
		studio._toggle_xray()
		_assert(not body.visible, "X-ray inspection must hide the exterior shell.")
		studio._toggle_xray()
		_assert(body.visible, "Restore Body must reveal the exterior shell again.")
	else:
		_assert(false, "The imported hero car must expose its named body shell for X-ray inspection.")

	_assert(studio.get_node_or_null("Car_Studio_UI/SystemsToggleButton") is Button, "The studio must expose a compact systems menu.")
	_assert(studio.focus_panel != null and not studio.focus_panel.visible, "The component menu must stay collapsed until requested.")
	studio._toggle_focus_panel()
	_assert(studio.focus_panel.visible, "The systems menu must open on demand.")
	for focus_name in ["COCKPIT", "ENGINE", "BRAKES", "SUSPENSION"]:
		_assert(studio.get_node_or_null("Car_Studio_UI/SystemInspectionPanel/SystemInspectionButtons/Focus_" + focus_name) is Button, "The studio must expose " + focus_name + " component inspection.")
	var engine_component: Node3D = model.find_child("Engine_Bay_Core", true, false)
	studio._focus_component("Engine_Bay_Core", 2.6, -1.15, 0.12)
	_assert(not studio.focus_panel.visible, "Choosing a system must collapse the inspection menu.")
	_assert(studio.camera_target.is_equal_approx(engine_component.global_position), "Engine inspection must center the camera on the real engine-bay node.")
	_assert(studio.hood_open and studio.xray_button.text == "RESTORE BODY", "Engine inspection must expose the service bay and hide the exterior shell.")
	var cockpit_component: Node3D = model.find_child("Cockpit_Floor", true, false)
	studio._focus_component("Cockpit_Floor", 2.8, -1.15, 0.16)
	_assert(studio.camera_target.is_equal_approx(cockpit_component.global_position) and studio.doors_open, "Cockpit inspection must focus the real cabin and open both doors.")
	var brake_component: Node3D = model.find_child("Front_Left_Brake_Disc", true, false)
	studio._focus_component("Front_Left_Brake_Disc", 1.9, -1.15, 0.12)
	_assert(studio.camera_target.is_equal_approx(brake_component.global_position), "Brake inspection must focus the modeled front brake disc.")
	var suspension_component: Node3D = model.find_child("Front_Left_Damper", true, false)
	studio._focus_component("Front_Left_Damper", 2.0, -1.15, 0.12)
	_assert(studio.camera_target.is_equal_approx(suspension_component.global_position), "Suspension inspection must focus the modeled damper.")

	studio._toggle_doors()
	studio._toggle_hood()
	studio._toggle_xray()
	studio._reset_view()
	_assert(not studio.doors_open and not studio.hood_open, "Reset View must close the doors and service hood.")
	_assert(body.visible and studio.xray_button.text == "X-RAY DETAIL", "Reset View must restore the exterior body shell.")
	_assert(is_equal_approx(studio.orbit_radius, studio.default_orbit_radius) and is_equal_approx(studio.pitch, 0.34) and is_equal_approx(studio.yaw, 2.25) and studio.camera_target.is_equal_approx(studio.default_camera_target), "Reset View must restore the default inspection framing.")

	if _failed:
		push_error("ASTRION car studio regression checks failed")
		quit(1)
	else:
		print("ASTRION car studio regression checks passed")
		quit(0)

func _assert(condition: bool, message: String) -> void:
	if not condition:
		_failed = true
		push_error("CAR STUDIO REGRESSION: " + message)

func _count_mesh_nodes_with_prefix(root: Node, prefix: String) -> int:
	var count := 0
	for child in root.get_children():
		if child is MeshInstance3D and child.name.begins_with(prefix):
			count += 1
		count += _count_mesh_nodes_with_prefix(child, prefix)
	return count
