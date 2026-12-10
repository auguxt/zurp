// Zurp Chat Extractor: turns conversation data (from a site's web API or from an official
// "Export data" file) into a simple list of messages:
//   { role: "user"|"assistant", markdown, text, html: null, images: [], time }
// Supported: ChatGPT (mapping tree), Claude (chat_messages), DeepSeek (mapping + fragments).
self.CGPTConvert = self.CGPTConvert || (() => {
  function cleanMarkdown(s) {
    return String(s || "")
      .replace(/\ue200[^\ue201]*\ue201/g, "") // ChatGPT citation markers
      .replace(/[\ue200-\ue2ff]/g, "")
      .trim();
  }
  const toISO = (t) => {
    if (t == null || t === "") return null;
    const d = typeof t === "number" ? new Date(t * (t < 1e12 ? 1000 : 1)) : new Date(t);
    return isNaN(d) ? null : d.toISOString();
  };
  function push(out, role, text, time) {
    text = cleanMarkdown(text);
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.role === role && role === "assistant") {
      last.markdown += "\n\n" + text;
      last.text += "\n\n" + text;
    } else {
      out.push({ role, markdown: role === "assistant" ? text : null, text, html: null, images: [], time: toISO(time) });
    }
  }

  // --- tree helpers (ChatGPT / DeepSeek "mapping") ---
  const nodeTime = (n) => {
    const m = n && n.message;
    if (!m) return 0;
    if (typeof m.create_time === "number") return m.create_time;
    const t = Date.parse(m.inserted_at || m.create_time || "");
    return isNaN(t) ? 0 : t / 1000;
  };
  function chainFromMapping(conv) {
    const map = conv.mapping || {};
    let leaf = conv.current_node && map[conv.current_node] ? conv.current_node : null;
    if (!leaf) {
      let bestT = -1;
      for (const [id, n] of Object.entries(map)) {
        if (n.children && n.children.length) continue;
        const t = nodeTime(n);
        if (t >= bestT) { bestT = t; leaf = id; }
      }
    }
    const chain = [], seen = new Set();
    let id = leaf;
    while (id && map[id] && !seen.has(id)) { seen.add(id); chain.push(map[id]); id = map[id].parent; }
    return chain.reverse();
  }

  // --- ChatGPT ---
  function fromChatGPT(conv) {
    const out = [];
    for (const n of chainFromMapping(conv)) {
      const msg = n.message;
      if (!msg || !msg.author) continue;
      const role = msg.author.role;
      if (role !== "user" && role !== "assistant") continue;
      if (msg.metadata && msg.metadata.is_visually_hidden_from_conversation) continue;
      if (msg.recipient && msg.recipient !== "all") continue; // tool calls
      const c = msg.content || {};
      if (!["text", "multimodal_text"].includes(c.content_type)) continue;
      let text = "", imgs = 0;
      for (const p of c.parts || []) {
        if (typeof p === "string") text += (text ? "\n" : "") + p;
        else if (p && (p.content_type === "image_asset_pointer" || p.asset_pointer)) imgs++;
      }
      if (imgs) text = (text ? text + "\n\n" : "") + `*[${imgs} image${imgs > 1 ? "s" : ""}]*`;
      push(out, role, text, msg.create_time);
    }
    return out;
  }

  // --- DeepSeek (mapping whose messages have "fragments") ---
  function fromDeepSeek(conv) {
    const out = [];
    for (const n of chainFromMapping(conv)) {
      const msg = n.message;
      if (!msg) continue;
      const time = msg.inserted_at || msg.create_time;
      if (Array.isArray(msg.fragments)) {
        for (const f of msg.fragments) {
          const type = String(f.type || "").toUpperCase();
          if (type === "REQUEST") push(out, "user", f.content, time);
          else if (type === "RESPONSE") push(out, "assistant", f.content, time);
          // THINK / SEARCH fragments are the model's internal steps: skipped
        }
      } else if (msg.author || msg.role) {
        const role = (msg.author && msg.author.role) || msg.role;
        if (role === "user" || role === "assistant") push(out, role, msg.content && (msg.content.parts || []).join("\n") || msg.content || "", time);
      }
    }
    return out;
  }

  // --- Claude (chat_messages) ---
  function fromClaude(conv) {
    let msgs = Array.isArray(conv.chat_messages) ? conv.chat_messages.slice() : [];
    // Web API returns a tree when edits/retries exist: follow the branch that ends at the current leaf
    const byId = new Map(msgs.map((m) => [m.uuid, m]));
    if (conv.current_leaf_message_uuid && byId.has(conv.current_leaf_message_uuid) && msgs.some((m) => m.parent_message_uuid)) {
      const chain = [], seen = new Set();
      let m = byId.get(conv.current_leaf_message_uuid);
      while (m && !seen.has(m.uuid)) { seen.add(m.uuid); chain.push(m); m = byId.get(m.parent_message_uuid); }
      msgs = chain.reverse();
    } else {
      // export files list messages in order already; only re-sort when every message has an index
      if (msgs.length && msgs.every((m) => typeof m.index === "number")) msgs.sort((a, b) => a.index - b.index);
    }
    const out = [];
    for (const m of msgs) {
      const role = m.sender === "human" || m.sender === "user" ? "user" : m.sender === "assistant" ? "assistant" : null;
      if (!role) continue;
      let text = "";
      if (Array.isArray(m.content) && m.content.length) {
        text = m.content.filter((p) => p && p.type === "text" && p.text).map((p) => p.text).join("\n\n");
      }
      if (!text) text = m.text || "";
      const files = [].concat(m.attachments || [], m.files || [], m.files_v2 || []).map((f) => f && (f.file_name || f.name)).filter(Boolean);
      if (files.length) text = (text ? text + "\n\n" : "") + files.map((f) => `*[file: ${f}]*`).join("  ");
      push(out, role, text, m.created_at);
    }
    return out;
  }


  // --- Telegram Desktop export (result.json: one chat, or a full-account export with chats.list) ---
  const escH = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function tgEntitiesToHTML(text) {
    if (typeof text === "string") return { html: escH(text).replace(/\n/g, "<br>"), plain: text };
    if (!Array.isArray(text)) return { html: "", plain: "" };
    let html = "", plain = "";
    for (const part of text) {
      if (typeof part === "string") { html += escH(part).replace(/\n/g, "<br>"); plain += part; continue; }
      const t = part.text || "", e = escH(t).replace(/\n/g, "<br>");
      plain += t;
      switch (part.type) {
        case "bold": html += `<strong>${e}</strong>`; break;
        case "italic": html += `<em>${e}</em>`; break;
        case "underline": html += `<u>${e}</u>`; break;
        case "strikethrough": html += `<s>${e}</s>`; break;
        case "code": html += `<code>${escH(t)}</code>`; break;
        case "pre": html += `<pre${part.language ? ` data-lang="${escH(part.language)}"` : ""}><code>${escH(t)}</code></pre>`; break;
        case "link": html += `<a href="${escH(/^https?:/i.test(t) ? t : "https://" + t)}">${e}</a>`; break;
        case "text_link": html += `<a href="${escH(part.href || "")}">${e}</a>`; break;
        case "email": html += `<a href="mailto:${escH(t)}">${e}</a>`; break;
        case "blockquote": html += `<blockquote>${e}</blockquote>`; break;
        case "spoiler": html += `<span>${e}</span>`; break;
        default: html += e;
      }
    }
    return { html, plain };
  }
  function tgMediaLabel(m) {
    if (m.photo) return "[Photo]";
    switch (m.media_type) {
      case "sticker": return `[Sticker${m.sticker_emoji ? " " + m.sticker_emoji : ""}]`;
      case "voice_message": return "[Voice message]";
      case "video_message": return "[Video message]";
      case "video_file": return "[Video]";
      case "animation": return "[GIF]";
      case "audio_file": return `[Audio${m.title ? ": " + m.title : ""}]`;
    }
    if (m.file || m.file_name) return `[File: ${m.file_name || String(m.file).split("/").pop()}]`;
    if (m.poll) return `[Poll: ${m.poll.question || ""}]`;
    if (m.location_information) return "[Location]";
    if (m.contact_information) return "[Contact]";
    return "";
  }
  function fromTelegram(conv) {
    const me = conv.__me || (conv.type === "saved_messages" ? "*" : null);
    const other = conv.type === "personal_chat" && conv.id != null ? "user" + conv.id : null;
    const out = [];
    for (const m of conv.messages || []) {
      if (m.type !== "message") continue;
      const { html: body, plain } = tgEntitiesToHTML(m.text);
      const media = tgMediaLabel(m);
      if (!plain.trim() && !media) continue;
      const fromId = m.from_id || m.actor_id || "";
      const mine = me === "*" || (me ? fromId === me : other ? fromId !== other : false);
      let html = "";
      if (m.forwarded_from) html += `<div class="tg-fwd">Forwarded from ${escH(m.forwarded_from)}</div>`;
      if (media) html += `<div class="tg-media">${escH(media)}</div>`;
      html += body;
      const ts = m.date_unixtime ? new Date(+m.date_unixtime * 1000) : new Date(m.date);
      out.push({
        role: mine ? "user" : "assistant",
        sender: mine ? "You" : (m.from || conv.name || "Unknown"),
        markdown: null, html, text: (media ? media + (plain ? "\n" : "") : "") + plain,
        images: [], time: isNaN(ts) ? null : ts.toISOString(),
      });
    }
    return out;
  }
  // Telegram Desktop HTML export (messages.html, messages2.html, …) → a telegram-style conv object
  function telegramConvFromHTML(htmlTexts) {
    const msgs = [];
    let name = "", lastFrom = "";
    htmlTexts.forEach((t) => {
      const doc = new DOMParser().parseFromString(t, "text/html");
      if (!name) name = (doc.querySelector(".page_header .text.bold, .page_header .text") || {}).textContent?.trim() || "Telegram chat";
      doc.querySelectorAll(".history .message").forEach((el) => {
        if (el.classList.contains("service")) return;
        const from = el.querySelector(".from_name");
        if (from) lastFrom = from.childNodes[0] ? from.childNodes[0].textContent.trim() : from.textContent.trim();
        const dateTitle = (el.querySelector(".date.details, .pull_right.date") || {}).title || "";
        // "05.01.2023 10:00:00 UTC+05:30"
        const dm = dateTitle.match(/(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2})(?: UTC([+-]\d{2}):?(\d{2}))?/);
        const date = dm ? `${dm[3]}-${dm[2]}-${dm[1]}T${dm[4]}:${dm[5]}:${dm[6]}${dm[7] ? dm[7] + ":" + dm[8] : ""}` : null;
        const textEl = el.querySelector(".body > .text, .text");
        let media = "";
        if (el.querySelector(".media_photo, .photo_wrap")) media = "[Photo]";
        else if (el.querySelector(".media_voice_message")) media = "[Voice message]";
        else if (el.querySelector(".media_video, .video_file_wrap")) media = "[Video]";
        else if (el.querySelector(".sticker_wrap, .media_sticker")) media = "[Sticker]";
        else if (el.querySelector(".media_file, .media_document")) media = "[File: " + ((el.querySelector(".media_file .title, .media .title") || {}).textContent || "").trim() + "]";
        const fwd = el.querySelector(".forwarded .from_name");
        msgs.push({ type: "message", from: lastFrom, date, __html: textEl ? textEl.innerHTML.trim() : "", __text: textEl ? textEl.textContent.trim() : "", __media: media, forwarded_from: fwd ? fwd.childNodes[0]?.textContent.trim() : undefined });
      });
    });
    return { name, type: "telegram_html", messages: msgs, __fromHtml: true };
  }
  function fromTelegramHTML(conv) {
    // without user IDs the HTML export can't tell which messages are yours: everyone is shown by name
    const me = conv.__meName || null;
    return conv.messages.filter((m) => m.__text || m.__media).map((m) => {
      const d = m.date ? new Date(m.date) : null;
      const mine = me && m.from === me;
      return {
        role: mine ? "user" : "assistant", sender: mine ? "You" : m.from || "Unknown", markdown: null,
        html: (m.forwarded_from ? `<div class="tg-fwd">Forwarded from ${escH(m.forwarded_from)}</div>` : "") + (m.__media ? `<div class="tg-media">${escH(m.__media)}</div>` : "") + m.__html,
        text: (m.__media ? m.__media + "\n" : "") + m.__text, images: [], time: d && !isNaN(d) ? d.toISOString() : null,
      };
    });
  }

  function detectFormat(conv) {
    if (!conv) return null;
    if (conv.__fromHtml) return "telegram_html";
    if (Array.isArray(conv.messages) && (conv.type || conv.messages.some((m) => m && m.type === "message" && ("from" in m || "date" in m)))) return "telegram";
    if (Array.isArray(conv.chat_messages)) return "claude";
    if (conv.mapping) {
      for (const n of Object.values(conv.mapping)) if (n && n.message && Array.isArray(n.message.fragments)) return "deepseek";
      return "chatgpt";
    }
    return null;
  }
  const NAMES = { chatgpt: "ChatGPT", claude: "Claude", deepseek: "DeepSeek", telegram: "Telegram", telegram_html: "Telegram" };

  function toMessages(conv, format) {
    const f = format || detectFormat(conv);
    if (f === "claude") return fromClaude(conv);
    if (f === "telegram") return fromTelegram(conv);
    if (f === "telegram_html") return fromTelegramHTML(conv);
    if (f === "deepseek") return fromDeepSeek(conv);
    return fromChatGPT(conv);
  }
  function info(conv) {
    const f = detectFormat(conv);
    const size = f === "claude" ? (conv.chat_messages || []).length : /^telegram/.test(f) ? (conv.messages || []).length : Object.keys(conv.mapping || {}).length;
    const msgs = conv.messages || [];
    const lastTg = /^telegram/.test(f) && msgs.length ? (msgs[msgs.length - 1].date_unixtime ? +msgs[msgs.length - 1].date_unixtime : msgs[msgs.length - 1].date) : null;
    return {
      format: f,
      assistantName: NAMES[f] || "AI",
      title: conv.title || conv.name || "Untitled",
      id: conv.conversation_id || conv.uuid || conv.id || "",
      updated: toISO(lastTg || conv.update_time || conv.updated_at || conv.create_time || conv.created_at || conv.inserted_at),
      size,
    };
  }
  return { toMessages, detectFormat, info, cleanMarkdown, telegramConvFromHTML };
})();
