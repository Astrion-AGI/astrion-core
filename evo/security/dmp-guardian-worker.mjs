import { writeFile, rename, unlink } from "node:fs/promises";
import { SupabaseDmpGuardianAuditStore } from "./dmp-guardian-audit-store.mjs";
import { reviewDmpTaskCompletion, DMP_GUARDIAN_POLICY } from "./dmp-guardian.mjs";

const HEALTH_FILE = process.env.ASTRION_DMP_GUARDIAN_HEALTH_FILE || "/tmp/astrion-evo-dmp-guardian-health.json";
const NONCE = process.env.ASTRION_DMP_GUARDIAN_NONCE || "";
const PARENT_PID = Number(process.env.ASTRION_DMP_GUARDIAN_PARENT_PID || 0);
const PROBE_SPRINT = "guardian-health-probe";
const MAX_CONCURRENT_REVIEWS = 2;
let activeReviews = 0;
let stopping = false;
let heartbeatTimer = null;

function send(message) {
  if (typeof process.send === "function" && process.connected) process.send(message);
}

async function writeHeartbeat(storeVerified) {
  const temporary = HEALTH_FILE + "." + process.pid + ".tmp";
  const payload = {
    role: "dmp-guardian",
    pid: process.pid,
    parentPid: PARENT_PID,
    nonce: NONCE,
    heartbeatAt: Date.now(),
    policyVersion: DMP_GUARDIAN_POLICY.version,
    auditStoreVerified: storeVerified
  };
  await writeFile(temporary, JSON.stringify(payload), { mode: 0o600 });
  await rename(temporary, HEALTH_FILE);
}

async function shutdown() {
  if (stopping) return;
  stopping = true;
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  let heartbeat = null;
  try { heartbeat = JSON.parse(await (await import("node:fs/promises")).readFile(HEALTH_FILE, "utf8")); } catch {}
  if (heartbeat?.pid === process.pid && heartbeat?.nonce === NONCE) await unlink(HEALTH_FILE).catch(() => {});
  if (process.connected) process.disconnect();
}

async function main() {
  if (typeof process.send !== "function" || !/^[a-f0-9]{48}$/i.test(NONCE) || !Number.isInteger(PARENT_PID) || PARENT_PID < 1) {
    throw new Error("DMP GUARDIAN child requires private IPC and a supervisor-bound nonce.");
  }
  const supabaseUrl = process.env.ASTRION_SUPABASE_URL;
  const serviceKey = process.env.ASTRION_SUPABASE_BACKEND_KEY || process.env.ASTRION_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const auditStore = new SupabaseDmpGuardianAuditStore({ supabaseUrl, serviceKey });
  const probe = await auditStore.verify(PROBE_SPRINT);
  if (!probe?.valid || probe.count !== 0) throw new Error("DMP GUARDIAN audit RPC health probe did not return a valid empty chain.");
  await writeHeartbeat(true);
  heartbeatTimer = setInterval(() => {
    try { process.kill(PARENT_PID, 0); }
    catch (error) {
      if (error?.code === "ESRCH") {
        shutdown().finally(() => process.exit(0));
        return;
      }
    }
    writeHeartbeat(true).catch(error => {
      console.error("DMP GUARDIAN heartbeat write failed:", String(error?.message || error).slice(0, 200));
      process.exitCode = 1;
      shutdown().finally(() => process.exit(1));
    });
  }, 5000);
  heartbeatTimer.unref?.();
  send({ type: "ready", pid: process.pid, policyVersion: DMP_GUARDIAN_POLICY.version });

  process.on("message", async message => {
    if (stopping || !message || message.type !== "review" || typeof message.id !== "string") return;
    if (activeReviews >= MAX_CONCURRENT_REVIEWS) {
      send({ type: "review_result", id: message.id, ok: false, error: "DMP GUARDIAN review capacity is full." });
      return;
    }
    activeReviews++;
    try {
      const receipt = await reviewDmpTaskCompletion({
        task: message.task,
        evidence: message.evidence,
        auditStore,
        sprintId: message.sprintId
      });
      send({ type: "review_result", id: message.id, ok: true, receipt });
    } catch (error) {
      send({ type: "review_result", id: message.id, ok: false, error: String(error?.message || error).slice(0, 500) });
    } finally {
      activeReviews--;
    }
  });
}

process.once("SIGINT", () => shutdown().finally(() => process.exit(0)));
process.once("SIGTERM", () => shutdown().finally(() => process.exit(0)));
main().catch(error => {
  send({ type: "startup_error", error: String(error?.message || error).slice(0, 500) });
  shutdown().finally(() => process.exit(2));
});
