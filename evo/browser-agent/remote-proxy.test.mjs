import test from "node:test";
import assert from "node:assert/strict";
import { createServer, connect } from "node:net";
import { closePinnedConnectProxy, createPinnedConnectProxy, parseConnectAuthority } from "./remote-proxy.mjs";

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

test("dials the exact public IP returned by the validating resolver", async () => {
  const upstream = createServer(socket => socket.write("UPSTREAM_OK"));
  await new Promise(resolve => upstream.listen(0, "127.0.0.1", resolve));
  const upstreamPort = upstream.address().port;
  let dialedHost;
  const proxy = createPinnedConnectProxy({
    lookupAddresses: async () => ["1.1.1.1"],
    dial: options => {
      dialedHost = options.host;
      return connect({ host: "127.0.0.1", port: upstreamPort, timeout: options.timeout });
    }
  });
  await new Promise(resolve => proxy.listen(0, "127.0.0.1", resolve));
  try {
    const response = await new Promise((resolve, reject) => {
      const client = connect(proxy.address().port, "127.0.0.1");
      let data = "";
      client.setTimeout(3000, () => reject(new Error("Proxy test timed out.")));
      client.once("connect", () => client.write(
        "CONNECT example.com:443 HTTP/1.1" + String.fromCharCode(13, 10) +
        "Host: example.com:443" + String.fromCharCode(13, 10, 13, 10)
      ));
      client.on("data", chunk => {
        data += chunk.toString();
        if (data.includes("UPSTREAM_OK")) {
          client.destroy();
          resolve(data);
        }
      });
      client.once("error", reject);
    });
    assert.ok(response.includes("HTTP/1.1 200 Connection Established"));
    assert.equal(dialedHost, "1.1.1.1");
  } finally {
    await new Promise(resolve => proxy.close(resolve));
    await new Promise(resolve => upstream.close(resolve));
  }
});

test("retries the next validated public IP when the first address is unreachable", async () => {
  const upstream = createServer(socket => socket.write("FALLBACK_OK"));
  await new Promise(resolve => upstream.listen(0, "127.0.0.1", resolve));
  const upstreamPort = upstream.address().port;
  const dialedHosts = [];
  const proxy = createPinnedConnectProxy({
    lookupAddresses: async () => ["2001:db8::1", "1.1.1.1"],
    dial: options => {
      dialedHosts.push(options.host);
      if (options.host === "2001:db8::1") {
        return connect({ host: "127.0.0.1", port: 1, timeout: options.timeout });
      }
      return connect({ host: "127.0.0.1", port: upstreamPort, timeout: options.timeout });
    }
  });
  await new Promise(resolve => proxy.listen(0, "127.0.0.1", resolve));
  try {
    const response = await new Promise((resolve, reject) => {
      const client = connect(proxy.address().port, "127.0.0.1");
      let data = "";
      client.setTimeout(3000, () => reject(new Error("Proxy fallback test timed out.")));
      client.once("connect", () => client.write(
        "CONNECT example.com:443 HTTP/1.1" + String.fromCharCode(13, 10) +
        "Host: example.com:443" + String.fromCharCode(13, 10, 13, 10)
      ));
      client.on("data", chunk => {
        data += chunk.toString();
        if (data.includes("FALLBACK_OK")) {
          client.destroy();
          resolve(data);
        }
      });
      client.once("error", reject);
    });
    assert.ok(response.includes("HTTP/1.1 200 Connection Established"));
    assert.deepEqual(dialedHosts, ["2001:db8::1", "1.1.1.1"]);
  } finally {
    await new Promise(resolve => proxy.close(resolve));
    await new Promise(resolve => upstream.close(resolve));
  }
});


test("closes idle and upgraded proxy sockets before resolving shutdown", async () => {
  const proxy = createPinnedConnectProxy();
  await new Promise(resolve => proxy.listen(0, "127.0.0.1", resolve));
  const client = connect(proxy.address().port, "127.0.0.1");
  await new Promise((resolve, reject) => {
    client.once("connect", resolve);
    client.once("error", reject);
  });
  const closed = new Promise(resolve => client.once("close", resolve));
  await closePinnedConnectProxy(proxy);
  await closed;
  assert.equal(proxy.listening, false);
  assert.equal(client.destroyed, true);
});
