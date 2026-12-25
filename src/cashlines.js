// Cash flow: the rules for receivable / payable lines, the weekly plan and the trace. Pure functions, no screen code.
// A line keeps `amount` = remaining + everything recorded against it in the daily sheets, and `total` = the amount it started with.
// Units work the way they do in Excel: they type what REMAINS (or remove the line). `amountFor` turns that into the stored amount,
// so a daily entry linked to the line and a balance typed by hand can never subtract the same money twice.
import { num, sum, addDays, weekStart } from "./cashcalc.js";
import { isOwn, isTotalLoan, held, dueOf, stageAhead, weekSet, lcStage } from "./cashgroups.js";
import { regKey, isRegId } from "./cashregular.js";

export const r2 = (x) => Math.round(num(x) * 100) / 100;
export const loggedOf = (log, itemId) => sum(log.filter((l) => l.itemId === itemId), (l) => l.amount);
export const remainingOf = (it, log) => (it.status && it.status !== "open" ? 0 : Math.max(0, r2(num(it.amount) - loggedOf(log, it.id))));
export const originalOf = (it) => Math.max(num(it.total), num(it.amount));
export const amountFor = (remaining, logged) => r2(num(remaining) + num(logged));

// The order people gave the lines by moving them up and down. Lines nobody moved come after those, by priority and due date.
const PRANK = { High: 0, Normal: 1, Low: 2 };
export const byOrder = (order) => { const m = order instanceof Map ? order : new Map((order || []).map((o) => [o.itemId, o.pos])), pos = (x) => m.get(x.it.id) ?? 1e9; return (a, b) => pos(a) - pos(b) || (PRANK[a.it.priority] ?? 1) - (PRANK[b.it.priority] ?? 1) || a.date.localeCompare(b.date) || b.planned - a.planned; };

// The lines of one week. A line belongs to the week of its due date; unpaid lines of earlier weeks roll into the current week.
// A saved plan figure (cf_week_lines) wins over the due date: it can plan part of a line, add a line early, or leave one out (0).
// Sister companies and related parties are never in it. Receivables marked Not collectable (group A) and LC goods that have not arrived, or have no week yet, are not expected: only what was really received shows.
// A finished week keeps the plan it was saved with.
export function weekPlan({ items, log, week, groups }, ws, today) {
  const lost = new Set((groups || []).filter((g) => g.grp === "A").map((g) => g.itemId));
  const we = addDays(ws, 6), cur = ws === weekStart(today), out = [], saved = new Map((week || []).filter((w) => w.week === ws && w.itemId).map((w) => [w.itemId, w]));
  const by = new Map(); for (const l of log) if (l.itemId) (by.get(l.itemId) || by.set(l.itemId, []).get(l.itemId)).push(l);
  for (const it of items) {
    if (isOwn(it) || isTotalLoan(it)) continue;
    const lg = by.get(it.id) || [], before = sum(lg.filter((l) => l.day < ws), (l) => l.amount), paid = r2(sum(lg.filter((l) => l.day >= ws && l.day <= we), (l) => l.amount));
    const wl = saved.get(it.id), open = !it.status || it.status === "open", date = dueOf(it, open ? today : it.enteredOn || today), start = Math.max(0, r2(num(it.amount) - before));
    const inWeek = date >= ws && date <= we, rolled = cur && !inWeek && date < ws && open && start > 0.5;
    if (wl ? !(num(wl.planned) > 0.5 || paid > 0.5) : !(inWeek || rolled || paid > 0.5)) continue;
    const skip = (lost.has(it.id) || held(it, today)) && !(wl && we < today); if (skip && paid < 0.5) continue;
    const planned = skip ? paid : wl ? Math.max(num(wl.planned), 0) || paid : inWeek || rolled ? Math.max(start, paid) : paid;
    if (planned < 0.5 && paid < 0.5) continue;
    const closedBy = !open && (it.settledOn || "0000") <= we, remaining = open ? Math.max(0, r2(num(it.amount) - sum(lg, (l) => l.amount))) : 0;
    let left = Math.max(0, r2(planned - paid)); if (closedBy) left = 0; else if (we >= today) left = Math.min(left, remaining);
    const done = Math.max(paid, r2(planned - left));
    out.push({ it, date, planned, paid, done, byBalance: r2(done - paid), left, remaining, rolled, saved: !!wl, skip });
  }
  return out;
}

