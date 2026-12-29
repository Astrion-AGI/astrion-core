import { createServer } from "node:http";
import { connect } from "node:net";
import { resolvePublicAddresses } from "./remote-policy.mjs";

export function parseConnectAuthority(authority) {
  if (typeof authority !== "string" || authority.length > 300) {
    throw new Error("Invalid proxy destination.");
  }
  let url;
  try {
    url = new URL(`https://${authority}/`);
  } catch {
    throw new Error("Invalid proxy destination.");
  }
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.port && url.port !== "443") {
    throw new Error("Only HTTPS CONNECT on port 443 is allowed.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (!host) throw new Error("Invalid proxy host.");
  return { host, port: 443, url };
}

const proxySocketsByServer = new WeakMap();

export function createPinnedConnectProxy({ lookupAddresses = resolvePublicAddresses, dial = connect, connectTimeoutMs = 5000 } = {}) {
  const server = createServer((request, response) => {
    response.writeHead(403, { "content-type": "text/plain", connection: "close" });
    response.end("Only HTTPS CONNECT is supported.");
  });

  const sockets = new Set();
  proxySocketsByServer.set(server, sockets);
  server.on("connection", socket => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });

  server.on("connect", async (request, client, head) => {
    let upstream = null;
    let clientClosed = false;
    try {
      const target = parseConnectAuthority(request.url);
      const addresses = await lookupAddresses(target.url);
      if (!Array.isArray(addresses) || addresses.length === 0) throw new Error("No public destination address.");

      client.once("error", () => {
        clientClosed = true;
        upstream?.destroy();
      });
      client.once("close", () => {
        clientClosed = true;
        upstream?.destroy();
      });

      let addressIndex = 0;
      const connectNextValidatedAddress = () => {
        if (clientClosed || client.destroyed) return;
        if (addressIndex >= addresses.length) {
          client.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
          return;
        }

        const address = addresses[addressIndex++];
        const candidate = dial({ host: address, port: target.port, timeout: connectTimeoutMs });
        upstream = candidate;
        let attemptSettled = false;
        const retryNextAddress = () => {
          if (attemptSettled) return;
          attemptSettled = true;
          candidate.destroy();
          if (upstream === candidate) upstream = null;
          connectNextValidatedAddress();
        };

        candidate.setTimeout?.(connectTimeoutMs);
        candidate.once("timeout", retryNextAddress);
        candidate.once("error", retryNextAddress);
        candidate.once("connect", () => {
          if (attemptSettled || clientClosed || client.destroyed) {
            candidate.destroy();
            return;
          }
          attemptSettled = true;
          candidate.setTimeout?.(0);
          client.write("HTTP/1.1 200 Connection Established\r\nProxy-Agent: ASTRION-EVO\r\n\r\n");
          if (head?.length) candidate.write(head);
          candidate.pipe(client);
          client.pipe(candidate);
        });
      };

      connectNextValidatedAddress();
    } catch {
      upstream?.destroy();
      client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
  });

  return server;
}

export async function closePinnedConnectProxy(server) {
  if (!server) return;
  const sockets = proxySocketsByServer.get(server);
  for (const socket of sockets || []) socket.destroy();
  if (!server.listening) return;
  await new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
}
