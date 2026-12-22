const CONTRA_READ_TOOLS = new Set(["whoami", "list_job_feed"]);
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function isHttpsContraUrl(value) {
  try { const u=new URL(value); return u.protocol==="https:"&&(u.hostname==="contra.com"||u.hostname.endsWith(".contra.com"))&&!u.username&&!u.password&&!u.hash; } catch { return false; }
}
export function isAllowedContraReadTool(name) { return typeof name==="string"&&CONTRA_READ_TOOLS.has(name); }
export function base64Encode(bytes) {
  let out="";
  for(let i=0;i<bytes.length;i+=3){const a=bytes[i],hb=i+1<bytes.length,hc=i+2<bytes.length,b=hb?bytes[i+1]:0,c=hc?bytes[i+2]:0;out+=BASE64[a>>2]+BASE64[((a&3)<<4)|(b>>4)]+(hb?BASE64[((b&15)<<2)|(c>>6)]:"=")+(hc?BASE64[c&63]:"=");}
  return out;
}
export function base64Decode(value) { const s=String(value||"").replace(/\s/g,"");if(!s||s.length%4!==0||/[^A-Za-z0-9+/=]/.test(s))throw new Error("Invalid base64 value.");return Uint8Array.from(atob(s),c=>c.charCodeAt(0)); }
export function base64UrlEncode(bytes) { return base64Encode(bytes).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,""); }
export function parseSseJsonRpc(text,expectedId) {
  for(const event of String(text||"").split(/\r?\n\r?\n/)){const data=event.split(/\r?\n/).filter(x=>x.startsWith("data:")).map(x=>x.slice(5).trim()).join("\n");if(!data||data==="[DONE]")continue;try{const parsed=JSON.parse(data);if(expectedId===undefined||parsed.id===expectedId)return parsed;}catch{}}
  throw new Error("The Contra MCP server returned no matching JSON-RPC response.");
}
export async function encryptSecret(plaintext,base64Key,cryptoImpl=crypto) {
  const raw=base64Decode(base64Key);if(raw.length!==32)throw new Error("Integration encryption key must decode to 32 bytes.");
  const key=await cryptoImpl.subtle.importKey("raw",raw,"AES-GCM",false,["encrypt"]),iv=cryptoImpl.getRandomValues(new Uint8Array(12));
  const encrypted=await cryptoImpl.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(String(plaintext)));
  return {ciphertext:base64Encode(new Uint8Array(encrypted)),iv:base64Encode(iv)};
}
export async function decryptSecret(ciphertext,ivValue,base64Key,cryptoImpl=crypto) {
  const raw=base64Decode(base64Key);if(raw.length!==32)throw new Error("Integration encryption key must decode to 32 bytes.");
  const key=await cryptoImpl.subtle.importKey("raw",raw,"AES-GCM",false,["decrypt"]),clear=await cryptoImpl.subtle.decrypt({name:"AES-GCM",iv:base64Decode(ivValue)},key,base64Decode(ciphertext));
  return new TextDecoder().decode(clear);
}
export function validateContraOAuthConfig(env) {
  const required=["SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","ASTRION_INTEGRATION_ENCRYPTION_KEY","CONTRA_MCP_URL","CONTRA_OAUTH_AUTHORIZE_URL","CONTRA_OAUTH_TOKEN_URL","CONTRA_OAUTH_CLIENT_ID","CONTRA_OAUTH_REDIRECT_URI","CONTRA_OAUTH_SCOPES","CONTRA_OAUTH_SCOPES_APPROVED_READ_ONLY"];
  const missing=required.filter(k=>!env[k]),invalid=["CONTRA_MCP_URL","CONTRA_OAUTH_AUTHORIZE_URL","CONTRA_OAUTH_TOKEN_URL"].filter(k=>env[k]&&!isHttpsContraUrl(env[k]));
  if(env.CONTRA_OAUTH_REDIRECT_URI){try{const r=new URL(env.CONTRA_OAUTH_REDIRECT_URI);if(r.protocol!=="https:"||r.hostname!==new URL(env.SUPABASE_URL).hostname||r.pathname!=="/functions/v1/contra-mcp/callback")invalid.push("CONTRA_OAUTH_REDIRECT_URI");}catch{invalid.push("CONTRA_OAUTH_REDIRECT_URI");}}\n  if(env.CONTRA_OAUTH_SCOPES_APPROVED_READ_ONLY!=="true")missing.push("CONTRA_OAUTH_SCOPES_APPROVED_READ_ONLY");
  return {ready:missing.length===0&&invalid.length===0,missing,invalid};
}
