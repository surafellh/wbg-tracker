// Cash flow: the 13-week forecast. Week 1 is this week and it moves forward by itself; nothing is typed here.
// Opening = the bank now. Every open line falls in the week it is due; what is overdue is in week 1, LC goods that have not arrived are two months ahead.
// The rows are those of finance's 13-week workbook, and the minimum balance is the one in the Parameters sheet of finance's daily file.
import { num, sum, addDays, weekStart, bankAt, MONTHS } from "./cashcalc.js";
import { weekPlan, remainingOf, r2 } from "./cashlines.js";
import { isOwn, lcStage, lcEarly, dueOf, groupMap, isLost } from "./cashgroups.js";

export const FLOOR = 15000000, WEEKS = 13;
export const ROWS = [["in", "inv", "Invoiced customers"], ["in", "maint", "Maintenance and advance collection"], ["in", "stock", "LC sales, in stock or at customs"], ["in", "lc", "LC sales, goods not here yet"], ["in", "own", "Sister companies and related parties"],
  ["out", "sal", "Salaries and wages"], ["out", "tax", "Taxes and pension"], ["out", "cust", "Customs"], ["out", "loan", "Bank loans"], ["out", "lcp", "LC and import payments"], ["out", "supp", "Suppliers and purchases"], ["out", "rent", "Rent and lease"], ["out", "veh", "Vehicles, fuel and transport"], ["out", "util", "Utilities, insurance and services"], ["out", "capex", "Capital, design and construction"], ["out", "sav", "Staff savings"], ["out", "other", "Other payments"]];
const OUT = [[/^(salary|allowance|payroll)/, "sal"], [/tax|pension|^vat|^wht|withh|^profit/, "tax"], [/custom|djibouti/, "cust"], [/loan/, "loan"], [/^lc\b|import obligation/, "lcp"], [/insurance|insu\b|electric|utilit|security|medical|printing|consult|operating|social|board fee|telecom/, "util"],
  [/car rent|rental c\b|vehicle|fuel|transp|oil filter/, "veh"], [/rent|lease/, "rent"], [/construction|factory|^erp|design|capex/, "capex"], [/saving|c sav/, "sav"], [/purchase|supplier|^hw$|maint/, "supp"]];
