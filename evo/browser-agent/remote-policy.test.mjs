import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { isReadOnlyRequestMethod, parseMaxTextChars, parsePublicHttpsUrl, resolvePublicAddresses, validateRemoteUrl } from "./remote-policy.mjs";

test("accepts a public HTTPS URL without embedded credentials", () => {
  const url = parsePublicHttpsUrl("https://example.com/path");
  assert.equal(url.hostname, "example.com");
});

test("rejects insecure, credentialed, local and non-public literal destinations", () => {
  for (const value of [
    "http://example.com",
    "https://user:pass@example.com",
    "https://example.com:8443",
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

test("rejects DNS responses containing any private or non-global address", async () => {
  const url = parsePublicHttpsUrl("https://mixed.example");
  await assert.rejects(resolvePublicAddresses(url, async () => [
    { address: "1.1.1.1", family: 4 },
    { address: "127.0.0.1", family: 4 }
  ]), /non-public or mixed/);
});

test("returns the exact validated public IPs for proxy pinning", async () => {
  const url = parsePublicHttpsUrl("https://public.example");
  const addresses = await resolvePublicAddresses(url, async () => [
    { address: "1.1.1.1", family: 4 },
    { address: "2606:4700:4700::1111", family: 6 }
  ]);
  assert.deepEqual(addresses, ["1.1.1.1", "2606:4700:4700::1111"]);
});

test("rejects localhost during DNS validation", async () => {
  await assert.rejects(validateRemoteUrl("https://localhost"));
});

test("allows only GET and HEAD methods in read-only browser mode", () => {
  for (const method of ["GET", "HEAD"]) assert.equal(isReadOnlyRequestMethod(method), true);
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "TRACE", "CONNECT", "get", ""]) {
    assert.equal(isReadOnlyRequestMethod(method), false, method);
  }
});

test("enforces bounded integer text extraction limits", () => {
  assert.equal(parseMaxTextChars(), 8000);
  assert.equal(parseMaxTextChars(""), 8000);
  assert.equal(parseMaxTextChars("1000"), 1000);
  assert.equal(parseMaxTextChars("12000"), 12000);
  for (const value of ["NaN", "1000.5", "999", "12001", "-1", "1e4", " 8000 "]) {
    assert.throws(() => parseMaxTextChars(value), /integer/);
  }
});

test("rejects URLs over the worker input length limit", () => {
  assert.throws(() => parsePublicHttpsUrl("https://" + "a".repeat(2048) + ".com"), /2048/);
});

test("Chromium blocks non-proxied WebRTC UDP and page JavaScript", async () => {
  const worker = await readFile(new URL("./remote-worker.mjs", import.meta.url), "utf8");
  assert.match(worker, /--force-webrtc-ip-handling-policy=disable_non_proxied_udp/);
  assert.match(worker, /javaScriptEnabled:\s*false/);
  assert.match(worker, /serviceWorkers:\s*"block"/);
});

test("worker logs do not include page URLs or titles", async () => {
  const worker = await readFile(new URL("./remote-worker.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(worker, /title:\s*snapshot\.title,\s*url:\s*snapshot\.url/);
  assert.match(worker, /Never emit tenant-supplied URLs, page titles, or extracted content/);
});
