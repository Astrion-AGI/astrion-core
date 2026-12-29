import { readFile, writeFile, rename, unlink } from "node:fs/promises";
import { DMP_GUARDIAN_POLICY } from "./dmp-guardian.mjs";

const healthFile = process.env.ASTRION_DMP_GUARDIAN_HEALTH_FILE;
const nonce = process.env.ASTRION_DMP_GUARDIAN_NONCE;
const parentPid = Number(process.env.ASTRION_DMP_GUARDIAN_PARENT_PID);
const stopping = { value: false };

async function heartbeat() {
  const temporary = healthFile + "." + process.pid + ".tmp";
  await writeFile(temporary, JSON.stringify({
    role: "dmp-guardian",
    pid: process.pid,
    parentPid,
    nonce,
    heartbeatAt: Date.now(),
    policyVersion: DMP_GUARDIAN_POLICY.version,
    auditStoreVerified: true
  }), { mode: 0o600 });
  await rename(temporary, healthFile);
}

async function shutdown() {
  if (stopping.value) return;
  stopping.value = true;
  try {
    const current = JSON.parse(await readFile(healthFile, "utf8"));
    if (current.pid === process.pid && current.nonce === nonce) await unlink(healthFile);
  } catch {}
  if (process.connected) process.disconnect();
}

await heartbeat();
process.send({ type: "ready", pid: process.pid, policyVersion: DMP_GUARDIAN_POLICY.version });
const timer = setInterval(() => {
  heartbeat().catch(() => shutdown().finally(() => process.exit(1)));
}, 5000);
timer.unref?.();
process.on("message", message => {
  if (!message || message.type !== "review") return;
  process.send({
    type: "review_result",
    id: message.id,
    ok: true,
    receipt: { taskId: message.task?.taskId ?? null, sprintId: message.sprintId, reviewedBy: "isolated-test-child" }
  });
});
process.once("SIGTERM", () => {
  clearInterval(timer);
  shutdown().finally(() => process.exit(0));
});
process.once("SIGINT", () => {
  clearInterval(timer);
  shutdown().finally(() => process.exit(0));
});
