// Cash flow: the rules for receivable / payable lines, the weekly plan and the trace. Pure functions, no screen code.
// A line keeps `amount` = remaining + everything recorded against it in the daily sheets, and `total` = the amount it started with.
// Units work the way they do in Excel: they type what REMAINS (or remove the line). `amountFor` turns that into the stored amount,
// so a daily entry linked to the line and a balance typed by hand can never subtract the same money twice.
import { num, sum, addDays, weekStart, dateOf } from "./cashcalc.js";

export const r2 = (x) => Math.round(num(x) * 100) / 100;
export const loggedOf = (log, itemId) => sum(log.filter((l) => l.itemId === itemId), (l) => l.amount);
export const remainingOf = (it, log) => (it.status && it.status !== "open" ? 0 : Math.max(0, r2(num(it.amount) - loggedOf(log, it.id))));
export const originalOf = (it) => Math.max(num(it.total), num(it.amount));
export const amountFor = (remaining, logged) => r2(num(remaining) + num(logged));

// The lines of one week. A line belongs to the week of its due date; unpaid lines of earlier weeks roll into the current week.
// A saved plan figure (cf_week_lines) wins over the due date: it can plan part of a line, add a line early, or leave one out (0).
export function weekPlan({ items, log, week }, ws, today) {
  const we = addDays(ws, 6), cur = ws === weekStart(today), out = [], saved = new Map((week || []).filter((w) => w.week === ws && w.itemId).map((w) => [w.itemId, w]));
  const by = new Map(); for (const l of log) if (l.itemId) (by.get(l.itemId) || by.set(l.itemId, []).get(l.itemId)).push(l);
  for (const it of items) {
    const lg = by.get(it.id) || [], before = sum(lg.filter((l) => l.day < ws), (l) => l.amount), paid = r2(sum(lg.filter((l) => l.day >= ws && l.day <= we), (l) => l.amount));
    const wl = saved.get(it.id), open = !it.status || it.status === "open", date = dateOf(it, open ? today : it.enteredOn || today), start = Math.max(0, r2(num(it.amount) - before));
    const inWeek = date >= ws && date <= we, rolled = cur && !inWeek && date < ws && open && start > 0.5;
    if (wl ? !(num(wl.planned) > 0.5 || paid > 0.5) : !(inWeek || rolled || paid > 0.5)) continue;
    const planned = wl ? Math.max(num(wl.planned), 0) || paid : inWeek || rolled ? Math.max(start, paid) : paid;
    if (planned < 0.5 && paid < 0.5) continue;
    const closedBy = !open && (it.settledOn || "0000") <= we, remaining = open ? Math.max(0, r2(num(it.amount) - sum(lg, (l) => l.amount))) : 0;
    let left = Math.max(0, r2(planned - paid)); if (closedBy) left = 0; else if (we >= today) left = Math.min(left, remaining);
    const done = Math.max(paid, r2(planned - left));
    out.push({ it, date, planned, paid, done, byBalance: r2(done - paid), left, remaining, rolled, saved: !!wl });
  }
  return out;
}

