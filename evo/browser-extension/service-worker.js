const DEFAULT_SERVER="http://127.0.0.1:41739";
async function cfg(){const s=await chrome.storage.local.get(["server","bridgeToken"]);return{server:(s.server||DEFAULT_SERVER).replace(/\/$/,""),token:s.bridgeToken||""};}
async function encode(dataUrl){
 const bitmap=await createImageBitmap(await(await fetch(dataUrl)).blob()),scale=Math.min(1,960/bitmap.width);
 const canvas=new OffscreenCanvas(Math.max(1,Math.round(bitmap.width*scale)),Math.max(1,Math.round(bitmap.height*scale)));
 canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 let q=.58,blob=await canvas.convertToBlob({type:"image/jpeg",quality:q});
 while(blob.size>280000&&q>.20){q-=.08;blob=await canvas.convertToBlob({type:"image/jpeg",quality:q});}
 if(blob.size>300000)throw Error("Screenshot exceeds safe size limit.");
 const bytes=new Uint8Array(await blob.arrayBuffer()),hash=await crypto.subtle.digest("SHA-256",bytes);let binary="";
 for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
 return{dataUrl:"data:image/jpeg;base64,"+btoa(binary),sha256:[...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,"0")).join("")};
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
 if(m?.type==="EVO_CAPTURE_FRAME"){
  (async()=>{try{const id=sender.tab?.id,[active]=await chrome.tabs.query({active:true,lastFocusedWindow:true});if(!id||active?.id!==id||!/^https:\/\/(?:www\.|m\.)?youtube\.com\/watch\?v=/.test(active.url||""))throw Error("The selected YouTube tab is no longer active.");const shot=await chrome.tabs.captureVisibleTab(active.windowId,{format:"jpeg",quality:78}),frame=await encode(shot);reply({ok:true,frame:{...frame,timeSeconds:m.timeSeconds,videoTitle:String(m.videoTitle||"").slice(0,180),videoUrl:String(m.videoUrl||"").slice(0,2048)}});}catch(e){reply({ok:false,error:e.message||String(e)});}})();return true;
 }
 if(m?.type==="EVO_SUBMIT_FRAMES"){
  (async()=>{try{const s=await cfg();if(!s.token)throw Error("Extension is not paired.");const r=await fetch(s.server+"/video-research",{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer "+s.token},body:JSON.stringify({query:"Analyze user-consented video frames from the authenticated YouTube tab.",targetUrl:m.videoUrl,maxVideos:1,frameEvidence:m.frames})}),j=await r.json();if(!r.ok)throw Error(j.error||"E.V.O. rejected the frames.");reply({ok:true,result:j});}catch(e){reply({ok:false,error:e.message||String(e)});}})();return true;
 }
});
