// Cash flow, "This week" as a report: the same sheets the units fill in (Enter data), read only, with the whole week side by side.
//   Summary · Weekly plan · Daily collection · Daily payment · Bank balance · Account receivable · Account payable
// The first part is pure (no screen code) so the sums can be tested; createReport draws them.
import { num, sum, etb, addDays, bankAt, rateOf, MONTHS, DAYN } from "./cashcalc.js";
import { groupMap, noCollect, isLost, inFilter, catBar, catOf, lcHere, needsWeek, LOST } from "./cashgroups.js";
import { remainingOf, originalOf, norm } from "./cashlines.js";
import { payCat } from "./cashrows.js";

export const isXfer = (l) => /^transfer/i.test(l.typeCode || "");   // a move between our own banks: not a collection or a payment
export const weekDays = (ws) => [0, 1, 2, 3, 4, 5, 6].map((k) => addDays(ws, k));

// One day of real cash: the listed entries (own-bank transfers left out) plus what the bank reports beyond them.
export function dayFig({ log, bank, fx }, day, units) {
  const lg = log.filter((l) => units.includes(l.unit) && l.day === day), v = (l) => etb(l, fx), tot = (k, own) => sum(lg.filter((l) => l.kind === k && (own || !isXfer(l))), v); let xIn = 0, xOut = 0, has = false;
  for (const u of units) {
    const rows = bank.filter((b) => b.unit === u && b.day === day), named = rows.filter((b) => b.bank !== "All banks"), use = named.length ? named : rows; if (!use.length) continue; has = true;
    xIn += Math.max(0, sum(use, (b) => b.inflow) - sum(lg.filter((l) => l.unit === u && l.kind === "in"), v)); xOut += Math.max(0, sum(use, (b) => b.outflow) - sum(lg.filter((l) => l.unit === u && l.kind === "out"), v));
  }
  if (xIn < 0.5) xIn = 0; if (xOut < 0.5) xOut = 0;
  return { day, in: tot("in") + xIn, out: tot("out") + xOut, xIn, xOut, has, entries: lg };
}

// The seven days: opening + in - out + not explained = closing, for every day with a bank report and for the week.
// A day without a report has no closing balance; its cash counts in the check of the next day that has one.
export function weekFlow(src, ws, units, today) {
  const at = (d) => units.map((u) => bankAt(src.bank, u, d)), tot = (a) => sum(a, (b) => b.total), days = weekDays(ws);
  const list = days.map((d) => {
    if (d > today) return { day: d, future: true };
    const f = dayFig(src, d, units), now = at(d), was = at(addDays(d, -1)), reported = now.some((b) => b.has && b.day === d); let gap = 0;
    if (reported) units.forEach((u, i) => { if (!now[i].has || now[i].day !== d || !was[i].has) return; let net = 0; for (let q = addDays(was[i].day, 1); q <= d; q = addDays(q, 1)) { const g = dayFig(src, q, [u]); net += g.in - g.out; } gap += now[i].total - was[i].total - net; });
    return { ...f, reported, opening: was.some((b) => b.has) ? tot(was) : null, closing: reported ? tot(now) : null, gap: Math.round(gap * 100) / 100 };
  });
  const past = list.filter((x) => !x.future), rep = past.filter((x) => x.reported), first = at(addDays(ws, -1)), opening = first.some((b) => b.has) ? tot(first) : null, closing = rep.length ? rep[rep.length - 1].closing : opening;
  const tIn = sum(past, (x) => x.in), tOut = sum(past, (x) => x.out);
  return { days: list, in: tIn, out: tOut, opening, closing, gap: opening === null || closing === null ? 0 : Math.round((closing - opening - tIn + tOut) * 100) / 100 };
}

