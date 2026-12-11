// Builds the supported-apps tables from the catalog in sites.js (one source of truth).
(() => {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const row = (c) => {
    const tr = el("tr"), name = el("td"), mode = el("td"), file = el("td", "hide-s");
    const a = el("a", null, c.name); a.href = c.url; a.target = "_blank"; a.rel = "noopener";
    name.append(a);
    if (c.fast) name.append(" ", el("span", "t", "+ fast export"));
    mode.append(el("span", "t " + c.method, c.method === "tuned" ? "Tuned" : "Smart mode"));
    file.append(c.file ? el("span", "file", "✓ " + c.file) : el("span", "no", "–"));
    tr.append(name, mode, file);
    return tr;
  };
  const ai = FCSites.CATALOG.filter((c) => c.kind === "ai"), app = FCSites.CATALOG.filter((c) => c.kind === "app");
  document.getElementById("ai").replaceChildren(...ai.map(row));
  document.getElementById("app").replaceChildren(...app.map(row));
  document.getElementById("nAi").textContent = `${ai.length} sites`;
  document.getElementById("nApp").textContent = `${app.length} apps`;
})();
