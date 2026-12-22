import test from "node:test";
import assert from "node:assert/strict";
import { validatePublicUrl, validateAction, isBlockedButton, isBlockedLink, isSensitiveInput, assertApprovalPage } from "./policy.mjs";

test("allows public HTTPS sites", () => {
  assert.equal(validatePublicUrl("https://example.com/path").hostname, "example.com");
});
test("blocks insecure, private and literal IPv6 destinations", () => {
  for (const url of ["http://example.com", "https://localhost", "https://127.0.0.1", "https://192.168.1.2", "https://[::1]", "https://[2606:4700:4700::1111]", "file:///etc/passwd"]) {
    assert.throws(() => validatePublicUrl(url));
  }
});
test("accepts visible HTTPS link actions without a text payload", () => {
  assert.deepEqual(validateAction({ type: "open_link", target: "Learn more" }), { type: "open_link", target: "Learn more" });
  assert.equal(isBlockedLink({ text: "Learn more", href: "https://iana.org/help/example-domains" }), false);
});
test("blocks risky and downloadable links", () => {
  assert.equal(isBlockedLink({ text: "Submit application", href: "https://example.com/" }), true);
  assert.equal(isBlockedLink({ text: "Download report", href: "https://example.com/report", download: true }), true);
  assert.equal(isBlockedLink({ text: "Continue", href: "https://example.com/checkout" }), true);
});

test("accepts a constrained text-field action", () => {
  assert.deepEqual(validateAction({type:"fill",target:"Company name",value:"Astrion"}), {type:"fill",target:"Company name",value:"Astrion"});
});
test("blocks high-impact actions and credential fields", () => {
  for (const action of [
    {type:"click",target:"Submit application"},
    {type:"click",target:"Delete account"},
    {type:"fill",target:"Password",value:"secret"},
    {type:"fill",target:"Bank account",value:"123"}
  ]) assert.throws(() => validateAction(action));
});
test("blocks sensitive fields even when their HTML type is misleading", () => {
  assert.equal(isSensitiveInput({ label: "Work email", type: "text" }), true);
  assert.equal(isSensitiveInput({ label: "Contact phone", type: "text" }), true);
  assert.equal(isSensitiveInput({ label: "Contact", type: "tel" }), true);
  assert.equal(isSensitiveInput({ label: "Contact", type: "text", autocomplete: "tel-national" }), true);
  assert.equal(isSensitiveInput({ label: "Company name", type: "text" }), false);
  assert.throws(() => validateAction({ type: "fill", target: "Work email", value: "person@example.com" }), /personal-data/);
});
test("blocks submit buttons even if their visible label looks harmless", () => {
  assert.equal(isBlockedButton({text:"Continue",type:"submit"}), true);
  assert.equal(isBlockedButton({text:"Open details",type:"button"}), false);
});

test("one-use approvals are bound to the exact page URL", () => {
  assert.equal(assertApprovalPage("https://example.com/form", "https://example.com/form"), true);
  assert.throws(() => assertApprovalPage("https://example.com/other", "https://example.com/form"), /page changed/i);
  assert.throws(() => assertApprovalPage("https://evil.example", "https://example.com/form"), /page changed/i);
});