// ---------- the trace: what happened to one line, oldest first, with what remained after each step ----------
const money = (v) => num(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
export function trace(hist, kind) {
  const rows = hist.slice().sort((a, b) => String(a.at).localeCompare(String(b.at)) || num(a.id) - num(b.id)), logs = new Map(), out = []; let amount = null, open = true;
  const verb = kind === "in" ? "Collected" : "Paid", left = () => (amount === null ? null : open ? Math.max(0, r2(amount - [...logs.values()].reduce((a, x) => a + x, 0))) : 0);
  for (const h of rows) {
    const o = h.old || {}, n = h.new || {}, say = [], was = left(), src = h.src ? ` (${h.src})` : "";
    if (h.tbl === "cf_log") {
      const live = h.op !== "DELETE" && !n.deleted_at && n.item_id === h.itemId, had = logs.has(h.rowId), r = live ? n : had ? o : n;
      if (live) logs.set(h.rowId, num(n.amount)); else logs.delete(h.rowId);
      const where = `${r.day || ""}${r.bank ? ", " + r.bank : ""}`;
      if (live && !had) say.push(`${verb} ${money(n.amount)} on ${where}`);
      else if (!live && had) say.push(`${verb.toLowerCase() === "paid" ? "Payment" : "Collection"} of ${money(o.amount)} on ${where} taken off this line`);
      else if (live && num(o.amount) !== num(n.amount)) say.push(`Daily entry of ${n.day} changed from ${money(o.amount)} to ${money(n.amount)}`);
      else if (live && o.day !== n.day) say.push(`Daily entry of ${money(n.amount)} moved from ${o.day} to ${n.day}`);
      else if (!live) continue; else say.push(`Details of the daily entry of ${n.day} changed`);
    } else {
      if (h.op === "INSERT") { amount = num(n.amount); open = (n.status || "open") === "open"; say.push(`Line added with ${money(n.amount)}${n.expected ? `, due ${n.expected}` : ""}${src}`); }
      else {
        if (amount === null) { amount = num(o.amount); open = (o.status || "open") === "open"; }
        const before = left(); amount = num(n.amount); const wasOpen = (o.status || "open") === "open"; open = (n.status || "open") === "open"; const now = left();
        if (!o.deleted_at && n.deleted_at) say.push("Removed as a mistake"); else if (o.deleted_at && !n.deleted_at) say.push("Brought back");
        if (wasOpen && !open) say.push(before > 0.005 ? `Removed as ${kind === "in" ? "collected" : "paid"} in full: ${money(before)} taken off${src}` : `Fully ${kind === "in" ? "collected" : "paid"}, line closed`);
        else if (!wasOpen && open) say.push(`Opened again with ${money(now)} left${src}`);
        else if (num(o.amount) !== num(n.amount)) say.push(`${now < before ? "Remaining lowered" : "Remaining raised"} from ${money(before)} to ${money(now)}${src || " (typed in the sheet)"}`);
        const f = [["expected", "Due date"], ["party", "Name"], ["description", "Description"], ["ref", "Reference"], ["type_code", "Category"], ["priority", "Priority"]];
        for (const [k, label] of f) if ((o[k] || "") !== (n[k] || "")) say.push(`${label}: ${o[k] || "empty"} → ${n[k] || "empty"}`);
        if (!say.length) continue;
      }
    }
    const now = left(); out.push({ at: h.at, by: h.by || "", text: say.join("; "), change: now === null || was === null ? (now ?? 0) : r2(now - was), left: now });
  }
  return out;
}

// ---------- receivables / payables read from the units' Excel: compare with what is saved ----------
export const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const key = (r) => [r.party, r.ref, r.description, r.typeCode].map(norm).join("|");
export function compareBalances(rows, items, log, unit, kind) {
  const by = new Map(); for (const l of log) if (l.itemId) by.set(l.itemId, num(by.get(l.itemId)) + num(l.amount));
  const pool = items.filter((i) => i.unit === unit && i.kind === kind && (!i.status || i.status === "open")).map((it) => ({ it, left: Math.max(0, r2(num(it.amount) - num(by.get(it.id)))), k: key(it) }));
  const res = [], todo = rows.map((r) => ({ r, hit: null }));
  const pass = (ok) => { for (const t of todo) { if (t.hit) continue; const c = pool.filter((p) => !p.used && ok(t.r, p)).sort((a, b) => Math.abs(a.left - t.r.amount) - Math.abs(b.left - t.r.amount))[0]; if (c) { t.hit = c; c.used = true; } } };
  const same = (a, b) => Math.abs(a - b) < 0.01, P = (r, p) => norm(r.party) === norm(p.it.party);
  pass((r, p) => key(r) === p.k && same(r.amount, p.left));
  pass((r, p) => key(r) === p.k);
  pass((r, p) => P(r, p) && same(r.amount, p.left));
  pass((r, p) => P(r, p) && ((r.ref && norm(r.ref) === norm(p.it.ref)) || (r.description && norm(r.description) === norm(p.it.description))) && r.amount <= p.left + 0.01);
  for (const { r, hit } of todo) {
    if (!hit) { res.push({ act: "add", r, to: r.amount }); continue; }
    const act = same(r.amount, hit.left) ? (r.expected && r.expected !== String(hit.it.expected || "").slice(0, 10) ? "date" : "same") : r.amount < hit.left ? "lower" : "raise";
    res.push({ act, r, it: hit.it, from: hit.left, to: r.amount });
  }
  for (const p of pool) if (!p.used) res.push({ act: "clear", it: p.it, from: p.left, to: 0 });
  return res;
}

// Find the columns by their headings, so another unit's layout works too.
export function readBalances(grid, toIso) {
  const H = { party: /counterparty|customer|vendor|beneficiary|supplier|payee|creditor|debtor|^name/i, due: /due date|expected.*date|collection date|payment date|^date/i, desc: /description|remark/i, cat: /category|obligation|^type/i, ref: /invoice|\bref\b|reference|lc ref/i, tier: /urgency|tier/i, pri: /priority/i };
  const AMT = [/remaining/i, /balance/i, /gross/i, /payable amount|receivable amount/i, /^amount/i, /amount/i];
  for (let i = 0; i < Math.min(grid.length, 15); i++) {
    const h = grid[i].map((x) => String(x ?? "").replace(/\s+/g, " ").trim()), col = {}, used = new Set(); let amt = -1;
    for (const re of AMT) { amt = h.findIndex((t) => re.test(t) && !/expected cash|%/i.test(t)); if (amt >= 0) break; }
    for (const [k, re] of Object.entries(H)) { col[k] = h.findIndex((t, j) => j !== amt && !used.has(j) && re.test(t)); if (col[k] >= 0) used.add(col[k]); }
    if (amt < 0 || col.party < 0 || h.filter(Boolean).length < 3) continue;
    const g = (r, k) => (col[k] >= 0 ? String(r[col[k]] ?? "").replace(/\s+/g, " ").trim() : ""), rows = [], bad = [];
    for (let j = i + 1; j < grid.length; j++) {
      const r = grid[j], party = g(r, "party"), v = r[amt], a = typeof v === "number" ? v : Number(String(v ?? "").replace(/[\s,]/g, "") || NaN); if (!party || /^(sub ?|grand ?)?total/i.test(party)) continue;
      if (!Number.isFinite(a)) { if (String(v ?? "").trim() || g(r, "desc")) bad.push(`row ${j + 1} (${party}) has no amount`); continue; }
      if (a <= 0.005) continue;   // nothing left: the line counts as removed
      const t = parseInt(g(r, "tier"), 10), p = g(r, "pri");
      rows.push({ party, description: g(r, "desc"), ref: g(r, "ref"), typeCode: g(r, "cat"), amount: r2(a), expected: col.due >= 0 ? toIso(r[col.due]) : "", priority: t === 1 || (!t && /high|urgent|mandatory/i.test(p)) ? "High" : t === 3 || /low/i.test(p) ? "Low" : "Normal", line: j + 1 });
    }
    return { rows, bad };
  }
  return null;
}
