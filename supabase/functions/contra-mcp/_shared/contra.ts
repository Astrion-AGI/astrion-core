export const CONTRA_MCP_URL = "https://contra.com/mcp";
export const CONTRA_READ_TOOLS = Object.freeze(new Set(["whoami", "list_job_feed", "list_portfolio_projects"]));
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function isHttpsContraUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "contra.com" || url.hostname.endsWith(".contra.com")) &&
      !url.username && !url.password && !url.hash;
  } catch { return false; }
}

export function isAllowedContraReadTool(name) {
  return typeof name === "string" && CONTRA_READ_TOOLS.has(name);
}

export function base64Encode(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], hasB = i + 1 < bytes.length, hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0, c = hasC ? bytes[i + 2] : 0;
    out += BASE64[a >> 2] + BASE64[((a & 3) << 4) | (b >> 4)] +
      (hasB ? BASE64[((b & 15) << 2) | (c >> 6)] : "=") +
      (hasC ? BASE64[c & 63] : "=");
  }
  return out;
}

export function base64Decode(value) {
  const clean = String(value || "").replace(/\s/g, "");
  if (!clean || clean.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(clean)) throw new Error("Invalid base64 value.");
  const binary = atob(clean);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function base64UrlEncode(bytes) {
  return base64Encode(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function parseSseJsonRpc(text, expectedId) {
  const events = String(text || "").split(/\r?\n\r?\n/);
  for (const event of events) {
    const data = event.split(/\r?\n/).filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim()).join("\n");
    if (!data || data === "[DONE]") continue;
    try {
      const parsed = JSON.parse(data);
      if (expectedId === undefined || parsed.id === expectedId) return parsed;
    } catch { /* Ignore non-JSON SSE comments and events. */ }
  }
  throw new Error("The Contra MCP server returned no matching JSON-RPC response.");
}

export async function encryptSecret(plaintext, base64Key, cryptoImpl = crypto) {
  const rawKey = base64Decode(base64Key);
  if (rawKey.length !== 32) throw new Error("Integration encryption key must decode to 32 bytes.");
  const key = await cryptoImpl.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);
  const iv = cryptoImpl.getRandomValues(new Uint8Array(12));
  const encrypted = await cryptoImpl.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(String(plaintext)));
  return { ciphertext: base64Encode(new Uint8Array(encrypted)), iv: base64Encode(iv) };
}

export async function decryptSecret(ciphertext, ivValue, base64Key, cryptoImpl = crypto) {
  const rawKey = base64Decode(base64Key);
  if (rawKey.length !== 32) throw new Error("Integration encryption key must decode to 32 bytes.");
  const key = await cryptoImpl.subtle.importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]);
  const clear = await cryptoImpl.subtle.decrypt({ name: "AES-GCM", iv: base64Decode(ivValue) }, key, base64Decode(ciphertext));
  return new TextDecoder().decode(clear);
}

export function validateContraOAuthConfig(env) {
  const required = ["CONTRA_MCP_URL", "CONTRA_OAUTH_AUTHORIZE_URL", "CONTRA_OAUTH_TOKEN_URL", "CONTRA_OAUTH_CLIENT_ID", "CONTRA_OAUTH_REDIRECT_URI", "CONTRA_OAUTH_SCOPES", "SUPABASE_SERVICE_ROLE_KEY", "ASTRION_INTEGRATION_ENCRYPTION_KEY"];
  const missing = required.filter((key) => !env[key]);
  const urls = ["CONTRA_MCP_URL", "CONTRA_OAUTH_AUTHORIZE_URL", "CONTRA_OAUTH_TOKEN_URL"];
  const invalid = urls.filter((key) => env[key] && !isHttpsContraUrl(env[key]));
  if (env.CONTRA_OAUTH_REDIRECT_URI) {
    try {
      const redirect = new URL(env.CONTRA_OAUTH_REDIRECT_URI);
      if (redirect.protocol !== "https:" || redirect.hostname !== new URL(env.SUPABASE_URL).hostname) invalid.push("CONTRA_OAUTH_REDIRECT_URI");
    } catch { invalid.push("CONTRA_OAUTH_REDIRECT_URI"); }
  }
  return { ready: missing.length === 0 && invalid.length === 0, missing, invalid };
}
