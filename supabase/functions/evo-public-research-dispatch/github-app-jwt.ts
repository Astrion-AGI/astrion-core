function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function pemToBytes(pem: string): { label: string; bytes: Uint8Array } {
  const normalized = pem.trim().replace(/\\n/g, "\n");
  const match = normalized.match(/^-----BEGIN ([A-Z0-9 ]+)-----([\s\S]+?)-----END \1-----$/);
  if (!match) throw new Error("GitHub App private key must be a valid unencrypted PEM.");
  const encoded = match[2].replace(/\s/g, "");
  const binary = atob(encoded);
  return { label: match[1], bytes: Uint8Array.from(binary, (char) => char.charCodeAt(0)) };
}

function derLength(length: number): Uint8Array {
  if (length < 128) return new Uint8Array([length]);
  const bytes: number[] = [];
  let value = length;
  while (value > 0) { bytes.unshift(value & 255); value >>>= 8; }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}

function pkcs1ToPkcs8(pkcs1: Uint8Array): Uint8Array {
  const version = new Uint8Array([0x02, 0x01, 0x00]);
  const algorithm = new Uint8Array([0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
  const privateKey = concatBytes(new Uint8Array([0x04]), derLength(pkcs1.length), pkcs1);
  const body = concatBytes(version, algorithm, privateKey);
  return concatBytes(new Uint8Array([0x30]), derLength(body.length), body);
}

export async function createAppJwt(appId: string, privateKeyPem: string): Promise<string> {
  if (!/^\d+$/.test(appId)) throw new Error("GitHub App ID must be numeric.");
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payload = base64Url(new TextEncoder().encode(JSON.stringify({ iat: now - 30, exp: now + 8 * 60, iss: appId })));
  const unsigned = header + "." + payload;
  const { label, bytes } = pemToBytes(privateKeyPem);
  let pkcs8: Uint8Array;
  if (label === "RSA PRIVATE KEY") pkcs8 = pkcs1ToPkcs8(bytes);
  else if (label === "PRIVATE KEY") pkcs8 = bytes;
  else throw new Error("GitHub App private key must be PKCS#1 or PKCS#8 RSA PEM.");
  const keyData = new Uint8Array(pkcs8.length);
  keyData.set(pkcs8);
  const key = await crypto.subtle.importKey(
    "pkcs8",
    keyData.buffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const modulusLength = (key.algorithm as RsaHashedKeyAlgorithm).modulusLength;
  if (modulusLength < 2048) throw new Error("GitHub App RSA keys must be at least 2048 bits.");
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  return unsigned + "." + base64Url(new Uint8Array(signature));
}
