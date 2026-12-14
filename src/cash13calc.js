// 13-week rolling cash flow (pure functions, no screen code).
// Week 1 is the week (Monday to Sunday) that holds the as-of date, so the window moves forward by itself.
// Unpaid or uncollected amounts whose date has passed roll into week 1; weeks before week 1 stay as history (what really moved).
// Everything comes from what finance already keeps: open lines (collections and payables), the daily log, and the bank reports.
import { addDays, weekStart, bankAt, etb, num, sum, impliedDate, isOpenAt, countsIn, typeOf } from "./cashcalc.js";

// The statement rows finance already uses: [kind, key, label].
export const LINES = [
  ["in", "inv", "Invoiced customer collections"], ["in", "maint", "Maintenance & advance collections"], ["in", "lc", "LC-backed sales collections"], ["in", "loanin", "Bank loan drawdowns"],
  ["out", "sal", "Salaries & wages"], ["out", "tax", "Pension & income tax (payroll)"], ["out", "vat", "VAT, withholding & other taxes"], ["out", "cust", "Customs duties & bond guarantee"],
  ["out", "loan", "Bank loan repayments"], ["out", "lcp", "LC & import payments"], ["out", "supp", "Suppliers & local purchases"], ["out", "rent", "Rent (offices, warehouses, factory)"],
  ["out", "veh", "Vehicle rent, fuel & transport"], ["out", "util", "Utilities, insurance & other opex"], ["out", "capex", "Capex, construction & ERP"], ["out", "sav", "Staff savings & other deductions"],
  ["out", "zemen", "Zemen merchandize loan payment"], ["out", "other", "Other payments"],
];
export const LINE_LABEL = Object.fromEntries(LINES.map((l) => [l[1], l[2]]));

// Which statement row a type belongs to. A starting mapping: it works from the type code, then the party, then the type's section.
const OUT_RULES = [[/zemen/i, "zemen"], [/^(salary|allowance)$/i, "sal"], [/pension|inc tax/i, "tax"], [/^(vat|wht|profit)/i, "vat"], [/custom|djibouti/i, "cust"], [/^loan/i, "loan"], [/^lc/i, "lcp"],
  [/^(rental c|fuel|transp)/i, "veh"], [/^rental/i, "rent"], [/^(utility|afri insu|security|social|board fee)/i, "util"], [/^(construction|final factory|erp)/i, "capex"], [/c& sav|saving/i, "sav"], [/^(purchase|hw)$/i, "supp"]];
export function lineOf(kind, typeCode, party, types) {
  const code = String(typeCode || "").trim(), t = typeOf(types, code), sec = t ? t.section : "";
  if (kind === "in") {
    if (/^maint/i.test(code)) return "maint"; if (/^lc/i.test(code)) return "lc";
    return sec === "financing" || /loan/i.test(code) ? "loanin" : "inv";
  }
  for (const [re, k] of OUT_RULES) if (re.test(code)) return k;
  if (/zemen/i.test(party || "") && sec === "financing") return "zemen";
  return sec === "financing" ? "loan" : sec === "investing" ? "capex" : "other";
}

const dayDiff = (a, b) => Math.round((Date.parse(String(a).slice(0, 10) + "T00:00:00Z") - Date.parse(String(b).slice(0, 10) + "T00:00:00Z")) / 864e5);
// week number of a day: 1 = the week of the as-of date, 2 = the next, -1 = the week before.
export const weekNo = (day, w1) => { const w = Math.floor(dayDiff(day, w1) / 7); return w >= 0 ? w + 1 : w; };
export const startOfWeekNo = (k, w1) => addDays(w1, (k > 0 ? k - 1 : k) * 7);
const leftOf = (it, D, logBy) => {
  const lg = logBy.get(it.id) || [], legacy = !lg.length && it.status === "settled" && it.settledOn;
  const to = lg.length ? sum(lg.filter((l) => l.day <= D), (l) => l.amount) : legacy && it.settledOn <= D ? num(it.amount) : 0;
  return it.status === "written_off" && it.settledOn && it.settledOn <= D ? 0 : Math.max(0, num(it.amount) - to);
};

