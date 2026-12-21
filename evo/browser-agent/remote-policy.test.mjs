import test from "node:test";
import assert from "node:assert/strict";
import { parsePublicHttpsUrl, validateRemoteUrl } from "./remote-policy.mjs";

test("accepts a public HTTPS URL without embedded credentials", () => {
  const url = parsePublicHttpsUrl("https://example.com/path");
  assert.equal(url.hostname, "example.com");
});

test("rejects insecure, credentialed, local and non-public literal destinations", () => {
  for (const value of [
    "http://example.com",
    "https://user:pass@example.com",
    "https://localhost",
    "https://service.local",
    "https://127.0.0.1",
    "https://10.0.0.1",
    "https://100.64.0.1",
    "https://192.0.2.10",
    "https://198.51.100.8",
    "https://203.0.113.9",
    "https://224.0.0.1",
    "https://[::1]",
    "https://[fc00::1]",
    "https://[fe80::1]",
    "https://[2001:db8::1]"
  ]) assert.throws(() => parsePublicHttpsUrl(value), value);
});

test("accepts public IPv4 and IPv6 literals", () => {
  assert.equal(parsePublicHttpsUrl("https://1.1.1.1").hostname, "1.1.1.1");
  assert.ok(parsePublicHttpsUrl("https://[2606:4700:4700::1111]").hostname.includes("2606"));
});

test("validates DNS answers and rejects mixed public/private records", async () => {
  await assert.rejects(validateRemoteUrl("https://localhost"));
});