// ---------- which daily entry explains what was taken off a line ----------
// Units lower the balance in the accounts pages and list the payment in the daily sheet, without saying the two are the same. The amounts say it:
// equal, or equal after the tax the payer keeps back, or several entries that add up. `taken` = original - amount = what came off without a daily entry.
export const MATCHED = "Matched with the daily sheet", ACCEPTED = "Taken off without a daily entry (accepted)";
export const takenOf = (it) => r2(originalOf(it) - num(it.amount));
const RATES = [[1, "same amount"], [1 - 0.03 / 1.15, "less 3% withholding tax"], [0.97, "less 3% withholding tax"], [1 - 0.075 / 1.15, "less half of the VAT"], [1 - 0.105 / 1.15, "less half of the VAT and 3% withholding tax"]];
const SAME = { payroll: "salary", salaries: "salary", rental: "rent" }, SKIP = new Set("the and for from to of on in by plc pc trading month payment pay bank purchase service request 2026 2027 nov dec oct sep addis ababa".split(" "));
const wordsOf = (...x) => new Set(norm(x.join(" ")).split(" ").map((w) => SAME[w] || w).filter((w) => w.length > 2 && !SKIP.has(w) && !/^\d+$/.test(w)));
const shared = (it, l) => { const a = wordsOf(it.party, it.description, it.typeCode); let n = 0; for (const w of wordsOf(l.party, l.party ? l.description : "")) if (a.has(w) || [...a].some((v) => v.length > 5 && w.length > 5 && lev(v, w) <= 1)) n++; return n; };
const dayGap = (a, b) => (Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5;
export function withheld(it, log) { const t = takenOf(it), l = loggedOf(log, it.id); return t > 1 && l > 1 ? (RATES.slice(1).find(([r]) => Math.abs((l + t) * r - l) <= 1) || [])[1] || "" : ""; }
export function matchTaken(items, log, unit) {
  const lines = items.filter((i) => i.unit === unit && takenOf(i) > 1 && !String(i.note || "").includes(ACCEPTED) && !withheld(i, log)), free = log.filter((l) => l.unit === unit && !l.itemId && !/^transfer/i.test(l.typeCode || "")), used = new Set(), done = new Map();
  const near = (it, l) => l.kind === it.kind && !used.has(l.id) && l.day >= addDays(it.enteredOn || l.day, -7) && (it.status === "open" || !it.settledOn || (dayGap(l.day, it.settledOn) <= 21 && dayGap(it.settledOn, l.day) <= 7));
  const take = (it, logs, why) => { logs.forEach((l) => used.add(l.id)); done.set(it.id, { it, logs, why, taken: takenOf(it), sure: true }); };
  // one entry, the amount fits to the birr. With no word in common it counts only when the entry has no name at all and nothing else fits
  for (const strict of [true, false]) for (const it of lines) {
    if (done.has(it.id)) continue; const t = takenOf(it);
    for (const [r, why] of RATES) { const c = free.filter((l) => near(it, l) && Math.abs(num(l.amount) - t * r) <= Math.min(1, t * 0.0005)).map((l) => ({ l, n: shared(it, l) })).sort((a, b) => b.n - a.n); if (!c.length) continue;
      if (strict ? c[0].n > 0 : t >= 1000 && c.length === 1 && !c[0].l.party && lines.filter((q) => q !== it && !done.has(q.id) && Math.abs(takenOf(q) - t) < 1).length === 0) { take(it, [c[0].l], why); break; } }
  }
  // several entries that share a word with the line and add up to it
  for (const it of lines) {
    if (done.has(it.id)) continue; const t = takenOf(it), tol = Math.max(1, t * 0.0001), c = free.filter((l) => near(it, l) && num(l.amount) <= t + tol && shared(it, l) > 0).sort((a, b) => num(b.amount) - num(a.amount)).slice(0, 14); let best = null;
    const go = (i, left, pick) => { if (pick.length > 1 && Math.abs(left) <= tol && (!best || Math.abs(left) < Math.abs(best.left) - 0.005)) best = { left, pick: [...pick] }; if (i >= c.length || pick.length >= 8 || left < -tol) return; go(i + 1, r2(left - num(c[i].amount)), [...pick, c[i]]); go(i + 1, left, pick); };
    go(0, t, []); if (best) take(it, best.pick, `${best.pick.length} entries that add up`);
  }
  return lines.map((it) => done.get(it.id) || { it, taken: takenOf(it), sure: false, logs: free.filter((l) => near(it, l) && !used.has(l.id)).map((l) => ({ l, n: shared(it, l), d: Math.abs(num(l.amount) - takenOf(it)) / takenOf(it) })).filter((x) => x.n > 0 || x.d < 0.15).sort((a, b) => b.n - a.n || a.d - b.d).slice(0, 8).map((x) => x.l) });
}

// ---------- the trace: what happened to one line, oldest first, with what remained after each step ----------
const money = (v) => num(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
export function trace(hist, kind) {
  const rows = hist.slice().sort((a, b) => String(a.at).localeCompare(String(b.at)) || num(a.id) - num(b.id)), logs = new Map(), out = []; let amount = null, open = true, pend = 0;
  const verb = kind === "in" ? "Collected" : "Paid", left = () => (amount === null ? null : open ? Math.max(0, r2(amount - pend - [...logs.values()].reduce((a, x) => a + x, 0))) : 0);
  for (const h of rows) {
    const o = h.old || {}, n = h.new || {}, say = [], was = left(), src = h.src ? ` (${h.src})` : "";
    if (h.tbl === "cf_log") {
      const live = h.op !== "DELETE" && !n.deleted_at && n.item_id === h.itemId, had = logs.has(h.rowId), r = live ? n : had ? o : n;
      if (live) logs.set(h.rowId, num(n.amount)); else logs.delete(h.rowId);
      const where = `${r.day || ""}${r.bank ? ", " + r.bank : ""}`;
      if (live && !had && pend > 0.005) { pend = Math.max(0, r2(pend - num(n.amount))); say.push(`${verb} ${money(n.amount)} on ${where}: matched with what was taken off`); }
      else if (live && !had) say.push(`${verb} ${money(n.amount)} on ${where}`);
      else if (!live && had) say.push(`${verb.toLowerCase() === "paid" ? "Payment" : "Collection"} of ${money(o.amount)} on ${where} taken off this line`);
      else if (live && num(o.amount) !== num(n.amount)) say.push(`Daily entry of ${n.day} changed from ${money(o.amount)} to ${money(n.amount)}`);
      else if (live && o.day !== n.day) say.push(`Daily entry of ${money(n.amount)} moved from ${o.day} to ${n.day}`);
      else if (!live) continue; else say.push(`Details of the daily entry of ${n.day} changed`);
    } else {
      if (h.op === "INSERT") { amount = num(n.amount); open = (n.status || "open") === "open"; say.push(`Line added with ${money(n.amount)}${n.expected ? `, due ${n.expected}` : ""}${src}`); }
      else {
        if (amount === null) { amount = num(o.amount); open = (o.status || "open") === "open"; }
        // matching a daily entry with money already taken off changes nothing in what remains: the entry itself tells the story
        if (h.src === MATCHED) { pend = r2(pend + num(n.amount) - num(amount)); amount = num(n.amount); continue; }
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
const lev = (a, b) => { let p = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[b.length]; };
const alike = (x, y) => { const a = norm(x), b = norm(y); return !!a && (a === b || (Math.min(a.length, b.length) >= 6 && lev(a, b) <= 2)); };
// a due date moved further in the app stays when the unit's Excel still has the old one
export const laterDate = (file, saved) => { const s = String(saved || "").slice(0, 10); return file && file > s ? file : s; };
const key = (r) => [r.party, r.ref, r.description, r.typeCode].map(norm).join("|");
export function compareBalances(rows, items, log, unit, kind) {
  const by = new Map(); for (const l of log) if (l.itemId) by.set(l.itemId, num(by.get(l.itemId)) + num(l.amount));
  const pool = items.filter((i) => i.unit === unit && i.kind === kind && (!i.status || i.status === "open")).map((it) => ({ it, left: Math.max(0, r2(num(it.amount) - num(by.get(it.id)))), k: key(it) }));
  const res = [], todo = rows.map((r) => ({ r, hit: null }));
  const pass = (ok) => { for (const t of todo) { if (t.hit) continue; const c = pool.filter((p) => !p.used && ok(t.r, p)).sort((a, b) => Math.abs(a.left - t.r.amount) - Math.abs(b.left - t.r.amount))[0]; if (c) { t.hit = c; c.used = true; } } };
  const same = (a, b) => Math.abs(a - b) < 0.01, P = (r, p) => norm(r.party) === norm(p.it.party);
  pass((r, p) => !!regKey(r) && regKey(r) === regKey(p.it));   // the payroll of the same month
  pass((r, p) => key(r) === p.k && same(r.amount, p.left));
  pass((r, p) => key(r) === p.k);
  pass((r, p) => P(r, p) && same(r.amount, p.left));
  pass((r, p) => P(r, p) && ((r.ref && norm(r.ref) === norm(p.it.ref)) || (r.description && norm(r.description) === norm(p.it.description))) && r.amount <= p.left + 0.01);
  // a name with a typo and the same amount (Fasica / Fasika)
  pass((r, p) => same(r.amount, p.left) && alike(r.party, p.it.party));
  // the same line described in other words, when it is the only one left of that name and category ("Tax of Agust-Oct 26" became "Tax of Oct 26")
  const grp = (party, cat) => norm(party) + "|" + norm(cat), count = (list) => list.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
  const cR = count(todo.filter((t) => !t.hit).map((t) => grp(t.r.party, t.r.typeCode))), cP = count(pool.filter((p) => !p.used).map((p) => grp(p.it.party, p.it.typeCode)));
  pass((r, p) => { const k = grp(r.party, r.typeCode); if (k !== grp(p.it.party, p.it.typeCode) || cR.get(k) !== 1 || cP.get(k) !== 1) return false; const a = new Set(norm(r.description).split(" ").filter((w) => w.length > 1)), b = norm(p.it.description).split(" ").filter((w) => w.length > 1), n = b.filter((w) => a.has(w)).length; return n >= 2 || (n > 0 && n * 2 >= Math.min(a.size, b.length)); });
  const text = (r, it) => ["party", "description", "ref", "typeCode"].some((k) => r[k] && norm(r[k]) !== norm(it[k]));
  for (const { r: r0, hit } of todo) {
    const f = { ...r0, kind }, ahead = hit && stageAhead(hit.it, f), mine = hit && hit.it.typeCode && !(lcStage(hit.it) && lcStage(f) && !ahead);   // the category in the app stays; only an LC line moves on to the stage in the Excel
    const r = hit ? { ...r0, typeCode: mine ? hit.it.typeCode : r0.typeCode, expected: isTotalLoan(hit.it) || ahead || weekSet(hit.it) ? "" : r0.expected } : r0;   // a week that finance set in the app stays
    if (!hit) { res.push({ act: "add", r, to: r.amount }); continue; }
    const act = same(r.amount, hit.left) ? (laterDate(r.expected, hit.it.expected) !== String(hit.it.expected || "").slice(0, 10) || text(r, hit.it) ? "date" : "same") : r.amount < hit.left ? "lower" : "raise";
    res.push({ act, r, it: hit.it, from: hit.left, to: r.amount });
  }
  for (const p of pool) if (!p.used && !isRegId(p.it.id)) res.push({ act: "clear", it: p.it, from: p.left, to: 0 });
  return res;
}

// A line deleted in the app as not correct stays away when the unit's Excel still lists it with the same amount. Returns the rows to keep and the ones left out.
export function leaveDeleted(res, items, unit, kind) {
  const gone = items.filter((i) => i.deletedAt && i.unit === unit && i.kind === kind), out = [], keep = [];
  for (const x of res) { const n = x.act === "add" ? gone.findIndex((i) => key(i) === key(x.r) && (Math.abs(num(i.amount) - x.to) < 0.01 || Math.abs(originalOf(i) - x.to) < 0.01)) : -1; if (n < 0) keep.push(x); else { gone.splice(n, 1); out.push(x); } }
  return { rows: keep, out };
}

// Find the columns by their headings, so another unit's layout works too.
export function readBalances(grid, toIso) {
  const H = { party: /counterparty|customer|vendor|beneficiary|supplier|payee|creditor|debtor|^name/i, due: /due date|expected.*date|collection date|payment date|^date/i, desc: /description|remark/i, cat: /category|obligation|^type/i, ref: /invoice|\bref\b|reference|lc ref/i, tier: /urgency|tier/i, pri: /priority/i, real: /realization/i, net: /expected cash/i };
  const AMT = [/remaining/i, /balance/i, /gross/i, /payable amount|receivable amount/i, /^amount/i, /amount/i];
  for (let i = 0; i < Math.min(grid.length, 15); i++) {
    const h = grid[i].map((x) => String(x ?? "").replace(/\s+/g, " ").trim()), col = {}, used = new Set(); let amt = -1;
    for (const re of AMT) { amt = h.findIndex((t) => re.test(t) && !/expected cash|%/i.test(t)); if (amt >= 0) break; }
    for (const [k, re] of Object.entries(H)) { col[k] = h.findIndex((t, j) => j !== amt && !used.has(j) && re.test(t)); if (col[k] >= 0) used.add(col[k]); }
    if (amt < 0 || col.party < 0 || h.filter(Boolean).length < 3) continue;
    const g = (r, k) => (col[k] >= 0 ? String(r[col[k]] ?? "").replace(/\s+/g, " ").trim() : ""), rows = [], bad = [];
    for (let j = i + 1; j < grid.length; j++) {
      const r = grid[j], party = g(r, "party"), v = r[amt]; let a = typeof v === "number" ? v : Number(String(v ?? "").replace(/[\s,]/g, "") || NaN); if (!party || /^(sub ?|grand ?)?total/i.test(party)) continue;
      if (!Number.isFinite(a)) { if (String(v ?? "").trim() || g(r, "desc")) bad.push(`row ${j + 1} (${party}) has no amount`); continue; }
      if (a <= 0.005) continue;   // nothing left: the line counts as removed
      // some units leave the gross amount and take what was collected off in "Expected cash in" (= gross x realization - collected)
      if (col.net >= 0 && typeof r[col.net] === "number") { const rate = col.real >= 0 && typeof r[col.real] === "number" ? r[col.real] : 1, off = r2(a * rate - r[col.net]); if (off > 0.5) { a = r2(a - off); if (a <= 0.005) continue; } }
      const t = parseInt(g(r, "tier"), 10), p = g(r, "pri");
      rows.push({ party, description: g(r, "desc"), ref: g(r, "ref"), typeCode: /^\d{4}-\d{2}-\d{2}|^\d+(\.\d+)?$/.test(g(r, "cat")) ? "" : g(r, "cat"),   // a date or number typed by mistake is not a category
         amount: r2(a), expected: col.due >= 0 ? toIso(r[col.due]) : "", priority: t === 1 || (!t && /high|urgent|mandatory/i.test(p)) ? "High" : t === 3 || /low/i.test(p) ? "Low" : "Normal", line: j + 1 });
    }
    return { rows, bad };
  }
  return null;
}
