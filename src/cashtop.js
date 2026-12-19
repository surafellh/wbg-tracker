// Cash flow, "This week": the one page for top management.
// 1. the week's plan, most urgent first (overdue, due today, then by day), with what was paid so far;
// 2. plan against actual, week by week;
// 3. daily cash movement;   (Group Finance also gets the 13-week forecast under it)
// 4. daily bank balance, with a check that opening + in - out = closing.
// Nothing is typed here. It reads the lines, the daily log and the bank reports finance already keeps, and every figure opens the entries behind it.
import { num, sum, etb, addDays, weekStart, bankAt, dateOf, isOpenAt, countsIn, MONTHS, DAYN } from "./cashcalc.js";

const dMini = (iso) => { if (!iso) return ""; const [, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };
const dFull = (iso) => { if (!iso) return ""; const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const PRI = { High: 0, Normal: 1, Low: 2 };
const isXfer = (l) => /^transfer/i.test(l.typeCode || "");   // a move between our own banks: not a collection or a payment

export function createTop(h) {
  const { S, c, esc } = h, mny = h.money;
  const T = (S.top = { ws: "", drill: null, all: { in: false, out: false } });
  const today = () => c.todayIso;
  const wk = () => T.ws || weekStart(today());
  const curWeek = () => weekStart(today());

  // ---------- figures ----------
  const items = () => S.items.filter((it) => h.scopeUnits().includes(it.unit) && countsIn(it, h.typesEff(), false));
  const logOf = (it) => S.log.filter((l) => l.itemId === it.id);
  const dateFor = (it) => dateOf(it, it.status && it.status !== "open" ? it.enteredOn || today() : today());

  // The lines of one week. A line is in the week of its date; in the current week the unpaid lines of earlier weeks roll in. Paid = what the log shows for it that week.
  function planLines(ws) {
    const we = addDays(ws, 6), cur = ws === curWeek(), out = [];
    for (const it of items()) {
      const lg = logOf(it), before = sum(lg.filter((l) => l.day < ws), (l) => etb(l, h.fx())), paid = sum(lg.filter((l) => l.day >= ws && l.day <= we), (l) => etb(l, h.fx()));
      const date = dateFor(it), amount = etb(it, h.fx()), planned = Math.max(0, amount - before);
      const inWeek = date >= ws && date <= we, rolled = cur && date < ws && isOpenAt(it, today()) && it.status === "open" && planned > 0.5;
      if (!(inWeek || rolled || paid > 0)) continue;
      if (planned < 0.5 && paid < 0.5) continue;
      const left = Math.max(0, planned - paid), td = today(), days = Math.round((Date.parse(td + "T00:00:00Z") - Date.parse(date + "T00:00:00Z")) / 864e5);
      const urg = left < 0.5 ? { rank: 3, cls: "u3", text: "Done" } : date < td ? { rank: 0, cls: "u0", text: `Overdue ${days} day${days === 1 ? "" : "s"}` } : date === td ? { rank: 1, cls: "u1", text: "Due today" } : { rank: 2, cls: "u2", text: "Due " + DAYN[(new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7] };
      out.push({ it, date, planned: Math.max(planned, paid), paid, left, rolled: rolled && !inWeek, urg });
    }
    return out.sort((a, b) => (a.urg.rank - b.urg.rank) || a.date.localeCompare(b.date) || ((PRI[a.it.priority] ?? 1) - (PRI[b.it.priority] ?? 1)) || b.planned - a.planned);
  }

  // One day of real cash: itemized entries (own-bank transfers left out) plus what the bank reports beyond them.
  function dayFig(day) {
    const units = h.scopeUnits(), lg = S.log.filter((l) => units.includes(l.unit) && l.day === day), moved = lg.filter((l) => !isXfer(l));
    let bIn = 0, bOut = 0, has = false;
    for (const u of units) { const rows = S.bank.filter((b) => b.unit === u && b.day === day), named = rows.filter((b) => b.bank !== "All banks"), use = named.length ? named : rows; if (use.length) has = true; bIn += sum(use, (b) => b.inflow); bOut += sum(use, (b) => b.outflow); }
    const allIn = sum(lg.filter((l) => l.kind === "in"), (l) => etb(l, h.fx())), allOut = sum(lg.filter((l) => l.kind === "out"), (l) => etb(l, h.fx()));
    const xIn = Math.max(0, bIn - allIn), xOut = Math.max(0, bOut - allOut);
    const lIn = sum(moved.filter((l) => l.kind === "in"), (l) => etb(l, h.fx())), lOut = sum(moved.filter((l) => l.kind === "out"), (l) => etb(l, h.fx()));
    return { day, in: lIn + xIn, out: lOut + xOut, xIn, xOut, has, entries: lg };
  }
  const weekFig = (ws) => { const d = [0, 1, 2, 3, 4, 5, 6].map((k) => addDays(ws, k)).filter((x) => x <= today()).map(dayFig); return { in: sum(d, (x) => x.in), out: sum(d, (x) => x.out), days: d }; };

  // The bank at the close of a day, all banks of the units in scope, with the day's own check.
  function bankDay(day) {
    const units = h.scopeUnits(), at = units.map((u) => bankAt(S.bank, u, day)), has = at.some((b) => b.has), exact = at.filter((b) => b.has && b.day === day);
    const closing = sum(at, (b) => b.total), reported = exact.length > 0, opening = sum(exact, (b) => b.opening), inn = sum(exact, (b) => b.inflow), out = sum(exact, (b) => b.outflow);
    const diff = reported ? Math.round((opening + inn - out - sum(exact, (b) => b.total)) * 100) / 100 : 0;
    return { day, has, reported, closing, opening, in: inn, out, diff, banks: reported ? S.bank.filter((b) => units.includes(b.unit) && b.day === day) : [] };
  }

  // ---------- screen ----------
  const chip = (r) => `<span class="cf13-chip ${r.urg.cls}">${esc(r.urg.text)}</span>`;
  const link = (label, d, title) => `<button class="lnk" type="button" data-cf="top-drill" data-d="${esc(d)}" title="${esc(title || "Show the entries behind this figure")}">${label}</button>`;
  const stat = (k, v, sub) => `<div class="cf-stat"><div class="k">${esc(k)}</div><div class="v num">${v}</div>${sub ? `<div class="small muted">${sub}</div>` : ""}</div>`;

  function planBlock(ws, rows) {
    const part = (kind, title) => {
      const rs = rows.filter((r) => r.it.kind === kind), pl = sum(rs, (r) => r.planned), pd = sum(rs, (r) => r.paid), lf = sum(rs, (r) => r.left), open = T.all[kind], shown = open ? rs : rs.slice(0, 10);
      const body = shown.map((r) => `<tr><td>${chip(r)}</td><td><b>${esc(r.it.party || r.it.description || "(no name)")}</b><div class="small muted">${esc(r.it.description && r.it.party ? r.it.description : "")}${r.rolled ? " · from an earlier week" : ""}</div></td><td class="small">${esc(r.it.priority || "")}</td><td class="small">${esc(dMini(r.date))}</td><td class="num">${mny(r.planned)}</td><td class="num">${mny(r.paid)}</td><td class="num"><b>${mny(r.left)}</b></td><td class="small">${link(esc(r.it.code || "line"), "item|" + r.it.id, "Open this line: who entered it and every payment against it")}</td></tr>`).join("");
      return `<div class="panel" style="margin-bottom:14px"><div class="panel-head"><h2>${title}</h2><span class="small muted">${rs.length} line${rs.length === 1 ? "" : "s"} · overdue first, then by day</span></div>
        <div class="cf-stats">${stat("Planned", mny(pl, false))}${stat(kind === "in" ? "Collected" : "Paid", mny(pd, false))}${stat(kind === "in" ? "Still to collect" : "Still to pay", mny(lf, false))}</div>
        ${rs.length ? `<div class="scroll"><table class="cf-table"><thead><tr><th>Urgency</th><th>Who</th><th>Priority</th><th>Due</th><th class="num">Planned</th><th class="num">${kind === "in" ? "Collected" : "Paid"}</th><th class="num">Left</th><th>Trace</th></tr></thead><tbody>${body}</tbody></table></div>${rs.length > 10 ? `<div class="small" style="padding:6px 12px"><button class="lnk" type="button" data-cf="top-all" data-d="${kind}">${open ? "Show fewer" : `Show all ${rs.length}`}</button></div>` : ""}` : `<div class="empty" style="padding:16px"><b>Nothing planned</b></div>`}</div>`;
    };
    return part("out", "Payments planned this week") + part("in", "Collections planned this week");
  }

  function vsBlock() {
    const cw = curWeek(), list = [-5, -4, -3, -2, -1, 0, 1, 2].map((k) => addDays(cw, k * 7)), maxV = Math.max(1, ...list.flatMap((w) => { const p = planLines(w), a = weekFig(w); return [sum(p.filter((r) => r.it.kind === "out"), (r) => r.planned), a.out, sum(p.filter((r) => r.it.kind === "in"), (r) => r.planned), a.in]; }));
    const bar = (v, cls) => `<span class="cf-bar ${cls}" style="width:${Math.max(1, Math.round((v / maxV) * 100))}%"></span>`;
    const rows = list.map((w) => {
      const p = planLines(w), pIn = sum(p.filter((r) => r.it.kind === "in"), (r) => r.planned), pOut = sum(p.filter((r) => r.it.kind === "out"), (r) => r.planned), a = weekFig(w), fut = w > cw, on = w === wk();
      return `<tr${on ? ' class="on"' : ""}><td><button class="lnk" type="button" data-cf="top-week" data-d="${w}">${esc(dMini(w))} – ${esc(dMini(addDays(w, 6)))}</button>${w === cw ? ' <span class="small muted">this week</span>' : ""}</td>
        <td class="num">${mny(pOut)}</td><td class="num">${fut ? '<span class="muted">–</span>' : mny(a.out)}</td><td class="num">${mny(pIn)}</td><td class="num">${fut ? '<span class="muted">–</span>' : mny(a.in)}</td>
        <td style="min-width:120px">${bar(pOut, "plan")}<br>${fut ? "" : bar(a.out, "act")}</td></tr>`;
    }).join("");
    return `<div class="panel" style="margin-bottom:14px"><div class="panel-head"><h2>Plan against actual</h2><span class="small muted">Click a week to open it. Light bar: planned payments. Dark bar: paid.</span></div><div class="scroll"><table class="cf-table"><thead><tr><th>Week (Mon to Sun)</th><th class="num">Payments planned</th><th class="num">Paid</th><th class="num">Collections planned</th><th class="num">Collected</th><th>Payments</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }

  function dailyBlock(ws) {
    const days = [0, 1, 2, 3, 4, 5, 6].map((k) => addDays(ws, k)), figs = days.map((d) => (d <= today() ? dayFig(d) : null)), bks = days.map((d) => (d <= today() ? bankDay(d) : null));
    const mv = days.map((d, i) => { const f = figs[i]; return `<tr><td><b>${DAYN[i]}</b> <span class="small muted">${esc(dMini(d))}</span></td>${f ? `<td class="num">${f.in || f.entries.length ? link(mny(f.in), "day|" + d + "|in") : mny(0)}</td><td class="num">${f.out || f.entries.length ? link(mny(f.out), "day|" + d + "|out") : mny(0)}</td><td class="num">${mny(f.in - f.out, false)}</td>` : '<td class="num muted">–</td><td class="num muted">–</td><td class="num muted">–</td>'}</tr>`; }).join("");
    const tIn = sum(figs.filter(Boolean), (f) => f.in), tOut = sum(figs.filter(Boolean), (f) => f.out);
    const bk = days.map((d, i) => { const b = bks[i]; if (!b) return `<tr><td><b>${DAYN[i]}</b> <span class="small muted">${esc(dMini(d))}</span></td><td class="num muted">–</td><td class="num muted">–</td><td></td></tr>`;
      const state = !b.reported ? `<span class="pill s-bad" title="No bank report for this day. The balance shown is the last one reported.">No report</span>` : Math.abs(b.diff) > 1 ? `<span class="pill s-bad" title="Opening + in − out is not the closing balance">Off by ${esc(Math.round(Math.abs(b.diff)).toLocaleString("en-US"))}</span>` : `<span class="pill s-done">Adds up</span>`;
      return `<tr><td><b>${DAYN[i]}</b> <span class="small muted">${esc(dMini(d))}</span></td><td class="num">${b.has ? link(mny(b.closing, false), "bank|" + d, "Show each bank for this day") : '<span class="muted">–</span>'}</td><td class="num">${b.reported ? mny(b.opening, false) : '<span class="muted">–</span>'}</td><td>${state}</td></tr>`; }).join("");
    return `<div class="grid2 even" style="margin-bottom:14px"><div class="panel"><div class="panel-head"><h2>Daily cash movement</h2><span class="small muted">Own-bank transfers left out</span></div><div class="scroll"><table class="cf-table"><thead><tr><th>Day</th><th class="num">In</th><th class="num">Out</th><th class="num">Net</th></tr></thead><tbody>${mv}<tr class="tot"><td><b>Week</b></td><td class="num"><b>${mny(tIn, false)}</b></td><td class="num"><b>${mny(tOut, false)}</b></td><td class="num"><b>${mny(tIn - tOut, false)}</b></td></tr></tbody></table></div></div>
      <div class="panel"><div class="panel-head"><h2>Daily bank balance</h2><span class="small muted">All banks, end of day</span></div><div class="scroll"><table class="cf-table"><thead><tr><th>Day</th><th class="num">Closing</th><th class="num">Opening</th><th>Check</th></tr></thead><tbody>${bk}</tbody></table></div>${trend()}</div></div>`;
  }

  // closing balance of the last 30 days, drawn as a plain line
  function trend() {
    const end = today() < addDays(wk(), 6) ? today() : addDays(wk(), 6), pts = []; for (let k = 29; k >= 0; k--) { const d = addDays(end, -k), b = bankDay(d); if (b.has) pts.push({ d, v: b.closing }); }
    if (pts.length < 2) return "";
    const W = 420, H = 110, L = 6, R = 6, T0 = 10, B0 = 18, lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v)), span = hi - lo || 1;
    const x = (i) => L + (i * (W - L - R)) / (pts.length - 1), y = (v) => T0 + (H - T0 - B0) * (1 - (v - lo) / span);
    const poly = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
    return `<div class="pad"><svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Closing bank balance, last 30 days"><polyline points="${poly}" fill="none" stroke="var(--viz-s1,#2a6)" stroke-width="2"/><text x="${L}" y="${H - 4}" class="axis">${esc(dMini(pts[0].d))}</text><text x="${W - R}" y="${H - 4}" text-anchor="end" class="axis">${esc(dMini(pts[pts.length - 1].d))}</text><text x="${L}" y="${T0 - 1}" class="axis">${esc(h.plain(hi))}</text></svg><div class="small muted">Closing balance, last 30 days (low ${esc(h.plain(lo))}, high ${esc(h.plain(hi))})</div></div>`;
  }

  // the entries behind a figure
  function drillBlock() {
    const d = T.drill; if (!d) return "";
    const [k, a, b] = d.split("|"), close = `<button class="lnk" type="button" data-cf="top-close" style="margin-left:auto">Close</button>`, who = (x) => `${esc(x.createdBy || "")}${x.createdAt ? " · " + esc(String(x.createdAt).slice(0, 10)) : ""}`;
    const entryRows = (arr) => arr.map((l) => `<tr><td class="small">${esc(dMini(l.day))}</td><td><b>${esc(l.party || l.description || "(no name)")}</b><div class="small muted">${esc(l.party && l.description ? l.description : "")}</div></td><td class="small">${esc(l.bank || "")}</td><td class="small">${esc(l.itemCode || "not linked")}${isXfer(l) ? " · transfer" : ""}</td><td class="num">${mny(etb(l, h.fx()))}</td><td class="small">${who(l)}</td><td class="small">${esc(l.note || "")}</td></tr>`).join("");
    const head = `<thead><tr><th>Day</th><th>Who</th><th>Bank</th><th>Line</th><th class="num">Amount</th><th>Entered by</th><th>Source</th></tr></thead>`;
    if (k === "day") {
      const f = dayFig(a), arr = f.entries.filter((l) => l.kind === b).sort((x, y) => y.amount - x.amount), x = b === "in" ? f.xIn : f.xOut;
      return `<div class="panel cf-drill" style="margin-bottom:14px"><div class="panel-head"><h2>${b === "in" ? "Cash in" : "Cash out"}, ${esc(dFull(a))}</h2><span class="small muted">${arr.length} entr${arr.length === 1 ? "y" : "ies"}</span>${close}</div>${x > 0.5 ? `<div class="cf-note">The bank reports <b>${esc(h.plain(x))}</b> more than the entries below. Finance has not listed who it was; it is counted in the day's total.</div>` : ""}<div class="scroll"><table class="cf-table">${head}<tbody>${entryRows(arr) || '<tr><td colspan="7" class="muted" style="padding:14px">No entries.</td></tr>'}</tbody></table></div></div>`;
    }
    if (k === "item") {
      const it = S.items.find((q) => q.id === a); if (!it) return "";
      const lg = logOf(it).sort((x, y) => x.day.localeCompare(y.day));
      return `<div class="panel cf-drill" style="margin-bottom:14px"><div class="panel-head"><h2>${esc(it.code || "Line")} · ${esc(it.party || it.description || "")}</h2><span class="small muted">${it.kind === "in" ? "Collection" : "Payment"} · ${esc(it.priority || "Normal")} priority</span>${close}</div>
        <div class="cf-note">Planned <b>${esc(h.plain(etb(it, h.fx())))}</b> · due ${esc(dFull(dateFor(it)))} · ${esc(it.status || "open")}${it.settledOn ? " on " + esc(dFull(it.settledOn)) : ""}<br>Entered ${who(it) || "–"}${it.ref ? " · ref " + esc(it.ref) : ""}${it.note ? " · " + esc(it.note) : ""}</div>
        <div class="scroll"><table class="cf-table">${head}<tbody>${entryRows(lg) || '<tr><td colspan="7" class="muted" style="padding:14px">Nothing paid or collected against this line yet.</td></tr>'}</tbody></table></div></div>`;
    }
    if (k === "bank") {
      const bd = bankDay(a);
      return `<div class="panel cf-drill" style="margin-bottom:14px"><div class="panel-head"><h2>Bank balances, ${esc(dFull(a))}</h2>${close}</div><div class="scroll"><table class="cf-table"><thead><tr><th>Unit</th><th>Bank</th><th class="num">Opening</th><th class="num">In</th><th class="num">Out</th><th class="num">Closing</th><th>Entered by</th></tr></thead><tbody>${bd.banks.map((r) => `<tr><td class="small">${esc(h.ushort(r.unit))}</td><td>${esc(r.bank)}</td><td class="num">${mny(r.opening, false)}</td><td class="num">${mny(r.inflow, false)}</td><td class="num">${mny(r.outflow, false)}</td><td class="num"><b>${mny(r.closing, false)}</b></td><td class="small">${esc(r.updatedBy || "")}${r.note ? " · " + esc(r.note) : ""}</td></tr>`).join("") || '<tr><td colspan="7" class="muted" style="padding:14px">No bank report this day.</td></tr>'}</tbody></table></div></div>`;
    }
    return "";
  }

  function renderTop() {
    const ws = wk(), we = addDays(ws, 6), rows = planLines(ws), fig = weekFig(ws), b = bankDay(ws <= today() && today() <= we ? today() : we > today() ? today() : we), outs = rows.filter((r) => r.it.kind === "out"), ins = rows.filter((r) => r.it.kind === "in");
    const nav = `<div class="cf-daybar"><span class="cf-lab">Week</span><button class="btn small" data-cf="top-shift" data-d="-1" aria-label="Previous week">‹</button><b style="margin:0 8px">${esc(dFull(ws))} – ${esc(dFull(we))}</b><button class="btn small" data-cf="top-shift" data-d="1" aria-label="Next week">›</button>${ws !== curWeek() ? '<button class="btn small" data-cf="top-week" data-d="">This week</button>' : ""}<span class="small muted" style="margin-left:10px">Monday to Sunday${h.scopeUnits().length > 1 ? " · all business units" : ""}</span></div>`;
    const head = `<div class="cf-stats">${stat("Bank balance", mny(b.closing, false), esc(dMini(b.day)) + (b.reported ? "" : " · last report"))}${stat("Payments still to make", mny(sum(outs, (r) => r.left), false), `${outs.filter((r) => r.left > 0.5).length} lines`)}${stat("Collections still due", mny(sum(ins, (r) => r.left), false), `${ins.filter((r) => r.left > 0.5).length} lines`)}${stat("Paid so far", mny(fig.out, false), "this week")}${stat("Collected so far", mny(fig.in, false), "this week")}</div>`;
    return `${nav}${head}${drillBlock()}${planBlock(ws, rows)}${dailyBlock(ws)}${vsBlock()}${h.canWrite() && h.t13 ? h.t13.renderCompact() : ""}`;
  }

  function onAction(el) {
    const x = el.dataset.cf, d = el.dataset.d;
    if (x === "top-shift") T.ws = addDays(wk(), 7 * Number(d)); else if (x === "top-week") { T.ws = d || ""; T.drill = null; } else if (x === "top-drill") T.drill = T.drill === d ? null : d;
    else if (x === "top-close") T.drill = null; else if (x === "top-all") T.all[d] = !T.all[d];
    c.render();
  }
  return { renderTop, onAction };
}
