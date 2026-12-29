import crypto from "node:crypto";

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
const REQUIRED_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";

export class YouTubeOAuth {
  constructor({ clientId, clientSecret, redirectUri, fetchImpl = fetch, now = () => Date.now() }) {
    this.clientId = String(clientId || "").trim();
    this.clientSecret = String(clientSecret || "");
    this.redirectUri = String(redirectUri || "").trim();
    this.fetch = fetchImpl;
    this.now = now;
    this.pending = new Map();
    this.tokens = null;
  }

  get configured() {
    if (!this.clientId || !this.clientSecret || !this.redirectUri) return false;
    try {
      const url = new URL(this.redirectUri);
      return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname));
    } catch { return false; }
  }

  start() {
    if (!this.configured) throw new Error("Google OAuth is not configured. Set the E.V.O. YouTube OAuth client ID, secret and exact HTTPS redirect URI.");
    const now = this.now();
    for (const [pendingState, expiry] of this.pending) if (expiry < now) this.pending.delete(pendingState);
    if (this.pending.size >= 5) throw new Error("Too many pending Google consent attempts. Wait for one to expire.");
    const state = crypto.randomBytes(32).toString("hex");
    this.pending.set(state, now + 10 * 60_000);
    const url = new URL(AUTH_ENDPOINT);
    url.search = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      response_type: "code",
      scope: REQUIRED_SCOPE,
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "false",
      state
    }).toString();
    return { authorizationUrl: url.toString(), expiresInSeconds: 600, scope: REQUIRED_SCOPE };
  }

  async complete({ code, state, error } = {}) {
    const expiry = this.pending.get(String(state || ""));
    this.pending.delete(String(state || ""));
    if (!expiry || expiry < this.now()) throw new Error("Google OAuth state is invalid, expired, or already used.");
    if (error) throw new Error("Google authorization was not granted.");
    if (typeof code !== "string" || !code || code.length > 4096) throw new Error("Google did not return a valid authorization code.");
    if (!this.configured) throw new Error("Google OAuth is not configured.");
    const response = await this.fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code, client_id: this.clientId, client_secret: this.clientSecret,
        redirect_uri: this.redirectUri, grant_type: "authorization_code"
      }),
      signal: AbortSignal.timeout(12_000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || typeof data.access_token !== "string") throw new Error("Google token exchange failed; check OAuth client and redirect URI configuration.");
    const scopes = String(data.scope || "").split(/\s+/);
    if (!scopes.includes(REQUIRED_SCOPE)) throw new Error("Google did not grant the required read-only YouTube scope.");
    this.tokens = {
      accessToken: data.access_token,
      refreshToken: typeof data.refresh_token === "string" ? data.refresh_token : this.tokens?.refreshToken || null,
      expiresAt: this.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000,
      scope: REQUIRED_SCOPE
    };
    return this.status();
  }

  async accessToken() {
    if (!this.tokens) throw new Error("YouTube is not connected.");
    if (this.tokens.expiresAt > this.now() + 60_000) return this.tokens.accessToken;
    if (!this.tokens.refreshToken) throw new Error("YouTube authorization expired. Reconnect from the E.V.O. dashboard.");
    const response = await this.fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.clientId, client_secret: this.clientSecret,
        refresh_token: this.tokens.refreshToken, grant_type: "refresh_token"
      }),
      signal: AbortSignal.timeout(12_000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || typeof data.access_token !== "string") throw new Error("Google token refresh failed. Reconnect YouTube.");
    this.tokens.accessToken = data.access_token;
    this.tokens.expiresAt = this.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000;
    return this.tokens.accessToken;
  }

  async fetchOwnChannel() {
    const token = await this.accessToken();
    const response = await this.fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&mine=true", {
      headers: { authorization: "Bearer " + token },
      signal: AbortSignal.timeout(12_000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("YouTube channel lookup failed. Check the granted scope and Google API availability.");
    const channel = data.items?.[0];
    if (!channel) return { found: false, message: "No YouTube channel is available for this Google account." };
    return { found: true, channel: { id: channel.id, title: channel.snippet?.title || "", description: String(channel.snippet?.description || "").slice(0, 1000), customUrl: channel.snippet?.customUrl || null, publishedAt: channel.snippet?.publishedAt || null, country: channel.snippet?.country || null, statistics: { views: channel.statistics?.viewCount || null, subscribers: channel.statistics?.subscriberCount || null, videos: channel.statistics?.videoCount || null } } };
  }

  async disconnect() {
    const refreshToken = this.tokens?.refreshToken;
    const accessToken = this.tokens?.accessToken;
    this.tokens = null;
    if (refreshToken || accessToken) {
      const token = refreshToken || accessToken;
      await this.fetch(REVOKE_ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
        signal: AbortSignal.timeout(8_000)
      }).catch(() => {});
    }
    return { connected: false, tokensClearedFromMemory: true };
  }

  status() {
    return { configured: this.configured, connected: Boolean(this.tokens), scope: this.tokens?.scope || null, storage: "process-memory-only" };
  }
}
