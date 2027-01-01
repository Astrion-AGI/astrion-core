const CACHE="astrion-evo-android-v2";
const ASSETS=["./","./index.html","./app.js","./share-evidence.mjs","./manifest.webmanifest","./icon.svg"];
const SHARE_DB="astrion-evo-capture-inbox-v1";
const SHARE_STORE="packages";
const MAX_FILES=7;
const MAX_TOTAL_BYTES=1_000_000;
const MAX_STORED_PACKAGES=20;
const MAX_STORED_BYTES=10_000_000;

function openShareDb(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(SHARE_DB,1);
  request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(SHARE_STORE))request.result.createObjectStore(SHARE_STORE,{keyPath:"id"})};
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error||new Error("Local evidence storage could not be opened."));
 });
}
async function saveSharedPackage(item){
 const db=await openShareDb();
 try{await new Promise((resolve,reject)=>{
  const transaction=db.transaction(SHARE_STORE,"readwrite");
  const store=transaction.objectStore(SHARE_STORE);
  const existingRequest=store.getAll();
  existingRequest.onsuccess=()=>{
   const existing=existingRequest.result||[];
   const existingBytes=existing.reduce((sum,entry)=>sum+(Array.isArray(entry.files)?entry.files.reduce((n,file)=>n+Number(file.size||0),0):0),0);
   const incomingBytes=item.files.reduce((sum,file)=>sum+Number(file.size||0),0);
   if(existing.length>=MAX_STORED_PACKAGES||existingBytes+incomingBytes>MAX_STORED_BYTES){
    transaction.abort();
    reject(new Error("Local evidence inbox capacity reached. Remove an existing package before sharing another."));
    return;
   }
   store.put(item);
  };
  existingRequest.onerror=()=>{transaction.abort();reject(existingRequest.error||new Error("Could not inspect local evidence storage."))};
  transaction.oncomplete=resolve;
  transaction.onerror=()=>reject(transaction.error||new Error("Local evidence storage failed."));
  transaction.onabort=()=>reject(transaction.error||new Error("Local evidence storage was aborted."));
 });}finally{db.close()}
}
async function readBoundedMultipartForm(request, contentType){
 if(!request.body)throw new Error("request body is missing");
 const reader=request.body.getReader();
 const chunks=[];
 let total=0;
 try{
  while(true){
   const part=await reader.read();
   if(part.done)break;
   total+=part.value.byteLength;
   if(total>1_100_000){
    await reader.cancel();
    throw new Error("request body exceeds the share limit");
   }
   chunks.push(part.value);
  }
 }finally{reader.releaseLock()}
 const boundedBody=new Blob(chunks,{type:contentType});
 return new Response(boundedBody).formData();
}
function shareRedirect(requestUrl, query){
 const target=new URL("./",self.registration.scope);
 target.searchParams.set("shareError",query);
 return Response.redirect(target.href,303);
}
async function receiveAndroidEvidence(request){
 try{
  const contentType=request.headers.get("content-type")||"";
  const declaredLength=request.headers.get("content-length");
  if(!contentType.toLowerCase().startsWith("multipart/form-data;")||
     (declaredLength!==null&&(!/^\d+$/.test(declaredLength)||Number(declaredLength)>1_100_000))){
   return shareRedirect(request.url,"request-size");
  }
  const form=await readBoundedMultipartForm(request,contentType);
  const files=form.getAll("evidence").filter(item=>item&&typeof item.arrayBuffer==="function"&&typeof item.name==="string");
  if(files.length<2||files.length>MAX_FILES)return shareRedirect(request.url,"file-count");
  const names=files.map(file=>file.name);
  const frames=files.filter(file=>/^frame_[1-6]\.jpg$/.test(file.name));
  const manifests=files.filter(file=>file.name==="manifest.json");
  if(frames.length<1||frames.length>6||manifests.length!==1||new Set(names).size!==names.length||
     files.some(file=>!/^frame_[1-6]\.jpg$/.test(file.name)&&file.name!=="manifest.json"))return shareRedirect(request.url,"file-names");
  const total=files.reduce((sum,file)=>sum+file.size,0);
  if(total>MAX_TOTAL_BYTES||frames.some(file=>file.size<128||file.size>150000)||
     manifests[0].size<2||manifests[0].size>16000)return shareRedirect(request.url,"file-size");
  if(frames.some(file=>file.type&&file.type!=="image/jpeg")||
     (manifests[0].type&&manifests[0].type!=="application/json"))return shareRedirect(request.url,"file-type");
  const item={
   id:crypto.randomUUID(),
   receivedAt:new Date().toISOString(),
   title:String(form.get("title")||"Android screen-capture evidence").slice(0,180),
   text:String(form.get("text")||"").slice(0,1000),
   url:String(form.get("url")||"").slice(0,2000),
   files
  };
  await saveSharedPackage(item);
  const target=new URL("./",self.registration.scope);
  target.searchParams.set("sharedFiles","1");
  return Response.redirect(target.href,303);
 }catch(error){
  return shareRedirect(request.url,error?.message?.includes("request body exceeds")?"request-size":error?.message?.includes("capacity reached")?"storage-quota":"storage");
 }
}

self.addEventListener("install",event=>event.waitUntil(
 caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting())
));
self.addEventListener("activate",event=>event.waitUntil(
 caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())
));
self.addEventListener("fetch",event=>{
 const url=new URL(event.request.url);
 if(event.request.method==="POST"&&url.origin===location.origin&&url.pathname===new URL("./share",self.registration.scope).pathname){
  event.respondWith(receiveAndroidEvidence(event.request));
  return;
 }
 if(event.request.method!=="GET"||url.origin!==location.origin)return;
 event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request).then(response=>{
  if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,copy))}
  return response;
 })));
});
