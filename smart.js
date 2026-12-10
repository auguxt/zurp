// Zurp Smart mode: finds the message list on ANY chat page without site-specific rules.
//   detect()        → best "recipe" for the page: { scroller, root, list, depth, score, count }
//   detect({near})  → same, but only lists that contain the clicked element (Pick mode)
//   items(recipe)   → the message elements for a recipe (re-read on every call, survives virtual lists)
//   roleOf(el, ...) → "user" | "assistant" | "system", from page hints, alignment and structure
self.ZurpSmart = self.ZurpSmart || (() => {
  const EXCL = 'script,style,noscript,template,svg,canvas,iframe,button,input,textarea,select,nav,aside,footer,form,' +
    '[role="navigation"],[role="banner"],[role="search"],[role="complementary"],[role="toolbar"],[role="menu"],[role="menubar"],' +
    '[contenteditable="true"],[contenteditable=""],[aria-hidden="true"],#__fc_overlay,#__fc_hl';
  const TIME_ONLY = /^\s*(\d{1,2}[:.]\d{2}(?::\d{2})?(\s?[ap]\.?\s?m\.?)?|today|yesterday|now|\d+\s?(s|m|h|d|min|mins|hr|hrs)( ago)?)\s*[✓✔︎]*\s*$/i;
  const qsa = (s, r = document) => Array.from(r.querySelectorAll(s));

  // ---------------------------------------------------------------- measuring
  // characters of visible-ish text per element (buttons, nav, input boxes… count as 0); images count a little
  function measure(root) {
    const len = new Map();
    (function walk(el) {
      let n = 0;
      for (let c = el.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) n += c.data.replace(/\s+/g, "").length;
        else if (c.nodeType === 1) {
          if (c.matches(EXCL) || c.hidden) { len.set(c, 0); continue; }
          if (c.tagName === "IMG") { const w = c.width || 0; len.set(c, w > 60 ? 20 : 0); n += len.get(c); continue; }
          n += walk(c);
        }
      }
      len.set(el, n);
      return n;
    })(root);
    return len;
  }
  const hasContent = (e) => !e.matches(EXCL) && (/\S/.test(e.textContent || "") || !!e.querySelector("img"));

  // scrollable areas that could hold a chat (plus the page itself)
  function regions(area) {
    const bases = area ? qsa(area) : [];
    if (!bases.length) bases.push(document.body);
    const out = [];
    const seen = new Set();
    for (const b of bases) {
      for (const el of [b, ...b.querySelectorAll("*")]) {
        if (seen.has(el)) continue;
        if (el.scrollHeight <= el.clientHeight + 40 || el.clientHeight < 120 || el.clientWidth < 200) continue;
        if (el.closest("#__fc_overlay")) continue;
        if (!/(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)) continue;
        seen.add(el);
        out.push({ scroller: el, root: el });
      }
    }
    const se = document.scrollingElement || document.documentElement;
    // the page itself only counts when it really scrolls, or when there is nothing else
    if (!out.length || se.scrollHeight > se.clientHeight + 40) out.push({ scroller: se, root: area && bases[0] !== document.body ? bases[0] : document.body, page: true });
    return out;
  }
  function visibleWidth(r) {
    if (r.page) return innerWidth;
    const b = r.root.getBoundingClientRect();
    return Math.max(0, Math.min(b.right, innerWidth) - Math.max(b.left, 0));
  }

  // walk down while one child holds (almost) all of the text
  function spine(root, len) {
    const chain = [root];
    let node = root;
    for (let i = 0; i < 40; i++) {
      const total = len.get(node) || 0;
      if (!total) break;
      const kids = Array.from(node.children).filter((c) => (len.get(c) || 0) > 0);
      const big = kids.find((c) => len.get(c) >= 0.85 * total);
      if (kids.length === 1 || (kids.length <= 2 && big)) { node = big || kids[0]; chain.push(node); } else break;
    }
    return chain;
  }
  function levels(L, len, maxD = 6) {
    const out = [];
    let cur = [L];
    for (let d = 0; d < maxD; d++) {
      const next = [];
      for (const e of cur) for (const c of e.children) if (len ? (len.get(c) || 0) > 0 : hasContent(c)) next.push(c);
      if (!next.length) break;
      out.push(next);
      cur = next;
    }
    return out;
  }
  function tokens(e) {
    const t = ["<" + e.tagName];
    for (const c of e.classList) t.push("." + c);
    const r = e.getAttribute("role"); if (r) t.push("r:" + r);
    const id = e.getAttribute("data-testid"); if (id) t.push("t:" + id.replace(/\d+/g, ""));
    return t;
  }
  function scoreSet(S, total, len) {
    const count = S.length;
    if (count < 2) return 0;
    let sum = 0, frag = 0;
    const tok = new Map();
    for (const e of S) {
      const l = len.get(e) || 0;
      sum += l;
      if (l <= 3 || TIME_ONLY.test(e.textContent || "")) frag++;
      for (const k of new Set(tokens(e))) tok.set(k, (tok.get(k) || 0) + 1);
    }
    const coverage = Math.min(1, sum / Math.max(1, total));
    let share = 0, tagShare = 0;
    for (const [k, v] of tok) { if (k[0] === "<") tagShare = Math.max(tagShare, v / count); else share = Math.max(share, v / count); }
    const uni = Math.max(share, 0.6 * tagShare);
    let ovl = 0, n = 0, prev = null;
    for (const e of S.slice(0, 300)) {
      const r = e.getBoundingClientRect();
      if (!r.height) continue;
      n++;
      if (prev && Math.min(r.bottom, prev.bottom) - Math.max(r.top, prev.top) > 0.5 * Math.min(r.height, prev.height)) ovl++;
      prev = r;
    }
    const ovr = n ? ovl / n : 0;
    return Math.pow(coverage, 3) * Math.log2(1 + count) * (0.5 + 0.5 * uni) * Math.pow(1 - frag / count, 2) * Math.pow(1 - ovr, 2);
  }
  const absDepth = (e) => { let d = 0; while (e && (e = e.parentElement)) d++; return d; };

  // ---------------------------------------------------------------- detection
  function candidates({ area, minWidthFrac = 0, near } = {}) {
    const out = [];
    const regs = regions(area);
    const scrollers = regs.filter((r) => !r.page).map((r) => r.scroller);
    // a "message" never contains a whole scroll area (that would be a page column, not a message)
    const holdsScroller = (S, own) => S.some((e) => scrollers.some((sc) => sc !== own && (e === sc || e.contains(sc))));
    for (const r of regs) {
      if (near && !r.root.contains(near)) continue;
      const vw = visibleWidth(r);
      if (vw < 200 || vw < minWidthFrac * innerWidth) continue;
      const len = measure(r.root);
      const total = len.get(r.root) || 0;
      if (total < 15) continue;
      let chain;
      if (near) { chain = []; for (let e = near; e && e !== r.root.parentElement; e = e.parentElement) chain.unshift(e); }
      else chain = spine(r.root, len);
      const weight = Math.sqrt(vw / innerWidth);
      chain.forEach((L) => {
        levels(L, len).forEach((S, d) => {
          let hit = null;
          if (near) { hit = S.find((e) => e.contains(near)); if (!hit) return; }
          if (holdsScroller(S, r.scroller)) return;
          const s = scoreSet(S, total, len);
          if (s > 0) out.push({ scroller: r.scroller, root: r.root, page: !!r.page, list: L, depth: d, count: S.length, score: s * weight, hit, abs: absDepth(S[0]) });
        });
      });
    }
    return out;
  }
  function pick(cands) {
    if (!cands.length) return null;
    const max = Math.max(...cands.map((c) => c.score));
    // among (nearly) equal scores take the outermost: the whole message, not a piece of it
    return cands.filter((c) => c.score >= 0.93 * max).sort((a, b) => a.abs - b.abs || b.score - a.score)[0];
  }
  function detect(opts = {}) { return pick(candidates(opts)); }
  // Pick mode: every distinct "message size" around the clicked element, outermost first
  function optionsAt(el, area) {
    const cands = candidates({ near: el, area });
    const byHit = new Map();
    for (const c of cands) { const k = c.hit; if (!byHit.has(k) || byHit.get(k).score < c.score) byHit.set(k, c); }
    const list = Array.from(byHit.values()).filter((c) => c.count >= 2).sort((a, b) => a.abs - b.abs);
    const best = pick(list);
    return { list, index: Math.max(0, list.indexOf(best)) };
  }

  function items(recipe) {
    if (!recipe || !recipe.list || !recipe.list.isConnected) return [];
    const lv = levels(recipe.list, null, recipe.depth + 1);
    return (lv[recipe.depth] || []).filter((e) => e.id !== "__fc_overlay");
  }

  // ---------------------------------------------------------------- who wrote it?
  const OWN = new Set(["out", "outgoing", "own", "mine", "self", "sent", "me", "my", "user", "human", "right", "query", "prompt", "question", "is-out", "message-out", "from-me", "user-message", "human-message", "request", "outbound", "sender", "is-own", "is-mine", "you"]);
  const OTHER = new Set(["in", "incoming", "received", "other", "others", "bot", "assistant", "ai", "model", "answer", "response", "left", "reply", "is-in", "message-in", "ai-message", "bot-message", "assistant-message", "inbound", "receiver", "chatbot", "is-other", "them"]);
  const OWN_SUB = /(human|outgoing|usermessage|user-message|user_message|fromme|sentmessage|ownmessage|selfmessage)/i;
  const OTHER_SUB = /(assistant|incoming|botmessage|bot-message|bot_message|aimessage|ai-message|ai_message|modelresponse|model-response|receivedmessage)/i;
  const ROLE_ATTRS = ["data-role", "data-author", "data-author-role", "data-message-author-role", "data-sender", "data-from", "data-turn", "data-turn-role", "data-is-user", "data-content", "data-testid", "data-message-role", "data-type"];
  function hintsOf(el) {
    let own = 0, other = 0;
    const nodes = [el, ...Array.from(el.children), ...Array.from(el.children).flatMap((c) => Array.from(c.children))].slice(0, 40);
    for (const n of nodes) {
      for (const c of n.classList) {
        const k = c.toLowerCase();
        if (OWN.has(k)) own += 2; else if (OTHER.has(k)) other += 2;
        else if (OWN_SUB.test(k)) own++; else if (OTHER_SUB.test(k)) other++;
      }
      for (const a of ROLE_ATTRS) {
        const v = (n.getAttribute(a) || "").toLowerCase();
        if (!v) continue;
        if (a === "data-is-user") { if (v === "true") own += 3; else other += 3; continue; }
        if (/(^|[^a-z])(user|human|me|self|outgoing|sent|you)([^a-z]|$)/.test(v)) own += 3;
        else if (/(assistant|bot|model|ai|incoming|received|gpt|response|answer)/.test(v)) other += 3;
      }
      const al = (n.getAttribute("aria-label") || "").toLowerCase();
      if (al) { if (/^(you said|you sent|message from you|your message|sent by you)/.test(al)) own += 3; else if (/(said|sent by|message from)/.test(al)) other += 1; }
    }
    return { own, other };
  }
  // where the text actually sits inside the list: "right", "left", "center" or "full"
  function sideOf(el, ref) {
    if (!ref || !ref.width) return "full";
    let l = Infinity, r = -Infinity, n = 0;
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (/\S/.test(t.data) && !(t.parentElement && t.parentElement.closest(EXCL)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
    const range = document.createRange();
    for (let t = tw.nextNode(); t && n < 40; t = tw.nextNode()) {
      range.selectNodeContents(t);
      for (const b of range.getClientRects()) { if (!b.width) continue; l = Math.min(l, b.left); r = Math.max(r, b.right); n++; }
    }
    el.querySelectorAll("img").forEach((img) => { const b = img.getBoundingClientRect(); if (b.width > 60) { l = Math.min(l, b.left); r = Math.max(r, b.right); } });
    if (!isFinite(l)) return "full";
    const W = ref.width, lg = (l - ref.left) / W, rg = (ref.right - r) / W;
    if (lg > 0.2 && rg < 0.12 && rg < lg * 0.5) return "right";
    if (lg > 0.25 && rg > 0.25 && Math.abs(lg - rg) < 0.08) return "center";
    if (rg > 0.2 && lg < 0.12) return "left";
    return "full";
  }
  const looksMarkdown = (el) => !!el.querySelector("pre, ol, ul, table, h1, h2, h3, h4, blockquote, .markdown, .prose, [class*='markdown'], [class*='Markdown']") || el.querySelectorAll("p").length >= 2;

  // kind: "ai" | "app" | "chat"
  function roleOf(el, ref, kind) {
    const h = hintsOf(el);
    if (h.own > h.other) return { role: "user", sure: true };
    if (h.other > h.own) return { role: "assistant", sure: true };
    const side = sideOf(el, ref);
    const len = (el.textContent || "").trim().length;
    if (side === "center" && len < 100) return { role: "system", sure: true };
    if (side === "right") return { role: "user", sure: true };
    if (side === "left") return { role: "assistant", sure: kind !== "ai" };
    if (kind === "ai") return { role: looksMarkdown(el) ? "assistant" : "user", sure: false };
    return { role: "assistant", sure: false };
  }

  // time stamps such as "10:21 PM" inside a message: returns the text and marks the element so it is left out
  function takeTime(el) {
    let found = "";
    for (const n of el.querySelectorAll("time, span, div, small")) {
      if (n.children.length > 2) continue;
      const t = (n.textContent || "").trim();
      if (t.length > 12 || !/\d/.test(t) || !TIME_ONLY.test(t)) continue;
      if (!found) found = (n.getAttribute("datetime") && n.tagName === "TIME") ? n.getAttribute("datetime") : t.replace(/[✓✔︎\s]+$/g, "");
      n.setAttribute("data-zurp-skip", "1");
    }
    return found;
  }

  return { detect, optionsAt, items, roleOf, sideOf, takeTime, hintsOf, looksMarkdown, EXCL };
})();
