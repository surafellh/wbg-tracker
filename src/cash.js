// Cash flow. Two pages and nothing else.
//   "This week"  : what is due and expected this week, the daily cash movement, the daily bank balance (cashtop.js). Everyone with the cash view sees it.
//   "Enter data" : each unit fills in its own six sheets, by hand or from its Excel (cashenter.js, cashgrid.js, cashimport.js); Group Finance has every unit.
// Who sees and who fills in is set in Admin > Access (cash_view / cash_write: none, own unit, all). The database enforces the same.
import { cashView, cashWrite } from "./access.js";
import { createTop } from "./cashtop.js";
import { createEnter } from "./cashenter.js";
import { createGrid } from "./cashgrid.js";
import { createImport } from "./cashimport.js";
import { createAsk } from "./cashask.js";
import { createUndo } from "./cashundo.js";
import { createRemind } from "./cashremind.js";
import { createTypes } from "./cashtypes.js";
import { useTypes } from "./cashrows.js";
import { createDates } from "./cashdates.js";
import { createRegular } from "./cashregular.js";
import { useLines } from "./cashgroups.js";
import { FIN_UNITS_FALLBACK, num, sum } from "./cashcalc.js";

const SHORT = { "wagwago-electric": "Wagwago Trading", trucksload: "TrucksLoad", geez: "Geez", "niyat-consultancy": "Niyat", "wanza-logistics": "Wanza" };
const FULL = { "wagwago-electric": "Wagwago Trading (Electric and Corporate)" };
const TABS = [["top", "This week"], ["enter", "Enter data"]];