// The part of a day the listed cash does not explain, bank by bank: how the balance moved against what is listed for that bank.
export function gapByBank(src, day, unit) {
  const mine = src.bank.filter((b) => b.unit === unit), now = bankAt(mine, unit, day), was = bankAt(mine, unit, addDays(day, -1)); if (!now.has || now.day !== day || !was.has) return null;
  const last = (d) => { const m = new Map(); for (const b of mine) if (b.day <= d && b.bank !== "All banks" && (!m.has(norm(b.bank)) || m.get(norm(b.bank)).day < b.day)) m.set(norm(b.bank), b); return m; }, A = last(was.day), B = last(day), from = addDays(was.day, 1), rows = new Map(), row = (k, name) => rows.get(k) || rows.set(k, { bank: name, before: 0, after: 0, in: 0, out: 0 }).get(k);
  for (const [k, b] of A) row(k, b.bank).before = num(b.closing); for (const [k, b] of B) row(k, b.bank).after = num(b.closing);
  for (const l of src.log) if (l.unit === unit && l.day >= from && l.day <= day) row(norm(l.bank), l.bank || "No bank written")[l.kind] += etb(l, src.fx);
  let x = 0; for (let q = from; q <= day; q = addDays(q, 1)) { const f = dayFig(src, q, [unit]); for (const b of mine) if (b.day === q) { const r = row(norm(b.bank), b.bank), li = sum(f.entries.filter((l) => l.kind === "in" && norm(l.bank) === norm(b.bank)), (l) => etb(l, src.fx)), lo = sum(f.entries.filter((l) => l.kind === "out" && norm(l.bank) === norm(b.bank)), (l) => etb(l, src.fx)); if (f.xIn) r.in += Math.max(0, num(b.inflow) - li); if (f.xOut) r.out += Math.max(0, num(b.outflow) - lo); } x += f.in - f.out; }
  const list = [...rows.values()].map((r) => ({ ...r, gap: Math.round((r.after - r.before - r.in + r.out) * 100) / 100 })).filter((r) => Math.abs(r.gap) >= 1).sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap)), total = Math.round((now.total - was.total - x) * 100) / 100;
  return { unit, day, prev: was.day, from, rows: list, total, rest: Math.round((total - sum(list, (r) => r.gap)) * 100) / 100 };
}

// Who paid us (or was paid), one row per name with an amount under each day, largest first.
export function byName(src, ws, units, kind, today) {
  const days = weekDays(ws), by = new Map(), blank = () => days.map(() => 0), own = blank(), extra = blank();
  days.forEach((d, i) => {
    if (d > today) return; const f = dayFig(src, d, units); extra[i] = kind === "in" ? f.xIn : f.xOut;
    for (const l of f.entries) { if (l.kind !== kind) continue; const a = etb(l, src.fx); if (isXfer(l)) { own[i] += a; continue; }
      const k = norm(l.party) || "~" + l.id, r = by.get(k) || by.set(k, { name: l.party || "", what: [], days: blank(), total: 0, n: 0 }).get(k); r.days[i] += a; r.total += a; r.n++; if (l.description && !r.what.includes(l.description)) r.what.push(l.description); }
  });
  return { rows: [...by.values()].sort((a, b) => b.total - a.total), own, extra };
}

// The closing balance of every bank for each day. A bank left out of a day's report keeps its last balance, as in the total.
export function byBank(src, ws, units, today) {
  const days = [addDays(ws, -1), ...weekDays(ws)], out = [], rep = days.map((d) => d <= today && src.bank.some((b) => units.includes(b.unit) && b.day === d));
  for (const u of units) {
    const rows = new Map(), mine = src.bank.filter((b) => b.unit === u);
    days.forEach((d, i) => {
      if (d > today) return; const last = new Map(); for (const b of mine) if (b.day <= d && (!last.has(b.bank) || last.get(b.bank).day < b.day)) last.set(b.bank, b);
      const all = last.get("All banks"), named = [...last.values()].filter((b) => b.bank !== "All banks"), top = named.reduce((m, b) => (b.day > m ? b.day : m), "");
      for (const b of all && all.day >= top ? [all] : named) (rows.get(b.bank) || rows.set(b.bank, { unit: u, bank: b.bank, days: days.map(() => null) }).get(b.bank)).days[i] = num(b.closing);
    });
    out.push(...rows.values());
  }
  const lastRep = Math.max(rep.lastIndexOf(true), 0), end = (r) => num(r.days[lastRep]);
  return { rows: out.map((r) => ({ ...r, now: end(r), change: end(r) - num(r.days[0]) })).sort((a, b) => Math.max(b.now, num(b.days[0])) - Math.max(a.now, num(a.days[0]))), rep, lastRep };
}

