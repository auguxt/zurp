const $ = (id) => document.getElementById(id);
function setStatus(text, ok = false) { $("status").textContent = text; $("status").className = ok ? "ok" : ""; }
let tab = null;

const BLOCKED = /^(chrome|edge|brave|opera|vivaldi|about|chrome-extension|devtools|view-source|chrome-search):|^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i;

(async () => {
  try {
    const { fcStats } = await chrome.storage.local.get("fcStats");
    if (fcStats && fcStats.messages) $("stat").textContent = `${fcStats.messages.toLocaleString()} messages saved`;
  } catch (_) {}
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let url = null;
  try { url = new URL(tab.url); } catch (_) {}
  if (!url || BLOCKED.test(tab.url)) {
    $("siteName").textContent = "This page can't be read";
    $("blocked").hidden = false;
    return;
  }
  if (url.protocol === "file:") $("blockedText").textContent = (navigator.userAgent.includes("Firefox") ? "Firefox doesn't let extensions read files on your computer. Open the file with Open an export file instead." : "To read files on your computer, turn on “Allow access to file URLs” for Zurp in chrome://extensions.");
  const d = FCSites.describe(url.hostname, url.pathname + url.search);
  $("siteRow").classList.remove("off");
  if (d.name) { const b = document.createElement("b"); b.textContent = d.name; $("siteName").replaceChildren(b); }
  else $("siteName").textContent = "Any chat page";
  $("siteTag").hidden = false;
  $("siteTag").textContent = d.mode === "tuned" ? "Tuned" : "Smart mode";
  $("siteTag").title = d.mode === "tuned" ? "Zurp has a reader made for this site" : "Zurp finds the messages on the page by itself";
  $("ready").hidden = false;
  if (d.fast) $("fastBtn").hidden = false;
  if (d.kind === "app") $("hint").textContent = "Open the chat first. Zurp scrolls back to its first message, then saves everything.";
  if (d.mode === "smart" && !d.name) $("hint").textContent = "Works on most chat pages. If the result looks wrong, use Pick messages.";
})();

async function start(mode) {
  if (!tab) return;
  ["scrollBtn", "fastBtn", "pickBtn"].forEach((id) => ($(id).disabled = true));
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (m) => { window.__FC_MODE = m; }, args: [mode] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["sites.js", "smart.js", "convert.js", "content.js"] });
    setStatus(mode === "pick" ? "Now click any message in the chat." : "Started. Progress is shown on the page.", true);
    setTimeout(() => window.close(), mode === "pick" ? 900 : 1200);
  } catch (e) {
    const m = e && e.message ? e.message : String(e);
    setStatus(/cannot access|cannot be scripted|permission/i.test(m) ? "Your browser doesn't allow reading this page." : "Error: " + m);
    ["scrollBtn", "fastBtn", "pickBtn"].forEach((id) => ($(id).disabled = false));
  }
}

const openImport = () => { chrome.tabs.create({ url: chrome.runtime.getURL("export.html?import=1") }); window.close(); };
$("scrollBtn").addEventListener("click", () => start("scroll"));
$("fastBtn").addEventListener("click", () => start("fast"));
$("pickBtn").addEventListener("click", () => start("pick"));
$("importBtn").addEventListener("click", openImport);
$("importBtn2").addEventListener("click", openImport);
