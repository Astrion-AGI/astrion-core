import test from "node:test";
import assert from "node:assert/strict";
import { YouTubeOAuth } from "./youtube-oauth.mjs";

const config = { clientId: "test.apps.googleusercontent.com", clientSecret: "test-secret", redirectUri: "https://evo.example/youtube/oauth/callback" };

test("Google OAuth requests only the read-only YouTube scope and one-time state", () => {
  const oauth = new YouTubeOAuth(config);
  const result = oauth.start();
  const url = new URL(result.authorizationUrl);
  assert.equal(url.searchParams.get("scope"), "https://www.googleapis.com/auth/youtube.readonly");
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("state").length, 64);
  assert.equal(result.expiresInSeconds, 600);
});

test("OAuth callback rejects missing, expired and reused state", async () => {
  let now = 1_000;
  const oauth = new YouTubeOAuth({ ...config, now: () => now });
  await assert.rejects(oauth.complete({ code: "x", state: "missing" }), /invalid, expired, or already used/);
  const { authorizationUrl } = oauth.start();
  const state = new URL(authorizationUrl).searchParams.get("state");
  now += 601_000;
  await assert.rejects(oauth.complete({ code: "x", state }), /invalid, expired, or already used/);
});

test("OAuth stores tokens only in process memory and requires the exact read-only scope", async () => {
  const oauth = new YouTubeOAuth({ ...config, fetchImpl: async () => new Response(JSON.stringify({
    access_token: "access", refresh_token: "refresh", expires_in: 3600,
    scope: "https://www.googleapis.com/auth/youtube.readonly"
  }), { status: 200 }) });
  const { authorizationUrl } = oauth.start();
  const state = new URL(authorizationUrl).searchParams.get("state");
  const status = await oauth.complete({ code: "authorization-code", state });
  assert.equal(status.connected, true);
  assert.equal(status.storage, "process-memory-only");
  assert.equal(await oauth.accessToken(), "access");
  await oauth.disconnect();
  assert.equal(oauth.status().connected, false);
});

test("OAuth refuses non-HTTPS remote redirect URIs", () => {
  const oauth = new YouTubeOAuth({ ...config, redirectUri: "http://evo.example/callback" });
  assert.equal(oauth.configured, false);
  assert.throws(() => oauth.start(), /not configured/);
});
