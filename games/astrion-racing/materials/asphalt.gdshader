shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

varying vec3 world_position;

float hash21(vec2 point) {
	point = fract(point * vec2(123.34, 456.21));
	point += dot(point, point + 45.32);
	return fract(point.x * point.y);
}

float value_noise(vec2 point) {
	vec2 cell = floor(point);
	vec2 local = fract(point);
	local = local * local * (3.0 - 2.0 * local);
	float a = hash21(cell);
	float b = hash21(cell + vec2(1.0, 0.0));
	float c = hash21(cell + vec2(0.0, 1.0));
	float d = hash21(cell + vec2(1.0, 1.0));
	return mix(mix(a, b, local.x), mix(c, d, local.x), local.y);
}

void vertex() {
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 road_space = world_position.xz;
	float broad_variation = value_noise(road_space * 0.11);
	float aggregate = value_noise(road_space * 2.6);
	float micro_grain = hash21(floor(road_space * 24.0));
	float wear = value_noise(vec2(road_space.x * 0.13, road_space.y * 2.1));
	float rubber_streak = smoothstep(0.61, 0.82, wear);
	float puddle_noise = value_noise(road_space * 0.19 + vec2(17.3, 8.1));
	float puddle_mask = smoothstep(0.73, 0.91, puddle_noise) * 0.42;
	// Low-amplitude animated wavelets give wet patches a moving specular response.
	// World-space phase keeps the effect stable as the camera moves; TIME is shader-local.
	float ripple_a = sin((road_space.x + road_space.y * 0.37) * 7.0 - TIME * 2.2);
	float ripple_b = sin((road_space.y - road_space.x * 0.24) * 5.3 - TIME * 1.6);
	float ripple_height = (ripple_a + ripple_b) * 0.0025 * puddle_mask;
	float ripple_crest = 0.5 + 0.25 * (ripple_a + ripple_b);
	vec3 ripple_normal = normalize(vec3(dFdx(ripple_height), 1.0, dFdy(ripple_height)));
	NORMAL = normalize(mix(vec3(0.0, 1.0, 0.0), ripple_normal, puddle_mask));
	float aggregate_detail = (aggregate - 0.5) * 0.16 + (micro_grain - 0.5) * 0.035;
	float surface_value = 0.91 + broad_variation * 0.16 + aggregate_detail;
	vec3 asphalt_base = vec3(0.20, 0.215, 0.24) * surface_value;
	vec3 rubber = vec3(0.105, 0.115, 0.135) * surface_value;
	vec3 wet_surface = vec3(0.19, 0.21, 0.24) * surface_value;
	vec3 dry_road = mix(asphalt_base, rubber, rubber_streak * 0.28);
	ALBEDO = mix(dry_road, wet_surface, puddle_mask);
	ROUGHNESS = mix(0.76 - aggregate * 0.12, 0.16 + ripple_crest * 0.08, puddle_mask);
	METALLIC = mix(0.035, 0.12, puddle_mask);
	SPECULAR = 0.82;
}
