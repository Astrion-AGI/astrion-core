import { verifyCaptureEvidencePackage } from "./share-evidence.mjs";

const KEY="astrion.evo.mobile.video-queue.v1";
const INBOX_DB="astrion-evo-capture-inbox-v1";
const INBOX_STORE="packages";
const $=id=>document.getElementById(id);
const hosts=["youtube.com","youtu.be","vimeo.com","twitch.tv","tiktok.com","instagram.com","facebook.com","fb.watch","rumble.com","bilibili.com","kick.com","archive.org"];
const objectUrls=new Set();

function queue(){
 try{const value=JSON.parse(localStorage.getItem(KEY)||"[]");return Array.isArray(value)?value.filter(item=>item&&typeof item.url==="string"):[]}
 catch{return []}
}
function saveQueue(items){localStorage.setItem(KEY,JSON.stringify(items.slice(0,50)))}
function valid(raw){
 const url=new URL(raw);
 if(url.protocol!=="https:"||url.username||url.password)throw Error("Only public HTTPS video links are accepted.");
 const host=url.hostname.toLowerCase();
 if(!hosts.some(item=>host===item||host.endsWith("."+item)))throw Error("Unsupported public video host.");
 url.hash="";
 return url.href;
}
function status(message){$("status").textContent=message}
function element(tag,className,text){
 const node=document.createElement(tag);
 if(className)node.className=className;
 if(text!==undefined)node.textContent=text;
 return node;
}
function renderQueue(){
 const items=queue();
 $("count").textContent=items.length+" saved";
 const root=$("queue");
 root.replaceChildren();
 if(!items.length){root.append(element("div","empty","No videos saved yet."));return}
 for(const item of items){
  const row=element("article","item");
  row.append(element("strong","",item.title||item.url),element("small","",item.url));
  const actions=element("div","row");
  const open=element("a","open","Open video");
  open.href=item.url;open.target="_blank";open.rel="noopener noreferrer";
  const remove=element("button","","Remove");
  remove.addEventListener("click",()=>{saveQueue(queue().filter(value=>value.id!==item.id));renderQueue();status("Removed from this phone's queue.")});
  actions.append(open,remove);row.append(actions);root.append(row);
 }
}
function addVideo(raw,title=""){
 try{
  const url=valid(raw),items=queue();
  if(items.some(item=>item.url===url)){status("That video is already in your queue.");return}
  items.unshift({id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),url,title:String(title||"").slice(0,180),savedAt:new Date().toISOString(),analysisStatus:"not_connected"});
  saveQueue(items);$("videoUrl").value="";$("videoTitle").value="";renderQueue();
  status("Saved on this phone. E.V.O. has not watched or analyzed it yet.");
 }catch(error){status(error.message||"Could not save this link.")}
}
function openInboxDb(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(INBOX_DB,1);
  request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(INBOX_STORE))request.result.createObjectStore(INBOX_STORE,{keyPath:"id"})};
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error||new Error("Local evidence inbox is unavailable."));
 });
}
async function listEvidencePackages(){
 const db=await openInboxDb();
 const result=await new Promise((resolve,reject)=>{
  const request=db.transaction(INBOX_STORE,"readonly").objectStore(INBOX_STORE).getAll();
  request.onsuccess=()=>resolve(request.result||[]);
  request.onerror=()=>reject(request.error||new Error("Could not read local evidence."));
 });
 db.close();
 return result.sort((a,b)=>String(b.receivedAt).localeCompare(String(a.receivedAt)));
}
async function removeEvidencePackage(id){
 const db=await openInboxDb();
 await new Promise((resolve,reject)=>{
  const transaction=db.transaction(INBOX_STORE,"readwrite");
  transaction.objectStore(INBOX_STORE).delete(id);
  transaction.oncomplete=resolve;
  transaction.onerror=()=>reject(transaction.error||new Error("Could not remove local evidence."));
 });
 db.close();
}
function clearObjectUrls(){for(const url of objectUrls)URL.revokeObjectURL(url);objectUrls.clear()}
async function renderEvidenceInbox(){
 const root=$("evidenceInbox");
 clearObjectUrls();root.replaceChildren();
 let packages;
 try{packages=await listEvidencePackages()}
 catch(error){root.append(element("div","empty",error.message));return}
 if(!packages.length){root.append(element("div","empty","No captured frames have been shared to this phone's E.V.O. app."));return}
 for(const item of packages){
  const card=element("article","evidence-package");
  card.append(element("strong","",item.title||"Android capture evidence"));
  card.append(element("small","", "Received locally · "+new Date(item.receivedAt).toLocaleString()));
  let result;
  try{result=await verifyCaptureEvidencePackage(item.files)}
  catch(error){result={valid:false,errors:[error.message||"Could not verify this package."],frames:[]}}
  if(result.valid){
   card.append(element("p","evidence-valid","PROVENANCE VERIFIED · "+result.frames.length+" JPEG frames"));
   card.append(element("p","evidence-note","Capture offsets and frame hashes match the manifest. Source-player timestamps remain unverified. Nothing has been uploaded or AI-analyzed."));
   const grid=element("div","evidence-grid");
   for(const frame of result.frames){
    const figure=element("figure","evidence-frame");
    const image=element("img");
    const objectUrl=URL.createObjectURL(frame.file);objectUrls.add(objectUrl);
    image.src=objectUrl;image.alt="Captured video frame "+frame.record.fileName;
    figure.append(image,element("figcaption","",frame.record.fileName+" · "+frame.record.captureOffsetMs+" ms"));
    grid.append(figure);
   }
   card.append(grid);
  }else{
   card.append(element("p","evidence-invalid","PROVENANCE NOT VERIFIED"));
   const list=element("ul","evidence-errors");
   for(const message of result.errors)list.append(element("li","",message));
   card.append(list);
  }
  const remove=element("button","evidence-remove","Remove local package");
  remove.addEventListener("click",async()=>{
   try{await removeEvidencePackage(item.id);await renderEvidenceInbox();status("Local evidence package removed from this phone.")}
   catch(error){status(error.message||"Could not remove the local package.")}
  });
  card.append(remove);root.append(card);
 }
}
function handleShareStatus(){
 const params=new URLSearchParams(location.search);
 if(params.has("sharedFiles"))status("Android evidence received locally. Verifying frame hashes and manifest…");
 const errors={
  "file-count":"E.V.O. expects one manifest and one to six JPEG frames.",
  "file-names":"The shared package has missing, duplicate or unexpected filenames.",
  "file-size":"The shared package exceeds the local size limits.",
  "file-type":"Only JPEG frames and one JSON manifest are accepted.",
  "storage":"Android evidence could not be saved locally. Check available phone storage or remove an older package.",
  "storage-quota":"Local evidence inbox is full. Remove an older package before sharing another."
 };
 if(params.has("shareError"))status(errors[params.get("shareError")]||"The shared evidence package could not be received.");
 if(params.has("sharedFiles")||params.has("shareError"))history.replaceState(null,"",location.pathname);
}
const params=new URLSearchParams(location.search);
const shared=params.get("url")||((params.get("text")||"").match(/https:\/\/[^\s]+/)||[])[0]||"";
if(shared){$("videoUrl").value=shared;$("videoTitle").value=params.get("title")||"";status("Shared video link is ready. Tap Save to add it to your phone queue.")}
else handleShareStatus();
$("save").addEventListener("click",()=>addVideo($("videoUrl").value.trim(),$("videoTitle").value.trim()));
$("openYoutube").addEventListener("click",()=>window.open("https://www.youtube.com/","_blank","noopener,noreferrer"));
renderQueue();
renderEvidenceInbox();
if("serviceWorker"in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>status("Offline installation is unavailable in this browser session.")));
