import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { isDispatchExplicitlyEnabled, parseDispatchInput, readBoundedBody } from "./security.ts";
import { createAppJwt } from "./github-app-jwt.ts";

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

  // Safe by default: activation requires an explicit server-side feature flag.
  if (!isDispatchExplicitlyEnabled(Deno.env.get("ASTRION_PUBLIC_DISPATCH_ENABLED"))) {
    return response({ error: "Public research dispatch is disabled pending security and policy approval." }, 503, origin);
  }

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

  if ((request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() !== "application/json") {
    return response({ error: "Content-Type must be application/json." }, 415, origin);
  }
  let input: ReturnType<typeof parseDispatchInput>;
  try {
    const rawBody = await readBoundedBody(request, 3000);
    let parsed: unknown;
    try { parsed = JSON.parse(rawBody); }
    catch { return response({ error: "Invalid JSON body." }, 400, origin); }
    input = parseDispatchInput(parsed);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid request.";
    return response({ error: message }, message.includes("too large") ? 413 : 400, origin);
  }
  const { tenantId, targetUrl: target, maxTextChars: maxChars } = input;

  const { data: membership, error: membershipError } = await caller.from("memberships")
    .select("tenant_id").eq("tenant_id", tenantId).eq("user_id", authData.user.id).maybeSingle();
  if (membershipError || !membership) return response({ error: "Workspace membership is required." }, 403, origin);

  // Reserve the cooldown before any GitHub App JWT, installation lookup, or token API call.
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: slot, error: slotError } = await admin.rpc("evo_reserve_public_dispatch_slot", {
    p_user_id: authData.user.id,
  });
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
