import test from "node:test";
import assert from "node:assert/strict";
import { isPublicAddress, validatePublicUrl, resolvePublicAddresses, isBrowserInternalUrl } from "./network-policy.mjs";

test("accepts public HTTPS URLs and rejects unsafe schemes and credentials", () => {
  assert.equal(validatePublicUrl("https://example.com").hostname, "example.com");
  for (const raw of ["http://example.com", "https://user:pass@example.com", "https://localhost", "https://service.local"]) {
    assert.throws(() => validatePublicUrl(raw));
  }
});

test("rejects non-global IPv4 and IPv6 address classes", () => {
  for (const ip of ["0.0.0.0", "10.0.0.1", "127.0.0.1", "169.254.1.1", "192.0.2.1", "198.51.100.1", "203.0.113.1", "224.0.0.1", "::1", "fc00::1", "fe80::1", "2001:db8::1"]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  assert.equal(isPublicAddress("1.1.1.1"), true);
  assert.equal(isPublicAddress("2606:4700:4700::1111"), true);
});

test("rejects mixed public/private DNS answers", async () => {
  await assert.rejects(resolvePublicAddresses("mixed.example", async () => [
    { address: "1.1.1.1", family: 4 },
    { address: "127.0.0.1", family: 4 }
  ]), /non-public or mixed/);
});

test("returns validated IP addresses for the pinned proxy", async () => {
  assert.deepEqual(await resolvePublicAddresses("public.example", async () => [
    { address: "1.1.1.1", family: 4 }
  ]), ["1.1.1.1"]);
});

test("allows only browser-local document and media schemes through the network guard", () => {
  for (const value of ["about:blank", "about:srcdoc", "data:text/plain,hello", "blob:https://www.youtube.com/123"]) {
    assert.equal(isBrowserInternalUrl(value), true, value);
  }
  for (const value of ["https://example.com", "http://127.0.0.1", "file:///etc/passwd", "javascript:alert(1)"]) {
    assert.equal(isBrowserInternalUrl(value), false, value);
  }
});