export function createCash(c0) {
  const c = Object.create(c0, { api: { value: () => UN.wrapped() } });   // saves pass the undo recorder
  const { state, esc } = c;
  const S = (state.cf = { items: [], itemsAll: [], logAll: [], log: [], bank: [], types: [], settings: {}, loaded: 0, view: "top", scope: "all", week: [], notes: null, order: null, groups: null, plan: null, fc: null, got: {}, undos: [], said: false, busy: false, m: null });
  useTypes(() => S.types);
  useLines(() => ({ items: S.items, week: S.week }));
  const A = () => c.auth() || {};
  const canSee = () => cashView({ ...A(), roleRaw: A().raw });
  const canWrite = (unit) => cashWrite({ ...A(), roleRaw: A().raw }, unit);
  const allUnits = () => { const bu = c.sortedUnits().filter((u) => u.type === "Business unit").map((u) => u.id); const ids = bu.length ? bu : FIN_UNITS_FALLBACK; return ids.filter((u) => cashView({ ...A(), roleRaw: A().raw }, u)); };
  const scopeUnits = () => (S.scope === "all" || !allUnits().includes(S.scope) ? allUnits() : [S.scope]);
  const writableUnits = () => (canWrite() ? allUnits().filter((u) => canWrite(u)) : []);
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
    const on = (col, key, order, fn) => c.db().collection(col).orderBy(order).limit(10000).onSnapshot((snap) => { const arr = fn ? fn(snap) : snap.docs.map((d) => ({ id: d.id, ...d.data() })); S.got[key] = true; if (key === "items" || key === "log") { S[key + "All"] = arr; S[key] = arr.filter((x) => !x.deletedAt); } else S[key] = arr; S.loaded++; if (state.tab === "cashflow" && !S.m && !S.busy && !(GR && GR.editing())) c.render(); }, () => { S.loaded++; });
    subs = [on("cftypes", "types", "sort"), on("cfitems", "items", "createdAt"), on("cfbank", "bank", "day"), on("cflog", "log", "day"), on("cfweek", "week", "week"), on("cfnotes", "notes", "createdAt"), on("cforder", "order", "pos"), on("cfgroups", "groups", "updatedAt"), on("cfplan", "plan", "month"), on("cfforecast", "fc", "week"),
      on("cfsettings", "settings", "updatedAt", (snap) => Object.fromEntries(snap.docs.map((d) => [d.id, d.data().value])))];
  }
  // Run one or more saves under a lock. fn returns the last api result; the first error stops everything and is shown.
  async function run(fn, okMsg, quiet) {
    if (S.busy) return false; S.busy = true; if (!quiet) UN.start();
    try { const r = await fn(); if (r && r.error) { c.toast(msg(r)); return false; } if (okMsg) c.toast(okMsg); return r || true; }
    catch (e) { c.toast(c.errText(e)); return false; }
    finally { if (!quiet) UN.stop(okMsg || "The last change"); S.busy = false; c.render(); }
  }
  const itemRow = (it, src) => ({ src: src || "", id: it.id, unit: it.unit, kind: it.kind, party: it.party, description: it.description, ref: it.ref || "", typeCode: it.typeCode || "", bucket: it.bucket || 1, amount: it.amount, total: it.total ?? "", currency: it.currency || "ETB", priority: it.priority, expected: it.expected || "", status: it.status, settledOn: it.settledOn || "", note: it.note || "", enteredOn: it.enteredOn, section: it.section || "", unplanned: !!it.unplanned, firstWeek: it.firstWeek || "" });
  const logRow = (l) => ({ fxRate: l.fxRate ?? "", id: l.id, unit: l.unit, day: l.day, kind: l.kind, bank: l.bank, amount: l.amount, currency: l.currency || "ETB", party: l.party, description: l.description, typeCode: l.typeCode, itemId: l.itemId || "", itemCode: l.itemCode || "", note: l.note });
  const UN = createUndo({ S, api: () => c0.api(), auth: () => A(), itemRow, logRow });
  const loggedFor = (itemId, skipId) => sum(S.log.filter((l) => l.itemId === itemId && l.id !== skipId), (l) => l.amount);
  const realBank = () => S.bank;
  const knownBanks = (unit) => { const all = [...new Set([...S.bank.filter((b) => b.unit === unit).map((b) => b.bank), ...S.log.filter((l) => l.unit === unit && l.bank).map((l) => l.bank)])].sort(); const named = all.filter((b) => b !== "All banks"); return named.length ? named : all; };
  const lastBank = (unit, kind) => { const l = S.log.filter((q) => q.unit === unit && q.bank && q.kind === kind).sort((a, b) => b.day.localeCompare(a.day))[0]; return l ? l.bank : knownBanks(unit)[0] || ""; };
  // After cash is recorded against a line (or taken off it): close the line when nothing remains, open it again when something does.
  // `logged` is worked out by the caller, because the live rows may not have arrived yet.
  async function setOpen(itemId, logged, day) {
    const it = S.items.find((q) => q.id === itemId); if (!it || it.status === "written_off") return null; const full = logged >= num(it.amount) - 0.005;
    if (full && it.status === "open") return c.api().saveCfItem(A(), itemRow({ ...it, status: "settled", settledOn: day || c.todayIso }));
    if (!full && it.status === "settled") return c.api().saveCfItem(A(), itemRow({ ...it, status: "open", settledOn: "" }));
    return null;
  }
  async function restoreEntry(table, id) {
    const l = table === "cf_log" ? S.logAll.find((q) => q.id === id) : null;
    await run(async () => { const res = await c.api().restoreCf(A(), table, id); if (res && res.error) return res; if (l && l.itemId) { const e = await setOpen(l.itemId, loggedFor(l.itemId, l.id) + num(l.amount), l.day); if (e && e.error) return e; } return res; }, "Restored", true);
  }
  async function undoLast() {
    const u = S.undos[S.undos.length - 1]; if (!u || S.busy) return; S.busy = true; let r;
    try { r = await UN.back(u); } catch (e) { r = { stop: c.errText(e) }; } finally { S.busy = false; }
    S.said = false; if (r && r.error) c.toast(msg(r)); else { S.undos.pop(); c.toast(r && r.stop ? r.stop : `Undone: ${u.label}`); } c.render();
  }

  // ---------------- page ----------------
  const undoBar = () => { const u = S.undos[S.undos.length - 1]; return S.said && u ? `<div class="cf-snack" role="status"><span>${esc(u.label)}</span><button class="btn small primary" data-cf="undo">Undo</button><button class="btn small ghost" data-cf="undo-x" aria-label="Close">×</button></div>` : ""; };
  function renderCash() {
    if (!canSee()) return `<div class="cf"><div class="empty"><b>Cash flow</b>You do not have access to the cash flow. Ask for the cash view in Admin > Access.</div></div>`;
    subscribe();
    const fin = canWrite(); if (!fin) S.view = "top";
    const nav = fin ? `<div class="cf-nav"><div class="cf-tabs">${TABS.map((t) => `<button class="cf-tab${S.view === t[0] ? " on" : ""}" data-cf="view" data-v="${t[0]}">${t[1]}</button>`).join("")}</div></div>` : "";
    TOP.keepForecast();
    const body = S.view === "enter" ? EN.renderEnter() : TOP.renderTop();
    return `<div class="cf">${undoBar()}${nav}${S.loaded < 6 ? `<div class="small muted cf-pad">Loading…</div>` : ""}${body}</div>`;
  }

  // ---------------- forms ----------------
  function ensureRoot() {
    let root = document.getElementById("cfModalRoot");
    if (!root) { root = document.createElement("div"); root.id = "cfModalRoot"; document.body.append(root);
      root.addEventListener("click", (e) => { const el = e.target.closest("[data-cf]"); if (el) onAction(el); else if (e.target.classList && e.target.classList.contains("overlay")) closeModal(); }); }
    return root;
  }
  function drawModal() {
    const root = ensureRoot(), m = S.m; if (!m) { root.innerHTML = ""; return; }
    const body = { result: resultView, trace: GR.traceView, ask: ASK.view }[m.type](m);
    root.innerHTML = `<div class="overlay"><div class="modal wide xmodal" role="dialog" aria-modal="true">${body}</div></div>`;
  }
  const closeModal = () => { S.m = null; drawModal(); c.render(); };
  const resultView = (m) => `<div class="panel-head"><h2>${esc(m.title)}</h2></div><div class="cf-result">${m.lines.map((l) => `<p>${l}</p>`).join("")}${m.notes.length ? `<div class="small"><b>To check</b></div><ul class="small">${m.notes.slice(0, 25).map((n) => `<li>${esc(n)}</li>`).join("")}${m.notes.length > 25 ? `<li>…and ${m.notes.length - 25} more</li>` : ""}</ul>` : ""}</div><div class="save-bar"><span></span><button class="btn primary" data-cf="close">OK</button></div>`;
  const todayRow = (kind) => ({ id: undefined, unit: writableUnits()[0], kind: kind || "in", party: "", description: "", ref: "", typeCode: "", bucket: 1, amount: "", currency: "ETB", priority: "Normal", expected: "", status: "open", settledOn: "", note: "", enteredOn: c.todayIso });


  // ---------------- actions ----------------
  async function onAction(el) {
    const x = el.dataset.cf, id = el.dataset.id;
    if (x && x.startsWith("top-")) { TOP.onAction(el); return; }
    if (x && x.startsWith("g-")) { await GR.onAction(el); return; }
    if (x && x.startsWith("t-imp")) { await I.onAction(el); return; }
    if (x && x.startsWith("rem-")) { await REM.onAction(el); return; }
    if (x && x.startsWith("ty-")) { await TY.onAction(el); return; }
    if (x && x.startsWith("dt-")) { await DT.onAction(el); return; }
    if (x && x.startsWith("reg-")) { await REG.onAction(el); return; }
    if (x && x.startsWith("ask")) { await ASK.onAction(el); return; }
    if (x === "fix") { const d = el.dataset; S.view = "enter"; GR.goTo({ tab: d.t, unit: d.unit, day: d.day, row: d.row ? JSON.parse(d.row) : null }); return; }
    if (x === "view") { S.view = el.dataset.v; c.render(); }
    else if (x === "close") closeModal();
    else if (x === "undo") await undoLast();
    else if (x === "undo-x") { S.said = false; c.render(); }
    else if (x === "bring") await restoreEntry(el.dataset.t, id);
    else if (x === "trace") GR.openTrace(id, el.dataset.t || "item");
  }
  function onControl(el) {
    const k = el.dataset.cfc;
    if (k && k.startsWith("t13imp")) { I.onControl(el); c.render(); return; }
    if (k === "tykind") { TY.onControl(el); return; }
    if (k === "remwho") { REM.onControl(el); return; }
    if (k === "topown" || k === "tophist" || k === "topasof") { TOP.onControl(el); return; }
    if (k === "topunit") { S.scope = el.value; c.render(); return; }
    if (k && k.startsWith("gr")) { GR.onControl(k, el.value, el); return; }
    c.render();
  }

  const main = document.getElementById("main");
  main.addEventListener("click", (e) => { if (e.target.closest("select,input,label")) return; const el = e.target.closest("[data-cf]"); if (el) { if (el.tagName === "A") e.preventDefault(); onAction(el); } });
  main.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "cfImportDaily") { if (t.files.length) I.onFiles(t.files); t.value = ""; return; }
    if (t.dataset && t.dataset.cfc) onControl(t);
  });
  main.addEventListener("input", (e) => { if (e.target.id === "mtFind") { GR.matchFind(e.target.value); return; } if (e.target.dataset && e.target.dataset.g) GR.onInput(e.target); });
  main.addEventListener("focusin", (e) => { if (e.target.dataset && e.target.dataset.g) GR.onFocus(e.target); });
  main.addEventListener("focusout", (e) => { if (e.target.dataset && e.target.dataset.g) GR.onBlur(); });
  const grip = (e) => e.target.closest && e.target.closest(".xl-grip"), rowAt = (e) => { const tr = e.target.closest && e.target.closest(".xl-grid tbody tr[data-row]"); return tr; }; let drag = "";
  const unmark = () => document.querySelectorAll(".xl-grid tr.drop-a,.xl-grid tr.drop-b").forEach((x) => x.classList.remove("drop-a", "drop-b"));
  main.addEventListener("dragstart", (e) => { const g = grip(e); if (!g) return; drag = g.dataset.key; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", ""); e.dataTransfer.setDragImage(g.closest("tr"), 10, 10); });
  main.addEventListener("dragover", (e) => { const tr = drag && rowAt(e); if (!tr) return; e.preventDefault(); unmark(); const r = tr.getBoundingClientRect(); tr.classList.add(e.clientY > r.top + r.height / 2 ? "drop-b" : "drop-a"); });
  main.addEventListener("drop", (e) => { const tr = drag && rowAt(e); if (!tr) return; e.preventDefault(); const after = tr.classList.contains("drop-b"), k = drag; drag = ""; unmark(); GR.dropRow(k, tr.dataset.row, after); });
  main.addEventListener("dragend", () => { drag = ""; unmark(); });
  main.addEventListener("paste", (e) => { if (e.target.dataset && e.target.dataset.g) GR.onPaste(e); });
  main.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.closest && e.target.closest(".xl-part input")) { e.preventDefault(); const go = document.querySelector('[data-cf="g-part"]'); if (go) go.click(); return; } if (e.target.dataset && e.target.dataset.g) GR.onKey(e); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && S.m) closeModal(); if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && state.tab === "cashflow" && S.view === "enter" && !S.m && (!e.target.closest || !e.target.closest("input:not([data-g]),textarea")) && canWrite()) { e.preventDefault(); GR.undo(); } });

  const hh = { S, c, esc, A, plain, money, scopeUnits, writableUnits, allUnits, canWrite, realBank, knownBanks, lastBank, ushort, uname, itemRow, logRow, todayRow, run, undoLast, pushUndo: UN.push, drawModal, closeModal, fx, setOpen, typesEff };
  const ASK = createAsk(hh); hh.ask = ASK;
  const REM = createRemind(hh); hh.remind = REM;
  const REG = createRegular(hh); hh.regular = REG; const TY = createTypes(hh); hh.types = TY; const DT = createDates(hh); hh.dates = DT;
  const GR = createGrid(hh);
  hh.grid = GR;
  const T = { imp: null }, I = createImport(hh, T);
  hh.imp = I;
  const TOP = createTop(hh), EN = createEnter(hh);
  return { renderCash, subscribe, canSee };
}
