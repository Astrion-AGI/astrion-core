import crypto from "node:crypto";

const YOUTUBE_FUNCTION = "evo-youtube-oauth";
const ALLOWED_OPERATIONS = new Set(["start", "status", "channel", "disconnect"]);

export class SupabaseYouTubeBridge {
  constructor({ supabaseUrl, publishableKey, fetchImpl = fetch, now = () => Date.now(), maxOtpRequests = 3 }) {
    this.supabaseUrl = String(supabaseUrl || "").replace(/\/+$/, "");
    this.publishableKey = String(publishableKey || "").trim();
    this.fetch = fetchImpl;
    this.now = now;
    this.maxOtpRequests = maxOtpRequests;
    this.otpRequests = new Map();
  }

  get configured() {
    try {
      const url = new URL(this.supabaseUrl);
      return url.protocol === "https:" && Boolean(this.publishableKey) && /^[a-zA-Z0-9_-]{12,160}$/.test(url.hostname.split(".")[0]);
    } catch {
      return false;
    }
  }

  async requestOtp(email) {
    if (!this.configured) throw new Error("Supabase Auth bridge is not configured on this E.V.O. server.");
    const normalized = String(email || "").trim().toLowerCase();
    if (normalized.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      throw new Error("Enter a valid email address for your existing ASTRION Supabase account.");
    }
    const key = crypto.createHash("sha256").update(normalized).digest("hex");
    const now = this.now();
    const recent = (this.otpRequests.get(key) || []).filter(time => time > now - 15 * 60_000);
    if (recent.length >= this.maxOtpRequests) throw new Error("Too many sign-in codes requested. Wait 15 minutes before trying again.");
    recent.push(now);
    this.otpRequests.set(key, recent);
    const result = await this.#authRequest("/auth/v1/otp", {
      method: "POST",
      body: { email: normalized, create_user: false }
    });
    return { sent: true, message: "If this email belongs to an existing ASTRION Supabase account, a sign-in email has been sent." };
  }

  async verifyOtp(email, token) {
    const normalized = String(email || "").trim().toLowerCase();
    const code = String(token || "").trim();
    if (!/^[^\s@]{1,200}@[^\s@]{1,200}\.[^\s@]{1,100}$/.test(normalized) || !/^\d{6,8}$/.test(code)) {
      throw new Error("Enter the same email address and the 6–8 digit code from Supabase Auth.");
    }
    const session = await this.#authRequest("/auth/v1/verify", {
      method: "POST",
      body: { email: normalized, token: code, type: "email" }
    });
    if (typeof session.access_token !== "string" || typeof session.refresh_token !== "string") {
      throw new Error("Supabase Auth did not return a complete session.");
    }
    return {
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresIn: Number(session.expires_in) || 3600,
      tokenType: session.token_type || "bearer"
    };
  }

  async refreshSession(refreshToken) {
    const token = this.#validateToken(refreshToken, "refresh");
    const session = await this.#authRequest("/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      body: { refresh_token: token }
    });
    if (typeof session.access_token !== "string" || typeof session.refresh_token !== "string") {
      throw new Error("Supabase Auth did not return a refreshed session.");
    }
    return {
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresIn: Number(session.expires_in) || 3600,
      tokenType: session.token_type || "bearer"
    };
  }

  async signOut(accessToken) {
    const token = this.#validateToken(accessToken, "access");
    await this.#authRequest("/auth/v1/logout", {
      method: "POST",
      accessToken: token
    });
    return { signedOut: true };
  }

  async youtube(operation, accessToken) {
    if (!ALLOWED_OPERATIONS.has(operation)) throw new Error("Unsupported YouTube operation.");
    const token = this.#validateToken(accessToken, "access");
    const method = operation === "disconnect" ? "POST" : operation === "start" ? "POST" : "GET";
    const response = await this.fetch(
      `${this.supabaseUrl}/functions/v1/${YOUTUBE_FUNCTION}/${operation}`,
      {
        method,
        headers: {
          apikey: this.publishableKey,
          authorization: `Bearer ${token}`,
          ...(method === "POST" ? { "content-type": "application/json" } : {})
        },
        ...(method === "POST" ? { body: "{}" } : {}),
        signal: AbortSignal.timeout(12_000)
      }
    );
    return await this.#readResponse(response, "YouTube connection request failed.");
  }

  #validateToken(value, kind) {
    const token = String(value || "");
    if (token.length < 20 || token.length > 8192 || /\s/.test(token)) {
      throw new Error(`A valid Supabase ${kind} token is required.`);
    }
    if (kind === "access" && token.split(".").length !== 3) {
      throw new Error("A valid Supabase access token is required.");
    }
    return token;
  }

  async #authRequest(path, { method, body, accessToken } = {}) {
    const response = await this.fetch(`${this.supabaseUrl}${path}`, {
      method,
      headers: {
        apikey: this.publishableKey,
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        ...(body ? { "content-type": "application/json" } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(12_000)
    });
    return await this.#readResponse(response, "Supabase Auth request failed.");
  }

  async #readResponse(response, fallback) {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const status = response.status;
      const message = status === 400 || status === 422
        ? "Supabase rejected the sign-in details. Check the email/code and confirm the account already exists."
        : status === 429
          ? "Supabase rate limit reached. Wait before retrying."
          : fallback;
      throw new Error(message);
    }
    return data;
  }
}
