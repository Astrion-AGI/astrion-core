import { createClient } from "npm:@supabase/supabase-js@2.120.1";

const REPOSITORY = "Astrion-AGI/astrion-core";
const WORKFLOW = "evo-remote-browser-worker.yml";
const ALLOWED_ORIGINS = new Set([
  "https://astrion-agi.github.io",
  ...(Deno.env.get("ASTRION_ALLOWED_ORIGINS") ?? "").split(",").map((v) => v.trim()).filter(Boolean),
]);

function response(body: unknown, status: number, origin: string | null): Response {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(body), { status, headers });
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function pemToBytes(pem: string): Uint8Array {
  const normalized = pem.replace(/\\n/g, "\n");
  const encoded = normalized.replace(/-----BEGIN [^-]+-----|-----END [^-]+-----|\s/g, "");
  const binary = atob(encoded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function derLength(length: number): Uint8Array {
  if (length < 128) return new Uint8Array([length]);
  const bytes: number[] = [];
  let value = length;
  while (value > 0) { bytes.unshift(value & 255); value >>>= 8; }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}

function pkcs1ToPkcs8(pkcs1: Uint8Array): Uint8Array {
  const version = new Uint8Array([0x02, 0x01, 0x00]);
  const algorithm = new Uint8Array([0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
  const privateKey = concatBytes(new Uint8Array([0x04]), derLength(pkcs1.length), pkcs1);
  const body = concatBytes(version, algorithm, privateKey);
  return concatBytes(new Uint8Array([0x30]), derLength(body.length), body);
}

async function createAppJwt(appId: string, privateKeyPem: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payload = base64Url(new TextEncoder().encode(JSON.stringify({ iat: now - 30, exp: now + 8 * 60, iss: appId })));
  const unsigned = header + "." + payload;
  const keyBytes = pemToBytes(privateKeyPem);
  const pkcs8 = privateKeyPem.includes("BEGIN RSA PRIVATE KEY") ? pkcs1ToPkcs8(keyBytes) : keyBytes;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  return unsigned + "." + base64Url(new Uint8Array(signature));
}

async function githubRequest(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  return await fetch(url, {
    ...init,
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(12000),
  });
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) return response({ error: "Origin not allowed." }, 403, null);
  if (request.method === "OPTIONS") return new Response("ok", {
    headers: {
      "Vary": "Origin",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      ...(origin && ALLOWED_ORIGINS.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
    },
  });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405, origin);

  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return response({ error: "Authentication required." }, 401, origin);
  const accessToken = authorization.slice(7).trim();
  if (!accessToken) return response({ error: "Authentication required." }, 401, origin);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const appId = Deno.env.get("ASTRION_GITHUB_APP_ID");
  const privateKey = Deno.env.get("ASTRION_GITHUB_APP_PRIVATE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !appId || !privateKey) {
    return response({ error: "Dispatcher is not configured. No job was started." }, 503, origin);
  }

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: authData, error: authError } = await caller.auth.getUser(accessToken);
  if (authError || !authData.user) return response({ error: "Invalid or expired session." }, 401, origin);

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > 3000) return response({ error: "Request body too large." }, 413, origin);
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return response({ error: "Invalid JSON body." }, 400, origin); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return response({ error: "Invalid request." }, 400, origin);
  const input = body as Record<string, unknown>;
  if (Object.keys(input).some((key) => !["tenant_id", "target_url", "max_text_chars"].includes(key))) {
    return response({ error: "Unsupported request fields." }, 400, origin);
  }
  const tenantId = typeof input.tenant_id === "string" ? input.tenant_id : "";
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuid.test(tenantId)) return response({ error: "A valid workspace is required." }, 400, origin);

  let target: URL;
  try { target = new URL(typeof input.target_url === "string" ? input.target_url : ""); }
  catch { return response({ error: "A valid public HTTPS URL is required." }, 400, origin); }
  if (target.protocol !== "https:" || target.username || target.password || (target.port && target.port !== "443") ||
      !target.hostname || target.hostname === "localhost" || target.hostname.endsWith(".localhost") ||
      target.hostname.endsWith(".local") || target.hostname.endsWith(".internal")) {
    return response({ error: "Only public HTTPS URLs are accepted." }, 400, origin);
  }
  const maxChars = input.max_text_chars === undefined ? 8000 : Number(input.max_text_chars);
  if (!Number.isInteger(maxChars) || maxChars < 1000 || maxChars > 12000) {
    return response({ error: "max_text_chars must be an integer from 1000 to 12000." }, 400, origin);
  }

  const { data: membership, error: membershipError } = await caller.from("memberships")
    .select("tenant_id").eq("tenant_id", tenantId).eq("user_id", authData.user.id).maybeSingle();
  if (membershipError || !membership) return response({ error: "Workspace membership is required." }, 403, origin);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: slot, error: slotError } = await admin.rpc("evo_reserve_public_dispatch_slot", { p_user_id: authData.user.id });
  if (slotError) return response({ error: "Dispatch rate limit could not be checked. No job was started." }, 503, origin);
  if (slot !== true) return response({ error: "Dispatch cooldown active. Allow 30 minutes between jobs." }, 429, origin);

  try {
    const appJwt = await createAppJwt(appId, privateKey);
    const installationResponse = await githubRequest(
      "https://api.github.com/repos/" + REPOSITORY + "/installation",
      appJwt,
    );
    if (!installationResponse.ok) throw new Error("Could not resolve the repository App installation.");
    const installation = await installationResponse.json();
    if (!Number.isInteger(installation.id)) throw new Error("GitHub App installation response was invalid.");

    const tokenResponse = await githubRequest(
      "https://api.github.com/app/installations/" + installation.id + "/access_tokens",
      appJwt,
      {
        method: "POST",
        body: JSON.stringify({
          repository_names: ["astrion-core"],
          permissions: { actions: "write" },
        }),
      },
    );
    if (!tokenResponse.ok) throw new Error("Could not obtain a narrowly scoped Actions token.");
    const tokenData = await tokenResponse.json();
    if (typeof tokenData.token !== "string") throw new Error("GitHub installation token was missing.");

    const dispatchResponse = await githubRequest(
      "https://api.github.com/repos/" + REPOSITORY + "/actions/workflows/" + WORKFLOW + "/dispatches",
      tokenData.token,
      {
        method: "POST",
        body: JSON.stringify({
          ref: "main",
          inputs: { target_url: target.href, max_text_chars: String(maxChars) },
        }),
      },
    );
    if (dispatchResponse.status !== 204) throw new Error("GitHub did not accept the workflow dispatch.");
    return response({
      accepted: true,
      mode: "stateless_read_only_public_web",
      workflow: WORKFLOW,
      workflow_runs_url: "https://github.com/" + REPOSITORY + "/actions/workflows/" + WORKFLOW,
      message: "GitHub accepted the one-shot public-page inspection. The browser session will not persist after the run.",
      no_login_or_external_actions: true,
    }, 202, origin);
  } catch (error) {
    console.error("E.V.O. public dispatch failed", { message: error instanceof Error ? error.message : "unknown" });
    return response({ error: "GitHub dispatch failed. No browser task was confirmed as started." }, 502, origin);
  }
});
