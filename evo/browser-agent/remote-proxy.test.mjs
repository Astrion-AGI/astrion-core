import test from "node:test";
import assert from "node:assert/strict";
import { parseConnectAuthority } from "./remote-proxy.mjs";

test("accepts HTTPS CONNECT authorities on port 443", () => {
  const ipv4 = parseConnectAuthority("example.com:443");
  assert.equal(ipv4.host, "example.com");
  assert.equal(ipv4.port, 443);
  assert.equal(parseConnectAuthority("[2606:4700:4700::1111]:443").port, 443);
});

test("rejects malformed, credentialed and non-443 proxy destinations", () => {
  for (const authority of [
    "", "example.com:80", "user:pass@example.com:443",
    "example.com:444", "example.com/path:443", "example.com:443?x=1"
  ]) {
    assert.throws(() => parseConnectAuthority(authority), authority);
  }
});
