// Salaries, pension and income tax: the same amount every month, due in the week of the 1st, and carried to the next week until it is paid.
// The monthly amounts are in cf_plan (one row per unit, kind and first month it applies to; the latest one counts). Finance's 13-week workbook works the same way.
// A month becomes a real payable line when finance adds it (one click, fixed id, so it cannot be added twice). Until then the plan and the forecast show it as an estimate.
import { num, sum, MONTHS } from "./cashcalc.js";
export const REG = [["sal", "Salaries", "Payroll"], ["tax", "Pension and income tax", "Pension and income tax"]];
const nm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const addM = (m, k) => { const [y, q] = m.split("-").map(Number); return new Date(Date.UTC(y, q - 1 + k, 1)).toISOString().slice(0, 7); };
export const mName = (m) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
export const kindOf = (typeCode) => { const n = nm(typeCode); return /^(payroll|salar|wages)/.test(n) ? "sal" : /pension|^inc tax|^income tax/.test(n) ? "tax" : ""; };
// the month a line or entry is for, from its text ("Payroll Nov -26"), as the month it is paid in: one later
function paidMonth(x) { const all = [...nm(x.description).matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (?:20)?(\d\d)\b/g)], l = all[all.length - 1]; return l ? addM(`20${l[2]}-${String(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(l[1]) + 1).padStart(2, "0")}`, 1) : ""; }
export const regKey = (x) => { const k = kindOf(x.typeCode), m = k && paidMonth(x); return m ? k + "|" + m : ""; };
export const isRegId = (id) => String(id || "").startsWith("reg-");
export const regId = (unit, k, m) => `reg-${unit}-${k}-${m}`;
const LABEL = Object.fromEntries(REG.map((r) => [r[1], r[0]])), monthly = (p, k) => LABEL[p.label] === k && !String(p.note || "").startsWith("13w|");   // a single amount of the 13-week file is not a monthly one
export const amountOf = (plan, unit, k, m) => { const r = (plan || []).filter((p) => p.unit === unit && p.kind === "out" && monthly(p, k) && p.month <= m).sort((a, b) => b.month.localeCompare(a.month))[0]; return r ? num(r.amount) : 0; };
// the months up to a day that have no payable line yet, less what was paid for them without one
export function regularDue({ plan, items, log, units, until }) {
  const out = [], have = new Set(items.filter((i) => i.kind === "out" && !i.deletedAt).flatMap((i) => [i.id, i.unit + "|" + regKey(i)]));
  for (const u of units) for (const [k, label, type] of REG) {
    const first = (plan || []).filter((p) => p.unit === u && monthly(p, k)).map((p) => p.month).sort()[0]; if (!first) continue;
    for (let m = first; m + "-01" <= until; m = addM(m, 1)) {
      const full = amountOf(plan, u, k, m), id = regId(u, k, m); if (full < 0.5 || have.has(id) || have.has(`${u}|${k}|${m}`)) continue;
      const paid = sum((log || []).filter((l) => l.unit === u && l.kind === "out" && !l.itemId && l.day.slice(0, 7) === m && kindOf(l.typeCode) === k), (l) => l.amount), left = Math.round((full - paid) * 100) / 100; if (left < 0.5) continue;
      const f = addM(m, -1), d = `${MONTHS[Number(f.slice(5)) - 1]} -${f.slice(2, 4)}`;
      out.push({ id, unit: u, kind: "out", party: label, description: `${k === "sal" ? "Payroll" : label} ${d}`, typeCode: type, amount: left, total: left, currency: "ETB", priority: "High", expected: m + "-01", enteredOn: m + "-01", status: "open", estimate: true, month: m, reg: k });
    }
  }
  return out;
}

// Finance's 13-week workbook has amounts that are in nobody's receivables or payables. They are kept in cf_plan with the note "13w|date|row|when|text" and show in the forecast only.
// when: "only" = until the unit has lines of its own; "also" = next to the unit's own lines. The row "open" is the bank balance of a unit that reports none.
export function fileLines({ plan, items, units }) {
  const own = new Set(items.filter((i) => !i.deletedAt && !isRegId(i.id)).map((i) => i.unit)), out = [];
  for (const p of plan || []) { if (!units.includes(p.unit) || !String(p.note).startsWith("13w|")) continue; const [, date, row, when, ...t] = p.note.split("|"); if (when === "only" && own.has(p.unit)) continue; if (num(p.amount) < 0.5) continue;
    out.push({ id: "13w-" + p.id, unit: p.unit, kind: p.kind, party: t.join("|") || p.label, description: "", typeCode: "", row, amount: num(p.amount), total: num(p.amount), currency: "ETB", priority: "Normal", expected: date, enteredOn: date, status: "open", file: true }); }
  return out;
}

