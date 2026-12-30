import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { encryptTokenRecord, decryptTokenRecord, isTokenKeyringReady } from "../../supabase/functions/evo-youtube-oauth/token-crypto.mjs";

const keyring = { "2026-12": "a".repeat(64), "2027-01": "b".repeat(64) };
const sample = { access_token: "access-test", refresh_token: "refresh-test", expires_at: 123456789 };

async function legacyEncrypt(value, secret) {
  const material = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(secret + "|ASTRION-EVO-YOUTUBE-TOKEN-ENCRYPTION-v1"));
  const key = await webcrypto.subtle.importKey("raw", material, "AES-GCM", false, ["encrypt"]);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const cipher = await webcrypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(value)));
  const bytes = new Uint8Array([...iv, ...new Uint8Array(cipher)]);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

test("encrypts and decrypts versioned token records with key IDs and authenticated context", async () => {
  const encrypted = await encryptTokenRecord(sample, { keyring, activeKeyId: "2026-12", cryptoImpl: webcrypto });
  assert.match(encrypted, /^v2\.2026-12\./);
  const decrypted = await decryptTokenRecord(encrypted, { keyring, cryptoImpl: webcrypto });
  assert.deepEqual(decrypted, { value: sample, format: "v2", keyId: "2026-12" });
});

test("supports key rotation by decrypting an old key ID and encrypting with the active key ID", async () => {
  const oldRecord = await encryptTokenRecord(sample, { keyring, activeKeyId: "2026-12", cryptoImpl: webcrypto });
  const rotated = await encryptTokenRecord((await decryptTokenRecord(oldRecord, { keyring, cryptoImpl: webcrypto })).value, { keyring, activeKeyId: "2027-01", cryptoImpl: webcrypto });
  assert.match(rotated, /^v2\.2027-01\./);
  assert.deepEqual((await decryptTokenRecord(rotated, { keyring, cryptoImpl: webcrypto })).value, sample);
});

test("decrypts legacy client-secret-derived records so they can be re-encrypted in place", async () => {
  const legacySecret = "old-google-client-secret-for-compatibility";
  const oldRecord = await legacyEncrypt(sample, legacySecret);
  const decrypted = await decryptTokenRecord(oldRecord, { keyring, legacySecret, cryptoImpl: webcrypto });
  assert.equal(decrypted.format, "legacy");
  assert.deepEqual(decrypted.value, sample);
  const upgraded = await encryptTokenRecord(decrypted.value, { keyring, activeKeyId: "2026-12", cryptoImpl: webcrypto });
  assert.deepEqual((await decryptTokenRecord(upgraded, { keyring, cryptoImpl: webcrypto })).value, sample);
});

test("rejects tampering, unknown key versions, wrong keys and malformed records", async () => {
  const encrypted = await encryptTokenRecord(sample, { keyring, activeKeyId: "2026-12", cryptoImpl: webcrypto });
  const parts = encrypted.split(".");
  const bytes = Uint8Array.from(atob(parts[2]), c => c.charCodeAt(0));
  bytes[bytes.length - 1] ^= 1;
  let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte);
  await assert.rejects(decryptTokenRecord(parts[0] + "." + parts[1] + "." + btoa(binary), { keyring, cryptoImpl: webcrypto }));
  await assert.rejects(decryptTokenRecord(encrypted, { keyring: { "2026-12": "z".repeat(64) }, cryptoImpl: webcrypto }));
  await assert.rejects(decryptTokenRecord("v2.unknown." + parts[2], { keyring, cryptoImpl: webcrypto }), /version is unavailable/);
  await assert.rejects(decryptTokenRecord("not-base64", { keyring, cryptoImpl: webcrypto }));
});

test("binds ciphertext to the owner record so encrypted tokens cannot be transplanted between users", async () => {
  const encrypted = await encryptTokenRecord(sample, { keyring, activeKeyId: "2026-12", contextId: "owner-a", cryptoImpl: webcrypto });
  assert.deepEqual((await decryptTokenRecord(encrypted, { keyring, contextId: "owner-a", cryptoImpl: webcrypto })).value, sample);
  await assert.rejects(decryptTokenRecord(encrypted, { keyring, contextId: "owner-b", cryptoImpl: webcrypto }));
});

test("requires a valid active key and does not accept short key material", () => {
  assert.equal(isTokenKeyringReady(keyring, "2026-12"), true);
  assert.equal(isTokenKeyringReady(keyring, "missing"), false);
  assert.equal(isTokenKeyringReady({ short: "tiny" }, "short"), false);
  assert.equal(isTokenKeyringReady({}, "2026-12"), false);
});
