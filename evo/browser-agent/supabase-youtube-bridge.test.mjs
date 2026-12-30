import test from "node:test";
import assert from "node:assert/strict";
import { SupabaseYouTubeBridge } from "./supabase-youtube-bridge.mjs";

const config = {
  supabaseUrl: "https://exampleproject.supabase.co",
  publishableKey: "sb_publishable_test_key_123456"
};

test("requests email OTP without allowing account creation", async () => {
  let request;
  const bridge = new SupabaseYouTubeBridge({
    ...config,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response("{}", { status: 200 });
    }
  });
  const result = await bridge.requestOtp("OWNER@example.com");
  assert.equal(result.sent, true);
  assert.equal(request.url, config.supabaseUrl + "/auth/v1/otp");
  assert.deepEqual(JSON.parse(request.options.body), { email: "owner@example.com", create_user: false });
  assert.equal(request.options.headers.apikey, config.publishableKey);
});

test("rate limits repeated OTP requests without storing the email in keys", async () => {
  let now = 1000;
  const bridge = new SupabaseYouTubeBridge({
    ...config,
    now: () => now,
    maxOtpRequests: 1,
    fetchImpl: async () => new Response("{}", { status: 200 })
  });
  await bridge.requestOtp("owner@example.com");
  await assert.rejects(bridge.requestOtp("owner@example.com"), /Wait 15 minutes/);
  now += 15 * 60_000 + 1;
  assert.equal((await bridge.requestOtp("owner@example.com")).sent, true);
});

test("verifies OTP and returns tokens without persisting them", async () => {
  const bridge = new SupabaseYouTubeBridge({
    ...config,
    fetchImpl: async (url, options) => {
      assert.equal(url, config.supabaseUrl + "/auth/v1/verify");
      assert.deepEqual(JSON.parse(options.body), { email: "owner@example.com", token: "123456", type: "email" });
      return new Response(JSON.stringify({ access_token: "eyJhbGciOiJIUzI1NiJ9.payload.signature", refresh_token: "refresh-token-123456789", expires_in: 3600 }), { status: 200 });
    }
  });
  const session = await bridge.verifyOtp("owner@example.com", "123456");
  assert.equal(session.accessToken, "eyJhbGciOiJIUzI1NiJ9.payload.signature");
  assert.equal(session.refreshToken, "refresh-token-123456789");
  assert.equal(Object.keys(bridge).includes("session"), false);
});

test("refreshes session through Supabase Auth", async () => {
  const bridge = new SupabaseYouTubeBridge({
    ...config,
    fetchImpl: async (url, options) => {
      assert.equal(url, config.supabaseUrl + "/auth/v1/token?grant_type=refresh_token");
      assert.deepEqual(JSON.parse(options.body), { refresh_token: "refresh-token-123456789" });
      return new Response(JSON.stringify({ access_token: "eyJhbGciOiJIUzI1NiJ9.newpayload.signature", refresh_token: "new-refresh-token-123456789", expires_in: 3600 }), { status: 200 });
    }
  });
  const session = await bridge.refreshSession("refresh-token-123456789");
  assert.equal(session.accessToken, "eyJhbGciOiJIUzI1NiJ9.newpayload.signature");
});

test("proxies only allowlisted YouTube operations with the user's JWT", async () => {
  const bridge = new SupabaseYouTubeBridge({
    ...config,
    fetchImpl: async (url, options) => {
      assert.equal(url, config.supabaseUrl + "/functions/v1/evo-youtube-oauth/status");
      assert.equal(options.method, "GET");
      assert.equal(options.headers.authorization, "Bearer eyJhbGciOiJIUzI1NiJ9.payload.signature");
      assert.equal(options.headers.apikey, config.publishableKey);
      return new Response(JSON.stringify({ configured: true, connected: false }), { status: 200 });
    }
  });
  assert.deepEqual(await bridge.youtube("status", "eyJhbGciOiJIUzI1NiJ9.payload.signature"), { configured: true, connected: false });
  await assert.rejects(bridge.youtube("admin", "eyJhbGciOiJIUzI1NiJ9.payload.signature"), /Unsupported YouTube operation/);
});

test("rejects insecure Supabase endpoints and invalid access tokens", async () => {
  const insecure = new SupabaseYouTubeBridge({ ...config, supabaseUrl: "http://exampleproject.supabase.co" });
  assert.equal(insecure.configured, false);
  await assert.rejects(insecure.requestOtp("owner@example.com"), /not configured/);
  const bridge = new SupabaseYouTubeBridge({ ...config });
  await assert.rejects(bridge.youtube("status", "not-a-jwt"), /valid Supabase access token/);
});
