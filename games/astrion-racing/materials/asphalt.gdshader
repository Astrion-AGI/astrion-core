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
	float broad_variation = value_noise(road_space * 0.075);
	float aggregate = value_noise(road_space * 1.8);
	float fine_grain = hash21(floor(road_space * 18.0));
	float puddle_noise = value_noise(road_space * 0.42 + vec2(13.7, 4.2));
	float puddle_mask = smoothstep(0.57, 0.78, puddle_noise);
	float rubber_streak = smoothstep(0.68, 0.91, value_noise(vec2(road_space.x * 0.22, road_space.y * 1.7)));
	float surface_value = 0.88 + broad_variation * 0.09 + aggregate * 0.045 + fine_grain * 0.025;
	vec3 asphalt_base = vec3(0.025, 0.034, 0.048);
	vec3 rubber = vec3(0.012, 0.016, 0.023);
	ALBEDO = mix(asphalt_base * surface_value, rubber, rubber_streak * 0.32);
	ROUGHNESS = mix(0.86, 0.2, puddle_mask * 0.82);
	METALLIC = mix(0.04, 0.28, puddle_mask);
	SPECULAR = 0.62;
}
