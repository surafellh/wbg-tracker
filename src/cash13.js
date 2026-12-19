// Cash flow, the 13-week rolling statement. Week 1 is the week of the chosen day and moves forward by itself.
// Unpaid amounts whose date has passed roll into week 1; the weeks before it stay as history (what really moved).
// Same rows, buffer, status and key figures as finance's 13-week workbook, worked out from the lines, daily log and bank reports already in the app.
import { LINES, thirteen } from "./cash13calc.js";
import { num, sum, MONTHS } from "./cashcalc.js";
import { createImport } from "./cashimport.js";

const KEY = "wbg.cf13";
const dMini = (iso) => { if (!iso) return ""; const [, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };
const colL = (n) => { let s = ""; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

export function createThirteen(h) {
  const { S, c, esc } = h, mny = h.money;
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { saved = {}; }
  const T = (S.t13 = { mode: saved.mode === "fixed" ? "fixed" : "pct", pct: saved.pct != null ? num(saved.pct) : 10, amount: num(saved.amount), past: [0, 2, 4, 8].includes(saved.past) ? saved.past : 4, lt: !!saved.lt, sis: !!saved.sis });
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ mode: T.mode, pct: T.pct, amount: T.amount, past: T.past, lt: T.lt, sis: T.sis })); } catch (e) { /* private mode: the choice lasts until the page is closed */ } };

  // Month-3 collections (code 3) are left out, as in finance's workbook, unless ticked. Payments of every urgency are always included.
  // Amounts lent to sister companies are left out unless ticked (finance's workbook leaves them out).
  const isSister = (it) => it.kind === "in" && (S.types.find((t) => t.code === it.typeCode) || {}).section === "intercompany";
  const calc = (units) => thirteen({ items: S.items.filter((it) => (T.lt || !(it.kind === "in" && it.bucket === 3)) && (T.sis || !isSister(it))), log: S.log, bank: h.realBank(), types: h.typesEff(), units, asOf: S.asOf, fx: h.fx(), past: T.past, weeks: 13, buffer: { mode: T.mode, pct: T.pct, amount: T.amount } });

  const head = (col) => `<th class="num cf13-h${col.past ? " past" : ""}${col.now ? " now" : ""}" title="${esc(dMini(col.start) + " to " + dMini(col.end))}">Wk ${col.k}<div class="small muted">${esc(dMini(col.start))}</div></th>`;

  function renderThirteen() {
    const units = h.scopeUnits(), res = calc(units), cols = res.cols, k = res.key, fut = cols.filter((x) => x.k >= 1);
    const lineRows = (kind) => LINES.filter((l) => l[0] === kind).concat(kind === "in" ? [["in", "bankin", "Bank inflow not itemized"]] : [["out", "bankout", "Bank outflow not itemized"]]).map(([, key, label]) => {
      const any = cols.some((x) => x.v[key]) || res.later[key]; if (!any) return "";
      const total = sum(fut, (x) => x.v[key]);
      return `<tr><td class="${key.startsWith("bank") ? "muted" : ""}">${esc(label)}</td>${cols.map((x) => `<td class="num${x.past ? " cf13-past" : ""}${x.now ? " cf13-now" : ""}">${mny(x.v[key])}</td>`).join("")}<td class="num cf13-sep">${mny(res.later[key])}</td><td class="num">${mny(total)}</td></tr>`;
    }).join("");
    const tot = (label, f, cls) => `<tr class="${cls}"><td><b>${label}</b></td>${cols.map((x) => `<td class="num${x.past ? " cf13-past" : ""}${x.now ? " cf13-now" : ""}">${f(x)}</td>`).join("")}<td class="num cf13-sep"></td><td class="num"></td></tr>`;
    const fo = (x) => (x.k >= 1 ? mny(x.buffer, false) : "");
    const table = `<div class="scroll"><table class="cf-table cf13"><thead><tr><th>Week (Mon to Sun)</th>${cols.map(head).join("")}<th class="num cf13-sep" title="Open lines dated after week 13">Later</th><th class="num" title="Weeks 1 to 13">13-wk total</th></tr></thead><tbody>
      ${tot("Opening cash balance", (x) => mny(x.open, false), "tot")}
      <tr><td colspan="${cols.length + 3}" class="cf13-sec">Cash inflows</td></tr>${lineRows("in")}
      ${tot("Total cash inflows", (x) => mny(x.in, false), "tot").replace(/<td class="num"><\/td><\/tr>$/, `<td class="num"><b>${mny(sum(fut, (x) => x.in), false)}</b></td></tr>`)}
      <tr><td colspan="${cols.length + 3}" class="cf13-sec">Cash outflows</td></tr>${lineRows("out")}
      ${tot("Total cash outflows", (x) => mny(x.out, false), "tot").replace(/<td class="num"><\/td><\/tr>$/, `<td class="num"><b>${mny(sum(fut, (x) => x.out), false)}</b></td></tr>`)}
      ${tot("Net cash flow", (x) => mny(x.net, false), "tot")}
      ${tot("Closing cash balance", (x) => mny(x.close, false), "tot cf13-close")}
      <tr><td>Minimum cash buffer</td>${cols.map((x) => `<td class="num${x.past ? " cf13-past" : ""}${x.now ? " cf13-now" : ""}">${fo(x)}</td>`).join("")}<td class="num cf13-sep"></td><td class="num"></td></tr>
      <tr><td>Surplus / (shortfall) vs buffer</td>${cols.map((x) => `<td class="num${x.past ? " cf13-past" : ""}${x.now ? " cf13-now" : ""}">${x.k >= 1 ? mny(x.surplus, false) : ""}</td>`).join("")}<td class="num cf13-sep"></td><td class="num"></td></tr>
      <tr><td>Status</td>${cols.map((x) => `<td class="num${x.past ? " cf13-past" : ""}${x.now ? " cf13-now" : ""}">${x.k >= 1 ? (x.status === "OK" ? '<span class="muted">OK</span>' : '<b class="neg">SHORTFALL</b>') : ""}</td>`).join("")}<td class="num cf13-sep"></td><td class="num"></td></tr>
      </tbody></table></div>`;
    const perUnit = units.length > 1 ? units.map((u) => ({ u, r: calc([u]) })) : [];
    const unitTbl = perUnit.length ? `<section class="cf-card"><h3>By business unit</h3><div class="small muted">Each unit on its own, same rules.</div><div class="scroll"><table class="cf-table"><thead><tr><th>Unit</th><th class="num">Opening, week 1</th><th class="num">Lowest closing</th><th class="num">In week</th><th class="num">Peak funding need</th><th class="num">Weeks below buffer</th><th class="num">Closing, week 13</th></tr></thead><tbody>${perUnit.map(({ u, r }) => `<tr><td>${esc(h.uname(u))}</td><td class="num">${mny(r.key.opening, false)}</td><td class="num">${mny(r.key.lowest, false)}</td><td class="num">${r.key.lowestWeek}</td><td class="num">${r.key.peakNeed > 0 ? `<b class="neg">${mny(r.key.peakNeed, false)}</b>` : '<span class="muted">–</span>'}</td><td class="num">${r.key.below}</td><td class="num">${mny(r.key.closing, false)}</td></tr>`).join("")}</tbody></table></div></section>` : "";
    const sel = (v, a) => (v === a ? "selected" : "");
    const controls = `<div class="cf-filters">${h.allUnits().length > 1 ? h.unitSel(S.scope) : ""}
      <label class="small muted">Buffer <select data-cfc="t13mode"><option value="pct" ${sel(T.mode, "pct")}>% of week opening</option><option value="fixed" ${sel(T.mode, "fixed")}>Fixed amount</option></select></label>
      ${T.mode === "pct" ? `<label class="small muted"><input type="number" min="0" max="100" step="1" style="width:70px" data-cfc="t13pct" value="${esc(String(T.pct))}"> %</label>` : `<label class="small muted"><input type="number" min="0" step="1000000" style="width:130px" data-cfc="t13amt" value="${esc(String(T.amount))}"> ETB</label>`}
      <label class="small muted">History <select data-cfc="t13past">${[0, 2, 4, 8].map((n) => `<option value="${n}" ${sel(T.past, n)}>${n ? n + " past weeks" : "No past weeks"}</option>`).join("")}</select></label>
      <label class="small muted"><input type="checkbox" data-cfc="t13lt" ${T.lt ? "checked" : ""}> Include long-term collections (code 3)</label>
      <label class="small muted"><input type="checkbox" data-cfc="t13sis" ${T.sis ? "checked" : ""}> Include sister-company receivables</label>
      <button class="btn small" data-cf="t-imp-pick" title="Finance's Wagwago_Cash_Flow files (or a zip of them): preview first, nothing is saved until you confirm">Import daily files</button><input type="file" id="cfImportDaily" accept=".xlsx,.xls,.zip" multiple hidden>
      <button class="btn small" data-cf="t-xlsx" title="One sheet per business unit and a consolidated sheet, in finance's workbook layout, with formulas">Download Excel</button></div>`;
    const stats = `<div class="cf-stats slim">${h.stat("Opening cash, week 1", mny(k.opening, false), "Bank at the start of " + esc(dMini(res.w1)))}
      ${h.stat("Lowest closing cash", mny(k.lowest, false), "in week " + k.lowestWeek, k.lowest < 0 ? "bad" : "")}
      ${h.stat("Peak funding need", k.peakNeed > 0 ? mny(k.peakNeed, false) : "None", "to hold the buffer", k.peakNeed > 0 ? "bad" : "")}
      ${h.stat("Weeks below buffer", String(k.below), "of 13", k.below ? "bad" : "")}
      ${h.stat("Closing cash, week 13", mny(k.closing, false), "")}</div>`;
    const roll = k.rolledN ? `<div class="cf-note">${k.rolledN} open line${k.rolledN > 1 ? "s" : ""} dated before this week were not paid or collected, so they roll into week 1: <b>${h.plain(k.rolledIn)}</b> still to collect and <b>${h.plain(k.rolledOut)}</b> still to pay.</div>` : "";
    const later = res.laterTotal ? `<div class="small muted cf-pad">${h.plain(res.laterTotal)} of open lines is dated after week 13 (column Later) and is not in the balance.</div>` : "";
    return `<div class="cf-body">${controls}${h.usdWarn()}${I.renderPanel()}${stats}${roll}
      <section class="cf-card flush">${table}</section>
      <div class="small muted cf-pad">Week 1 is <b>${esc(dMini(res.w1))}</b> to <b>${esc(dMini(fut[0].end))}</b>: cash already moved this week (from the daily log) plus what is still expected. Earlier weeks (shaded) show what really moved and close on the bank balance. Open lines roll forward by themselves as the day changes. What is counted follows the <b>What is counted</b> setting on the Summary.</div>${later}${unitTbl}</div>`;
  }

  const I = createImport(h, T);
  function onControl(el) {
    if (el.dataset.cfc.startsWith("t13imp")) { I.onControl(el); return; }
    const k = el.dataset.cfc, v = el.type === "checkbox" ? el.checked : el.value;
    if (k === "t13mode") T.mode = v === "fixed" ? "fixed" : "pct"; else if (k === "t13pct") T.pct = Math.max(0, num(v)); else if (k === "t13amt") T.amount = Math.max(0, num(v));
    else if (k === "t13past") T.past = num(v); else if (k === "t13lt") T.lt = !!v; else if (k === "t13sis") T.sis = !!v;
    keep();
  }

  // ---------------- Excel: finance's layout, with formulas ----------------
  async function download() {
    let ExcelJS; try { ExcelJS = (await import("exceljs")).default; } catch (e) { c.toast("The Excel tool did not load. Reload the page and try again."); return; }
    const units = h.scopeUnits(), all = calc(units), per = units.map((u) => ({ u, r: calc([u]) }));
    const wb = new ExcelJS.Workbook(), used = new Set(), nameOf = (u) => { let n = h.ushort(u).replace(/[\[\]:*?/\\]/g, " ").slice(0, 28) || "Unit", i = 2; while (used.has(n.toLowerCase())) n = n.slice(0, 25) + " " + i++; used.add(n.toLowerCase()); return n; };
    const cons = units.length > 1 ? "WBG Consolidated" : null; if (cons) used.add(cons.toLowerCase());
    const names = Object.fromEntries(units.map((u) => [u, nameOf(u)]));
    const YELLOW = "FFF5C518", GREY = "FFEFEFEF", PAST = "FFF6F6F6";
    const cols = all.cols, nC = cols.length, firstFut = cols.findIndex((x) => x.k >= 1) + 2, last = nC + 1, totalCol = nC + 3;   // B.. weeks, then Later, then the 13-week total
    const inL = LINES.filter((l) => l[0] === "in"), outL = LINES.filter((l) => l[0] === "out");
    const R = { week: 4, start: 5, end: 6, open: 7, inH: 8, in0: 9, inBank: 9 + inL.length, inTot: 10 + inL.length };
    R.outH = R.inTot + 1; R.out0 = R.outH + 1; R.outBank = R.out0 + outL.length; R.outTot = R.outBank + 1; R.net = R.outTot + 1; R.close = R.net + 1; R.buf = R.close + 1; R.sur = R.buf + 1; R.st = R.sur + 1; R.key = R.st + 2;
    const sheet = (title, sub, res, refs) => {
      const cols = res.cols;
      const ws = wb.addWorksheet(title, { views: [{ state: "frozen", xSplit: 1, ySplit: R.open - 1, showGridLines: false }] });
      ws.getColumn(1).width = 40; for (let i = 2; i <= totalCol; i++) ws.getColumn(i).width = 16;
      ws.getCell("A1").value = `${title.toUpperCase()} – 13-WEEK CASH FLOW FORECAST (ROLLING)`; ws.getCell("A1").font = { bold: true, size: 14 };
      ws.getCell("A2").value = `${sub} | ETB | Week 1 = ${res.w1} (Monday to Sunday) | Prepared ${c.todayIso}`; ws.getCell("A3").value = `Weeks before week 1 are what really moved. Unpaid amounts roll into week 1. Month-3 collections ${T.lt ? "included" : "excluded"}; related-party and "not counted" types follow the What is counted setting.`;
      const hd = (r, t) => { const cell = ws.getCell(r, 1); cell.value = t; cell.font = { bold: true }; for (let i = 1; i <= totalCol; i++) ws.getCell(r, i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: GREY } }; };
      ws.getCell(R.week, 1).value = "Week"; ws.getCell(R.start, 1).value = "Week start"; ws.getCell(R.end, 1).value = "Week end"; ws.getCell(R.open, 1).value = "OPENING CASH BALANCE";
      cols.forEach((x, i) => { const L = colL(i + 2);
        ws.getCell(R.week, i + 2).value = x.k < 1 ? `Wk ${x.k} (actual)` : `Wk ${x.k}`; ws.getCell(R.start, i + 2).value = new Date(x.start + "T00:00:00Z"); ws.getCell(R.end, i + 2).value = { formula: `${L}${R.start}+6` };
        ws.getCell(R.start, i + 2).numFmt = ws.getCell(R.end, i + 2).numFmt = "dd-mmm-yy"; });
      ws.getCell(R.week, nC + 2).value = "Later"; ws.getCell(R.week, totalCol).value = "13-Wk Total";
      for (let i = 1; i <= totalCol; i++) { const cell = ws.getCell(R.week, i); cell.font = { bold: true }; cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: YELLOW } }; if (i > 1) cell.alignment = { horizontal: "right" }; }
      const put = (r, i, key, v) => { const cell = ws.getCell(r, i); cell.value = refs ? { formula: refs.map((n) => `'${n}'!${colL(i)}${r}`).join("+") } : v; };
      hd(R.inH, "CASH INFLOWS"); hd(R.outH, "CASH OUTFLOWS");
      const lineRow = (r, label, key) => { ws.getCell(r, 1).value = label;
        cols.forEach((x, i) => put(r, i + 2, key, Math.round(x.v[key] * 100) / 100)); put(r, nC + 2, key, Math.round(res.later[key] * 100) / 100);
        ws.getCell(r, totalCol).value = { formula: `SUM(${colL(firstFut)}${r}:${colL(last)}${r})` }; };
      inL.forEach((l, i) => lineRow(R.in0 + i, l[2], l[1])); lineRow(R.inBank, "Bank inflow not itemized (history)", "bankin");
      outL.forEach((l, i) => lineRow(R.out0 + i, l[2], l[1])); lineRow(R.outBank, "Bank outflow not itemized (history)", "bankout");
      const sumRow = (r, label, from, to) => { ws.getCell(r, 1).value = label; ws.getCell(r, 1).font = { bold: true }; for (let i = 2; i <= totalCol; i++) { if (i === nC + 2) continue; const L = colL(i); ws.getCell(r, i).value = { formula: `SUM(${L}${from}:${L}${to})` }; ws.getCell(r, i).font = { bold: true }; } };
      sumRow(R.inTot, "Total cash inflows", R.in0, R.inBank); sumRow(R.outTot, "Total cash outflows", R.out0, R.outBank);
      ws.getCell(R.net, 1).value = "NET CASH FLOW"; ws.getCell(R.close, 1).value = "CLOSING CASH BALANCE"; ws.getCell(R.buf, 1).value = "Minimum cash buffer"; ws.getCell(R.sur, 1).value = "Surplus / (shortfall) vs buffer"; ws.getCell(R.st, 1).value = "Status";
      cols.forEach((x, i) => { const col = i + 2, L = colL(col), P = colL(col - 1);
        if (refs) ws.getCell(R.open, col).value = x.k >= 2 ? { formula: `${P}${R.close}` } : { formula: refs.map((n) => `'${n}'!${L}${R.open}`).join("+") };
        else ws.getCell(R.open, col).value = x.k >= 2 ? { formula: `${P}${R.close}` } : Math.round(x.open * 100) / 100;
        ws.getCell(R.net, col).value = { formula: `${L}${R.inTot}-${L}${R.outTot}` };
        ws.getCell(R.close, col).value = x.k >= 1 ? { formula: `${L}${R.open}+${L}${R.net}` } : refs ? { formula: refs.map((n) => `'${n}'!${L}${R.close}`).join("+") } : Math.round(x.close * 100) / 100;
        if (x.k >= 1) { ws.getCell(R.buf, col).value = T.mode === "fixed" ? T.amount : { formula: `MAX(0,${L}${R.open})*${T.pct / 100}` }; ws.getCell(R.sur, col).value = { formula: `${L}${R.close}-${L}${R.buf}` }; ws.getCell(R.st, col).value = { formula: `IF(${L}${R.sur}<0,"SHORTFALL","OK")` }; }
        if (x.k < 1) for (let r = 4; r <= R.st; r++) { const cell = ws.getCell(r, col); if (r > R.end) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PAST } }; } });
      [R.net, R.close].forEach((r) => { ws.getCell(r, 1).font = { bold: true }; cols.forEach((x, i) => { ws.getCell(r, i + 2).font = { bold: true }; }); }); ws.getCell(R.open, 1).font = { bold: true };
      for (let r = R.open; r <= R.sur; r++) for (let i = 2; i <= totalCol; i++) if (r !== R.inH && r !== R.outH) ws.getCell(r, i).numFmt = '#,##0;[Red]-#,##0;"-"';
      ws.getCell(R.st, 1).font = { bold: true }; for (let i = 2; i <= totalCol; i++) ws.getCell(R.st, i).alignment = { horizontal: "right" };
      ws.addConditionalFormatting({ ref: `${colL(firstFut)}${R.st}:${colL(last)}${R.st}`, rules: [{ type: "cellIs", operator: "equal", formulae: ['"SHORTFALL"'], style: { font: { bold: true, color: { argb: "FFC0262D" } } } }] });
      const F = colL(firstFut), Z = colL(last), kr = R.key; ws.getCell(kr - 1, 1).value = "KEY FIGURES"; ws.getCell(kr - 1, 1).font = { bold: true };
      const keyRows = [["Opening cash (week 1)", `${F}${R.open}`], ["Lowest closing cash", `MIN(${F}${R.close}:${Z}${R.close})`], ["…in week", `INDEX(${F}${R.week}:${Z}${R.week},MATCH(B${kr + 1},${F}${R.close}:${Z}${R.close},0))`],
        ["Peak funding need to hold buffer", `MAX(0,-MIN(${F}${R.sur}:${Z}${R.sur}))`], ["Weeks below buffer", `COUNTIF(${F}${R.st}:${Z}${R.st},"SHORTFALL")`], ["Closing cash – week 13", `${Z}${R.close}`]];
      keyRows.forEach(([t, f], i) => { ws.getCell(kr + i, 1).value = t; ws.getCell(kr + i, 2).value = { formula: f }; if (i !== 2 && i !== 4) ws.getCell(kr + i, 2).numFmt = '#,##0;[Red]-#,##0'; });
      return ws;
    };
    if (cons) sheet(cons, "All business units", all, units.map((u) => names[u]));
    per.forEach(({ u, r }) => sheet(names[u], h.uname(u), r, null));
    await c.saveFile(`WBG 13-week cash flow ${S.asOf}.xlsx`, await wb.xlsx.writeBuffer(), "Excel saved");
  }

  // A compact 13-week table for the "This week" page (Group Finance only): opening, in, out, closing and status per week.
  function renderCompact() {
    const res = calc(h.scopeUnits()), fut = res.cols.filter((x) => x.k >= 1);
    const row = (label, f, cls) => `<tr class="${cls || ""}"><td>${label}</td>${fut.map((x) => `<td class="num${x.now ? " cf13-now" : ""}">${f(x)}</td>`).join("")}</tr>`;
    return `<div class="panel" style="margin-bottom:14px"><div class="panel-head"><h2>13-week forecast</h2><span class="small muted">Group Finance</span><button class="btn small" type="button" data-cf="view" data-v="t13" style="margin-left:auto">Open the full 13-week</button></div><div class="scroll"><table class="cf-table cf13"><thead><tr><th>Week (Mon to Sun)</th>${fut.map(head).join("")}</tr></thead><tbody>
      ${row("Opening cash", (x) => mny(x.open, false))}${row("Cash in", (x) => mny(x.in, false))}${row("Cash out", (x) => mny(x.out, false))}${row("Closing cash", (x) => mny(x.close, false), "tot")}${row("Status", (x) => (x.status === "SHORTFALL" ? '<span class="pill s-bad">Shortfall</span>' : '<span class="pill s-done">OK</span>'))}</tbody></table></div></div>`;
  }
  async function onAction(el) { if (el.dataset.cf.startsWith("t-imp")) { await I.onAction(el); return; } if (el.dataset.cf === "t-xlsx") await h.run(async () => { await download(); return { ok: true }; }); }
  return { renderThirteen, renderCompact, renderImport: I.renderPanel, onControl, onAction, onFiles: I.onFiles };
}
