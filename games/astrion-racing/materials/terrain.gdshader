shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

varying vec3 world_position;

float hash21(vec2 point) {
	point = fract(point * vec2(127.1, 311.7));
	point += dot(point, point + 74.7);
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
	vec2 ground_uv = world_position.xz;
	float broad = value_noise(ground_uv * 0.035);
	float patches = value_noise(ground_uv * 0.16);
	float fine = hash21(floor(ground_uv * 2.8));
	float variation = (broad - 0.5) * 0.20 + (patches - 0.5) * 0.11 + (fine - 0.5) * 0.025;
	vec3 grass_base = vec3(0.045, 0.205, 0.105);
	vec3 sunlit_grass = vec3(0.095, 0.265, 0.135);
	vec3 shadow_grass = vec3(0.025, 0.125, 0.078);
	vec3 grass = mix(shadow_grass, sunlit_grass, clamp(0.48 + broad * 0.42 + variation, 0.0, 1.0));
	ALBEDO = mix(grass_base, grass, 0.72);
	ROUGHNESS = 0.98;
	METALLIC = 0.0;
}
