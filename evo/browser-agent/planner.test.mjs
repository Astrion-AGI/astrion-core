import test from "node:test";
import assert from "node:assert/strict";
import { generateNextAction, validatePlannerResult } from "./planner.mjs";

const page = {
  title: "Demo",
  url: "https://example.com",
  text: "A public demo page",
  buttons: [{ text: "Open details", disabled: false }],
  links: [{ text: "Learn more", href: "https://iana.org/help/example-domains" }],
  fields: [{ label: "Company name", kind: "text", disabled: false }]
};

test("accepts only an exact visible button target", () => {
  const plan = validatePlannerResult({
    status: "action", message: "Open the details panel.",
    action: { type: "click", target: "Open details" }
  }, page);
  assert.deepEqual(plan.action, { type: "click", target: "Open details" });
});

test("accepts only an exact visible HTTPS link target", () => {
  const plan = validatePlannerResult({
    status: "action", message: "Open the documentation link.",
    action: { type: "open_link", target: "Learn more" }
  }, page);
  assert.deepEqual(plan.action, { type: "open_link", target: "Learn more" });
});

test("rejects unsafe or invented link targets", () => {
  const unsafe = { buttons: [], fields: [], links: [{ text: "Continue", href: "javascript:alert(1)" }] };
  assert.throws(() => validatePlannerResult({ status: "action", message: "Open link.", action: { type: "open_link", target: "Continue" } }, unsafe), /blocked|valid website URL/i);
  assert.throws(() => validatePlannerResult({ status: "action", message: "Open link.", action: { type: "open_link", target: "Unknown" } }, page), /exact visible label/);
});

test("accepts only an exact visible field target", () => {
  const plan = validatePlannerResult({
    status: "action", message: "Enter the company name.",
    action: { type: "fill", target: "Company name", value: "Astrion" }
  }, page);
  assert.equal(plan.action.value, "Astrion");
});

test("rejects invented targets", () => {
  assert.throws(() => validatePlannerResult({
    status: "action", message: "Click submit.",
    action: { type: "click", target: "Submit" }
  }, page), /exact visible label/);
});

test("allows ask/done only without actions", () => {
  assert.equal(validatePlannerResult({ status: "ask", message: "Need clarification.", action: null }, page).status, "ask");
  assert.equal(validatePlannerResult({ status: "done", message: "The task appears complete.", action: null }, page).status, "done");
});

test("rejects malformed or unsupported plans", () => {
  assert.throws(() => validatePlannerResult("not json", page), /invalid JSON/);
  assert.throws(() => validatePlannerResult({ status: "action", message: "Do it", action: { type: "navigate", target: "x" } }, page), /unsupported action/);
});

test("does not call provider when API key is missing", async () => {
  await assert.rejects(
    generateNextAction({ goal: "Open details", page, apiKey: "", fetchImpl: async () => { throw new Error("must not run"); } }),
    /not configured/
  );
});

test("uses Responses API and validates provider output", async () => {
  let request;
  const plan = await generateNextAction({
    goal: "Open the details panel",
    page,
    apiKey: "test-key",
    model: "test-model",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return {
        ok: true,
        json: async () => ({ output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({
          status: "action", message: "Open details.", action: { type: "click", target: "Open details" }
        }) }] }] })
      };
    }
  });
  assert.equal(request.url, "https://api.openai.com/v1/responses");
  assert.equal(request.options.headers.authorization, "Bearer test-key");
  const payload = JSON.parse(request.options.body);
  assert.equal(payload.store, false);
  assert.deepEqual(payload.reasoning, { effort: "low" });
  assert.equal(plan.action.target, "Open details");
});

test("rejects misleading sensitive labels even when field kind is text", () => {
  const disguised = { buttons: [], fields: [{ label: "Contact email", kind: "text", disabled: false }] };
  assert.throws(() => validatePlannerResult({ status: "action", message: "Fill it.", action: { type: "fill", target: "Contact email", value: "x@y.com" } }, disguised), /enabled, safe/);
});

test("rejects disabled controls and sensitive field types", () => {
  const unsafePage = {
    buttons: [{ text: "Disabled option", disabled: true }],
    fields: [{ label: "Email address", kind: "email", disabled: false }]
  };
  assert.throws(() => validatePlannerResult({
    status: "action", message: "Click it.",
    action: { type: "click", target: "Disabled option" }
  }, unsafePage), /enabled, safe/);
  assert.throws(() => validatePlannerResult({
    status: "action", message: "Fill it.",
    action: { type: "fill", target: "Email address", value: "user@example.com" }
  }, unsafePage), /enabled, safe/);
});

test("rejects sign-in and sign-out buttons", () => {
  const unsafePage = { buttons: [{ text: "Log in", disabled: false }], fields: [] };
  assert.throws(() => validatePlannerResult({
    status: "action", message: "Sign in.",
    action: { type: "click", target: "Log in" }
  }, unsafePage), /blocked/);
});
