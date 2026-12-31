const normalizeBase = (value) => String(value ?? "").replace(/\/+$/, "");

export function createAuthClient({ supabaseUrl, anonKey, fetchImpl = fetch }) {
  const base = normalizeBase(supabaseUrl);
  if (!/^https:\/\//i.test(base)) throw new Error("A valid HTTPS Supabase URL is required.");
  if (!anonKey || typeof anonKey !== "string") throw new Error("A public Supabase anon key is required.");

  let session = null;
  const headers = (authenticated = false) => ({
    apikey: anonKey,
    "Content-Type": "application/json",
    ...(authenticated && session?.access_token
      ? { Authorization: `Bearer ${session.access_token}` }
      : {}),
  });

  function tokenExpiresSoon(token) {
    try {
      const part = token.split(".")[1];
      if (!part) return false;
      const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
      const claims = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
      return Number.isFinite(claims.exp) && claims.exp * 1000 <= Date.now() + 60_000;
    } catch { return false; }
  }

  async function readResponse(response) {
    const raw = await response.text();
    let payload = {};
    try { payload = raw ? JSON.parse(raw) : {}; } catch { payload = {}; }
    return { payload, response };
  }

  let refreshInFlight = null;
  async function refreshSession() {
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
      if (!session?.refresh_token) {
        session = null;
        throw new Error("Your session expired. Please sign in again.");
      }
      const response = await fetchImpl(`${base}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: headers(false),
        body: JSON.stringify({ refresh_token: session.refresh_token }),
      });
      const { payload } = await readResponse(response);
      if (!response.ok || !payload.access_token || !payload.refresh_token || !payload.user) {
        session = null;
        throw new Error("Your session expired. Please sign in again.");
      }
      session = payload;
    })();
    try {
      await refreshInFlight;
    } finally {
      refreshInFlight = null;
    }
  }

  async function request(path, { method = "GET", body, authenticated = false, retryAuth = true } = {}) {
    if (authenticated && session?.access_token && tokenExpiresSoon(session.access_token)) {
      await refreshSession();
    }
    const send = () => fetchImpl(`${base}${path}`, {
      method,
      headers: headers(authenticated),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let response = await send();
    if (authenticated && response.status === 401 && retryAuth && session?.refresh_token) {
      await refreshSession();
      response = await send();
    }
    const { payload } = await readResponse(response);
    if (!response.ok) {
      const message = payload.msg || payload.message || payload.error_description || payload.error || "Request failed.";
      if (authenticated && response.status === 401) session = null;
      throw new Error(String(message).slice(0, 240));
    }
    return payload;
  }

  return Object.freeze({
    isConfigured: true,
    hasSession: () => Boolean(session?.access_token),
    currentUser: () => session?.user ?? null,
    async signUp(email, password) {
      const result = await request("/auth/v1/signup", { method: "POST", body: { email, password } });
      session = result.session ?? null;
      return { user: result.user ?? null, needsEmailConfirmation: !session };
    },
    async signIn(email, password) {
      const result = await request("/auth/v1/token?grant_type=password", {
        method: "POST", body: { email, password },
      });
      if (!result.access_token || !result.user) throw new Error("Sign-in did not return a valid session.");
      session = result;
      return result.user;
    },
    async signOut() {
      try {
        if (session?.access_token) {
          await request("/auth/v1/logout", { method: "POST", authenticated: true });
        }
      } finally {
        session = null;
      }
    },
    async createTenant(name, language = "en") {
      if (!session?.access_token) throw new Error("Sign in before creating a workspace.");
      if (!["en", "fr"].includes(language)) throw new Error("Unsupported workspace language.");
      return request("/rest/v1/rpc/create_tenant", {
        method: "POST", authenticated: true,
        body: { tenant_name: name, tenant_language: language },
      });
    },
    async listMemberships() {
      if (!session?.access_token) throw new Error("Sign in first.");
      return request("/rest/v1/memberships?select=tenant_id,role,created_at,tenants(name)&order=created_at.asc", {
        authenticated: true,
      });
    },
    async listEnquiries(tenantId) {
      if (!session?.access_token) throw new Error("Sign in first.");
      const query = new URLSearchParams({ tenant_id: tenantId });
      const result = await request(`/functions/v1/api/enquiries?${query}`, { authenticated: true });
      return result.data ?? [];
    },
    async createEnquiry(input) {
      if (!session?.access_token) throw new Error("Sign in first.");
      const result = await request("/functions/v1/api/enquiries", {
        method: "POST", authenticated: true, body: input,
      });
      return result.data;
    },
    async updateEnquiry(id, input) {
      if (!session?.access_token) throw new Error("Sign in first.");
      const result = await request(`/functions/v1/api/enquiries/${encodeURIComponent(id)}`, {
        method: "PATCH", authenticated: true, body: input,
      });
      return result.data;
    },
    async listEvoRecords(tenantId, recordType) {
      if (!session?.access_token) throw new Error("Sign in first.");
      const query = new URLSearchParams({ tenant_id: tenantId });
      if (recordType) query.set("record_type", recordType);
      const result = await request(`/functions/v1/api/evo-records?${query}`, { authenticated: true });
      return result.data ?? [];
    },
    async createEvoRecord(input) {
      if (!session?.access_token) throw new Error("Sign in first.");
      const result = await request("/functions/v1/api/evo-records", {
        method: "POST", authenticated: true, body: input,
      });
      return result.data;
    },
    async updateEvoRecord(id, input) {
      if (!session?.access_token) throw new Error("Sign in first.");
      const result = await request(`/functions/v1/api/evo-records/${encodeURIComponent(id)}`, {
        method: "PATCH", authenticated: true, body: input,
      });
      return result.data;
    },
    async deleteEvoRecord(id) {
      if (!session?.access_token) throw new Error("Sign in first.");
      return request(`/functions/v1/api/evo-records/${encodeURIComponent(id)}`, {
        method: "DELETE", authenticated: true,
      });
    },
    async enqueueWorkspaceCommand(command, payload = {}) {
      if (!session?.access_token) throw new Error("Sign in before controlling E.V.O.");
      if (!["workspace_status", "workspace_read", "workspace_apply", "workspace_test", "code_generate", "code_repair", "codespaces_status", "codespaces_start", "codespaces_stop", "codespaces_restart", "engineering_task_create", "engineering_task_get", "engineering_task_transition", "engineering_task_attach", "engineering_task_approve", "video_research"].includes(command)) {
        throw new Error("Unsupported E.V.O. workspace command.");
      }
      return request("/rest/v1/rpc/evo_enqueue_workspace_command", {
        method: "POST", authenticated: true,
        body: { p_command: command, p_payload: payload },
      });
    },
    async getWorkspaceCommand(commandId) {
      if (!session?.access_token) throw new Error("Sign in before reading Codespace command results.");
      if (typeof commandId !== "string" || !/^[0-9a-f-]{36}$/i.test(commandId)) throw new Error("Invalid workspace command ID.");
      return request("/rest/v1/rpc/evo_get_workspace_command", {
        method: "POST", authenticated: true,
        body: { p_id: commandId },
      });
    },
    async createCloudShellPairing(codeHash) {
      if (!session?.access_token) throw new Error("Sign in before pairing Cloud Shell.");
      if (typeof codeHash !== "string" || !/^[a-f0-9]{64}$/.test(codeHash)) throw new Error("Invalid Cloud Shell pairing-code hash.");
      return request("/rest/v1/rpc/evo_cloud_shell_create_pairing", {
        method: "POST", authenticated: true, body: { p_code_hash: codeHash },
      });
    },
    async listCloudShellDevices() {
      if (!session?.access_token) throw new Error("Sign in before listing paired Cloud Shell devices.");
      return request("/rest/v1/rpc/evo_cloud_shell_list_devices", { method: "POST", authenticated: true, body: {} });
    },
    async revokeCloudShellDevice(deviceId) {
      if (!session?.access_token) throw new Error("Sign in before revoking a Cloud Shell device.");
      if (typeof deviceId !== "string" || !/^[0-9a-f-]{36}$/i.test(deviceId)) throw new Error("Invalid Cloud Shell device ID.");
      return request("/rest/v1/rpc/evo_cloud_shell_revoke_device", { method: "POST", authenticated: true, body: { p_device_id: deviceId } });
    },
    async enqueueCloudShellTask(deviceId, taskId) {
      if (!session?.access_token) throw new Error("Sign in before queueing a Cloud Shell task.");
      if (typeof deviceId !== "string" || !/^[0-9a-f-]{36}$/i.test(deviceId) || !["inspect","recovery_check","browser_agent_tests","full_replica_transfer","twitch_vod_research_2973127974","youtube_video_research_ZieW_OSkuiQ"].includes(taskId)) throw new Error("Invalid Cloud Shell device or task.");
      return request("/rest/v1/rpc/evo_cloud_shell_enqueue_task", { method: "POST", authenticated: true, body: { p_device_id: deviceId, p_task_id: taskId } });
    },
    async getCloudShellTask(taskId) {
      if (!session?.access_token) throw new Error("Sign in before reading Cloud Shell task results.");
      if (typeof taskId !== "string" || !/^[0-9a-f-]{36}$/i.test(taskId)) throw new Error("Invalid Cloud Shell task ID.");
      return request("/rest/v1/rpc/evo_cloud_shell_get_task", { method: "POST", authenticated: true, body: { p_task_id: taskId } });
    },
    async getApiHealth() {
      return request("/functions/v1/api/health");
    },
    async runGeminiSyntheticTest(tenantId) {
      if (!session?.access_token) throw new Error("Sign in to ASTRION first.");
      return request("/functions/v1/api/evo/synthetic-test", {
        method: "POST", authenticated: true,
        body: { tenant_id: tenantId, confirm_free_test: true },
      });
    },

    async runGroqSyntheticTest(tenantId) {
      if (!session?.access_token) throw new Error("Sign in to ASTRION first.");
      return request("/functions/v1/api/evo/synthetic-groq-test", { method: "POST", authenticated: true, body: { tenant_id: tenantId, confirm_free_test: true } });
    },
    async generateFourProviderSyntheticDraft(tenantId, enquiryId) {
      if (!session?.access_token) throw new Error("Sign in to ASTRION first.");
      return request("/functions/v1/api/evo/synthetic-draft", {
        method: "POST", authenticated: true,
        body: { tenant_id: tenantId, enquiry_id: enquiryId, confirm_synthetic_only: true },
      });
    },
    async generateGeminiSyntheticDraft(tenantId, enquiryId) {
      if (!session?.access_token) throw new Error("Sign in to ASTRION first.");
      return request("/functions/v1/api/evo/synthetic-draft", {
        method: "POST", authenticated: true,
        body: { tenant_id: tenantId, enquiry_id: enquiryId, confirm_synthetic_only: true },
      });
    },
    async analyzeEvoFeedback(tenantId, command, feedbackText) {
      if (!session?.access_token) throw new Error("Sign in to ASTRION first.");
      return request("/functions/v1/api/evo/improve", {
        method: "POST", authenticated: true,
        body: { tenant_id: tenantId, command, feedback_text: feedbackText },
      });
    },
    async getYoutubeStatus() {
      if (!session?.access_token) throw new Error("Sign in to ASTRION first.");
      return request("/functions/v1/evo-youtube-oauth/status", { authenticated: true });
    },
    async startYoutubeConnection() {
      if (!session?.access_token) throw new Error("Sign in to ASTRION first.");
      return request("/functions/v1/evo-youtube-oauth/start", { method: "POST", authenticated: true, body: {} });
    },
    async getYoutubeChannel() {
      if (!session?.access_token) throw new Error("Sign in to ASTRION first.");
      return request("/functions/v1/evo-youtube-oauth/channel", { authenticated: true });
    },
    async analyzeDriveDocument(fileName, documentText) {
      if (!session?.access_token) throw new Error("Sign in to ASTRION first.");
      return request("/functions/v1/api/drive/analyze", {
        method: "POST", authenticated: true,
        body: { file_name: fileName, document_text: documentText },
      });
    },
  });
}
