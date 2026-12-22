Deno.test("dispatcher requires an exact explicit true feature flag", () => {
  assertEquals(isDispatchExplicitlyEnabled("true"), true);
  for (const value of [undefined, "", "TRUE", "1", "yes", "false"]) {
    assertEquals(isDispatchExplicitlyEnabled(value), false);
  }
});

import { assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { isDispatchExplicitlyEnabled, parseDispatchInput, readBoundedBody } from "./security.ts";

const valid = {
  tenant_id: "123e4567-e89b-42d3-a456-426614174000",
  target_url: "https://example.org/research?q=astrion",
  max_text_chars: 8000,
};

Deno.test("accepts a valid HTTPS public-page request", () => {
  const parsed = parseDispatchInput(valid);
  assertEquals(parsed.tenantId, valid.tenant_id);
  assertEquals(parsed.targetUrl.href, valid.target_url);
  assertEquals(parsed.maxTextChars, 8000);
});

Deno.test("rejects non-object and unknown request fields", () => {
  assertThrows(() => parseDispatchInput(null), Error, "Invalid request");
  assertThrows(() => parseDispatchInput({ ...valid, command: "click" }), Error, "Unsupported");
});

Deno.test("rejects invalid workspace identifiers", () => {
  assertThrows(() => parseDispatchInput({ ...valid, tenant_id: "not-a-uuid" }), Error, "workspace");
});

Deno.test("rejects non-HTTPS, credentials, nonstandard ports and local hosts", () => {
  for (const target_url of [
    "http://example.org",
    "https://user:pass@example.org",
    "https://example.org:8443",
    "https://localhost",
    "https://private.local",
    "https://service.internal",
    "https://host.test",
  ]) {
    assertThrows(() => parseDispatchInput({ ...valid, target_url }), Error);
  }
});

Deno.test("rejects oversized URL and invalid text limits including numeric strings", () => {
  assertThrows(() => parseDispatchInput({ ...valid, target_url: "https://" + "a".repeat(2048) + ".org" }), Error);
  for (const max_text_chars of ["8000", 999, 12001, 1.5, NaN]) {
    assertThrows(() => parseDispatchInput({ ...valid, max_text_chars }), Error);
  }
});

Deno.test("bounds request body while streaming", async () => {
  const request = new Request("https://dispatcher.invalid", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(valid),
  });
  assertEquals(await readBoundedBody(request, 3000), JSON.stringify(valid));

  const oversized = new Request("https://dispatcher.invalid", {
    method: "POST",
    body: "x".repeat(3001),
  });
  await assertRejects(() => readBoundedBody(oversized, 3000), Error, "too large");
});
