import { isValidTenantId, validateEnquiryInput, validateEnquiryUpdate } from "./validation.ts";

const tenant = "11111111-1111-4111-8111-111111111111";

function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

Deno.test("accepts a valid English enquiry", () => {
  assertEquals(validateEnquiryInput({
    tenant_id: tenant, request_text: "Please quote a repair.", language: "en",
  }), {
    tenant_id: tenant, customer_label: "", request_text: "Please quote a repair.", language: "en",
  });
});

Deno.test("accepts French and trims request text", () => {
  assertEquals(validateEnquiryInput({
    tenant_id: tenant, request_text: "  Bonjour  ", language: "fr",
  })?.request_text, "Bonjour");
});

Deno.test("rejects invalid tenant, empty text, and oversized text", () => {
  assertEquals(isValidTenantId("not-a-uuid"), false);
  assertEquals(validateEnquiryInput({ tenant_id: "bad", request_text: "x" }), null);
  assertEquals(validateEnquiryInput({ tenant_id: tenant, request_text: " " }), null);
  assertEquals(validateEnquiryInput({ tenant_id: tenant, request_text: "x".repeat(8001) }), null);
});

Deno.test("rejects invalid language and overlong customer label", () => {
  assertEquals(validateEnquiryInput({ tenant_id: tenant, request_text: "x", language: "de" }), null);
  assertEquals(validateEnquiryInput({ tenant_id: tenant, request_text: "x", customer_label: "x".repeat(121) }), null);
});

Deno.test("rejects arrays and null bodies", () => {
  assertEquals(validateEnquiryInput(null), null);
  assertEquals(validateEnquiryInput([]), null);
});

Deno.test("accepts safe enquiry status and follow-up updates", () => {
  assertEquals(validateEnquiryUpdate({ status: "qualified" }), { status: "qualified" });
  assertEquals(validateEnquiryUpdate({ follow_up_at: null }), { follow_up_at: null });
  assertEquals(validateEnquiryUpdate({ follow_up_at: "2026-12-20T10:00:00.000Z" }), { follow_up_at: "2026-12-20T10:00:00.000Z" });
});

Deno.test("rejects unsafe enquiry updates", () => {
  assertEquals(validateEnquiryUpdate({ status: "admin" }), null);
  assertEquals(validateEnquiryUpdate({ tenant_id: tenant }), null);
  assertEquals(validateEnquiryUpdate({ follow_up_at: "tomorrow" }), null);
  assertEquals(validateEnquiryUpdate({ follow_up_at: "2026-02-31T10:00:00.000Z" }), null);
  assertEquals(validateEnquiryUpdate({}), null);
  assertEquals(validateEnquiryUpdate([]), null);
});
