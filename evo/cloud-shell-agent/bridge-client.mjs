const TASK_IDS = new Set(["inspect", "recovery_check", "browser_agent_tests", "full_replica_transfer", "twitch_vod_research_2973127974", "youtube_video_research_ZieW_OSkuiQ"]);

export function createCloudShellBridgeClient({ supabaseUrl, anonKey, fetchImpl = fetch } = {}) {
  const base = String(supabaseUrl || "").replace(/\/+$/, "");
  if (!/^https:\/\//i.test(base)) throw new Error("A valid HTTPS Supabase URL is required.");
  if (typeof anonKey !== "string" || !anonKey.trim()) throw new Error("The public Supabase publishable key is required.");

  async function rpc(name, body) {
    if (!/^evo_cloud_shell_[a-z_]+$/.test(name)) throw new Error("Unsupported Cloud Shell bridge operation.");
    const response = await fetchImpl(base + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: { apikey: anonKey, authorization: "Bearer " + anonKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12_000)
    });
    const raw = await response.text();
    let value = null;
    try { value = raw ? JSON.parse(raw) : null; } catch {}
    if (!response.ok) throw new Error("Cloud Shell bridge request failed (" + response.status + ").");
    return value;
  }

  return Object.freeze({
    async pairDevice(pairingCode, deviceName = "cloud-shell") {
      if (typeof pairingCode !== "string" || !/^[a-f0-9]{48}$/.test(pairingCode)) throw new Error("Pairing code must be the 48-character code shown in the ASTRION dashboard.");
      const result = await rpc("evo_cloud_shell_pair_device", { p_pairing_code: pairingCode, p_device_name: deviceName });
      if (!result || typeof result.device_id !== "string" || typeof result.device_token !== "string" || !/^[a-f0-9]{64}$/.test(result.device_token)) {
        throw new Error("Cloud Shell pairing did not return a valid device credential.");
      }
      return result;
    },
    async heartbeat(deviceToken, status = "idle", details = {}) {
      if (!/^[a-f0-9]{64}$/.test(deviceToken)) throw new Error("Paired Cloud Shell device credential is invalid.");
      const ok = await rpc("evo_cloud_shell_device_heartbeat", {
        p_device_token: deviceToken, p_status: status, p_details: details
      });
      if (ok !== true) { const error = new Error("Cloud Shell device is revoked or its credential has expired."); error.code = "DEVICE_REVOKED"; throw error; }
      return true;
    },
    async claimTask(deviceToken) {
      if (!/^[a-f0-9]{64}$/.test(deviceToken)) throw new Error("Paired Cloud Shell device credential is invalid.");
      const row = await rpc("evo_cloud_shell_claim_task", { p_device_token: deviceToken });
      if (row === null) return null;
      if (!row || typeof row.id !== "string" || typeof row.lease_token !== "string" || !TASK_IDS.has(row.task_id)) {
        throw new Error("Cloud Shell bridge returned an unsupported task envelope.");
      }
      return row;
    },
    async renewTaskLease(deviceToken, task) {
      if (!/^[a-f0-9]{64}$/.test(deviceToken) || !task || typeof task.id !== "string" ||
          typeof task.lease_token !== "string" || !TASK_IDS.has(task.task_id)) {
        throw new Error("Cloud Shell task lease renewal envelope is invalid.");
      }
      const ok = await rpc("evo_cloud_shell_renew_task_lease", {
        p_device_token: deviceToken,
        p_task_id: task.id,
        p_lease_token: task.lease_token
      });
      if (ok !== true) {
        const error = new Error("Cloud Shell task lease renewal was rejected; task ownership is no longer valid.");
        error.code = "LEASE_LOST";
        throw error;
      }
      return true;
    },
    async completeTask(deviceToken, task, result, error = null) {
      if (!/^[a-f0-9]{64}$/.test(deviceToken) || !task || typeof task.id !== "string" ||
          typeof task.lease_token !== "string" || !TASK_IDS.has(task.task_id)) {
        throw new Error("Cloud Shell task completion envelope is invalid.");
      }
      const ok = await rpc("evo_cloud_shell_complete_task", {
        p_device_token: deviceToken,
        p_task_id: task.id,
        p_lease_token: task.lease_token,
        p_result: error ? null : result,
        p_error: error ? String(error).slice(0, 500) : null
      });
      if (ok !== true) throw new Error("Cloud Shell task lease was lost, expired, or revoked; completion was rejected.");
      return true;
    }
  });
}

