let running=false;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(message?.type!=="EVO_START_CAPTURE")return;
 if(running){reply({ok:false,error:"Capture already running."});return true;}
 running=true;
 (async()=>{try{
  if(!/^https:\/\/(?:www\.|m\.)?youtube\.com\/watch\?v=/.test(location.href))throw Error("Active YouTube watch tab required.");
  if(/sign in to confirm you(?:'|’)re not a bot|confirm you(?:'|’)re not a bot/i.test(document.body?.innerText||""))throw Error("YouTube verification is required. Resolve it normally in your browser.");
  const video=document.querySelector("video");if(!video||video.paused||video.readyState<2)throw Error("Start playback before capture.");
  const videoUrl=location.href,videoTitle=document.title.slice(0,180),frames=[];let last=video.currentTime;
  for(let i=0;i<6;i++){
   if(document.visibilityState!=="visible"||!document.hasFocus())throw Error("YouTube tab is no longer visible.");
   if(video.paused||video.readyState<2)break;
   const r=await chrome.runtime.sendMessage({type:"EVO_CAPTURE_FRAME",timeSeconds:Number(video.currentTime.toFixed(2)),videoTitle,videoUrl});
   if(!r?.ok)throw Error(r?.error||"Frame capture failed.");frames.push(r.frame);
   if(i<5)await sleep(2500);
   if(video.currentTime<=last&&i>0)break;last=video.currentTime;
  }
  if(frames.length<2)throw Error("Fewer than two samples captured while media advanced.");
  const result=await chrome.runtime.sendMessage({type:"EVO_SUBMIT_FRAMES",frames,videoUrl,videoTitle});
  if(!result?.ok)throw Error(result?.error||"E.V.O. rejected frame evidence.");
  alert("E.V.O. received "+frames.length+" verified frame samples. Analysis status: "+result.result.analysisStatus+". Open the E.V.O. dashboard for the result.");
 }catch(error){alert("E.V.O. bridge: "+(error?.message||String(error)));}finally{running=false;}})();
 reply({ok:true,started:true});return true;
});
