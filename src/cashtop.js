// Cash flow, "This week": the one page for top management: what is due and expected this week, the daily cash movement and the daily bank balance.
// 1. the week's plan, most urgent first (overdue, due today, then by day), with what was paid so far;
// 2. daily cash movement;
// 3. daily bank balance, with a check that opening + in - out = closing.
// Nothing is typed here. It reads the sheets the units fill in (Enter data), and every figure opens the entries behind it.
import { num, sum, etb, addDays, weekStart, bankAt, dateOf, countsIn, MONTHS, DAYN } from "./cashcalc.js";
import { weekPlan } from "./cashlines.js";

const dMini = (iso) => { if (!iso) return ""; const [, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };
const dFull = (iso) => { if (!iso) return ""; const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const PRI = { High: 0, Normal: 1, Low: 2 };
const isXfer = (l) => /^transfer/i.test(l.typeCode || "");   // a move between our own banks: not a collection or a payment

export function createTop(h) {
  const { S, c, esc } = h, mny = h.money;
  const T = (S.top = { ws: "", cal: false, cm: "", drill: null, all: { in: false, out: false } });
  const today = () => c.todayIso;
  const wk = () => T.ws || weekStart(today());
  const curWeek = () => weekStart(today());

  // ---------- figures ----------
  const items = () => S.items.filter((it) => h.scopeUnits().includes(it.unit) && countsIn(it, h.typesEff(), false));
  const logOf = (it) => S.log.filter((l) => l.itemId === it.id);
  const dateFor = (it) => dateOf(it, it.status && it.status !== "open" ? it.enteredOn || today() : today());

  // The lines of one week (the rules are in cashlines.js), with how urgent each one is.
  function planLines(ws) {
    const we = addDays(ws, 6), td = today();
    return weekPlan({ items: items(), log: S.log, week: S.week }, ws, td).map((p) => {
      const days = Math.round((Date.parse(td + "T00:00:00Z") - Date.parse(p.date + "T00:00:00Z")) / 864e5), later = p.date > we;
      const urg = p.left < 0.5 ? { rank: 3, cls: "u3", text: "Done" } : we < td ? { rank: 0, cls: "u0", text: "Not " + (p.it.kind === "in" ? "collected" : "paid") } : p.date < td ? { rank: 0, cls: "u0", text: `Overdue ${days} day${days === 1 ? "" : "s"}` } : p.date === td ? { rank: 1, cls: "u1", text: "Due today" } : { rank: 2, cls: "u2", text: "Due " + (later ? dMini(p.date) : DAYN[(new Date(p.date + "T00:00:00Z").getUTCDay() + 6) % 7]) };
      return { ...p, urg };
    }).sort((a, b) => (a.urg.rank - b.urg.rank) || a.date.localeCompare(b.date) || ((PRI[a.it.priority] ?? 1) - (PRI[b.it.priority] ?? 1)) || b.planned - a.planned);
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

  // The bank at the close of a day, all banks of the units in scope, with the day's own check.
  function bankDay(day) {
    const units = h.scopeUnits(), at = units.map((u) => bankAt(S.bank, u, day)), has = at.some((b) => b.has), exact = at.filter((b) => b.has && b.day === day);
    const rows = S.bank.filter((b) => units.includes(b.unit) && b.day === day), closing = sum(at, (b) => b.total), reported = exact.length > 0, opening = sum(rows, (b) => b.opening), inn = sum(rows, (b) => b.inflow), out = sum(rows, (b) => b.outflow);
    // did the balance change by what came in and went out? What is left is a transfer that never arrived, a day without a file, or an entry not listed
    const was = units.map((u) => bankAt(S.bank, u, addDays(day, -1))).filter((b) => b.has), f = dayFig(day), diff = reported && was.length ? Math.round((closing - sum(was, (b) => b.total) - (f.in - f.out)) * 100) / 100 : 0;
    return { day, last: at.reduce((m, b) => (b.day > m ? b.day : m), ""), has, reported, closing, opening, in: inn, out, diff, banks: reported ? S.bank.filter((b) => units.includes(b.unit) && b.day === day) : [] };
  }

  // ---------- screen ----------
  const chip = (r) => `<span class="cf13-chip ${r.urg.cls}">${esc(r.urg.text)}</span>`;
  const link = (label, d, title) => `<button class="lnk" type="button" data-cf="top-drill" data-d="${esc(d)}" title="${esc(title || "Show the entries behind this figure")}">${label}</button>`;
  const stat = (k, v, sub) => `<div class="cf-stat"><div class="k">${esc(k)}</div><div class="v num">${v}</div>${sub ? `<div class="small muted">${sub}</div>` : ""}</div>`;

  // Payments and money expected: one clear table each, most urgent first.
  function planBlock(ws, rows) {
    const part = (kind, title, hint, lbl) => {
      const rs = rows.filter((r) => r.it.kind === kind), lf = sum(rs, (r) => r.left), open = T.all[kind], shown = open ? rs : rs.slice(0, 12);
      const body = shown.map((r) => `<tr><td>${chip(r)}</td><td><b>${esc(r.it.party || r.it.description || "(no name)")}</b>${r.it.priority === "High" ? ' <span class="pill s-bad">High</span>' : ""}<div class="small muted">${esc([r.it.party && r.it.description, r.rolled && "from an earlier week", h.scopeUnits().length > 1 && h.ushort(r.it.unit)].filter(Boolean).join(" · "))}</div></td><td class="small">${esc(dMini(r.date))}</td><td class="num">${mny(r.planned)}</td><td class="num">${mny(r.done)}${r.byBalance > 0.5 ? `<div class="small muted" title="The unit lowered what remains on this line, without a daily entry for it">${esc(h.plain(r.byBalance))} from the balance</div>` : ""}</td><td class="num"><b>${mny(r.left)}</b></td><td class="small">${link("Trace", "item|" + r.it.id, "Who entered it and every payment against it")}</td></tr>`).join("");
      return `<div class="panel" style="margin-bottom:14px"><div class="panel-head"><h2>${title}</h2><span class="small muted">${rs.length ? hint : "Nothing planned for this week"}</span></div>
        ${rs.length ? `<div class="scroll"><table class="cf-table"><thead><tr><th>Urgency</th><th>Who</th><th>Due</th><th class="num">Planned</th><th class="num">${lbl}</th><th class="num">Left</th><th></th></tr></thead><tbody>${body}<tr class="tot"><td colspan="3"><b>Total</b></td><td class="num"><b>${mny(sum(rs, (r) => r.planned), false)}</b></td><td class="num"><b>${mny(sum(rs, (r) => r.done), false)}</b></td><td class="num"><b>${mny(lf, false)}</b></td><td></td></tr></tbody></table></div>
        ${rs.length > 12 ? `<div class="pad"><button class="btn small ghost" data-cf="top-all" data-d="${kind}">${open ? "Show the top 12" : "Show all " + rs.length}</button></div>` : ""}` : ""}</div>`;
    };
    return part("out", "Payments due this week", "Most urgent first", "Paid") + part("in", "Money expected this week", "Most urgent first", "Received");
  }

  // One table for the week: what came in, what went out, and where the bank stood at the end of each day.
  function dailyBlock(ws) {
    const days = [0, 1, 2, 3, 4, 5, 6].map((k) => addDays(ws, k)), figs = days.map((d) => (d <= today() ? dayFig(d) : null)), bks = days.map((d) => (d <= today() ? bankDay(d) : null));
    const rows = days.map((d, i) => {
      const f = figs[i], b = bks[i], name = `<b>${DAYN[i]}</b> <span class="small muted">${esc(dMini(d))}</span>`;
      if (!f) return `<tr><td>${name}</td><td class="num muted">–</td><td class="num muted">–</td><td class="num muted">–</td><td></td></tr>`;
      const flag = !b.reported ? `<span class="pill s-bad" title="No bank report for this day. The balance shown is the last one reported.">No bank report</span>` : Math.abs(b.diff) >= 1000 ? `<span class="pill s-bad" title="The bank balance changed by ${esc(h.plain(b.diff))} more than the cash in and cash out of this day explain. Look for a transfer that did not arrive, a day without a file, or an entry that is not listed.">${b.diff < 0 ? "−" : "+"}${esc(h.plain(Math.abs(b.diff)))} not explained</span>` : "";
      return `<tr><td>${name}</td><td class="num">${f.in || f.entries.length ? link(mny(f.in), "day|" + d + "|in") : mny(0)}</td><td class="num">${f.out || f.entries.length ? link(mny(f.out), "day|" + d + "|out") : mny(0)}</td><td class="num">${b.has ? link("<b>" + mny(b.closing, false) + "</b>", "bank|" + d, "Show each bank for this day") : '<span class="muted">–</span>'}</td><td>${flag}</td></tr>`;
    }).join("");
    const tIn = sum(figs.filter(Boolean), (f) => f.in), tOut = sum(figs.filter(Boolean), (f) => f.out);
    return `<div class="panel" style="margin-bottom:14px"><div class="panel-head"><h2>Daily cash movement and bank balance</h2><span class="small muted">Transfers between our own banks are left out. Click a figure to see the entries.</span></div>
      <div class="scroll"><table class="cf-table"><thead><tr><th>Day</th><th class="num">Cash in</th><th class="num">Cash out</th><th class="num">Bank balance, end of day</th><th></th></tr></thead><tbody>${rows}<tr class="tot"><td><b>Week so far</b></td><td class="num"><b>${mny(tIn, false)}</b></td><td class="num"><b>${mny(tOut, false)}</b></td><td class="num"><b>${mny(tIn - tOut, false)}</b> <span class="small muted">net</span></td><td></td></tr></tbody></table></div>${trend()}</div>`;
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
      return `<div class="panel cf-drill" style="margin-bottom:14px"><div class="panel-head"><h2>${esc(it.code || "Line")} · ${esc(it.party || it.description || "")}</h2><span class="small muted">${it.kind === "in" ? "Collection" : "Payment"} · ${esc(it.priority || "Normal")} priority</span><button class="lnk" type="button" data-cf="trace" data-id="${esc(it.id)}" data-t="item">Full history</button>${close}</div>
        <div class="cf-note">Planned <b>${esc(h.plain(etb(it, h.fx())))}</b> · due ${esc(dFull(dateFor(it)))} · ${esc(it.status || "open")}${it.settledOn ? " on " + esc(dFull(it.settledOn)) : ""}<br>Entered ${who(it) || "–"}${it.ref ? " · ref " + esc(it.ref) : ""}${it.note ? " · " + esc(it.note) : ""}</div>
        <div class="scroll"><table class="cf-table">${head}<tbody>${entryRows(lg) || '<tr><td colspan="7" class="muted" style="padding:14px">Nothing paid or collected against this line yet.</td></tr>'}</tbody></table></div></div>`;
    }
    if (k === "bank") {
      const bd = bankDay(a);
      return `<div class="panel cf-drill" style="margin-bottom:14px"><div class="panel-head"><h2>Bank balances, ${esc(dFull(a))}</h2>${close}</div><div class="scroll"><table class="cf-table"><thead><tr><th>Unit</th><th>Bank</th><th class="num">Opening</th><th class="num">In</th><th class="num">Out</th><th class="num">Closing</th><th>Entered by</th></tr></thead><tbody>${bd.banks.map((r) => `<tr><td class="small">${esc(h.ushort(r.unit))}</td><td>${esc(r.bank)}</td><td class="num">${mny(r.opening, false)}</td><td class="num">${mny(r.inflow, false)}</td><td class="num">${mny(r.outflow, false)}</td><td class="num"><b>${mny(r.closing, false)}</b></td><td class="small">${esc(r.updatedBy || "")}${r.note ? " · " + esc(r.note) : ""}</td></tr>`).join("") || '<tr><td colspan="7" class="muted" style="padding:14px">No bank report this day.</td></tr>'}</tbody></table></div></div>`;
    }
    return "";
  }


  // ---------- calendar: pick any day to see its week ----------
  const have = () => new Set(S.bank.filter((b) => h.scopeUnits().includes(b.unit)).map((b) => b.day));
  function calendar() {
    const ws = wk(), we = addDays(ws, 6), m0 = T.cm || (T.drill || ws).slice(0, 7), [y, m] = m0.split("-").map(Number), first = `${y}-${String(m).padStart(2, "0")}-01`, pad = (new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7, days = new Date(Date.UTC(y, m, 0)).getUTCDate(), rep = have(), cells = [];
    for (let i = 0; i < pad; i++) cells.push("<span></span>");
    for (let d = 1; d <= days; d++) { const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, inWk = iso >= ws && iso <= we; cells.push(`<button type="button" class="wk-cal-d${inWk ? " on" : ""}${iso === today() ? " today" : ""}${iso > today() ? " fut" : ""}" data-cf="top-pick" data-d="${iso}" title="${esc(dFull(iso))}${rep.has(iso) ? " · bank report" : ""}">${d}${rep.has(iso) ? '<i class="dot"></i>' : ""}</button>`); }
    const ym = (k) => { const dt = new Date(Date.UTC(y, m - 1 + k, 1)); return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`; };
    return `<div class="wk-cal"><div class="wk-cal-h"><button class="btn small" data-cf="top-cm" data-d="${ym(-1)}" aria-label="Previous month">‹</button><b>${MONTHS[m - 1]} ${y}</b><button class="btn small" data-cf="top-cm" data-d="${ym(1)}" aria-label="Next month">›</button></div><div class="wk-cal-g">${["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((x) => `<span class="small muted">${x}</span>`).join("")}${cells.join("")}</div><div class="small muted">Click a day to open its week. The dot marks a day with a bank report.</div></div>`;
  }

  function renderTop() {
    const ws = wk(), we = addDays(ws, 6), rows = planLines(ws), upto = we > today() ? today() : we, b = bankDay(ws > today() ? today() : upto), outs = rows.filter((r) => r.it.kind === "out"), ins = rows.filter((r) => r.it.kind === "in");
    const all = h.allUnits(), pick = all.length > 1 ? `<select data-cfc="topunit" aria-label="Unit"><option value="all">All units</option>${all.map((u) => `<option value="${esc(u)}" ${S.scope === u ? "selected" : ""}>${esc(h.uname(u))}</option>`).join("")}</select>` : "";
    const nav = `<div class="cf-daybar">${pick}<span class="cf-lab">Week</span><button class="btn small" data-cf="top-shift" data-d="-1" aria-label="Previous week">‹</button><b style="margin:0 8px">${esc(dFull(ws))} – ${esc(dFull(we))}</b><button class="btn small" data-cf="top-shift" data-d="1" aria-label="Next week">›</button><button class="btn small" data-cf="top-cal">${T.cal ? "Hide calendar" : "Calendar"}</button>${ws !== curWeek() ? `<button class="btn small" data-cf="top-week" data-d="">Back to this week</button>` : '<span class="small muted">This week, Monday to Sunday</span>'}</div>${T.cal ? calendar() : ""}${ws !== curWeek() ? `<div class="cf-note">You are looking at ${ws < curWeek() ? "a past" : "a coming"} week.</div>` : ""}`;
    const head = `<div class="cf-stats">${stat("Bank balance", mny(b.closing, false), b.last ? (b.last === today() ? "Today" : `Last reported ${esc(dMini(b.last))}`) : "Not reported yet")}${stat("Payments still due", mny(sum(outs, (r) => r.left), false), `${outs.filter((r) => r.left > 0.5).length} of ${outs.length} lines`)}${stat("Money still expected", mny(sum(ins, (r) => r.left), false), `${ins.filter((r) => r.left > 0.5).length} of ${ins.length} lines`)}</div>`;
    return `${nav}${head}${drillBlock()}${planBlock(ws, rows)}${dailyBlock(ws)}`;
  }

  function onAction(el) {
    const x = el.dataset.cf, d = el.dataset.d;
    if (x === "top-shift") T.ws = addDays(wk(), 7 * Number(d)); else if (x === "top-week") { T.ws = d || ""; T.drill = null; } else if (x === "top-drill") T.drill = T.drill === d ? null : d;
    else if (x === "top-cal") T.cal = !T.cal; else if (x === "top-cm") T.cm = d; else if (x === "top-pick") { T.ws = weekStart(d) === curWeek() ? "" : weekStart(d); T.drill = d <= today() ? d : null; T.cm = d.slice(0, 7); }
    else if (x === "top-close") T.drill = null; else if (x === "top-all") T.all[d] = !T.all[d];
    c.render();
  }
  return { renderTop, onAction };
}
