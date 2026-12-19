// Cash flow, "Enter data": the one place Group Finance puts cleaned, final numbers in.
//   1. the plan: what is to be collected and paid (a line at a time, or an Excel sheet);
//   2. what really happened: finance's daily files (the preview comes first, nothing is saved until it is confirmed).
// Management only reads "This week". Everything on that page comes from what is entered here.
import * as XL from "./cashxl.js";
import { num, sum, addDays, MONTHS } from "./cashcalc.js";

const dFull = (iso) => { if (!iso) return ""; const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const dMini = (iso) => { if (!iso) return ""; const [, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };

export function createEnter(h) {
  const { S, c, esc } = h, A = h.A, mny = h.money;
  const E = (S.enter = { more: 30, day: "" });
  const today = () => c.todayIso;

  // ---------- the plan lines ----------
  const openLines = () => S.items.filter((it) => it.status === "open" && h.writableUnits().includes(it.unit)).sort((a, b) => String(a.expected || "9999").localeCompare(String(b.expected || "9999")) || (b.kind === "out" ? 1 : 0) - (a.kind === "out" ? 1 : 0));
  function planCard() {
    const rows = openLines(), shown = rows.slice(0, E.more), multi = h.writableUnits().length > 1;
    const body = shown.map((it) => `<tr><td class="small">${esc(dMini(it.expected))}${it.expected && String(it.expected).slice(0, 10) < today() ? ' <span class="pill s-bad">Overdue</span>' : ""}</td><td>${it.kind === "in" ? "Collect" : "Pay"}</td>${multi ? `<td class="small">${esc(h.ushort(it.unit))}</td>` : ""}<td><b>${esc(it.party || it.description || "(no name)")}</b><div class="small muted">${esc(it.party && it.description ? it.description : "")}</div></td><td class="num">${mny(h.viewOf(it, today()).left, false)}</td><td class="small">${esc(it.priority || "")}</td><td><button class="btn small ghost" data-cf="item-open" data-id="${esc(it.id)}">Edit</button></td></tr>`).join("");
    return `<section class="cf-card"><div class="cf-split"><h3>1. The plan: what to collect and what to pay</h3></div>
      <div class="small muted">Every line needs a due date. The "This week" page shows the lines due this week, and any unpaid line from an earlier week. Add a line by hand, or fill the Excel sheet and upload it.</div>
      <div class="toolbar"><button class="btn primary small" data-cf="en-add" data-v="out">+ A payment</button><button class="btn primary small" data-cf="en-add" data-v="in">+ Money expected</button><button class="btn small" data-cf="en-dl">Download Excel sheet</button><button class="btn small" data-cf="en-pick">Upload the filled sheet</button><input type="file" id="cfUploadPlan" accept=".xlsx,.xls" hidden></div>
      ${rows.length ? `<div class="scroll"><table class="cf-table"><thead><tr><th>Due</th><th></th>${multi ? "<th>Unit</th>" : ""}<th>Who</th><th class="num">Left</th><th>Priority</th><th></th></tr></thead><tbody>${body}</tbody></table></div>${rows.length > shown.length ? `<div class="pad"><button class="btn small ghost" data-cf="en-more">Show more (${rows.length - shown.length} more)</button></div>` : ""}` : `<div class="empty small">No open lines yet. Add this week's payments and expected money to start.</div>`}</section>`;
  }

  // ---------- daily files ----------
  function missingDays() {
    const units = h.scopeUnits().filter((u) => S.bank.some((b) => b.unit === u)); if (!units.length) return [];
    const have = new Set(S.bank.filter((b) => units.includes(b.unit)).map((b) => b.day)), first = [...have].sort()[0], out = [];
    for (let k = 14; k >= 0; k--) { const d = addDays(today(), -k); if (d >= first && !have.has(d)) out.push(d); }
    return out;
  }
  function dailyCard() {
    const days = [...new Set(S.bank.map((b) => b.day))].sort(), last = days[days.length - 1], miss = missingDays();
    return `<section class="cf-card"><div class="cf-split"><h3>2. What really happened: finance's daily files</h3></div>
      <div class="small muted">Pick finance's daily files (the Wagwago_Cash_Flow files, or a zip of them). You see a preview first. Cash in, cash out and every bank balance come from these files.</div>
      <div class="toolbar"><button class="btn primary small" data-cf="t-imp-pick">Import daily files</button><input type="file" id="cfImportDaily" accept=".xlsx,.xls,.zip" multiple hidden></div>
      <div class="small">${last ? `Latest bank report: <b>${esc(dFull(last))}</b>.` : "No bank report yet."}${miss.length ? ` <span class="neg">No file for: ${miss.map((d) => esc(dMini(d))).join(", ")}.</span>` : last ? " No missing days in the last two weeks." : ""}</div>
      ${h.imp ? h.imp.renderPanel() : ""}</section>`;
  }


  // ---------- correct one day by hand ----------
  const lastDay = () => { const d = [...new Set(S.bank.map((b) => b.day))].sort(); return d[d.length - 1] || today(); };
  function setDay(d) { E.day = d; c.render(); }
  function dayCard() {
    const D = E.day || lastDay(), us = h.writableUnits(), logs = S.log.filter((l) => l.day === D && us.includes(l.unit)).sort((a, b) => a.kind.localeCompare(b.kind) || String(a.bank).localeCompare(String(b.bank))), banks = S.bank.filter((b) => b.day === D && us.includes(b.unit)).sort((a, b) => String(a.bank).localeCompare(String(b.bank))), multi = us.length > 1;
    const lrows = logs.map((l) => `<tr><td>${l.kind === "in" ? "In" : "Out"}</td>${multi ? `<td class="small">${esc(h.ushort(l.unit))}</td>` : ""}<td>${esc(l.bank || "")}</td><td>${esc(l.party || l.description || "")}${l.typeCode ? ` <span class="small muted">${esc(l.typeCode)}</span>` : ""}</td><td class="num">${mny(l.amount, false)}</td><td><button class="btn small ghost" data-cf="log-open" data-id="${esc(l.id)}">Edit</button></td></tr>`).join("");
    const brows = banks.map((b) => `<tr>${multi ? `<td class="small">${esc(h.ushort(b.unit))}</td>` : ""}<td>${esc(b.bank)}</td><td class="num">${mny(b.opening, false)}</td><td class="num">${mny(b.inflow, false)}</td><td class="num">${mny(b.outflow, false)}</td><td class="num"><b>${mny(b.closing, false)}</b></td><td><button class="btn small ghost" data-cf="bank-open" data-id="${esc(b.id)}">Edit</button></td></tr>`).join("");
    return `<section class="cf-card"><div class="cf-split"><h3>3. Correct one day</h3></div>
      <div class="small muted">Fix a single entry or bank balance, or add one that is missing. Days already saved are skipped by the daily file import, so corrections are made here.</div>
      <div class="toolbar"><label class="small muted">Day <input type="date" data-cfc="endday" value="${esc(D)}"></label><button class="btn small" data-cf="log-new" data-day="${esc(D)}">+ Cash entry</button><button class="btn small" data-cf="bank-new" data-day="${esc(D)}">+ Bank balance</button></div>
      <div class="small" style="margin-top:6px"><b>Cash entries on ${esc(dFull(D))}</b></div>
      ${logs.length ? `<div class="scroll"><table class="cf-table"><thead><tr><th></th>${multi ? "<th>Unit</th>" : ""}<th>Bank</th><th>Who</th><th class="num">Amount</th><th></th></tr></thead><tbody>${lrows}</tbody></table></div>` : '<div class="small muted">None on this day.</div>'}
      <div class="small" style="margin-top:6px"><b>Bank balances on ${esc(dFull(D))}</b></div>
      ${banks.length ? `<div class="scroll"><table class="cf-table"><thead><tr>${multi ? "<th>Unit</th>" : ""}<th>Bank</th><th class="num">Opening</th><th class="num">In</th><th class="num">Out</th><th class="num">Closing</th><th></th></tr></thead><tbody>${brows}</tbody></table></div>` : '<div class="small muted">None on this day.</div>'}</section>`;
  }

  function renderEnter() {
    if (!h.canWrite()) return `<div class="cf-body"><div class="empty"><b>Enter data</b>Only Group Finance enters cash data.</div></div>`;
    return `<div class="cf-body">${planCard()}${dailyCard()}${dayCard()}</div>`;
  }

  // ---------- the Excel sheet ----------
  async function download() {
    const units = h.writableUnits(); if (!units.length) { c.toast("You cannot edit any unit's cash flow"); return; }
    const names = units.map((u) => h.uname(u)), wb = await XL.newBook(c, (col) => { col(1, names, "L_Unit"); col(2, ["Collect", "Pay"], "L_Kind"); col(3, ["High", "Normal", "Low"], "L_Pri"); }); if (!wb) return;
    const ws = wb.addWorksheet("Plan", { views: [{ showGridLines: false, state: "frozen", ySplit: 1 }] }), heads = ["Unit", "Collect or Pay", "Who", "Description", "Amount (ETB)", "Due date", "Priority"];
    XL.head(ws, 1, heads, [34, 14, 30, 36, 18, 14, 12]); const last = 300;
    XL.listV(ws, 1, 2, last, "L_Unit", "Pick the unit from the list."); XL.listV(ws, 2, 2, last, "L_Kind", "Collect or Pay."); XL.listV(ws, 7, 2, last, "L_Pri", "High, Normal or Low.", true); XL.numV(ws, 5, 2, last, 0); XL.dateV(ws, 6, 2, last);
    for (let r = 2; r <= last; r++) { ws.getCell(r, 5).numFmt = "#,##0.00"; ws.getCell(r, 6).numFmt = "yyyy-mm-dd"; }
    XL.infoSheet(wb, "How to fill in the plan", ["One row for each payment or each expected collection.", "Unit and Collect or Pay: pick from the list.", "Who: the payee or the customer. Description: what it is for.", "Amount: what is still to be paid or collected, in ETB.", "Due date: the day it should be paid or collected. Every row needs one.", "Priority is optional (High, Normal or Low). Leave it empty for Normal.", "Upload it on Enter data. A row that is already in the plan (same unit, who, amount and due date) is skipped, so uploading twice is safe."]);
    await c.saveFile(`Cash plan ${today()}.xlsx`, await wb.xlsx.writeBuffer(), "Excel saved");
  }
  async function upload(file) {
    const units = h.writableUnits(); if (!units.length) { c.toast("You cannot edit any unit's cash flow"); return; } const bk = await XL.readBook(c, file); if (!bk) return; const { X, wb } = bk;
    const uMap = new Map(); units.forEach((u) => [h.uname(u), h.ushort(u), c.unitName(u), u].forEach((n) => uMap.set(XL.norm(n), u)));
    const sheets = XL.readSheets(X, wb, /^plan$/i); if (!sheets.length) { c.toast("No “Plan” sheet found. Use the sheet from this page."); return; }
    const rep = { add: 0, same: 0, skip: 0, notes: [] }, jobs = [], bad = (line, why) => { rep.skip++; rep.notes.push(`Row ${line}: ${why}`); };
    const key = (u, k, who, amt, d) => [u, k, XL.norm(who), Math.round(num(amt) * 100), d].join("|"), have = new Set(S.items.filter((i) => i.status === "open").map((i) => key(i.unit, i.kind, i.party || i.description, i.amount, String(i.expected || "").slice(0, 10))));
    const rows = sheets[0].rows;
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i], line = i + 1; if (!r.some((x) => String(x).trim() !== "")) continue;
      const [uV, kV, who, desc, amtV, dateV, priV] = r, unit = uMap.get(XL.norm(uV)), k = String(kV).trim(), kind = /^(c|in|r)/i.test(k) ? "in" : /^(p|out)/i.test(k) ? "out" : "", amt = XL.money(amtV), date = XL.serialToIso(dateV), pri = /^h/i.test(String(priV)) ? "High" : /^l/i.test(String(priV)) ? "Low" : "Normal", name = String(who).trim(), d = String(desc).trim();
      if (!unit) { bad(line, `unit “${uV}” not found or not yours`); continue; } if (!kind) { bad(line, "write Collect or Pay"); continue; } if (!name && !d) { bad(line, "write who it is, or a description"); continue; }
      if (amt === null || amt <= 0) { bad(line, "needs an amount above zero"); continue; } if (!date) { bad(line, "needs a due date"); continue; }
      const kk = key(unit, kind, name || d, amt, date); if (have.has(kk)) { rep.same++; continue; } have.add(kk); jobs.push({ unit, kind, name, d, amt, date, pri });
    }
    await h.run(async () => {
      for (const j of jobs) { const res = await c.api().saveCfItem(A(), h.itemRow({ unit: j.unit, kind: j.kind, party: j.name, description: j.d, ref: "", typeCode: "", bucket: 1, amount: j.amt, total: j.amt, currency: "ETB", priority: j.pri, expected: j.date, status: "open", settledOn: "", note: "", enteredOn: today(), section: "operating", unplanned: false, firstWeek: "" })); if (res && res.error) return res; rep.add++; }
      return { ok: true };
    });
    const lines = []; if (rep.add) lines.push(`New lines added: <b>${rep.add}</b>.`); if (rep.same) lines.push(`Already in the plan, skipped: <b>${rep.same}</b>.`); if (rep.skip) lines.push(`<b>${rep.skip}</b> row${rep.skip > 1 ? "s were" : " was"} not used. Fix ${rep.skip > 1 ? "them" : "it"} in the file and upload again.`); if (!lines.length) lines.push("The sheet has no rows to add.");
    S.m = { type: "result", title: "Upload finished", lines, notes: rep.notes }; h.drawModal();
  }

  async function onAction(el) {
    const x = el.dataset.cf;
    if (x === "en-add") { S.m = { type: "item", isNew: true, row: h.todayRow(el.dataset.v) }; h.drawModal(); }
    else if (x === "en-dl") await download();
    else if (x === "en-pick") { const i = document.getElementById("cfUploadPlan"); if (i) i.click(); }
    else if (x === "en-more") { E.more += 30; c.render(); }
  }
  return { renderEnter, onAction, upload, setDay };
}
