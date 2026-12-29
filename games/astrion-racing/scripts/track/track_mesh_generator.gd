extends RefCounted
class_name TrackMeshGenerator

## Pure geometry builder: same validated centerline feeds render mesh and collision faces.
static func build_road(definition: Dictionary, subdivisions_per_segment: int = 1) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	var points: Array = definition["centerline"]
	var bank_angles: Array = definition.get("bank_angles_degrees", [])
	if subdivisions_per_segment < 1 or subdivisions_per_segment > TrackSplineSampler.MAX_SUBDIVISIONS:
		return {"valid": false, "errors": ["subdivisions_per_segment must be between 1 and %d" % TrackSplineSampler.MAX_SUBDIVISIONS]}
	if subdivisions_per_segment > 1:
		var spline: Dictionary = TrackSplineSampler.build(definition, subdivisions_per_segment)
		if not spline["valid"]:
			return spline
		points = spline["centerline"]
		bank_angles = spline["bank_angles_degrees"]
	var half_width := float(definition["road_width"]) * 0.5
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var uvs := PackedVector2Array()
	var indices := PackedInt32Array()
	var collision_faces := PackedVector3Array()
	var accumulated_distance := 0.0
	var side_vectors: Array[Vector3] = []
	var normal_vectors: Array[Vector3] = []
	var banked_sample_count := 0
	for index in range(points.size()):
		var previous: Vector3 = points[(index - 1 + points.size()) % points.size()]
		var following: Vector3 = points[(index + 1) % points.size()]
		var tangent := (following - previous).normalized()
		var flat_side := Vector3.UP.cross(tangent).normalized()
		if tangent.length_squared() < 0.0001 or flat_side.length_squared() < 0.0001:
			return {"valid": false, "errors": ["centerline tangent is degenerate or vertical at sample %d" % index]}
		var bank_degrees := float(bank_angles[index]) if not bank_angles.is_empty() else 0.0
		var side := flat_side.rotated(tangent, deg_to_rad(bank_degrees)).normalized()
		var road_normal := tangent.cross(side).normalized()
		if road_normal.length_squared() < 0.0001:
			return {"valid": false, "errors": ["road surface frame is degenerate at sample %d" % index]}
		if absf(bank_degrees) > 0.001:
			banked_sample_count += 1
		side_vectors.append(side)
		normal_vectors.append(road_normal)
	for index in range(points.size()):
		var center: Vector3 = points[index]
		var side: Vector3 = side_vectors[index]
		var road_normal: Vector3 = normal_vectors[index]
		var left := center - side * half_width
		var right := center + side * half_width
		if index > 0:
			accumulated_distance += center.distance_to(points[index - 1])
		vertices.append(left)
		vertices.append(right)
		normals.append(road_normal)
		normals.append(road_normal)
		uvs.append(Vector2(0.0, accumulated_distance * 0.1))
		uvs.append(Vector2(1.0, accumulated_distance * 0.1))
	for index in range(points.size()):
		var next_index := (index + 1) % points.size()
		var left_a := index * 2
		var right_a := left_a + 1
		var left_b := next_index * 2
		var right_b := left_b + 1
		indices.append_array(PackedInt32Array([left_a, left_b, right_a, right_a, left_b, right_b]))
		collision_faces.append_array(PackedVector3Array([vertices[left_a], vertices[left_b], vertices[right_a], vertices[right_a], vertices[left_b], vertices[right_b]]))
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_TEX_UV] = uvs
	arrays[Mesh.ARRAY_INDEX] = indices
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return {
		"valid": true,
		"mesh": mesh,
		"collision_faces": collision_faces,
		"vertex_count": vertices.size(),
		"triangle_count": indices.size() / 3,
		"sample_count": points.size(),
		"subdivisions_per_segment": subdivisions_per_segment,
		"banked_sample_count": banked_sample_count,
		"route_fingerprint": TrackDefinition.fingerprint(definition)
	}
