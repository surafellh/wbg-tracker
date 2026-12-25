// Cash flow, "Enter data": the units' own sheet, in the app. Six tabs, like the Excel they send:
//   Weekly plan · Daily collection · Daily payment · Bank balance · Account receivable · Account payable
// Type in the cells, paste rows from Excel, add rows, Save. Receivables and payables work as they do in Excel: type what remains, or remove the line
// when it is fully paid. A daily row that names a line takes the amount off it. Every change is kept (cf_history) and can be traced from the row.
import { num, sum, addDays, weekStart, bankAt, MONTHS } from "./cashcalc.js";
import { weekPlan, byOrder, remainingOf, originalOf, loggedOf, amountFor, r2, trace, norm, matchTaken, takenOf, MATCHED, ACCEPTED } from "./cashlines.js";
import * as XL from "./cashxl.js";
import { STAGES, TOTAL_LOAN, LOST, groupMap, isOwn, isLost, noCollect, inFilter, setFilter, newFilter, catBar, lcStage, lcEarly, lcHere, lcPay, dueOf, rollDate, rightWeek, needsWeek, notPlanned } from "./cashgroups.js";
import { createCalendar, inWeeks } from "./cashdate.js";
import { payCat } from "./cashrows.js";

const isoOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
const MON = Object.fromEntries(MONTHS.map((m, i) => [m.toLowerCase(), i + 1]));
// 2026-12-21, 21/12/2026, 21-12-26, 21 Dec 2026, or an Excel serial number
export function toIso(t) {
  if (t instanceof Date) return t.toISOString().slice(0, 10);
  const s = String(t ?? "").trim(); if (!s) return "";
  if (/^\d{4}-/.test(s) && isoOk(s.slice(0, 10))) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[\/.\-\s]+(\d{1,2}|[A-Za-z]{3,})[\/.\-\s]+(\d{2}|\d{4})$/);
  if (m) { const mo = /^\d+$/.test(m[2]) ? +m[2] : MON[m[2].toLowerCase().slice(0, 3)], y = m[3].length === 2 ? 2000 + +m[3] : +m[3], o = `${y}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}`; if (isoOk(o)) return o; }
  if (/^20\d{6}$/.test(s)) { const o = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`; if (isoOk(o)) return o; }
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5).toISOString().slice(0, 10);
  return s;
}
const toNum = (t) => { const s = String(t ?? "").replace(/[\s,]/g, ""); if (s === "") return null; const n = Number(s); return Number.isFinite(n) ? n : NaN; };
const show = (n) => (n === "" || n == null || Number.isNaN(Number(n)) ? "" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }));
const dFull = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const isXfer = (t) => /^transfer/i.test(t || "");
const TABS = ["plan", "col", "pay", "bank", "ar", "ap"], KIND = { col: "in", pay: "out", ar: "in", ap: "out" };
const blank = () => Object.fromEntries(TABS.map((t) => [t, {}])), none = () => Object.fromEntries(TABS.map((t) => [t, []]));

export function createGrid(h) {
  const { S, c, esc } = h, A = h.A, today = () => c.todayIso;
  const G = (S.grid = { tab: "plan", ws: "", day: "", back: false, closed: false, who: false, match: false, edits: blank(), news: none(), seq: 0, err: {}, past: [], bin: false, flt: newFilter(), fltPay: newFilter("all"), sel: new Set(), ask: "", focus: null, keys: none(), max: 300 });
  const ws = () => G.ws || weekStart(today()), day = () => G.day || today();
  const units = () => { const w = h.writableUnits(); return S.scope !== "all" && w.includes(S.scope) ? [S.scope] : w; };
  const multi = () => units().length > 1;
  const isLine = (t) => t === "ar" || t === "ap", isDay = (t) => t === "col" || t === "pay";
  const rem = (it) => remainingOf(it, S.log);

  // ---------- columns ----------
  const unitCol = (fixed) => (multi() ? [{ k: "unit", t: "sel", label: "Unit", w: 150, fixed, opts: h.writableUnits().map((u) => [u, h.ushort(u)]) }] : []);
  const PRI = [["High", "High"], ["Normal", "Normal"], ["Low", "Low"]];
  const lineCols = (who, due, done) => [...unitCol(true), { k: "party", t: "text", label: who, w: 200 }, { k: "left", t: "num", label: "Remaining (ETB)", w: 132 }, ...(who === "Customer" ? [{ k: "typeCode", t: "text", label: "Category", w: 185, list: "gr-types" }] : []), { k: "expected", t: "date", label: due, w: 108 }, { k: "priority", t: "sel", label: "Priority", w: 84, opts: PRI }, { k: "_done", t: "ro", label: done, w: 120 }, { k: "_orig", t: "ro", label: "Original", w: 120 },
    ...(who === "Customer" ? (S.groups ? [{ k: "_grp", t: "ro", label: "Mark", w: 110 }] : []) : [{ k: "typeCode", t: "text", label: "Category", w: 130, list: "gr-types" }]), { k: "ref", t: "text", label: "Invoice / LC ref", w: 115 }, { k: "description", t: "text", label: "Description", w: 200 }];
  const dayCols = (who, bank) => [{ k: "day", t: "date", label: "Date", w: 110 }, ...unitCol(), { k: "party", t: "text", label: who, w: 170 }, { k: "description", t: "text", label: "Description", w: 185 }, { k: "typeCode", t: "text", label: "Type", w: 95, list: "gr-types" },
    { k: "amount", t: "num", label: "Amount (ETB)", w: 130 }, { k: "bank", t: "text", label: bank, w: 135, list: "gr-banks" }, { k: "note", t: "text", label: "Check no. / ref", w: 115 }, { k: "itemCode", t: "text", label: "Take off line", w: 115, list: "gr-codes" }, { k: "_left", t: "ro", label: "Line remaining", w: 120 }];
  const SHEETS = {
    plan: { label: "Weekly plan", hint: "Put the most important payments on top: drag ⠿, or tick rows and use Move. Everyone sees this order on This week. “Bank after paying” goes red where the money runs out: move those down, or tick them and defer them. What is not paid this week moves to next week by itself.", cols: () => [{ k: "itemCode", t: "ro", label: "Line", w: 84 }, ...unitCol(true), { k: "kind", t: "sel", label: "Collect / Pay", w: 84, opts: [["out", "Pay"], ["in", "Collect"]], fixed: true },
      { k: "priority", t: "sel", label: "Priority", w: 84, opts: PRI }, { k: "party", t: "text", label: "Who", w: 175 }, { k: "expected", t: "date", label: "Due date", w: 104 }, { k: "_roll", t: "ro", label: "Carried over", w: 96 }, { k: "_left", t: "ro", label: "Remaining", w: 116 }, { k: "planned", t: "num", label: "Planned this week", w: 128 }, { k: "_bank", t: "ro", label: "Bank after paying", w: 128 }, { k: "_wk", t: "ro", label: "Done this week", w: 116 }, { k: "description", t: "text", label: "Description", w: 220 }] },
    col: { label: "Daily collection", hint: "Money received, one row each. Put the line's code in “Take off line” and the amount comes off the receivable by itself. For money moved between our own banks write Transfer as the type.", cols: () => dayCols("Received from", "Credited to bank") },
    pay: { label: "Daily payment", hint: "Money paid, one row each. Put the line's code in “Take off line” and the amount comes off the payable by itself. For money moved between our own banks write Transfer as the type.", cols: () => dayCols("Paid to", "Paid from bank") },
    bank: { label: "Bank balance", hint: "Each bank account at the end of the day. Closing = opening + in − out, unless you type it.", cols: () => [{ k: "day", t: "date", label: "Date", w: 110 }, ...unitCol(), { k: "bank", t: "text", label: "Bank account", w: 200, list: "gr-banks" }, { k: "opening", t: "num", label: "Opening", w: 135 }, { k: "inflow", t: "num", label: "In", w: 135 }, { k: "outflow", t: "num", label: "Out", w: 135 }, { k: "closing", t: "num", label: "Closing", w: 140 }] },
    ar: { label: "Account receivable", hint: "Who owes us. Type what still remains. Clear the amount when all of it is collected. Tick rows to mark them collected, record a part, defer them or delete them.", cols: () => lineCols("Customer", "Expected date", "Collected so far") },
    ap: { label: "Account payable", hint: "Whom we owe. Type what still remains. Clear the amount when all of it is paid. Tick rows to mark them paid, record a part, defer them or delete them.", cols: () => lineCols("Vendor / payee", "Due date", "Paid so far") },
  };

  // ---------- rows ----------
  const inDay = (d) => (G.back ? d <= day() : d === day());
  const byDue = (a, b) => String(a.expected || "9999").localeCompare(String(b.expected || "9999")) || String(a.code || "").localeCompare(String(b.code || ""));
  const planRows = () => weekPlan({ items: S.items.filter((i) => units().includes(i.unit)), log: S.log, week: S.week, groups: S.groups }, ws(), today());
  function source(tab) {
    const us = units(), gm = groupMap(S.groups);
    const ord = byOrder(G.ord || S.order); if (tab === "plan") return planRows().sort((a, b) => (a.it.kind === "out" ? 0 : 1) - (b.it.kind === "out" ? 0 : 1) || (a.left < 0.5) - (b.left < 0.5) || ord(a, b)).map((p) => ({ id: p.it.id, ...p.it, src: p }));
    if (isLine(tab)) return S.items.filter((i) => i.kind === KIND[tab] && us.includes(i.unit) && (i.status === "open" ? !G.closed : G.closed) && (tab === "ar" ? inFilter(gm, G.flt, i) : inFilter(gm, G.fltPay, i, payCat))).sort((a, b) => (tab === "ar" ? noCollect(gm, a) - noCollect(gm, b) : 0) || byDue(a, b));
    const cmp = (a, b) => b.day.localeCompare(a.day) || h.ushort(a.unit).localeCompare(h.ushort(b.unit)) || String(a.bank).localeCompare(String(b.bank));
    if (tab === "bank") return S.bank.filter((b) => us.includes(b.unit) && inDay(b.day)).sort(cmp);
    return S.log.filter((l) => l.kind === KIND[tab] && us.includes(l.unit) && inDay(l.day)).sort(cmp);
  }
  const allOf = (tab) => (tab === "plan" ? source("plan") : isLine(tab) ? S.items.filter((i) => i.kind === KIND[tab]) : tab === "bank" ? S.bank : S.log.filter((l) => l.kind === KIND[tab]));
  const lineByCode = (code) => { const x = String(code || "").trim().toUpperCase(); return x ? S.items.find((i) => String(i.code || "").toUpperCase() === x) || null : null; };
  function srcVal(tab, r, k) {
    if (k === "expected") return r.status === "open" && lcEarly(r) ? dueOf(r, today()) : r.status === "open" && lcHere(r) && !rightWeek(r, today()) ? "" : String(r.expected || "").slice(0, 10);
    if (k === "_grp") return noCollect(groupMap(S.groups), r) ? LOST : "";
    if (k === "left") return String(rem(r)); if (k === "_orig") return show(originalOf(r)); if (k === "_done") return show(r2(originalOf(r) - rem(r)));
    if (k === "_roll") { const n = r.src.date < ws() ? Math.ceil((Date.parse(ws()) - Date.parse(r.src.date)) / 6048e5) : 0; return n ? `${n} week${n > 1 ? "s" : ""}` : ""; }
    if (k === "_bank") return runOf()[r.id] ?? "";
    if (k === "_wk") return show(r.src.done); if (k === "planned") return String(r.src.planned); if (tab === "plan" && k === "itemCode") return r.code || "";
    if (tab === "plan" && k === "_left") return show(rem(r));
    return r[k] == null ? "" : String(r[k]);
  }
  // the bank balance after each planned payment, in the order of the list (this week and later weeks only)
  let run = null;
  function runOf() {
    if (run) return run; run = {}; if (addDays(ws(), 6) < today()) return run; const left = {};
    for (const p of source("plan")) { if (p.kind !== "out") continue; const u = p.unit; if (!(u in left)) { const b = bankAt(S.bank, u, today()); left[u] = b.has ? b.total : null; } if (left[u] === null || p.src.left < 0.5) continue; left[u] = r2(left[u] - p.src.left); run[p.id] = show(Math.round(left[u])); }
    return run;
  }
  const rowsOf = (tab) => [...G.news[tab].map((n) => ({ key: n.key, src: null, init: n })), ...source(tab).map((r) => ({ key: r.id, src: r }))];
  function val(tab, vr, k) {
    const e = G.edits[tab][vr.key]; if (e && k in e) return e[k];
    if (k === "_left" && (isDay(tab) || !vr.src)) { const it = lineByCode(val(tab, vr, "itemCode")); return it ? show(rem(it)) : ""; }
    if (vr.src) return srcVal(tab, vr.src, k);
    return (vr.init && vr.init[k]) ?? (k === "priority" ? "Normal" : "");
  }
  const DEFAULTS = ["kind", "unit", "priority", "day"];
  const newRow = (tab, init) => { const key = "n" + ++G.seq, us = units(); G.news[tab].push({ key, unit: us.length === 1 ? us[0] : "", day: day(), kind: "out", ...(init || {}) }); return key; };
  const touched = (tab, key) => Object.keys(G.edits[tab][key] || {}).length > 0;
  const filled = (tab, key) => Object.entries(G.edits[tab][key] || {}).some(([k, v]) => String(v).trim() !== "" && !DEFAULTS.includes(k));
  const isNew = (tab, key) => G.news[tab].some((n) => n.key === key);
  // undo inside the sheet: how the unsaved cells were before each change (typing in one cell counts as one change)
  const mark = (tag) => { const p = G.past, l = p[p.length - 1]; if (tag && l && l.tag === tag) return; p.push({ tag, t: performance.now(), was: JSON.stringify([G.edits, G.news]), tab: G.tab }); if (p.length > 100) p.shift(); };
  function undo() {
    // the most recent change first, saved or not
    const lp = G.past[G.past.length - 1], ls = S.undos[S.undos.length - 1]; if (ls && (!lp || ls.t > lp.t)) return h.undoLast();
    const now = JSON.stringify([G.edits, G.news]); let p; do p = G.past.pop(); while (p && p.was === now);
    if (p) { const a = document.activeElement, f = a && a.dataset && a.dataset.g ? { ...a.dataset } : null; [G.edits, G.news] = JSON.parse(p.was); G.err = {}; G.tab = p.tab; if (f && f.g === G.tab) focusCell(f.g, f.key, f.k); else c.render(); return; }
    if (S.undos.length) return h.undoLast(); c.toast("Nothing to undo");
  }
  const pending = (tab) => Object.keys(G.edits[tab]).filter((k) => (isNew(tab, k) ? filled(tab, k) : touched(tab, k)));
  const changed = () => sum(TABS, (t) => pending(t).length);

  // ---------- drawing ----------
  function cell(tab, vr, col, ri) {
    if (col.k === "_grp") return `<td class="ro">${vr.src ? esc(srcVal(tab, vr.src, "_grp")) : ""}</td>`;
    if (tab === "plan" && col.k === "itemCode") return `<td class="ro">${vr.src ? esc(vr.src.code || "") : '<span title="The app gives the code when you save">Auto</span>'}</td>`;
    const v = val(tab, vr, col.k), e = G.edits[tab][vr.key], bad = G.err[vr.key] && G.err[vr.key].k === col.k ? " bad" : "", a = `data-g="${tab}" data-key="${esc(vr.key)}" data-k="${col.k}" data-grow="${ri}" aria-label="${esc(col.label)}, row ${ri + 1}"`;
    if (col.t === "ro" || (col.fixed && vr.src)) return `<td class="ro${col.t === "ro" ? " num" : ""}${col.k === "_bank" && String(v).startsWith("-") ? " neg" : ""}">${esc(col.k === "kind" ? (v === "in" ? "Collect" : "Pay") : col.k === "unit" ? h.ushort(v) : v)}</td>`;
    if (col.t === "sel") { const opts = col.opts.some((o) => o[0] === v) ? col.opts : [[v, v || "Choose"], ...col.opts]; return `<td><select ${a} class="xc${bad}">${opts.map(([x, l]) => `<option value="${esc(x)}" ${x === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></td>`; }
    if (col.t === "date") return `<td><input type="text" size="1" ${a} class="xc${bad}${(isLine(tab) || tab === "plan") && vr.src && !(e && col.k in e) && needsWeek(vr.src, today()) ? " ask" : ""}" value="${esc(v)}" placeholder="${vr.src && lcHere(vr.src) ? "Set the week" : "yyyy-mm-dd"}"${isLine(tab) && vr.src && needsWeek(vr.src, today()) ? ` title="Finance has to give the week for this line"` : ""} inputmode="numeric" autocomplete="off" aria-haspopup="dialog"></td>`;
    if (col.t === "num") return `<td><input type="text" size="1" ${a} class="xc num${bad}" value="${esc(e && col.k in e ? v : show(v))}" inputmode="decimal"${col.k === "left" && vr.src && !toNum(v) && vr.src.status === "open" ? ` placeholder="${tab === "ar" ? "Collected in full" : "Paid in full"}"` : ""}></td>`;
    const ph = col.k === "itemCode" && isDay(tab) && !v ? suggest(tab, vr) : "";
    return `<td><input type="text" size="1" ${a} class="xc${bad}" value="${esc(v)}" ${col.list ? `list="${col.list}"` : ""} ${ph ? `placeholder="${esc(ph)}?" title="${esc(ph)} is open for the same name. Type it here to take this amount off that line."` : ""} autocomplete="off"></td>`;
  }
  // the one open line with the same name, offered as a hint only: the person decides
  function suggest(tab, vr) { const p = norm(val(tab, vr, "party")), u = val(tab, vr, "unit"); if (!p || isXfer(val(tab, vr, "typeCode"))) return ""; const m = S.items.filter((i) => i.status === "open" && i.kind === KIND[tab] && i.unit === u && norm(i.party) === p); return m.length === 1 ? m[0].code : ""; }
  const seg = (on, act, v, label) => `<button type="button" class="xl-seg${on ? " on" : ""}" data-cf="${act}" data-v="${v}" aria-pressed="${on}">${label}</button>`;
  function dateBar(tab) {
    if (tab === "plan") return `<span class="xl-date"><button class="btn small" data-cf="g-week" data-v="-1" aria-label="Previous week">‹</button><b>${esc(dFull(ws()))} – ${esc(dFull(addDays(ws(), 6)))}</b><button class="btn small" data-cf="g-week" data-v="1" aria-label="Next week">›</button>${ws() !== weekStart(today()) ? '<button class="btn small" data-cf="g-week" data-v="0">This week</button>' : ""}</span>`;
    if (isLine(tab)) return `<span class="xl-date">${seg(!G.closed, "g-closed", "", "Open lines")}${seg(G.closed, "g-closed", "1", tab === "ar" ? "Collected in full" : "Paid in full")}</span>`;
    return `<span class="xl-date"><button class="btn small" data-cf="g-day" data-v="-1" aria-label="Previous day">‹</button><input type="date" data-cfc="grdate" value="${esc(day())}" aria-label="Date"><button class="btn small" data-cf="g-day" data-v="1" aria-label="Next day">›</button>${day() !== today() ? '<button class="btn small" data-cf="g-day" data-v="0">Today</button>' : ""}${seg(!G.back, "g-back", "", "This day only")}${seg(G.back, "g-back", "1", "This day and earlier")}</span>`;
  }
  function emptyText(tab) {
    if (tab === "plan") return "Nothing is due this week. Add a row, or give the receivables and payables a due date in this week.";
    if (isLine(tab)) return G.closed ? "No closed lines yet." : "No open lines. Add rows, paste them from Excel, or upload the unit's Excel above.";
    const us = units(), all = allOf(tab).filter((r) => us.includes(r.unit) && r.day < day()).map((r) => r.day).sort(), last = all[all.length - 1];
    return `Nothing entered ${G.back ? "up to" : "for"} ${esc(dFull(day()))}.${last && !G.back ? ` The last day with entries is <button type="button" class="lnk" data-cf="g-goto" data-v="${esc(last)}">${esc(dFull(last))}</button>.` : ""}`;
  }
  function totals(tab, rows) {
    const t = (k, f) => sum(rows.filter(f || (() => true)), (r) => { const x = toNum(val(tab, r, k)); return Number.isNaN(x) ? 0 : x || 0; }), b = (l, v) => `<span>${l} <b>${show(v) || 0}</b></span>`, mine = (kd) => (r) => val(tab, r, "kind") === kd;
    if (tab === "plan") { const o = t("planned", mine("out")), i = t("planned", mine("in")), us = units().map((u) => bankAt(S.bank, u, today())), bk = r2(sum(us, (x) => x.total)), lf = sum(source("plan").filter((p) => p.kind === "out"), (p) => p.src.left), after = r2(bk - lf);
      return b("To collect", i) + b("To pay", o) + (addDays(ws(), 6) >= today() && us.some((x) => x.has) ? b("Bank now", bk) + b("Still to pay", lf) + `<span class="${after < 0 ? "neg" : ""}">${after < 0 ? "Short by" : "Left after paying"} <b>${show(Math.abs(after)) || 0}</b></span>` : ""); }
    if (isLine(tab)) return b(tab === "ar" ? "Receivable remaining" : "Payable remaining", t("left")) + `<span>${rows.length} line${rows.length === 1 ? "" : "s"}</span>`;
    if (tab === "bank") return G.back ? `<span>${rows.length} bank rows</span>` : b("Opening", t("opening")) + b("In", t("inflow")) + b("Out", t("outflow")) + b("Closing", t("closing"));
    const x = t("amount", (r) => isXfer(val(tab, r, "typeCode"))); return b(tab === "col" ? "Collected" : "Paid", r2(t("amount") - x)) + (x ? b("Transfers between our banks (not counted)", x) : "");
  }
  // Group Finance: who has filled in what
  function whoTable() {
    const last = (arr, u) => arr.filter((r) => r.unit === u).map((r) => r.day).sort().pop(), d = (x) => (x ? `<span class="${x < addDays(today(), -3) ? "neg" : ""}">${esc(dFull(x))}</span>` : '<span class="muted">nothing yet</span>');
    return `<div class="scroll" style="margin-bottom:10px"><table class="cf-table"><thead><tr><th>Unit</th><th>Last collection</th><th>Last payment</th><th>Last bank balance</th><th class="num">Receivable remaining</th><th class="num">Payable remaining</th></tr></thead><tbody>${h.writableUnits().map((u) => { const its = S.items.filter((i) => i.unit === u && i.status === "open"), s = (k) => show(sum(its.filter((i) => i.kind === k && !(k === "in" && isOwn(i))), rem)) || 0; return `<tr><td><button type="button" class="lnk" data-cf="g-unit" data-v="${esc(u)}">${esc(h.uname(u))}</button></td><td>${d(last(S.log.filter((l) => l.kind === "in"), u))}</td><td>${d(last(S.log.filter((l) => l.kind === "out"), u))}</td><td>${d(last(S.bank, u))}</td><td class="num">${s("in")}</td><td class="num">${s("out")}</td></tr>`; }).join("")}</tbody></table></div>`;
  }
  function render() {
    run = null; CAL.close(); keepScroll();
    const tab = G.tab, sh = SHEETS[tab], cols = sh.cols(), all = rowsOf(tab), rows = all.slice(0, G.max); G.keys[tab] = rows.map((r) => r.key);
    const n = changed(), us = units(), W = h.writableUnits(), banks = [...new Set([...S.bank, ...S.log].filter((b) => us.includes(b.unit)).map((b) => b.bank).filter(Boolean))].sort(), want = KIND[tab];
    const codes = S.items.filter((i) => i.status === "open" && us.includes(i.unit) && (!want || i.kind === want)).map((i) => `<option value="${esc(i.code)}">${esc(`${i.party || i.description} · ${show(rem(i))} left`)}</option>`).join("");
    const types = [...new Set(["Transfer", ...S.types.filter((t) => t.active && (!want || t.kind === "both" || t.kind === want)).map((t) => t.code), ...(want === "out" ? [TOTAL_LOAN] : []), ...S.items.filter((i) => !want || i.kind === want).map((i) => i.typeCode)].filter(Boolean))];
    const body = rows.map((vr, ri) => {
      const on = G.sel.has(vr.key), tag = isLine(tab) ? (vr.src ? esc(vr.src.code || "") : "Auto") : ri + 1;
      const grip = tab === "plan" && S.order && vr.src && vr.src.src.left >= 0.5 ? `<span class="xl-grip" draggable="true" data-key="${esc(vr.key)}" title="Drag to move this line up or down" aria-hidden="true">⠿</span>` : "";
      return `<tr${vr.src ? ` data-row="${esc(vr.key)}"` : ""} class="${on ? "picked " : ""}${(vr.src ? touched(tab, vr.key) : filled(tab, vr.key)) ? "dirty" : ""}"><th class="rn${isLine(tab) ? " code" : tab === "plan" ? " grab" : ""}"><label><input type="checkbox" data-cfc="grsel" data-key="${esc(vr.key)}" ${on ? "checked" : ""} aria-label="Select row ${ri + 1}"><span>${tag}</span></label>${grip}</th>${cols.map((col) => cell(tab, vr, col, ri)).join("")}</tr>`;
    }).join("");
    const ms = matches(), err = Object.values(G.err)[0], canAdd = !(isLine(tab) && G.closed);
    return `<section class="xl">
      ${W.length > 1 ? `<div class="xl-bar"><label for="grUnit" class="small muted">Unit</label><select id="grUnit" data-cfc="grunit"><option value="all">All units</option>${W.map((u) => `<option value="${esc(u)}" ${S.scope === u ? "selected" : ""}>${esc(h.uname(u))}</option>`).join("")}</select><button class="btn small" data-cf="g-who">${G.who ? "Hide who has filled in" : "Who has filled in"}</button></div>${G.who ? whoTable() : ""}` : ""}
      ${ms.length ? (G.match ? matchPanel(ms) : `<div class="xl-bar"><span class="small">${ms.length} amount${ms.length > 1 ? "s" : ""} came off the accounts without a daily entry.</span><button class="lnk" data-cf="g-match">Match them</button></div>`) : ""}
      ${h.dates.bar()}
      <div class="xl-tabs top" role="tablist">${TABS.map((k) => `<button type="button" role="tab" aria-selected="${k === tab}" class="xl-tab${k === tab ? " on" : ""}" data-cf="g-tab" data-v="${k}">${SHEETS[k].label}${pending(k).length ? ` <span class="xl-dot" title="Not saved yet">${pending(k).length}</span>` : ""}</button>`).join("")}</div>
      <div class="xl-bar in">${dateBar(tab)}<span class="xl-acts">${canAdd ? `<button class="btn small" data-cf="g-add">+ Add row</button><button class="btn small" data-cf="g-add" data-n="10">+ 10 rows</button>` : ""}${tab === "bank" && us.length === 1 && !G.back ? `<button class="btn small" data-cf="g-banks" title="One row for each bank account, opening with the last closing balance">Fill in all banks</button>` : ""}${binOf(tab).length ? `<button class="btn small" data-cf="g-bin" aria-expanded="${G.bin}">Deleted (${binOf(tab).length})</button>` : ""}<button class="btn small" data-cf="g-undo" ${G.past.length || S.undos.length ? "" : "disabled"} title="Take back the last change (Ctrl+Z)">↶ Undo</button><button class="btn small" data-cf="g-discard" ${n ? "" : "disabled"}>Discard</button><button class="btn primary small" data-cf="g-save" ${n ? "" : "disabled"}>Save${n ? ` ${n} change${n > 1 ? "s" : ""}` : ""}</button></span></div>
      ${groupFilter(tab)}<div id="xlSel">${selBar()}</div>${err ? `<div class="cf-note neg" role="alert">${esc(err.msg)}</div>` : ""}${G.bin ? binPanel(tab) : ""}
      <div class="xl-scroll"><table class="xl-grid"><thead><tr><th class="rn${isLine(tab) ? " code" : tab === "plan" ? " grab" : ""}"><label><input type="checkbox" data-cfc="grall" ${rows.length && rows.every((r) => G.sel.has(r.key)) ? "checked" : ""} aria-label="Select all rows"><span>${isLine(tab) ? "Line" : ""}</span></label></th>${cols.map((col) => `<th style="min-width:${col.w}px" class="${(col.t === "num" || col.t === "ro") && col.k !== "itemCode" && col.k !== "_grp" ? "num" : ""}">${esc(col.label)}</th>`).join("")}</tr></thead>
        <tbody>${body || `<tr><td colspan="${cols.length + 1}" class="muted xl-empty">${emptyText(tab)}</td></tr>`}${canAdd ? `<tr class="xl-addrow" data-cf="g-add"><th class="rn">+</th><td colspan="${cols.length}">Add a row</td></tr>` : ""}</tbody></table></div>
      <div class="xl-foot">${totals(tab, all)}${all.length > rows.length ? `<button class="lnk" data-cf="g-more">Showing ${rows.length} of ${all.length}. Show more</button>` : ""}</div>
      <datalist id="gr-banks">${banks.map((b) => `<option value="${esc(b)}">`).join("")}</datalist><datalist id="gr-codes">${codes}</datalist><datalist id="gr-types">${types.map((x) => `<option value="${esc(x)}">`).join("")}</datalist></section>`;
  }

  // ---------- ticked rows: one bar with what can be done with them ----------
  const picked = () => rowsOf(G.tab).filter((r) => G.sel.has(r.key));
  function selBar() {
    const tab = G.tab, rs = picked(), n = rs.length; if (!n) return `<div class="small muted xl-hint">${esc(tab === "plan" && !S.order ? "High priority on top. “Bank after paying” goes red where the money runs out: lower the priority of those, or tick them and defer them. What is not paid this week moves to next week by itself." : SHEETS[tab].hint)}</div>`;
    const b = (act, label, v, cls) => `<button type="button" class="btn small${cls ? " " + cls : ""}" data-cf="${act}" data-v="${v || ""}">${label}</button>`, line = isLine(tab), closed = line && G.closed, saved = rs.filter((r) => r.src), what = `${n} ${line || tab === "plan" ? "line" : "row"}${n > 1 ? "s" : ""}`, off = b("g-unsel", "Cancel", "", "ghost");
    if (G.ask === "del") { const k = line || tab === "plan" ? sum(saved, (r) => linked(r.src)) : 0; return `<div class="xl-sel ask" role="alertdialog"><b>Delete ${what} because ${n > 1 ? "they are" : "it is"} not correct?</b>${k ? `<span class="small">${k} daily entr${k > 1 ? "ies stay" : "y stays"} in the daily sheets.</span>` : ""}${b("g-dodel", "Yes, delete", "", "primary")}${b("g-ask", "Keep", "", "ghost")}</div>`; }
    const early = tab === "ar" && rs.every((r) => r.src && lcEarly(r.src));
    const one = n === 1 && saved.length && (line || tab === "plan") && saved[0].src.status === "open" && rem(saved[0].src) > 0.5 ? saved[0].src : null;
    const lone = n === 1 && saved.length && (line || tab === "plan") ? saved[0].src : null;
    if (G.ask === "part" && one) return partForm(one); if (G.ask === "match" && lone) return matchForm(S.items.find((i) => i.id === lone.id) || lone);
    return `<div class="xl-sel"><b>${what} ticked</b>${line && !closed ? b("g-paid", tab === "ar" ? "Collected in full" : "Paid in full") : ""}${one ? b("g-ask", one.kind === "in" ? "Part collected" : "Part paid", "part") : ""}${lone ? b("g-ask", lone.kind === "in" ? "Match with daily collection" : "Match with daily payment", "match") : ""}
      ${(line && !closed) || tab === "plan" ? `${tab === "plan" && S.order && saved.length ? `<span class="xl-grp"><span class="small muted">Move</span>${b("g-shift", "↑ Up", "up")}${b("g-shift", "↓ Down", "down")}${b("g-shift", "To the top", "top")}</span>` : ""}<span class="xl-grp"><span class="small muted">${early ? "Move later" : "Defer"}</span>${[1, 2, 3, 4].map((k) => b("g-move", k === 1 ? (early ? "1 week" : "Next week") : k + " weeks", String(k))).join("")}</span>` : ""}
      ${tab === "ar" && saved.length ? `<span class="xl-grp"><label class="small muted" for="grCat">Category</label><select id="grCat" data-cfc="grcat"><option value="">Change to…</option>${catList().map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select>${saved.every((r) => lcStage(r.src)) ? b("g-cat", "At customs", STAGES[2][2]) + b("g-cat", "In stock", STAGES[3][2]) : ""}${S.groups && !saved.every((r) => isOwn(r.src)) ? (saved.every((r) => isLost(groupMap(S.groups), r.src)) ? b("g-grp", "Collectable again", "") : b("g-grp", LOST, "A")) : ""}</span>` : ""}
      ${line && !closed && saved.length ? b("g-plan", "Put in this week's plan") : ""}${tab === "plan" ? b("g-out", "Take out of this week") : ""}${n === 1 && saved.length ? `<button type="button" class="btn small" data-cf="trace" data-id="${esc(saved[0].src.id)}" data-t="${line || tab === "plan" ? "item" : "row"}">History</button>` : ""}${b("g-ask", "Delete, not correct", "del", "danger")}${off}</div>`;
  }
  // ---------- order of the lines: shown at once, saved a moment later, so several moves in a row are one save ----------
  let ordT = 0, ordWas = null;
  const openIds = () => source("plan").filter((r) => r.src.left >= 0.5).map((r) => r.id);   // payments first, then collections
  function setOrder(ids, was) {
    G.ord = new Map([...(G.ord || new Map((S.order || []).map((o) => [o.itemId, o.pos]))), ...ids.map((id, i) => [id, i + 1])]); ordWas = ordWas || was; c.render(); clearTimeout(ordT);
    ordT = setTimeout(async () => {
      const back = ordWas, put = async (list) => { const r = await c.api().saveCfOrder(A(), list); if (!(r && r.error)) { const s = new Set(list); S.order = [...(S.order || []).filter((o) => !s.has(o.itemId)), ...list.map((id, i) => ({ itemId: id, pos: i + 1, unit: (S.items.find((x) => x.id === id) || {}).unit }))]; } return r; };
      if (S.busy) { setOrder(ids, back); return; } ordWas = null; const ok = await h.run(() => put(ids), "", true); G.ord = null; if (ok) h.pushUndo("New order saved", { steps: [() => put(back)] }); c.render();
    }, 700);
  }
  function place(keys, to) { const was = openIds(), mv = was.filter((id) => keys.includes(id)); if (!mv.length) return; const next = to(was, mv); if (next.join() !== was.join()) setOrder(next, was); }
  const shift = (how) => place(picked().filter((r) => r.src).map((r) => r.key), (was, mv) => {
    if (how === "top") return [...mv, ...was.filter((id) => !mv.includes(id))]; const a = [...was], on = (id) => mv.includes(id), kind = (id) => (S.items.find((i) => i.id === id) || {}).kind, swap = (i, k) => { if (on(a[i]) && !on(a[k]) && kind(a[i]) === kind(a[k])) [a[i], a[k]] = [a[k], a[i]]; };
    if (how === "up") for (let i = 1; i < a.length; i++) swap(i, i - 1); else for (let i = a.length - 2; i >= 0; i--) swap(i, i + 1); return a;
  });
  // dropped on another row: a ticked row takes the other ticked rows with it
  function dropRow(key, target, after) { if (key === target) return; const keys = G.sel.has(key) ? picked().filter((r) => r.src).map((r) => r.key) : [key]; place(keys, (was, mv) => { if (mv.includes(target)) return was; const rest = was.filter((id) => !mv.includes(id)), i = rest.indexOf(target); if (i < 0) return was; rest.splice(i + (after ? 1 : 0), 0, ...mv); return rest; }); }

  // ---------- part of a line was collected or paid ----------
  // It is a daily entry like any other (it shows in Daily collection / payment and in the cash movement) that names the line, so the amount comes off by itself.
  function partForm(it) {
    const inn = it.kind === "in";
    return `<div class="xl-sel xl-part" role="form" aria-label="${inn ? "Part collected" : "Part paid"}"><b>${inn ? "Part collected from" : "Part paid to"} ${esc(it.party || it.description)}</b><span class="small">${show(rem(it))} remaining</span>
      <span class="xl-pf"><label>Amount<input type="text" id="pcAmt" inputmode="decimal" autocomplete="off"></label><label>Date<input type="date" id="pcDay" value="${today()}" max="${today()}"></label><label>${inn ? "Into bank" : "From bank"}<input type="text" id="pcBank" list="gr-banks" value="${esc(h.lastBank(it.unit, it.kind))}"></label><button type="button" class="btn small primary" data-cf="g-part">Record it</button><button type="button" class="btn small ghost" data-cf="g-ask" data-v="">Back</button></span>
      <span class="small" style="flex-basis:100%">Already in the daily sheet? <button type="button" class="lnk" data-cf="g-ask" data-v="match">Match it instead</button></span></div>`;
  }
  async function part() {
    const r = picked()[0], it = r && r.src && S.items.find((i) => i.id === r.src.id); if (!it) return; const el = (id) => document.getElementById(id), say = (m, id) => { c.toast(m); if (el(id)) el(id).focus(); }, left = rem(it);
    if (touched(G.tab, r.key)) { c.toast("Save or undo your change on this line first"); return; }
    let row; {
      const a = toNum(el("pcAmt").value), d = el("pcDay").value, bank = el("pcBank").value.trim(); if (!(a > 0)) return say("Write the amount", "pcAmt"); if (a > left + 0.005) return say(`Only ${show(left)} remains on this line`, "pcAmt"); if (!isoOk(d) || d > today()) return say("Choose the date, today or before", "pcDay"); if (!bank) return say("Write the bank", "pcBank");
      const known = [...new Set(S.bank.filter((b) => b.unit === it.unit).map((b) => b.bank))].find((b) => norm(b) === norm(bank)) || bank, same = S.log.find((l) => l.unit === it.unit && l.kind === it.kind && l.day === d && Math.abs(num(l.amount) - a) < 0.005 && norm(l.bank) === norm(known));
      if (same && el("pcAmt").dataset.sure !== String(a)) { el("pcAmt").dataset.sure = String(a); c.toast(`${show(a)} on ${dFull(d)} from ${known} is already in the daily sheet${same.party ? ` (${same.party})` : ""}. Press Record again only if this is another one.`); return; }
      row = { unit: it.unit, day: d, kind: it.kind, bank: known, amount: r2(a), currency: "ETB", party: it.party || it.description, description: it.party ? it.description : "", typeCode: it.typeCode, note: "" };
    }
    const now = r2(left - num(row.amount)); unsel();
    await h.run(async () => { const res = await c.api().saveCfLog(A(), h.logRow({ ...row, itemId: it.id, itemCode: it.code || "" })); if (res && res.error) return res; return h.setOpen(it.id, r2(loggedOf(S.log.filter((l) => l.id !== row.id), it.id) + num(row.amount)), row.day); }, `${show(row.amount)} ${it.kind === "in" ? "collected" : "paid"}, ${now > 0.005 ? show(now) + " remains" : "nothing remains"}`);
  }
  // ---------- match a line with entries that are already in Daily collection / Daily payment ----------
  // `off` = the unit had already lowered the balance for this money, so what remains must not go down a second time.
  const M = { on: new Set(), q: "", off: true };
  const line1 = () => { const r = picked()[0]; return r && r.src ? S.items.find((i) => i.id === r.src.id) : null; };
  const offOf = (it) => Math.max(0, it.status === "open" ? takenOf(it) : r2(originalOf(it) - loggedOf(S.log, it.id)));
  function dailyFor(it) {
    const w = norm(`${it.party} ${it.description}`).split(" ").filter((x) => x.length > 3), hit = (l) => norm(l.party).split(" ").filter((x) => w.includes(x)).length, goal = [rem(it), offOf(it)].filter((x) => x > 1), near = (l) => goal.some((g) => num(l.amount) >= g * 0.88 && num(l.amount) <= g * 1.005), q = norm(M.q), raw = M.q.replace(/[\s,]/g, "");
    return S.log.filter((l) => l.unit === it.unit && l.kind === it.kind && !l.itemId && !isXfer(l.typeCode)).map((l) => ({ l, s: (near(l) ? 4 : 0) + Math.min(3, hit(l)) }))
      .filter(({ l }) => !q || M.on.has(l.id) || norm([l.party, l.description, l.bank, dFull(l.day)].join(" ")).includes(q) || (raw && /^[\d.]+$/.test(raw) && String(l.amount).startsWith(raw))).sort((a, b) => b.s - a.s || b.l.day.localeCompare(a.l.day) || num(b.l.amount) - num(a.l.amount));
  }
  const entryRow = (l, box, s) => `<tr${s >= 2 ? ' class="hint"' : ""}><td>${box}</td><td>${esc(dFull(l.day))}</td><td><b>${esc(l.party || "No name given")}</b><div class="small muted">${esc(l.description || "")}</div></td><td>${esc(l.bank || "")}</td><td class="num">${show(l.amount)}</td></tr>`;
  function matchList(it) { const ls = dailyFor(it), top = ls.slice(0, 60); return `<table class="cf-table"><tbody>${top.map(({ l, s }) => entryRow(l, `<input type="checkbox" data-cfc="grmon" data-id="${esc(l.id)}" ${M.on.has(l.id) ? "checked" : ""} aria-label="Match ${esc(show(l.amount))} of ${esc(dFull(l.day))}">`, s)).join("") || `<tr><td class="muted">${M.q ? "Nothing found." : `Every ${it.kind === "in" ? "collection" : "payment"} is already matched.`}</td></tr>`}</tbody></table>${ls.length > 60 ? `<div class="small muted">Showing 60 of ${ls.length}. Search to find the others.</div>` : ""}`; }
  // what the chosen entries do to the line
  function matchSum(it) { const t = r2(sum(S.log.filter((l) => M.on.has(l.id)), (l) => l.amount)), left = rem(it), already = M.off ? Math.min(offOf(it), t) : 0, less = r2(t - already); return { t, left, already, less, after: r2(left - less), over: less > left + 0.005 }; }
  function matchFoot(it) {
    const m = matchSum(it), inn = it.kind === "in", ask = offOf(it) > 1 && it.status === "open";
    return `${ask ? `<span class="small">${show(offOf(it))} was already taken off this line without an entry. Is this that money?</span><label class="small"><input type="radio" name="mtOff" data-cfc="grmoff" value="1" ${M.off ? "checked" : ""}> Yes, what remains stays</label><label class="small"><input type="radio" name="mtOff" data-cfc="grmoff" value="" ${M.off ? "" : "checked"}> No, take it off now</label>` : ""}
      <span style="flex-basis:100%"></span><b>${M.on.size ? `${M.on.size} chosen, ${show(m.t)}` : `Tick the ${inn ? "collection" : "payment"} that belongs to this line`}</b>${M.on.size ? `<span class="small${m.over ? " neg" : ""}">${m.over ? `More than the ${show(m.left) || 0} that remains` : `Remaining after: ${show(m.after) || 0}`}</span>` : ""}<button type="button" class="btn small primary" data-cf="g-mdo" ${M.on.size && !m.over ? "" : "disabled"}>Match</button><button type="button" class="btn small ghost" data-cf="g-ask" data-v="">Back</button>`;
  }
  function matchForm(it) {
    const inn = it.kind === "in", mine = S.log.filter((l) => l.itemId === it.id).sort((a, b) => a.day.localeCompare(b.day));
    return `<div class="xl-sel xl-part" role="form" aria-label="Match with the daily sheet"><b>Match ${esc(it.party || it.description)} with ${inn ? "Daily collection" : "Daily payment"}</b><span class="small">${it.status === "open" ? show(rem(it)) + " remaining" : inn ? "collected in full" : "paid in full"}</span>
      ${mine.length ? `<div class="mt-box"><div class="small muted">Already matched</div><table class="cf-table"><tbody>${mine.map((l) => entryRow(l, `<button type="button" class="btn small" data-cf="g-munlink" data-id="${esc(l.id)}">Unmatch</button>`, 0)).join("")}</tbody></table></div>` : ""}
      <span class="xl-pf"><label>Find a name, bank, date or amount<input type="text" id="mtFind" value="${esc(M.q)}" autocomplete="off" placeholder="The likely ones are on top"></label></span><div class="mt-box" id="mtList">${matchList(it)}</div><div class="mt-foot" id="mtFoot">${matchFoot(it)}</div></div>`;
  }
  const paintFoot = () => { const it = line1(), e = document.getElementById("mtFoot"); if (it && e) e.innerHTML = matchFoot(it); };
  function matchFind(v) { M.q = v; const it = line1(), e = document.getElementById("mtList"); if (it && e) e.innerHTML = matchList(it); }
  const closeIf = async (it, amount, logged, day) => { const full = r2(amount - logged) <= 0.005; if (full === (it.status !== "open")) return { ok: true }; return c.api().saveCfItem(A(), h.itemRow({ ...it, amount, total: Math.max(originalOf(it), amount), status: full ? "settled" : "open", settledOn: full ? day || today() : "" })); };
  async function matchSave() {
    const it = line1(); if (!it || !M.on.size) return; if (touched(G.tab, it.id)) { c.toast("Save or undo your change on this line first"); return; }
    const m = matchSum(it), logs = S.log.filter((l) => M.on.has(l.id) && !l.itemId); if (m.over || !logs.length) return; const amount = r2(num(it.amount) + m.already), logged = r2(loggedOf(S.log, it.id) + m.t), last = logs.map((l) => l.day).sort().pop(); unsel(); M.on.clear();
    await h.run(async () => {
      if (m.already > 0.005) { const r = await c.api().saveCfItem(A(), h.itemRow({ ...it, amount, total: Math.max(originalOf(it), amount) }, MATCHED)); if (r && r.error) return r; }
      for (const l of logs) { const r = await c.api().saveCfLog(A(), { ...h.logRow({ ...l, party: l.party || it.party, description: /Add who paid\.?$/.test(l.description || "") ? `Bank inflow, matched with ${it.code || it.party}` : l.description, typeCode: l.typeCode || it.typeCode, itemId: it.id, itemCode: it.code || "" }), src: MATCHED }); if (r && r.error) return r; }
      return it.status === "open" ? closeIf(it, amount, logged, last) : { ok: true };
    }, `Matched with ${it.party || it.code}: ${m.after > 0.005 ? show(m.after) + " remains" : "nothing remains"}`);
  }
  async function unmatch(id) {
    const l = S.log.find((x) => x.id === id), it = l && S.items.find((i) => i.id === l.itemId); if (!it) return; const logged = r2(loggedOf(S.log, it.id) - num(l.amount)), left = r2(num(it.amount) - logged);
    await h.run(async () => { const r = await c.api().saveCfLog(A(), h.logRow({ ...l, itemId: "", itemCode: "" })); if (r && r.error) return r; return closeIf(it, num(it.amount), logged, it.settledOn); }, `Not matched any more: ${show(left) || 0} remains`);
  }
  const paintSel = () => { const e = document.getElementById("xlSel"); if (e) e.innerHTML = selBar(); document.querySelectorAll('[data-cfc="grsel"]').forEach((x) => { x.checked = G.sel.has(x.dataset.key); x.closest("tr").classList.toggle("picked", x.checked); }); const a = document.querySelector('[data-cfc="grall"]'); if (a) { a.checked = G.keys[G.tab].length > 0 && G.keys[G.tab].every((k) => G.sel.has(k)); a.indeterminate = !a.checked && G.sel.size > 0; } };
  const unsel = () => { G.sel.clear(); G.ask = ""; };
  // the sheet stays where it was scrolled to when it is drawn again
  function keepScroll() { const e = document.querySelector(".xl-scroll"); if (!e || G.drawn !== G.tab) { G.drawn = G.tab; return; } const t = e.scrollTop, l = e.scrollLeft; if (t || l) queueMicrotask(() => { const n = document.querySelector(".xl-scroll"); if (n) { n.scrollTop = t; n.scrollLeft = l; } }); }
  // fill one cell of every ticked row; nothing is saved until Save
  function fillPicked(k, f) { mark(""); for (const r of picked()) { const v = f(r); if (v !== null) setField(G.tab, r.key, k, v); } unsel(); c.render(); }
  const canChange = (r) => !r.src || !isLine(G.tab) || r.src.status === "open";

  // ---------- deleted rows of this sheet, to bring back ----------
  const binOf = (tab) => (isLine(tab) ? S.itemsAll : isDay(tab) ? S.logAll : []).filter((r) => r.deletedAt && r.kind === KIND[tab] && units().includes(r.unit)).sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
  const binPanel = (tab) => { const b = binOf(tab); return b.length ? `<div class="xl-match"><div class="xl-bar"><b>Deleted from this sheet</b><button class="btn small ghost" data-cf="g-bin">Hide</button></div><div class="scroll"><table class="cf-table"><thead><tr><th>What</th><th class="num">Amount</th><th>Deleted</th><th></th></tr></thead><tbody>${b.slice(0, 50).map((r) => `<tr><td>${esc(r.party || r.description || "(no name)")}<div class="small muted">${esc([r.code, r.day && dFull(r.day), r.party && r.description].filter(Boolean).join(" · "))}</div></td><td class="num">${show(r.amount)}</td><td class="small">${esc(r.deletedBy || "")} · ${esc(dFull(r.deletedAt))}</td><td><button class="btn small" data-cf="bring" data-t="${isLine(tab) ? "cf_items" : "cf_log"}" data-id="${esc(r.id)}">Bring back</button></td></tr>`).join("")}</tbody></table></div></div>` : ""; };

  // ---------- editing ----------
  const colsOf = (tab, vr) => SHEETS[tab].cols().filter((x) => x.t !== "ro" && !(x.fixed && vr && vr.src));
  const put = (tab, key, k, v) => { (G.edits[tab][key] = G.edits[tab][key] || {})[k] = v; };
  const paint = (tab, key, k, v) => { const el = document.querySelector(`[data-g="${tab}"][data-key="${CSS.escape(key)}"][data-k="${k}"]`); if (el && el !== document.activeElement) el.value = v; };
  function setField(tab, key, k, raw) {
    const col = SHEETS[tab].cols().find((x) => x.k === k); if (!col || col.t === "ro") return;
    let v = String(raw ?? ""); if (col.t !== "text") v = v.trim(); if (col.t === "date") v = toIso(v);
    if (col.t === "sel") { const o = col.opts.find((x) => [x[0], x[1]].some((q) => String(q).toLowerCase() === v.toLowerCase())); v = o ? o[0] : v; }
    const vr = rowsOf(tab).find((r) => r.key === key); delete G.err[key];
    // typed back to what is saved: no longer a change
    if (vr && vr.src && (col.t === "num" ? r2(toNum(v)) === r2(toNum(srcVal(tab, vr.src, k))) && toNum(v) !== null : v.trim() === srcVal(tab, vr.src, k).trim())) { if (G.edits[tab][key]) { delete G.edits[tab][key][k]; if (!Object.keys(G.edits[tab][key]).length) delete G.edits[tab][key]; } }
    else put(tab, key, k, v);
    if (tab === "bank" && vr) {
      if (k === "bank" && !vr.src && val(tab, vr, "opening") === "") { const p = lastClosing(val(tab, vr, "unit"), v, val(tab, vr, "day")); if (p !== null) { put(tab, key, "opening", String(p)); paint(tab, key, "opening", show(p)); } }
      if (k !== "closing" && k !== "day" && k !== "unit") { const g = (q) => toNum(val(tab, vr, q)) || 0; if (!["opening", "inflow", "outflow"].some((q) => Number.isNaN(toNum(val(tab, vr, q))))) { const cl = r2(g("opening") + g("inflow") - g("outflow")); put(tab, key, "closing", String(cl)); paint(tab, key, "closing", show(cl)); } }
    }
    // a line's code on a new row brings its details
    if (k === "itemCode" && vr && !vr.src) { const it = lineByCode(v); if (it) { const set = tab === "plan" ? { unit: it.unit, kind: it.kind, party: it.party, description: it.description, expected: String(it.expected || "").slice(0, 10), planned: val(tab, vr, "planned") || String(rem(it)) } : { unit: it.unit, party: val(tab, vr, "party") || it.party, description: val(tab, vr, "description") || it.description, typeCode: val(tab, vr, "typeCode") || it.typeCode }; for (const [q, x] of Object.entries(set)) { put(tab, key, q, x || ""); paint(tab, key, q, q === "planned" ? show(x) : x || ""); } } }
  }
  const lastClosing = (u, bank, d) => { const r = S.bank.filter((b) => b.unit === u && norm(b.bank) === norm(bank) && b.day < d).sort((a, b) => b.day.localeCompare(a.day))[0]; return r ? num(r.closing) : null; };
  function onInput(el) { mark([el.dataset.g, el.dataset.key, el.dataset.k].join("|")); if (el.dataset.k === "expected" || el.dataset.k === "day") CAL.follow(toIso(el.value)); setField(el.dataset.g, el.dataset.key, el.dataset.k, el.value); const tr = el.closest("tr"), t = el.dataset.g; if (tr) tr.classList.toggle("dirty", isNew(t, el.dataset.key) ? filled(t, el.dataset.key) : touched(t, el.dataset.key)); refreshBar(); }
  function refreshBar() { const n = changed(), b = document.querySelector('[data-cf="g-save"]'), d = document.querySelector('[data-cf="g-discard"]'); if (b) { b.disabled = !n; b.textContent = n ? `Save ${n} change${n > 1 ? "s" : ""}` : "Save"; } if (d) d.disabled = !n; const u = document.querySelector('[data-cf="g-undo"]'); if (u) u.disabled = !(G.past.length || S.undos.length); }
  function focusCell(tab, key, k) { G.focus = { tab, key, k }; c.render(); setTimeout(() => { const f = G.focus; G.focus = null; if (!f) return; const e = document.querySelector(`[data-g="${f.tab}"][data-key="${CSS.escape(f.key)}"][data-k="${f.k}"]`); if (e) { e.focus(); if (e.select) e.select(); } }, 0); }
  function onPaste(e) {
    const el = e.target, tab = el.dataset.g, txt = (e.clipboardData || window.clipboardData).getData("text"); if (!/[\t\n]/.test(txt.replace(/\r?\n$/, ""))) return; e.preventDefault(); mark("");
    const lines = txt.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((l) => l.split("\t")), startNew = isNew(tab, el.dataset.key), k0 = el.dataset.k;
    // into a new row: fill the empty new rows and add more, never run on into saved rows. Into a saved row: the rows below it, then new ones.
    const keys = startNew ? G.news[tab].map((n) => n.key) : G.keys[tab].filter((k) => !isNew(tab, k)), r0 = keys.indexOf(el.dataset.key);
    lines.forEach((cells, i) => { let key = keys[r0 + i]; if (!key) { key = newRow(tab); keys.push(key); } const cols = colsOf(tab, isNew(tab, key) ? null : { src: true }), c0 = cols.findIndex((x) => x.k === k0); cells.forEach((t, j) => { const col = cols[c0 + j]; if (col) setField(tab, key, col.k, t); }); });
    focusCell(tab, keys[r0], k0);
  }
  function onKey(e) {
    const el = e.target; if (!el.dataset.g || el.tagName === "SELECT" || !["Enter", "ArrowDown", "ArrowUp", "Escape"].includes(e.key) || (e.key !== "Enter" && el.getAttribute("list"))) return; if (e.key === "Escape") { CAL.close(); return; } e.preventDefault();
    const tab = el.dataset.g, r = Number(el.dataset.grow) + (e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey) ? -1 : 1), k = el.dataset.k, next = document.querySelector(`[data-g="${tab}"][data-grow="${r}"][data-k="${k}"]`);
    if (next) { next.focus(); if (next.select) next.select(); } else if (e.key === "Enter" && !e.shiftKey && !(isLine(tab) && G.closed)) focusCell(tab, newRow(tab), k);
  }

  // ---------- the calendar of a date cell ----------
  const CAL = createCalendar({ today, onPick: (el) => onInput(el) });
  function onFocus(el) {
    const tab = el.dataset.g, col = SHEETS[tab].cols().find((x) => x.k === el.dataset.k); if (!col || col.t !== "date") { CAL.close(); return; }
    const line = isLine(tab) || tab === "plan"; const ln = line && S.items.find((i) => i.id === el.dataset.key); CAL.open(el, line ? { move: tab === "plan" ? ws() : ln && lcEarly(ln) && isoOk(toIso(el.value)) ? weekStart(toIso(el.value)) : weekStart(today()), due: toIso(el.value) } : { max: today() });
  }
  const onBlur = () => CAL.close();
  // open the sheet on a unit and day, with a new row started if one is given (from "Not explained" on This week)
  function goTo({ tab, unit, day: d, row }) {
    if (unit && h.writableUnits().includes(unit) && h.writableUnits().length > 1) S.scope = unit; G.tab = tab; G.err = {}; if (d) { G.day = d === today() ? "" : d; G.back = false; }
    if (row) { const key = newRow(tab, { unit, day: d || today() }); for (const [k, v] of Object.entries(row)) setField(tab, key, k, String(v)); focusCell(tab, key, "party"); } else c.render(); window.scrollTo(0, 0);
  }

  // ---------- saving ----------
  // A line moved to a later week leaves the plan of the weeks before it (what was already paid in those weeks stays)
  async function leaveWeeks(line, due) {
    for (const w of S.week.filter((x) => x.itemId === line.id && x.week >= weekStart(today()) && x.week < weekStart(due))) { const paid = sum(S.log.filter((l) => l.itemId === line.id && l.day >= w.week && l.day <= addDays(w.week, 6)), (l) => l.amount); if (Math.abs(num(w.planned) - paid) < 0.005) continue; const r = await saveWeek({ ...line, expected: due }, w.week, paid); if (r && r.error) return r; }
    return { ok: true };
  }
  const saveWeek = (it, w, planned, note) => c.api().saveCfWeek(A(), { note: note ?? (S.week.find((x) => x.itemId === it.id && x.week === w) || {}).note ?? "", unit: it.unit, week: w, itemId: it.id, kind: it.kind, planned: r2(planned), due: String(it.expected || "").slice(0, 10), rolled: false });
  // Before a balance goes down (by hand today, or by an upload on the day of its file), keep what that week planned for the line, so "planned" still shows the full figure and "done" what came off.
  async function keepPlan(it, on) { const d = on || today(), w = weekStart(d), p = weekPlan({ items: [it], log: S.log, week: S.week, groups: S.groups }, w, d)[0]; return p && !p.saved && !p.skip ? saveWeek(it, w, p.planned) : { ok: true }; }

  async function save() {
    const order = ["col", "pay", "bank", "ar", "ap", "plan"], built = [], bad = (j, k, msg) => { G.err[j.vr.key] = { k, tab: j.tab, msg: `${SHEETS[j.tab].label}: ${msg}` }; }; G.err = {};
    const W = h.writableUnits(), base = new Map(), day0 = new Map(); for (const l of S.log) if (l.itemId) base.set(l.itemId, num(base.get(l.itemId)) + num(l.amount));
    const hit = new Set(), move = (id, d, dd) => { base.set(id, r2(num(base.get(id)) + d)); hit.add(id); if (dd) day0.set(id, dd); };
    for (const tab of order) {
      const src = new Map(allOf(tab).map((r) => [r.id, r]));
      for (const key of pending(tab)) {
        const init = G.news[tab].find((n) => n.key === key), vr = init ? { key, src: null, init } : src.has(key) ? { key, src: src.get(key) } : null; if (!vr) { delete G.edits[tab][key]; continue; }
        const j = { tab, vr }, old = vr.src, g = (k) => String(val(tab, vr, k) ?? "").trim(), n = (k) => toNum(val(tab, vr, k)), unit = g("unit"), row = `row ${G.keys[tab].indexOf(key) + 1 || ""}`.trim();
        if (!W.includes(unit)) { bad(j, "unit", `${row}: choose the unit`); continue; }
        if (isDay(tab)) {
          const amt = n("amount"), d = toIso(g("day")), code = g("itemCode"), it = lineByCode(code);
          if (!isoOk(d)) { bad(j, "day", `${row}: write the date, like 2026-12-23`); continue; } if (d > today()) { bad(j, "day", `${row}: the date is in the future`); continue; }
          if (!g("party") && !g("description")) { bad(j, "party", `${row}: write who it is`); continue; } if (!(amt > 0)) { bad(j, "amount", `${row}: write the amount, above zero`); continue; } if (!g("bank")) { bad(j, "bank", `${row}: write the bank`); continue; }
          if (code && !it) { bad(j, "itemCode", `${row}: there is no line ${code}`); continue; }
          if (it && it.kind !== KIND[tab]) { bad(j, "itemCode", `${row}: ${code} is a ${it.kind === "in" ? "receivable" : "payable"}`); continue; } if (it && it.unit !== unit) { bad(j, "itemCode", `${row}: ${code} belongs to another unit`); continue; }
          if (old && old.itemId) move(old.itemId, -num(old.amount)); if (it) move(it.id, amt, d);
          if (it && r2(num(it.amount) - num(base.get(it.id))) < -0.005 && !(old && old.itemId === it.id && amt <= num(old.amount))) { bad(j, "amount", `${row}: this is more than what remains on ${it.code}. Check the amount, or raise what remains on that line first`); continue; }
          built.push({ j, save: () => c.api().saveCfLog(A(), h.logRow({ ...(old || {}), id: old ? old.id : undefined, unit, day: d, kind: KIND[tab], bank: g("bank"), amount: r2(amt), currency: (old && old.currency) || "ETB", party: g("party"), description: g("description"), typeCode: isXfer(g("typeCode")) ? "Transfer" : g("typeCode"), itemId: it ? it.id : "", itemCode: it ? it.code : "", note: g("note") })) });
        } else if (tab === "bank") {
          const d = toIso(g("day")), bank = g("bank"), x = ["opening", "inflow", "outflow", "closing"].map(n);
          if (!isoOk(d)) { bad(j, "day", `${row}: write the date, like 2026-12-23`); continue; } if (d > today()) { bad(j, "day", `${row}: the date is in the future`); continue; } if (!bank) { bad(j, "bank", `${row}: write the bank account`); continue; } const wrong = x.findIndex(Number.isNaN); if (wrong >= 0) { bad(j, ["opening", "inflow", "outflow", "closing"][wrong], `${row}: write a number`); continue; }
          const [o, i, u] = x.map((q) => q ?? 0), rowNew = { unit, day: d, bank, opening: o, inflow: i, outflow: u, closing: x[3] === null ? r2(o + i - u) : x[3], note: old ? old.note || "" : "" }, moved = old && (old.unit !== unit || old.bank !== bank || old.day !== d);
          if ((!old || moved) && S.bank.some((b) => b.unit === unit && b.bank === bank && b.day === d)) { bad(j, "bank", `${row}: ${bank} already has a balance for ${dFull(d)}. Change that row instead`); continue; }
          built.push({ j, save: async () => { const r = await c.api().saveCfBank(A(), rowNew); if (r && r.error) return r; return moved ? c.api().deleteCf(A(), "cf_bank", old.id) : r; } });
        } else if (isLine(tab)) {
          const left = old && g("left") === "" ? 0 : n("left"), dt = "expected" in (G.edits[tab][key] || {}), still = tab === "ar" && lcEarly({ kind: "in", typeCode: g("typeCode") }), due = old && !dt ? String(old.expected || "").slice(0, 10) : toIso(g("expected")), week = dt && due && [lcPay, lcHere, lcEarly].some((f) => f({ kind: KIND[tab], typeCode: g("typeCode") }));
          if (week && isoOk(due) && due < weekStart(today())) { bad(j, "expected", `${row}: that week has passed. Give this week or a later one`); continue; }
          if (old && dt && still && due && isoOk(due) && due < rollDate(today())) { bad(j, "expected", `${row}: these LC goods are not here yet, so the money stays two months ahead. Mark the line at customs or in stock first, then bring the date closer`); continue; }
          if (!g("party")) { bad(j, "party", `${row}: write the name`); continue; }
          if (left === null || Number.isNaN(left) || left < 0 || (!old && left <= 0)) { bad(j, "left", `${row}: write what remains${old ? " (leave it empty when nothing is left)" : ", above zero"}`); continue; } if (due && !isoOk(due)) { bad(j, "expected", `${row}: write the date, like 2026-12-23`); continue; }
          built.push({ j, save: async () => {
            const logged = old ? num(base.get(old.id)) : 0, typed = !old || (G.edits[tab][key] && "left" in G.edits[tab][key]), amount = typed ? amountFor(left, logged) : num(old.amount), open = r2(amount - logged) > 0.005;
            if (old && typed && left < rem(old) - 0.005) { const k = await keepPlan(old); if (k && k.error) return k; }
            if (old) hit.delete(old.id);
            if (old && due && due > String(old.expected || "") && due > addDays(weekStart(today()), 6)) { const k = await leaveWeeks(old, due); if (k && k.error) return k; }
            const row = { ...(old || h.todayRow(KIND[tab])), id: old ? old.id : undefined, unit, kind: KIND[tab], party: g("party"), typeCode: g("typeCode"), ref: g("ref"), description: g("description"), expected: due, priority: g("priority") || "Normal", amount, total: old ? Math.max(originalOf(old), amount) : amount, status: open ? "open" : "settled", settledOn: open ? "" : (old && old.settledOn) || day0.get(old && old.id) || today(), section: (old && old.section) || "operating" }, res = await c.api().saveCfItem(A(), h.itemRow(row)); if (!week || !open || (res && res.error)) return res;
            return h.dates.setWeek({ ...row, id: old ? old.id : res.id }, due); } });
        } else {
          const pl = old && g("planned") === "" ? 0 : n("planned"), due = toIso(g("expected")), it = old, w = ws();
          const why = it && pl > 0 && "planned" in (G.edits.plan[key] || {}) ? notPlanned(it, groupMap(S.groups)) : ""; if (why) { bad(j, "planned", `${row}: ${why}`); continue; }
          if (pl === null || Number.isNaN(pl) || pl < 0 || (!old && pl <= 0)) { bad(j, "planned", `${row}: write the amount planned this week`); continue; } if (!g("party") && !g("description")) { bad(j, "party", `${row}: write who it is`); continue; } if (due && !isoOk(due)) { bad(j, "expected", `${row}: write the date, like 2026-12-23`); continue; }
          built.push({ j, save: async () => {
            const e = G.edits.plan[key] || {}; let line = it, r = { ok: true };
            if (!line) { const x = { ...h.todayRow(g("kind") || "out"), unit, party: g("party"), description: g("description"), amount: pl, total: pl, priority: g("priority") || "Normal", expected: due || addDays(w, 6), section: "operating" }; r = await c.api().saveCfItem(A(), h.itemRow(x)); if (r && r.error) return r; line = { ...x, id: r.id }; }
            else if (["party", "description", "expected", "unit", "priority"].some((k) => k in e) && old) { line = { ...line, unit, party: g("party"), description: g("description"), expected: due, priority: g("priority") || "Normal" }; const logged = num(base.get(line.id)); r = await c.api().saveCfItem(A(), h.itemRow({ ...line, status: r2(num(line.amount) - logged) > 0.005 && line.status === "open" ? "open" : line.status })); if (r && r.error) return r; }
            if (old && "expected" in e && !("planned" in e) && due >= weekStart(today()) && (lcHere(line) || lcPay(line))) return h.dates.setWeek(line, due);
            if (old && "expected" in e && due > addDays(w, 6) && !("planned" in e)) return leaveWeeks(line, due);   // deferred: out of this week
            return saveWeek(line, w, pl); } });
        }
      }
    }
    const first = Object.values(G.err)[0]; if (first) { G.tab = first.tab; c.toast(first.msg); c.render(); return; } if (!built.length) return;
    // saving the weekly plan keeps the whole list for that week, so it can still be read once the balances have moved on
    const freeze = built.some((b) => b.j.tab === "plan") ? planRows().filter((p) => !p.saved && !(G.edits.plan[p.it.id])) : [], w0 = ws();
    G.past = [];
    await h.run(async () => {
      for (const b of built) { const r = await b.save(); if (r && r.error) return r; delete G.edits[b.j.tab][b.j.vr.key]; if (!b.j.vr.src) G.news[b.j.tab] = G.news[b.j.tab].filter((k) => k.key !== b.j.vr.key); }
      for (const p of freeze) { const r = await saveWeek(p.it, w0, p.planned); if (r && r.error) return r; }
      for (const id of hit) { const r = await h.setOpen(id, num(base.get(id)), day0.get(id)); if (r && r.error) return r; }
      return { ok: true };
    }, `${built.length} row${built.length === 1 ? "" : "s"} saved`);
  }

  // ---------- joining a daily entry with what was already taken off a line ----------
  // What remains does not change: the line's stored amount goes up by exactly the entries that now count against it.
  async function link(it, logs, undo) {
    const amount = r2(num(it.amount) + sum(logs, (l) => l.amount)), res = await c.api().saveCfItem(A(), h.itemRow({ ...it, amount, total: Math.max(originalOf(it), amount) }, MATCHED)); if (res && res.error) return res;
    if (undo) undo.push(() => c.api().saveCfItem(A(), h.itemRow(it, MATCHED)));
    for (const l of logs) { const r = await c.api().saveCfLog(A(), { ...h.logRow({ ...l, party: l.party || it.party, description: /Add who paid\.?$/.test(l.description || "") ? `Bank inflow, matched with ${it.code || it.party}` : l.description, typeCode: l.typeCode || it.typeCode, itemId: it.id, itemCode: it.code || "" }), src: MATCHED }); if (r && r.error) return r; if (undo) undo.push(() => c.api().saveCfLog(A(), h.logRow(l))); }
    return { ok: true };
  }
  const matches = () => units().flatMap((u) => matchTaken(S.items, S.log, u));
  function matchPanel(ms) {
    const sure = ms.filter((m) => m.sure), opt = (l) => `<option value="${esc(l.id)}">${esc(`${dFull(l.day)} · ${show(l.amount)} · ${l.party || l.description}`)}</option>`;
    return `<div class="xl-match"><div class="xl-bar"><b>Taken off the accounts, without a daily entry</b>${sure.length ? `<button class="btn small primary" data-cf="g-linkall">Join the ${sure.length} that fit</button>` : ""}<button class="btn small ghost" data-cf="g-match">Hide</button></div><div class="small muted">The balance went down but no payment or collection was named for it. Pick the daily entry it belongs to, or accept it as it is. What remains does not change.</div>
      <div class="scroll"><table class="cf-table"><thead><tr><th>Line</th><th class="num">Taken off</th><th>Daily entry</th><th></th></tr></thead><tbody>${ms.map((m) => `<tr><td>${esc(m.it.party || m.it.description)}<div class="small muted">${esc([m.it.code, m.it.party && m.it.description, multi() && h.ushort(m.it.unit)].filter(Boolean).join(" · "))}</div></td><td class="num">${show(m.taken)}</td><td>${m.sure ? m.logs.map((l) => `<div>${esc(dFull(l.day))} · ${show(l.amount)} · ${esc(l.party || l.description)}</div>`).join("") + `<div class="small muted">${esc(m.why)}</div>` : m.logs.length ? `<select id="mt-${esc(m.it.id)}" aria-label="Daily entry"><option value="">Choose</option>${m.logs.map(opt).join("")}</select>` : '<span class="muted">Nothing similar in the daily sheets</span>'}</td><td>${m.logs.length ? `<button class="btn small" data-cf="g-link" data-key="${esc(m.it.id)}">Join</button> ` : ""}<button class="btn small" data-cf="g-mlook" data-key="${esc(m.it.id)}">Choose another</button> <button class="btn small ghost" data-cf="g-accept" data-key="${esc(m.it.id)}">Accept</button></td></tr>`).join("")}</tbody></table></div></div>`;
  }
  async function joinOne(key) { const m = matches().find((x) => x.it.id === key); if (!m) return; let logs = m.logs; if (!m.sure) { const e = document.getElementById("mt-" + key), l = e && m.logs.find((x) => x.id === e.value); if (!l) { c.toast("Choose the daily entry first"); return; } logs = [l]; } await h.run(() => link(m.it, logs), "Joined"); }
  async function joinAll() { const ms = matches().filter((m) => m.sure); await h.run(async () => { for (const m of ms) { const r = await link(m.it, m.logs); if (r && r.error) return r; } return { ok: true }; }, `${ms.length} joined`); }
  async function accept(key) { const it = S.items.find((i) => i.id === key); if (it) await h.run(() => c.api().saveCfItem(A(), h.itemRow({ ...it, note: [it.note, ACCEPTED].filter(Boolean).join(". ") })), "Accepted"); }

  // ---------- removing ----------
  // A line that is not correct: its daily entries were real money, so they stay and are only taken off the line.
  const linked = (it) => S.log.filter((l) => l.itemId === it.id).length;
  async function del() {
    const tab = G.tab, rs = picked(), news = rs.filter((r) => !r.src).map((r) => r.key), old = rs.filter((r) => r.src).map((r) => r.src), lines = isLine(tab) || tab === "plan"; unsel();
    if (news.length) { mark(""); G.news[tab] = G.news[tab].filter((k) => !news.includes(k.key)); for (const k of news) { delete G.edits[tab][k]; delete G.err[k]; } }
    if (!old.length) { c.render(); return; } for (const r of old) for (const t of lines ? ["ar", "ap", "plan"] : [tab]) delete G.edits[t][r.id];
    const ids = new Set(old.map((r) => r.id)), one = old[0], label = old.length > 1 ? `Deleted: ${old.length} ${lines ? "lines" : "rows"}` : `Deleted: ${[lines && one.code, one.party || one.bank || one.description || "row"].filter(Boolean).join(" ")}`;
    await h.run(async () => {
      for (const o of old) {
        if (lines) { for (const l of S.log.filter((x) => x.itemId === o.id)) { const r = await c.api().saveCfLog(A(), h.logRow({ ...l, itemId: "", itemCode: "" })); if (r && r.error) return r; } }
        const r = await c.api().deleteCf(A(), lines ? "cf_items" : tab === "bank" ? "cf_bank" : "cf_log", o.id); if (r && r.error) return r;
      }
      if (isDay(tab)) for (const id of new Set(old.map((o) => o.itemId).filter(Boolean))) { const r = await h.setOpen(id, loggedOf(S.log.filter((l) => !ids.has(l.id)), id)); if (r && r.error) return r; }
      return { ok: true };
    }, label);
  }
  // the categories to choose from: the LC stages, the ones finance uses, and the two the user asked for
  const catList = () => { const st = new Set(STAGES.map((s) => s[2])), own = [...new Set(S.items.filter((i) => i.kind === "in" && i.status === "open" && !lcStage(i)).map((i) => i.typeCode).filter(Boolean))].sort(); return [...STAGES.map((s) => [s[2], s[1]]), ...[...new Set(["Invoiced", "Maintenance and advance collection", ...own])].filter((x) => !st.has(x)).map((x) => [x, x])]; };
  // Change the category of the ticked receivables (saved at once, with undo). LC goods that are now at customs or in stock stay two months ahead until finance gives the week.
  async function setCat(v) {
    const its = picked().filter((r) => r.src).map((r) => S.items.find((i) => i.id === r.src.id)).filter(Boolean); if (!its.length || !v) return; if (its.some((i) => touched("ar", i.id))) { c.toast("Save or discard your changes to these lines first"); return; } unsel();
    const to = STAGES.find((s) => s[2] === v), near = to && ["customs", "stock"].includes(to[0]), n = `${its.length} line${its.length > 1 ? "s" : ""}`;
    const ok = await h.run(async () => { for (const i of its) { const r = await c.api().saveCfItem(A(), h.itemRow({ ...i, typeCode: v })); if (r && r.error) return r; } return { ok: true }; }, `${n} changed to ${to ? to[1] : v}${near ? ". Now set the expected week" : ""}`);
    if (ok && G.flt.cats.length) { G.flt.cats = []; c.render(); }
  }
  // mark the ticked receivables Not collectable, or take the mark off (saved at once, with undo)
  async function setGroup(g) {
    const ids = picked().filter((r) => r.src).map((r) => r.src.id), was = groupMap(S.groups), n = `${ids.length} line${ids.length > 1 ? "s" : ""}`; if (!ids.length) return; unsel();
    const put = async (list, to) => { const r = await c.api().saveCfGroup(A(), list, to); if (!(r && r.error)) S.groups = [...(S.groups || []).filter((o) => !list.includes(o.itemId)), ...list.map((id) => ({ itemId: id, grp: to, unit: (S.items.find((i) => i.id === id) || {}).unit }))]; return r; };
    const back = [...new Set(ids.map((id) => was.get(id) || ""))].map((o) => () => put(ids.filter((id) => (was.get(id) || "") === o), o));
    if (await h.run(() => put(ids, g), "", true)) { h.pushUndo(g ? `${n} marked ${LOST}` : `${n} collectable again`, { steps: back }); c.render(); }
  }
  const groupFilter = (tab) => { if (!isLine(tab)) return ""; const ar = tab === "ar"; return catBar({ items: S.items.filter((i) => i.kind === KIND[tab] && units().includes(i.unit) && (i.status === "open" ? !G.closed : G.closed)), map: groupMap(S.groups), left: G.closed ? originalOf : rem, st: ar ? G.flt : G.fltPay, act: "g-gsee", attr: "v", show, esc, ...(ar ? {} : { cat: payCat, views: false }) }); };
  async function putInPlan() {
    const w = weekStart(today()), inn = new Set(weekPlan({ items: S.items.filter((i) => units().includes(i.unit)), log: S.log, week: S.week, groups: S.groups }, w, today()).map((p) => p.it.id)), gm = groupMap(S.groups), all = picked().filter((r) => r.src && rem(r.src) > 0.5 && !inn.has(r.src.id)).map((r) => r.src), its = all.filter((it) => !notPlanned(it, gm)), no = all.find((it) => notPlanned(it, gm)); unsel();
    if (its.length < all.length) c.toast(`${all.length - its.length} not put in the plan: ${notPlanned(no, gm)}`, "err");
    if (!its.length) { if (!all.length) c.toast("Already in this week's plan"); c.render(); return; }
    const fri = addDays(w, 4) < today() ? today() : addDays(w, 4);
    await h.run(async () => { for (const it of its) { if (lcHere(it) || lcPay(it)) { const q = await c.api().saveCfItem(A(), h.itemRow({ ...it, expected: fri })), z = q && q.error ? q : await h.dates.setWeek(it, fri); if (z && z.error) return z; continue; } const r = await saveWeek(it, w, rem(it)); if (r && r.error) return r; } return { ok: true }; }, `${its.length} line${its.length > 1 ? "s" : ""} put in this week's plan`);
  }
  async function takeOut() {
    const rs = picked(), old = rs.filter((r) => r.src).map((r) => r.src), w = ws(); unsel(); G.news.plan = G.news.plan.filter((k) => !rs.some((r) => r.key === k.key)); for (const r of rs) delete G.edits.plan[r.key]; if (!old.length) { c.render(); return; }
    await h.run(async () => { for (const o of old) { const r = await saveWeek(o, w, 0); if (r && r.error) return r; } return { ok: true }; }, `Taken out of this week: ${old.length} line${old.length > 1 ? "s" : ""}`);
  }
  function fillBanks() {
    const u = units()[0], d = day(), have = new Set([...S.bank.filter((b) => b.unit === u && b.day === d).map((b) => norm(b.bank)), ...G.news.bank.map((n) => norm((G.edits.bank[n.key] || {}).bank))]);
    const banks = [...new Set(S.bank.filter((b) => b.unit === u && b.bank !== "All banks").map((b) => b.bank))].sort().filter((b) => !have.has(norm(b))); if (!banks.length) { c.toast(have.size ? "Every bank already has a row for this day" : "No banks are known yet. Add the first ones as rows."); return; }
    mark(""); for (const b of banks) { const key = newRow("bank"), s = (k) => r2(sum(S.log.filter((l) => l.unit === u && l.day === d && l.kind === k && norm(l.bank) === norm(b)), (l) => l.amount)); setField("bank", key, "bank", b); setField("bank", key, "inflow", String(s("in"))); setField("bank", key, "outflow", String(s("out"))); }
    c.render();
  }

  // ---------- history of one row ----------
  async function openTrace(id, t) {
    const it = t === "item" ? S.items.find((i) => i.id === id) : null, m = (S.m = { type: "trace", it, loading: true, rows: [], title: it ? `${it.code || "Line"} · ${it.party || it.description || ""}` : "Changes to this row", sub: it ? `Original ${show(originalOf(it))} · remaining ${show(rem(it)) || 0}` : "" }); h.drawModal();
    try { const snap = await c.db().collection("cfhistory").where(t === "item" ? "itemId" : "rowId", "==", id).orderBy("at", "desc").limit(300).get(), hist = snap.docs.map((d) => ({ ...d.data(), id: d.id })).filter((x) => x.tbl !== "cf_week_lines"); m.rows = it ? trace(hist, it.kind) : plainTrace(hist); } catch (e) { m.fail = true; }
    m.loading = false; if (S.m === m) h.drawModal();
  }
  const LBL = { day: "Date", kind: "In / out", bank: "Bank", amount: "Amount", party: "Name", description: "Description", type_code: "Type", item_code: "Line", note: "Reference", opening: "Opening", inflow: "In", outflow: "Out", closing: "Closing" };
  const plainTrace = (hist) => hist.slice().reverse().map((x) => { const o = x.old || {}, n = x.new || {}, f = (r, k) => (typeof r[k] === "number" ? show(r[k]) : r[k] || "empty"); return { at: x.at, by: x.by, change: null, left: null, text: x.op === "INSERT" ? `Entered: ${Object.keys(LBL).filter((k) => n[k] && k !== "kind").map((k) => `${LBL[k]} ${f(n, k)}`).join(", ")}${x.src ? ` (${x.src})` : ""}` : x.op === "DELETE" || (!o.deleted_at && n.deleted_at) ? "Deleted" : o.deleted_at && !n.deleted_at ? "Brought back" : Object.keys(LBL).filter((k) => (o[k] ?? "") !== (n[k] ?? "")).map((k) => `${LBL[k]}: ${f(o, k)} → ${f(n, k)}`).join("; ") + (x.src ? ` (${x.src})` : "") }; }).filter((r) => r.text);
  const when = (at) => { const d = new Date(new Date(at).getTime() + 3 * 36e5).toISOString(); return `${dFull(d)}, ${d.slice(11, 16)}`; };
  const traceView = (m) => `<div class="panel-head"><h2>${esc(m.title)}</h2><span class="small muted">${esc(m.sub)}</span></div>${m.loading ? '<p class="muted">Loading…</p>' : m.fail ? '<p class="neg">The history could not be loaded. If this is the first time, the database upgrade 38 has not been run yet.</p>' : `<div class="scroll cf"><table class="cf-table"><thead><tr><th>When</th><th>What happened</th>${m.it ? '<th class="num">Change</th><th class="num">Remaining</th>' : ""}<th>By</th></tr></thead><tbody>${m.rows.map((r) => `<tr><td class="small">${esc(when(r.at))}</td><td>${esc(r.text)}</td>${m.it ? `<td class="num">${r.change > 0 ? "+" : r.change < 0 ? "−" : ""}${r.change ? show(Math.abs(r.change)) : ""}</td><td class="num"><b>${r.left === null ? "" : show(r.left) || 0}</b></td>` : ""}<td class="small">${esc(r.by)}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">No changes recorded for this row since the history was switched on.</td></tr>`}</tbody></table></div>`}<div class="save-bar"><span></span><button class="btn primary" data-cf="close">Close</button></div>`;

  // ---------- Excel for Group Finance's analysis: the six sheets of the chosen unit(s) ----------
  const DL = { open: false, day: "" }, dlDay = () => DL.day || day();
  function dlPanel() {
    if (!DL.open) return ""; const d = dlDay(), w = weekStart(d), e = addDays(w, 6), b = (v, l) => `<button type="button" class="btn small" data-cf="g-dl" data-v="${v}">${l}</button>`;
    return `<div class="xl-sel xl-part" style="margin:0 16px 12px"><b>Download to Excel</b><span class="xl-pf"><label>Date<input type="date" data-cfc="grdl" value="${esc(d)}" max="${today()}"></label>${b("day", `This day, ${esc(dFull(d))}`)}${b("week", `This week, ${esc(dFull(w))} – ${esc(dFull(e))}`)}${b("all", "Everything")}<button type="button" class="btn small ghost" data-cf="g-xl">Close</button></span><span class="small muted">A day or a week has the plan of that week, the collections, payments and bank balances of those days, and the lines still open.</span></div>`;
  }
  // every bank at the end of a day: a bank that did not move is not saved again each day, so it carries its last balance
  const banksOn = (u, d) => { const m = new Map(); for (const b of S.bank) if (b.unit === u && b.day <= d && (!m.has(norm(b.bank)) || m.get(norm(b.bank)).day < b.day)) m.set(norm(b.bank), b); return [...m.values()].map((b) => (b.day === d ? b : { ...b, day: d, opening: b.closing, inflow: 0, outflow: 0 })).sort((a, b) => num(b.closing) - num(a.closing)); };
  async function download(mode) {
    const d0 = dlDay(), w0 = mode === "all" ? ws() : weekStart(d0), from = mode === "day" ? d0 : mode === "week" ? w0 : "0000", to = mode === "day" ? d0 : mode === "week" ? addDays(w0, 6) : "9999", within = (x) => x >= from && x <= to, us = units();
    const logs = S.log.filter((l) => us.includes(l.unit) && within(l.day)), banks = mode === "all" ? S.bank.filter((b) => us.includes(b.unit)) : us.flatMap((u) => [...new Set(S.bank.filter((b) => b.unit === u && within(b.day)).map((b) => b.day))].sort().flatMap((d) => banksOn(u, d))), its = S.items.filter((i) => us.includes(i.unit) && (mode === "all" || i.status === "open" || within(i.settledOn || "")));
    if (mode !== "all" && !logs.length && !banks.length) { c.toast(`Nothing was entered for ${mode === "day" ? dFull(d0) : "that week"}`); return; }
    const plan = weekPlan({ items: S.items.filter((i) => us.includes(i.unit)), log: S.log, week: S.week, groups: S.groups }, w0, today()).sort((a, b) => (a.it.kind === "out" ? 0 : 1) - (b.it.kind === "out" ? 0 : 1) || byOrder(S.order)(a, b)), wb = await XL.newBook(c, (col) => col(1, us.map(h.uname), "L_Unit")); if (!wb) return;
    const sheet = (name, heads, widths, rows, nums, dates) => { const w = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] }); XL.head(w, 1, heads, widths); rows.forEach((r) => w.addRow(r)); nums.forEach((i) => { w.getColumn(i).numFmt = "#,##0.00"; }); dates.forEach((i) => { w.getColumn(i).numFmt = "yyyy-mm-dd"; }); w.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: heads.length } }; }, D = (x) => (x ? XL.toDate(String(x).slice(0, 10)) : null), old = (a, b) => a.day.localeCompare(b.day);
    sheet("Weekly plan", ["Unit", "Week from", "Line", "Collect or pay", "Who", "Description", "Due date", "Planned", "Done", "Left"], [30, 12, 12, 13, 32, 36, 12, 18, 18, 18], plan.map((p) => [h.uname(p.it.unit), D(w0), p.it.code, p.it.kind === "in" ? "Collect" : "Pay", p.it.party, p.it.description, D(p.date), p.planned, p.done, p.left]), [8, 9, 10], [2, 7]);
    for (const [k, nm, who] of [["in", "Daily collection", "Received from"], ["out", "Daily payment", "Paid to"]]) sheet(nm, ["Unit", "Date", who, "Description", "Type", "Amount", "Bank", "Check no. / ref", "Line", "Entered by"], [30, 12, 32, 36, 16, 18, 22, 28, 12, 22], logs.filter((l) => l.kind === k).sort(old).map((l) => [h.uname(l.unit), D(l.day), l.party, l.description, l.typeCode, num(l.amount), l.bank, l.note, l.itemCode, l.createdBy]), [6], [2]);
    sheet("Bank balance", ["Unit", "Date", "Bank account", "Opening", "In", "Out", "Closing"], [30, 12, 28, 18, 18, 18, 18], banks.sort(old).map((b) => [h.uname(b.unit), D(b.day), b.bank, num(b.opening), num(b.inflow), num(b.outflow), num(b.closing)]), [4, 5, 6, 7], [2]);
    for (const [k, nm, who, dn] of [["in", "Account receivable", "Customer", "Collected so far"], ["out", "Account payable", "Vendor / payee", "Paid so far"]]) sheet(nm, ["Unit", "Line", who, "Category", "Invoice / LC ref", "Description", "Due date", "Priority", "Original", dn, `Remaining on ${dFull(today())}`, "Status", "Closed on", ...(k === "in" && S.groups ? ["Mark"] : [])], [30, 12, 34, 24, 20, 36, 12, 10, 18, 18, 18, 12, 12, 34], its.filter((i) => i.kind === k).sort((a, b) => (k === "in" ? isOwn(a) - isOwn(b) : 0) || byDue(a, b)).map((i) => [h.uname(i.unit), i.code, i.party, i.typeCode, i.ref, i.description, D(srcVal("ar", i, "expected")), i.priority, originalOf(i), r2(originalOf(i) - rem(i)), rem(i), i.status === "open" ? "Open" : k === "in" ? "Collected" : "Paid", D(i.settledOn), ...(k === "in" && S.groups ? [srcVal("ar", i, "_grp")] : [])]), [9, 10, 11], [7, 13]);
    await c.saveFile(`Cash flow ${us.length === 1 ? h.ushort(us[0]) : "all units"} ${mode === "day" ? d0 : mode === "week" ? `week ${w0} to ${to}` : `everything ${today()}`}.xlsx`, await wb.xlsx.writeBuffer(), "Excel saved");
  }

  function onAction(el) {
    const x = el.dataset.cf, v = el.dataset.v; if (["g-tab", "g-week", "g-day", "g-goto", "g-back", "g-closed", "g-unit", "g-discard", "g-save", "g-undo"].includes(x)) unsel();
    if (x === "g-tab") { G.tab = v; G.max = 300; c.render(); }
    else if (x === "g-add") { mark(""); const t = G.tab; let first; for (let i = 0; i < Number(el.dataset.n || 1); i++) { const k = newRow(t); first = first || k; } focusCell(t, first, colsOf(t).find((q) => q.k !== "day" && q.k !== "itemCode").k); }
    else if (x === "g-week") { if (pending("plan").length) { c.toast("Save or discard the changes to this week's plan first"); return; } G.news.plan = []; G.ws = v === "0" ? "" : addDays(ws(), 7 * Number(v)); c.render(); }
    else if (x === "g-day") { G.day = v === "0" ? "" : addDays(day(), Number(v)); c.render(); }
    else if (x === "g-goto") { G.day = v; c.render(); }
    else if (x === "g-back") { G.back = !!v; c.render(); }
    else if (x === "g-closed") { G.closed = !!v; c.render(); }
    else if (x === "g-ask") { G.ask = v; M.on.clear(); M.q = ""; M.off = true; paintSel(); const a = v === "part" && document.getElementById("pcAmt"); if (a) a.focus(); } else if (x === "g-part") return part(); else if (x === "g-mdo") return matchSave(); else if (x === "g-munlink") return unmatch(el.dataset.id);
    else if (x === "g-mlook") { const it = S.items.find((i) => i.id === el.dataset.key); if (it) { unsel(); G.flt = newFilter("all"); G.fltPay = newFilter("all"); G.tab = it.kind === "in" ? "ar" : "ap"; G.closed = it.status !== "open"; G.sel.add(it.id); G.ask = "match"; G.match = false; M.on.clear(); M.q = ""; c.render(); const e = document.getElementById("xlSel"); if (e) e.scrollIntoView({ block: "center" }); } } else if (x === "g-unsel") { unsel(); paintSel(); } else if (x === "g-dodel") return del(); else if (x === "g-out") return takeOut(); else if (x === "g-shift") shift(v); else if (x === "g-plan") return putInPlan(); else if (x === "g-grp") return setGroup(v); else if (x === "g-cat") return setCat(v); else if (x === "g-gsee") { unsel(); setFilter(G.tab === "ap" ? G.fltPay : G.flt, v); G.max = 300; c.render(); }
    else if (x === "g-paid") fillPicked("left", (r) => (r.src && canChange(r) ? "" : null));
    else if (x === "g-move") { const t = G.tab, base = t === "plan" ? ws() : weekStart(today()); fillPicked("expected", (r) => { if (!canChange(r) || (t === "plan" && r.src && r.src.src.left < 0.5)) return null; const now = toIso(val(t, r, "expected")); if (!r.src || !lcEarly(r.src) || !isoOk(now)) return inWeeks(base, now, Number(v)); return addDays(now, 7 * Number(v)); }); }
    else if (x === "g-who") { G.who = !G.who; c.render(); }
    else if (x === "g-unit") { S.scope = v; G.who = false; c.render(); }
    else if (x === "g-match") { G.match = !G.match; c.render(); } else if (x === "g-link") return joinOne(el.dataset.key); else if (x === "g-linkall") return joinAll(); else if (x === "g-accept") return accept(el.dataset.key);
    else if (x === "g-more") { G.max += 300; c.render(); }
    else if (x === "g-banks") fillBanks();
    else if (x === "g-save") save();
    else if (x === "g-undo") return undo(); else if (x === "g-bin") { G.bin = !G.bin; c.render(); }
    else if (x === "g-discard") { mark(""); G.edits = blank(); G.news = none(); G.err = {}; c.render(); }
    else if (x === "g-xl") { DL.open = !DL.open; DL.day = ""; c.render(); } else if (x === "g-dl") return download(v);
  }
  function onControl(k, v, el) {
    if (k === "grdl") { if (isoOk(v)) DL.day = v; c.render(); return; }
    if (k === "grmon") { if (el.checked) M.on.add(el.dataset.id); else M.on.delete(el.dataset.id); paintFoot(); return; } if (k === "grmoff") { M.off = !!v; paintFoot(); return; }
    if (k === "grsel" || k === "grall") { G.ask = ""; for (const key of k === "grall" ? G.keys[G.tab] : [el.dataset.key]) if (el.checked) G.sel.add(key); else G.sel.delete(key); paintSel(); return; }
    if (k === "grcat") { setCat(v); return; }
    unsel(); if (k === "grdate" && isoOk(v)) G.day = v === today() ? "" : v; else if (k === "grunit") S.scope = v; c.render(); }
  const editing = () => { const a = typeof document !== "undefined" && document.activeElement; return !!(a && ((a.dataset && a.dataset.g) || (a.closest && a.closest(".xl-part")))); };
  return { units, render, onAction, onInput, onPaste, onKey, onFocus, onBlur, matchFind, dlPanel, goTo, dropRow, undo, onControl, editing, changed, openTrace, traceView, save, keepPlan, saveWeek, link };
}
