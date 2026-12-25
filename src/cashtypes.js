// Cash flow: the list of categories. Anyone who fills in the cash can add one; Group Finance and the admin can remove one that no line uses. A removed one is only hidden and can be brought back.
// Each category says in which row of the 13-week forecast its lines belong (kept in the "grp" column of cf_types).
import { ROWS, rowOf } from "./cashrows.js";
import { TOTAL_LOAN, STAGES } from "./cashgroups.js";
const lc = (s) => String(s || "").trim().toLowerCase();
export const ROW_CHOICES = ROWS.filter((r) => !["lc", "stock", "own", "xin", "xout"].includes(r[1]));

export function createTypes(h) {
  const { S, c, esc } = h, st = { open: false, kind: "out", name: "", row: "" };
  const admin = () => { const a = c.auth() || {}; return a.role === "super_admin" || a.unit === "group-finance-function"; };
  // how many lines and daily entries carry each category
  function used() { const m = new Map(); for (const x of [...S.items, ...S.log]) { const k = lc(x.typeCode); if (k && k !== "transfer") { const e = m.get(k) || { code: x.typeCode, n: 0, in: false, out: false }; e.n++; e[x.kind] = true; m.set(k, e); } } return m; }
  // the names to choose from for money in or out: the list, and what the units' Excel files use
  function names(kind) {
    const out = new Map(), put = (n) => { if (n && !out.has(lc(n))) out.set(lc(n), n); };
    for (const t of S.types) if (t.active && (!kind || t.kind === "both" || t.kind === kind)) put(t.code); for (const e of used().values()) if (!kind || e[kind]) put(e.code); if (kind !== "in") put(TOTAL_LOAN);
    return [...out.values()].sort((a, b) => a.localeCompare(b));
  }
  const button = () => `<button class="btn small" data-cf="ty-open" aria-expanded="${st.open}">Categories</button>`;
  function panel() {
    if (!st.open) return ""; const u = used(), list = new Map(); for (const t of S.types) if (t.active) list.set(lc(t.code), { code: t.code, t, in: t.kind !== "out", out: t.kind !== "in", n: (u.get(lc(t.code)) || {}).n || 0 });
    for (const [k, e] of u) if (!list.has(k)) list.set(k, { code: e.code, in: e.in, out: e.out, n: e.n });
    const gone = S.types.filter((t) => !t.active && !u.has(lc(t.code))).sort((a, b) => a.code.localeCompare(b.code)), row = (kind) => [...list.values()].filter((x) => x[kind]).sort((a, b) => a.code.localeCompare(b.code)).map((x) => { const s = STAGES.find((q) => q[2] === x.code), r = ROWS.find((q) => q[1] === rowOf({ kind, typeCode: x.code, party: "", description: "" }));
      return `<tr><td>${esc(s ? s[1] : x.code)}</td><td class="small muted">${esc(r ? r[2] : "")}</td><td class="num small">${x.n || "–"}</td><td>${x.t && !x.n && admin() ? `<button class="lnk" data-cf="ty-del" data-id="${esc(x.t.id)}">Remove</button>` : x.n ? `<span class="small muted">In use</span>` : ""}</td></tr>`; }).join("");
    const table = (kind, title) => `<div class="scroll"><table class="cf-table"><thead><tr><th>${title}</th><th>Row in the forecast</th><th class="num">Used</th><th></th></tr></thead><tbody>${row(kind)}</tbody></table></div>`;
    const rows = ROW_CHOICES.filter((r) => r[0] === st.kind);
    return `<div class="xl-sel xl-part" style="margin:0 16px 12px;display:block"><b>Categories</b>
      <div class="xl-pf" style="margin:8px 0 12px"><label>New category<input type="text" id="tyName" maxlength="60" placeholder="For example Office rent" value="${esc(st.name)}" autocomplete="off"></label><label>For<select id="tyKind" data-cfc="tykind"><option value="out" ${st.kind === "out" ? "selected" : ""}>Money out</option><option value="in" ${st.kind === "in" ? "selected" : ""}>Money in</option></select></label><label>Row in the forecast<select id="tyRow">${rows.map((r) => `<option value="${esc(r[2])}" ${r[2] === st.row || (!st.row && r[1] === "other") ? "selected" : ""}>${esc(r[2])}</option>`).join("")}</select></label><button class="btn small primary" data-cf="ty-add">Add</button><button class="btn small ghost" data-cf="ty-open">Close</button></div>
      <div class="ty-cols">${table("out", "Money out")}${table("in", "Money in")}</div>
      <div class="small muted" style="margin-top:8px">A category that is in use can be removed once its lines have another one: tick the lines and choose it under Category.</div>
      ${gone.length && admin() ? `<details class="small" style="margin-top:8px"><summary>Removed (${gone.length})</summary><div class="ty-gone">${gone.map((t) => `<button class="btn small" data-cf="ty-back" data-id="${esc(t.id)}" title="Bring back">${esc(t.code)} ↶</button>`).join("")}</div></details>` : ""}</div>`;
  }
  const row = (t, active) => ({ id: t.id, code: t.code, label: t.label, kind: t.kind, section: t.section, grp: t.group || "", group: t.group || "", description: t.description || "", expected: t.expected, confirmed: t.confirmed, sort: t.sort, active });
  async function add() {
    const name = document.getElementById("tyName").value.trim().replace(/\s+/g, " "), grp = document.getElementById("tyRow").value; st.name = name; st.row = grp; if (!name) { c.toast("Write a name for the category"); return; }
    if (lc(name) === "transfer") { c.toast("Transfer is kept for money moved between your own banks"); return; }
    const old = S.types.find((t) => lc(t.code) === lc(name)); if (old && old.active && (old.kind === "both" || old.kind === st.kind)) { c.toast(`${old.code} is already in the list`); return; }
    if (old && !admin()) { c.toast("That name is already kept by Group Finance. Ask them to bring it back"); return; }
    const sec = { capex: "investing", loan: "financing" }[(ROWS.find((r) => r[2] === grp) || [])[1]] || "operating", same = !old && [...used().values()].find((e) => lc(e.code) === lc(name));
    const ok = await h.run(() => c.api().saveCfType(h.A(), old ? { ...row(old, true), kind: old.active ? "both" : st.kind, grp, group: grp } : { code: same ? same.code : name, label: same ? same.code : name, kind: st.kind, section: sec, grp, group: grp, expected: true, sort: 100 }), `${name} added`, true);
    if (ok) { st.name = ""; st.row = ""; c.render(); }
  }
  async function set(id, active) { const t = S.types.find((x) => x.id === id); if (!t) return; if (!active && used().has(lc(t.code))) { c.toast(`${t.code} is in use`); return; } await h.run(() => c.api().saveCfType(h.A(), row(t, active)), `${t.code} ${active ? "is back in the list" : "removed from the list"}`, true); }
  async function onAction(el) { const x = el.dataset.cf; if (x === "ty-open") { st.open = !st.open; c.render(); } else if (x === "ty-add") await add(); else if (x === "ty-del") await set(el.dataset.id, false); else if (x === "ty-back") await set(el.dataset.id, true); }
  function onControl(el) { st.name = document.getElementById("tyName").value; st.kind = el.value; st.row = ""; c.render(); }
  return { button, panel, names, onAction, onControl, show: () => { st.open = true; c.render(); const e = document.getElementById("tyName"); if (e) { e.scrollIntoView({ block: "center" }); e.focus(); } } };
}
