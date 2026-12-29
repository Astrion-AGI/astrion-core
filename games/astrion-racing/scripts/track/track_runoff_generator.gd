extends RefCounted
class_name TrackRunoffGenerator

## Builds left/right runoff strips as two batched material-ready surfaces.
## Geometry is data-driven and shares the validated route contract with the road mesh.
static func build(definition: Dictionary, runoff_width: float = 5.0, drop: float = 0.015) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	if not is_finite(runoff_width) or runoff_width < 0.5 or runoff_width > 30.0:
		return {"valid": false, "errors": ["runoff_width must be between 0.5 and 30 metres"]}
	if not is_finite(drop) or drop < 0.0 or drop > 0.5:
		return {"valid": false, "errors": ["drop must be between 0 and 0.5 metres"]}
	var points: Array = definition["centerline"]
	var bank_angles: Array = definition.get("bank_angles_degrees", [])
	var half_road_width: float = float(definition["road_width"]) * 0.5
	var left_vertices := PackedVector3Array()
	var right_vertices := PackedVector3Array()
	var left_normals := PackedVector3Array()
	var right_normals := PackedVector3Array()
	var left_uvs := PackedVector2Array()
	var right_uvs := PackedVector2Array()
	var left_indices := PackedInt32Array()
	var right_indices := PackedInt32Array()
	var distance: float = 0.0
	for index in range(points.size()):
		var previous: Vector3 = points[(index - 1 + points.size()) % points.size()]
		var current: Vector3 = points[index]
		var following: Vector3 = points[(index + 1) % points.size()]
		var tangent: Vector3 = (following - previous).normalized()
		var side: Vector3 = Vector3.UP.cross(tangent).normalized()
		if side.length_squared() < 0.0001:
			return {"valid": false, "errors": ["runoff frame is vertical at sample %d" % index]}
		var bank_degrees := float(bank_angles[index]) if not bank_angles.is_empty() else 0.0
		side = side.rotated(tangent, deg_to_rad(bank_degrees)).normalized()
		var road_normal: Vector3 = tangent.cross(side).normalized()
		var left_inner: Vector3 = current - side * half_road_width - road_normal * drop
		var left_outer: Vector3 = current - side * (half_road_width + runoff_width) - road_normal * drop
		var right_inner: Vector3 = current + side * half_road_width - road_normal * drop
		var right_outer: Vector3 = current + side * (half_road_width + runoff_width) - road_normal * drop
		left_vertices.append(left_inner)
		left_vertices.append(left_outer)
		right_vertices.append(right_inner)
		right_vertices.append(right_outer)
		for unused in range(2):
			left_normals.append(road_normal)
			right_normals.append(road_normal)
		left_uvs.append(Vector2(0.0, distance * 0.1))
		left_uvs.append(Vector2(1.0, distance * 0.1))
		right_uvs.append(Vector2(0.0, distance * 0.1))
		right_uvs.append(Vector2(1.0, distance * 0.1))
		distance += current.distance_to(following)
	for index in range(points.size()):
		var next_index: int = (index + 1) % points.size()
		var left_a: int = index * 2
		var left_b: int = next_index * 2
		var right_a: int = index * 2
		var right_b: int = next_index * 2
		left_indices.append_array(PackedInt32Array([left_a, left_a + 1, left_b, left_a + 1, left_b + 1, left_b]))
		right_indices.append_array(PackedInt32Array([right_a, right_b, right_a + 1, right_a + 1, right_b, right_b + 1]))
	var mesh := ArrayMesh.new()
	_add_surface(mesh, left_vertices, left_normals, left_uvs, left_indices)
	mesh.surface_set_name(0, "Runoff_Left")
	_add_surface(mesh, right_vertices, right_normals, right_uvs, right_indices)
	mesh.surface_set_name(1, "Runoff_Right")
	return {
		"valid": true,
		"mesh": mesh,
		"surface_count": mesh.get_surface_count(),
		"vertex_count": left_vertices.size() + right_vertices.size(),
		"triangle_count": (left_indices.size() + right_indices.size()) / 3,
		"runoff_width": runoff_width,
		"route_fingerprint": TrackDefinition.fingerprint(definition)
	}

static func _add_surface(mesh: ArrayMesh, vertices: PackedVector3Array, normals: PackedVector3Array, uvs: PackedVector2Array, indices: PackedInt32Array) -> void:
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_TEX_UV] = uvs
	arrays[Mesh.ARRAY_INDEX] = indices
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
