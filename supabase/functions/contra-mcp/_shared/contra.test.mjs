import test from "node:test";
import assert from "node:assert/strict";
import {
  base64Decode, base64Encode, base64UrlEncode, decryptSecret, encryptSecret,
  isAllowedContraReadTool, isHttpsContraUrl, parseSseJsonRpc, validateContraOAuthConfig
} from "./contra.mjs";

test("Contra endpoints must be HTTPS on Contra-controlled hosts", () => {
  assert.equal(isHttpsContraUrl("https://contra.com/mcp"), true);
  assert.equal(isHttpsContraUrl("https://auth.contra.com/oauth/token"), true);
  assert.equal(isHttpsContraUrl("http://contra.com/mcp"), false);
  assert.equal(isHttpsContraUrl("https://contra.com.attacker.invalid/mcp"), false);
  assert.equal(isHttpsContraUrl("https://attacker.invalid/contra.com"), false);
  assert.equal(isHttpsContraUrl("https://user:pass@contra.com/mcp"), false);
  assert.equal(isHttpsContraUrl("https://contra.com/mcp#token"), false);
});

test("only explicitly allowlisted read-only Contra tools are exposed", () => {
  assert.equal(isAllowedContraReadTool("whoami"), true);
  assert.equal(isAllowedContraReadTool("list_job_feed"), true);
  assert.equal(isAllowedContraReadTool("list_portfolio_projects"), false);
  assert.equal(isAllowedContraReadTool("apply_to_job_confirm"), false);
  assert.equal(isAllowedContraReadTool("send_chat_message_confirm"), false);
  assert.equal(isAllowedContraReadTool("create_payment_link_confirm"), false);
  assert.equal(isAllowedContraReadTool("unknown"), false);
});

test("base64 helpers round-trip byte sequences", () => {
  const bytes = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
  assert.deepEqual(base64Decode(base64Encode(bytes)), bytes);
  assert.match(base64UrlEncode(bytes), /^[A-Za-z0-9_-]+$/);
});

test("SSE parser returns only the matching JSON-RPC response", () => {
  const body = ": keepalive\n\ndata: {\"jsonrpc\":\"2.0\",\"id\":2,\"result\":{\"wrong\":true}}\n\ndata: {\"jsonrpc\":\"2.0\",\"id\":7,\"result\":{\"ok\":true}}\n\n";
  assert.deepEqual(parseSseJsonRpc(body, 7), {jsonrpc:"2.0",id:7,result:{ok:true}});
  assert.throws(() => parseSseJsonRpc(body, 9));
});

test("AES-GCM token encryption is reversible and tamper resistant", async () => {
  const key = Buffer.alloc(32, 7).toString("base64");
  const encrypted = await encryptSecret("test-access-token", key);
  assert.notEqual(encrypted.ciphertext, "test-access-token");
  assert.equal(await decryptSecret(encrypted.ciphertext, encrypted.iv, key), "test-access-token");
  const tampered = encrypted.ciphertext.slice(0, -4) + "AAAA";
  await assert.rejects(() => decryptSecret(tampered, encrypted.iv, key));
});

test("OAuth configuration fails closed until provider settings are supplied", () => {
  const result = validateContraOAuthConfig({SUPABASE_URL:"https://project.supabase.co"});
  assert.equal(result.ready, false);
  assert.ok(result.missing.includes("CONTRA_OAUTH_CLIENT_ID"));
});

test("OAuth configuration rejects untrusted endpoints and redirect hosts", () => {
  const env = {
    SUPABASE_URL:"https://project.supabase.co",
    CONTRA_MCP_URL:"https://contra.com/mcp",
    CONTRA_OAUTH_AUTHORIZE_URL:"https://evil.invalid/authorize",
    CONTRA_OAUTH_TOKEN_URL:"https://contra.com/oauth/token",
    CONTRA_OAUTH_CLIENT_ID:"client",
    CONTRA_OAUTH_REDIRECT_URI:"https://evil.invalid/callback",
    CONTRA_OAUTH_SCOPES:"profile:read",
    CONTRA_OAUTH_SCOPES_APPROVED_READ_ONLY:"true",
    SUPABASE_SERVICE_ROLE_KEY:"server-only",
    ASTRION_INTEGRATION_ENCRYPTION_KEY:Buffer.alloc(32, 1).toString("base64")
  };
  const result = validateContraOAuthConfig(env);
  assert.equal(result.ready, false);
  assert.ok(result.invalid.includes("CONTRA_OAUTH_AUTHORIZE_URL"));
  assert.ok(result.invalid.includes("CONTRA_OAUTH_REDIRECT_URI"));
});

test("OAuth configuration requires exact callback path and read-only scope attestation", () => {
  const env = {
    SUPABASE_URL:"https://project.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY:"server-only",
    ASTRION_INTEGRATION_ENCRYPTION_KEY:Buffer.alloc(32, 3).toString("base64"),
    CONTRA_MCP_URL:"https://contra.com/mcp",
    CONTRA_OAUTH_AUTHORIZE_URL:"https://auth.contra.com/authorize",
    CONTRA_OAUTH_TOKEN_URL:"https://auth.contra.com/token",
    CONTRA_OAUTH_CLIENT_ID:"client",
    CONTRA_OAUTH_REDIRECT_URI:"https://project.supabase.co/functions/v1/contra-mcp/callback",
    CONTRA_OAUTH_SCOPES:"profile:read jobs:read",
    CONTRA_OAUTH_SCOPES_APPROVED_READ_ONLY:"true"
  };
  assert.equal(validateContraOAuthConfig(env).ready,true);
  env.CONTRA_OAUTH_REDIRECT_URI="https://project.supabase.co/functions/v1/other/callback";
  assert.equal(validateContraOAuthConfig(env).invalid.includes("CONTRA_OAUTH_REDIRECT_URI"),true);
  env.CONTRA_OAUTH_REDIRECT_URI="https://project.supabase.co/functions/v1/contra-mcp/callback";
  env.CONTRA_OAUTH_SCOPES_APPROVED_READ_ONLY="false";
  assert.equal(validateContraOAuthConfig(env).ready,false);
});
