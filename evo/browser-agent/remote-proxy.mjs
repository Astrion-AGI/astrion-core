import { createServer } from "node:http";
import { connect } from "node:net";
import { isPublicAddress, resolvePublicAddresses } from "./remote-policy.mjs";

export function parseConnectAuthority(authority) {
  if (typeof authority !== "string" || authority.length > 300) throw new Error("Invalid proxy destination.");
  let url;
  try { url = new URL(`https://${authority}/`); }
  catch { throw new Error("Invalid proxy destination."); }
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.port && url.port !== "443") {
    throw new Error("Only HTTPS CONNECT on port 443 is allowed.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (!host) throw new Error("Invalid proxy host.");
  return { host, port: 443, url };
}

export function createPinnedConnectProxy({ lookupAddresses = resolvePublicAddresses, dial = connect } = {}) {
  const server = createServer((request, response) => {
    response.writeHead(403, { "content-type": "text/plain", connection: "close" });
    response.end("Only HTTPS CONNECT is supported.");
  });
  server.on("connect", async (request, client, head) => {
    let upstream;
    try {
      const target = parseConnectAuthority(request.url);
      const addresses = await lookupAddresses(target.url);
      // Defense in depth at the actual network boundary, even for injected resolvers.
      if (!Array.isArray(addresses) || addresses.length === 0 || addresses.some(address => !isPublicAddress(address))) {
        throw new Error("Proxy destination did not resolve exclusively to public IP addresses.");
      }
      upstream = dial({ host: addresses[0], port: target.port, timeout: 10000 });
      upstream.once("error", () => client.destroy());
      upstream.once("timeout", () => upstream.destroy(new Error("Proxy connection timed out.")));
      upstream.once("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\nProxy-Agent: ASTRION-EVO\r\n\r\n");
        if (head?.length) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      client.once("error", () => upstream.destroy());
      client.once("close", () => upstream.destroy());
    } catch {
      if (upstream) upstream.destroy();
      client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
  });
  return server;
}
