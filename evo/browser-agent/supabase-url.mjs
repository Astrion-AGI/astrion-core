export function normalizeSupabaseRestBase(value) {
  return String(value || "").replace(/\/+$/, "").replace(/\/rest\/v1$/i, "");
}