export async function runCloudShellWorker({
  client, runtime, deviceToken, pollIntervalMs = 5000,
  leaseRenewIntervalMs = 60_000,
  signal, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  setIntervalImpl = setInterval, clearIntervalImpl = clearInterval,
  onEvent = () => {}
} = {}) {
  if (!client || !runtime || !/^[a-f0-9]{64}$/.test(deviceToken || "") ||
      !Number.isSafeInteger(pollIntervalMs) || pollIntervalMs < 1000 || pollIntervalMs > 30_000 ||
      !Number.isSafeInteger(leaseRenewIntervalMs) || leaseRenewIntervalMs < 10_000 || leaseRenewIntervalMs > 120_000) {
    throw new Error("A valid paired client, runtime, device token and bounded polling/lease-renewal intervals are required.");
  }
  let lastHeartbeat = 0;
  let processed = 0;
  let revoked = false;
  while (!signal?.aborted && !revoked) {
    try {
      if (Date.now() - lastHeartbeat >= 25_000) {
        await client.heartbeat(deviceToken, "idle", { worker: "evo-cloud-shell", version: 2 });
        lastHeartbeat = Date.now();
        onEvent({ type: "heartbeat", at: new Date().toISOString() });
      }
      const task = await client.claimTask(deviceToken);
      if (!task) {
        await sleep(pollIntervalMs);
        continue;
      }
      if (!TASK_IDS.has(task.task_id)) {
        onEvent({ type: "blocked", reason: "unsupported_task_id", id: task.id });
        await sleep(pollIntervalMs);
        continue;
      }
      onEvent({ type: "claimed", taskId: task.task_id, id: task.id });
      let renewalError = null;
      let renewalInFlight = false;
      let renewalPromise = Promise.resolve();
      const renewalTimer = setIntervalImpl(() => {
        if (renewalInFlight || renewalError) return;
        renewalInFlight = true;
        renewalPromise = Promise.resolve().then(() => client.renewTaskLease(deviceToken, task)).then(() => {
          onEvent({ type: "lease_renewed", taskId: task.task_id, id: task.id, at: new Date().toISOString() });
        }).catch(error => {
          renewalError = error;
          onEvent({ type: "lease_lost", taskId: task.task_id, id: task.id });
        }).finally(() => {
          renewalInFlight = false;
        });
      }, leaseRenewIntervalMs);
      renewalTimer?.unref?.();
      try {
        const result = await runtime.runTask(task.task_id);
        await renewalPromise;
        if (renewalError) throw renewalError;
        await client.completeTask(deviceToken, task, result, null);
        processed += 1;
        onEvent({ type: "completed", taskId: task.task_id, id: task.id });
      } catch (error) {
        if (renewalError || error?.code === "LEASE_LOST") {
          onEvent({ type: "task_abandoned", taskId: task.task_id, id: task.id, reason: "lease_lost" });
        } else {
          await client.completeTask(deviceToken, task, null, String(error?.message || error).slice(0, 500));
          onEvent({ type: "failed", taskId: task.task_id, id: task.id });
        }
      } finally {
        clearIntervalImpl(renewalTimer);
      }
    } catch (error) {
      if (error?.code === "DEVICE_REVOKED") {
        revoked = true;
        onEvent({ type: "device_revoked" });
        break;
      }
      onEvent({ type: "bridge_error", message: String(error?.message || error).slice(0, 180) });
      await sleep(Math.min(15_000, pollIntervalMs * 2));
    }
  }
  if (!revoked) await client.heartbeat(deviceToken, "stopped", { worker: "evo-cloud-shell", processed });
  return { status: revoked ? "revoked" : "stopped", processed };
}
