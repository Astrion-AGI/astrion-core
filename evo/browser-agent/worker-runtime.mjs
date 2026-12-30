export const DEFAULT_WORKER_RUNTIME_MS = 180_000;
export const MIN_WORKER_RUNTIME_MS = 30_000;
export const MAX_WORKER_RUNTIME_MS = 240_000;
export const WORKER_COMMAND_RESERVE_MS = 60_000;

export function getDmpRuntimeReadiness(env = process.env) {
  const requested = env.ASTRION_EVO_DMP_ENABLED === "true";
  const migrationVerified = env.ASTRION_DMP_MIGRATION_VERIFIED === "true";
  const independentBackupVerified = env.ASTRION_DMP_BACKUP_VERIFIED === "true";
  const blockedBy = [];
  if (!requested) blockedBy.push("runtime_not_enabled");
  if (!migrationVerified) blockedBy.push("migration_not_verified");
  if (!independentBackupVerified) blockedBy.push("independent_backup_not_verified");
  return Object.freeze({
    requested,
    migrationVerified,
    independentBackupVerified,
    enabled: blockedBy.length === 0,
    blockedBy
  });
}

export function getWorkerRuntimeMs(value) {
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(parsed)) return DEFAULT_WORKER_RUNTIME_MS;
  return Math.min(MAX_WORKER_RUNTIME_MS, Math.max(MIN_WORKER_RUNTIME_MS, parsed));
}

export function shouldStopBeforeClaim(startedAt, now, maxRuntimeMs, reserveMs = WORKER_COMMAND_RESERVE_MS) {
  return now - startedAt >= maxRuntimeMs - reserveMs;
}

// The hosted controller must never consume Codespace coding/browser tasks.
// The default worker runs inside the Codespace and owns all non-lifecycle work.
export function getWorkerClaimRpc(kind = "codespace") {
  return kind === "hosted_controller" ? "rpc/evo_claim_controller_command" : "rpc/evo_claim_command";
}


// Keep the two-minute database lease alive during bounded long-running work.
// A false renewal means the lease expired or another worker recovered it.
export function startCommandLeaseHeartbeat({
  commandId, renew, intervalMs = 30_000, onLeaseLost = () => {}, onError = () => {}
}) {
  if (typeof commandId !== "string" || !/^[0-9a-f-]{36}$/i.test(commandId) ||
      typeof renew !== "function" || !Number.isSafeInteger(intervalMs) || intervalMs < 1 ||
      typeof onLeaseLost !== "function" || typeof onError !== "function") {
    throw new Error("A valid command ID, renewal function, interval and callbacks are required.");
  }
  let stopped = false;
  let inFlight = false;
  let pending = Promise.resolve();
  const tick = () => {
    if (stopped || inFlight) return;
    inFlight = true;
    pending = (async () => {
      try {
        const renewed = await renew(commandId);
        if (renewed !== true) {
          stopped = true;
          clearInterval(timer);
          try { onLeaseLost(commandId); } catch {}
        }
      } catch (error) {
        try { onError(error, commandId); } catch {}
      } finally { inFlight = false; }
    })();
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return async function stopCommandLeaseHeartbeat() {
    stopped = true;
    clearInterval(timer);
    await pending;
  };
}


// Hosted controllers run outside the Codespace. Their loopback health probe
// cannot describe the remote browser; use the SSH startup probe outcome instead.
export function getWorkerBrowserPresence({ workerKind, localBrowserOnline, codespaceProvisioningOutcome, codespaceControlWorkerOnline }) {
  if (workerKind === "hosted_controller") {
    const outcome = ["success", "failure", "skipped"].includes(codespaceProvisioningOutcome)
      ? codespaceProvisioningOutcome : "skipped";
    return {
      browserOnline: codespaceControlWorkerOnline === "true" ? true : outcome === "failure" ? false : null,
      browserHealthScope: "codespace_ssh_startup_probe",
      browserProvisioningOutcome: outcome,
      codespaceControlWorkerOnline: ["true", "false"].includes(codespaceControlWorkerOnline)
        ? codespaceControlWorkerOnline === "true" : null
    };
  }
  return {
    browserOnline: localBrowserOnline === true,
    browserHealthScope: "local_diagnostics"
  };
}
