#!/usr/bin/env node
import { mkdir, readFile, writeFile, chmod } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { createCloudShellRuntime } from "./runtime.mjs";
import { createCloudShellBridgeClient, runCloudShellWorker } from "./bridge-client.mjs";

const ROOT = process.env.ASTRION_REPO_ROOT || process.cwd();
const CONFIG_DIR = path.join(os.homedir(), ".config", "astrion-evo");
const DEVICE_FILE = path.join(CONFIG_DIR, "cloud-shell-device.json");

async function readPublicConfig() {
  const source = await readFile(path.join(ROOT, "prototype", "backend-config.js"), "utf8");
  const url = source.match(/supabaseUrl:\s*"([^"]+)"/)?.[1];
  const key = source.match(/supabaseAnonKey:\s*"([^"]+)"/)?.[1];
  if (!url || !key) throw new Error("Could not read public Supabase configuration from prototype/backend-config.js.");
  return { supabaseUrl: url, anonKey: key };
}
async function readDevice() {
  const value = JSON.parse(await readFile(DEVICE_FILE, "utf8"));
  if (value?.version !== 1 || typeof value.deviceId !== "string" || !/^[a-f0-9-]{36}$/i.test(value.deviceId) ||
      typeof value.deviceToken !== "string" || !/^[a-f0-9]{64}$/.test(value.deviceToken)) {
    throw new Error("Local Cloud Shell pairing file is invalid.");
  }
  return value;
}
const action = process.argv[2] || "help";
try {
  const client = createCloudShellBridgeClient(await readPublicConfig());
  if (action === "pair") {
    let pairingCode = process.argv[3] || "";
    if (!pairingCode) {
      const prompt = createInterface({ input: process.stdin, output: process.stdout });
      try { pairingCode = (await prompt.question("Paste the one-time ASTRION pairing code: ")).trim(); }
      finally { prompt.close(); }
    }
    if (!/^[a-f0-9]{48}$/.test(pairingCode)) throw new Error("Pairing code must be the 48-character code from the signed-in ASTRION E.V.O. dashboard.");
    try {
      await readFile(DEVICE_FILE, "utf8");
      throw new Error("A paired Cloud Shell device already exists here. Revoke it in the dashboard before replacing this local pairing.");
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    const paired = await client.pairDevice(pairingCode, process.env.ASTRION_CLOUD_SHELL_DEVICE_NAME || "cloud-shell");
    await mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
    await chmod(CONFIG_DIR, 0o700);
    await writeFile(DEVICE_FILE, JSON.stringify({
      version: 1, deviceId: paired.device_id, deviceToken: paired.device_token,
      pairedAt: new Date().toISOString()
    }) + "\n", { mode: 0o600, flag: "wx" });
    await chmod(DEVICE_FILE, 0o600);
    process.stdout.write(JSON.stringify({ status: "paired", deviceId: paired.device_id, credentialStoredLocally: true, credentialDisplayed: false }) + "\n");
  } else if (action === "inspect") {
    const runtime = createCloudShellRuntime({ root: ROOT });
    process.stdout.write(JSON.stringify(await runtime.inspect(), null, 2) + "\n");
  } else if (action === "run") {
    const device = await readDevice();
    const runtime = createCloudShellRuntime({ root: ROOT });
    const controller = new AbortController();
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => controller.abort());
    process.stdout.write("E.V.O. Cloud Shell paired worker started. Waiting for owner-queued read-only tasks. Press Ctrl+C to stop.\n");
    const result = await runCloudShellWorker({
      client, runtime, deviceToken: device.deviceToken, signal: controller.signal,
      onEvent: event => process.stdout.write(JSON.stringify(event) + "\n")
    });
    process.stdout.write(JSON.stringify(result) + "\n");
  } else if (action === "status") {
    const device = await readDevice();
    process.stdout.write(JSON.stringify({ status: "paired", deviceId: device.deviceId, credentialDisplayed: false }) + "\n");
  } else {
    process.stdout.write("Commands: pair | inspect | status | run\n");
  }
} catch (error) {
  process.stderr.write(JSON.stringify({ status: "blocked", error: String(error?.message || error).slice(0, 300) }) + "\n");
  process.exitCode = 1;
}