## Builds both raised kerb edges as two material-ready surfaces (alternating stripe groups).
## Surface 0 is red; surface 1 is white. The caller assigns project materials.
static func build_kerbs(definition: Dictionary, kerb_width: float = 1.0, kerb_height: float = 0.12, stripe_length: float = 3.0) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	if not is_finite(kerb_width) or kerb_width <= 0.1 or kerb_width > 4.0:
		return {"valid": false, "errors": ["kerb_width must be between 0.1 and 4.0 metres"]}
	if not is_finite(kerb_height) or kerb_height <= 0.01 or kerb_height > 0.5:
		return {"valid": false, "errors": ["kerb_height must be between 0.01 and 0.5 metres"]}
	if not is_finite(stripe_length) or stripe_length < 0.5 or stripe_length > 12.0:
		return {"valid": false, "errors": ["stripe_length must be between 0.5 and 12.0 metres"]}
	var points: Array = definition["centerline"]
	var bank_angles: Array = definition.get("bank_angles_degrees", [])
	var half_width := float(definition["road_width"]) * 0.5
	var red_vertices := PackedVector3Array()
	var red_normals := PackedVector3Array()
	var red_uvs := PackedVector2Array()
	var red_indices := PackedInt32Array()
	var white_vertices := PackedVector3Array()
	var white_normals := PackedVector3Array()
	var white_uvs := PackedVector2Array()
	var white_indices := PackedInt32Array()
	var distance := 0.0
	for index in range(points.size()):
		var next_index := (index + 1) % points.size()
		var center: Vector3 = points[index]
		var next_center: Vector3 = points[next_index]
		var segment_length := center.distance_to(next_center)
		var tangent := (next_center - center).normalized()
		var next_tangent: Vector3 = (points[(next_index + 1) % points.size()] - next_center).normalized()
		var side := Vector3.UP.cross(tangent).normalized()
		var next_side := Vector3.UP.cross(next_tangent).normalized()
		var bank_degrees := float(bank_angles[index]) if not bank_angles.is_empty() else 0.0
		var next_bank_degrees := float(bank_angles[next_index]) if not bank_angles.is_empty() else 0.0
		side = side.rotated(tangent, deg_to_rad(bank_degrees)).normalized()
		next_side = next_side.rotated(next_tangent, deg_to_rad(next_bank_degrees)).normalized()
		var normal := tangent.cross(side).normalized()
		var next_normal := next_tangent.cross(next_side).normalized()
		var offset := 0.0
		while offset < segment_length - 0.0001:
			var stripe_boundary: float = (floor((distance + offset) / stripe_length) + 1.0) * stripe_length
			var chunk_end := minf(segment_length, offset + maxf(stripe_boundary - (distance + offset), 0.001))
			var t_a := offset / segment_length
			var t_b := chunk_end / segment_length
			var center_a := center.lerp(next_center, t_a)
			var center_b := center.lerp(next_center, t_b)
			var side_a := side.lerp(next_side, t_a).normalized()
			var side_b := side.lerp(next_side, t_b).normalized()
			var normal_a := normal.lerp(next_normal, t_a).normalized()
			var normal_b := normal.lerp(next_normal, t_b).normalized()
			var stripe_group := int(floor((distance + (offset + chunk_end) * 0.5) / stripe_length)) % 2
			for side_sign in [-1.0, 1.0]:
				var quad := PackedVector3Array([
					center_a + side_a * side_sign * half_width + normal_a * kerb_height,
					center_a + side_a * side_sign * (half_width + kerb_width) + normal_a * kerb_height,
					center_b + side_b * side_sign * half_width + normal_b * kerb_height,
					center_b + side_b * side_sign * (half_width + kerb_width) + normal_b * kerb_height
				])
				var base_index := 0
				if stripe_group == 0:
					base_index = red_vertices.size()
					red_vertices.append_array(quad)
					red_normals.append_array(PackedVector3Array([normal_a, normal_a, normal_b, normal_b]))
					red_uvs.append_array(PackedVector2Array([Vector2(0.0, distance + offset), Vector2(1.0, distance + offset), Vector2(0.0, distance + chunk_end), Vector2(1.0, distance + chunk_end)]))
					if side_sign > 0.0:
						red_indices.append_array(PackedInt32Array([base_index, base_index + 2, base_index + 1, base_index + 1, base_index + 2, base_index + 3]))
					else:
						red_indices.append_array(PackedInt32Array([base_index, base_index + 1, base_index + 2, base_index + 1, base_index + 3, base_index + 2]))
				else:
					base_index = white_vertices.size()
					white_vertices.append_array(quad)
					white_normals.append_array(PackedVector3Array([normal_a, normal_a, normal_b, normal_b]))
					white_uvs.append_array(PackedVector2Array([Vector2(0.0, distance + offset), Vector2(1.0, distance + offset), Vector2(0.0, distance + chunk_end), Vector2(1.0, distance + chunk_end)]))
					if side_sign > 0.0:
						white_indices.append_array(PackedInt32Array([base_index, base_index + 2, base_index + 1, base_index + 1, base_index + 2, base_index + 3]))
					else:
						white_indices.append_array(PackedInt32Array([base_index, base_index + 1, base_index + 2, base_index + 1, base_index + 3, base_index + 2]))
			offset = chunk_end
		distance += segment_length
	var mesh := ArrayMesh.new()
	if not red_vertices.is_empty():
		_add_surface(mesh, red_vertices, red_normals, red_uvs, red_indices)
		mesh.surface_set_name(0, "Kerb_Red")
	if not white_vertices.is_empty():
		_add_surface(mesh, white_vertices, white_normals, white_uvs, white_indices)
		mesh.surface_set_name(mesh.get_surface_count() - 1, "Kerb_White")
	return {"valid": true, "mesh": mesh, "surface_count": mesh.get_surface_count(), "route_fingerprint": TrackDefinition.fingerprint(definition)}
