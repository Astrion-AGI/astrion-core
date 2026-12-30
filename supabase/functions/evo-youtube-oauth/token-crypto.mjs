const PREFIX = "v2";
const CONTEXT = "ASTRION-EVO-YOUTUBE-TOKEN-ENCRYPTION";
export function parseTokenKeyring(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(String(value || "{}"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
function bytesToBase64(bytes) { let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary); }
function base64ToBytes(value) { return Uint8Array.from(atob(value), character => character.charCodeAt(0)); }
function validKeyId(value) { return typeof value === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(value); }
async function deriveKey(secret, purpose, cryptoImpl) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("YouTube token encryption key is missing or too short.");
  const material = await cryptoImpl.subtle.digest("SHA-256", new TextEncoder().encode(secret + "|" + purpose));
  return cryptoImpl.subtle.importKey("raw", material, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function encryptTokenRecord(value, { keyring, activeKeyId, contextId = "", cryptoImpl = globalThis.crypto } = {}) {
  const keys = parseTokenKeyring(keyring);
  if (!validKeyId(activeKeyId) || typeof keys[activeKeyId] !== "string") throw new Error("The active YouTube token encryption key is not configured.");
  const key = await deriveKey(keys[activeKeyId], CONTEXT + "|v2|" + activeKeyId, cryptoImpl);
  const iv = cryptoImpl.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode(CONTEXT + "|v2|" + activeKeyId + "|" + String(contextId));
  const ciphertext = await cryptoImpl.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, key, new TextEncoder().encode(JSON.stringify(value)));
  return "v2." + activeKeyId + "." + bytesToBase64(new Uint8Array([...iv, ...new Uint8Array(ciphertext)]));
}
export async function decryptTokenRecord(record, { keyring, legacySecret, contextId = "", cryptoImpl = globalThis.crypto } = {}) {
  if (typeof record !== "string") throw new Error("Stored YouTube token record is invalid.");
  if (record.startsWith("v2.")) {
    const parts = record.split(".");
    if (parts.length !== 3 || !validKeyId(parts[1])) throw new Error("Stored YouTube token version is invalid.");
    const keys = parseTokenKeyring(keyring);
    const secret = keys[parts[1]];
    if (typeof secret !== "string") throw new Error("The YouTube token encryption key version is unavailable.");
    const bytes = base64ToBytes(parts[2]);
    if (bytes.length < 29) throw new Error("Stored YouTube token record is invalid.");
    const key = await deriveKey(secret, CONTEXT + "|v2|" + parts[1], cryptoImpl);
    const additionalData = new TextEncoder().encode(CONTEXT + "|v2|" + parts[1] + "|" + String(contextId));
    const plain = await cryptoImpl.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData }, key, bytes.slice(12));
    return { value: JSON.parse(new TextDecoder().decode(plain)), format: "v2", keyId: parts[1] };
  }
  const bytes = base64ToBytes(record);
  if (bytes.length < 29) throw new Error("Stored legacy YouTube token record is invalid.");
  const key = await deriveKey(legacySecret, "ASTRION-EVO-YOUTUBE-TOKEN-ENCRYPTION-v1", cryptoImpl);
  const plain = await cryptoImpl.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return { value: JSON.parse(new TextDecoder().decode(plain)), format: "legacy", keyId: null };
}
export function isTokenKeyringReady(keyring, activeKeyId) {
  const keys = parseTokenKeyring(keyring);
  return validKeyId(activeKeyId) && typeof keys[activeKeyId] === "string" && keys[activeKeyId].length >= 32;
}
