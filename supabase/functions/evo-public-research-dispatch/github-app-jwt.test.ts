import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { createAppJwt } from "./github-app-jwt.ts";

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function pem(label: string, bytes: Uint8Array): string {
  const base64 = btoa(String.fromCharCode(...bytes));
  const lines = base64.match(/.{1,64}/g)?.join("\n") ?? "";
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----`;
}

function readDerLength(bytes: Uint8Array, offset: number): { length: number; next: number } {
  const first = bytes[offset++];
  if (first < 128) return { length: first, next: offset };
  const count = first & 0x7f;
  let length = 0;
  for (let i = 0; i < count; i++) length = (length << 8) | bytes[offset++];
  return { length, next: offset };
}

function extractPkcs1(pkcs8: Uint8Array): Uint8Array {
  let offset = 1;
  offset = readDerLength(pkcs8, offset).next;
  offset += 3; // INTEGER version
  offset += 15; // rsaEncryption AlgorithmIdentifier
  if (pkcs8[offset++] !== 0x04) throw new Error("Invalid PKCS#8 private-key octet string");
  const octets = readDerLength(pkcs8, offset);
  return pkcs8.slice(octets.next, octets.next + octets.length);
}

async function verifyJwt(jwt: string, publicKey: CryptoKey, appId: string) {
  const [headerPart, payloadPart, signaturePart] = jwt.split(".");
  const header = JSON.parse(new TextDecoder().decode(fromBase64Url(headerPart)));
  const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadPart)));
  assertEquals(header.alg, "RS256");
  assertEquals(header.typ, "JWT");
  assertEquals(payload.iss, appId);
  assertEquals(Number.isInteger(payload.iat), true);
  assertEquals(payload.exp - payload.iat, 510);
  const verified = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    fromBase64Url(signaturePart),
    new TextEncoder().encode(headerPart + "." + payloadPart),
  );
  assertEquals(verified, true);
}

Deno.test("creates and verifies a GitHub App JWT from PKCS#8 RSA PEM", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
  const publicKey = await crypto.subtle.importKey(
    "spki",
    spki,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const jwt = await createAppJwt("123456", pem("PRIVATE KEY", pkcs8));
  await verifyJwt(jwt, publicKey, "123456");
});

Deno.test("creates and verifies a GitHub App JWT from PKCS#1 RSA PEM", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
  const publicKey = await crypto.subtle.importKey(
    "spki",
    spki,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const jwt = await createAppJwt("789012", pem("RSA PRIVATE KEY", extractPkcs1(pkcs8)));
  await verifyJwt(jwt, publicKey, "789012");
});

Deno.test("rejects malformed PEM, unsupported key labels and invalid App IDs", async () => {
  await assertRejects(() => createAppJwt("app-id", "not a PEM"), Error);
  await assertRejects(() => createAppJwt("123", pem("EC PRIVATE KEY", new Uint8Array([1, 2, 3]))), Error);
});
