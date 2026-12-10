// Opens the export (PDF) page once the content script has saved the chat, or the import page.
// Also restarts an export in Pick mode when the user asks for it from the progress card.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "OPEN_EXPORT_PAGE") {
    chrome.tabs.create({
      url: chrome.runtime.getURL("export.html" + (msg.import ? "?import=1" : "")),
      index: sender.tab ? sender.tab.index + 1 : undefined,
    });
    sendResponse({ ok: true });
  } else if (msg && msg.type === "ZURP_RERUN" && sender.tab) {
    const target = { tabId: sender.tab.id };
    chrome.scripting.executeScript({ target, func: (m) => { window.__FC_MODE = m; window.__FC_RUNNING = false; }, args: [msg.mode || "pick"] })
      .then(() => chrome.scripting.executeScript({ target, files: ["sites.js", "smart.js", "convert.js", "content.js"] }))
      .catch(() => {});
    sendResponse({ ok: true });
  }
  return false;
});
