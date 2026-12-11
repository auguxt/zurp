// Renders the chat as a clean document, splits huge chats into parts, and opens "Save as PDF".
// Also imports ChatGPT's official data export (conversations.json / chat.html).
(() => {
  const $ = (id) => document.getElementById(id);
  let data = null;          // { title, url, exportedAt, messages: [...] }
  let partSize = 0;         // 0 = all
  let partIndex = 0;
  let renderToken = 0;

  // ---------------------------------------------------------------- utils
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function fmtDate(iso, withTime = true) {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    return withTime
      ? d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }
  // All HTML goes through DOMPurify (lib/purify.min.js, unmodified 3.5.1).
  // Chat content gets a strict profile; Zurp's own markup is passed through setHTML().
  const CHAT_PURIFY = {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ["style", "svg", "form", "input", "button", "textarea", "select", "option", "template", "noscript", "iframe", "object", "embed", "link", "meta", "base"],
    FORBID_ATTR: ["style", "srcset", "id", "name", "formaction", "action"],
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|#|data:image\/)/i,
  };
  function sanitize(html) {
    const frag = DOMPurify.sanitize(String(html), CHAT_PURIFY);
    frag.querySelectorAll("a").forEach((a) => { a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener noreferrer"); });
    frag.querySelectorAll("img").forEach((img) => { if (!/^(https?:|data:image\/)/i.test(img.getAttribute("src") || "")) img.remove(); });
    frag.querySelectorAll('pre > code[class*="language-"]').forEach((code) => {
      const m = code.className.match(/language-([\w+#.-]+)/);
      if (m && !code.parentElement.hasAttribute("data-lang")) code.parentElement.setAttribute("data-lang", m[1]);
    });
    const box = document.createElement("div");
    box.append(frag);
    return box.innerHTML; // serialised (read only) so it can be part of the message template
  }
  // Replace an element's content with (already escaped) Zurp markup, sanitised once more by DOMPurify.
  const OWN_PURIFY = { RETURN_DOM_FRAGMENT: true, ADD_ATTR: ["target"] };
  const toDOM = (html) => DOMPurify.sanitize(String(html), OWN_PURIFY);
  const setHTML = (el, html) => el.replaceChildren(toDOM(html));
  const SITE_LETTER = { chatgpt: "G", claude: "C", gemini: "✦", grok: "X", deepseek: "D", telegram: "T", perplexity: "P", copilot: "C", aistudio: "A", poe: "P", kimi: "K",
    mistral: "M", metaai: "M", qwen: "Q", huggingchat: "H", notebooklm: "N", duckai: "D", characterai: "C", pi: "π", zai: "Z" };
  const isApp = () => data.kind === "app" || ["telegram", "whatsapp", "instagram", "messenger", "discord", "slack", "gmessages", "linkedin", "x", "teams", "googlechat", "snapchat", "reddit"].includes(data.site);
  const initial = (n) => (Array.from(String(n).trim())[0] || "?").toUpperCase();
  const PALETTE = ["#e17076", "#7bc862", "#e5a64e", "#65aadd", "#a695e7", "#ee7aae", "#6ec9cb", "#faa774"]; // Telegram-like name colours
  // colours are handed out in order of first appearance, so the first 8 people never share a colour
  let colorMap = new Map();
  function senderColor(name) {
    if (!colorMap.has(name)) colorMap.set(name, PALETTE[colorMap.size % PALETTE.length]);
    return colorMap.get(name);
  }
  const fmtTime = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }); };
  const dayKey = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toDateString(); };
  // a "Monday, 5 January 2026" divider whenever the day changes (chats with timestamps only)
  function dayDivider(m, i) {
    if (!m.time || !(m.sender || isApp())) return "";
    let j = i - 1;
    while (j >= 0 && !data.messages[j].time) j--; // skip photos/stickers without a timestamp
    if (j >= 0 && dayKey(data.messages[j].time) === dayKey(m.time)) return "";
    const d = new Date(m.time);
    return `<div class="day"><span>${esc(d.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" }))}</span></div>`;
  }
  const safeImgSrc = (src) => (/^(https?:|data:image\/)/i.test(src || "") ? src : null);

  function messageHTML(m, i) {
    if (m.role === "system") return `${dayDivider(m, i)}<div class="sys"><span>${esc(m.text || "")}</span></div>`;
    let body;
    if (m.html) body = sanitize(m.html);
    else if (m.markdown && window.marked) body = sanitize(window.marked.parse(m.markdown, { gfm: true, breaks: false }));
    else body = `<div class="user-text">${esc(m.text || "")}</div>`;
    const imgs = (m.images || []).map(safeImgSrc).filter(Boolean).map((s) => `<img src="${esc(s)}" alt="image">`).join("");
    const who = m.sender || (m.role === "user" ? "You" : (data.assistantName || "AI"));
    const multi = !!m.sender && m.role !== "user";
    const letter = m.role === "user" ? (m.sender && m.sender !== "You" ? initial(m.sender) : "Y") : multi ? initial(who) : (SITE_LETTER[data.site] || initial(who));
    const color = multi ? ` style="--who:${senderColor(who)}"` : "";
    const when = m.time ? " · " + esc(multi || m.sender ? fmtTime(m.time) : fmtDate(m.time)) : m.timeText ? " · " + esc(m.timeText) : "";
    return `${dayDivider(m, i)}<article class="msg ${m.role === "user" ? "user" : "assistant"}${multi ? " multi" : ""}"${color}>
      <div class="msg-head"><span class="who" data-l="${esc(letter)}">${esc(who)}</span><span class="num">#${i + 1}${when}</span></div>
      <div class="msg-body">${body}</div>
      ${imgs ? `<div class="msg-images">${imgs}</div>` : ""}
    </article>`;
  }

  function partCount() {
    return partSize ? Math.max(1, Math.ceil(data.messages.length / partSize)) : 1;
  }
  function fileBase(withPart = true) {
    const d = new Date(data.exportedAt);
    const date = isNaN(d) ? "" : d.toISOString().slice(0, 10);
    const t = (data.title || "AI chat").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    const part = withPart && partCount() > 1 ? ` - part ${partIndex + 1} of ${partCount()}` : "";
    return `${t} - ${date}${part}`.trim();
  }
  function download(name, content, type) {
    const blob = new Blob([content], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
  }
  function asText() {
    const lines = [`${data.title}`, `${data.url}`, `Exported: ${fmtDate(data.exportedAt)}`, `Messages: ${data.messages.length}`, ""];
    data.messages.forEach((m, i) => {
      if (m.role === "system") { lines.push(`— ${m.text}${m.time ? " · " + fmtDate(m.time) : ""} —`, ""); return; }
      lines.push(`==================== #${i + 1} ${(m.sender || (m.role === "user" ? "You" : (data.assistantName || "AI"))).toUpperCase()}${m.time ? " · " + fmtDate(m.time) : m.timeText ? " · " + m.timeText : ""} ====================`);
      lines.push((m.markdown || m.text || "").trim(), "");
    });
    return lines.join("\n");
  }
  function asMarkdown() {
    const out = [`# ${data.title}`, "", `*Source:* ${data.url}  `, `*Exported:* ${fmtDate(data.exportedAt)}  `, `*Messages:* ${data.messages.length}`, ""];
    data.messages.forEach((m, i) => {
      if (m.role === "system") { out.push(`*— ${m.text}${m.time ? " · " + fmtDate(m.time) : ""} —*`, ""); return; }
      const label = m.sender ? (m.role === "user" ? "🧑 " : "💬 ") + m.sender : m.role === "user" ? "🧑 You" : "🤖 " + (data.assistantName || "AI");
      out.push("---", "", `### ${label} (#${i + 1}${m.time ? " · " + fmtDate(m.time) : m.timeText ? " · " + m.timeText : ""})`, "");
      const body = (m.markdown || m.text || "").trim();
      out.push(m.role === "user" ? body.split("\n").map((l) => "> " + l).join("\n") : body, "");
    });
    return out.join("\n");
  }
  async function waitForImages(timeoutMs) {
    const imgs = Array.from(document.images).filter((i) => !i.complete);
    if (!imgs.length) return;
    await Promise.race([
      Promise.all(imgs.map((i) => new Promise((r) => { i.addEventListener("load", r); i.addEventListener("error", r); }))),
      new Promise((r) => setTimeout(r, timeoutMs)),
    ]);
  }

  // ---------------------------------------------------------------- rendering
  async function render() {
    const token = ++renderToken;
    const total = data.messages.length;
    const parts = partCount();
    partIndex = Math.min(partIndex, parts - 1);
    const start = partSize ? partIndex * partSize : 0;
    const end = partSize ? Math.min(total, start + partSize) : total;

    $("importPanel").hidden = true;
    $("emptyMsg").hidden = true;
    $("doc").hidden = false;
    $("exportControls").hidden = false;
    $("tip").hidden = false;
    document.title = fileBase(); // the browser uses this as the PDF file name

    const first = data.messages[start], last = data.messages[end - 1];
    const range = first && first.time && last && last.time ? ` · ${fmtDate(first.time, false)} – ${fmtDate(last.time, false)}` : "";
    const chip = (v, l) => `<span class="chip"><b>${v}</b>${l}</span>`;
    const span = first && first.time && last && last.time ? `${fmtDate(first.time, false)} – ${fmtDate(last.time, false)}` : "";
    const people = new Set(data.messages.filter((x) => x.role !== "system").map((x) => x.from || x.sender).filter(Boolean));
    setHTML($("docHeader"), `<div class="kicker">${esc(data.sourceName || data.assistantName || "AI")} ${isApp() ? "chat" : "conversation"}</div>
      <h1>${esc(data.title || "AI conversation")}</h1>
      <div class="chips">${chip(total.toLocaleString(), "messages")}${people.size > 1 ? chip(people.size, people.size === 2 ? "people" : "participants") : ""}${parts > 1 ? chip(`Part ${partIndex + 1} of ${parts}`, `messages ${start + 1}–${end}`) : ""}${span ? chip(esc(span), "date range") : ""}${chip(esc(fmtDate(data.exportedAt, false)), "exported")}</div>
      <div class="meta">${esc(data.url || "")}</div>`);
    $("partLabel").textContent = parts > 1 ? `Part ${partIndex + 1} / ${parts}  (msgs ${start + 1}–${end})` : `${total} messages`;
    $("prevBtn").disabled = partIndex === 0;
    $("nextBtn").disabled = partIndex >= parts - 1;
    $("pdfBtn").textContent = parts > 1 ? `⬇ Save part ${partIndex + 1} as PDF` : "⬇ Save as PDF";
    $("pdfBtn").disabled = true;

    const container = $("messages");
    container.innerHTML = "";
    const CHUNK = 50;
    for (let i = start; i < end; i += CHUNK) {
      if (token !== renderToken) return false;
      const stop = Math.min(end, i + CHUNK);
      container.append(toDOM(data.messages.slice(i, stop).map((m, j) => messageHTML(m, i + j)).join("")));
      $("tbInfo").textContent = `Rendering ${stop - start} / ${end - start}…`;
      await new Promise((r) => setTimeout(r, 0));
    }
    Array.from(container.querySelectorAll("img")).forEach((img) => {
      if (img.complete && img.naturalWidth === 0) img.remove();
      else img.addEventListener("error", () => img.remove());
    });
    $("tbInfo").textContent = `${total} messages · ready`;
    $("pdfBtn").disabled = false;
    window.scrollTo(0, 0);
    return true;
  }

  // "Which one is you?" for imported group chats, and "Swap sides" when Smart mode had to guess
  function setupPeople() {
    const names = [...new Set(data.messages.filter((m) => m.role !== "system").map((m) => m.from || m.sender).filter(Boolean))];
    const sel = $("meSelect");
    $("meWrap").hidden = !(data.meKnown === false && names.length >= 2 && names.length <= 80);
    if (!$("meWrap").hidden) {
      sel.replaceChildren(new Option("Not set", ""), ...names.map((n) => new Option(n, n)));
      sel.value = data.me || "";
    }
    $("swapBtn").hidden = !(data.rolesGuessed || (data.smart && !data.messages.some((m) => m.sender)));
  }
  function applyMe(name) {
    data.me = name;
    data.messages.forEach((m) => {
      if (m.role === "system") return;
      if (!m.from) m.from = m.sender || (m.role === "user" ? "You" : data.assistantName);
      const mine = !!name && m.from === name;
      m.role = mine ? "user" : "assistant";
      m.sender = mine ? "You" : m.from;
    });
    colorMap = new Map();
    data.messages.forEach((m) => { if (m.sender && m.role !== "user") senderColor(m.sender); });
  }

  async function showData(d, { autoPrint } = {}) {
    data = d;
    partIndex = 0;
    setupPeople();
    colorMap = new Map();
    data.messages.forEach((m) => { if (m.sender && m.role !== "user") senderColor(m.sender); });
    document.body.dataset.site = data.site || "";
    partSize = data.messages.length > 600 ? 300 : 0;
    $("partSize").value = String(partSize);
    const ok = await render();
    if (!ok) return;
    const key = "printed:" + data.exportedAt;
    if (autoPrint && partCount() === 1 && !sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1");
      await waitForImages(10000);
      setTimeout(() => window.print(), 400);
    }
  }

  // ---------------------------------------------------------------- import (official data export)
  let importedConvs = [];

  async function handleFiles(files) {
    importedConvs = [];
    const st = $("importStatus");
    $("convPicker").hidden = true;
    try {
      const found = await ZurpImport.read(files, (t) => (st.textContent = t));
      if (!found.length) throw new Error("No chats found in this file.");
      importedConvs = found;
      importedConvs.sort((a, b) => String(b.info.updated || "").localeCompare(String(a.info.updated || "")));
      st.textContent = `${importedConvs.length} chat${importedConvs.length === 1 ? "" : "s"} found. Pick one:`;
      $("convPicker").hidden = false;
      listConvs("");
      $("convSearch").focus();
    } catch (e) {
      st.textContent = "Error: " + (e.message || e) + ". See the list below for which file to choose.";
    }
  }

  function listConvs(q) {
    q = q.trim().toLowerCase();
    const list = $("convList");
    const matches = importedConvs.filter((c) => !q || c.info.title.toLowerCase().includes(q)).slice(0, 400);
    setHTML(list, matches.map((c) => {
      const n = c.info.size;
      const big = n > 500 ? " 🔥" : "";
      return `<div class="conv" data-idx="${importedConvs.indexOf(c)}"><span class="t"><span class="fmt ${esc(c.site || c.info.format)}">${esc(c.source || c.info.assistantName)}</span>${esc(c.info.title)}${big}</span>
        <span class="m">${c.info.updated ? fmtDate(c.info.updated, false) : ""} · ~${n} msgs</span></div>`;
    }).join("") || '<div class="conv">No chats match.</div>');
  }

  $("convList").addEventListener("click", async (ev) => {
    const row = ev.target.closest(".conv[data-idx]");
    if (!row) return;
    const item = importedConvs[+row.dataset.idx];
    const info = item.info;
    $("importStatus").textContent = "Building document…";
    await new Promise((r) => setTimeout(r, 30));
    let messages;
    try { messages = await item.build(); } catch (e) { $("importStatus").textContent = "Couldn't read that chat: " + (e.message || e); return; }
    if (!messages.length) { $("importStatus").textContent = "That chat has no readable messages."; return; }
    await showData({
      title: info.title,
      assistantName: info.assistantName,
      sourceName: item.source,
      site: item.site,
      kind: ["chatgpt", "claude", "deepseek"].includes(item.site) ? "ai" : "app",
      url: item.url,
      exportedAt: new Date().toISOString(),
      mode: "import",
      meKnown: item.meKnown,
      messages,
    }, { autoPrint: true });
    try {
      const { fcStats } = await chrome.storage.local.get("fcStats");
      const st = fcStats || { chats: 0, messages: 0 };
      await chrome.storage.local.set({ fcStats: { chats: st.chats + 1, messages: st.messages + messages.length } });
    } catch (_) {}
  });
  $("convSearch").addEventListener("input", (e) => listConvs(e.target.value));
  const dz = $("dropZone");
  ["dragenter", "dragover"].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.add("over"); }));
  ["dragleave", "drop"].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.remove("over"); }));
  dz.addEventListener("drop", (e) => { const f = Array.from(e.dataTransfer.files || []); if (f.length) handleFiles(f); });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => e.preventDefault());
  window.addEventListener("scroll", () => {
    const h = document.documentElement.scrollHeight - innerHeight;
    $("readBar").style.width = (h > 0 ? (scrollY / h) * 100 : 0) + "%";
  }, { passive: true });
  $("fileInput").addEventListener("change", (e) => { if (e.target.files.length) handleFiles(Array.from(e.target.files)); });
  $("folderInput").addEventListener("change", (e) => { if (e.target.files.length) handleFiles(Array.from(e.target.files)); });
  $("folderBtn").addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); $("folderInput").click(); });
  $("meSelect").addEventListener("change", (e) => { applyMe(e.target.value); render(); });
  $("swapBtn").addEventListener("click", () => {
    data.messages.forEach((m) => { if (m.role === "user") m.role = "assistant"; else if (m.role === "assistant") m.role = "user"; });
    render();
  });
  // how-to cards for every app whose export file Zurp can open
  if (self.FCSites && $("howtoGrid")) {
    setHTML($("howtoGrid"), FCSites.CATALOG.filter((c) => c.file).map((c) => `<div class="how"><b>${esc(c.name)}</b><span>${esc(c.file)}</span></div>`).join(""));
  }

  function showImport() {
    $("importPanel").hidden = false;
    $("doc").hidden = true;
    $("exportControls").hidden = true;
    $("tip").hidden = true;
    $("emptyMsg").hidden = true;
    $("tbInfo").textContent = "Import an official export file";
    window.scrollTo(0, 0);
  }

  // ---------------------------------------------------------------- toolbar
  $("importOpenBtn").onclick = showImport;
  $("partSize").onchange = (e) => { partSize = +e.target.value; partIndex = 0; render(); };
  $("prevBtn").onclick = () => { if (partIndex > 0) { partIndex--; render(); } };
  $("nextBtn").onclick = () => { if (partIndex < partCount() - 1) { partIndex++; render(); } };
  $("pdfBtn").onclick = async () => { await waitForImages(8000); window.print(); };
  $("copyBtn").onclick = async () => {
    try { await navigator.clipboard.writeText(asText()); $("copyBtn").textContent = "Copied ✓"; }
    catch (_) { $("copyBtn").textContent = "Copy failed"; }
    setTimeout(() => ($("copyBtn").textContent = "Copy all text"), 2000);
  };
  $("mdBtn").onclick = () => download(fileBase(false) + ".md", asMarkdown(), "text/markdown;charset=utf-8");
  $("txtBtn").onclick = () => download(fileBase(false) + ".txt", asText(), "text/plain;charset=utf-8");
  $("htmlBtn").onclick = () => {
    const css = Array.from(document.styleSheets).map((s) => { try { return Array.from(s.cssRules).map((r) => r.cssText).join("\n"); } catch (_) { return ""; } }).join("\n");
    const all = data.messages.map((m, i) => messageHTML(m, i)).join("");
    const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>${esc(fileBase(false))}</title><style>${css}</style></head><body data-site="${esc(data.site || "")}"><main id="doc"><header id="docHeader"><div class="kicker">${esc(data.sourceName || data.assistantName || "AI")} ${isApp() ? "chat" : "conversation"}</div><h1>${esc(data.title)}</h1><div class="meta">${esc(data.url)} · ${data.messages.length} messages</div></header>${all}<footer id="docFooter">Extracted with Zurp Chat Extractor</footer></main></body></html>`;
    download(fileBase(false) + ".html", page, "text/html;charset=utf-8");
  };

  // ---------------------------------------------------------------- start
  (async () => {
    if (new URLSearchParams(location.search).get("import")) return showImport();
    let stored = null;
    try { stored = (await chrome.storage.local.get("cgptExport")).cgptExport; } catch (_) {}
    if (!stored || !Array.isArray(stored.messages) || !stored.messages.length) return showImport();
    await showData(stored, { autoPrint: true });
  })();
})();
