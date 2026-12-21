// Cash flow, "Enter data": a spreadsheet to type into, like Excel.
// Three sheets (tabs at the bottom): Plan, Daily cash, Bank balances. Type in a cell, Tab or Enter to move on,
// paste rows straight from Excel, add rows when needed, then press Save. Nothing is saved until then.
import { num, sum, addDays, MONTHS } from "./cashcalc.js";

const isoOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const MON = Object.fromEntries(MONTHS.map((m, i) => [m.toLowerCase().slice(0, 3), i + 1]));
// 2026-12-21, 21/12/2026, 21-12-26, 21 Dec 2026, or an Excel serial number
function toIso(t) {
  const s = String(t ?? "").trim(); if (!s) return "";
  if (isoOk(s.slice(0, 10)) && /^\d{4}-/.test(s)) return s.slice(0, 10);
  let m = s.match(/^(\d{1,2})[\/.\-\s]+(\d{1,2}|[A-Za-z]{3,})[\/.\-\s]+(\d{2,4})$/);
  if (m) { const d = +m[1], mo = /^\d+$/.test(m[2]) ? +m[2] : MON[m[2].toLowerCase().slice(0, 3)], y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) { const o = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`; if (isoOk(o)) return o; } }
  if (/^\d{5}(\.\d+)?$/.test(s)) { const o = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5).toISOString().slice(0, 10); if (isoOk(o)) return o; }
  return s;
}
const toNum = (t) => { const s = String(t ?? "").replace(/[\s,]/g, ""); if (s === "") return null; const n = Number(s); return Number.isFinite(n) ? n : NaN; };
const show = (n) => (n === "" || n == null || Number.isNaN(Number(n)) ? "" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }));

export function createGrid(h) {
  const { S, c, esc } = h, A = h.A;
  const today = () => c.todayIso;
  const G = (S.grid = { tab: "plan", from: "", edits: { plan: {}, daily: {}, bank: {} }, news: { plan: [], daily: [], bank: [] }, seq: 0, err: {}, confirm: "", focus: null, keys: { plan: [], daily: [], bank: [] } });
  const from = () => G.from || today().slice(0, 8) + "01";
  const multi = () => h.writableUnits().length > 1;
  const unitOpts = () => h.writableUnits().map((u) => [u, h.uname(u)]);

  // ---------- the sheets ----------
  const SHEETS = {
    plan: { label: "Plan", hint: "What is still to be collected and paid. Every line needs a due date.", cols: () => [
      ...(multi() ? [{ k: "unit", t: "sel", label: "Unit", w: 150, opts: unitOpts() }] : []),
      { k: "kind", t: "sel", label: "Collect / Pay", w: 110, opts: [["out", "Pay"], ["in", "Collect"]] },
      { k: "party", t: "text", label: "Who", w: 190 }, { k: "description", t: "text", label: "Description", w: 230 },
      { k: "amount", t: "num", label: "Amount (ETB)", w: 120 }, { k: "expected", t: "date", label: "Due date", w: 130 },
      { k: "priority", t: "sel", label: "Priority", w: 90, opts: [["Normal", "Normal"], ["High", "High"], ["Low", "Low"]] },
      { k: "_done", t: "ro", label: "Done so far", w: 110 }, { k: "_left", t: "ro", label: "Left", w: 110 }] },
    daily: { label: "Daily cash", hint: "Money that really came in and went out, one row each. Money moved between our own banks: type Transfer.", cols: () => [
      { k: "day", t: "date", label: "Date", w: 130 }, ...(multi() ? [{ k: "unit", t: "sel", label: "Unit", w: 150, opts: unitOpts() }] : []),
      { k: "kind", t: "sel", label: "In / Out", w: 80, opts: [["in", "In"], ["out", "Out"]] }, { k: "bank", t: "text", label: "Bank", w: 150, list: "gr-banks" },
      { k: "party", t: "text", label: "Who", w: 190 }, { k: "description", t: "text", label: "Description", w: 210 },
      { k: "amount", t: "num", label: "Amount (ETB)", w: 120 },
      { k: "typeCode", t: "sel", label: "Type", w: 150, opts: [["", ""], ...S.types.filter((t) => t.active).map((t) => [t.code, t.code])] },
      { k: "itemCode", t: "text", label: "Plan line code", w: 110, list: "gr-codes" }] },
    bank: { label: "Bank balances", hint: "What each bank account held at the end of the day. Closing = opening + in − out, unless you type it.", cols: () => [
      { k: "day", t: "date", label: "Date", w: 130 }, ...(multi() ? [{ k: "unit", t: "sel", label: "Unit", w: 150, opts: unitOpts() }] : []),
      { k: "bank", t: "text", label: "Bank account", w: 190, list: "gr-banks" },
      { k: "opening", t: "num", label: "Opening", w: 130 }, { k: "inflow", t: "num", label: "In", w: 130 }, { k: "outflow", t: "num", label: "Out", w: 130 }, { k: "closing", t: "num", label: "Closing", w: 140 }] },
  };

  // saved rows in sheet order (oldest first, like a ledger)
  function source(tab) {
    const us = h.writableUnits(), f = from();
    if (tab === "plan") return S.items.filter((i) => i.status === "open" && us.includes(i.unit)).sort((a, b) => String(a.expected || "9999").localeCompare(String(b.expected || "9999")) || a.kind.localeCompare(b.kind) * -1 || String(a.code).localeCompare(String(b.code)));
    if (tab === "daily") return S.log.filter((l) => us.includes(l.unit) && l.day >= f).sort((a, b) => a.day.localeCompare(b.day) || String(a.bank).localeCompare(String(b.bank)) || (a.kind === "in" ? -1 : 1));
    return S.bank.filter((b) => us.includes(b.unit) && b.day >= f).sort((a, b) => a.day.localeCompare(b.day) || String(a.bank).localeCompare(String(b.bank)));
  }
  const srcVal = (tab, r, k) => {
    if (k === "expected") return String(r.expected || "").slice(0, 10);
    if (k === "_done") return r.id ? show(h.viewOf(r, "9999-12-31").to) : "";
    if (k === "_left") return r.id ? show(h.viewOf(r, "9999-12-31").left) : "";
    if (k === "amount" || ["opening", "inflow", "outflow", "closing"].includes(k)) return r[k] === "" || r[k] == null ? "" : String(r[k]);
    return r[k] == null ? "" : String(r[k]);
  };
  const rowsOf = (tab) => {
    const own = source(tab).map((r) => ({ key: r.id, src: r })), mine = G.news[tab].map((key) => ({ key, src: null }));
    return [...own, ...mine];
  };
  const val = (tab, vr, k) => { const e = G.edits[tab][vr.key]; if (e && k in e) return e[k]; if (vr.src) return srcVal(tab, vr.src, k); return k === "unit" ? h.writableUnits()[0] || "" : k === "kind" ? (tab === "plan" ? "out" : "in") : k === "priority" ? "Normal" : ""; };
  const touched = (tab, key) => G.edits[tab][key] && Object.keys(G.edits[tab][key]).length > 0;
  const changed = () => ["plan", "daily", "bank"].reduce((n, t) => n + Object.keys(G.edits[t]).filter((k) => touched(t, k) && (G.news[t].includes(k) ? hasContent(t, k) : true)).length, 0);
  const hasContent = (tab, key) => Object.entries(G.edits[tab][key] || {}).some(([k, v]) => String(v).trim() !== "" && !(k === "kind" || k === "unit" || k === "priority"));

  // ---------- drawing ----------
  function cell(tab, vr, col, ri) {
    const v = val(tab, vr, col.k), bad = G.err[vr.key] && G.err[vr.key].k === col.k ? " bad" : "", a = `data-g="${tab}" data-key="${esc(vr.key)}" data-k="${col.k}" data-r="${ri}"`;
    if (col.t === "ro") return `<td class="num ro">${esc(v)}</td>`;
    if (col.t === "sel") { const opts = col.opts.some((o) => o[0] === v) ? col.opts : [[v, v], ...col.opts]; return `<td><select ${a} class="xc${bad}">${opts.map(([x, l]) => `<option value="${esc(x)}" ${x === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></td>`; }
    if (col.t === "date") return `<td><input type="text" ${a} class="xc${bad}" value="${esc(v)}" placeholder="yyyy-mm-dd" inputmode="numeric"></td>`;
    if (col.t === "num") return `<td><input type="text" ${a} class="xc num${bad}" value="${esc(vr.src && !(G.edits[tab][vr.key] && col.k in G.edits[tab][vr.key]) ? show(v) : v)}" inputmode="decimal"></td>`;
    return `<td><input type="text" ${a} class="xc${bad}" value="${esc(v)}" ${col.list ? `list="${col.list}"` : ""} autocomplete="off"></td>`;
  }
  function render() {
    const tab = G.tab, sh = SHEETS[tab], cols = sh.cols(), rows = rowsOf(tab); G.keys[tab] = rows.map((r) => r.key);
    const n = changed(), banks = [...new Set([...S.bank.map((b) => b.bank), ...S.log.map((l) => l.bank)].filter(Boolean))].sort(), codes = S.items.filter((i) => i.status === "open").map((i) => i.code).filter(Boolean);
    const body = rows.map((vr, ri) => {
      const dirty = touched(tab, vr.key), isNew = !vr.src, conf = G.confirm === tab + "|" + vr.key;
      return `<tr class="${dirty || (isNew && hasContent(tab, vr.key)) ? "dirty" : ""}"><th class="rn">${ri + 1}</th>${cols.map((col) => cell(tab, vr, col, ri)).join("")}<td class="xd"><button type="button" class="btn small ghost" data-cf="g-del" data-key="${esc(vr.key)}" title="${isNew ? "Remove this row" : "Delete this row"}">${conf ? "Sure?" : "×"}</button></td></tr>`;
    }).join("");
    const totals = (() => {
      if (tab === "plan") { const o = rows.filter((r) => val(tab, r, "kind") === "out"), i = rows.filter((r) => val(tab, r, "kind") === "in"); return `<span>To pay <b>${show(sum(o, (r) => num(toNum(val(tab, r, "amount")) || 0)))}</b></span><span>To collect <b>${show(sum(i, (r) => num(toNum(val(tab, r, "amount")) || 0)))}</b></span>`; }
      if (tab === "daily") { const o = rows.filter((r) => val(tab, r, "kind") === "out" && !/^transfer/i.test(val(tab, r, "typeCode"))), i = rows.filter((r) => val(tab, r, "kind") === "in" && !/^transfer/i.test(val(tab, r, "typeCode"))); return `<span>Cash in <b>${show(sum(i, (r) => num(toNum(val(tab, r, "amount")) || 0)))}</b></span><span>Cash out <b>${show(sum(o, (r) => num(toNum(val(tab, r, "amount")) || 0)))}</b></span><span class="muted">(Transfers between our own banks left out)</span>`; }
      return `<span>${rows.length} bank day${rows.length === 1 ? "" : "s"}</span>`;
    })();
    const tabs = Object.entries(SHEETS).map(([k, s]) => `<button type="button" class="xl-tab${k === tab ? " on" : ""}" data-cf="g-tab" data-v="${k}">${s.label}</button>`).join("");
    const err = Object.values(G.err)[0];
    return `<section class="xl">
      <div class="xl-bar"><button class="btn primary small" data-cf="g-save" ${n ? "" : "disabled"}>Save${n ? ` ${n} change${n > 1 ? "s" : ""}` : ""}</button><button class="btn small" data-cf="g-discard" ${n ? "" : "disabled"}>Discard</button><button class="btn small" data-cf="g-add">+ Add row</button><button class="btn small" data-cf="g-add" data-n="10">+ 10 rows</button>
        ${tab !== "plan" ? `<label class="small muted" style="margin-left:auto">Show from <input type="date" data-cfc="grfrom" value="${esc(from())}"></label>` : ""}</div>
      <div class="small muted xl-hint">${esc(sh.hint)} Tip: copy rows in Excel and paste them into the first cell of a row.</div>
      ${err ? `<div class="cf-note neg">${esc(err.msg)}</div>` : ""}
      <div class="xl-scroll"><table class="xl-grid"><thead><tr><th class="rn"></th>${cols.map((col) => `<th style="min-width:${col.w}px" class="${col.t === "num" || col.t === "ro" ? "num" : ""}">${esc(col.label)}</th>`).join("")}<th class="xd"></th></tr></thead>
        <tbody>${body || `<tr><td colspan="${cols.length + 2}" class="muted xl-empty">No rows yet. Press “+ Add row”, or paste rows from Excel.</td></tr>`}<tr class="xl-addrow" data-cf="g-add"><th class="rn">+</th><td colspan="${cols.length + 1}" class="muted">Add a row</td></tr></tbody></table></div>
      <div class="xl-foot">${totals}</div>
      <div class="xl-tabs">${tabs}</div>
      <datalist id="gr-banks">${banks.map((b) => `<option value="${esc(b)}">`).join("")}</datalist><datalist id="gr-codes">${codes.map((x) => `<option value="${esc(x)}">`).join("")}</datalist></section>`;
  }

  // ---------- editing ----------
  const colsOf = (tab) => SHEETS[tab].cols().filter((x) => x.t !== "ro");
  function setField(tab, key, k, raw) {
    const col = SHEETS[tab].cols().find((x) => x.k === k); if (!col || col.t === "ro") return;
    let v = String(raw ?? "").trim(); if (col.t === "date") v = toIso(v); if (col.t === "sel") { const o = col.opts.find((x) => String(x[0]).toLowerCase() === v.toLowerCase() || String(x[1]).toLowerCase() === v.toLowerCase()); v = o ? o[0] : v; }
    (G.edits[tab][key] = G.edits[tab][key] || {})[k] = col.t === "num" || col.t === "date" || col.t === "sel" ? v : String(raw ?? "");
    delete G.err[key];
    if (tab === "bank" && ["opening", "inflow", "outflow"].includes(k) && !(G.edits.bank[key] && G.edits.bank[key]._ct)) autoClose(key);
    if (tab === "bank" && k === "closing") G.edits.bank[key]._ct = true;
  }
  function autoClose(key) {
    const vr = rowsOf("bank").find((r) => r.key === key); if (!vr) return;
    const g = (k) => toNum(val("bank", vr, k)), o = g("opening") || 0, i = g("inflow") || 0, u = g("outflow") || 0;
    if ([o, i, u].some(Number.isNaN)) return; const cl = Math.round((o + i - u) * 100) / 100;
    (G.edits.bank[key] = G.edits.bank[key] || {}).closing = String(cl); G.edits.bank[key]._cl = true;
    const el = document.querySelector(`[data-g="bank"][data-key="${CSS.escape(key)}"][data-k="closing"]`); if (el) el.value = String(cl);
  }
  function onInput(el) { const tr = el.closest("tr"); setField(el.dataset.g, el.dataset.key, el.dataset.k, el.value); if (tr) tr.classList.add("dirty"); refreshBar(); }
  function refreshBar() { const n = changed(), b = document.querySelector('[data-cf="g-save"]'), d = document.querySelector('[data-cf="g-discard"]'); if (b) { b.disabled = !n; b.textContent = n ? `Save ${n} change${n > 1 ? "s" : ""}` : "Save"; } if (d) d.disabled = !n; }
  const newRow = (tab) => { const key = "n" + ++G.seq; G.news[tab].push(key); return key; };
  function focusCell(tab, key, k) { G.focus = { tab, key, k }; c.render(); setTimeout(() => { const f = G.focus; if (!f) return; const e = document.querySelector(`[data-g="${f.tab}"][data-key="${CSS.escape(f.key)}"][data-k="${f.k}"]`); if (e) { e.focus(); if (e.select) e.select(); } G.focus = null; }, 0); }
  function onPaste(e) {
    const el = e.target, tab = el.dataset.g, txt = (e.clipboardData || window.clipboardData).getData("text"); if (!/[\t\n]/.test(txt.replace(/\r?\n$/, ""))) return; e.preventDefault();
    const lines = txt.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((l) => l.split("\t")), cols = colsOf(tab), c0 = cols.findIndex((x) => x.k === el.dataset.k), keys = G.keys[tab], r0 = Number(el.dataset.r);
    lines.forEach((cells, i) => { let key = keys[r0 + i]; if (!key) { key = newRow(tab); keys.push(key); } cells.forEach((t, j) => { const col = cols[c0 + j]; if (col) setField(tab, key, col.k, t); }); });
    focusCell(tab, keys[r0], el.dataset.k);
  }
  function onKey(e) {
    const el = e.target; if (e.key !== "Enter" || !el.dataset.g || e.shiftKey) return; e.preventDefault();
    const tab = el.dataset.g, keys = G.keys[tab], r = Number(el.dataset.r); let key = keys[r + 1]; if (!key) key = newRow(tab);
    focusCell(tab, key, el.dataset.k);
  }

  // ---------- saving ----------
  const allUnitKey = (r) => `${r.unit}|${r.bank || "All banks"}|${r.day}`;
  async function save() {
    const A_ = A(), jobs = [];
    for (const tab of ["plan", "daily", "bank"]) for (const vr of rowsOf(tab)) { if (!touched(tab, vr.key)) continue; if (!vr.src && !hasContent(tab, vr.key)) continue; jobs.push({ tab, vr }); }
    if (!jobs.length) return;
    G.err = {}; const bad = (j, k, msg) => { G.err[j.vr.key] = { k, msg: `${SHEETS[j.tab].label}, row ${G.keys[j.tab].indexOf(j.vr.key) + 1}: ${msg}` }; }, built = [];
    for (const j of jobs) {
      const g = (k) => String(val(j.tab, j.vr, k) ?? "").trim(), n = (k) => toNum(val(j.tab, j.vr, k)), unit = g("unit") || h.writableUnits()[0];
      if (!h.writableUnits().includes(unit)) { bad(j, "unit", "you cannot edit this unit"); continue; }
      if (j.tab === "plan") {
        const amt = n("amount"), due = toIso(g("expected")); if (amt === null || Number.isNaN(amt) || amt <= 0) { bad(j, "amount", "write the amount (above zero)"); continue; } if (!isoOk(due)) { bad(j, "expected", "write the due date, like 2026-12-24"); continue; } if (!g("party") && !g("description")) { bad(j, "party", "write who it is from or to, or a description"); continue; }
        const base = j.vr.src || h.todayRow(g("kind"));
        built.push({ j, save: () => c.api().saveCfItem(A_, h.itemRow({ ...base, id: j.vr.src ? j.vr.src.id : undefined, unit, kind: g("kind") || "out", party: g("party"), description: g("description"), amount: amt, total: j.vr.src ? base.total : amt, expected: due, priority: g("priority") || "Normal", section: base.section || "operating", enteredOn: base.enteredOn || today(), status: "open", settledOn: "" })) });
      } else if (j.tab === "daily") {
        const amt = n("amount"), day = toIso(g("day")), kind = g("kind"), bank = g("bank"), code = g("itemCode").toUpperCase(), it = code ? S.items.find((i) => i.code && i.code.toUpperCase() === code) : null;
        if (!isoOk(day)) { bad(j, "day", "write the date, like 2026-12-10"); continue; } if (!["in", "out"].includes(kind)) { bad(j, "kind", "choose In or Out"); continue; } if (!bank) { bad(j, "bank", "write the bank"); continue; } if (amt === null || Number.isNaN(amt) || amt <= 0) { bad(j, "amount", "write the amount (above zero)"); continue; } if (code && !it) { bad(j, "itemCode", `no plan line has the code ${code}`); continue; }
        const old = j.vr.src, prev = old && old.itemId && (!it || old.itemId !== it.id) ? old.itemId : null;
        built.push({ j, save: async () => { const res = await c.api().saveCfLog(A_, h.logRow({ ...(old || {}), id: old ? old.id : undefined, unit, day, kind, bank, amount: amt, currency: "ETB", party: g("party"), description: g("description"), typeCode: g("typeCode"), itemId: it ? it.id : "", itemCode: it ? it.code : "", note: old ? old.note || "" : "" })); if (res && res.error) return res;
          if (it) { const e = await h.syncLine(it.id, amt, day, old ? old.id : undefined); if (e && e.error) return e; } if (prev) { const e = await h.syncLine(prev, 0, null, old.id); if (e && e.error) return e; } return res; } });
      } else {
        const day = toIso(g("day")), bank = g("bank"); if (!isoOk(day)) { bad(j, "day", "write the date, like 2026-12-10"); continue; } if (!bank) { bad(j, "bank", "write the bank account"); continue; }
        const o = n("opening") ?? 0, i = n("inflow") ?? 0, u = n("outflow") ?? 0, cl0 = n("closing"); if ([o, i, u, cl0].some((x) => Number.isNaN(x))) { bad(j, "opening", "the balances must be numbers"); continue; }
        const closing = cl0 === null ? Math.round((o + i - u) * 100) / 100 : cl0, row = { unit, day, bank, opening: o, inflow: i, outflow: u, closing }, old = j.vr.src;
        built.push({ j, save: async () => { const res = await c.api().saveCfBank(A_, row); if (res && res.error) return res; if (old && allUnitKey(old) !== allUnitKey(row)) return c.api().deleteCf(A_, "cf_bank", old.id); return res; } });
      }
    }
    if (G.err && Object.keys(G.err).length) { c.toast(Object.values(G.err)[0].msg); c.render(); return; }
    await h.run(async () => { for (const b of built) { const res = await b.save(); if (res && res.error) return res; delete G.edits[b.j.tab][b.j.vr.key]; if (!b.j.vr.src) G.news[b.j.tab] = G.news[b.j.tab].filter((k) => k !== b.j.vr.key); } return { ok: true }; }, `${built.length} row${built.length === 1 ? "" : "s"} saved`);
  }
  async function del(key) {
    const tab = G.tab, vr = rowsOf(tab).find((r) => r.key === key); if (!vr) return;
    if (!vr.src) { G.news[tab] = G.news[tab].filter((k) => k !== key); delete G.edits[tab][key]; c.render(); return; }
    if (G.confirm !== tab + "|" + key) { G.confirm = tab + "|" + key; c.render(); return; }
    G.confirm = ""; const r = vr.src, table = { plan: "cf_items", daily: "cf_log", bank: "cf_bank" }[tab];
    const ok = await h.run(async () => { const res = await c.api().deleteCf(A(), table, r.id); if (res && res.error) return res; if (tab === "daily" && r.itemId) { const e = await h.syncLine(r.itemId, 0, null, r.id); if (e && e.error) return e; } return res; }, tab === "bank" ? "Deleted" : "Deleted. You can undo it.");
    if (ok) { delete G.edits[tab][key]; if (tab !== "bank") S.undo = { table, id: r.id, label: tab === "plan" ? `Line ${r.code || ""} ${r.party || ""}`.trim() : `Cash entry of ${Math.round(num(r.amount)).toLocaleString("en-US")}` }; c.render(); }
  }

  function onAction(el) {
    const x = el.dataset.cf;
    if (x === "g-tab") { G.tab = el.dataset.v; G.confirm = ""; c.render(); }
    else if (x === "g-add") { const t = G.tab; let first; for (let i = 0; i < Number(el.dataset.n || 1); i++) { const k = newRow(t); first = first || k; } focusCell(t, first, colsOf(t)[0].k); }
    else if (x === "g-save") save();
    else if (x === "g-discard") { G.edits = { plan: {}, daily: {}, bank: {} }; G.news = { plan: [], daily: [], bank: [] }; G.err = {}; c.render(); }
    else if (x === "g-del") del(el.dataset.key);
  }
  const setFrom = (v) => { if (v) { G.from = v; c.render(); } };
  const editing = () => { const a = typeof document !== "undefined" && document.activeElement; return !!(a && a.dataset && a.dataset.g); };
  return { render, onAction, onInput, onPaste, onKey, setFrom, editing, changed };
}
