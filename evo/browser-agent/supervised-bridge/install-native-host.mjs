import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const extensionId = process.argv[2] || "";
if (!/^[a-p]{32}$/.test(extensionId)) {
  console.error("Usage: node install-native-host.mjs <Chrome-extension-id>");
  process.exit(2);
}
const root = path.dirname(fileURLToPath(import.meta.url));
const hostPath = path.join(root, "native-host.mjs");
const manifest = {
  name: "com.astrion.evo_bridge",
  description: "ASTRION E.V.O. supervised native bridge",
  path: process.execPath,
  args: [hostPath],
  type: "stdio",
  allowed_origins: ["chrome-extension://" + extensionId + "/"]
};
const home = os.homedir();
const target = process.platform === "win32"
  ? path.join(process.env.LOCALAPPDATA || home, "ASTRION", "EVO", "NativeMessagingHosts", "com.astrion.evo_bridge.json")
  : process.platform === "darwin"
    ? path.join(home, "Library", "Application Support", "Google", "Chrome", "NativeMessagingHosts", "com.astrion.evo_bridge.json")
    : path.join(home, ".config", "google-chrome", "NativeMessagingHosts", "com.astrion.evo_bridge.json");
await mkdir(path.dirname(target), { recursive: true });
await writeFile(target, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
if (process.platform === "win32") {
  execFileSync("reg.exe", ["add", "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.astrion.evo_bridge", "/ve", "/t", "REG_SZ", "/d", target, "/f"], { stdio: "inherit" });
  console.log("Registered E.V.O. native host for the current Windows user.");
}
console.log("Installed E.V.O. native host manifest:", target);
console.log("Host script:", hostPath);
console.log("If required by your OS, allow Node.js to run this local host.");
