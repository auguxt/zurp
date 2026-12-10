// Zurp importers: open official export files from many apps, 100% locally in the browser.
// Accepts loose files, whole folders, .zip archives (opened in place, no unzipping needed) and .tar archives.
// Every importer returns "conversations":
//   { info: { format, assistantName, title, id, updated, size }, site, source, meKnown, build: async () => messages }
// and every message is { role: "user"|"assistant"|"system", sender, from, text, html, markdown, images, time }.
self.ZurpImport = self.ZurpImport || (() => {
  // ================================================================ archives
  const u16 = (dv, o) => dv.getUint16(o, true), u32 = (dv, o) => dv.getUint32(o, true);
  const u64 = (dv, o) => dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 4294967296;
  const base = (p) => p.split("/").pop();
  const dir = (p) => p.split("/").slice(0, -1).join("/");
  function vfile(path, size, getBlob, container) {
    let memo = null;
    const blob = () => (memo = memo || Promise.resolve(getBlob()));
    return { path: path.replace(/\\/g, "/"), name: base(path.replace(/\\/g, "/")), size, container: container || "", blob, text: async () => (await blob()).text() };
  }
  async function readZip(file) {
    const tailLen = Math.min(file.size, 65557 + 20);
    const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
    let eocd = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error(`${file.name} is not a valid ZIP file`);
    let cdSize = u32(tail, eocd + 12), cdOff = u32(tail, eocd + 16);
    if (cdOff === 0xffffffff || cdSize === 0xffffffff) {           // ZIP64 (exports over 4 GB)
      const loc = eocd - 20;
      if (loc >= 0 && u32(tail, loc) === 0x07064b50) {
        const recOff = u64(tail, loc + 8);
        const rec = new DataView(await file.slice(recOff, recOff + 56).arrayBuffer());
        if (u32(rec, 0) === 0x06064b50) { cdSize = u64(rec, 40); cdOff = u64(rec, 48); }
      }
    }
    const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
    const utf8 = new TextDecoder();
    const out = [];
    let p = 0;
    while (p + 46 <= cd.byteLength && u32(cd, p) === 0x02014b50) {
      const method = u16(cd, p + 10);
      let csize = u32(cd, p + 20), usize = u32(cd, p + 24), off = u32(cd, p + 42);
      const nl = u16(cd, p + 28), xl = u16(cd, p + 30), cl = u16(cd, p + 32);
      const name = utf8.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl));
      for (let x = p + 46 + nl, xe = x + xl; x + 4 <= xe;) {
        const id = u16(cd, x), sz = u16(cd, x + 2);
        if (id === 1) {
          let q = x + 4;
          if (usize === 0xffffffff) { usize = u64(cd, q); q += 8; }
          if (csize === 0xffffffff) { csize = u64(cd, q); q += 8; }
          if (off === 0xffffffff) { off = u64(cd, q); q += 8; }
        }
        x += 4 + sz;
      }
      if (!name.endsWith("/") && !/(^|\/)__MACOSX\//.test(name)) {
        const e = { method, csize, off };
        out.push(vfile(name, usize, async () => {
          const h = new DataView(await file.slice(e.off, e.off + 30).arrayBuffer());
          const start = e.off + 30 + u16(h, 26) + u16(h, 28);
          const raw = file.slice(start, start + e.csize);
          if (e.method === 0) return raw;
          if (e.method === 8) return new Response(raw.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
          throw new Error(`${name} uses an unsupported ZIP compression`);
        }, file.name));
      }
      p += 46 + nl + xl + cl;
    }
    return out;
  }
  async function readTar(file) {
    const out = [];
    const dec = new TextDecoder();
    let pos = 0, longName = null;
    while (pos + 512 <= file.size) {
      const h = new Uint8Array(await file.slice(pos, pos + 512).arrayBuffer());
      if (h.every((b) => b === 0)) break;
      const str = (a, b) => dec.decode(h.subarray(a, b)).replace(/\0[\s\S]*$/, "");
      let name = str(0, 100);
      const size = parseInt(str(124, 136).trim() || "0", 8) || 0;
      const type = String.fromCharCode(h[156] || 48);
      const prefix = str(345, 500);
      if (prefix && str(257, 262) === "ustar") name = prefix + "/" + name;
      const start = pos + 512;
      if (type === "L") longName = (await file.slice(start, start + size).text()).replace(/\0[\s\S]*$/, "");
      else {
        if (longName) { name = longName; longName = null; }
        if (type === "0" || type === "7") out.push(vfile(name, size, () => file.slice(start, start + size), file.name));
      }
      pos = start + Math.ceil(size / 512) * 512;
    }
    return out;
  }
  async function expand(files, progress) {
    const out = [];
    for (const f of files) {
      if (/\.zip$/i.test(f.name)) { progress(`Opening ${f.name} (${(f.size / 1048576).toFixed(1)} MB)…`); out.push(...await readZip(f)); }
      else if (/\.tar$/i.test(f.name)) { progress(`Opening ${f.name}…`); out.push(...await readTar(f)); }
      else out.push(vfile(f.webkitRelativePath || f.name, f.size, () => f, ""));
    }
    return out;
  }

  // ================================================================ helpers
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const iso = (d) => (d && !isNaN(d) ? d.toISOString() : null);
  const parseUTC = (s) => { if (!s) return null; const d = new Date(String(s).trim().replace(" UTC", "Z").replace(/^(\d{4}-\d{2}-\d{2}) /, "$1T")); return isNaN(d) ? null : d; };
  // Meta exports store UTF-8 bytes as Latin-1 characters ("Ã°Å¸Ëœâ€š" instead of 😂): undo that
  function fixMeta(s) {
    if (typeof s !== "string" || !/[\u00c2-\u00f4][\u0080-\u00bf]/.test(s)) return s || "";
    for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 255) return s;
    try { return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(s, (c) => c.charCodeAt(0))); } catch (_) { return s; }
  }
  const htmlToText = (h) => { const d = new DOMParser().parseFromString(`<body>${String(h || "").replace(/<br\s*\/?>/gi, "\n")}</body>`, "text/html"); return (d.body.textContent || "").trim(); };
  const msg = (role, sender, text, time, extra = {}) => Object.assign({ role, sender, from: sender, text: text || "", html: null, markdown: null, images: [], time: time || null }, extra);
  const IMG_EXT = /\.(jpe?g|png|gif|webp)$/i;
  // embeds pictures from the archive into the PDF (capped so a huge export can't freeze the page)
  function mediaBudget() { return { left: 80 * 1048576 }; }
  async function embed(vf, budget) {
    if (!vf || !IMG_EXT.test(vf.name) || vf.size > 6 * 1048576 || budget.left < vf.size) return null;
    try {
      const b = await vf.blob();
      budget.left -= b.size;
      const type = /png$/i.test(vf.name) ? "image/png" : /gif$/i.test(vf.name) ? "image/gif" : /webp$/i.test(vf.name) ? "image/webp" : "image/jpeg";
      return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(null); fr.readAsDataURL(new Blob([b], { type })); });
    } catch (_) { return null; }
  }
  function lastN(path, n) { return path.toLowerCase().split("/").slice(-n).join("/"); }
  function mostCommon(arrs) {
    const c = new Map();
    arrs.forEach((a) => new Set(a).forEach((x) => c.set(x, (c.get(x) || 0) + 1)));
    let best = null, n = 0;
    c.forEach((v, k) => { if (v > n) { n = v; best = k; } });
    return { name: best, count: n, total: arrs.length };
  }
  function parseCSV(text) {
    const rows = [];
    let row = [], f = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ",") { row.push(f); f = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
      else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    const head = (rows.shift() || []).map((h) => h.replace(/^\ufeff/, "").trim().toUpperCase());
    return rows.filter((r) => r.length > 1 || r[0]).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] || ""])));
  }
  const conv = (site, source, title, messages, opts = {}) => ({
    site, source, meKnown: opts.meKnown !== false, url: opts.url || `${source} export`,
    info: { format: site, assistantName: source, title: title || "Untitled chat", id: opts.id || "", updated: opts.updated || (messages.length ? messages[messages.length - 1].time : null), size: opts.size || messages.length },
    build: opts.build || (async () => messages),
  });

  // ================================================================ WhatsApp (.txt from phone / WhatsApp Web, or the .zip)
  const WA_TIME = "(\\d{1,2}[:.]\\d{2}(?:[:.]\\d{2})?(?:[\\s\\u202f\\u00a0]*[AaPp]\\.?\\s?[Mm]\\.?)?)";
  const WA_DATE = "(\\d{1,4}[./-]\\d{1,2}[./-]\\d{1,4})";
  const WA_IOS = new RegExp(`^[\\u200e\\u200f]?\\[${WA_DATE},?\\s+${WA_TIME}\\]\\s?(.*)$`);
  const WA_AND = new RegExp(`^[\\u200e\\u200f]?${WA_DATE},?\\s+${WA_TIME}\\s?[-–]\\s(.*)$`);
  const isWhatsApp = (text) => text.slice(0, 6000).split(/\r?\n/).filter((l) => WA_IOS.test(l) || WA_AND.test(l)).length >= 2;
  function waTitle(name, container) {
    const src = [name, container].map((x) => (x || "").replace(/\.(txt|zip)$/i, "")).find((x) => /whatsapp/i.test(x)) || "";
    const m = src.match(/WhatsApp\s+Chat\s*(?:with|-|–|mit|con|avec|com)?\s*(.+)$/i);
    return m ? m[1].trim() : (src || "WhatsApp chat");
  }
  async function parseWhatsApp(vf, media) {
    const text = await vf.text();
    const raw = [];
    for (const line of text.replace(/^\ufeff/, "").split(/\r?\n/)) {
      const m = line.match(WA_IOS) || line.match(WA_AND);
      if (m) raw.push({ d: m[1], t: m[2], rest: m[3] });
      else if (raw.length) raw[raw.length - 1].rest += "\n" + line;
    }
    let order = null;
    for (const r of raw) {
      const p = r.d.split(/[./-]/).map(Number);
      if (p[0] > 31) { order = "ymd"; break; }
      if (p[0] > 12) { order = "dmy"; break; }
      if (p[1] > 12) { order = "mdy"; break; }
    }
    order = order || "dmy";
    const when = (r) => {
      const p = r.d.split(/[./-]/).map(Number);
      let [d, mo, y] = order === "ymd" ? [p[2], p[1], p[0]] : order === "mdy" ? [p[1], p[0], p[2]] : p;
      if (y < 100) y += 2000;
      const s = r.t.replace(/[\u202f\u00a0]/g, " ").toLowerCase();
      const n = s.match(/\d+/g).map(Number);
      let h = n[0];
      if (/p\.?\s?m/.test(s) && h < 12) h += 12;
      if (/a\.?\s?m/.test(s) && h === 12) h = 0;
      return iso(new Date(y, mo - 1, d, h, n[1] || 0, n[2] || 0));
    };
    // "Name: text" (a sender) vs. "Priya added Arun" (a system line)
    const split = raw.map((r) => {
      const rest = r.rest.replace(/^[\u200e\u200f]/, "");
      const i = rest.indexOf(": ");
      return i > 0 && i <= 60 && !rest.slice(0, i).includes("\n") ? { r, who: rest.slice(0, i).replace(/[\u200e\u200f\u202a-\u202e]/g, "").trim(), body: rest.slice(i + 2) } : { r, who: null, body: rest };
    });
    const cnt = new Map();
    split.forEach((x) => x.who && cnt.set(x.who, (cnt.get(x.who) || 0) + 1));
    const title = waTitle(vf.name, vf.container);
    const senders = Array.from(cnt.keys()).filter((k) => cnt.get(k) >= 2 || split.length < 6);
    let me = null;
    if (senders.length === 2 && senders.includes(title)) me = senders.find((s) => s !== title);
    const build = async () => {
      const budget = mediaBudget();
      const out = [];
      for (const x of split) {
        const time = when(x.r);
        let body = x.body.replace(/[\u200e\u200f]/g, "");
        const real = x.who && senders.includes(x.who) && x.who.split(/\s+/).length <= 6;
        if (!real) { out.push(msg("system", "", (x.who ? x.who + ": " : "") + body, time)); continue; }
        const images = [];
        let edited = false;
        body = body.replace(/\s*<(This message was edited|Mensaje editado|Nachricht bearbeitet)>\s*$/i, () => { edited = true; return ""; });
        const files = [];
        body = body.replace(/<attached:\s*([^>]+)>/gi, (_, f) => { files.push(f.trim()); return ""; })
          .replace(/^(\S+\.\w{2,5}) \((file attached|Datei angehängt|archivo adjunto|fichier joint)\)\s*/i, (_, f) => { files.push(f.trim()); return ""; });
        for (const f of files) {
          const vfM = media.get(f.toLowerCase());
          const data = await embed(vfM, budget);
          if (data) images.push(data);
          else body = `[${/\.(opus|m4a|mp3|ogg|aac)$/i.test(f) ? "Voice message" : /\.(mp4|mov|3gp)$/i.test(f) ? "Video" : /\.(webp)$/i.test(f) ? "Sticker" : IMG_EXT.test(f) ? "Photo" : "File: " + f}]` + (body.trim() ? "\n" + body : "");
        }
        body = body.replace(/^<Media omitted>$/i, "[Media]").replace(/^(image|video|audio|sticker|GIF|document) omitted$/i, (_, k) => `[${k[0].toUpperCase() + k.slice(1).toLowerCase()}]`).trim();
        if (edited) body += " (edited)";
        const mine = me && x.who === me;
        out.push(msg(mine ? "user" : "assistant", mine ? "You" : x.who, body, time, { from: x.who, images }));
      }
      return out;
    };
    const last = raw.length ? when(raw[raw.length - 1]) : null;
    return conv("whatsapp", "WhatsApp", title, [], { meKnown: !!me, updated: last, size: raw.length, build, url: "WhatsApp export" });
  }

  // ================================================================ Instagram / Messenger ("Download your information", JSON)
  function metaPlatform(vfs) {
    const hay = vfs.map((v) => (v.container + " " + v.path).toLowerCase()).join(" ");
    if (/instagram/.test(hay)) return { site: "instagram", source: "Instagram" };
    if (/facebook|messenger/.test(hay)) return { site: "messenger", source: "Messenger" };
    return { site: "instagram", source: "Instagram / Messenger" };
  }
  function metaMessage(m, me, media, budget) {
    return (async () => {
      const who = fixMeta(m.sender_name || m.senderName || "");
      let text = fixMeta(m.content != null ? m.content : m.text || "");
      const labels = [];
      const images = [];
      const pics = (m.photos || []).concat(m.gifs || []).concat(m.sticker ? [m.sticker] : []);
      for (const ph of pics) {
        const data = ph && ph.uri ? await embed(media.get(lastN(ph.uri, 3)) || media.get(lastN(ph.uri, 2)), budget) : null;
        if (data) images.push(data); else labels.push(m.sticker === ph ? "[Sticker]" : "[Photo]");
      }
      (m.media || []).forEach(() => labels.push("[Media]"));
      if (m.videos && m.videos.length) labels.push("[Video]");
      if (m.audio_files && m.audio_files.length) labels.push("[Voice message]");
      if (m.files && m.files.length) labels.push("[File]");
      if (m.share && m.share.link) text += (text ? "\n" : "") + m.share.link;
      if (m.call_duration != null) labels.push(`[Call · ${Math.round(m.call_duration / 60)} min]`);
      if (m.is_unsent || m.isUnsent) labels.push("[Unsent message]");
      const body = [...new Set(labels)].join(" ") + (labels.length && text ? "\n" : "") + text;
      if (!body.trim() && !images.length) return null;
      const t = m.timestamp_ms || m.timestamp;
      const mine = me && who === me;
      return msg(mine ? "user" : "assistant", mine ? "You" : who || "Unknown", body, t ? iso(new Date(t)) : null, { from: who, images });
    })();
  }
  async function parseMetaThreads(groups, all, media, profileNames) {
    const plat = metaPlatform(all);
    const threads = [];
    for (const [d, files] of groups) {
      const parts = [];
      for (const f of files) { try { parts.push(JSON.parse(await f.text())); } catch (_) {} }
      if (!parts.length) continue;
      const participants = (parts[0].participants || []).map((p) => fixMeta(typeof p === "string" ? p : p.name));
      const messages = parts.flatMap((p) => p.messages || []);
      threads.push({ d, title: fixMeta(parts[0].title || parts[0].threadName || "") || participants.join(", "), participants, messages });
    }
    // you are the one person who is in every chat (or the name from your profile file)
    let me = profileNames.find((n) => threads.some((t) => t.participants.includes(n))) || null;
    if (!me && threads.length >= 2) { const c = mostCommon(threads.map((t) => t.participants)); if (c.count === c.total) me = c.name; }
    return threads.map((t) => {
      const title = me && t.participants.length === 2 && (!t.title || t.title === t.participants.join(", ")) ? t.participants.find((p) => p !== me) : t.title;
      const sorted = t.messages.slice().sort((a, b) => (a.timestamp_ms || a.timestamp || 0) - (b.timestamp_ms || b.timestamp || 0));
      const lastT = sorted.length ? sorted[sorted.length - 1].timestamp_ms || sorted[sorted.length - 1].timestamp : null;
      return conv(plat.site, plat.source, title, [], {
        meKnown: !!me, size: sorted.length, updated: lastT ? iso(new Date(lastT)) : null, url: `${plat.source} export`,
        build: async () => { const budget = mediaBudget(); const out = []; for (const m of sorted) { const x = await metaMessage(m, me, media, budget); if (x) out.push(x); } return out; },
      });
    });
  }

  // ================================================================ Google Chat (Takeout)
  function gchatDate(s) {
    if (!s) return null;
    const clean = String(s).replace(/[\u202f\u00a0]/g, " ").replace(/^[A-Za-z]+,\s*/, "").replace(/\s+at\s+/, " ");
    const d = new Date(clean);
    return isNaN(d) ? null : d;
  }
  async function parseGoogleChat(groupDirs, byPath, meEmail) {
    const out = [];
    for (const [d, f] of groupDirs) {
      let data, info = {};
      try { data = JSON.parse(await f.text()); } catch (_) { continue; }
      const gi = byPath.get((d + "/group_info.json").toLowerCase());
      if (gi) { try { info = JSON.parse(await gi.text()); } catch (_) {} }
      const members = (info.members || []).filter((m) => !meEmail || m.email !== meEmail).map((m) => m.name).filter(Boolean);
      const title = info.name || members.join(", ") || base(d).replace(/^DM\s+/, "Direct message ");
      const msgs = (data.messages || []).map((m) => {
        const c = m.creator || {};
        const mine = meEmail && c.email === meEmail;
        let text = m.text || "";
        (m.attached_files || []).forEach((a) => (text += (text ? "\n" : "") + `[File: ${a.original_name || a.export_name || "attachment"}]`));
        if (m.deleted_date || m.message_state === "DELETED") text = text || "[Deleted message]";
        return text ? msg(mine ? "user" : "assistant", mine ? "You" : c.name || c.email || "Unknown", text, iso(gchatDate(m.created_date)), { from: c.name || c.email }) : null;
      }).filter(Boolean);
      if (msgs.length) out.push(conv("googlechat", "Google Chat", title, msgs, { meKnown: !!meEmail, url: "Google Takeout" }));
    }
    return out;
  }

  // ================================================================ X (Twitter) archive: direct-messages.js
  async function parseX(files, accountFile) {
    let me = null;
    if (accountFile) { try { const a = JSON.parse((await accountFile.text()).replace(/^[^=]*=\s*/, "")); me = a[0] && a[0].account && a[0].account.accountId; } catch (_) {} }
    const convs = [];
    for (const f of files) {
      let arr;
      try { arr = JSON.parse((await f.text()).replace(/^[^=]*=\s*/, "")); } catch (_) { continue; }
      arr.forEach((x) => x && x.dmConversation && convs.push({ c: x.dmConversation, group: /group/i.test(f.name) }));
    }
    if (!me) { const c = mostCommon(convs.filter((x) => !x.group).map((x) => String(x.c.conversationId || "").split("-"))); if (c.count === c.total && c.total > 1) me = c.name; }
    return convs.map(({ c, group }) => {
      const ids = String(c.conversationId || "").split("-");
      const other = ids.find((i) => i !== me);
      const msgs = (c.messages || []).map((m) => {
        const mc = m.messageCreate;
        if (!mc) return m.joinConversation || m.participantsJoin || m.participantsLeave ? msg("system", "", m.participantsLeave ? "Someone left the conversation" : "Someone joined the conversation", iso(new Date((m.joinConversation || m.participantsJoin || m.participantsLeave).createdAt))) : null;
        let text = mc.text || "";
        (mc.urls || []).forEach((u) => { if (u.url && u.expanded) text = text.split(u.url).join(u.expanded); });
        if (mc.mediaUrls && mc.mediaUrls.length) text = "[Media]" + (text ? "\n" + text : "");
        const mine = me && mc.senderId === me;
        return msg(mine ? "user" : "assistant", mine ? "You" : group ? "User …" + String(mc.senderId).slice(-4) : "Them", text, iso(new Date(mc.createdAt)), { from: mine ? "You" : "User " + mc.senderId });
      }).filter(Boolean).sort((a, b) => String(a.time).localeCompare(String(b.time)));
      return conv("x", "X (Twitter)", c.name || (group ? "Group DM" : `DM with user …${String(other || "").slice(-4)}`), msgs, { meKnown: !!me, url: "X archive", id: c.conversationId });
    });
  }

  // ================================================================ LinkedIn (messages.csv)
  async function parseLinkedIn(f) {
    const rows = parseCSV(await f.text()).filter((r) => r["CONVERSATION ID"] && (r.CONTENT || r.SUBJECT));
    const byConv = new Map();
    rows.forEach((r) => { const k = r["CONVERSATION ID"]; if (!byConv.has(k)) byConv.set(k, []); byConv.get(k).push(r); });
    const c = mostCommon(Array.from(byConv.values()).map((rs) => rs.map((r) => r.FROM)));
    const me = byConv.size >= 2 && c.count === c.total ? c.name : null;
    return Array.from(byConv.entries()).map(([id, rs]) => {
      rs.sort((a, b) => String(a.DATE).localeCompare(String(b.DATE)));
      const others = [...new Set(rs.map((r) => r.FROM).filter((n) => n && n !== me))];
      const msgs = rs.map((r) => {
        const isHtml = /<\/?[a-z][^>]*>/i.test(r.CONTENT);
        const text = (r.SUBJECT ? r.SUBJECT + "\n" : "") + (isHtml ? htmlToText(r.CONTENT) : r.CONTENT);
        const mine = me && r.FROM === me;
        return msg(mine ? "user" : "assistant", mine ? "You" : r.FROM || "Unknown", text.trim(), iso(parseUTC(r.DATE)), { from: r.FROM });
      });
      return conv("linkedin", "LinkedIn", rs[0]["CONVERSATION TITLE"] || others.join(", ") || "LinkedIn conversation", msgs, { meKnown: !!me, url: "LinkedIn data export", id });
    });
  }

  // ================================================================ Discord data package (your own messages only)
  async function parseDiscord(dirs, indexFile) {
    let index = {};
    if (indexFile) { try { index = JSON.parse(await indexFile.text()); } catch (_) {} }
    const out = [];
    for (const [d, { msgs: mf, channel }] of dirs) {
      let ch = {};
      if (channel) { try { ch = JSON.parse(await channel.text()); } catch (_) {} }
      let rows = [];
      const t = await mf.text();
      if (/\.json$/i.test(mf.name)) { try { rows = JSON.parse(t); } catch (_) {} }
      else rows = parseCSV(t).map((r) => ({ ID: r.ID, Timestamp: r.TIMESTAMP, Contents: r.CONTENTS, Attachments: r.ATTACHMENTS }));
      const id = ch.id || base(d).replace(/^c/, "");
      const title = index[id] || (ch.name ? `#${ch.name}${ch.guild && ch.guild.name ? " · " + ch.guild.name : ""}` : `Discord channel ${id}`);
      const msgs = rows.map((r) => {
        let text = r.Contents || "";
        if (r.Attachments) text += (text ? "\n" : "") + String(r.Attachments).split(/\s+/).filter(Boolean).map((u) => `[Attachment] ${u}`).join("\n");
        return text ? msg("user", "You", text, iso(parseUTC(r.Timestamp))) : null;
      }).filter(Boolean).sort((a, b) => String(a.time).localeCompare(String(b.time)));
      if (msgs.length) out.push(conv("discord", "Discord", title, msgs, { url: "Discord data package (only your messages)" }));
    }
    return out;
  }

  // ================================================================ Snapchat (chat_history.json, saved chats only)
  async function parseSnapchat(f) {
    const data = JSON.parse(await f.text());
    const byFriend = new Map();
    const add = (k, m) => { if (!byFriend.has(k)) byFriend.set(k, []); byFriend.get(k).push(m); };
    if (data["Received Saved Chat History"] || data["Sent Saved Chat History"]) {
      (data["Received Saved Chat History"] || []).forEach((m) => add(m.From, { mine: false, who: m.From, text: m.Text, type: m["Media Type"], t: m.Created }));
      (data["Sent Saved Chat History"] || []).forEach((m) => add(m.To, { mine: true, who: "You", text: m.Text, type: m["Media Type"], t: m.Created }));
    } else {
      Object.entries(data).forEach(([friend, arr]) => Array.isArray(arr) && arr.forEach((m) => add(m["Conversation Title"] || friend, { mine: m.IsSender === true || m.IsSender === "true", who: m.From, text: m.Content || m.Text, type: m["Media Type"], t: m.Created })));
    }
    return Array.from(byFriend.entries()).map(([friend, arr]) => {
      const msgs = arr.map((m) => {
        const text = m.text || (m.type && m.type !== "TEXT" ? `[${m.type[0] + m.type.slice(1).toLowerCase()}]` : "");
        return text ? msg(m.mine ? "user" : "assistant", m.mine ? "You" : m.who || friend, text, iso(parseUTC(m.t)), { from: m.mine ? "You" : m.who || friend }) : null;
      }).filter(Boolean).sort((a, b) => String(a.time).localeCompare(String(b.time)));
      return conv("snapchat", "Snapchat", friend, msgs, { url: "Snapchat data export (saved chats only)" });
    }).filter((c) => c.info.size);
  }

  // ================================================================ Microsoft Teams (personal) / Skype export: messages.json
  async function parseTeams(data) {
    const me = String(data.userId || "");
    const same = (a) => a && me && (a === me || a.replace(/^\d+:/, "") === me.replace(/^\d+:/, ""));
    return (data.conversations || []).map((c) => {
      const msgs = (c.MessageList || []).map((m) => {
        const type = m.messagetype || "";
        if (/^(Control|ThreadActivity)\//.test(type)) return null;
        if (/^Event\/Call/.test(type)) return msg("system", "", "[Call]", iso(new Date(m.originalarrivaltime)));
        let text = /URIObject|Media_/i.test(type + (m.content || "").slice(0, 40)) ? "[Media]" : htmlToText(String(m.content || "").replace(/<quote[\s\S]*?<\/quote>/gi, "").replace(/<e_m[^>]*>[\s\S]*?<\/e_m>/gi, ""));
        if (!text) return null;
        const mine = same(m.from);
        const who = m.displayName || String(m.from || "").replace(/^\d+:(live:)?(\.cid\.)?/, "") || "Unknown";
        return msg(mine ? "user" : "assistant", mine ? "You" : who, text, iso(new Date(m.originalarrivaltime)), { from: mine ? "You" : who });
      }).filter(Boolean).sort((a, b) => String(a.time).localeCompare(String(b.time)));
      return conv("teams", data.exportDate && /skype/i.test(JSON.stringify(c.properties || "")) ? "Skype" : "Teams / Skype", c.displayName || c.id || "Conversation", msgs, { meKnown: !!me, url: "Microsoft data export" });
    }).filter((c) => c.info.size);
  }

  // ================================================================ Slack workspace export (.zip)
  async function parseSlack(root, all) {
    let users = {};
    const uf = all.find((v) => v.path.toLowerCase() === (root ? root + "/" : "") + "users.json");
    if (uf) { try { JSON.parse(await uf.text()).forEach((u) => (users[u.id] = (u.profile && (u.profile.real_name || u.profile.display_name)) || u.real_name || u.name)); } catch (_) {} }
    const chans = new Map();
    const re = new RegExp("^" + (root ? root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "/" : "") + "([^/]+)/(\\d{4}-\\d{2}-\\d{2})\\.json$", "i");
    all.forEach((v) => { const m = v.path.match(re); if (m) { if (!chans.has(m[1])) chans.set(m[1], []); chans.get(m[1]).push(v); } });
    const fmt = (t) => String(t || "").replace(/<@([A-Z0-9]+)(\|[^>]+)?>/g, (_, id) => "@" + (users[id] || id)).replace(/<#[A-Z0-9]+\|([^>]+)>/g, "#$1")
      .replace(/<(https?:[^|>]+)\|([^>]+)>/g, "$2 ($1)").replace(/<(https?:[^>]+)>/g, "$1").replace(/<!(here|channel|everyone)>/g, "@$1")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    const out = [];
    for (const [name, files] of chans) {
      files.sort((a, b) => a.name.localeCompare(b.name));
      const rows = [];
      for (const f of files) { try { rows.push(...JSON.parse(await f.text())); } catch (_) {} }
      const msgs = rows.sort((a, b) => +a.ts - +b.ts).map((m) => {
        const t = iso(new Date(+m.ts * 1000));
        if (/^(channel|group)_(join|leave|topic|purpose|name)$/.test(m.subtype || "")) return msg("system", "", fmt(m.text), t);
        let text = fmt(m.text);
        (m.files || []).forEach((f) => (text += (text ? "\n" : "") + `[File: ${f.name || f.title || "attachment"}]`));
        const who = (m.user_profile && (m.user_profile.real_name || m.user_profile.display_name)) || users[m.user] || m.username || "Bot";
        return text ? msg("assistant", who, text, t) : null;
      }).filter(Boolean);
      if (msgs.length) out.push(conv("slack", "Slack", "#" + name, msgs, { meKnown: false, url: "Slack workspace export" }));
    }
    return out;
  }

  // ================================================================ AI exports + Telegram (existing formats, via CGPTConvert)
  function extractFromChatHtml(text) {
    const marker = "jsonData = ";
    const i = text.indexOf(marker);
    if (i < 0) throw new Error("This chat.html doesn't contain chat data.");
    let j = text.indexOf("\n", i);
    if (j < 0) j = text.length;
    let json = text.slice(i + marker.length, j).trim();
    if (json.endsWith(";")) json = json.slice(0, -1);
    return JSON.parse(json);
  }
  function fromConvertible(c) {
    const info = CGPTConvert.info(c);
    const tg = /^telegram/.test(info.format);
    const urls = { chatgpt: `https://chatgpt.com/c/${info.id}`, claude: `https://claude.ai/chat/${info.id}`, deepseek: `https://chat.deepseek.com/a/chat/s/${info.id}` };
    const meKnown = !tg || (info.format === "telegram" && !!(c.__me || c.type === "saved_messages" || c.type === "personal_chat"));
    return {
      site: tg ? "telegram" : info.format, source: info.assistantName, meKnown,
      url: info.id && urls[info.format] ? urls[info.format] : tg ? "Telegram Desktop export" : `${info.assistantName} data export`,
      info: Object.assign({}, info, { format: tg ? "telegram" : info.format }),
      build: async () => CGPTConvert.toMessages(c, info.format),
    };
  }
  function convertibles(parsed) {
    if (parsed && parsed.chats && Array.isArray(parsed.chats.list)) {           // Telegram Desktop full-account JSON
      const me = parsed.personal_information && parsed.personal_information.user_id ? "user" + parsed.personal_information.user_id : null;
      return parsed.chats.list.concat((parsed.left_chats && parsed.left_chats.list) || []).map((c) => Object.assign(c, { __me: me }));
    }
    if (parsed && !Array.isArray(parsed) && Array.isArray(parsed.messages) && CGPTConvert.detectFormat(parsed) === "telegram") return [parsed];
    if (!Array.isArray(parsed)) parsed = (parsed && (parsed.conversations || parsed.data)) || (parsed && (parsed.mapping || parsed.chat_messages) ? [parsed] : []);
    return Array.isArray(parsed) ? parsed.filter((c) => c && CGPTConvert.detectFormat(c)) : [];
  }

  // ================================================================ main entry
  const TEXTY = /\.(json|txt|csv|js|html?)$/i;
  async function read(files, progress = () => {}) {
    const all = await expand(files, progress);
    const byPath = new Map(all.map((v) => [v.path.toLowerCase(), v]));
    const media3 = new Map(), mediaBase = new Map();
    all.forEach((v) => { if (IMG_EXT.test(v.name) || /\.(mp4|opus|m4a|webp|pdf)$/i.test(v.name)) { media3.set(lastN(v.path, 3), v); media3.set(lastN(v.path, 2), v); mediaBase.set(v.name.toLowerCase(), v); } });
    const used = new Set();
    const out = [];
    const take = (v) => used.add(v);
    const P = (re) => all.filter((v) => re.test(v.path));

    // Meta threads: …/messages/<folder>/<thread>/message_1.json
    const metaGroups = new Map();
    P(/(^|\/)messages\/(inbox|archived_threads|message_requests|filtered_threads|e2ee_cutover)\/[^/]+\/message_\d+\.json$/i).forEach((v) => {
      take(v); const d = dir(v.path); if (!metaGroups.has(d)) metaGroups.set(d, []); metaGroups.get(d).push(v);
    });
    if (metaGroups.size) {
      progress(`Reading ${metaGroups.size} Instagram/Messenger chats…`);
      const names = [];
      for (const v of P(/(personal_information\/personal_information|profile_information\/profile_information)\.json$/i)) {
        try {
          const j = JSON.parse(await v.text());
          const smd = j.profile_user && j.profile_user[0] && j.profile_user[0].string_map_data;
          if (smd) ["Name", "Username"].forEach((k) => smd[k] && smd[k].value && names.push(fixMeta(smd[k].value)));
          if (j.profile_v2 && j.profile_v2.name) names.push(fixMeta(j.profile_v2.name.full_name));
        } catch (_) {}
      }
      out.push(...await parseMetaThreads(metaGroups, all, media3, names));
    }
    // Google Chat Takeout
    const gGroups = P(/Google Chat\/Groups\/[^/]+\/messages\.json$/i);
    if (gGroups.length) {
      gGroups.forEach(take);
      let meEmail = null;
      const ui = P(/Google Chat\/Users\/[^/]+\/user_info\.json$/i)[0];
      if (ui) { try { meEmail = JSON.parse(await ui.text()).user.email; } catch (_) {} }
      progress("Reading Google Chat…");
      out.push(...await parseGoogleChat(gGroups.map((v) => [dir(v.path), v]), byPath, meEmail));
    }
    // X archive
    const xFiles = P(/(^|\/)direct-messages(-group)?(-part\d+)?\.js$/i);
    if (xFiles.length) { xFiles.forEach(take); progress("Reading X messages…"); out.push(...await parseX(xFiles, P(/(^|\/)account\.js$/i)[0])); }
    // Discord package
    const dDirs = new Map();
    P(/(^|\/)messages\/c?\d+\/messages\.(json|csv)$/i).forEach((v) => { take(v); const d = dir(v.path); dDirs.set(d, { msgs: v, channel: byPath.get((d + "/channel.json").toLowerCase()) }); });
    if (dDirs.size) { progress("Reading Discord package…"); out.push(...await parseDiscord(dDirs, P(/(^|\/)messages\/index\.json$/i)[0])); P(/(^|\/)messages\/(c?\d+\/channel|index)\.json$/i).forEach(take); }
    // Slack export: users.json + channels.json + <channel>/<date>.json
    const sUsers = all.find((v) => /(^|\/)channels\.json$/i.test(v.path) && byPath.has((dir(v.path) ? dir(v.path) + "/" : "") + "users.json"));
    if (sUsers) {
      const root = dir(sUsers.path).toLowerCase();
      progress("Reading Slack export…");
      out.push(...await parseSlack(root, all));
      all.forEach((v) => { if (v.path.toLowerCase().startsWith(root) && /\.json$/i.test(v.name)) take(v); });
    }
    // Telegram Desktop HTML pages (messages.html, messages2.html …), grouped per folder
    const tgHtml = new Map();

    for (const v of all) {
      if (used.has(v) || !TEXTY.test(v.name)) continue;
      if (v.size > 600 * 1048576) continue;
      progress(`Reading ${v.name} (${(v.size / 1048576).toFixed(1)} MB)…`);
      await new Promise((r) => setTimeout(r, 0));
      let text;
      try { text = await v.text(); } catch (_) { continue; }
      // WhatsApp
      if (/\.txt$/i.test(v.name)) {
        if (isWhatsApp(text)) {
          const media = new Map();
          all.forEach((m) => { if (m.container === v.container && dir(m.path) === dir(v.path) && m !== v) media.set(m.name.toLowerCase(), m); });
          out.push(await parseWhatsApp(v, media));
        }
        continue;
      }
      if (/\.csv$/i.test(v.name)) {
        if (/CONVERSATION ID/i.test(text.slice(0, 400)) && /CONTENT/i.test(text.slice(0, 400))) out.push(...await parseLinkedIn(v));
        continue;
      }
      if (/\.html?$/i.test(v.name)) {
        if (/class="(page_wrap|history)"|class="message default/.test(text)) {
          const d = v.container + "|" + dir(v.path);
          if (!tgHtml.has(d)) tgHtml.set(d, []);
          tgHtml.get(d).push({ n: +((v.name.match(/messages(\d*)\.html?$/i) || [])[1] || 1), text });
        } else if (text.includes("jsonData = ")) {
          try { out.push(...convertibles(extractFromChatHtml(text)).map(fromConvertible)); } catch (_) {}
        }
        continue;
      }
      if (/\.js$/i.test(v.name)) continue;
      // JSON of some kind
      let j;
      try { j = JSON.parse(text); } catch (_) { continue; }
      if (j && Array.isArray(j.conversations) && j.conversations.some((c) => c && Array.isArray(c.MessageList))) { out.push(...await parseTeams(j)); continue; }
      if (j && Array.isArray(j.messages) && j.messages.length && j.messages[0] && "senderName" in j.messages[0]) {   // Messenger secure storage download
        const g = new Map([[v.path, [Object.assign(v, { text: async () => text })]]]);
        out.push(...await parseMetaThreads(g, [{ path: "messenger/" + v.path, container: "messenger" }], media3, []));
        continue;
      }
      if (/chat_history\.json$/i.test(v.name)) { try { out.push(...await parseSnapchat(Object.assign({}, v, { text: async () => text }))); } catch (_) {} continue; }
      out.push(...convertibles(j).map(fromConvertible));
    }
    for (const pages of tgHtml.values()) {
      pages.sort((a, b) => a.n - b.n);
      const c = CGPTConvert.telegramConvFromHTML(pages.map((x) => x.text));
      if (c.messages.length) out.push(fromConvertible(c));
    }
    return out.filter((c) => c.info.size > 0);
  }

  return { read, readZip, readTar, parseCSV, fixMeta, isWhatsApp };
})();
