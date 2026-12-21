import test from "node:test";
import assert from "node:assert/strict";
import { parseConnectAuthority } from "./pinned-proxy.mjs";
test("accepts standard HTTPS CONNECT authorities", () => {
  assert.equal(parseConnectAuthority("example.com:443").host, "example.com");
  assert.equal(parseConnectAuthority("[2606:4700:4700::1111]:443").port, 443);
});
test("rejects unsafe proxy destinations", () => {
  for (const authority of ["", "example.com:80", "example.com:444", "user:pass@example.com:443", "example.com/path:443"]) assert.throws(() => parseConnectAuthority(authority));
});