static func _add_surface(mesh: ArrayMesh, vertices: PackedVector3Array, normals: PackedVector3Array, uvs: PackedVector2Array, indices: PackedInt32Array) -> void:
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_TEX_UV] = uvs
	arrays[Mesh.ARRAY_INDEX] = indices
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)

## Route-aligned barrier guide paths. Physical barrier modules can be instanced along these points.
## The generator intentionally returns placement data, not hundreds of separate collision bodies.
static func build_barrier_paths(definition: Dictionary, shoulder_width: float = 3.0, barrier_height: float = 0.9) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	if not is_finite(shoulder_width) or shoulder_width < 0.5 or shoulder_width > 20.0:
		return {"valid": false, "errors": ["shoulder_width must be between 0.5 and 20 metres"]}
	if not is_finite(barrier_height) or barrier_height < 0.3 or barrier_height > 2.5:
		return {"valid": false, "errors": ["barrier_height must be between 0.3 and 2.5 metres"]}
	var points: Array = definition["centerline"]
	var bank_angles: Array = definition.get("bank_angles_degrees", [])
	var offset := float(definition["road_width"]) * 0.5 + shoulder_width
	var left_points := PackedVector3Array()
	var right_points := PackedVector3Array()
	var left_tangents := PackedVector3Array()
	var right_tangents := PackedVector3Array()
	for index in range(points.size()):
		var previous: Vector3 = points[(index - 1 + points.size()) % points.size()]
		var current: Vector3 = points[index]
		var following: Vector3 = points[(index + 1) % points.size()]
		var tangent := (following - previous).normalized()
		var side := Vector3.UP.cross(tangent).normalized()
		if side.length_squared() < 0.0001:
			return {"valid": false, "errors": ["barrier frame is vertical at sample %d" % index]}
		var bank_degrees := float(bank_angles[index]) if not bank_angles.is_empty() else 0.0
		side = side.rotated(tangent, deg_to_rad(bank_degrees)).normalized()
		var road_normal := tangent.cross(side).normalized()
		left_points.append(current - side * offset + road_normal * barrier_height)
		right_points.append(current + side * offset + road_normal * barrier_height)
		left_tangents.append(tangent)
		right_tangents.append(tangent)
	return {"valid": true, "left_points": left_points, "right_points": right_points, "left_tangents": left_tangents, "right_tangents": right_tangents, "route_fingerprint": TrackDefinition.fingerprint(definition)}

## Checkpoint gate placements are deterministic and share the validated race-marker indices.
## Each transform's local -Z axis faces the direction of travel.
static func build_checkpoint_gates(definition: Dictionary, gate_height: float = 8.0) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	if not is_finite(gate_height) or gate_height < 2.0 or gate_height > 30.0:
		return {"valid": false, "errors": ["gate_height must be between 2 and 30 metres"]}
	var points: Array = definition["centerline"]
	var bank_angles: Array = definition.get("bank_angles_degrees", [])
	var gates: Array[Dictionary] = []
	for marker_index in definition.get("checkpoints", []):
		var index := int(marker_index)
		var previous: Vector3 = points[(index - 1 + points.size()) % points.size()]
		var current: Vector3 = points[index]
		var following: Vector3 = points[(index + 1) % points.size()]
		var tangent := (following - previous).normalized()
		if tangent.length_squared() < 0.0001:
			return {"valid": false, "errors": ["checkpoint tangent is degenerate at sample %d" % index]}
		var side := Vector3.UP.cross(tangent).normalized()
		var bank_degrees := float(bank_angles[index]) if not bank_angles.is_empty() else 0.0
		side = side.rotated(tangent, deg_to_rad(bank_degrees)).normalized()
		var road_normal := tangent.cross(side).normalized()
		var transform := Transform3D(Basis.looking_at(tangent, road_normal), current + road_normal * (gate_height * 0.5))
		gates.append({"sample_index": index, "transform": transform, "width": float(definition["road_width"]) + 4.0, "height": gate_height})
	return {"valid": true, "gates": gates, "route_fingerprint": TrackDefinition.fingerprint(definition)}