export function rowOf(it) {
  const n = String(it.typeCode || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (it.kind === "in") return isOwn(it) ? "own" : lcEarly(it) ? "lc" : lcStage(it) || n === "stock" ? "stock" : /maint|advance/.test(n) ? "maint" : "inv";
  for (const [re, k] of OUT) if (re.test(n)) return k; return /loan/i.test(it.party || "") ? "loan" : "other";
}

// o: { items, log, week, bank, groups, units, today, own }
export function forecast(o) {
  const w1 = weekStart(o.today), at = groupMap(o.groups), blank = () => Array(WEEKS + 1).fill(0), rows = Object.fromEntries(ROWS.map((r) => [r[1], { v: blank(), lines: [] }])), out = { lost: [], own: [] };
  const items = o.items.filter((i) => o.units.includes(i.unit) && (!i.status || i.status === "open")), plan = new Map(weekPlan(o, w1, o.today).map((p) => [p.it.id, p])), off = new Set((o.week || []).filter((w) => w.week === w1 && w.itemId).map((w) => w.itemId));
  for (const it of items) {
    const left = remainingOf(it, o.log); if (left < 0.5) continue;
    if (isOwn(it) && !o.own) { out.own.push(left); continue; } if (isLost(at, it)) { out.lost.push(left); continue; }
    const p = plan.get(it.id), v = blank(), due = dueOf(it, o.today), k0 = Math.max(0, Math.floor((Date.parse(weekStart(due)) - Date.parse(w1)) / 6048e5));
    // this week as the weekly plan has it; what the plan leaves for later goes to the week it is due, next week at the earliest
    const now = p ? Math.min(p.left, left) : k0 === 0 && !off.has(it.id) ? left : 0, rest = r2(left - now); v[0] = now; if (rest > 0.5) v[Math.min(Math.max(k0, 1), WEEKS)] += rest;
    const r = rows[rowOf(it)]; v.forEach((x, i) => { r.v[i] += x; }); r.lines.push({ it, due, v, left });
  }
  const of = (kind, i) => sum(ROWS.filter((r) => r[0] === kind), (r) => rows[r[1]].v[i]), bank = o.units.map((u) => bankAt(o.bank, u, o.today)), cols = []; let open = sum(bank, (b) => b.total);
  for (let i = 0; i < WEEKS; i++) { const c = { k: i + 1, start: addDays(w1, 7 * i), end: addDays(w1, 7 * i + 6), open, in: of("in", i), out: of("out", i) }; c.net = c.in - c.out; c.close = open + c.net; c.over = c.close - FLOOR; open = c.close; cols.push(c); }
  for (const r of Object.values(rows)) r.lines.sort((a, b) => a.due.localeCompare(b.due) || b.left - a.left);
  return { cols, rows, later: { in: of("in", WEEKS), out: of("out", WEEKS) }, left: { lost: sum(out.lost, (x) => x), own: sum(out.own, (x) => x) }, bankDay: bank.reduce((m, b) => (b.day > m ? b.day : m), ""), low: cols.reduce((m, c) => (c.close < m.close ? c : m), cols[0]), firstShort: cols.find((c) => c.close < 0) || null };
}

const dM = (iso) => { const [, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };
export function createForecast(h, T) {
  const { S, c, esc } = h, mny = h.money;
  return function render(items) {
    const units = h.scopeUnits(), f = forecast({ items, log: S.log, week: S.week, bank: S.bank, groups: S.groups, units, today: c.todayIso, own: T.own }), C = f.cols, end = C[WEEKS - 1];
    const cell = (v, k) => `<td class="n${k || ""}">${v}</td>`, neg = (v) => (v < -0.5 ? " bad" : ""), total = (label, key, k, all) => `<tr class="${k}"><td>${label}</td>${C.map((x) => cell(mny(x[key], false), neg(key === "in" || key === "out" ? 0 : x[key]))).join("")}<td class="n t">${all === undefined ? "" : mny(all, false)}</td><td class="n">${key === "in" || key === "out" ? mny(f.later[key]) : ""}</td></tr>`;
    const part = (kind) => ROWS.filter((r) => r[0] === kind && f.rows[r[1]].lines.length).map(([, key, label]) => { const r = f.rows[key], on = T.open === "f13" + key, tot = (v) => sum(v.slice(0, WEEKS), (x) => x);
      return `<tr><td><button class="rp-l" type="button" data-cf="top-open" data-d="f13${key}" aria-expanded="${on}" title="Show the lines"><span class="cf-caret">${on ? "▾" : "▸"}</span>${esc(label)}</button></td>${C.map((_, i) => cell(mny(r.v[i]))).join("")}<td class="n t">${mny(tot(r.v))}</td>${cell(mny(r.v[WEEKS]))}</tr>` +
        (on ? r.lines.map((l) => `<tr class="rp-sub"><td>${esc(l.it.party || l.it.description || "(no name)")}<div class="small muted">Due ${dM(l.due)}${key === "lc" ? ", moves on until at customs or in stock" : ""}</div></td>${C.map((_, i) => cell(mny(l.v[i]))).join("")}<td class="n t">${mny(tot(l.v))}</td>${cell(mny(l.v[WEEKS]))}</tr>`).join("") : ""); }).join("");
    const stat = (k, v, s, bad) => `<div class="cf-stat"><div class="k">${k}</div><div class="v num${bad ? " neg" : ""}">${v}</div><div class="small muted">${s}</div></div>`, wk = (x) => `Week ${x.k}, ${dM(x.start)} – ${dM(x.end)}`;
    const outs = [f.left.lost > 0.5 && `${mny(f.left.lost, false)} marked Not collectable`, f.left.own > 0.5 && `${mny(f.left.own, false)} from sister companies and related parties`].filter(Boolean).join(" and ");
    return `<div class="cf-stats">${stat("Bank now", mny(C[0].open, false), f.bankDay ? `Last reported ${dM(f.bankDay)}` : "Not reported yet", C[0].open < 0)}${stat("Lowest balance", mny(f.low.close, false), wk(f.low), f.low.close < 0)}${stat("Money runs out", f.firstShort ? wk(f.firstShort).split(",")[0] : "Not in 13 weeks", f.firstShort ? `${dM(f.firstShort.start)} – ${dM(f.firstShort.end)}` : "", !!f.firstShort)}${stat("Balance after 13 weeks", mny(end.close, false), dM(end.end), end.close < 0)}</div>
      <div class="panel rp-p"><div class="panel-head"><h2>13-week forecast</h2><span class="small muted">Only what is entered as receivable or payable. Click a row to see its lines.</span></div>
      <div class="pad small">${f.rows.sal.lines.length ? "" : `<div class="rp-warn">No salaries are entered as payables, so the real balance will be lower than shown.</div>`}${outs ? `<div class="muted">Left out: ${outs}.</div>` : ""}<label class="grp-own"><input type="checkbox" data-cfc="topown" ${T.own ? "checked" : ""}> Count sister companies and related parties</label></div>
      <div class="scroll"><table class="rp f13"><thead><tr><th>ETB</th>${C.map((x) => `<th class="n${x.k === 1 ? " now" : ""}">Week ${x.k}<small>${dM(x.start)} – ${dM(x.end)}</small></th>`).join("")}<th class="n t">13 weeks</th><th class="n">Later</th></tr></thead><tbody>
      ${total("Opening balance", "open", "")}${total("Money in", "in", "in", sum(C, (x) => x.in))}${part("in")}${total("Money out", "out", "out", sum(C, (x) => x.out))}${part("out")}${total("Net", "net", "", sum(C, (x) => x.net))}${total("Closing balance", "close", "big")}
      ${total(`Above or below the minimum<div class="small muted">Finance's minimum: ${h.plain(FLOOR)}</div>`, "over", "")}</tbody></table></div></div>`;
  };
}
