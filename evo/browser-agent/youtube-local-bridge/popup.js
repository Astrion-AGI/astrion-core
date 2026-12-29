const readButton = document.getElementById("read");
const disconnectButton = document.getElementById("disconnect");
const output = document.getElementById("result");
readButton.addEventListener("click", async () => {
  readButton.disabled = true; output.textContent = "Reading active YouTube tab…";
  try {
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
    if (!tab?.id || !/^https:\/\/(www\.|m\.)?youtube\.com\//.test(tab.url || "")) throw new Error("Open a YouTube video tab first.");
    await chrome.scripting.executeScript({target:{tabId:tab.id},files:["content.js"]});
    const capture = await chrome.tabs.sendMessage(tab.id,{type:"ASTRION_YT_READ_CURRENT_TAB"});
    if (!capture?.ok) throw new Error("The YouTube tab did not return video information.");
    const result = await chrome.runtime.sendMessage({type:"ASTRION_YT_FORWARD_CAPTURE",capture});
    if (!result?.ok) throw new Error(result?.error || "Could not connect to local E.V.O.");
    output.textContent = JSON.stringify({video:capture.title,channel:capture.channel,captions:capture.captions.length,evo:result},null,2);
  } catch(error) { output.textContent=String(error?.message || error); }
  finally { readButton.disabled=false; }
});
disconnectButton.addEventListener("click",async()=>{
  disconnectButton.disabled=true;
  try { const result=await chrome.runtime.sendMessage({type:"ASTRION_YT_DISCONNECT"}); output.textContent=result?.ok?"Disconnected. The in-memory capture was cleared.":(result?.error || "Disconnect failed."); }
  catch(error){output.textContent=String(error?.message || error);}
  finally{disconnectButton.disabled=false;}
});
