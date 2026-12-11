// Zurp Chat Extractor: per-site adapters.
// Every assumption about a site's page structure lives here, so when a site changes its
// layout only this file needs an update. Each adapter returns message "groups":
//   { role: "user" | "assistant", elements: [Element, ...], id: string | null }
self.FCSites = self.FCSites || (() => {
  const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  // keep only elements that are not inside another element of the same list
  const outermost = (els) => els.filter((e) => !els.some((o) => o !== e && o.contains(e)));
  const byDomOrder = (a, b) => (a.elements[0].compareDocumentPosition(b.elements[0]) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
  const BASE_SKIP = "button, svg, script, style, noscript, textarea, input, select, form, [role='button'], .sr-only, [aria-hidden='true'] svg";

  // ------------------------------------------------------------------ ChatGPT
  const CHATGPT = {
    id: "chatgpt",
    name: "ChatGPT",
    match: (h) => /(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/.test(h),
    fast: "chatgpt",
    userBody: ".whitespace-pre-wrap",
    assistantBody: ".markdown, .prose",
    skip: BASE_SKIP + ", [data-code-block-controls], [data-loading-indicator]",
    scroller: ".thread-scroll-container",
    titleSuffix: /\s*[-|–]\s*ChatGPT\s*$/i,
    titleSelectors: ['nav a[aria-current="page"]'],
    // The app keeps other opened chats mounted but hidden; only read the active one.
    root: () => document.querySelector('[data-app-shell-active-page="true"]') || document,
    conversationId: (u) => (u.pathname.match(/\/c\/([0-9a-z-]{8,})/i) || [])[1] || null,
    find(root) {
      // 1) classic markup: [data-message-author-role]
      let els = qsa("[data-message-author-role]", root).filter((e) => !e.parentElement.closest("[data-message-author-role]"));
      if (els.length) {
        const groups = [];
        for (const el of els) {
          const role = el.getAttribute("data-message-author-role");
          if (role !== "user" && role !== "assistant") continue;
          const turn = el.closest('[data-testid^="conversation-turn"]');
          const last = groups[groups.length - 1];
          if (last && last.role === role && turn && last.turn === turn) { last.elements.push(el); continue; }
          groups.push({ role, elements: [el], turn, id: el.getAttribute("data-message-id") ? "m:" + el.getAttribute("data-message-id") : null });
        }
        if (groups.length) return groups;
      }
      // 2) turn-key markup (seen on chatgpt.com from November 2026): one container per prompt/answer pair
      const turns = qsa("[data-turn-key]", root).filter((t) => !t.parentElement.closest("[data-turn-key]"));
      if (turns.length) {
        const groups = [];
        for (const t of turns) {
          const key = t.getAttribute("data-turn-key");
          const user = outermost(qsa("[data-user-message-bubble]", t));
          let asst = [];
          const state = t.querySelector("[data-talvt-turn-state]");
          if (state && !user.some((u) => state.contains(u))) asst = [state];
          else asst = outermost(qsa('[data-content-search-unit-key$=":assistant"], [data-chatgpt-selection-message-id], [data-dil-message-id], [data-markdown-text-style="assistant-message"]', t))
            .filter((el) => !user.some((u) => u.contains(el) || el.contains(u)));
          const parts = [];
          if (user.length) parts.push({ role: "user", elements: user, id: key ? `tk:${key}:u` : null });
          if (asst.length) parts.push({ role: "assistant", elements: asst, id: key ? `tk:${key}:a` : null });
          parts.sort(byDomOrder);
          groups.push(...parts);
        }
        if (groups.length) return groups;
      }
      // 3) conversation-turn containers / data-turn attribute
      els = qsa('[data-testid^="conversation-turn"], [data-turn="user"], [data-turn="assistant"]', root);
      els = outermost(els);
      if (els.length) {
        return els.map((t) => {
          const r = t.getAttribute("data-turn") || (t.querySelector(".markdown, .prose") ? "assistant" : "user");
          const tid = t.getAttribute("data-turn-id") || t.getAttribute("data-testid");
          return { role: r, elements: [t], id: tid ? "t:" + tid + ":" + r : null };
        }).filter((g) => g.role === "user" || g.role === "assistant");
      }
      // 4) generic: answer blocks + user bubbles inside <main>, in page order
      const main = root.querySelector("main") || root;
      const md = outermost(qsa(".markdown", main)).map((n) => ({ role: "assistant", elements: [n], id: null }));
      const us = qsa(".whitespace-pre-wrap", main).filter((n) => !n.closest(".markdown") && !n.closest("form") && !n.closest("nav"))
        .map((n) => ({ role: "user", elements: [n], id: null }));
      return md.concat(us).sort(byDomOrder);
    },
  };

  // ------------------------------------------------------------------ Claude
  const CLAUDE = {
    id: "claude",
    name: "Claude",
    match: (h) => /(^|\.)claude\.ai$/.test(h),
    fast: "claude",
    userBody: null,
    assistantBody: ".standard-markdown, .progressive-markdown",
    skip: BASE_SKIP + ', [data-testid*="action-bar"]',
    scroller: null,
    titleSuffix: /\s*[-|–]\s*Claude\s*$/i,
    titleSelectors: ['[data-testid="chat-menu-trigger"]', '[data-testid="chat-title-button"]'],
    root: () => document,
    conversationId: (u) => (u.pathname.match(/\/chat\/([0-9a-f-]{36})/i) || [])[1] || null,
    find(root) {
      const els = outermost(qsa('[data-testid="user-message"], .font-claude-response, .font-claude-message', root));
      return els.map((el) => ({ role: el.matches('[data-testid="user-message"]') ? "user" : "assistant", elements: [el], id: null }));
    },
  };

  // ------------------------------------------------------------------ Gemini
  const GEMINI = {
    id: "gemini",
    name: "Gemini",
    match: (h) => /(^|\.)gemini\.google\.com$/.test(h),
    fast: null,
    userBody: ".query-text",
    assistantBody: "message-content",
    skip: BASE_SKIP + ", .cdk-visually-hidden, mat-icon, model-thoughts, .response-footer, sources-carousel-inline",
    scroller: "infinite-scroller.chat-history, #chat-history, infinite-scroller",
    titleSuffix: /\s*[-|–]\s*Gemini.*$/i,
    titleSelectors: [".conversation.selected .conversation-title", '[data-test-id="conversation-title"]', ".selected .conversation-title"],
    root: () => document,
    conversationId: (u) => (u.pathname.match(/\/(?:app|gem\/[^/]+)\/([a-z0-9]{8,})/i) || [])[1] || null,
    find(root) {
      return qsa("user-query, model-response", root).map((el) => {
        const role = el.tagName.toLowerCase() === "user-query" ? "user" : "assistant";
        const box = el.closest(".conversation-container[id]");
        return { role, elements: [el], id: box ? `g:${box.id}:${role}` : null };
      });
    },
  };

  // ------------------------------------------------------------------ Grok
  const GROK = {
    id: "grok",
    name: "Grok",
    match: (h) => /(^|\.)grok\.com$/.test(h),
    fast: null,
    userBody: null,
    assistantBody: ".response-content-markdown",
    skip: BASE_SKIP + ", .action-buttons",
    scroller: null,
    titleSuffix: /\s*[-|–]\s*Grok\s*$/i,
    titleSelectors: [],
    root: () => document,
    conversationId: (u) => (u.pathname.match(/\/(?:c|chat)\/([0-9a-z-]{8,})/i) || [])[1] || null,
    find(root) {
      return outermost(qsa(".message-bubble", root)).map((el) => {
        // prompts are right-aligned (items-end), replies left-aligned (items-start)
        const align = el.closest(".items-end, .items-start");
        const role = align && align.classList.contains("items-end") ? "user" : "assistant";
        const holder = el.closest('[id^="response-"]');
        return { role, elements: [el], id: holder ? `x:${holder.id}:${role}` : null };
      });
    },
  };

  // ------------------------------------------------------------------ DeepSeek
  const DEEPSEEK = {
    id: "deepseek",
    name: "DeepSeek",
    match: (h) => /(^|\.)chat\.deepseek\.com$/.test(h),
    fast: null,
    userBody: null,
    assistantBody: ".ds-markdown",
    skip: BASE_SKIP + ", .ds-think-content",
    scroller: null,
    titleSuffix: /\s*[-|–]\s*DeepSeek.*$/i,
    titleSelectors: [],
    root: () => document,
    conversationId: (u) => (u.pathname.match(/\/chat\/s\/([0-9a-z-]{8,})/i) || [])[1] || null,
    find(root) {
      return outermost(qsa(".ds-message", root)).map((el) => {
        const answer = qsa(".ds-markdown", el).some((m) => !m.closest(".ds-think-content"));
        const role = answer ? "assistant" : "user";
        const holder = el.closest("[data-virtual-list-item-key]");
        return { role, elements: [el], id: holder ? `d:${holder.getAttribute("data-virtual-list-item-key")}:${role}` : null };
      });
    },
  };

  // ------------------------------------------------------------------ Telegram Web (web.telegram.org/k and /a)
  // Many senders: groups carry a sender name + timestamp. "user" = your own (outgoing) messages.
  const TG_K_MSG = ".bubble[data-mid]:not(.service):not(.is-date)";
  const TG_A_MSG = ".Message[data-message-id], .Message[id^='message-']";
  const tgText = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const TELEGRAM = {
    id: "telegram",
    name: "Telegram",
    kind: "app",
    match: (h) => /^web\.telegram\.org$/.test(h),
    fast: null,
    richUser: true,              // your own messages keep links / bold too
    multiSender: true,
    topStable: 9,                // Telegram can take a few seconds to load older history
    bottomWait: 2500,
    userBody: ".translatable-message, .message, .text-content",
    assistantBody: ".translatable-message, .message, .text-content",
    skip: BASE_SKIP + ", .time, .time-inner, .MessageMeta, .message-time, .reactions, .Reactions, .reaction, .avatar, .Avatar, .user-avatar, .name, .message-title, .reply, .EmbeddedMessage, .bubble-beside-button, .tgico, .icon, .message-signature, .sticky-date, .service-msg",
    scroller: ".bubbles .scrollable-y, .bubbles-inner, .MessageList",
    titleSuffix: /\s*[-|–]?\s*Telegram( Web)?\s*$/i,
    titleSelectors: [".chat-info .peer-title", ".top .peer-title", ".ChatInfo .fullName", ".ChatInfo .title h3", ".MiddleHeader .fullName", ".MiddleHeader h3"],
    root: () => document,
    conversationId: (u) => (u.hash || "").replace(/^#/, "") || null,
    find(root) {
      const k = qsa(TG_K_MSG, root).filter((el) => !el.closest(".is-sponsored"));
      const els = k.length ? k : qsa(TG_A_MSG, root).filter((el) => !el.classList.contains("ActionMessage"));
      return els.map((el) => {
        const own = el.classList.contains("is-out") || el.classList.contains("own");
        const mid = el.getAttribute("data-mid") || el.getAttribute("data-message-id") || (el.id || "").replace(/^message-/, "");
        return { role: own ? "user" : "assistant", elements: [el], id: mid ? "tg:" + mid : null };
      });
    },
    // sender name, time and a placeholder for media-only messages
    meta(group, chatTitle) {
      const el = group.elements[0];
      const own = group.role === "user";
      let sender = own ? "You" : "";
      if (!own) {
        sender = tgText(el.querySelector(".name .peer-title, .name, .message-title-name, .sender-title, .message-title .title"));
        if (!sender) {
          // later bubbles in a run only show the name on the first bubble of the group
          const grp = el.closest(".bubbles-group, .sender-group-container");
          if (grp) sender = tgText(grp.querySelector(".name .peer-title, .message-title-name, .sender-title"));
          if (!sender && grp) { const av = grp.querySelector(".avatar[data-peer-id], .Avatar[data-peer-id]"); if (av) sender = av.getAttribute("title") || ""; }
        }
        if (!sender) sender = chatTitle || "Them";
        sender = sender.replace(/\s+(admin|owner)$/i, "");
      }
      let time = null, timeText = "";
      const ts = +el.getAttribute("data-timestamp");
      if (ts) time = new Date(ts * 1000).toISOString();
      else {
        const t = tgText(el.querySelector(".message-time, .time-inner, .time .i18n, .time"));
        const dayEl = el.closest(".message-date-group, .bubbles-date-group");
        const day = dayEl ? tgText(dayEl.querySelector(".sticky-date, .service-msg, .is-date")) : "";
        timeText = [day, (t.match(/\d{1,2}:\d{2}(\s?[AP]M)?/i) || [""])[0]].filter(Boolean).join(" · ");
      }
      let placeholder = "";
      if (el.querySelector(".media-sticker-wrapper, .sticker, .StickerView, [class*='sticker']")) placeholder = "[Sticker]";
      else if (el.querySelector(".audio.is-voice, .voice, [class*='voice']")) placeholder = "[Voice message]";
      else if (el.querySelector(".round, .RoundVideo")) placeholder = "[Video message]";
      else if (el.querySelector("video, .media-video, .video-time")) placeholder = "[Video]";
      else if (el.querySelector(".document-name, .File .file-title, .document")) placeholder = "[File: " + tgText(el.querySelector(".document-name, .file-title")) + "]";
      else if (el.querySelector(".poll, .Poll")) placeholder = "[Poll: " + tgText(el.querySelector(".poll-title, .poll-question")) + "]";
      else if (el.querySelector(".geo, .location, .Location")) placeholder = "[Location]";
      else if (el.querySelector(".contact, .Contact")) placeholder = "[Contact]";
      const fwd = tgText(el.querySelector(".is-forwarded .name, .forward-title, .message-title .forward"));
      return { sender, time, timeText, placeholder, forwarded: /forward/i.test(fwd) ? fwd : "" };
    },
  };

  // ------------------------------------------------------------------ hinted profiles
  // Lighter readers built from a few selectors. If the selectors stop matching (the site changed),
  // the engine falls back to Smart mode automatically, so a broken profile never means a failed export.
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
  function hinted(p) {
    return {
      id: p.id, name: p.name, kind: p.kind, fast: null, hinted: true,
      richUser: true, multiSender: !!p.multi, inheritSender: !!p.multi, meKnown: p.meKnown !== false,
      topStable: p.topStable || 6, bottomWait: p.bottomWait || 1500,
      match: p.match,
      userBody: p.body || null, assistantBody: p.body || null,
      skip: BASE_SKIP + (p.skip ? ", " + p.skip : ""),
      scroller: p.scroller || null,
      titleSuffix: p.titleSuffix || new RegExp("\\s*[-|–•·]\\s*" + p.name + ".*$", "i"),
      titleSelectors: p.title || [],
      root: () => document,
      conversationId: (u) => u.pathname + u.hash,
      find(root) {
        const els = outermost(qsa(p.item, root)).filter((e) => !p.not || !e.matches(p.not));
        if (!els.length) return [];
        let ref = null;
        if (p.ownByAlign) { const sc = (p.scroller && document.querySelector(p.scroller)) || els[0].parentElement; ref = sc && sc.getBoundingClientRect(); }
        return els.map((el) => {
          let role;
          if (typeof p.own === "function") role = p.own(el) ? "user" : "assistant";
          else if (p.own) role = el.matches(p.own) || el.querySelector(p.own) ? "user" : "assistant";
          else if (p.ownByAlign && self.ZurpSmart) role = ZurpSmart.sideOf(el, ref) === "right" ? "user" : "assistant";
          else role = "assistant";
          const idv = p.idAttr && (el.getAttribute(p.idAttr) || (el.querySelector(`[${p.idAttr}]`) || { getAttribute: () => null }).getAttribute(p.idAttr));
          return { role, elements: [el], id: idv ? p.id + ":" + idv : null };
        });
      },
      meta: p.meta || (p.multi ? (group, chatTitle) => {
        const el = group.elements[0];
        const own = group.role === "user";
        let sender = own ? "You" : txt(p.sender && el.querySelector(p.sender));
        let time = null, timeText = "";
        const t = p.time && el.querySelector(p.time);
        if (t) {
          const dt = t.getAttribute("datetime") || (t.getAttribute("data-ts") && new Date(+t.getAttribute("data-ts") * 1000).toISOString());
          if (dt && !isNaN(new Date(dt))) time = new Date(dt).toISOString(); else timeText = txt(t);
        }
        return { sender, time, timeText };
      } : null),
    };
  }

  // WhatsApp Web: every message row has data-id="true_…" (sent by you) or "false_…" (received),
  // and its text block carries data-pre-plain-text="[21:15, 31/12/2023] Priya: ".
  const waPre = (el) => { const n = el.querySelector("[data-pre-plain-text]"); return n ? n.getAttribute("data-pre-plain-text") : ""; };
  const WHATSAPP = hinted({
    id: "whatsapp", name: "WhatsApp", kind: "app", multi: true,
    match: (h) => h === "web.whatsapp.com",
    item: "#main [data-id]", not: "[data-id] [data-id]",
    own: (el) => /^true_/.test(el.getAttribute("data-id") || "") || !!el.querySelector(".message-out"),
    idAttr: "data-id",
    body: "[data-pre-plain-text] .selectable-text, .copyable-text .selectable-text",
    skip: ".quoted-mention, [data-icon], [aria-label='Quoted message']",
    title: ["#main header span[dir='auto']", "#main header [title]"],
    titleSuffix: /^\(\d+\)\s*|\s*[-|–]?\s*WhatsApp\s*$/i,
    topStable: 8, bottomWait: 2000,
    meta(group, chatTitle) {
      const el = group.elements[0];
      const own = group.role === "user";
      const m = waPre(el).match(/^\[([^\]]+)\]\s*(.*?):\s*$/);
      let sender = own ? "You" : (m && m[2]) || "";
      if (!sender && !own) { const n = el.querySelector("[data-testid='author'], span[aria-label][dir='auto']"); sender = txt(n); }
      let placeholder = "";
      if (!el.querySelector(".selectable-text")) {
        if (el.querySelector("[data-icon*='audio'], [data-icon*='ptt'], audio")) placeholder = "[Voice message]";
        else if (el.querySelector("[data-icon*='video'], video")) placeholder = "[Video]";
        else if (el.querySelector("[data-icon*='document'], [data-icon*='doc-']")) placeholder = "[Document]";
        else if (el.querySelector("[data-icon*='sticker'], img[alt*='sticker' i]")) placeholder = "[Sticker]";
        else if (!el.querySelector("img")) placeholder = "[Media]";
      }
      return { sender, timeText: m ? m[1] : "", placeholder };
    },
  });
  // "[21:15, 31/12/2023]" / "[9:05 pm, 12/31/23]" / "[2023-12-31 21:15]" -> ISO time.
  // Day/month order is decided once for the whole chat (like the .txt importer).
  function waDates(messages) {
    const parts = messages.map((m) => {
      const t = (m.timeText || "").replace(/[\u202f\u00a0]/g, " ");
      const d = t.match(/(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})/), c = t.match(/(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([ap]\.?\s?m\.?)?/i);
      return d && c ? { d: [+d[1], +d[2], +d[3]], c } : null;
    });
    let order = null;
    for (const p of parts) {
      if (!p) continue;
      if (p.d[0] > 31) { order = "ymd"; break; }
      if (p.d[0] > 12) { order = "dmy"; break; }
      if (p.d[1] > 12) { order = "mdy"; break; }
    }
    order = order || (/^en-(US|PH|CA)$/i.test(navigator.language) ? "mdy" : "dmy");
    messages.forEach((m, i) => {
      const p = parts[i];
      if (!p || m.time) return;
      let [d, mo, y] = order === "ymd" ? [p.d[2], p.d[1], p.d[0]] : order === "mdy" ? [p.d[1], p.d[0], p.d[2]] : p.d;
      if (y < 100) y += 2000;
      let h = +p.c[1];
      const ap = (p.c[4] || "").toLowerCase();
      if (ap.startsWith("p") && h < 12) h += 12;
      if (ap.startsWith("a") && h === 12) h = 0;
      const dt = new Date(y, mo - 1, d, h, +p.c[2], +(p.c[3] || 0));
      if (!isNaN(dt) && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) m.time = dt.toISOString();
    });
    return messages;
  }
  WHATSAPP.finalize = waDates;

  const DISCORD = hinted({
    id: "discord", name: "Discord", kind: "app", multi: true,
    match: (h) => /(^|\.)discord\.com$/.test(h),
    item: "li[id^='chat-messages-']", idAttr: "id",
    body: "[id^='message-content-']:not([class*='repliedTextContent'])",
    sender: "h3 [class*='username'], [id^='message-username-'] [class*='username']",
    time: "time[datetime]",
    skip: "[class*='repliedMessage'], [class*='buttonContainer'], [class*='reactions'], [class*='timestamp'], [class*='edited']",
    scroller: "[class*='messagesWrapper'] [class*='scroller']",
    meKnown: false, titleSuffix: /^Discord\s*\|\s*|\s*[-|]\s*Discord\s*$/i,
  });
  const SLACK = hinted({
    id: "slack", name: "Slack", kind: "app", multi: true,
    match: (h) => h === "app.slack.com",
    item: ".c-virtual_list__item[data-item-key]", not: ":not(:has([data-qa='message-text'], .c-message_kit__blocks))",
    idAttr: "data-item-key",
    body: "[data-qa='message-text'], .c-message_kit__blocks",
    sender: "[data-qa='message_sender_name'], .c-message__sender_button",
    time: "a.c-timestamp[data-ts], [data-ts]",
    scroller: ".c-message_list .c-scrollbar__hider, [data-qa='slack_kit_list']",
    meKnown: false,
  });
  const GMESSAGES = hinted({
    id: "gmessages", name: "Google Messages", kind: "app", multi: true,
    match: (h) => h === "messages.google.com",
    item: "mws-message-wrapper", idAttr: "msg-id",
    own: (el) => el.getAttribute("is-outgoing") === "true",
    body: ".text-msg-content, mws-text-message-part, .text-msg",
    title: ["mws-conversation-header .title", "mws-conversation-header h2", ".title-container h2"],
    titleSuffix: /\s*[-|–]?\s*Messages(\s+for web)?\s*$/i,
    meta: (group, chatTitle) => ({ sender: group.role === "user" ? "You" : chatTitle || "Them" }),
  });
  const LINKEDIN = hinted({
    id: "linkedin", name: "LinkedIn", kind: "app", multi: true,
    match: (h) => /(^|\.)linkedin\.com$/.test(h),
    item: "li.msg-s-message-list__event",
    own: (el) => !!el.querySelector(".msg-s-event-listitem") && !el.querySelector(".msg-s-event-listitem--other"),
    body: ".msg-s-event-listitem__body",
    sender: ".msg-s-message-group__name, .msg-s-message-group__profile-link",
    time: ".msg-s-message-group__timestamp",
    scroller: ".msg-s-message-list",
    title: [".msg-entity-lockup__entity-title", "#thread-detail-jump-target", ".msg-thread__link-to-profile"],
    titleSuffix: /\s*[|–-]\s*LinkedIn.*$|^\(\d+\)\s*|Messaging\s*\|\s*/gi,
  });
  const XDM = hinted({
    id: "x", name: "X (Twitter)", kind: "app", multi: true,
    match: (h) => /(^|\.)(x|twitter)\.com$/.test(h),
    item: "[data-testid='messageEntry']", ownByAlign: true,
    scroller: "[data-testid='DmScrollerContainer'], [data-testid='DmActivityViewport']",
    skip: "[data-testid='DmReactions'], [data-testid='messageReactions']",
    meta: (group, chatTitle) => ({ sender: group.role === "user" ? "You" : chatTitle || "Them" }),
  });
  // AI sites
  const PERPLEXITY = hinted({
    id: "perplexity", name: "Perplexity", kind: "ai",
    match: (h) => /(^|\.)perplexity\.ai$/.test(h),
    item: "[class*='group/query'], div[id^='markdown-content-']", own: "[class*='group/query']",
  });
  const COPILOT = hinted({
    id: "copilot", name: "Copilot", kind: "ai",
    match: (h) => /^copilot\.microsoft\.com$/.test(h),
    item: "[data-content='user-message'], [data-content='ai-message']", own: "[data-content='user-message']",
  });
  const AISTUDIO = hinted({
    id: "aistudio", name: "AI Studio", kind: "ai",
    match: (h) => h === "aistudio.google.com",
    item: "ms-chat-turn", own: (el) => !!el.querySelector("[data-turn-role='User'], .chat-turn-container.user"),
    skip: "ms-thought-chunk, .turn-footer, .actions-container",
  });
  const POE = hinted({
    id: "poe", name: "Poe", kind: "ai",
    match: (h) => /(^|\.)poe\.com$/.test(h),
    item: "[class*='Message_humanMessageBubble'], [class*='Message_botMessageBubble']", own: "[class*='Message_humanMessageBubble']",
  });
  const KIMI = hinted({
    id: "kimi", name: "Kimi", kind: "ai",
    match: (h) => /(^|\.)kimi\.(com|ai)$|(^|\.)kimi\.moonshot\.cn$/.test(h),
    item: ".segment-user, .segment-assistant, .chat-content-item-user, .chat-content-item-assistant",
    own: ".segment-user, .chat-content-item-user",
  });

  // Smart-mode sites: no fixed rules, just a name, kind and (optionally) the page area that holds the chat
  const smartProfile = (id, name, kind, match, area) => ({ id, name, kind, match, area, smartOnly: true });
  const SMART_SITES = [
    smartProfile("mistral", "Le Chat", "ai", (h) => h === "chat.mistral.ai"),
    smartProfile("metaai", "Meta AI", "ai", (h) => /(^|\.)meta\.ai$/.test(h)),
    smartProfile("qwen", "Qwen", "ai", (h) => /^chat\.qwen\.ai$|^tongyi\.aliyun\.com$/.test(h)),
    smartProfile("huggingchat", "HuggingChat", "ai", (h, p) => h === "huggingface.co" && /^\/chat/.test(p || "")),
    smartProfile("notebooklm", "NotebookLM", "ai", (h) => h === "notebooklm.google.com"),
    smartProfile("duckai", "Duck.ai", "ai", (h, p) => h === "duck.ai" || (h === "duckduckgo.com" && /ia=chat/.test(p || ""))),
    smartProfile("characterai", "Character.AI", "ai", (h) => /(^|\.)character\.ai$/.test(h)),
    smartProfile("pi", "Pi", "ai", (h) => h === "pi.ai"),
    smartProfile("zai", "Z.ai", "ai", (h) => h === "chat.z.ai"),
    smartProfile("instagram", "Instagram", "app", (h) => /(^|\.)instagram\.com$/.test(h), "[role='main']"),
    smartProfile("messenger", "Messenger", "app", (h, p) => /(^|\.)messenger\.com$/.test(h) || (/(^|\.)facebook\.com$/.test(h) && /^\/messages/.test(p || "")), "[role='main']"),
    smartProfile("teams", "Microsoft Teams", "app", (h) => /^teams\.(microsoft|live|cloud\.microsoft)\.com$|^teams\.cloud\.microsoft$/.test(h)),
    smartProfile("googlechat", "Google Chat", "app", (h) => h === "chat.google.com"),
    smartProfile("snapchat", "Snapchat", "app", (h, p) => h === "web.snapchat.com" || (h === "www.snapchat.com" && /^\/web/.test(p || ""))),
    smartProfile("reddit", "Reddit Chat", "app", (h) => h === "chat.reddit.com"),
  ];

  // Smart site object (unknown pages, smart-only profiles, and the automatic fallback)
  function smartSite(base) {
    base = base || {};
    const host = (base.host || location.hostname).replace(/^www\./, "");
    const pretty = host.split(".").slice(-2, -1)[0] || host;
    let recipe = null;
    const S = {
      id: base.id || "smart", name: base.name || (pretty.charAt(0).toUpperCase() + pretty.slice(1)), kind: base.kind || "chat",
      smart: true, area: base.area || null, fast: null, richUser: true,
      multiSender: false, rolesGuessed: true, topStable: 7, bottomWait: 1800,
      match: () => false, userBody: null, assistantBody: null,
      skip: BASE_SKIP + ", [data-zurp-skip]",
      scroller: null,
      titleSuffix: base.titleSuffix || new RegExp("\\s*[-|–•·]\\s*" + (base.name || pretty) + ".*$", "i"),
      titleSelectors: base.titleSelectors || ["h1", "header h2", "[role='main'] h2"],
      root: () => document,
      conversationId: (u) => u.pathname + u.hash,
      get recipe() { return recipe; },
      setRecipe(r) { recipe = r; },
      getScroller() { return recipe && recipe.scroller && recipe.scroller.isConnected ? recipe.scroller : null; },
      find() {
        if (!self.ZurpSmart) return [];
        let els = ZurpSmart.items(recipe);
        if (!els.length && !S.locked) { recipe = ZurpSmart.detect({ area: S.area, minWidthFrac: S.minWidthFrac || 0 }); els = ZurpSmart.items(recipe); }
        if (!els.length) return [];
        const ref = recipe.list.getBoundingClientRect();
        const rs = els.map((el) => ZurpSmart.roleOf(el, ref, S.kind));
        if (rs.some((r) => r.sure)) S.rolesGuessed = false;
        else if (S.kind !== "app") {
          // AI-style pages without bubbles: formatted answers vs. plain prompts
          const md = els.map((el) => ZurpSmart.looksMarkdown(el));
          if (md.some(Boolean) && md.some((x) => !x)) rs.forEach((r, i) => { if (r.role !== "system") r.role = md[i] ? "assistant" : "user"; });
        }
        return els.map((el, i) => ({ role: rs[i].role, elements: [el], id: null }));
      },
      prepare(group) { group.__time = ZurpSmart.takeTime(group.elements[0]); },
      meta(group) { return { timeText: group.__time || "" }; },
    };
    return S;
  }

  const ALL = [CHATGPT, CLAUDE, GEMINI, GROK, DEEPSEEK, PERPLEXITY, COPILOT, AISTUDIO, POE, KIMI,
               TELEGRAM, WHATSAPP, DISCORD, SLACK, GMESSAGES, LINKEDIN, XDM];
  function detect(hostname, pathname) {
    const h = hostname || location.hostname, p = pathname != null ? pathname : location.pathname + location.search;
    return ALL.find((s) => s.match(h, p)) || null;
  }
  // what the popup shows: a tuned reader, a smart profile, or plain Smart mode
  function describe(hostname, pathname) {
    const full = detect(hostname, pathname);
    if (full) return { id: full.id, name: full.name, kind: full.kind || "ai", mode: "tuned", fast: !!full.fast };
    const sp = SMART_SITES.find((s) => s.match(hostname, pathname));
    if (sp) return { id: sp.id, name: sp.name, kind: sp.kind, mode: "smart", area: sp.area };
    return { id: "smart", name: null, kind: "chat", mode: "smart" };
  }
  function siteFor(loc, forceSmart) {
    const full = detect(loc.hostname, loc.pathname + loc.search);
    if (full && !forceSmart) return full;
    const sp = SMART_SITES.find((s) => s.match(loc.hostname, loc.pathname + loc.search));
    const base = sp || full;
    return smartSite(base ? { id: base.id, name: base.name, kind: base.kind || "ai", area: base.area, titleSuffix: base.titleSuffix, titleSelectors: base.titleSelectors } : { host: loc.hostname });
  }

  // Everything Zurp knows about, for the popup and the "Supported apps" page.
  // method: tuned = dedicated reader · smart = automatic reader. file = official export file Zurp can open.
  const CATALOG = [
    { id: "chatgpt", name: "ChatGPT", kind: "ai", url: "https://chatgpt.com/", method: "tuned", fast: true, file: "Settings → Data controls → Export data" },
    { id: "claude", name: "Claude", kind: "ai", url: "https://claude.ai/", method: "tuned", fast: true, file: "Settings → Privacy → Export data" },
    { id: "gemini", name: "Gemini", kind: "ai", url: "https://gemini.google.com/", method: "tuned" },
    { id: "grok", name: "Grok", kind: "ai", url: "https://grok.com/", method: "tuned" },
    { id: "deepseek", name: "DeepSeek", kind: "ai", url: "https://chat.deepseek.com/", method: "tuned", file: "Settings → Data → Export data" },
    { id: "perplexity", name: "Perplexity", kind: "ai", url: "https://www.perplexity.ai/", method: "tuned" },
    { id: "copilot", name: "Microsoft Copilot", kind: "ai", url: "https://copilot.microsoft.com/", method: "tuned" },
    { id: "aistudio", name: "Google AI Studio", kind: "ai", url: "https://aistudio.google.com/", method: "tuned" },
    { id: "poe", name: "Poe", kind: "ai", url: "https://poe.com/", method: "tuned" },
    { id: "kimi", name: "Kimi", kind: "ai", url: "https://www.kimi.com/", method: "tuned" },
    { id: "mistral", name: "Mistral Le Chat", kind: "ai", url: "https://chat.mistral.ai/", method: "smart" },
    { id: "metaai", name: "Meta AI", kind: "ai", url: "https://www.meta.ai/", method: "smart" },
    { id: "qwen", name: "Qwen", kind: "ai", url: "https://chat.qwen.ai/", method: "smart" },
    { id: "huggingchat", name: "HuggingChat", kind: "ai", url: "https://huggingface.co/chat/", method: "smart" },
    { id: "notebooklm", name: "NotebookLM", kind: "ai", url: "https://notebooklm.google.com/", method: "smart" },
    { id: "duckai", name: "Duck.ai", kind: "ai", url: "https://duck.ai/", method: "smart" },
    { id: "characterai", name: "Character.AI", kind: "ai", url: "https://character.ai/", method: "smart" },
    { id: "pi", name: "Pi", kind: "ai", url: "https://pi.ai/", method: "smart" },
    { id: "zai", name: "Z.ai", kind: "ai", url: "https://chat.z.ai/", method: "smart" },
    { id: "whatsapp", name: "WhatsApp", kind: "app", url: "https://web.whatsapp.com/", method: "tuned", file: "Chat → ⋮ → More → Export chat (phone or WhatsApp Web)" },
    { id: "telegram", name: "Telegram", kind: "app", url: "https://web.telegram.org/k/", method: "tuned", file: "Telegram Desktop → chat → ⋮ → Export chat history" },
    { id: "instagram", name: "Instagram", kind: "app", url: "https://www.instagram.com/direct/inbox/", method: "smart", file: "Accounts Center → Download your information → Messages → JSON" },
    { id: "messenger", name: "Messenger", kind: "app", url: "https://www.messenger.com/", method: "smart", file: "Download your information → Messages → JSON (+ secure storage download)" },
    { id: "discord", name: "Discord", kind: "app", url: "https://discord.com/app", method: "tuned", file: "Settings → Data & Privacy → Request data (your messages only)" },
    { id: "slack", name: "Slack", kind: "app", url: "https://app.slack.com/", method: "tuned", file: "Workspace admin → Import/Export → Export" },
    { id: "gmessages", name: "Google Messages (SMS)", kind: "app", url: "https://messages.google.com/web/", method: "tuned" },
    { id: "linkedin", name: "LinkedIn", kind: "app", url: "https://www.linkedin.com/messaging/", method: "tuned", file: "Settings → Data privacy → Get a copy of your data → Messages" },
    { id: "x", name: "X (Twitter) DMs", kind: "app", url: "https://x.com/messages", method: "tuned", file: "Settings → Your account → Download an archive" },
    { id: "teams", name: "Microsoft Teams", kind: "app", url: "https://teams.live.com/", method: "smart", file: "Personal: teams.live.com/dataexport (or Skype export)" },
    { id: "googlechat", name: "Google Chat", kind: "app", url: "https://chat.google.com/", method: "smart", file: "Google Takeout → Google Chat" },
    { id: "snapchat", name: "Snapchat", kind: "app", url: "https://web.snapchat.com/", method: "smart", file: "accounts.snapchat.com → My Data (saved chats only)" },
    { id: "reddit", name: "Reddit Chat", kind: "app", url: "https://chat.reddit.com/", method: "smart" },
  ];

  return { ALL, CATALOG, SMART_SITES, detect, describe, siteFor, smartSite, qsa, outermost };
})();
