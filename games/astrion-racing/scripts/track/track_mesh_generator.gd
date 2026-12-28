extends RefCounted
class_name TrackMeshGenerator

## Pure geometry builder: one bank-aware route frame drives render and collision geometry.
## Positive bank raises the driver's right edge; negative bank raises the left edge.
static func build_road(definition: Dictionary) -> Dictionary:
	var validation: Dictionary = TrackDefinition.validate(definition)
	if not validation["valid"]:
		return {"valid": false, "errors": validation["errors"]}
	var points: Array = definition["centerline"]
	var bank_angles: Array = definition.get("bank_angles_degrees", [])
	var half_width := float(definition["road_width"]) * 0.5
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var uvs := PackedVector2Array()
	var indices := PackedInt32Array()
	var collision_faces := PackedVector3Array()
	var accumulated_distance := 0.0
	var side_vectors: Array[Vector3] = []
	var normal_vectors: Array[Vector3] = []
	for index in range(points.size()):
		var previous: Vector3 = points[(index - 1 + points.size()) % points.size()]
		var following: Vector3 = points[(index + 1) % points.size()]
		var tangent := (following - previous).normalized()
		var flat_side := Vector3.UP.cross(tangent).normalized()
		if tangent.length_squared() < 0.0001 or flat_side.length_squared() < 0.0001:
			return {"valid": false, "errors": ["centerline tangent is degenerate or vertical at sample %d" % index]}
		var bank_degrees := float(bank_angles[index]) if not bank_angles.is_empty() else 0.0
		var side := flat_side.rotated(tangent, deg_to_rad(bank_degrees)).normalized()
		var surface_normal := tangent.cross(side).normalized()
		if surface_normal.length_squared() < 0.0001:
			return {"valid": false, "errors": ["road surface frame is degenerate at sample %d" % index]}
		side_vectors.append(side)
		normal_vectors.append(surface_normal)
	for index in range(points.size()):
		var center: Vector3 = points[index]
		var side: Vector3 = side_vectors[index]
		var left := center - side * half_width
		var right := center + side * half_width
		if index > 0:
			accumulated_distance += center.distance_to(points[index - 1])
		vertices.append(left)
		vertices.append(right)
		normals.append(normal_vectors[index])
		normals.append(normal_vectors[index])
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
		"banked_sample_count": bank_angles.filter(func(value: Variant) -> bool: return absf(float(value)) > 0.001).size(),
		"route_fingerprint": TrackDefinition.fingerprint(definition)
	}
