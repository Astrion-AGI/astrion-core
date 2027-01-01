extends RefCounted

## Shared INFERNO R shell sculpting, subdivision and normal rebuilding.
## Both the playable race car and the 360° studio use this exact geometry path.

static func _orient_surface_outward(arrays: Array) -> void:
	# The source GLB's body and roof shells have inward-facing triangle winding.
	# Normalize closed-shell orientation before subdivision; rebuilt normals then
	# face the studio lights and exterior camera instead of shading the cabin side.
	var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	if vertices.size() < 4 or indices.size() < 12 or indices.size() % 3 != 0:
		return
	var signed_volume := 0.0
	for face_index in range(0, indices.size(), 3):
		var a := indices[face_index]
		var b := indices[face_index + 1]
		var c := indices[face_index + 2]
		if a < 0 or b < 0 or c < 0 or a >= vertices.size() or b >= vertices.size() or c >= vertices.size():
			return
		signed_volume += vertices[a].dot(vertices[b].cross(vertices[c])) / 6.0
	if signed_volume < -0.000001:
		for face_index in range(0, indices.size(), 3):
			var swap_index := indices[face_index + 1]
			indices[face_index + 1] = indices[face_index + 2]
			indices[face_index + 2] = swap_index
		arrays[Mesh.ARRAY_INDEX] = indices

static func sculpt_body_surfaces(model: Node3D) -> void:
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
			if source_mesh.surface_get_primitive_type(surface_index) == Mesh.PRIMITIVE_TRIANGLES:
				_orient_surface_outward(arrays)
				sculpted_mesh.add_surface_from_arrays(source_mesh.surface_get_primitive_type(surface_index), arrays)
			var source_material := source_mesh.surface_get_material(surface_index)
			if source_material != null:
				sculpted_mesh.surface_set_material(sculpted_mesh.get_surface_count() - 1, source_material)
		if sculpted_mesh.get_surface_count() > 0:
			body_part.mesh = sculpted_mesh

