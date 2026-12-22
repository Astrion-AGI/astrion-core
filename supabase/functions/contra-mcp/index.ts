import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { decryptSecret, encryptSecret, isAllowedContraReadTool, isHttpsContraUrl, parseSseJsonRpc, validateContraOAuthConfig } from "./_shared/contra.mjs";

const env = (name: string): string => Deno.env.get(name) ?? "";
const supabaseUrl = env("SUPABASE_URL");
const anonKey = env("SUPABASE_PUBLISHABLE_KEY") || env("SUPABASE_ANON_KEY");
const corsOrigins = new Set(["https://astrion-agi.github.io", ...(env("ASTRION_ALLOWED_ORIGINS").split(",").map(x=>x.trim()).filter(Boolean))]);
const json = (body: unknown, status = 200, origin: string | null = null): Response => {
  const headers: Record<string,string> = {"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"};
  if(origin&&corsOrigins.has(origin))headers["Access-Control-Allow-Origin"]=origin;
  return new Response(JSON.stringify(body),{status,headers});
};
const randomBytes = (size: number): Uint8Array => crypto.getRandomValues(new Uint8Array(size));
const b64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
const sha256 = async (value: string): Promise<Uint8Array> => new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)));
const config = () => validateContraOAuthConfig({
  SUPABASE_URL:supabaseUrl,SUPABASE_SERVICE_ROLE_KEY:env("SUPABASE_SERVICE_ROLE_KEY"),ASTRION_INTEGRATION_ENCRYPTION_KEY:env("ASTRION_INTEGRATION_ENCRYPTION_KEY"),
  CONTRA_MCP_URL:env("CONTRA_MCP_URL"),CONTRA_OAUTH_AUTHORIZE_URL:env("CONTRA_OAUTH_AUTHORIZE_URL"),CONTRA_OAUTH_TOKEN_URL:env("CONTRA_OAUTH_TOKEN_URL"),
  CONTRA_OAUTH_CLIENT_ID:env("CONTRA_OAUTH_CLIENT_ID"),CONTRA_OAUTH_REDIRECT_URI:env("CONTRA_OAUTH_REDIRECT_URI"),CONTRA_OAUTH_SCOPES:env("CONTRA_OAUTH_SCOPES"),CONTRA_OAUTH_SCOPES_APPROVED_READ_ONLY:env("CONTRA_OAUTH_SCOPES_APPROVED_READ_ONLY")
});
const admin = () => createClient(supabaseUrl,env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const userClient = (authorization: string) => createClient(supabaseUrl,anonKey,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
async function authenticate(request: Request) {
  const header=request.headers.get("Authorization");
  if(!header?.startsWith("Bearer ")||!anonKey)throw new Error("AUTH_REQUIRED");
  const token=header.slice(7).trim();if(!token)throw new Error("AUTH_REQUIRED");
  const client=userClient(header),{data,error}=await client.auth.getUser(token);
  if(error||!data.user)throw new Error("AUTH_INVALID");
  return {client,user:data.user};
}
async function membership(client: any, userId: string, tenantId: string): Promise<boolean> {
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId||""))return false;
  const {data,error}=await client.from("memberships").select("tenant_id").eq("tenant_id",tenantId).eq("user_id",userId).maybeSingle();
  return !error&&Boolean(data);
}
function readyOrError() {
  const result=config();
  if(!result.ready)throw new Error("CONTRA_INTEGRATION_NOT_CONFIGURED:"+[...result.missing,...result.invalid].join(","));
}
function validateRedirect() {
  const url=env("EVO_CONTRA_RETURN_URL")||"https://astrion-agi.github.io/astrion-core/evo/revenue.html";
  const parsed=new URL(url);
  if(parsed.origin!=="https://astrion-agi.github.io"||parsed.pathname!=="/astrion-core/evo/revenue.html")throw new Error("Invalid E.V.O. return URL.");
  return url;
}
async function tokenRequest(body: Record<string,string>): Promise<Record<string,unknown>> {
  const endpoint=env("CONTRA_OAUTH_TOKEN_URL");
  if(!isHttpsContraUrl(endpoint))throw new Error("Invalid Contra token endpoint.");
  const headers: Record<string,string>={"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json"};
  const secret=env("CONTRA_OAUTH_CLIENT_SECRET"),clientId=env("CONTRA_OAUTH_CLIENT_ID");
  if(secret)headers.Authorization="Basic "+btoa(clientId+":"+secret);
  else body.client_id=clientId;
  const response=await fetch(endpoint,{method:"POST",headers,body:new URLSearchParams(body),redirect:"error"});
  const raw=await response.text();if(raw.length>20000)throw new Error("Contra token response exceeded its size limit.");
  let payload: Record<string,unknown>={};try{payload=raw?JSON.parse(raw) as Record<string,unknown>:{};}catch{throw new Error("Contra returned an invalid token response.");}
  if(!response.ok||typeof payload.access_token!=="string")throw new Error("Contra authorization exchange failed ("+response.status+").");
  return payload;
}
async function readMcpResponse(response: Response, id: number | undefined): Promise<any> {
  const raw=await response.text();if(raw.length>100000)throw new Error("Contra MCP response exceeded its size limit.");
  if(!response.ok)throw new Error("Contra MCP request failed ("+response.status+").");
  if(!raw)return null;
  const type=response.headers.get("content-type")||"";
  let parsed;
  if(type.includes("text/event-stream"))parsed=parseSseJsonRpc(raw,id);
  else {try{parsed=JSON.parse(raw);}catch{throw new Error("Contra MCP returned an invalid response.");}}
  if(parsed?.error)throw new Error("Contra MCP returned a protocol error.");
  return parsed?.result??null;
}
async function mcpPost(url: string, token: string, sessionId: string | null, payload: Record<string,unknown>, id: number | undefined): Promise<{result:any;sessionId:string|null}> {
  const headers: Record<string,string>={"Authorization":"Bearer "+token,"Content-Type":"application/json","Accept":"application/json, text/event-stream","MCP-Protocol-Version":"2025-06-18"};
  if(sessionId)headers["MCP-Session-Id"]=sessionId;
  const response=await fetch(url,{method:"POST",headers,body:JSON.stringify(payload),redirect:"error"});
  const nextSession=response.headers.get("mcp-session-id")||sessionId;
  const result=await readMcpResponse(response,id);
  return {result,sessionId:nextSession};
}
async function callContraReadTool(token: string, name: string, args: Record<string,unknown>): Promise<any> {
  const endpoint=env("CONTRA_MCP_URL");
  if(!isHttpsContraUrl(endpoint)||!isAllowedContraReadTool(name))throw new Error("Contra tool is not permitted.");
  let sessionId: string | null = null;
  const init=await mcpPost(endpoint,token,null,{jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18",capabilities:{},clientInfo:{name:"astrion-evo",version:"0.1.0"}}},1);
  sessionId=init.sessionId;
  await mcpPost(endpoint,token,sessionId,{jsonrpc:"2.0",method:"notifications/initialized"},undefined);
  const listed=await mcpPost(endpoint,token,sessionId,{jsonrpc:"2.0",id:2,method:"tools/list",params:{}},2);
  const tools=Array.isArray(listed.result?.tools)?listed.result.tools:[];
  const tool=tools.find((item: any)=>item.name===name);
  if(!tool||tool.annotations?.destructiveHint===true||tool.annotations?.readOnlyHint===false)throw new Error("Contra did not advertise the requested tool as safe for this read-only connection.");
  const called=await mcpPost(endpoint,token,sessionId,{jsonrpc:"2.0",id:3,method:"tools/call",params:{name,arguments:args}},3);
  return called.result;
}
async function loadConnection(db: any, tenantId: string, userId: string): Promise<any> {
  const {data,error}=await db.from("evo_provider_connections").select("*").eq("tenant_id",tenantId).eq("user_id",userId).eq("provider","contra").is("revoked_at",null).maybeSingle();
  if(error)throw new Error("Could not load the Contra connection.");
  return data;
}
async function getAccessToken(db: any, connection: any): Promise<string> {
  const key=env("ASTRION_INTEGRATION_ENCRYPTION_KEY");
  let access=await decryptSecret(connection.access_token_ciphertext,connection.access_token_iv,key);
  if(!connection.token_expires_at||Date.parse(connection.token_expires_at)>Date.now()+60000)return access;
  if(!connection.refresh_token_ciphertext||!connection.refresh_token_iv)throw new Error("Contra connection expired. Reconnect the account.");
  const refresh=await decryptSecret(connection.refresh_token_ciphertext,connection.refresh_token_iv,key);
  const next=await tokenRequest({grant_type:"refresh_token",refresh_token:refresh});
  const encryptedAccess=await encryptSecret(String(next.access_token),key);
  const encryptedRefresh=typeof next.refresh_token==="string"?await encryptSecret(next.refresh_token,key):null;
  const expires=Number(next.expires_in);
  const update: Record<string,unknown> = {access_token_ciphertext:encryptedAccess.ciphertext,access_token_iv:encryptedAccess.iv,token_expires_at:Number.isFinite(expires)&&expires>0?new Date(Date.now()+expires*1000).toISOString():null,updated_at:new Date().toISOString()};
  if(encryptedRefresh){update.refresh_token_ciphertext=encryptedRefresh.ciphertext;update.refresh_token_iv=encryptedRefresh.iv;}
  const {error}=await db.from("evo_provider_connections").update(update).eq("tenant_id",connection.tenant_id).eq("user_id",connection.user_id).eq("provider","contra");
  if(error)throw new Error("Could not safely update the Contra connection.");
  access=String(next.access_token);return access;
}
Deno.serve(async(request: Request)=>{
  const origin=request.headers.get("origin");
  if(origin&&!corsOrigins.has(origin))return json({error:"Origin not allowed."},403,null);
  if(request.method==="OPTIONS")return new Response("ok",{headers:{"Access-Control-Allow-Origin":origin||"null","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin"}});
  const url=new URL(request.url),path=url.pathname;
  if(path.endsWith("/callback")&&request.method==="GET"){
    try{
      readyOrError();
      const code=url.searchParams.get("code"),state=url.searchParams.get("state");
      if(url.searchParams.has("error")||!code||!state)throw new Error("Contra authorization was cancelled or incomplete.");
      const db: any=admin(),stateHash=b64url(await sha256(state));
      const {data:pending,error}=await db.from("evo_oauth_transactions").select("*").eq("provider","contra").eq("state_hash",stateHash).is("consumed_at",null).gt("expires_at",new Date().toISOString()).maybeSingle();
      if(error||!pending)throw new Error("Authorization request expired or was already used.");
      const {data:consumed,error:consumeError}=await db.from("evo_oauth_transactions").update({consumed_at:new Date().toISOString()}).eq("id",pending.id).is("consumed_at",null).select("*").maybeSingle();
      if(consumeError||!consumed)throw new Error("Authorization request has already been consumed.");
      if(pending.redirect_uri!==env("CONTRA_OAUTH_REDIRECT_URI"))throw new Error("OAuth redirect URI changed after authorization started.");
      const {data:stillMember,error:membershipCheckError}=await db.from("memberships").select("tenant_id").eq("tenant_id",pending.tenant_id).eq("user_id",pending.user_id).maybeSingle();
      if(membershipCheckError||!stillMember)throw new Error("Workspace membership ended before OAuth completed.");
      const verifier=await decryptSecret(pending.code_verifier_ciphertext,pending.code_verifier_iv,env("ASTRION_INTEGRATION_ENCRYPTION_KEY"));
      const tokens=await tokenRequest({grant_type:"authorization_code",code,redirect_uri:env("CONTRA_OAUTH_REDIRECT_URI"),code_verifier:verifier});
      const access=await encryptSecret(String(tokens.access_token),env("ASTRION_INTEGRATION_ENCRYPTION_KEY"));
      const refresh=typeof tokens.refresh_token==="string"?await encryptSecret(tokens.refresh_token,env("ASTRION_INTEGRATION_ENCRYPTION_KEY")):null;
      const expires=Number(tokens.expires_in),requestedScopes=env("CONTRA_OAUTH_SCOPES").split(/\s+/).filter(Boolean),scopes=typeof tokens.scope==="string"?tokens.scope.split(/\s+/).filter(Boolean):requestedScopes;
      if(scopes.some(scope=>!requestedScopes.includes(scope)))throw new Error("Contra granted scopes outside the reviewed read-only request.");
      const {error:saveError}=await db.from("evo_provider_connections").upsert({
        tenant_id:pending.tenant_id,user_id:pending.user_id,provider:"contra",
        access_token_ciphertext:access.ciphertext,access_token_iv:access.iv,
        refresh_token_ciphertext:refresh?.ciphertext??null,refresh_token_iv:refresh?.iv??null,
        token_expires_at:Number.isFinite(expires)&&expires>0?new Date(Date.now()+expires*1000).toISOString():null,
        granted_scopes:scopes,connected_at:new Date().toISOString(),updated_at:new Date().toISOString(),revoked_at:null
      },{onConflict:"tenant_id,user_id,provider"});
      if(saveError)throw new Error("Could not securely store the Contra connection.");
      return Response.redirect(validateRedirect()+"?contra=connected",303);
    }catch(error){
      console.error("Contra OAuth callback failed",{message:String(error).slice(0,180)});
      return Response.redirect(validateRedirect()+"?contra=error",303);
    }
  }
  let identity: Awaited<ReturnType<typeof authenticate>>;
  try{identity=await authenticate(request);}catch(error){return json({error:String(error)==="Error: AUTH_REQUIRED"?"Authentication required.":"Invalid or expired session."},401,origin);}
  let body: Record<string,unknown> = {};
  if(request.method==="POST"){
    try{
      const parsed: unknown = await request.json();
      if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return json({error:"Invalid JSON body."},400,origin);
      body=parsed as Record<string,unknown>;
    }catch{return json({error:"Invalid JSON body."},400,origin);}
  }
  const tenantId=typeof body.tenant_id==="string"?body.tenant_id:url.searchParams.get("tenant_id")||"";
  if(!await membership(identity.client,identity.user.id,tenantId))return json({error:"Workspace membership is required."},403,origin);
  if(path.endsWith("/status")&&request.method==="GET"){
    const cfg=config();
    if(!env("SUPABASE_SERVICE_ROLE_KEY"))return json({connected:false,configured:false,setup_required:[...cfg.missing,...cfg.invalid]},200,origin);
    const db: any=admin();
    const {data,error}=await db.from("evo_provider_connections").select("provider,granted_scopes,connected_at,token_expires_at,revoked_at").eq("tenant_id",tenantId).eq("user_id",identity.user.id).eq("provider","contra").is("revoked_at",null).maybeSingle();
    if(error)return json({error:"Could not read connection status."},503,origin);
    return json({connected:Boolean(data),configured:cfg.ready,setup_required:cfg.ready?[]:[...cfg.missing,...cfg.invalid],connection:data?{connected_at:data.connected_at,token_expires_at:data.token_expires_at,granted_scopes:data.granted_scopes}:null},200,origin);
  }
  const db=admin();
  if(path.endsWith("/authorize")&&request.method==="POST"){
    const cfg=config();if(!cfg.ready)return json({error:"Contra OAuth is not configured. Provider-issued client details and server secrets are required before authorization can begin.",setup_required:[...cfg.missing,...cfg.invalid]},503,origin);
    const state=b64url(randomBytes(32)),verifier=b64url(randomBytes(32)),challenge=b64url(await sha256(verifier));
    const encryptedVerifier=await encryptSecret(verifier,env("ASTRION_INTEGRATION_ENCRYPTION_KEY"));
    const dbAdmin: any=admin();
    const {error}=await dbAdmin.from("evo_oauth_transactions").insert({provider:"contra",state_hash:b64url(await sha256(state)),user_id:identity.user.id,tenant_id:tenantId,code_verifier_ciphertext:encryptedVerifier.ciphertext,code_verifier_iv:encryptedVerifier.iv,redirect_uri:env("CONTRA_OAUTH_REDIRECT_URI"),expires_at:new Date(Date.now()+10*60*1000).toISOString()});
    if(error)return json({error:"Could not create a secure authorization transaction."},503,origin);
    const authorize=new URL(env("CONTRA_OAUTH_AUTHORIZE_URL"));
    authorize.searchParams.set("response_type","code");authorize.searchParams.set("client_id",env("CONTRA_OAUTH_CLIENT_ID"));
    authorize.searchParams.set("redirect_uri",env("CONTRA_OAUTH_REDIRECT_URI"));authorize.searchParams.set("state",state);
    authorize.searchParams.set("code_challenge",challenge);authorize.searchParams.set("code_challenge_method","S256");
    authorize.searchParams.set("resource",env("CONTRA_MCP_URL"));authorize.searchParams.set("scope",env("CONTRA_OAUTH_SCOPES"));
    return json({authorize_url:authorize.toString(),expires_in:600},200,origin);
  }
  if(path.endsWith("/disconnect")&&request.method==="POST"){
    const {error}=await db.from("evo_provider_connections").update({revoked_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("tenant_id",tenantId).eq("user_id",identity.user.id).eq("provider","contra").is("revoked_at",null);
    if(error)return json({error:"Could not disconnect Contra."},503,origin);
    return json({disconnected:true,provider:"contra"},200,origin);
  }
  if(path.endsWith("/read")&&request.method==="POST"){
    readyOrError();
    const tool=body.tool==="list_job_feed"?"list_job_feed":body.tool==="whoami"?"whoami":"";
    if(!tool||!isAllowedContraReadTool(tool))return json({error:"Only approved read-only Contra tools are available."},400,origin);
    const connection=await loadConnection(db,tenantId,identity.user.id);if(!connection)return json({error:"Contra is not connected to this E.V.O. workspace."},409,origin);
    try{
      const token=await getAccessToken(db,connection);
      let args: Record<string,unknown> = {};
      if(tool==="list_job_feed"){
        const requestedPreset=typeof body.preset==="string"?body.preset:"";
        const preset=["FOR_YOU","ALL","APPLIED","BOOKMARKED"].includes(requestedPreset)?requestedPreset:"FOR_YOU";
        const first=typeof body.first==="number"&&Number.isInteger(body.first)?Math.max(1,Math.min(25,body.first)):20;
        const search=typeof body.search==="string"?body.search.trim().slice(0,200):"";
        args={preset,first,...(search?{search}:{})};
      }
      const result=await callContraReadTool(token,tool,args);
      return json({provider:"contra",tool,result,read_only:true,external_actions_performed:false},200,origin);
    }catch(error){
      console.error("Contra read request failed",{tool,message:String(error).slice(0,160)});
      return json({error:"Contra read request failed. Reconnect the account if authorization has expired."},502,origin);
    }
  }
  return json({error:"Unknown Contra integration route."},404,origin);
});
