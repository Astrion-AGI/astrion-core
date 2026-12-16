import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { isValidTenantId, validateEnquiryInput, validateEnquiryUpdate } from "./_shared/validation.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY");
if (!supabaseUrl || !anonKey) throw new Error("Supabase function environment is incomplete.");

const allowedOrigins = new Set([
  "https://astrion-agi.github.io",
  ...(Deno.env.get("ASTRION_ALLOWED_ORIGINS") ?? "").split(",").map((value) => value.trim()).filter(Boolean),
]);

function corsHeaders(origin: string | null): HeadersInit {
  const headers: Record<string, string> = {
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  };
  if (origin && allowedOrigins.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function json(body: unknown, status = 200, origin: string | null = null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  if (origin && !allowedOrigins.has(origin)) return json({ error: "Origin not allowed." }, 403, null);
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });

  const url = new URL(request.url);
  if (url.pathname.endsWith("/health") && request.method === "GET") {
    return json({ status: "ok", service: "astrion-api", mode: "development-scaffold" }, 200, origin);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Authentication required." }, 401, origin);
  const accessToken = authorization.slice("Bearer ".length).trim();
  if (!accessToken) return json({ error: "Authentication required." }, 401, origin);

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
  if (authError || !authData.user) return json({ error: "Invalid or expired session." }, 401, origin);

  if (url.pathname.endsWith("/enquiries") && request.method === "GET") {
    const tenantId = url.searchParams.get("tenant_id");
    if (!isValidTenantId(tenantId)) return json({ error: "A valid tenant_id is required." }, 400, origin);
    const { data, error } = await supabase.from("enquiries")
      .select("id,tenant_id,customer_label,request_text,language,status,follow_up_at,created_at,updated_at")
      .eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(100);
    if (error) return json({ error: "Could not load enquiries." }, 403, origin);
    return json({ data }, 200, origin);
  }

  if (url.pathname.endsWith("/enquiries") && request.method === "POST") {
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > 12000) return json({ error: "Request body too large." }, 413, origin);
    let body: unknown;
    try {
      const rawBody = await request.text();
      if (new TextEncoder().encode(rawBody).byteLength > 12000) {
        return json({ error: "Request body too large." }, 413, origin);
      }
      body = JSON.parse(rawBody);
    } catch { return json({ error: "Invalid JSON body." }, 400, origin); }
    const input = validateEnquiryInput(body);
    if (!input) return json({ error: "Invalid enquiry fields." }, 400, origin);
    const { data, error } = await supabase.from("enquiries").insert({
      ...input, created_by: authData.user.id,
    }).select("id,tenant_id,customer_label,request_text,language,status,follow_up_at,created_at,updated_at").single();
    if (error) return json({ error: "Could not create enquiry. Check tenant membership and input." }, 403, origin);
    return json({ data }, 201, origin);
  }


  const enquiryMatch = url.pathname.match(/\/enquiries\/([0-9a-f-]{36})$/i);
  if (enquiryMatch && request.method === "PATCH") {
    const enquiryId = enquiryMatch[1];
    if (!isValidTenantId(enquiryId)) return json({ error: "Invalid enquiry id." }, 400, origin);
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > 4000) return json({ error: "Request body too large." }, 413, origin);
    let body: unknown;
    try {
      const rawBody = await request.text();
      if (new TextEncoder().encode(rawBody).byteLength > 4000) {
        return json({ error: "Request body too large." }, 413, origin);
      }
      body = JSON.parse(rawBody);
    } catch { return json({ error: "Invalid JSON body." }, 400, origin); }
    const update = validateEnquiryUpdate(body);
    if (!update) return json({ error: "Invalid enquiry update." }, 400, origin);
    const { data, error } = await supabase.from("enquiries")
      .update({ ...update, updated_at: new Date().toISOString() })
      .eq("id", enquiryId)
      .select("id,tenant_id,customer_label,request_text,language,status,follow_up_at,created_at,updated_at")
      .maybeSingle();
    if (error) return json({ error: "Could not update enquiry." }, 403, origin);
    if (!data) return json({ error: "Enquiry not found or not accessible." }, 404, origin);
    return json({ data }, 200, origin);
  }

  return json({ error: "Route not found." }, 404, origin);
});