static func subdivide_body_mesh(source_mesh: ArrayMesh) -> ArrayMesh:
	# One Loop-subdivision pass adds curvature to the low-poly hero shell while
	# keeping the mobile triangle budget modest. Boundary edges stay anchored
	# with the standard crease rule; interior vertices and edges are smoothed.
	var subdivided_mesh := ArrayMesh.new()
	for surface_index in range(source_mesh.get_surface_count()):
		if source_mesh.surface_get_primitive_type(surface_index) != Mesh.PRIMITIVE_TRIANGLES:
			subdivided_mesh.add_surface_from_arrays(
				source_mesh.surface_get_primitive_type(surface_index),
				source_mesh.surface_get_arrays(surface_index)
			)
			continue
		var source_arrays := source_mesh.surface_get_arrays(surface_index)
		var vertices: PackedVector3Array = source_arrays[Mesh.ARRAY_VERTEX]
		var source_indices: PackedInt32Array = source_arrays[Mesh.ARRAY_INDEX]
		if vertices.size() < 4:
			subdivided_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, source_arrays)
			continue
		var indices := source_indices
		if indices.is_empty():
			indices.resize(vertices.size())
			for index in range(vertices.size()):
				indices[index] = index
		if indices.size() < 3 or indices.size() % 3 != 0:
			subdivided_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, source_arrays)
			continue

		# The source GLB contains a small number of zero-area shell faces.
		# Exclude them before building edge adjacency so subdivision cannot
		# multiply invalid triangles into the runtime body mesh.
		var valid_indices := PackedInt32Array()
		for face_index in range(0, indices.size(), 3):
			var a := indices[face_index]
			var b := indices[face_index + 1]
			var c := indices[face_index + 2]
			if a < 0 or b < 0 or c < 0 or a >= vertices.size() or b >= vertices.size() or c >= vertices.size():
				continue
			var face_area_squared := (vertices[b] - vertices[a]).cross(vertices[c] - vertices[a]).length_squared()
			if face_area_squared <= 0.00000001:
				continue
			valid_indices.append(a)
			valid_indices.append(b)
			valid_indices.append(c)
		indices = valid_indices
		if indices.is_empty():
			continue

		var neighbors: Array = []
		var boundary_neighbors: Array = []
		for vertex_index in range(vertices.size()):
			neighbors.append({})
			boundary_neighbors.append([])
		var edge_opposites: Dictionary = {}
		var edge_keys: Array[Vector2i] = []
		for face_index in range(0, indices.size(), 3):
			var a := indices[face_index]
			var b := indices[face_index + 1]
			var d := indices[face_index + 2]
			for pair in [[a, b, d], [b, d, a], [d, a, b]]:
				var first: int = pair[0]
				var second: int = pair[1]
				var opposite: int = pair[2]
				neighbors[first][second] = true
				neighbors[second][first] = true
				var edge := Vector2i(mini(first, second), maxi(first, second))
				if not edge_opposites.has(edge):
					edge_opposites[edge] = []
					edge_keys.append(edge)
				edge_opposites[edge].append(opposite)
		for edge in edge_keys:
			var opposites: Array = edge_opposites[edge]
			if opposites.size() == 1:
				boundary_neighbors[edge.x].append(edge.y)
				boundary_neighbors[edge.y].append(edge.x)

		var refined_vertices := PackedVector3Array()
		refined_vertices.resize(vertices.size() + edge_keys.size())
		for vertex_index in range(vertices.size()):
			var point := vertices[vertex_index]
			var boundary: Array = boundary_neighbors[vertex_index]
			if boundary.size() == 2:
				refined_vertices[vertex_index] = point * 0.75 + (
					vertices[boundary[0]] + vertices[boundary[1]]
				) * 0.125
			else:
				var adjacent: Dictionary = neighbors[vertex_index]
				var valence := adjacent.size()
				if valence < 3:
					refined_vertices[vertex_index] = point
					continue
				var beta := 3.0 / 16.0 if valence == 3 else 3.0 / (8.0 * float(valence))
				var neighbor_sum := Vector3.ZERO
				for neighbor_index in adjacent:
					neighbor_sum += vertices[int(neighbor_index)]
				refined_vertices[vertex_index] = point * (1.0 - float(valence) * beta) + neighbor_sum * beta

		var edge_vertex_indices: Dictionary = {}
		for edge_index in range(edge_keys.size()):
			var edge: Vector2i = edge_keys[edge_index]
			var a := vertices[edge.x]
			var b := vertices[edge.y]
			var opposites: Array = edge_opposites[edge]
			var edge_point := (a + b) * 0.5
			if opposites.size() == 2:
				edge_point = (a + b) * 0.375 + (
					vertices[int(opposites[0])] + vertices[int(opposites[1])]
				) * 0.125
			var new_index := vertices.size() + edge_index
			refined_vertices[new_index] = edge_point
			edge_vertex_indices[edge] = new_index

		var refined_indices := PackedInt32Array()
		refined_indices.resize(indices.size() * 4)
		var write_index := 0
		for face_index in range(0, indices.size(), 3):
			var a := indices[face_index]
			var b := indices[face_index + 1]
			var d := indices[face_index + 2]
			var ab: int = edge_vertex_indices[Vector2i(mini(a, b), maxi(a, b))]
			var bd: int = edge_vertex_indices[Vector2i(mini(b, d), maxi(b, d))]
			var da: int = edge_vertex_indices[Vector2i(mini(d, a), maxi(d, a))]
			for triangle in [[a, ab, da], [b, bd, ab], [d, da, bd], [ab, bd, da]]:
				for vertex_index in triangle:
					refined_indices[write_index] = vertex_index
					write_index += 1

		var refined_arrays: Array = []
		refined_arrays.resize(Mesh.ARRAY_MAX)
		refined_arrays[Mesh.ARRAY_VERTEX] = refined_vertices
		refined_arrays[Mesh.ARRAY_INDEX] = refined_indices
		var source_uvs = source_arrays[Mesh.ARRAY_TEX_UV]
		if source_uvs is PackedVector2Array and source_uvs.size() == vertices.size():
			var refined_uvs := PackedVector2Array()
			refined_uvs.resize(refined_vertices.size())
			for vertex_index in range(source_uvs.size()):
				refined_uvs[vertex_index] = source_uvs[vertex_index]
			for edge_index in range(edge_keys.size()):
				var edge: Vector2i = edge_keys[edge_index]
				refined_uvs[vertices.size() + edge_index] = (
					source_uvs[edge.x] + source_uvs[edge.y]
				) * 0.5
			refined_arrays[Mesh.ARRAY_TEX_UV] = refined_uvs
		subdivided_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, refined_arrays)
		var source_material := source_mesh.surface_get_material(surface_index)
		if source_material != null:
			subdivided_mesh.surface_set_material(surface_index, source_material)
	return subdivided_mesh

