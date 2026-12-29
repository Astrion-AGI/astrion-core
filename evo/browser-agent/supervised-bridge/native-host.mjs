#!/usr/bin/env node
// ASTRION E.V.O. Native Messaging host. Fixed loopback destination; no arbitrary proxying.
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const TOKEN_FILE = process.env.ASTRION_EVO_API_TOKEN_FILE || "/tmp/astrion-evo-api-token";
const API = "http://127.0.0.1:41739";
const MAX_MESSAGE = 1_500_000;
let input = Buffer.alloc(0);

function writeMessage(value) {
  const payload = Buffer.from(JSON.stringify(value), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  process.stdout.write(Buffer.concat([header, payload]));
}
function fail(message) {
  writeMessage({ ok: false, error: String(message).slice(0, 240) });
}
async function handle(message) {
  if (!message || typeof message !== "object" || Array.isArray(message)) return fail("Invalid message.");
  if (message.action === "ping") return writeMessage({ ok: true, bridge: "astrion-evo-native", version: 1 });
  if (message.action !== "capture_active_tab") return fail("Unsupported bridge action.");
  const { title, url, screenshot } = message;
  if (typeof title !== "string" || title.length > 300 ||
      typeof url !== "string" || !/^https:\/\//i.test(url) || url.length > 2048 ||
      typeof screenshot !== "string" || !/^data:image\/(png|jpeg);base64,/.test(screenshot) ||
      screenshot.length > 1_350_000) return fail("Evidence payload is invalid or too large.");
  const token = (await readFile(TOKEN_FILE, "utf8")).trim();
  if (!/^[a-f0-9]{64}$/i.test(token)) return fail("Local E.V.O. API token is unavailable.");
  const response = await fetch(API + "/bridge/ingest", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ title, url, screenshot, capturedAt: new Date().toISOString() }),
    signal: AbortSignal.timeout(8000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) return fail(result.error || "Local E.V.O. service rejected evidence.");
  writeMessage({ ok: true, accepted: true, evidenceId: result.evidenceId });
}
async function consume() {
  while (input.length >= 4) {
    const size = input.readUInt32LE(0);
    if (size < 2 || size > MAX_MESSAGE) { fail("Message size rejected."); process.exit(1); }
    if (input.length < size + 4) return;
    const raw = input.subarray(4, size + 4);
    input = input.subarray(size + 4);
    try { await handle(JSON.parse(raw.toString("utf8"))); }
    catch { fail("Bridge could not reach the local E.V.O. service."); }
  }
}
process.stdin.on("data", chunk => {
  input = Buffer.concat([input, chunk]);
  consume().catch(() => fail("Invalid native message."));
});
process.stdin.on("end", () => process.exit(0));