// What is still open, one row per name: overdue, due in the rest of the week, later.
export function openByName(items, log, kind, fx, dateFor, today, weekEnd) {
  const by = new Map();
  for (const it of items) {
    if (it.kind !== kind || (it.status && it.status !== "open")) continue; const left = remainingOf(it, log) * rateOf(it, fx); if (left < 0.5) continue;
    const k = norm(it.party || it.description) || "~" + it.id, r = by.get(k) || by.set(k, { key: k, name: it.party || it.description || "", lines: [], over: 0, week: 0, later: 0, left: 0 }).get(k), date = dateFor(it), g = date < today ? "over" : date <= weekEnd ? "week" : "later";
    r[g] += left; r.left += left; r.lines.push({ it, date, left, was: originalOf(it) * rateOf(it, fx), g });
  }
  const rows = [...by.values()].sort((a, b) => b.left - a.left); rows.forEach((r) => r.lines.sort((a, b) => a.date.localeCompare(b.date) || b.left - a.left)); return rows;
}

export const REPORTS = [["sum", "Summary"], ["plan", "Weekly plan"], ["col", "Daily collection"], ["pay", "Daily payment"], ["bank", "Bank balance"], ["ar", "Account receivable"], ["ap", "Account payable"], ["f13", "13-week forecast"]];
const dMini = (iso) => { const [, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };
const TOP = 15;

export function createReport(h, T, dateFor) {
  const { S, c, esc } = h, mny = h.money, today = () => c.todayIso, src = () => ({ log: S.log, bank: S.bank, fx: h.fx() });
  const btn = (label, act, d, title) => `<button class="rp-l" type="button" data-cf="${act}" data-d="${esc(d)}" title="${esc(title || "")}">${label}</button>`;
  const cls = (d) => (d === T.day ? " pick" : d === today() ? " now" : d > today() ? " fut" : "");
  const heads = (ws, act) => weekDays(ws).map((d, i) => `<th class="n d${cls(d)}">${act && d <= today() ? btn(`${DAYN[i]}<small>${dMini(d)}</small>`, "top-day", d, "Show this day's entries") : `${DAYN[i]}<small>${dMini(d)}</small>`}</th>`).join("");
  const cells = (ws, vals, fn) => weekDays(ws).map((d, i) => `<td class="n${cls(d)}">${d > today() ? "" : (fn || ((v) => mny(v)))(vals[i], i, d)}</td>`).join("");
  const table = (head, body, extra) => `<div class="scroll"><table class="rp ${extra || ""}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  const panel = (title, hint, body) => `<div class="panel rp-p"><div class="panel-head"><h2>${title}</h2>${hint ? `<span class="small muted">${hint}</span>` : ""}</div>${body}</div>`;
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
  const what = (r) => (r.what.length ? `<div class="small muted" title="${esc(r.what.join("\n"))}">${esc(clip(r.what[0], 60))}${r.what.length > 1 ? ` +${r.what.length - 1} more` : ""}</div>` : "");
  const more = (key, n, cut) => (n > cut ? `<div class="pad"><button class="btn small ghost" data-cf="top-all" data-d="${key}">${T.all[key] ? `Show the ${cut} largest` : `Show all ${n}`}</button></div>` : "");

  // ---------- summary: the week as one statement ----------
  function flow(ws) {
    const u = h.scopeUnits(), w = weekFlow(src(), ws, u, today()), D = w.days, TOPN = 5;
    const row = (label, pick, total, k, link) => `<tr class="${k || ""}"><td>${label}</td>${D.map((x) => `<td class="n${cls(x.day)}">${x.future ? "" : link && x[link] ? btn(mny(pick(x)), "top-drill", `day|${x.day}|${link}`, "Show the entries of this day") : pick(x) === null ? '<span class="muted">–</span>' : mny(pick(x))}</td>`).join("")}<td class="n t">${total === null ? "–" : mny(total)}</td></tr>`;
    const names = (kind) => {
      const b = byName(src(), ws, u, kind, today()), top = b.rows.slice(0, TOPN), rest = b.rows.slice(TOPN), add = weekDays(ws).map((_, i) => sum(rest, (r) => r.days[i])), t = sum(rest, (r) => r.total), x = sum(b.extra, (v) => v), line = (n, days, tot) => `<tr class="rp-sub"><td>${n}</td>${cells(ws, days)}<td class="n t">${mny(tot)}</td></tr>`;
      return top.map((r) => line(r.name ? esc(r.name) : '<span class="rp-warn">No name given</span>', r.days, r.total)).join("") + (rest.length ? line(btn(`${rest.length} others`, "top-tab", kind === "in" ? "col" : "pay", "Open the full list"), add, t) : "") + (x ? line('<span class="rp-warn">In the bank, not listed</span>', b.extra, x) : "");
    };
    const close = `<tr class="big"><td>Bank balance, end of day</td>${D.map((x) => `<td class="n${cls(x.day)}">${x.future ? "" : x.reported ? btn(mny(x.closing, false), "top-drill", "bank|" + x.day, "Show each bank") : `<span class="${x.day === today() ? "muted" : "rp-warn"} small">${x.day === today() ? "Not in yet" : "No report"}</span>`}</td>`).join("")}<td class="n t">${w.closing === null ? "–" : mny(w.closing, false)}</td></tr>`;
    const gap = D.some((x) => !x.future && Math.abs(x.gap) >= 1000) || Math.abs(w.gap) >= 1000 ? `<tr class="gap"><td title="The bank balance moved by this much more than the listed cash explains: a transfer that did not arrive, a day without a file, or an entry that is not listed.">Not explained<div class="small muted">Click an amount for the details</div></td>${D.map((x) => `<td class="n${cls(x.day)}">${x.future ? "" : Math.abs(x.gap) >= 1 ? btn(mny(x.gap), "top-drill", "gap|" + x.day, "See which bank, ask finance, or correct it") : '<span class="muted">–</span>'}</td>`).join("")}<td class="n t">${mny(w.gap)}</td></tr>` : "";
    return panel("Daily cash movement", "Starting balance + cash in − cash out = end balance. Moves between our own banks are left out.", table(`<th>ETB</th>${heads(ws)}<th class="n t">Week</th>`,
      row("Starting balance", (x) => x.opening, w.opening, "") + row("Cash in", (x) => x.in, w.in, "in", "in") + names("in") + row("Cash out", (x) => x.out, w.out, "out", "out") + names("out") + gap + close));
  }

  // ---------- daily collection / daily payment ----------
  function entries(ws, kind) {
    const u = h.scopeUnits(), b = byName(src(), ws, u, kind, today()), key = kind === "in" ? "col" : "pay", rows = T.all[key] ? b.rows : b.rows.slice(0, TOP), rest = b.rows.slice(rows.length), who = kind === "in" ? "Received from" : "Paid to", tot = weekDays(ws).map((_, i) => sum(b.rows, (r) => r.days[i]) + b.extra[i]), all = sum(tot, (v) => v), own = sum(b.own, (v) => v), many = new Set(S.log.filter((l) => u.includes(l.unit) && l.day >= ws && l.day <= addDays(ws, 6)).map((l) => l.unit)).size > 1, ex = sum(b.extra, (v) => v);
    const seg = `<span class="rp-seg">${[["week", "Whole week"], ["day", "Day by day"]].map(([v, l]) => `<button type="button" class="xl-seg${T.view === v ? " on" : ""}" aria-pressed="${T.view === v}" data-cf="top-view" data-d="${v}">${l}</button>`).join("")}</span>`, title = kind === "in" ? "Daily collection" : "Daily payment";
    if (!all && !own) return panel(title, "", `<div class="pad muted">Nothing ${kind === "in" ? "collected" : "paid"} in this week.</div>`);
    if (T.view === "day") {
      const body = weekDays(ws).filter((d) => d <= today()).map((d, i) => {
        const f = dayFig(src(), d, u), l = f.entries.filter((x) => x.kind === kind).sort((x, y) => isXfer(x) - isXfer(y) || etb(y, h.fx()) - etb(x, h.fx())), x = kind === "in" ? f.xIn : f.xOut;
        return `<tr class="day${cls(d)}" id="rp-${d}"><td colspan="3"><b>${DAYN[i]} ${dMini(d)}</b> <span class="small muted">${l.length ? `${l.length} entr${l.length === 1 ? "y" : "ies"}` : `nothing ${kind === "in" ? "collected" : "paid"}`}</span></td><td class="n"><b>${mny(f[kind])}</b></td></tr>` +
          l.map((e) => `<tr class="${isXfer(e) ? "own" : ""}"><td>${e.party ? esc(e.party) : '<span class="rp-warn">No name given</span>'}${many ? `<div class="small muted">${esc(h.ushort(e.unit))}</div>` : ""}</td><td class="w">${esc(e.description || "")}${isXfer(e) ? ' <span class="small muted">(own banks, not counted)</span>' : ""}</td><td>${esc(e.bank || "")}</td><td class="n">${mny(etb(e, h.fx()))}</td></tr>`).join("") + (x ? `<tr><td><span class="rp-warn">In the bank, not listed</span></td><td></td><td></td><td class="n">${mny(x)}</td></tr>` : "");
      }).join("");
      return panel(title, seg, table(`<th>${who}</th><th>What for</th><th>Bank</th><th class="n">Amount, ETB</th>`, body + `<tr class="big"><td colspan="3">Total for the week</td><td class="n">${mny(all, false)}</td></tr>`, "list"));
    }
    const line = (n, days, t, k) => `<tr class="${k || ""}"><td>${n}</td>${cells(ws, days)}<td class="n t">${mny(t)}</td></tr>`;
    const body = `<tr class="big"><td>Total</td>${cells(ws, tot, (v, i, d) => (v ? btn(mny(v), "top-day", d, "Show this day's entries") : mny(v)))}<td class="n t">${mny(all, false)}</td></tr>` + rows.map((r) => line(`${r.name ? `<b>${esc(r.name)}</b>` : '<span class="rp-warn">No name given</span>'}${what(r)}`, r.days, r.total)).join("") +
      (rest.length ? line(`${rest.length} smaller ones`, weekDays(ws).map((_, i) => sum(rest, (r) => r.days[i])), sum(rest, (r) => r.total), "rp-sub") : "") + (ex ? line('<span class="rp-warn">In the bank, not listed</span>', b.extra, ex) : "") + (own ? line("Between our own banks (not counted)", b.own, own, "own") : "");
    return panel(title, seg, table(`<th>${who}</th>${heads(ws, true)}<th class="n t">Week</th>`, body) + more(key, b.rows.length, TOP));
  }

  // ---------- bank balance ----------
  function banks(ws) {
    const u = h.scopeUnits(), b = byBank(src(), ws, u, today()), units = new Set(b.rows.map((r) => r.unit)).size > 1; if (!b.rows.length) return panel("Bank balance", "", '<div class="pad muted">No bank report yet.</div>');
    const cell = (v, i) => (!b.rep[i + 1] ? '<span class="muted">–</span>' : mny(v, false)), diff = (v) => (Math.abs(v) < 0.5 ? '<span class="muted">–</span>' : (v > 0 ? "+" : "") + mny(v)), tot = b.rep.map((_, i) => sum(b.rows, (r) => r.days[i]));
    const shown = T.all.bank ? b.rows : b.rows.slice(0, 10), rest = b.rows.slice(shown.length), none = weekDays(ws).filter((d, i) => d < today() && !b.rep[i + 1]);
    return panel("Bank balance, end of each day", none.length ? `<span class="rp-warn">No bank report: ${none.map((d) => dMini(d)).join(", ")}</span>` : "", table(`<th>Bank</th><th class="n">Before<small>${dMini(addDays(ws, -1))}</small></th>${heads(ws)}<th class="n t">Change<small>in the week</small></th>`,
      `<tr class="big"><td>All banks</td><td class="n">${mny(tot[0], false)}</td>${cells(ws, tot.slice(1), (v, i, d) => (b.rep[i + 1] ? btn(mny(v, false), "top-drill", "bank|" + d, "Show in and out of each bank") : cell(v, i)))}<td class="n t">${diff(tot[b.lastRep] - tot[0])}</td></tr>` +
      shown.map((r) => `<tr><td>${esc(r.bank)}${units ? `<div class="small muted">${esc(h.ushort(r.unit))}</div>` : ""}</td><td class="n">${r.days[0] === null ? '<span class="muted">–</span>' : mny(r.days[0], false)}</td>${cells(ws, r.days.slice(1), cell)}<td class="n t">${diff(r.change)}</td></tr>`).join("") +
      (rest.length ? `<tr class="rp-sub"><td>${rest.length} smaller ones</td><td class="n">${mny(sum(rest, (r) => r.days[0]), false)}</td>${cells(ws, weekDays(ws).map((_, i) => sum(rest, (r) => r.days[i + 1])), cell)}<td class="n t">${diff(sum(rest, (r) => r.change))}</td></tr>` : "")) + more("bank", b.rows.length, 10));
  }

  // ---------- account receivable / payable ----------
  function open(ws, kind, all) {
    const gm = groupMap(S.groups), grouped = kind === "in", flt = grouped ? T.flt : T.fltPay, cat = grouped ? catOf : payCat, items = all.filter((i) => inFilter(gm, flt, i, cat)), left = (i) => remainingOf(i, S.log) * rateOf(i, h.fx()), bar = `<div class="pad">${catBar({ items: all.filter((i) => i.kind === kind && i.status === "open" && left(i) >= 0.5), map: gm, left, st: flt, cat, views: grouped, act: "top-grp", attr: "d", show: h.plain, esc })}</div>`;
    const key = kind === "in" ? "ar" : "ap", end = addDays(today(), 6 - ((new Date(today() + "T00:00:00Z").getUTCDay() + 6) % 7)), rows = openByName(items, S.log, kind, h.fx(), dateFor, today(), end).sort((a, b) => (grouped ? noCollect(gm, a.lines[0].it) - noCollect(gm, b.lines[0].it) : 0)), shown = T.all[key] || (grouped && ["no", "all"].includes(T.flt.view)) || flt.cats.length ? rows : rows.slice(0, TOP), t = (k) => sum(rows, (r) => r[k]), rest = rows.slice(shown.length), n = sum(rows, (r) => r.lines.length);
    const four = (r) => ["over", "week", "later"].map((k) => `<td class="n${k === "over" && r[k] ? " bad" : ""}">${mny(r[k])}</td>`).join("") + `<td class="n t">${mny(r.left)}</td>`, isOpen = (r) => T.open === key + r.key;
    const body = `<tr class="big"><td>Total</td><td class="n">${n}</td>${four({ over: t("over"), week: t("week"), later: t("later"), left: t("left") })}</tr>` + shown.map((r) => `<tr><td>${btn(`<span class="cf-caret">${isOpen(r) ? "▾" : "▸"}</span><b>${esc(clip(r.name || "(no name)", 60))}</b>`, "top-open", key + r.key, "Show the lines")}</td><td class="n">${r.lines.length}</td>${four(r)}</tr>` +
      (isOpen(r) ? r.lines.map((l) => `<tr class="rp-sub"><td>${esc(clip([l.it.description, l.it.ref].filter(Boolean).join(" · ") || "(no description)", 90))}<div class="small muted">${grouped || l.it.typeCode ? esc([grouped ? catOf(l.it) : l.it.typeCode, isLost(gm, l.it) && LOST].filter(Boolean).join(" · ")) + " · " : ""}${needsWeek(l.it, today()) ? `<span class="rp-warn">${lcHere(l.it) ? "Week to be set" : "Date to be updated"}</span> · ` : ""}Due ${dMini(l.date)}${l.date.slice(0, 4) !== today().slice(0, 4) ? " " + l.date.slice(0, 4) : ""}${l.was - l.left > 0.5 ? ` · started at ${esc(h.plain(l.was))}, ${esc(h.plain(l.was - l.left))} ${kind === "in" ? "collected" : "paid"}` : ""}</div></td><td class="n"><button class="rp-l" type="button" data-cf="trace" data-id="${esc(l.it.id)}" data-t="item">History</button></td>${["over", "week", "later"].map((g) => `<td class="n">${g === l.g ? mny(l.left) : ""}</td>`).join("")}<td class="n t">${mny(l.left)}</td></tr>`).join("") : "")).join("") +
      (rest.length ? `<tr class="rp-sub"><td>${rest.length} smaller ones</td><td class="n">${sum(rest, (r) => r.lines.length)}</td>${four({ over: sum(rest, (r) => r.over), week: sum(rest, (r) => r.week), later: sum(rest, (r) => r.later), left: sum(rest, (r) => r.left) })}</tr>` : "");
    return panel(kind === "in" ? "Account receivable" : "Account payable", `What remains to be ${kind === "in" ? "collected" : "paid"} as of today, ${dMini(today())}. Click a name to see its lines.`, bar + (rows.length ? table(`<th>${kind === "in" ? "Customer" : "Supplier"}</th><th class="n">Lines</th><th class="n">Overdue</th><th class="n">Due by Sunday</th><th class="n">Later</th><th class="n t">Remaining</th>`, body, "open") + more(key, rows.length, TOP) : `<div class="pad muted">${grouped || flt.cats.length ? "No lines here." : "Nothing is open."}</div>`));
  }

  const tabs = () => `<div class="xl-tabs top rp-tabs" role="tablist">${REPORTS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${T.tab === k}" class="xl-tab${T.tab === k ? " on" : ""}" data-cf="top-tab" data-d="${k}">${l}</button>`).join("")}</div>`;
  return { tabs, flow, entries, banks, open };
}