export function createRegular(h) {
  const { S, c, esc } = h, st = { open: false }, next = () => addM(c.todayIso.slice(0, 7), 1);
  const due = (units, until) => regularDue({ plan: S.plan, items: S.itemsAll, log: S.log, units, until });
  const file = (units) => fileLines({ plan: S.plan, items: S.itemsAll, units });
  const button = () => (S.plan ? `<button class="btn small" data-cf="reg-open" aria-expanded="${st.open}">Salaries and pension</button>` : "");
  function panel() {
    if (!st.open || !S.plan) return ""; const us = h.writableUnits(), m = next(), ms = Array.from({ length: 7 }, (_, i) => addM(m, i - 1));
    return `<div class="xl-sel xl-part" style="margin:0 16px 12px;display:block"><b>Salaries and pension, every month</b><div class="small muted" style="margin:4px 0 8px">Due in the week of the 1st, then carried on until paid. A new amount counts from the month you choose; earlier months keep theirs.</div>
      <div class="scroll"><table class="cf-table"><thead><tr><th>Unit</th>${REG.map((r) => `<th class="num">${r[1]}, a month (ETB)</th>`).join("")}</tr></thead><tbody>${us.map((u) => `<tr><td>${esc(h.ushort(u))}</td>${REG.map(([k]) => { const v = amountOf(S.plan, u, k, m); return `<td class="num"><input class="rg-in" type="text" inputmode="decimal" data-unit="${esc(u)}" data-k="${k}" data-was="${v}" value="${v ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : ""}" aria-label="${esc(h.ushort(u))}"></td>`; }).join("")}</tr>`).join("")}</tbody></table></div>
      <div class="xl-pf" style="margin-top:8px"><label>From<select id="rgFrom">${ms.map((x) => `<option value="${x}" ${x === m ? "selected" : ""}>${mName(x)}</option>`).join("")}</select></label><button class="btn small primary" data-cf="reg-save">Save</button><button class="btn small ghost" data-cf="reg-open">Close</button></div></div>`;
  }
  async function save() {
    const from = document.getElementById("rgFrom").value, ch = [...document.querySelectorAll(".rg-in")].map((e) => ({ unit: e.dataset.unit, k: e.dataset.k, was: num(e.dataset.was), v: e.value.trim() ? Number(e.value.replace(/[\s,]/g, "")) : 0 })).filter((x) => x.v !== x.was);
    if (ch.some((x) => !(x.v >= 0))) { c.toast("Write the amounts as numbers"); return; } if (!ch.length) { c.toast("Nothing changed"); return; }
    const ok = await h.run(async () => { for (const x of ch) { const label = REG.find((r) => r[0] === x.k)[1], old = S.plan.find((p) => p.unit === x.unit && p.month === from && p.label === label && monthly(p, x.k)), r = await c.api().saveCfPlan(h.A(), { id: old ? old.id : undefined, unit: x.unit, month: from, kind: "out", section: "operating", label, amount: x.v }); if (r && r.error) return r; } return { ok: true }; }, `${ch.length} amount${ch.length > 1 ? "s" : ""} saved from ${mName(from)}`, true);
    if (ok) { st.open = false; c.render(); }
  }
  // make the months that are due now or next week real payable lines
  async function add(until) {
    const ls = due(h.grid.units(), until); if (!ls.length) return;
    await h.run(async () => { for (const l of ls) { const { estimate, month, reg, ...row } = l; if (S.itemsAll.some((i) => i.id === l.id && i.deletedAt)) { const b = await c.api().restoreCf(h.A(), "cf_items", l.id); if (b && b.error) return b; } const r = await c.api().saveCfItem(h.A(), h.itemRow({ ...h.todayRow("out"), ...row, note: "", enteredOn: c.todayIso, section: "operating" }, "Monthly amount")); if (r && r.error) return r; } return { ok: true }; }, `${ls.length} line${ls.length > 1 ? "s" : ""} added to the payables`);
  }
  async function onAction(el) { const x = el.dataset.cf; if (x === "reg-open") { st.open = !st.open; c.render(); } else if (x === "reg-save") await save(); else if (x === "reg-add") await add(el.dataset.v); }
  return { due, file, button, panel, onAction };
}
