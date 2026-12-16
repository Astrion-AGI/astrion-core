export type EnquiryInput = {
  tenant_id: string;
  customer_label: string;
  request_text: string;
  language: "en" | "fr";
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateEnquiryInput(value: unknown): EnquiryInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.tenant_id !== "string" || !UUID.test(input.tenant_id)) return null;
  if (typeof input.request_text !== "string") return null;
  const requestText = input.request_text.trim();
  if (requestText.length < 1 || requestText.length > 8000) return null;
  const customerLabel = input.customer_label === undefined ? "" : input.customer_label;
  if (typeof customerLabel !== "string" || customerLabel.length > 120) return null;
  const language = input.language === undefined ? "en" : input.language;
  if (language !== "en" && language !== "fr") return null;
  return {
    tenant_id: input.tenant_id,
    customer_label: customerLabel.trim(),
    request_text: requestText,
    language,
  };
}

export function isValidTenantId(value: string | null): value is string {
  return typeof value === "string" && UUID.test(value);
}

export type EnquiryUpdate = {
  status?: "new" | "qualified" | "waiting" | "quoted" | "won" | "lost";
  follow_up_at?: string | null;
};

export function validateEnquiryUpdate(value: unknown): EnquiryUpdate | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const allowed = new Set(["status", "follow_up_at"]);
  if (Object.keys(input).length === 0 || Object.keys(input).some((key) => !allowed.has(key))) return null;
  const result: EnquiryUpdate = {};
  if ("status" in input) {
    if (!["new", "qualified", "waiting", "quoted", "won", "lost"].includes(String(input.status))) return null;
    result.status = input.status as EnquiryUpdate["status"];
  }
  if ("follow_up_at" in input) {
    if (input.follow_up_at !== null) {
      if (typeof input.follow_up_at !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.follow_up_at)) return null;
      const parsed = Date.parse(input.follow_up_at);
      if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== input.follow_up_at) return null;
    }
    result.follow_up_at = input.follow_up_at as string | null;
  }
  return result;
}
