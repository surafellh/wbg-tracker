// Cash flow. Two pages and nothing else.
//   "This week"  : what is due and expected this week, the daily cash movement, the daily bank balance (cashtop.js). Everyone with the cash view sees it.
//   "Enter data" : Group Finance puts the cleaned, final numbers in: the plan and finance's daily files (cashenter.js, cashimport.js).
// Who may see it and who may enter data is set in Admin > Access (cashView / cashWrite).
import { cashView, cashWrite } from "./access.js";
import { createTop } from "./cashtop.js";
import { createEnter } from "./cashenter.js";
import { createGrid } from "./cashgrid.js";
import { createImport } from "./cashimport.js";
import { PRIORITIES, FIN_UNITS_FALLBACK, num, sum, MONTHS } from "./cashcalc.js";

const clone = (o) => JSON.parse(JSON.stringify(o));
const SHORT = { "wagwago-electric": "Wagwago Trading", trucksload: "TrucksLoad", geez: "Geez", "niyat-consultancy": "Niyat", "wanza-logistics": "Wanza" };
const FULL = { "wagwago-electric": "Wagwago Trading (Electric and Corporate)" };
const TABS = [["top", "This week"], ["enter", "Enter data"]];

export function createCash(c) {
  const { state, esc } = c;
  const S = (state.cf = { items: [], itemsAll: [], logAll: [], log: [], bank: [], types: [], settings: {}, loaded: 0, view: "top", scope: "all", undo: null, uu: null, busy: false, m: null });
  const A = () => c.auth() || {};
  const canSee = () => cashView({ ...A(), roleRaw: A().raw });
  const canWrite = () => cashWrite(A());
  const allUnits = () => { const bu = c.sortedUnits().filter((u) => u.type === "Business unit").map((u) => u.id); const ids = bu.length ? bu : FIN_UNITS_FALLBACK; return canSee() ? ids : [A().unit]; };
  const scopeUnits = () => (S.scope === "all" || !allUnits().includes(S.scope) ? allUnits() : [S.scope]);
  const writableUnits = () => (canWrite() ? allUnits() : []);
  const ushort = (u) => SHORT[u] || c.unitName(u);
  const uname = (u) => FULL[u] || c.unitName(u);
  const fx = () => num(S.settings.usd_etb);
  const plain = (v) => Math.round(num(v)).toLocaleString("en-US");
  const money = (v, dash) => { const x = Math.round(num(v)); return x === 0 && dash !== false ? '<span class="muted">–</span>' : `<span class="${x < 0 ? "neg" : ""}">${x < 0 ? "−" : ""}${Math.abs(x).toLocaleString("en-US")}</span>`; };
  const msg = (r) => (r && r.error ? c.errText(r) : "");
  const typesEff = () => S.types;

  // ---------------- data ----------------
  let subs = [];
  function subscribe() {
    if (!c.db() || subs.length || !canSee()) return;
    const on = (col, key, order, fn) => c.db().collection(col).orderBy(order).limit(10000).onSnapshot((snap) => { const arr = fn ? fn(snap) : snap.docs.map((d) => ({ id: d.id, ...d.data() })); if (key === "items" || key === "log") { S[key + "All"] = arr; S[key] = arr.filter((x) => !x.deletedAt); } else S[key] = arr; S.loaded++; if (state.tab === "cashflow" && !S.m && !S.busy && !(GR && GR.editing())) c.render(); }, () => { S.loaded++; });
    subs = [on("cftypes", "types", "sort"), on("cfitems", "items", "createdAt"), on("cfbank", "bank", "day"), on("cflog", "log", "day"),
      on("cfsettings", "settings", "updatedAt", (snap) => Object.fromEntries(snap.docs.map((d) => [d.id, d.data().value])))];
  }
  // Run one or more saves under a lock. fn returns the last api result; the first error stops everything and is shown.
  async function run(fn, okMsg) {
    if (S.busy) return false; S.busy = true;
    try { const r = await fn(); if (r && r.error) { c.toast(msg(r)); return false; } if (okMsg) c.toast(okMsg); return r || true; }
    catch (e) { c.toast(c.errText(e)); return false; }
    finally { S.busy = false; c.render(); }
  }
  const itemRow = (it) => ({ id: it.id, unit: it.unit, kind: it.kind, party: it.party, description: it.description, ref: it.ref || "", typeCode: it.typeCode || "", bucket: it.bucket || 1, amount: it.amount, total: it.total ?? "", currency: it.currency || "ETB", priority: it.priority, expected: it.expected || "", status: it.status, settledOn: it.settledOn || "", note: it.note || "", enteredOn: it.enteredOn, section: it.section || "", unplanned: !!it.unplanned, firstWeek: it.firstWeek || "" });
  const logRow = (l) => ({ fxRate: l.fxRate ?? "", id: l.id, unit: l.unit, day: l.day, kind: l.kind, bank: l.bank, amount: l.amount, currency: l.currency || "ETB", party: l.party, description: l.description, typeCode: l.typeCode, itemId: l.itemId || "", itemCode: l.itemCode || "", note: l.note });
  const loggedFor = (itemId, skipId) => sum(S.log.filter((l) => l.itemId === itemId && l.id !== skipId), (l) => l.amount);
  // A line as it stood at the end of a day: what was collected or paid to date, and what is left.
  function viewOf(i, D) {
    const lg = S.log.filter((l) => l.itemId === i.id), to = sum(lg.filter((l) => l.day <= D), (l) => l.amount), wo = i.status === "written_off" && i.settledOn && i.settledOn <= D, left = wo ? 0 : Math.max(0, num(i.amount) - to);
    return { to, left, wo, open: left > 0.005 };
  }
  const realBank = () => S.bank;
  const knownBanks = (unit) => { const all = [...new Set([...S.bank.filter((b) => b.unit === unit).map((b) => b.bank), ...S.log.filter((l) => l.unit === unit && l.bank).map((l) => l.bank)])].sort(); const named = all.filter((b) => b !== "All banks"); return named.length ? named : all; };
  const lastBank = (unit, kind) => { const l = S.log.filter((q) => q.unit === unit && q.bank && q.kind === kind).sort((a, b) => b.day.localeCompare(a.day))[0]; return l ? l.bank : knownBanks(unit)[0] || ""; };
  const typeOptions = (kind, cur) => { const list = S.types.filter((t) => t.active && (!kind || t.kind === "both" || t.kind === kind)); if (cur && !list.some((t) => t.code === cur)) list.push({ code: cur, label: cur }); return `<option value="">No type</option>${list.map((t) => `<option value="${esc(t.code)}" ${t.code === cur ? "selected" : ""}>${esc(t.code)}${t.label && t.label !== t.code ? " · " + esc(t.label) : ""}</option>`).join("")}`; };

  // After cash is recorded against a line (or removed): close the line when fully covered, reopen it if it no longer is.
  async function syncLine(itemId, extra, latestDay, skipLogId) {
    const it = S.items.find((q) => q.id === itemId); if (!it || it.status === "written_off") return null;
    const logged = loggedFor(itemId, skipLogId) + (extra || 0), any = logged > 0 || S.log.some((l) => l.itemId === itemId && l.id !== skipLogId); if (!any) return null;
    const full = logged >= num(it.amount) - 0.005;
    if (full && it.status === "open") return c.api().saveCfItem(A(), itemRow({ ...it, status: "settled", settledOn: latestDay || c.todayIso }));
    if (!full && it.status === "settled") return c.api().saveCfItem(A(), itemRow({ ...it, status: "open", settledOn: "" }));
    return null;
  }
  async function restoreEntry(table, id) {
    const l = table === "cf_log" ? S.logAll.find((q) => q.id === id) : null;
    await run(async () => { const res = await c.api().restoreCf(A(), table, id); if (res && res.error) return res; if (l && l.itemId) { const e = await syncLine(l.itemId, num(l.amount), l.day); if (e && e.error) return e; } return res; }, "Restored");
  }
  async function undoImport() {
    const u = S.uu; if (!u) return; S.uu = null;
    await run(async () => { for (const f of [...u.steps].reverse()) { const r = await f(); if (r && r.error) return r; } return { ok: true }; }, `${u.label} was undone`);
  }

  // ---------------- page ----------------
  const undoBar = () => (S.uu ? `<div class="cf-note cf-undo">${esc(S.uu.label)} was applied. <button class="btn small" data-cf="uu-undo">Undo</button> <button class="btn small ghost" data-cf="uu-x">Dismiss</button></div>` : "") + (S.undo ? `<div class="cf-note cf-undo">${esc(S.undo.label)} was deleted. <button class="btn small" data-cf="undo">Undo</button> <button class="btn small ghost" data-cf="undo-x">Dismiss</button></div>` : "");
  function renderCash() {
    if (!canSee()) return `<div class="cf"><div class="empty"><b>Cash flow</b>You do not have access to the cash flow. Ask for the cash view in Admin > Access.</div></div>`;
    subscribe();
    const fin = canWrite(); if (!fin) S.view = "top";
    const nav = fin ? `<div class="cf-nav"><div class="cf-tabs">${TABS.map((t) => `<button class="cf-tab${S.view === t[0] ? " on" : ""}" data-cf="view" data-v="${t[0]}">${t[1]}</button>`).join("")}</div></div>` : "";
    const body = S.view === "enter" ? EN.renderEnter() : TOP.renderTop();
    return `<div class="cf">${undoBar()}${nav}${S.loaded < 5 ? `<div class="small muted cf-pad">Loading…</div>` : ""}${body}</div>`;
  }

  // ---------------- forms ----------------
  function ensureRoot() {
    let root = document.getElementById("cfModalRoot");
    if (!root) { root = document.createElement("div"); root.id = "cfModalRoot"; document.body.append(root);
      root.addEventListener("click", (e) => { const el = e.target.closest("[data-cf]"); if (el) onAction(el); else if (e.target.classList && e.target.classList.contains("overlay")) closeModal(); });
      root.addEventListener("change", (e) => { const id = e.target.id; if (id === "cl-code") linkPick(); else if (id === "cl-bank") { if (S.m && S.m.type === "log") { readLog(); drawModal(); } } else if (id === "ci-kind") { readItem(); drawModal(); } });
      root.addEventListener("input", (e) => { if (e.target.id === "cl-code") linkPick(); }); }
    return root;
  }
  function drawModal() {
    const root = ensureRoot(), m = S.m; if (!m) { root.innerHTML = ""; return; }
    const body = { item: itemForm, log: logForm, bank: bankForm, result: resultView }[m.type](m);
    root.innerHTML = `<div class="overlay"><div class="modal wide xmodal" role="dialog" aria-modal="true">${body}</div></div>`;
    const first = root.querySelector("input[type=text], input[type=number]"); if (first && m.isNew && !m.focused) { m.focused = true; first.focus(); }
  }
  const closeModal = () => { S.m = null; drawModal(); c.render(); };
  const field = (id, label, inner, wide) => `<div class="field${wide ? " wide" : ""}"><label for="${id}">${label}</label>${inner}</div>`;
  const opt = (list, cur) => list.map((x) => `<option ${x === cur ? "selected" : ""}>${esc(x)}</option>`).join("");
  const v = (id) => { const e = document.getElementById(id); return e ? e.value : ""; };
  const footer = (m, saveKey, delKey, extra) => `<div class="save-bar"><div class="toolbar">${delKey && !m.isNew ? `<button class="btn danger" data-cf="${delKey}">${m.confirmDel ? "Click again to delete" : "Delete"}</button>` : ""}${extra || ""}</div><div class="toolbar"><button class="btn" data-cf="close">Cancel</button><button class="btn primary" data-cf="${saveKey}">Save</button></div></div>`;
  const unitOpts = (cur) => writableUnits().map((u) => `<option value="${esc(u)}" ${u === cur ? "selected" : ""}>${esc(uname(u))}</option>`).join("");
  const resultView = (m) => `<div class="panel-head"><h2>${esc(m.title)}</h2></div><div class="cf-result">${m.lines.map((l) => `<p>${l}</p>`).join("")}${m.notes.length ? `<div class="small"><b>To check</b></div><ul class="small">${m.notes.slice(0, 25).map((n) => `<li>${esc(n)}</li>`).join("")}${m.notes.length > 25 ? `<li>…and ${m.notes.length - 25} more</li>` : ""}</ul>` : ""}</div><div class="save-bar"><span></span><button class="btn primary" data-cf="close">OK</button></div>`;
  const todayRow = (kind) => ({ id: undefined, unit: writableUnits()[0], kind: kind || "in", party: "", description: "", ref: "", typeCode: "", bucket: 1, amount: "", currency: "ETB", priority: "Normal", expected: "", status: "open", settledOn: "", note: "", enteredOn: c.todayIso });

  // a plan line
  const vo = (id, d) => (document.getElementById(id) ? v(id) : d == null ? "" : String(d));
  function readItem() { const r = S.m.row; Object.assign(r, { unit: vo("ci-unit", r.unit), kind: vo("ci-kind", r.kind), party: v("ci-party").trim(), description: v("ci-desc").trim(), amount: v("ci-amt"), priority: v("ci-pri") || "Normal", expected: v("ci-exp"), note: v("ci-note").trim(), status: vo("ci-st", r.status), settledOn: vo("ci-sdate", r.settledOn) }); }
  function itemForm(m) {
    const r = m.row, logs = r.id ? S.log.filter((l) => l.itemId === r.id).sort((a, b) => a.day.localeCompare(b.day)) : [];
    return `<div class="panel-head"><h2>${m.isNew ? (r.kind === "in" ? "Add money expected" : "Add a payment") : "Edit this line"}</h2></div><div class="xgrid">
      ${field("ci-unit", "Unit", `<select id="ci-unit" ${m.isNew ? "" : "disabled"}>${unitOpts(r.unit)}</select>`)}${field("ci-kind", "Collect or pay", `<select id="ci-kind" ${m.isNew ? "" : "disabled"}><option value="in" ${r.kind === "in" ? "selected" : ""}>Collect (money coming in)</option><option value="out" ${r.kind === "out" ? "selected" : ""}>Pay (money going out)</option></select>`)}
      ${field("ci-party", "Who (customer or payee)", `<input type="text" id="ci-party" value="${esc(r.party)}">`)}${field("ci-exp", "Due date", `<input type="date" id="ci-exp" value="${esc(String(r.expected || "").slice(0, 10))}">`)}
      ${field("ci-desc", "Description", `<input type="text" id="ci-desc" value="${esc(r.description)}">`, true)}
      ${field("ci-amt", "Amount (ETB)", `<input type="number" id="ci-amt" min="0" step="any" value="${esc(String(r.amount ?? ""))}"><div class="small muted">The full amount to ${r.kind === "in" ? "collect" : "pay"}. What is already ${r.kind === "in" ? "collected" : "paid"} is taken off it.</div>`)}${field("ci-pri", "Priority", `<select id="ci-pri">${opt(PRIORITIES, r.priority)}</select>`)}
      ${m.isNew ? "" : field("ci-st", "Status", `<select id="ci-st"><option value="open" ${r.status === "open" ? "selected" : ""}>Open</option><option value="settled" ${r.status === "settled" ? "selected" : ""}>${r.kind === "in" ? "Collected" : "Paid"}</option><option value="written_off" ${r.status === "written_off" ? "selected" : ""}>Dropped from the plan</option></select>`)}${m.isNew ? "" : field("ci-sdate", "Date closed", `<input type="date" id="ci-sdate" value="${esc(r.settledOn || "")}">`)}
      ${field("ci-note", "Note", `<textarea id="ci-note" rows="2">${esc(r.note || "")}</textarea>`, true)}</div>
      ${logs.length ? `<div class="small" style="margin:8px 0 4px"><b>Cash recorded against this line</b></div><div class="scroll"><table class="cf-table"><tbody>${logs.map((l) => `<tr><td>${esc(l.day)}</td><td>${esc(l.bank || "")}</td><td class="num">${money(l.amount, false)}</td><td><button class="btn small ghost" data-cf="log-open" data-id="${esc(l.id)}">Edit</button></td></tr>`).join("")}<tr class="tot"><td colspan="2"><b>Done</b></td><td class="num">${money(sum(logs, (l) => l.amount), false)}</td><td></td></tr></tbody></table></div>` : ""}
      ${footer(m, "item-save", "item-del")}`;
  }

  // a cash movement
  const openLines = (unit, kind) => S.items.filter((i) => i.unit === unit && i.kind === kind && i.status === "open");
  function logForm(m) {
    const r = m.row, banks = knownBanks(r.unit), lines = openLines(r.unit, r.kind), isNewBank = m.newBank || (r.bank && !banks.includes(r.bank));
    return `<div class="panel-head"><h2>${m.isNew ? "Add a cash entry" : "Cash entry"}</h2></div><div class="xgrid">
      ${field("cl-day", "Date", `<input type="date" id="cl-day" value="${esc(r.day)}">`)}${field("cl-unit", "Unit", `<select id="cl-unit">${unitOpts(r.unit)}</select>`)}
      ${field("cl-kind", "In or out", `<select id="cl-kind"><option value="in" ${r.kind === "in" ? "selected" : ""}>In (money received)</option><option value="out" ${r.kind === "out" ? "selected" : ""}>Out (money paid)</option></select>`)}
      ${field("cl-bank", r.kind === "in" ? "Credited to bank" : "Debited from bank", `<select id="cl-bank"><option value="">Choose the bank</option>${banks.map((b) => `<option ${b === r.bank ? "selected" : ""}>${esc(b)}</option>`).join("")}<option value="__new__" ${isNewBank ? "selected" : ""}>+ New bank…</option></select>${isNewBank ? `<input type="text" id="cl-newbank" placeholder="Bank name" value="${esc(banks.includes(r.bank) ? "" : r.bank)}" style="margin-top:6px">` : ""}`)}
      ${field("cl-amt", "Amount (ETB)", `<input type="number" id="cl-amt" min="0" step="any" value="${esc(String(r.amount ?? ""))}" placeholder="0">`)}${field("cl-party", "Who", `<input type="text" id="cl-party" value="${esc(r.party)}">`)}
      ${field("cl-code", "Plan line (optional)", `<input type="text" id="cl-code" list="cl-lines" value="${esc(r.itemCode || "")}" placeholder="Type or pick a code, e.g. CF-00012" autocomplete="off"><datalist id="cl-lines">${lines.map((i) => `<option value="${esc(i.code)}" label="${esc((i.party || i.description || "") + " · left " + plain(Math.max(0, num(i.amount) - loggedFor(i.id, r.id))))}"></option>`).join("")}</datalist><div class="small muted" id="cl-hint">${linkHint(r)}</div>`, true)}
      ${field("cl-type", "Type", `<select id="cl-type">${typeOptions(r.kind, r.typeCode)}</select><div class="small muted">Choose Transfer for money moved between our own banks.</div>`)}
      ${field("cl-desc", "Description", `<input type="text" id="cl-desc" value="${esc(r.description)}">`, true)}${field("cl-note", "Note", `<input type="text" id="cl-note" value="${esc(r.note || "")}">`, true)}</div>${footer(m, "log-save", "log-del")}`;
  }
  function linkHint(r) { const it = r.itemId ? S.items.find((i) => i.id === r.itemId) : null; if (!it) return r.itemCode ? '<span class="neg">No open line has this code.</span>' : "Link it so the line shows how much is done. Leave empty for cash that was not planned."; const before = loggedFor(it.id, r.id), left = Math.max(0, num(it.amount) - before);
    return `<b>${esc(it.party || it.description)}</b> · ${it.kind === "in" ? "collected" : "paid"} so far ${plain(before)} · <b>left ${plain(left)}</b>`; }
  function readLog() { const r = S.m.row, bank = v("cl-bank"); Object.assign(r, { day: v("cl-day") || r.day, unit: v("cl-unit") || r.unit, kind: v("cl-kind") || r.kind, bank: bank === "__new__" ? (v("cl-newbank").trim() || "") : bank, amount: v("cl-amt"), party: v("cl-party").trim(), typeCode: v("cl-type"), description: v("cl-desc").trim(), note: v("cl-note").trim() }); S.m.newBank = bank === "__new__"; }
  function linkPick() {
    const m = S.m; if (!m || m.type !== "log") return; const r = m.row, code = v("cl-code").trim().toUpperCase(), it = code ? S.items.find((i) => i.code && i.code.toUpperCase() === code) : null;
    r.itemCode = code; r.itemId = it ? it.id : "";
    if (it) { readLog(); r.itemCode = it.code; r.itemId = it.id; r.kind = it.kind; r.unit = it.unit; r.party = r.party || it.party; r.description = r.description || it.description; drawModal(); }
    else { const h = document.getElementById("cl-hint"); if (h) h.innerHTML = linkHint(r); }
  }
  // a bank balance for one bank on one day
  function bankForm(m) {
    const r = m.row;
    return `<div class="panel-head"><h2>Bank balance</h2></div><div class="xgrid">
      ${field("cb-unit", "Unit", `<select id="cb-unit">${unitOpts(r.unit)}</select>`)}${field("cb-day", "Day", `<input type="date" id="cb-day" value="${esc(r.day)}">`)}
      ${field("cb-bank", "Bank account", `<input type="text" id="cb-bank" list="cb-banks" value="${esc(r.bank)}"><datalist id="cb-banks">${[...new Set(S.bank.map((b) => b.bank))].sort().map((b) => `<option value="${esc(b)}">`).join("")}</datalist>`, true)}
      ${field("cb-open", "Opening balance", `<input type="number" id="cb-open" step="any" value="${esc(String(r.opening ?? 0))}">`)}${field("cb-in", "In", `<input type="number" id="cb-in" step="any" value="${esc(String(r.inflow ?? 0))}">`)}
      ${field("cb-out", "Out", `<input type="number" id="cb-out" step="any" value="${esc(String(r.outflow ?? 0))}">`)}${field("cb-close", "Closing balance", `<input type="number" id="cb-close" step="any" value="${esc(String(r.closing ?? 0))}">`)}</div>${footer(m, "bank-save", "bank-del", `<button type="button" class="btn small" data-cf="bank-calc">Work out the closing</button>`)}`;
  }

  // ---------------- actions ----------------
  async function onAction(el) {
    const x = el.dataset.cf, id = el.dataset.id, m = S.m;
    if (x && x.startsWith("top-")) { TOP.onAction(el); return; }
    if (x && x.startsWith("g-")) { GR.onAction(el); return; }
    if (x && x.startsWith("en-")) { await EN.onAction(el); return; }
    if (x && x.startsWith("t-imp")) { await I.onAction(el); return; }
    if (x === "view") { S.view = el.dataset.v; c.render(); }
    else if (x === "close") closeModal();
    else if (x === "undo") { const u = S.undo; S.undo = null; if (u) await restoreEntry(u.table, u.id); else c.render(); }
    else if (x === "undo-x") { S.undo = null; c.render(); }
    else if (x === "uu-undo") await undoImport();
    else if (x === "uu-x") { S.uu = null; c.render(); }
    // plan lines
    else if (x === "item-open") { const it = S.items.find((q) => q.id === id); if (it) { S.m = { type: "item", isNew: false, row: clone(it) }; drawModal(); } }
    else if (x === "item-save") {
      readItem(); const r = m.row; if (!r.unit) { c.toast("Choose the unit"); return; } if (!r.party && !r.description) { c.toast("Write who it is from or to, or a description"); return; } if (num(r.amount) <= 0) { c.toast("Enter the amount"); return; } if (r.status === "open" && !r.expected) { c.toast("Enter the due date"); return; }
      if (r.status !== "open" && !r.settledOn) r.settledOn = c.todayIso; if (r.status === "open") r.settledOn = "";
      if (await run(() => c.api().saveCfItem(A(), itemRow({ ...r, id: m.isNew ? undefined : r.id })), "Saved")) closeModal();
    }
    else if (x === "item-del") { if (!m.confirmDel) { m.confirmDel = true; drawModal(); return; } const row = m.row; if (await run(() => c.api().deleteCf(A(), "cf_items", row.id), "Deleted. You can undo it.")) { S.undo = { table: "cf_items", id: row.id, label: `Line ${row.code || ""} ${row.party || ""}`.trim() }; closeModal(); } }
    // cash entries
    else if (x === "log-new") { const u = writableUnits()[0]; S.m = { type: "log", isNew: true, row: { unit: u, day: el.dataset.day || c.todayIso, kind: "in", bank: knownBanks(u)[0] || "", amount: "", currency: "ETB", party: "", description: "", typeCode: "", itemId: "", itemCode: "", note: "" } }; drawModal(); }
    else if (x === "log-open") { const l = S.log.find((q) => q.id === id); if (l && canWrite()) { S.m = { type: "log", isNew: false, row: clone(l) }; drawModal(); } }
    else if (x === "log-save") {
      readLog(); const r = m.row; if (!r.unit || !r.day) { c.toast("Choose the date and unit"); return; } if (num(r.amount) <= 0) { c.toast("Enter the amount"); return; } if (!r.bank) { c.toast("Choose the bank"); return; }
      if (r.itemCode && !r.itemId) { c.toast("No line has the code " + r.itemCode + ". Clear it or pick one from the list."); return; }
      const old = m.isNew ? null : S.log.find((q) => q.id === r.id), prevItem = old && old.itemId && old.itemId !== r.itemId ? old.itemId : null;
      const ok = await run(async () => {
        const res = await c.api().saveCfLog(A(), logRow({ ...r, id: m.isNew ? undefined : r.id, amount: num(r.amount) })); if (res && res.error) return res;
        if (r.itemId) { const e = await syncLine(r.itemId, num(r.amount), r.day, r.id); if (e && e.error) return e; }
        if (prevItem) { const e = await syncLine(prevItem, 0, null, r.id); if (e && e.error) return e; }
        return res; }, "Saved");
      if (ok) closeModal();
    }
    else if (x === "log-del") { if (!m.confirmDel) { m.confirmDel = true; drawModal(); return; } const l = m.row;
      if (await run(async () => { const res = await c.api().deleteCf(A(), "cf_log", l.id); if (res && res.error) return res; if (l.itemId) { const e = await syncLine(l.itemId, 0, null, l.id); if (e && e.error) return e; } return res; }, "Deleted. You can undo it.")) { S.undo = { table: "cf_log", id: l.id, label: `Cash entry of ${plain(l.amount)} (${l.party || l.itemCode || l.bank || ""})` }; closeModal(); } }
    // bank balances
    else if (x === "bank-new") { S.m = { type: "bank", isNew: true, row: { unit: writableUnits()[0], day: el.dataset.day || c.todayIso, bank: "", opening: 0, inflow: 0, outflow: 0, closing: 0 } }; drawModal(); }
    else if (x === "bank-open") { const b = S.bank.find((q) => q.id === id); if (b && canWrite()) { S.m = { type: "bank", isNew: false, row: clone(b) }; drawModal(); } }
    else if (x === "bank-calc") { document.getElementById("cb-close").value = String(Math.round((num(v("cb-open")) + num(v("cb-in")) - num(v("cb-out"))) * 100) / 100); }
    else if (x === "bank-save") {
      const row = { unit: v("cb-unit"), day: v("cb-day"), bank: v("cb-bank").trim(), opening: num(v("cb-open")), inflow: num(v("cb-in")), outflow: num(v("cb-out")), closing: num(v("cb-close")) };
      if (!row.day || !row.bank) { c.toast("Fill in the day and the bank"); return; }
      if (await run(() => c.api().saveCfBank(A(), row), "Saved")) closeModal();
    }
    else if (x === "bank-del") { if (!m.confirmDel) { m.confirmDel = true; drawModal(); return; } const b = m.row; if (await run(() => c.api().deleteCf(A(), "cf_bank", b.id), "Deleted")) closeModal(); }
  }
  function onControl(el) {
    const k = el.dataset.cfc;
    if (k && k.startsWith("t13imp")) { I.onControl(el); c.render(); return; }
    if (k === "grfrom") { GR.setFrom(el.value); return; }
    c.render();
  }

  const main = document.getElementById("main");
  main.addEventListener("click", (e) => { if (e.target.closest("select,input,label")) return; const el = e.target.closest("[data-cf]"); if (el) { if (el.tagName === "A") e.preventDefault(); onAction(el); } });
  main.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "cfUploadPlan") { if (t.files[0]) EN.upload(t.files[0]); t.value = ""; return; }
    if (t.id === "cfImportDaily") { if (t.files.length) I.onFiles(t.files); t.value = ""; return; }
    if (t.dataset && t.dataset.cfc) onControl(t);
  });
  main.addEventListener("input", (e) => { if (e.target.dataset && e.target.dataset.g) GR.onInput(e.target); });
  main.addEventListener("paste", (e) => { if (e.target.dataset && e.target.dataset.g) GR.onPaste(e); });
  main.addEventListener("keydown", (e) => { if (e.target.dataset && e.target.dataset.g) GR.onKey(e); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && S.m) closeModal(); });

  const hh = { S, c, esc, A, plain, money, scopeUnits, writableUnits, allUnits, canWrite, viewOf, realBank, knownBanks, lastBank, ushort, uname, itemRow, logRow, todayRow, run, drawModal, closeModal, fx, syncLine, typesEff };
  const T = { imp: null }, I = createImport(hh, T);
  hh.imp = I;
  const GR = createGrid(hh);
  hh.grid = GR;
  const TOP = createTop(hh), EN = createEnter(hh);
  return { renderCash, subscribe, canSee };
}
