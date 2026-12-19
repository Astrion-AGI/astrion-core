import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { ModelGateway, MockModelAdapter } from "./model-gateway.ts";
const validRequest = {
  purpose: "summarize" as const,
  systemInstruction: "Summarize the supplied text without inventing facts.",
  untrustedInput: "Synthetic example text.",
  maxOutputTokens: 200,
  estimatedMaxCostUsd: 0,
};
Deno.test("mock adapter returns an explicit mock result", async () => {
  const result = await new ModelGateway(new MockModelAdapter()).run(validRequest);
  assertEquals(result.mock, true);
  assertEquals(result.provider, "mock");
  assertEquals(result.model, "deterministic-mock-v1");
});
Deno.test("gateway rejects oversized input", async () => {
  await assertRejects(() => new ModelGateway(new MockModelAdapter()).run({ ...validRequest, untrustedInput: "x".repeat(10_001) }), Error, "character limit");
});
Deno.test("gateway rejects excessive output tokens", async () => {
  await assertRejects(() => new ModelGateway(new MockModelAdapter()).run({ ...validRequest, maxOutputTokens: 601 }), Error, "output limit");
});
Deno.test("gateway rejects estimated cost above policy", async () => {
  await assertRejects(() => new ModelGateway(new MockModelAdapter()).run({ ...validRequest, estimatedMaxCostUsd: 0.021 }), Error, "cost exceeds");
});
