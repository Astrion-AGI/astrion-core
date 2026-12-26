shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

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
	float surface_value = 0.88 + broad_variation * 0.09 + aggregate * 0.045 + fine_grain * 0.025;
	vec3 asphalt_base = vec3(0.047, 0.055, 0.069);
	ALBEDO = asphalt_base * surface_value;
	ROUGHNESS = 0.94;
	METALLIC = 0.015;
}
