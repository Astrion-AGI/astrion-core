const button = document.getElementById("read");
const output = document.getElementById("result");
button.addEventListener("click", async () => {
  button.disabled = true;
  output.textContent = "Reading active YouTube tab…";
  try {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    if (!tab?.id || !/^https:\/\/(www\.|m\.)?youtube\.com\//.test(tab.url || "")) {
      throw new Error("Open a YouTube video tab first.");
    }
    const response = await chrome.tabs.sendMessage(tab.id, {type: "ASTRION_YT_READ_CURRENT_TAB"});
    if (!response?.ok) throw new Error("The YouTube tab did not return video information.");
    output.textContent = JSON.stringify(response, null, 2);
  } catch (error) {
    output.textContent = String(error?.message || error);
  } finally {
    button.disabled = false;
  }
});
