// Zurp Chat Extractor: export engine (injected on demand together with sites.js and convert.js).
//  "scroll": waits for the chat, scrolls to the very first message, then walks down copying every message.
//  "fast":   downloads the whole conversation with the user's own session (ChatGPT, Claude); falls back to scroll.
(() => {
  if (window.__FC_RUNNING) { alert("Zurp: an export is already running on this page."); return; }
  window.__FC_RUNNING = true;

  const MODE = window.__FC_MODE || "scroll";
  // tuned reader for known sites; Smart mode for everything else (and when the user asks for it)
  let SITE = FCSites.siteFor(location, MODE === "smart" || MODE === "pick");
  let usedSmart = !!SITE.smart;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const qsa = FCSites.qsa;
  let cancelled = false;

  // ---------------------------------------------------------------- overlay UI (Aurora glass, isolated in a shadow root)
  document.getElementById("__fc_overlay")?.remove();
  const overlay = document.createElement("div");
  overlay.id = "__fc_overlay";
  overlay.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2147483647;";
  const shadow = overlay.attachShadow({ mode: "open" });
  const iconURL = chrome.runtime.getURL("icons/icon48.png");
  shadow.innerHTML = `<style>
    :host { all: initial; }
    * { box-sizing: border-box; }
    .card { --text:#18181b; --muted:#71717a; --bg:#ffffff; --border:rgba(0,0,0,.09); --track:#f1f1f4; --btn:#f4f4f5; --btnh:#e9e9ec; --accent:#4f46e5;
      position: relative; width: 320px; padding: 14px 16px 14px; border-radius: 14px; color: var(--text); background: var(--bg); border: 1px solid var(--border);
      box-shadow: 0 12px 32px -12px rgba(0,0,0,.28); font: 13px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif; animation: pop .25s ease-out; }
    @media (prefers-color-scheme: dark) { .card { --text:#f4f4f5; --muted:#a1a1aa; --bg:#18181b; --border:rgba(255,255,255,.1); --track:#27272a; --btn:#27272a; --btnh:#323238; --accent:#818cf8; } }
    @keyframes pop { from { transform: translateY(8px); opacity: 0; } }
    .row { display: flex; align-items: center; gap: 10px; }
    .logo { width: 24px; height: 24px; border-radius: 6px; }
    .title { font-weight: 650; font-size: 13.5px; }
    .sub { font-size: 12px; color: var(--muted); }
    .x { margin-left: auto; width: 24px; height: 24px; border-radius: 6px; border: 0; background: transparent; color: var(--muted); cursor: pointer; font-size: 16px; line-height: 1; }
    .x:hover { background: var(--btn); color: var(--text); }
    .count { margin: 12px 0 2px; display: flex; align-items: baseline; gap: 6px; }
    .num { font-size: 26px; font-weight: 700; letter-spacing: -.02em; line-height: 1; font-variant-numeric: tabular-nums; }
    .unit { color: var(--muted); font-size: 12px; }
    .status { color: var(--muted); white-space: pre-wrap; min-height: 19px; }
    .track { height: 4px; border-radius: 99px; background: var(--track); margin: 12px 0 10px; overflow: hidden; }
    .bar { height: 100%; width: 3%; border-radius: 99px; background: var(--accent); transition: width .4s ease; }
    .bar.err { background: #ef4444; }
    .steps { display: flex; gap: 12px; margin-bottom: 12px; }
    .step { display: flex; align-items: center; gap: 5px; font-size: 11.5px; color: var(--muted); }
    .step i { width: 6px; height: 6px; border-radius: 50%; background: var(--track); font-size: 0; font-style: normal; }
    .step.on { color: var(--text); font-weight: 600; }
    .step.on i { background: var(--accent); }
    .step.done i { background: #10b981; }
    .btns { display: flex; flex-wrap: wrap; gap: 6px; }
    button.b { border: 1px solid var(--border); border-radius: 8px; padding: 6px 11px; cursor: pointer; font: 600 12px system-ui, sans-serif; color: var(--text); background: var(--btn); }
    button.b:hover { background: var(--btnh); }
    button.b.p { color: #fff; background: var(--accent); border-color: transparent; }
    kbd { font: 600 10.5px system-ui; padding: 0 4px; border-radius: 4px; border: 1px solid var(--border); background: var(--btn); }
  </style>
  <div class="card">
    <div class="row"><img class="logo" alt=""><div><div class="title">Zurp Chat Extractor</div><div class="sub" data-r="sub"></div></div><button class="x" title="Hide" data-r="x">×</button></div>
    <div class="count"><span class="num" data-r="num">0</span><span class="unit">messages</span></div>
    <div class="status" data-r="status">Starting…</div>
    <div class="track"><div class="bar" data-r="bar"></div></div>
    <div class="steps" data-r="steps">
      <div class="step on"><i>1</i>Load</div><div class="step"><i>2</i>Rewind</div><div class="step"><i>3</i>Copy</div><div class="step"><i>4</i>Save</div>
    </div>
    <div class="btns" data-r="btns"></div>
  </div>`;
  document.documentElement.appendChild(overlay);
  const R = (n) => shadow.querySelector(`[data-r="${n}"]`);
  shadow.querySelector(".logo").src = iconURL;
  R("sub").textContent = MODE === "pick" ? "Pick mode" : "Exporting your " + SITE.name + " chat";
  const ui = { status: R("status"), bar: R("bar"), btns: R("btns"), num: R("num"), steps: Array.from(R("steps").children), card: shadow.querySelector(".card") };
  R("x").onclick = () => { if (window.__FC_RUNNING) { overlay.style.opacity = ".0"; overlay.style.pointerEvents = "none"; setTimeout(() => { overlay.style.opacity = ""; overlay.style.pointerEvents = ""; }, 6000); } else overlay.remove(); };
  function button(label, onClick, primary) {
    const b = document.createElement("button");
    b.className = "b" + (primary ? " p" : "");
    b.textContent = label;
    b.onclick = onClick;
    ui.btns.appendChild(b);
  }
  button("Cancel", () => { cancelled = true; if (pickCleanup) pickCleanup(); else setStatus("Cancelling…"); });
  let shownNum = 0, targetNum = 0, stage = 0;
  function animateNum() {
    if (shownNum === targetNum) return;
    shownNum += Math.max(1, Math.ceil((targetNum - shownNum) / 6)) * Math.sign(targetNum - shownNum);
    if (Math.abs(targetNum - shownNum) < 1) shownNum = targetNum;
    ui.num.textContent = shownNum.toLocaleString();
    requestAnimationFrame(animateNum);
  }
  function setCount(n) { if (n > targetNum || n === 0) { targetNum = n; requestAnimationFrame(animateNum); } }
  function setStage(n) {
    stage = Math.max(stage, n);
    ui.steps.forEach((el, i) => { el.className = "step" + (i < stage ? " done" : i === stage ? " on" : ""); if (i < stage) el.querySelector("i").textContent = "✓"; });
  }
  function setStatus(t, pct) {
    if (/Scrolling up|Downloading|Finding your workspace|Getting your session/i.test(t)) setStage(1);
    if (/Copying|copied|Embedding/i.test(t)) setStage(2);
    if (/^Saving/i.test(t)) setStage(3);
    const m = t.match(/([\d,]+)\s+(?:messages|so far)/i) || t.match(/Copying messages… ([\d,]+)/);
    if (m) setCount(parseInt(m[1].replace(/,/g, ""), 10));
    ui.status.textContent = t.replace(/\n?\d[\d,]* messages (loaded )?so far/i, "").replace(/Copying messages… [\d,]+ so far/, "Copying every message…");
    if (typeof pct === "number") ui.bar.style.width = Math.max(3, Math.min(100, pct)) + "%";
  }
  function sparkle() {}
  function finish(msg, isError, extra = [], count) {
    window.__FC_RUNNING = false;
    ui.bar.style.width = "100%";
    if (isError) ui.bar.classList.add("err");
    else { setStage(4); if (count) { targetNum = count; animateNum(); } sparkle(); R("sub").textContent = `Saved your ${SITE.name} chat`; }
    ui.status.textContent = msg;
    ui.btns.innerHTML = "";
    extra.forEach(([l, f, p]) => button(l, f, p));
    button("Close", () => overlay.remove());
    if (!isError) setTimeout(() => { overlay.style.transition = "opacity .5s, transform .5s"; overlay.style.opacity = "0"; overlay.style.transform = "translateY(10px)"; setTimeout(() => overlay.remove(), 600); }, 7000);
  }

  // ---------------------------------------------------------------- reading messages
  const findGroups = () => (SITE ? SITE.find(SITE.root()) : []).filter((g) => g.elements.length && g.elements[0] !== overlay);

  // Text with line breaks for block elements (p, li, div…) and <br>
  const BLOCK = /^(P|DIV|LI|UL|OL|H[1-6]|PRE|BLOCKQUOTE|TR|TABLE|SECTION|ARTICLE|HEADER|FOOTER)$/;
  function blockText(root) {
    let out = "";
    (function walk(n) {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) out += c.data;
        else if (c.nodeType === 1) {
          if (c.tagName === "BR") { out += "\n"; continue; }
          const block = BLOCK.test(c.tagName);
          if (block && out && !out.endsWith("\n")) out += "\n";
          walk(c);
          if (block && !out.endsWith("\n")) out += "\n";
        }
      }
    })(root);
    return out.replace(/\n{3,}/g, "\n\n").trim();
  }

  function stripSkip(clone) {
    clone.querySelectorAll(SITE.skip).forEach((n) => n.remove());
    return clone;
  }

  // Clean HTML for the PDF: no UI controls, math back to TeX, plain code blocks, absolute links.
  function cleanClone(el) {
    const c = el.cloneNode(true);
    c.querySelectorAll(".katex-display, .katex").forEach((k) => {
      if (!c.contains(k)) return;
      const tex = k.querySelector('annotation[encoding="application/x-tex"]');
      if (!tex) return;
      const display = k.classList.contains("katex-display");
      const r = document.createElement(display ? "div" : "span");
      r.className = display ? "math-block" : "math-inline";
      r.textContent = tex.textContent.trim();
      k.replaceWith(r);
    });
    c.querySelectorAll("pre").forEach((pre) => {
      const code = pre.querySelector("code") || pre;
      const lang = ((code.className || "") + " " + (pre.className || "")).match(/language-([\w+#.-]+)/);
      const np = document.createElement("pre"), nc = document.createElement("code");
      nc.textContent = code.textContent;
      if (lang) np.setAttribute("data-lang", lang[1]);
      np.appendChild(nc);
      pre.replaceWith(np);
    });
    stripSkip(c);
    c.querySelectorAll("img").forEach((img) => {
      const abs = img.src;
      if (/^(https?:|data:image\/)/i.test(abs)) img.setAttribute("src", abs); else img.remove();
    });
    c.querySelectorAll("a[href]").forEach((a) => a.setAttribute("href", a.href));
    c.querySelectorAll("*").forEach((n) => {
      for (const a of Array.from(n.attributes))
        if (!["href", "src", "alt", "colspan", "rowspan", "data-lang", "class", "start"].includes(a.name)) n.removeAttribute(a.name);
      if (n.hasAttribute("class") && !/^(math-block|math-inline)$/.test(n.getAttribute("class"))) n.removeAttribute("class");
    });
    return c;
  }

  const plainDiv = (text) => { const d = document.createElement("div"); d.className = "user-text"; d.textContent = text; return d.outerHTML; };

  function bodiesOf(el, sel) {
    if (!sel) return [];
    const own = el.matches(sel) ? [el] : [];
    return FCSites.outermost(own.concat(qsa(sel, el))).filter((b) => b === el || !b.parentElement.closest(SITE.skip));
  }

  function extract(group) {
    const { role, elements } = group;
    if (SITE.prepare) SITE.prepare(group);
    let html = "", text = "";
    if (role === "user" && !SITE.richUser) {
      const parts = elements.map((el) => {
        const bodies = bodiesOf(el, SITE.userBody);
        const src = bodies.length === 1 ? bodies[0] : el;
        return blockText(stripSkip(src.cloneNode(true)));
      });
      text = parts.filter(Boolean).join("\n\n").trim();
      html = plainDiv(text);
    } else {
      const bodies = [];
      elements.forEach((el) => {
        const b = bodiesOf(el, role === "user" ? SITE.userBody : SITE.assistantBody).filter((x) => !(SITE.id === "deepseek" && x.closest(".ds-think-content")));
        bodies.push(...(b.length ? b : [el]));
      });
      html = bodies.map((b) => cleanClone(b).innerHTML).join("<hr>");
      text = bodies.map((b) => blockText(stripSkip(b.cloneNode(true)))).join("\n\n").trim();
      // a media-only bubble (photo, sticker…) has no text body: don't fall back to the whole bubble's UI text
      if (SITE.multiSender && !elements.some((el) => bodiesOf(el, role === "user" ? SITE.userBody : SITE.assistantBody).length)) { html = ""; text = ""; }
    }
    const imgs = [];
    elements.forEach((el) => qsa("img", el).forEach((img) => {
      if ((img.naturalWidth || img.width || 0) > 40 && /^(https?:|blob:|data:image)/.test(img.src) && !img.closest(SITE.skip) && !html.includes(img.src)) imgs.push(img.src);
    }));
    const images = [...new Set(imgs)];
    const meta = SITE.meta ? SITE.meta(group, chatTitleCache || (chatTitleCache = chatTitle())) : {};
    if (!text && !images.length && meta.placeholder) { text = meta.placeholder; html = plainDiv(text); }
    else if (meta.placeholder && !/^\[(Sticker|Video)\]$/.test(meta.placeholder) && !text.includes(meta.placeholder.slice(1, -1))) { text = meta.placeholder + (text ? "\n" + text : ""); html = plainDiv(meta.placeholder) + html; }
    if (!text && !images.length) return null;
    const m = { role, html, text, images };
    if (meta.sender) m.sender = meta.sender;
    if (meta.time) m.time = meta.time;
    if (meta.timeText) m.timeText = meta.timeText;
    if (meta.forwarded) m.forwarded = meta.forwarded;
    return m;
  }

  let chatTitleCache = "";
  // Stable keys: site IDs when available, otherwise per-element IDs that survive re-rendering.
  const nodeIds = new WeakMap(), hashOwners = new Map();
  function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
  function keyOf(group, text) {
    if (group.id) return group.id;
    const el = group.elements[0];
    if (nodeIds.has(el)) return nodeIds.get(el);
    const h = group.role + ":" + hash(text.slice(0, 4000)) + ":" + text.length;
    const owners = hashOwners.get(h) || [];
    let id;
    const free = owners.find((o) => { const n = o.ref.deref(); return !n || !n.isConnected; });
    if (free) { id = free.id; free.ref = new WeakRef(el); }
    else { id = h + "#" + owners.length; owners.push({ id, ref: new WeakRef(el) }); hashOwners.set(h, owners); }
    nodeIds.set(el, id);
    return id;
  }

  function collectInto(map) {
    for (const g of findGroups()) {
      const m = extract(g);
      if (!m) continue;
      const k = keyOf(g, m.text);
      const prev = map.get(k);
      if (!prev) map.set(k, m);
      else if (m.text.length > prev.text.length || m.html.length > prev.html.length) map.set(k, m);
    }
  }

  function getScroller() {
    if (SITE.smart) { const s = SITE.getScroller(); if (s) return s; }
    if (SITE && SITE.scroller) {
      const s = qsa(SITE.scroller, SITE.root()).find((e) => e.scrollHeight > e.clientHeight + 20 && /(auto|scroll|overlay)/.test(getComputedStyle(e).overflowY));
      if (s) return s;
    }
    const first = findGroups()[0];
    let el = (first && first.elements[0]) || SITE?.root().querySelector?.("main") || document.querySelector("main");
    while (el && el !== document.body && el !== document.documentElement) {
      const s = getComputedStyle(el);
      if (/(auto|scroll|overlay)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 20) return el;
      el = el.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  function pageErrorText() {
    const t = ((document.querySelector("main") || document.body).innerText || "").slice(0, 5000);
    const m = t.match(/(unable to load conversation[^\n]*|conversation not found[^\n]*|something went wrong[^\n]*|error loading[^\n]*|chat not found[^\n]*)/i);
    return m ? m[1].trim() : "";
  }

  function diagnostics() {
    const c = (s) => { try { return document.querySelectorAll(s).length; } catch (_) { return "err"; } };
    const lines = [
      "Zurp Chat Extractor diagnostics (no chat text included)",
      "site: " + (SITE ? SITE.id : "unknown") + " · host: " + location.hostname,
      "path: " + location.pathname.replace(/[0-9a-z]{8,}(-[0-9a-z-]+)?/gi, "<id>"),
      "groups found: " + findGroups().length,
    ];
    const probes = {
      chatgpt: ["[data-message-author-role]", "[data-turn-key]", "[data-user-message-bubble]", "[data-talvt-turn-state]", '[data-testid^="conversation-turn"]', "[data-turn]", "[data-app-shell-active-page]", ".markdown", ".whitespace-pre-wrap", ".thread-scroll-container"],
      claude: ['[data-testid="user-message"]', ".font-claude-response", ".font-claude-message", ".standard-markdown", ".progressive-markdown", "[data-test-render-count]"],
      gemini: ["user-query", "model-response", "message-content", ".conversation-container", "infinite-scroller", ".query-text"],
      grok: [".message-bubble", ".items-end", ".items-start", '[id^="response-"]', ".response-content-markdown"],
      deepseek: [".ds-message", ".ds-markdown", ".ds-think-content", "[data-virtual-list-item-key]"],
      telegram: [".bubble[data-mid]", ".bubble.is-out", ".bubble.service", ".bubbles .scrollable-y", ".translatable-message", ".Message[data-message-id]", ".Message.own", ".MessageList", ".text-content", ".message-title-name", ".peer-title"],
    }[SITE ? SITE.id : "chatgpt"] || [];
    probes.forEach((p) => lines.push(p + ": " + c(p)));
    try {
      const r = SITE.smart ? SITE.recipe : self.ZurpSmart && ZurpSmart.detect({});
      const d = (e) => e ? e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + Array.from(e.classList).slice(0, 3).map((x) => "." + x).join("") : "-";
      lines.push("mode: " + (SITE.smart ? "smart" : "tuned") + (usedSmart ? " (fallback)" : ""), "smart list: " + (r ? `${d(r.list)} depth ${r.depth} · ${r.count} items · scroller ${d(r.scroller)}` : "none"));
    } catch (_) {}
    lines.push("main: " + c("main") + " · article: " + c("article"), "page text length: " + (document.body.innerText || "").length, "page error: " + (pageErrorText() || "none"));
    return lines.join("\n");
  }

  // the tuned reader found nothing (the site probably changed its layout): read the page with Smart mode instead
  function switchToSmart(recipe) {
    const base = SITE;
    SITE = FCSites.smartSite({ id: base.id, name: base.name, kind: base.kind || "ai", area: base.area, titleSuffix: base.titleSuffix, titleSelectors: base.titleSelectors });
    SITE.minWidthFrac = 0.4;
    if (recipe) SITE.setRecipe(recipe);
    usedSmart = true;
  }
  async function waitForMessages(maxSeconds) {
    const start = Date.now();
    let smartHits = 0;
    while ((Date.now() - start) / 1000 < maxSeconds) {
      if (cancelled) throw new Error("Cancelled");
      if (findGroups().length) { await sleep(1500); return; }
      if (!SITE.smart && Date.now() - start > 6000 && self.ZurpSmart) {
        const r = ZurpSmart.detect({ minWidthFrac: 0.4, area: SITE.area });
        smartHits = r && r.count >= 4 ? smartHits + 1 : 0;
        if (smartHits >= 3) { switchToSmart(r); setStatus("Using Smart mode for this page…", 12); await sleep(800); return; }
      }
      const err = pageErrorText();
      if (err && Date.now() - start > 8000) throw new Error(`${SITE.name} shows: "${err}"`);
      const s = Math.round((Date.now() - start) / 1000);
      setStatus(`Waiting for the chat to load… ${s}s\n(Huge chats can take a minute or two.)`, 3 + (s / maxSeconds) * 10);
      await sleep(1000);
    }
    throw new Error("No chat messages found on this page.");
  }

  async function blobToDataURL(blob) {
    return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
  }
  async function inlineImages(messages) {
    const all = [];
    messages.forEach((m) => (m.images || []).forEach((src, i) => all.push({ m, i })));
    let done = 0, bytes = 0;
    for (const it of all) {
      if (cancelled) return;
      if (bytes < 60 * 1048576) {
        try {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 8000);
          const r = await fetch(it.m.images[it.i], { signal: ctrl.signal, credentials: "include" });
          clearTimeout(t);
          if (r.ok) { const b = await r.blob(); if (b.size < 6 * 1048576) { it.m.images[it.i] = await blobToDataURL(b); bytes += b.size; } }
        } catch (_) {}
      }
      done++;
      setStatus(`Embedding images… ${done}/${all.length}`, 92 + (done / all.length) * 6);
    }
  }

  // ---------------------------------------------------------------- scroll mode
  async function runScroll() {
    await waitForMessages(150);
    // Phase 1: scroll to the very top until no older messages load any more
    let lastH = -1, lastFirst = null, lastCount = -1, stable = 0, round = 0;
    const TOP_STABLE = SITE.topStable || 5;
    while (stable < TOP_STABLE && round < 20000) {
      if (cancelled) throw new Error("Cancelled");
      round++;
      const sc = getScroller();
      sc.scrollTop = 0;
      sc.dispatchEvent(new Event("scroll", { bubbles: true }));
      await sleep(stable === 0 ? 900 : 700);
      const gs = findGroups();
      const first = gs[0] ? gs[0].id || (gs[0].elements[0].textContent || "").slice(0, 200) : null;
      const h = getScroller().scrollHeight;
      if (h === lastH && first === lastFirst && gs.length === lastCount && getScroller().scrollTop <= 2) stable++;
      else stable = 0;
      lastH = h; lastFirst = first; lastCount = gs.length;
      setStatus(`Scrolling up to the first message…\n${gs.length} messages loaded so far`, Math.min(30, 13 + round / 10));
    }
    // Phase 2: does the site remove off-screen messages (virtualised list)?
    const map = new Map();
    collectInto(map);
    const firstEl = (findGroups()[0] || { elements: [] }).elements[0];
    const countTop = findGroups().length;
    const sc0 = getScroller();
    sc0.scrollTop = sc0.scrollHeight;
    await sleep(1000);
    const virtualised = !firstEl || !firstEl.isConnected || findGroups().length !== countTop;
    if (!virtualised) {
      collectInto(map);
    } else {
      let sc = getScroller();
      sc.scrollTop = 0;
      await sleep(900);
      let stuck = 0, guard = 0;
      while (guard++ < 500000) {
        if (cancelled) throw new Error("Cancelled");
        sc = getScroller();
        collectInto(map);
        setStatus(`Copying messages… ${map.size} so far`, 30 + (sc.scrollTop / Math.max(1, sc.scrollHeight - sc.clientHeight)) * 55);
        if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4) {
          await sleep(SITE.bottomWait || 1000);
          sc = getScroller();
          collectInto(map);
          if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4) break;
        }
        const prev = sc.scrollTop;
        sc.scrollTop = prev + Math.max(200, Math.floor(sc.clientHeight * 0.75));
        await sleep(300);
        if (Math.abs(sc.scrollTop - prev) < 2) { if (++stuck >= 6) break; await sleep(700); } else stuck = 0;
      }
      collectInto(map);
    }
    setStatus(`${map.size} messages copied.`, 88);
    return Array.from(map.values());
  }
  async function runScrollWithFallback() {
    let msgs = [];
    try { msgs = await runScroll(); }
    catch (e) { if (SITE.smart || e.message === "Cancelled") throw e; }
    if (!msgs.length && !SITE.smart) {
      setStatus("Trying Smart mode…", 12);
      switchToSmart(null);
      msgs = await runScroll();
    }
    // chat apps only show a name on the first message of a run: carry it to the following ones
    if (SITE.inheritSender) {
      let last = "";
      msgs.forEach((m) => { if (m.role === "user") { last = ""; return; } if (m.sender) last = m.sender; else if (last) m.sender = last; });
    }
    return msgs;
  }

  // ---------------------------------------------------------------- pick mode
  // The user points at one message; Zurp highlights every message like it and uses that list.
  let pickCleanup = null;
  function pickMessage() {
    return new Promise((resolve, reject) => {
      const layer = document.createElement("div");
      layer.id = "__fc_hl";
      layer.style.cssText = "position:fixed;inset:0;z-index:2147483646;pointer-events:none;";
      document.documentElement.appendChild(layer);
      let opts = null, lastMove = 0, pending = null;
      const inOverlay = (e) => e.composedPath().includes(overlay);
      function draw() {
        layer.innerHTML = "";
        const c = opts && opts.list[opts.index];
        if (!c) { setStatus("Point at any message in the chat, then click it."); return; }
        const els = ZurpSmart.items(c);
        els.forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.bottom < 0 || r.top > innerHeight || !r.width) return;
          const b = document.createElement("div");
          const on = el === c.hit;
          b.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;border-radius:8px;box-sizing:border-box;` +
            (on ? "border:2px solid #4f46e5;background:rgba(79,70,229,.10);" : "border:1px dashed rgba(79,70,229,.65);");
          layer.appendChild(b);
        });
        ui.status.innerHTML = `<b></b> messages look like this one. Click to use them.<br><kbd>↑</kbd> bigger · <kbd>↓</kbd> smaller · <kbd>Esc</kbd> cancel`;
        ui.status.firstChild.textContent = String(els.length);
      }
      function update(target) {
        if (!target || target === layer || target.closest?.("#__fc_overlay")) return;
        opts = ZurpSmart.optionsAt(target, SITE.area);
        draw();
      }
      const onMove = (e) => {
        if (inOverlay(e)) return;
        pending = e.target;
        const now = Date.now();
        if (now - lastMove > 120) { lastMove = now; update(pending); }
      };
      const onScroll = () => draw();
      const onKey = (e) => {
        if (e.key === "Escape") { e.preventDefault(); cleanup(); reject(new Error("Cancelled")); }
        else if (opts && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault(); e.stopPropagation();
          opts.index = Math.max(0, Math.min(opts.list.length - 1, opts.index + (e.key === "ArrowUp" ? -1 : 1)));
          draw();
        } else if (e.key === "Enter" && opts) { e.preventDefault(); choose(); }
      };
      const block = (e) => { if (!inOverlay(e)) { e.preventDefault(); e.stopPropagation(); } };
      const onClick = (e) => {
        if (inOverlay(e)) return;
        e.preventDefault(); e.stopPropagation();
        if (!opts || pending !== e.target) update(e.target);
        choose();
      };
      function choose() {
        const c = opts && opts.list[opts.index];
        if (!c || ZurpSmart.items(c).length < 2) { setStatus("That doesn't look like a chat message. Try another one."); return; }
        cleanup();
        SITE.setRecipe(c);
        SITE.locked = true;
        resolve();
      }
      function cleanup() {
        document.removeEventListener("mousemove", onMove, true);
        document.removeEventListener("click", onClick, true);
        document.removeEventListener("mousedown", block, true);
        document.removeEventListener("mouseup", block, true);
        document.removeEventListener("keydown", onKey, true);
        window.removeEventListener("scroll", onScroll, true);
        layer.remove();
        pickCleanup = null;
      }
      pickCleanup = () => { cleanup(); reject(new Error("Cancelled")); };
      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("click", onClick, true);
      document.addEventListener("mousedown", block, true);
      document.addEventListener("mouseup", block, true);
      document.addEventListener("keydown", onKey, true);
      window.addEventListener("scroll", onScroll, true);
      setStatus("Point at any message in the chat, then click it.", 3);
    });
  }

  // ---------------------------------------------------------------- fast mode
  async function fetchJSON(url, opts, label) {
    let last = 0;
    for (let attempt = 1; attempt <= 4; attempt++) {
      if (cancelled) throw new Error("Cancelled");
      setStatus(`${label} (try ${attempt}/4)\nHuge chats can take a while.`, 10 + attempt * 12);
      try {
        const r = await fetch(url, Object.assign({ credentials: "include" }, opts));
        last = r.status;
        if (r.ok) return await r.json();
        if ([401, 403, 404].includes(r.status)) break;
      } catch (_) { last = "network error"; }
      await sleep(3000 * attempt);
    }
    throw new Error(`the server returned ${last === "network error" ? "a network error" : "HTTP " + last}`);
  }

  async function runFastChatGPT() {
    const id = SITE.conversationId(location);
    if (!id) throw new Error("this page is not a saved conversation");
    setStatus("Getting your session…", 8);
    const sess = await fetch("/api/auth/session", { credentials: "include" }).then((r) => r.json());
    if (!sess || !sess.accessToken) throw new Error("could not read your login session");
    const headers = { Authorization: `Bearer ${sess.accessToken}`, Accept: "application/json", "oai-language": navigator.language || "en-US" };
    const did = (document.cookie.match(/(?:^|;\s*)oai-did=([^;]+)/) || [])[1] || localStorage.getItem("oai-did");
    if (did) headers["oai-device-id"] = decodeURIComponent(did).replace(/"/g, "");
    const conv = await fetchJSON(`/backend-api/conversation/${id}`, { headers }, "Downloading the whole conversation…");
    return { messages: CGPTConvert.toMessages(conv, "chatgpt"), title: conv.title };
  }

  async function runFastClaude() {
    const id = SITE.conversationId(location);
    if (!id) throw new Error("this page is not a saved conversation");
    setStatus("Finding your workspace…", 8);
    let org = decodeURIComponent((document.cookie.match(/(?:^|;\s*)lastActiveOrg=([^;]+)/) || [])[1] || "");
    if (!org) {
      const orgs = await fetchJSON("/api/organizations", {}, "Finding your workspace…");
      org = Array.isArray(orgs) && orgs[0] && orgs[0].uuid;
    }
    if (!org) throw new Error("could not find your Claude workspace");
    const conv = await fetchJSON(`/api/organizations/${org}/chat_conversations/${id}?tree=True&rendering_mode=messages&render_all_tools=true`, {}, "Downloading the whole conversation…");
    return { messages: CGPTConvert.toMessages(conv, "claude"), title: conv.name };
  }

  function chatTitle() {
    const t = (document.title || "").replace(SITE.titleSuffix, "").trim();
    if (t && !new RegExp("^" + SITE.name + "$", "i").test(t)) return t;
    for (const sel of SITE.titleSelectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) return el.textContent.trim();
    }
    return `${SITE.name} conversation`;
  }

  const openImport = () => chrome.runtime.sendMessage({ type: "OPEN_EXPORT_PAGE", import: true });
  const copyDiag = async (ev) => {
    const text = diagnostics();
    try { await navigator.clipboard.writeText(text); ev.target.textContent = "Copied ✓"; } catch (_) { prompt("Copy this text:", text); }
  };

  // ---------------------------------------------------------------- main
  (async () => {
    if (MODE === "pick") {
      try { await pickMessage(); }
      catch (e) { return finish("Export cancelled.", true); }
    }
    const scrollBack = getScroller();
    try {
      let messages, title = chatTitle(), used = MODE;
      if (MODE === "fast" && SITE.fast) {
        try {
          const res = SITE.fast === "claude" ? await runFastClaude() : await runFastChatGPT();
          messages = res.messages;
          if (res.title) title = res.title;
          if (!messages.length) throw new Error("no messages in the response");
        } catch (e) {
          if (e.message === "Cancelled") throw e;
          setStatus(`Fast export failed (${e.message}).\nSwitching to scroll export…`, 15);
          await sleep(2500);
          used = "scroll";
          messages = await runScrollWithFallback();
          await inlineImages(messages);
        }
      } else {
        used = MODE === "pick" ? "pick" : "scroll";
        messages = await runScrollWithFallback();
        await inlineImages(messages);
      }
      if (usedSmart && used === "scroll") used = "smart";
      if (cancelled) throw new Error("Cancelled");
      if (!messages.length) throw new Error("No messages were found.");
      if (typeof SITE.finalize === "function") { try { messages = SITE.finalize(messages) || messages; } catch (e) { /* keep raw messages */ } }
      setStatus(`Saving ${messages.length} messages…`, 98);
      await chrome.storage.local.set({
        cgptExport: {
          title, url: location.href, exportedAt: new Date().toISOString(), mode: used, site: SITE.id, kind: SITE.kind || "ai",
          assistantName: SITE.smart && SITE.kind !== "ai" ? "Them" : SITE.name, sourceName: SITE.name,
          smart: !!SITE.smart, rolesGuessed: !!(SITE.smart && SITE.rolesGuessed), meKnown: SITE.meKnown !== false, messages,
        },
      });
      try {
        const { fcStats } = await chrome.storage.local.get("fcStats");
        const st = fcStats || { chats: 0, messages: 0 };
        await chrome.storage.local.set({ fcStats: { chats: st.chats + 1, messages: st.messages + messages.length } });
      } catch (_) {}
      await chrome.runtime.sendMessage({ type: "OPEN_EXPORT_PAGE" });
      try { scrollBack.scrollTop = scrollBack.scrollHeight; } catch (_) {}
      finish(`All done! Every message from the very first one was saved.\nYour PDF page opened in a new tab.`, false, [], messages.length);
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      if (msg === "Cancelled") return finish("Export cancelled.", true);
      const cat = (FCSites.CATALOG || []).find((c) => c.id === SITE.id);
      const fileHint = cat && cat.file ? `\n\nFor huge chats, ${SITE.name}'s own export file is the most reliable: ${cat.file}. Open it with the button below.` : "";
      const pickAgain = () => { overlay.remove(); window.__FC_MODE = "pick"; chrome.runtime.sendMessage({ type: "ZURP_RERUN", mode: "pick" }); };
      finish("Error: " + msg + fileHint + (MODE !== "pick" ? "\n\nOr try Pick mode: click one message and Zurp finds the rest." : ""), true, [
        ...(MODE !== "pick" ? [["Pick a message", pickAgain, !fileHint]] : []),
        ...(fileHint ? [["Use export file", openImport, true]] : []),
        ["Copy diagnostics", copyDiag],
      ]);
    }
  })();
})();