// o: { items, log, bank, types, units, asOf, fx, incl, past, weeks, buffer: { mode: "pct"|"fixed", pct, amount } }
export function thirteen(o) {
  const asOf = o.asOf, units = o.units, fx = o.fx || 0, N = o.weeks || 13, P = o.past == null ? 4 : o.past, w1 = weekStart(asOf), types = o.types || [];
  const buf = o.buffer || { mode: "pct", pct: 10, amount: 0 };
  const cols = []; for (let k = -P; k <= N; k++) if (k !== 0) { const s = startOfWeekNo(k, w1); cols.push({ k, start: s, end: addDays(s, 6), past: k < 0, now: k === 1 }); }
  const at = Object.fromEntries(cols.map((c) => [c.k, c]));
  const keys = [...LINES.map((l) => l[1]), "bankin", "bankout"];
  for (const c of cols) { c.v = Object.fromEntries(keys.map((k) => [k, 0])); c.rolled = Object.fromEntries(keys.map((k) => [k, 0])); c.rolledN = 0; c.moved = { in: 0, out: 0 }; }
  const later = Object.fromEntries(keys.map((k) => [k, 0]));
  const itemById = new Map((o.items || []).map((i) => [i.id, i])), log = (o.log || []).filter((l) => units.includes(l.unit));
  const allLog = new Map(); for (const l of o.log || []) if (l.itemId) (allLog.get(l.itemId) || allLog.set(l.itemId, []).get(l.itemId)).push(l);

  // what really moved (history, and the part of week 1 up to the as-of date)
  const first = cols[0].start, loggedDay = new Map();
  for (const l of log) {
    if (l.day > asOf || l.day < first) continue;
    const c = at[weekNo(l.day, w1)]; if (!c) continue;
    const it = l.itemId ? itemById.get(l.itemId) : null, code = l.typeCode || (it && it.typeCode) || "", v = etb(l, fx);
    // a move between two of our own banks is in the bank's in and out but is neither a collection nor a payment
    const xfer = /^transfer/i.test(code), line = xfer ? "" : lineOf(l.kind, code, l.party || (it && it.party), types);
    if (!xfer) { c.v[line] += v; c.moved[l.kind] += v; } const dk = l.unit + "|" + l.day; const e = loggedDay.get(dk) || { in: 0, out: 0 }; e[l.kind] += v; loggedDay.set(dk, e);
  }
  // days where the bank reports more than was itemized: kept in their own rows so the weeks still tie to the bank
  const bankDay = new Map();
  for (const b of o.bank || []) { if (!units.includes(b.unit) || b.day > asOf || b.day < first) continue; const dk = b.unit + "|" + b.day, e = bankDay.get(dk) || { in: 0, out: 0, day: b.day }; e.in += num(b.inflow); e.out += num(b.outflow); bankDay.set(dk, e); }
  for (const [dk, b] of bankDay) { const c = at[weekNo(b.day, w1)]; if (!c) continue; const l = loggedDay.get(dk) || { in: 0, out: 0 }; c.v.bankin += Math.max(0, b.in - l.in); c.v.bankout += Math.max(0, b.out - l.out); }

  // what is still to come: every open line, by its date; dates already past roll into week 1
  for (const it of o.items || []) {
    if (!units.includes(it.unit) || !isOpenAt(it, asOf) || !countsIn(it, types, o.incl)) continue;
    const left = leftOf(it, asOf, allLog); if (left <= 0.005) continue;
    const v = etb({ ...it, amount: left }, fx); if (!v) continue;
    const date = it.expected ? String(it.expected).slice(0, 10) : impliedDate(it.bucket, it.enteredOn && it.enteredOn > "2000" ? it.enteredOn : asOf), line = lineOf(it.kind, it.typeCode, it.party, types);
    const d = dayDiff(date, w1), k = d < 0 ? 1 : Math.floor(d / 7) + 1;
    if (k > N) { later[line] += v; continue; }
    const c = at[k]; c.v[line] += v; if (d < 0) { c.rolled[line] += v; c.rolledN++; }
  }

  // totals, bank and the running balance
  const hasBank = (day) => units.some((u) => bankAt(o.bank || [], u, day).has), cashAt = (day) => sum(units, (u) => bankAt(o.bank || [], u, day).total);
  let prevClose = null;
  for (const c of cols) {
    c.in = sum(LINES.filter((l) => l[0] === "in"), (l) => c.v[l[1]]) + c.v.bankin; c.out = sum(LINES.filter((l) => l[0] === "out"), (l) => c.v[l[1]]) + c.v.bankout; c.net = c.in - c.out;
    const ob = hasBank(addDays(c.start, -1)) ? cashAt(addDays(c.start, -1)) : null, cb = c.past && hasBank(c.end) ? cashAt(c.end) : null;
    if (c.k === 1) c.open = ob != null ? ob : (hasBank(asOf) ? cashAt(asOf) - (c.moved.in - c.moved.out) : (prevClose != null ? prevClose : 0));
    else if (c.past) c.open = ob != null ? ob : prevClose != null ? prevClose : cb != null ? cb - c.net : 0;
    else c.open = prevClose;
    c.close = cb != null ? cb : c.open + c.net; prevClose = c.close;
    if (c.k >= 1) { c.buffer = buf.mode === "fixed" ? num(buf.amount) : Math.max(0, c.open) * num(buf.pct) / 100; c.surplus = c.close - c.buffer; c.status = c.surplus < 0 ? "SHORTFALL" : "OK"; }
  }
  const fut = cols.filter((c) => c.k >= 1), low = fut.reduce((m, c) => (c.close < m.close ? c : m), fut[0]);
  const key = { opening: fut[0].open, lowest: low.close, lowestWeek: low.k, peakNeed: Math.max(0, -Math.min(...fut.map((c) => c.surplus))), below: fut.filter((c) => c.status === "SHORTFALL").length, closing: fut[fut.length - 1].close,
    rolledIn: sum(LINES.filter((l) => l[0] === "in"), (l) => fut[0].rolled[l[1]]), rolledOut: sum(LINES.filter((l) => l[0] === "out"), (l) => fut[0].rolled[l[1]]), rolledN: fut[0].rolledN };
  return { cols, w1, asOf, later, laterTotal: sum(LINES, (l) => later[l[1]]), key, buffer: buf };
}
