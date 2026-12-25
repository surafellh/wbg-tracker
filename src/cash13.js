// Cash flow: the 13-week forecast. Week 1 is this week and it moves forward by itself; nothing is typed here.
// Opening = the bank now. Every open line falls in the week it is due; what is overdue is in week 1. LC goods, salaries and pension follow their own rules (cashgroups.js, cashregular.js).
// The weeks before are the actuals, from the daily sheets and the bank. The forecast of each week is kept as it stood (cf_forecasts), so plan and actual can be compared later.
// The rows are those of finance's 13-week workbook, and the minimum balance is the one in the Parameters sheet of finance's daily file.
import { num, sum, etb, addDays, weekStart, bankAt, MONTHS } from "./cashcalc.js";
import { weekPlan, remainingOf, r2 } from "./cashlines.js";
import { isOwn, isTotalLoan, lcStage, lcEarly, lcHere, lcPay, needsWeek, dueOf, groupMap, isLost } from "./cashgroups.js";
import { kindOf } from "./cashregular.js";
import { dayFig, isXfer } from "./cashreport.js";

export const FLOOR = 15000000, WEEKS = 13;
export const ROWS = [["in", "inv", "Invoiced customers"], ["in", "maint", "Maintenance and advance collection"], ["in", "stock", "LC sales, in stock or at customs"], ["in", "lc", "LC sales, goods not here yet"], ["in", "own", "Sister companies and related parties"], ["in", "xin", "In the bank, not listed"],
  ["out", "sal", "Salaries and wages"], ["out", "tax", "Pension and income tax"], ["out", "vat", "Other taxes"], ["out", "cust", "Customs"], ["out", "loan", "Bank loans"], ["out", "lcp", "LC and import payments"], ["out", "supp", "Suppliers and purchases"], ["out", "rent", "Rent and lease"], ["out", "veh", "Vehicles, fuel and transport"], ["out", "util", "Utilities, insurance and services"], ["out", "capex", "Capital, design and construction"], ["out", "sav", "Staff savings"], ["out", "other", "Other payments"], ["out", "xout", "From the bank, not listed"]];
const OUT = [[/^allowance/, "sal"], [/tax|^vat|^wht|withh|^profit/, "vat"], [/custom|djibouti/, "cust"], [/loan/, "loan"], [/^lc\b|import obligation/, "lcp"], [/insurance|insu\b|electric|utilit|security|medical|printing|consult|operating|social|board fee|telecom/, "util"],
  [/car rent|rental c\b|vehicle|fuel|transp|oil filter/, "veh"], [/rent|lease/, "rent"], [/construction|factory|^erp|design|capex/, "capex"], [/saving|c sav/, "sav"], [/purchase|supplier|^hw$|maint|hard ware/, "supp"]];
