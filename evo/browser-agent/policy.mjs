import net from "node:net";
import { lookup } from "node:dns/promises";

const BLOCKED_ACTION_WORDS = /\b(send|submit|apply|purchase|buy|checkout|pay|transfer|delete|remove|publish|post|invite|accept|sign|login|log\s+in|signin|logout|log\s+out|signout|subscribe|unsubscribe|cancel|book|confirm|hire|withdraw|deposit)\b/i;
const SENSITIVE_INPUT = /password|one-time-code|otp|token|secret|credit.?card|cc-|cardnumber|cvv|cvc|iban|bank|ssn|national.?id|passport|driver.?licen[cs]e|tax.?id|social.?security|email|e-mail|phone|mobile|telephone|\btel\b|\baddress\b|date.?of.?birth|\bdob\b|payment|routing.?number|account.?number/i;

export function isSensitiveInput(meta = {}) {
  return SENSITIVE_INPUT.test([meta.label, meta.type, meta.name, meta.autocomplete, meta.kind].filter(Boolean).join(" "));
}

function isPrivateIPv4(ip) {
  const p = ip.split(".").map(Number);
  return p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255) ||
    p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 ||
    (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
}
function isPrivateIPv6(ip) {
  const x = ip.toLowerCase();
  return x === "::" || x === "::1" || x.startsWith("fc") || x.startsWith("fd") ||
    /^fe[89ab]/.test(x) || x.startsWith("ff") || x.startsWith("::ffff:");
}

export function validatePublicUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error("Enter a valid website URL."); }
  if (url.protocol !== "https:") throw new Error("Only HTTPS websites are allowed.");
  if (url.username || url.password) throw new Error("URLs containing credentials are not allowed.");
  const host = url.hostname.toLowerCase().replaceAll("[", "").replaceAll("]", "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
      host.endsWith(".internal") || host.endsWith(".test")) throw new Error("Private and local network destinations are blocked.");
  const family = net.isIP(host);
  if (family === 4 && isPrivateIPv4(host)) throw new Error("Private network destinations are blocked.");
  if (family === 6) throw new Error("IPv6 literal destinations are not supported by this prototype.");
  return url;
}

export async function assertPublicResolution(hostname) {
  const family = net.isIP(hostname);
  if (family) {
    if ((family === 4 && isPrivateIPv4(hostname)) || (family === 6 && isPrivateIPv6(hostname))) {
      throw new Error("Private network destination blocked.");
    }
    return;
  }
  const records = await lookup(hostname, { all: true, verbatim: true });
  if (!records.length || records.some(r => (r.family === 4 && isPrivateIPv4(r.address)) ||
      (r.family === 6 && isPrivateIPv6(r.address)))) {
    throw new Error("Website resolves to a private or non-public network address.");
  }
}

export function validateAction(action) {
  if (!action || typeof action !== "object") throw new Error("An action is required.");
  const { type, target, value } = action;
  if (!["click", "open_link", "fill", "select"].includes(type)) throw new Error("Supported actions: click, open_link, fill, select.");
  if (typeof target !== "string" || !target.trim() || target.length > 180) throw new Error("A short, visible label is required.");
  if (!["click", "open_link"].includes(type) && (typeof value !== "string" || value.length > 2000)) throw new Error("Text value is missing or too long.");
  if (BLOCKED_ACTION_WORDS.test(target)) throw new Error("This action is blocked because it may submit, send, publish, purchase, delete or commit externally.");
  if (type !== "click" && isSensitiveInput({ label: target })) throw new Error("Credential, payment and personal-data fields are blocked.");
  return { type, target: target.trim(), ...(["click", "open_link"].includes(type) ? {} : { value }) };
}

export function isBlockedLink({ text = "", href = "", download = false }) {
  return !!download || BLOCKED_ACTION_WORDS.test(text) ||
    /\b(logout|log out|sign out|delete|remove|unsubscribe|cancel|checkout|payment|billing|apply|submit|confirm|book|purchase|pay|transfer)\b/i.test(href);
}

export function isBlockedButton({ text = "", type = "", href = "" }) {
  return type.toLowerCase() === "submit" || BLOCKED_ACTION_WORDS.test(text) ||
    /\b(logout|log out|sign out)\b/i.test(text) ||
    /\b(delete|remove|unsubscribe|cancel|checkout|payment|billing)\b/i.test(href);
}

export function assertApprovalPage(currentUrl, approvedUrl) {
  if (typeof currentUrl !== "string" || typeof approvedUrl !== "string" || currentUrl !== approvedUrl) {
    throw new Error("The page changed after approval was prepared. Prepare the action again.");
  }
  return true;
}
