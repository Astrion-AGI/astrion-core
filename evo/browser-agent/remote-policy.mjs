import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".test"];

export function isPublicAddress(address) {
  try {
    const parsed = ipaddr.process(address);
    return parsed.range() === "unicast";
  } catch {
    return false;
  }
}

export function isReadOnlyRequestMethod(method) {\n  return method === "GET" || method === "HEAD";\n}\n\nexport function parsePublicHttpsUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error("Enter a valid URL."); }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    throw new Error("Only public HTTPS URLs without embedded credentials are allowed.");
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || host === "localhost" || BLOCKED_SUFFIXES.some(suffix => host.endsWith(suffix))) {
    throw new Error("Local and private network destinations are blocked.");
  }
  const family = isIP(host);
  if (family && !isPublicAddress(host)) {
    throw new Error("The destination is not a globally routable public IP address.");
  }
  return url;
}

export async function resolvePublicAddresses(urlOrRaw, resolver = lookup) {
  const url = urlOrRaw instanceof URL ? urlOrRaw : parsePublicHttpsUrl(urlOrRaw);
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isIP(host)) return [host];
  const records = await resolver(host, { all: true, verbatim: true });
  if (!records.length || records.some(record => !isPublicAddress(record.address))) {
    throw new Error("The destination resolves to a non-public or mixed public/private address set.");
  }
  return records.map(record => record.address);
}

export async function validateRemoteUrl(raw) {
  const url = parsePublicHttpsUrl(raw);
  await resolvePublicAddresses(url);
  return url;
}