export function rowOf(it) {
  if (it.row) return it.row;
  const n = String(it.typeCode || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (it.kind === "in") return isOwn(it) ? "own" : lcEarly(it) ? "lc" : lcStage(it) || n === "stock" ? "stock" : /maint|advance/.test(n) ? "maint" : "inv";
  if (kindOf(it.typeCode)) return kindOf(it.typeCode); if (/income|pension/i.test(it.description || "") && /tax/.test(n)) return "tax";
  for (const [re, k] of OUT) if (re.test(n)) return k; return /loan/i.test(it.party || "") ? "loan" : "other";
}

// o: { items (with the estimates of salaries), log, week, bank, groups, units, today, own }
export function forecast(o) {
  const w1 = weekStart(o.today), at = groupMap(o.groups), blank = () => Array(WEEKS + 1).fill(0), rows = Object.fromEntries(ROWS.map((r) => [r[1], { v: blank(), lines: [] }])), out = { lost: 0, own: 0, loan: 0 };
  const extra = o.items.filter((i) => i.row === "open"), items = o.items.filter((i) => i.row !== "open" && o.units.includes(i.unit) && (!i.status || i.status === "open")), plan = new Map(weekPlan({ ...o, items }, w1, o.today).map((p) => [p.it.id, p])), off = new Set((o.week || []).filter((w) => w.week === w1 && w.itemId).map((w) => w.itemId));
  for (const it of items) {
    const left = remainingOf(it, o.log); if (left < 0.5) continue;
    if (isTotalLoan(it)) { out.loan += left; continue; }
    if (isOwn(it) && !o.own) { out.own += left; continue; } if (isLost(at, it)) { out.lost += left; continue; }
    const p = plan.get(it.id), v = blank(), due = dueOf(it, o.today), k0 = Math.max(0, Math.floor((Date.parse(weekStart(due)) - Date.parse(w1)) / 6048e5));
    // this week as the weekly plan has it; what the plan leaves for later goes to the week it is due, next week at the earliest
    const now = p ? Math.min(p.left, left) : k0 === 0 && !off.has(it.id) ? left : 0, rest = r2(left - now); v[0] = now; if (rest > 0.5) v[Math.min(Math.max(k0, 1), WEEKS)] += rest;
    const r = rows[rowOf(it)]; v.forEach((x, i) => { r.v[i] += x; }); r.lines.push({ id: it.id, name: it.party || it.description || "", what: it.party ? it.description || "" : "", unit: it.unit, due, v, est: !!it.estimate, file: !!it.file, ask: needsWeek(it, o.today) ? (lcHere(it) ? "here" : "pay") : "" });
  }
  const bank = o.units.map((u) => bankAt(o.bank, u, o.today));
  for (const r of Object.values(rows)) r.lines.sort((a, b) => a.due.localeCompare(b.due) || sum(b.v, (x) => x) - sum(a.v, (x) => x));
  return finish({ w1, rows, open: sum(bank, (b) => b.total) + sum(extra.filter((i) => o.units.includes(i.unit) && !bankAt(o.bank, i.unit, o.today).has), (i) => i.amount), bankDay: bank.reduce((m, b) => (b.day > m ? b.day : m), ""), left: out });
}
// the balances that follow from the rows
export function finish(f) {
  const of = (kind, i) => sum(ROWS.filter((r) => r[0] === kind), (r) => f.rows[r[1]].v[i]), cols = []; let open = f.open;
  for (let i = 0; i < WEEKS; i++) { const c = { k: i + 1, start: addDays(f.w1, 7 * i), end: addDays(f.w1, 7 * i + 6), open, in: of("in", i), out: of("out", i) }; c.net = c.in - c.out; c.close = open + c.net; c.over = c.close - FLOOR; open = c.close; cols.push(c); }
  return { ...f, cols, later: { in: of("in", WEEKS), out: of("out", WEEKS) }, low: cols.reduce((m, c) => (c.close < m.close ? c : m), cols[0]), firstShort: cols.find((c) => c.close < 0) || null };
}
// what is kept of a forecast, and several units' kept forecasts put together again
export const pack = (f) => ({ v: 1, w1: f.w1, open: r2(f.open), bankDay: f.bankDay, left: f.left, rows: Object.fromEntries(Object.entries(f.rows).filter(([, r]) => r.lines.length).map(([k, r]) => [k, { v: r.v.map(r2), lines: r.lines.map((l) => ({ ...l, v: l.v.map(r2) })) }])) });
export function unpack(list) {
  const rows = Object.fromEntries(ROWS.map((r) => [r[1], { v: Array(WEEKS + 1).fill(0), lines: [] }])), left = { lost: 0, own: 0, loan: 0 };
  for (const d of list) { for (const [k, r] of Object.entries(d.rows || {})) if (rows[k]) { r.v.forEach((x, i) => { rows[k].v[i] += num(x); }); rows[k].lines.push(...r.lines); } left.lost += num(d.left && d.left.lost); left.own += num(d.left && d.left.own); left.loan += num(d.left && d.left.loan); }
  return finish({ w1: list[0].w1, rows, open: sum(list, (d) => d.open), bankDay: list.reduce((m, d) => (d.bankDay > m ? d.bankDay : m), ""), left });
}

// One week as it really went: the daily sheets by row, what the bank has beyond them, and the balance at both ends. from = count only after this day.
export function actual(o, ws, from) {
  const by = new Map(o.items.map((i) => [i.id, i])), v = Object.fromEntries(ROWS.map((r) => [r[1], 0])), last = o.units.map((u) => bankAt(o.bank, u, addDays(ws, 6) < o.today ? addDays(ws, 6) : o.today)), first = o.units.map((u) => bankAt(o.bank, u, from || addDays(ws, -1)));
  for (let i = 0; i < 7; i++) {
    const d = addDays(ws, i); if (d > o.today || (from && d <= from)) continue; const f = dayFig(o, d, o.units); v.xin += f.xIn; v.xout += f.xOut;
    for (const l of f.entries) { if (isXfer(l)) continue; const it = l.itemId && by.get(l.itemId), t = it && !kindOf(l.typeCode) ? { ...it, kind: l.kind } : l, k = rowOf(t); v[k === "lc" ? "stock" : k] += etb(l, o.fx); }
  }
  const t = (k) => sum(ROWS.filter((r) => r[0] === k), (r) => v[r[1]]), open = first.some((b) => b.has) ? sum(first, (b) => b.total) : null, close = last.some((b) => b.has) ? sum(last, (b) => b.total) : null, a = { start: ws, end: addDays(ws, 6), v, in: t("in"), out: t("out"), open, close };
  a.net = a.in - a.out; a.gap = open === null || close === null ? 0 : close - open - a.net; return a;
}

const dM = (iso) => { const [, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };
export function createForecast(h, T) {
  const { S, c, esc } = h, mny = h.money, today = () => c.todayIso, tried = new Set();
  const make = (items, units, own) => { const reg = h.regular.due(units, addDays(weekStart(today()), 7 * WEEKS + 27)); return forecast({ items: items.concat(reg, h.regular.file(units)), log: S.log, week: S.week, bank: S.bank, groups: S.groups, units, today: today(), own }); };
  // Keep this week's forecast, once for each unit, when somebody who fills in the cash opens the page. The database takes only the first one of a week.
  function keep() {
    if (S.busy || !["items", "log", "bank", "week", "groups", "plan", "fc", "settings"].every((k) => S.got[k])) return; const w = weekStart(today());
    for (const u of h.writableUnits()) { const k = u + "|" + w; if (tried.has(k) || S.fc.some((x) => x.unit === u && x.week === w) || !(S.items.some((i) => i.unit === u) || S.plan.some((p) => p.unit === u))) continue; tried.add(k); Promise.resolve(c.api().saveCfForecast(h.A(), u, pack(make(S.items, [u], false)))).catch(() => {}); }
  }
  function render(items) {
    keep(); const units = h.scopeUnits(), w0 = weekStart(today()), kept = (S.fc || []).filter((x) => units.includes(x.unit)), weeks = [...new Set(kept.map((x) => x.week))].sort().reverse(), old = T.asof && weeks.includes(T.asof) ? kept.filter((x) => x.week === T.asof) : null;
    const f = old ? unpack(old.map((x) => x.data)) : make(items, units, T.own), C = f.cols, end = C[WEEKS - 1], src = { items: S.itemsAll, log: S.log, bank: S.bank, fx: h.fx(), units, today: today() };
    // actual columns before week 1 (now), or the actual under each figure of an older forecast
    const first = S.bank.filter((b) => units.includes(b.unit)).map((b) => b.day).sort()[0] || w0, H = []; if (!old && T.hist) for (let k = 3; k >= 0; k--) { const w = addDays(w0, -7 * k); if (addDays(w, 6) >= first) H.push(actual(src, w)); }
    const A = old ? C.map((x, i) => (x.start <= w0 ? actual(src, x.start, i === 0 && f.bankDay >= x.start ? f.bankDay : "") : null)) : [];
    const cell = (v, k) => `<td class="n${k || ""}">${v}</td>`, neg = (v) => (v < -0.5 ? " bad" : ""), hist = (g) => H.map((a) => cell(g(a) === null ? "–" : mny(g(a), false), " act")).join(""), und = (i, g) => (A[i] ? `<small>Actual ${g(A[i]) === null ? "–" : h.plain(g(A[i]))}</small>` : "");
    const total = (label, key, k, all) => `<tr class="${k}"><td>${label}</td>${hist((a) => (key === "over" ? (a.close === null ? null : a.close - FLOOR) : a[key]))}${C.map((x, i) => cell(mny(x[key], false) + (key === "over" ? "" : und(i, (a) => a[key])), neg(key === "in" || key === "out" ? 0 : x[key]))).join("")}<td class="n t">${all === undefined ? "" : mny(all, false)}</td><td class="n">${key === "in" || key === "out" ? mny(f.later[key]) : ""}</td></tr>`;
    const note = (l, key) => `Due ${dM(l.due)}${key === "lc" ? ", moves on until at customs or in stock" : ""}${l.est ? ", monthly amount" : ""}${l.file ? ", from finance's 13-week file" : ""}${l.ask ? ` · <span class="rp-warn">${l.ask === "here" ? "week to be set" : "date to be updated"}</span>` : ""}`;
    const part = (kind) => ROWS.filter((r) => r[0] === kind && (f.rows[r[1]].lines.length || H.concat(A.filter(Boolean)).some((a) => a.v[r[1]] > 0.5))).map(([, key, label]) => { const r = f.rows[key], on = T.open === "f13" + key, tot = (v) => sum(v.slice(0, WEEKS), (x) => x), ask = r.lines.filter((l) => l.ask).length;
      return `<tr><td>${r.lines.length ? `<button class="rp-l" type="button" data-cf="top-open" data-d="f13${key}" aria-expanded="${on}" title="Show the lines"><span class="cf-caret">${on ? "▾" : "▸"}</span>${esc(label)}</button>` : esc(label)}${ask ? `<div class="small rp-warn">${ask} ${key === "stock" ? "without a week" : `date${ask > 1 ? "s" : ""} to be updated`}</div>` : ""}</td>${H.map((a) => cell(mny(a.v[key]), " act")).join("")}${C.map((_, i) => cell(mny(r.v[i]) + und(i, (a) => a.v[key]))).join("")}<td class="n t">${mny(tot(r.v))}</td>${cell(mny(r.v[WEEKS]))}</tr>` +
        (on ? r.lines.map((l) => `<tr class="rp-sub"><td>${esc(l.name || "(no name)")}<div class="small muted">${[l.what && esc(l.what), units.length > 1 && esc(h.ushort(l.unit)), note(l, key)].filter(Boolean).join(" · ")}</div></td>${H.map(() => cell("", " act")).join("")}${C.map((_, i) => cell(mny(l.v[i]))).join("")}<td class="n t">${mny(tot(l.v))}</td>${cell(mny(l.v[WEEKS]))}</tr>`).join("") : ""); }).join("");
    const gap = H.some((a) => Math.abs(a.gap) >= 1000) ? `<tr class="gap"><td>Not explained<div class="small muted">The bank moved, no entry says why</div></td>${H.map((a) => cell(mny(a.gap), " act")).join("")}${C.map(() => cell("")).join("")}<td class="n t"></td><td class="n"></td></tr>` : "";
    const stat = (k, v, s, bad) => `<div class="cf-stat"><div class="k">${k}</div><div class="v num${bad ? " neg" : ""}">${v}</div><div class="small muted">${s}</div></div>`, wk = (x) => `Week ${x.k}, ${dM(x.start)} – ${dM(x.end)}`;
    const outs = [f.left.lost > 0.5 && `${mny(f.left.lost, false)} marked Not collectable`, f.left.own > 0.5 && `${mny(f.left.own, false)} from sister companies and related parties`, f.left.loan > 0.5 && `${mny(f.left.loan, false)} total of loans, whose instalments are counted instead`].filter(Boolean).join("; ");
    const ask = Object.values(f.rows).flatMap((r) => r.lines).filter((l) => l.ask), few = units.filter((u) => !S.bank.some((b) => b.unit === u) && Object.values(f.rows).some((r) => r.lines.some((l) => l.unit === u)));
    const made = old && old.map((x) => String(x.madeAt).slice(0, 10)).sort()[0], sel = weeks.length ? `<label class="small">Show <select data-cfc="topasof" aria-label="Which forecast"><option value="">the forecast now</option>${weeks.map((w) => `<option value="${w}" ${w === T.asof ? "selected" : ""}>as it was in the week of ${dM(w)} ${w.slice(0, 4)}</option>`).join("")}</select></label>` : "";
    return `<div class="cf-stats">${stat(old ? "Bank then" : "Bank now", mny(C[0].open, false), f.bankDay ? `Last reported ${dM(f.bankDay)}` : "Not reported yet", C[0].open < 0)}${stat("Lowest balance", mny(f.low.close, false), wk(f.low), f.low.close < 0)}${stat("Money runs out", f.firstShort ? wk(f.firstShort).split(",")[0] : "Not in 13 weeks", f.firstShort ? `${dM(f.firstShort.start)} – ${dM(f.firstShort.end)}` : "", !!f.firstShort)}${stat("Balance after 13 weeks", mny(end.close, false), dM(end.end), end.close < 0)}</div>
      <div class="panel rp-p"><div class="panel-head"><h2>13-week forecast</h2><span class="small muted">Click a row to see its lines. What is not paid moves to the next week by itself.</span></div>
      <div class="pad small">${old ? `<div>This is the forecast as it stood on ${dM(made)}. Under each figure of a week that has started is what really happened${f.bankDay >= f.w1 ? ` (first week: after ${dM(f.bankDay)})` : ""}.</div>` : ""}${ask.length ? `<div class="rp-warn">${ask.length} line${ask.length > 1 ? "s" : ""} need${ask.length > 1 ? "" : "s"} a date from Group Finance (LC goods in stock or at customs, LC payments).</div>` : ""}${few.length ? `<div class="rp-warn">${few.map((u) => esc(h.ushort(u))).join(", ")}: not entered in the app yet, so these are the totals of finance's 13-week file. They make way for the unit's own lines once it enters them.</div>` : ""}${f.rows.sal.lines.length ? "" : `<div class="rp-warn">No salaries are in the forecast. Finance can set them under Enter data, Salaries and pension.</div>`}${outs ? `<div class="muted">Left out: ${outs}.</div>` : ""}
        <div class="f13-opt">${sel}${old ? "" : `<label class="grp-own"><input type="checkbox" data-cfc="tophist" ${T.hist ? "checked" : ""}> Show the actual weeks before</label><label class="grp-own"><input type="checkbox" data-cfc="topown" ${T.own ? "checked" : ""}> Count sister companies and related parties</label>`}</div></div>
      <div class="scroll"><table class="rp f13"><thead><tr><th>ETB</th>${H.map((a) => `<th class="n act">Actual<small>${a.start === w0 ? `${dM(a.start)} – today` : `${dM(a.start)} – ${dM(a.end)}`}</small></th>`).join("")}${C.map((x) => `<th class="n${x.start === w0 ? " now" : ""}">Week ${x.k}<small>${x.k === 1 && !old ? "still to come" : `${dM(x.start)} – ${dM(x.end)}`}</small></th>`).join("")}<th class="n t">13 weeks</th><th class="n">Later</th></tr></thead><tbody>
      ${total("Opening balance", "open", "")}${total("Money in", "in", "in", sum(C, (x) => x.in))}${part("in")}${total("Money out", "out", "out", sum(C, (x) => x.out))}${part("out")}${total("Net", "net", "", sum(C, (x) => x.net))}${gap}${total("Closing balance", "close", "big")}
      ${total(`Above or below the minimum<div class="small muted">Finance's minimum: ${h.plain(FLOOR)}</div>`, "over", "")}</tbody></table></div></div>`;
  }
  return { render, keep };
}
