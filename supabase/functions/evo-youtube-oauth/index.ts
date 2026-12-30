import { createClient } from "npm:@supabase/supabase-js@2";
import { decryptTokenRecord, encryptTokenRecord, isTokenKeyringReady, parseTokenKeyring } from "./token-crypto.mjs";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CLIENT_ID = Deno.env.get("ASTRION_YOUTUBE_OAUTH_CLIENT_ID") || "";
const CLIENT_SECRET = Deno.env.get("ASTRION_YOUTUBE_OAUTH_CLIENT_SECRET") || "";
const TOKEN_KEYRING_JSON = Deno.env.get("ASTRION_YOUTUBE_TOKEN_ENCRYPTION_KEYS") || "{}";
const ACTIVE_TOKEN_KEY_ID = Deno.env.get("ASTRION_YOUTUBE_TOKEN_ENCRYPTION_KEY_ID") || "";
const REDIRECT = Deno.env.get("ASTRION_YOUTUBE_OAUTH_REDIRECT_URI") || "";

const SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const allowedOrigins = new Set(["https://astrion-agi.github.io", ...(Deno.env.get("ASTRION_ALLOWED_ORIGINS") || "").split(",").map(x => x.trim()).filter(Boolean)]);
const admin = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

function headers(origin: string | null): Record<string,string> {
  const h: Record<string,string> = { "content-type":"application/json; charset=utf-8", "cache-control":"no-store", "vary":"Origin", "access-control-allow-headers":"authorization, apikey, content-type, x-client-info", "access-control-allow-methods":"GET, POST, OPTIONS" };
  if (origin && allowedOrigins.has(origin)) h["access-control-allow-origin"] = origin;
  return h;
}
function reply(data: unknown, status=200, origin: string|null=null) { return new Response(JSON.stringify(data), { status, headers: headers(origin) }); }
function html(message: string, status=200) {
  const safe = message.replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]!));
  return new Response("<!doctype html><meta name=viewport content='width=device-width'><title>ASTRION YouTube</title><body style='font:16px system-ui;background:#091421;color:#eaf4fb;padding:32px'><h2>ASTRION E.V.O.</h2><p>"+safe+"</p><p>You may close this page and return to E.V.O.</p></body>", { status, headers: { "content-type":"text/html; charset=utf-8", "cache-control":"no-store" } });
}
async function sha(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2,"0")).join("");
}
function tokenKeyring() { return parseTokenKeyring(TOKEN_KEYRING_JSON); }
function b64(bytes: Uint8Array) { let value = ""; for (const byte of bytes) value += String.fromCharCode(byte); return btoa(value); }
async function encrypt(value: unknown, userId: string) {
  return await encryptTokenRecord(value, { keyring: tokenKeyring(), activeKeyId: ACTIVE_TOKEN_KEY_ID, contextId: userId } as any);
}
async function decrypt(value: string, userId: string) {
  return await decryptTokenRecord(value, { keyring: tokenKeyring(), legacySecret: CLIENT_SECRET, contextId: userId } as any);
}
function configured() {
  if (!CLIENT_ID || !CLIENT_SECRET || !REDIRECT || !isTokenKeyringReady(tokenKeyring(), ACTIVE_TOKEN_KEY_ID)) return false;
  try { const u=new URL(REDIRECT); return u.protocol==="https:" && u.pathname.endsWith("/callback"); } catch { return false; }
}
async function userFor(req: Request) {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const client = createClient(SUPABASE_URL, ANON, { global:{ headers:{ Authorization:auth } }, auth:{ persistSession:false, autoRefreshToken:false } });
  const { data, error } = await client.auth.getUser(auth.slice(7));
  return error ? null : data.user;
}
async function getTokens(userId: string) {
  const { data, error } = await admin.from("astrion_youtube_connections").select("encrypted_tokens,channel,scope").eq("user_id",userId).maybeSingle();
  if (error) throw new Error("Could not read the saved YouTube connection.");
  if (!data) return null;
  const record = await decrypt(data.encrypted_tokens, userId);
  if ((record.format === "legacy" || record.keyId !== ACTIVE_TOKEN_KEY_ID) && isTokenKeyringReady(tokenKeyring(), ACTIVE_TOKEN_KEY_ID)) {
    const upgraded = await encrypt(record.value, userId);
    await admin.from("astrion_youtube_connections").update({ encrypted_tokens: upgraded, updated_at: new Date().toISOString() })
      .eq("user_id", userId).eq("encrypted_tokens", data.encrypted_tokens);
  }
  return { tokens: record.value, channel: data.channel, scope: data.scope };
}
async function saveTokens(userId: string, tokens: Record<string,unknown>, channel: unknown) {
  const { error } = await admin.from("astrion_youtube_connections").upsert({ user_id:userId, encrypted_tokens:await encrypt(tokens,userId), channel, scope:SCOPE, updated_at:new Date().toISOString() }, { onConflict:"user_id" });
  if (error) throw new Error("Could not securely save the YouTube connection.");
}
async function channelFor(accessToken: string) {
  const r = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&mine=true", { headers:{ authorization:"Bearer "+accessToken }, signal:AbortSignal.timeout(12000) });
  const d = await r.json().catch(()=>({}));
  if (!r.ok) throw new Error("Google channel lookup failed. Check YouTube Data API v3 and granted permissions.");
  const c=d.items?.[0];
  if (!c) return { found:false, message:"No YouTube channel is available for this Google account." };
  return { found:true, channel:{ id:c.id, title:c.snippet?.title||"", description:String(c.snippet?.description||"").slice(0,1000), customUrl:c.snippet?.customUrl||null, country:c.snippet?.country||null, statistics:{ views:c.statistics?.viewCount||null, subscribers:c.statistics?.subscriberCount||null, videos:c.statistics?.videoCount||null } } };
}
Deno.serve(async (req: Request) => {
  const origin=req.headers.get("origin");
  if (origin && !allowedOrigins.has(origin)) return reply({error:"Origin not allowed."},403,null);
  if (req.method==="OPTIONS") return new Response("ok",{headers:headers(origin)});
  const u=new URL(req.url);
  const callback=u.pathname.endsWith("/callback");
  if (callback && req.method==="GET") {
    if (!configured()) return html("OAuth callback is deployed, but its Google client and encryption secrets are not configured yet.",503);
    const state=u.searchParams.get("state")||"";
    if (!state || state.length>256) return html("Invalid authorization state.",400);
    const stateHash=await sha(state);
    const { data: pending, error: readError } = await admin.from("astrion_youtube_oauth_states").select("user_id,expires_at,consumed_at").eq("state_hash",stateHash).maybeSingle();
    if (readError || !pending || pending.consumed_at || new Date(pending.expires_at).getTime()<Date.now()) return html("Authorization state is invalid, expired, or already used.",400);
    const { data: consumed, error: consumeError } = await admin.from("astrion_youtube_oauth_states").update({consumed_at:new Date().toISOString()}).eq("state_hash",stateHash).is("consumed_at",null).select("user_id").maybeSingle();
    if (consumeError || !consumed) return html("Authorization state has already been used.",400);
    const denied=u.searchParams.get("error");
    if (denied) return html("Google authorization was not granted. You can return to E.V.O. and try again.",400);
    const code=u.searchParams.get("code")||"";
    if (!code || code.length>4096) return html("Google did not return a valid authorization code.",400);
    const tokenResponse=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,client_id:CLIENT_ID,client_secret:CLIENT_SECRET,redirect_uri:REDIRECT,grant_type:"authorization_code"}),signal:AbortSignal.timeout(12000)});
    const tokenData=await tokenResponse.json().catch(()=>({}));
    if (!tokenResponse.ok || typeof tokenData.access_token!=="string") return html("Google token exchange failed. Check the OAuth client and exact redirect URI.",502);
    const scopes=String(tokenData.scope||"").split(/\s+/);
    if (!scopes.includes(SCOPE)) return html("Google did not grant the required YouTube read-only permission.",403);
    let oldRefresh=null;
    const old=await getTokens(pending.user_id).catch(()=>null);
    if (typeof tokenData.refresh_token!=="string") oldRefresh=old?.tokens?.refresh_token||null;
    const refreshToken=typeof tokenData.refresh_token==="string"?tokenData.refresh_token:oldRefresh;
    if (!refreshToken) return html("Google did not return a refresh token. Remove the existing app grant in Google Account permissions, then reconnect.",400);
    const tokens={access_token:tokenData.access_token,refresh_token:refreshToken,expires_at:Date.now()+Math.max(60,Number(tokenData.expires_in)||3600)*1000};
    const channel=await channelFor(String(tokens.access_token));
    await saveTokens(pending.user_id,tokens,channel);
    return html("YouTube is connected to ASTRION E.V.O. with read-only access.");
  }
  const path=u.pathname;
  if (path.endsWith("/health") && req.method==="GET") return reply({status:"ok",service:"astrion-evo-youtube-oauth",configured:configured(),storage:"encrypted-database"},200,origin);
  const user=await userFor(req);
  if (!user) return reply({error:"A valid signed-in ASTRION session is required."},401,origin);
  if (path.endsWith("/start") && req.method==="POST") {
    if (!configured()) return reply({error:"OAuth is not configured. Add the three E.V.O. YouTube OAuth settings in Supabase Edge Function Secrets."},503,origin);
    const state=b64(crypto.getRandomValues(new Uint8Array(32))).replace(/=+$/,"").replace(/\+/g,"-").replace(/\//g,"_");
    await admin.from("astrion_youtube_oauth_states").delete().lt("expires_at",new Date().toISOString());
    const { error }=await admin.from("astrion_youtube_oauth_states").insert({state_hash:await sha(state),user_id:user.id,expires_at:new Date(Date.now()+10*60*1000).toISOString()});
    if (error) return reply({error:"Could not create a secure one-time authorization state."},500,origin);
    const authUrl=new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.search=new URLSearchParams({client_id:CLIENT_ID,redirect_uri:REDIRECT,response_type:"code",scope:SCOPE,access_type:"offline",prompt:"consent",include_granted_scopes:"false",state}).toString();
    return reply({authorization_url:authUrl.toString(),expires_in_seconds:600,scope:SCOPE},200,origin);
  }
  if (path.endsWith("/status") && req.method==="GET") {
    const saved=await getTokens(user.id);
    return reply({configured:configured(),connected:Boolean(saved),scope:saved?.scope||null,storage:"encrypted-database"},200,origin);
  }
  if (path.endsWith("/channel") && req.method==="GET") {
    const saved=await getTokens(user.id);
    if (!saved) return reply({error:"YouTube is not connected."},404,origin);
    let tokens=saved.tokens;
    if (Number(tokens.expires_at||0)<Date.now()+60000) {
      const refreshed=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:CLIENT_ID,client_secret:CLIENT_SECRET,refresh_token:String(tokens.refresh_token),grant_type:"refresh_token"}),signal:AbortSignal.timeout(12000)});
      const rd=await refreshed.json().catch(()=>({}));
      if (!refreshed.ok || typeof rd.access_token!=="string") return reply({error:"Google token refresh failed. Reconnect YouTube."},502,origin);
      tokens={...tokens,access_token:rd.access_token,expires_at:Date.now()+Math.max(60,Number(rd.expires_in)||3600)*1000};
      await saveTokens(user.id,tokens,saved.channel);
    }
    const channel=await channelFor(String(tokens.access_token));
    await saveTokens(user.id,tokens,channel);
    return reply(channel,200,origin);
  }
  if (path.endsWith("/disconnect") && req.method==="POST") {
    const saved=await getTokens(user.id);
    await admin.from("astrion_youtube_connections").delete().eq("user_id",user.id);
    if (saved?.tokens?.refresh_token) await fetch("https://oauth2.googleapis.com/revoke",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({token:String(saved.tokens.refresh_token)}),signal:AbortSignal.timeout(8000)}).catch(()=>{});
    return reply({connected:false},200,origin);
  }
  return reply({error:"Not found."},404,origin);
});