static func refine_body_geometry(model: Node3D) -> void:
	for node_name in ["BODY_Shell_Hero", "CABIN_Roof_Shell"]:
		var body_part := model.find_child(node_name, true, false) as MeshInstance3D
		if body_part != null and body_part.mesh is ArrayMesh:
			body_part.mesh = subdivide_body_mesh(body_part.mesh as ArrayMesh)

static func smooth_body_surfaces(model: Node3D) -> void:
	# The hero shell and canopy carry the silhouette. Rebuild their vertex normals
	# by welding coincident positions so broad paint panels shade continuously,
	# while leaving the deliberately sharp aero, glass and carbon details untouched.
	for node_name in ["BODY_Shell_Hero", "CABIN_Roof_Shell"]:
		var body_part := model.find_child(node_name, true, false) as MeshInstance3D
		if body_part == null or body_part.mesh == null:
			continue
		var source_mesh := body_part.mesh
		var smooth_mesh := ArrayMesh.new()
		for surface_index in range(source_mesh.get_surface_count()):
			var arrays := source_mesh.surface_get_arrays(surface_index)
			var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
			var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
			if vertices.is_empty() or indices.size() < 3:
				continue
			var accumulated: Dictionary = {}
			for triangle_index in range(0, indices.size(), 3):
				var ia := indices[triangle_index]
				var ib := indices[triangle_index + 1]
				var ic := indices[triangle_index + 2]
				var face_normal := (vertices[ib] - vertices[ia]).cross(vertices[ic] - vertices[ia]).normalized()
				for vertex_index in [ia, ib, ic]:
					var vertex := vertices[vertex_index]
					var key := Vector3i(roundi(vertex.x * 10000.0), roundi(vertex.y * 10000.0), roundi(vertex.z * 10000.0))
					accumulated[key] = accumulated.get(key, Vector3.ZERO) + face_normal
			var normals := PackedVector3Array()
			normals.resize(vertices.size())
			for vertex_index in range(vertices.size()):
				var vertex := vertices[vertex_index]
				var key := Vector3i(roundi(vertex.x * 10000.0), roundi(vertex.y * 10000.0), roundi(vertex.z * 10000.0))
				normals[vertex_index] = (accumulated.get(key, Vector3.UP) as Vector3).normalized()
			arrays[Mesh.ARRAY_NORMAL] = normals
			smooth_mesh.add_surface_from_arrays(source_mesh.surface_get_primitive_type(surface_index), arrays)
			var source_material := source_mesh.surface_get_material(surface_index)
			if source_material != null:
				smooth_mesh.surface_set_material(smooth_mesh.get_surface_count() - 1, source_material)
		if smooth_mesh.get_surface_count() > 0:
			body_part.mesh = smooth_mesh
