// Builds the supported-apps tables from the catalog in sites.js (one source of truth).
(() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const row = (c) => `<tr><td><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.name)}</a>${c.fast ? ' <span class="t">+ fast export</span>' : ""}</td>
    <td><span class="t ${c.method}">${c.method === "tuned" ? "Tuned" : "Smart mode"}</span></td>
    <td class="hide-s">${c.file ? `<span class="file">✓ ${esc(c.file)}</span>` : '<span class="no">–</span>'}</td></tr>`;
  const ai = FCSites.CATALOG.filter((c) => c.kind === "ai"), app = FCSites.CATALOG.filter((c) => c.kind === "app");
  document.getElementById("ai").innerHTML = ai.map(row).join("");
  document.getElementById("app").innerHTML = app.map(row).join("");
  document.getElementById("nAi").textContent = `${ai.length} sites`;
  document.getElementById("nApp").textContent = `${app.length} apps`;
})();
