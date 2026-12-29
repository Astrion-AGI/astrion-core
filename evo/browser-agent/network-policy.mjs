import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".test"];
export function isPublicAddress(address) {
  try { return ipaddr.process(address).range() === "unicast"; } catch { return false; }
}
export function isBrowserInternalUrl(raw) {
  const value = String(raw || "").trim().toLowerCase();
  return value === "about:blank" || value === "about:srcdoc" || value.startsWith("data:") || value.startsWith("blob:");
}
export function validatePublicUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error("Enter a valid website URL."); }
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Only public HTTPS websites without embedded credentials are allowed.");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || host === "localhost" || BLOCKED_SUFFIXES.some(suffix => host.endsWith(suffix))) throw new Error("Private and local network destinations are blocked.");
  if (isIP(host) && !isPublicAddress(host)) throw new Error("Non-public IP destinations are blocked.");
  return url;
}
export async function resolvePublicAddresses(hostOrUrl, resolver = lookup) {
  const host = hostOrUrl instanceof URL ? hostOrUrl.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "") : String(hostOrUrl).replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (isIP(host)) {
    if (!isPublicAddress(host)) throw new Error("Non-public IP destination blocked.");
    return [host];
  }
  if (!host || host === "localhost" || BLOCKED_SUFFIXES.some(suffix => host.endsWith(suffix))) throw new Error("Private and local network destinations are blocked.");
  const records = await resolver(host, { all: true, verbatim: true });
  if (!records.length || records.some(record => !isPublicAddress(record.address))) throw new Error("Website resolves to a non-public or mixed public/private address set.");
  return records.map(record => record.address);
}
export async function assertPublicResolution(hostname) {
  await resolvePublicAddresses(hostname);
  return true;
}
