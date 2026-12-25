// Cash flow, "This week": the one page for top management. Nothing is typed here; it reads the sheets the units fill in (Enter data).
// Summary = bank balance, payments due, money expected, and the week day by day. The other tabs show each sheet as a report (cashreport.js).
import { num, sum, etb, addDays, weekStart, bankAt, countsIn, MONTHS, DAYN } from "./cashcalc.js";
import { weekPlan, byOrder } from "./cashlines.js";
import { dueOf, needsWeek, setFilter, newFilter } from "./cashgroups.js";
import { createForecast } from "./cash13.js";
import { createReport, dayFig as figOf, isXfer, gapByBank } from "./cashreport.js";

const dMini = (iso) => { if (!iso) return ""; const [, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };
const dFull = (iso) => { if (!iso) return ""; const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const PRI = { High: 0, Normal: 1, Low: 2 };

export function createTop(h) {
  const { S, c, esc } = h, mny = h.money;
  const T = (S.top = { ws: "", cal: false, cm: "", drill: null, all: {}, tab: "sum", view: "week", day: "", open: "", flt: newFilter(), fltPay: newFilter("all"), own: false, hist: true, asof: "" });
  const today = () => c.todayIso;
  const wk = () => T.ws || weekStart(today());
  const curWeek = () => weekStart(today());

  // ---------- figures ----------
  const items = () => S.items.filter((it) => h.scopeUnits().includes(it.unit) && countsIn(it, h.typesEff(), false));
  const logOf = (it) => S.log.filter((l) => l.itemId === it.id);
  const dateFor = (it) => dueOf(it, it.status && it.status !== "open" ? it.enteredOn || today() : today());

  // The lines of one week (the rules are in cashlines.js), with how urgent each one is.
  function planLines(ws) {
    const ord = byOrder(S.order);
    const we = addDays(ws, 6), td = today();
    return weekPlan({ items: items().concat(h.regular.due(h.scopeUnits(), addDays(ws, 6))), log: S.log, week: S.week, groups: S.groups }, ws, td).map((p) => {
      const days = Math.round((Date.parse(td + "T00:00:00Z") - Date.parse(p.date + "T00:00:00Z")) / 864e5), later = p.date > we;
      const urg = p.left < 0.5 ? { rank: 3, cls: "u3", text: "Done" } : we < td ? { rank: 0, cls: "u0", text: "Not " + (p.it.kind === "in" ? "collected" : "paid") } : p.date < td ? { rank: 0, cls: "u0", text: `Overdue ${days} day${days === 1 ? "" : "s"}` } : p.date === td ? { rank: 1, cls: "u1", text: "Due today" } : { rank: 2, cls: "u2", text: "Due " + (later ? dMini(p.date) : DAYN[(new Date(p.date + "T00:00:00Z").getUTCDay() + 6) % 7]) };
      return { ...p, urg };
    }).sort((a, b) => ((a.urg.rank === 3) - (b.urg.rank === 3)) || ord(a, b));
  }

  const dayFig = (day) => figOf({ log: S.log, bank: S.bank, fx: h.fx() }, day, h.scopeUnits());

  // The bank at the close of a day, all banks of the units in scope.
  function bankDay(day) {
    const units = h.scopeUnits(), at = units.map((u) => bankAt(S.bank, u, day)), has = at.some((b) => b.has), exact = at.filter((b) => b.has && b.day === day);
    const rows = S.bank.filter((b) => units.includes(b.unit) && b.day === day), closing = sum(at, (b) => b.total), reported = exact.length > 0;
    return { day, last: at.reduce((m, b) => (b.day > m ? b.day : m), ""), has, closing, banks: reported ? rows : [] };
  }

  const R = createReport(h, T, dateFor), F13 = createForecast(h, T);

  // ---------- screen ----------
  const chip = (r) => `<span class="cf13-chip ${r.urg.cls}">${esc(r.urg.text)}</span>`;
  const link = (label, d, title) => `<button class="lnk" type="button" data-cf="top-drill" data-d="${esc(d)}" title="${esc(title || "Show the entries behind this figure")}">${label}</button>`;
  const stat = (k, v, sub) => `<div class="cf-stat"><div class="k">${esc(k)}</div><div class="v num">${v}</div>${sub ? `<div class="small muted">${sub}</div>` : ""}</div>`;

  const ordered = () => (S.order && S.order.length ? "Most important first, in the order finance set" : "High priority first, then by due date");
  // Receivables of this week that are in group A: said in one line, so the lower total is explained.
  function leftOut(ws) {
    const a = new Set((S.groups || []).filter((g) => g.grp === "A").map((g) => g.itemId)); if (!a.size) return "";
    const rs = weekPlan({ items: items().filter((i) => a.has(i.id)), log: S.log, week: S.week }, ws, today()).filter((r) => r.left > 0.5); if (!rs.length || addDays(ws, 6) < today()) return "";
    return `<p class="small muted" style="margin:-6px 0 14px">Not counted above: ${rs.length} line${rs.length > 1 ? "s" : ""} marked Not collectable, ${mny(sum(rs, (r) => r.left), false)}.</p>`;
  }
  // Payments and money expected: one clear table each, most urgent first.
  function planBlock(ws, rows, short) {
    const cut = short ? 5 : 15;
    const part = (kind, title, hint, lbl) => {
      const rs = rows.filter((r) => r.it.kind === kind), lf = sum(rs, (r) => r.left), open = !short && T.all[kind], shown = open ? rs : rs.slice(0, cut);
      const body = shown.map((r) => `<tr><td>${chip(r)}</td><td><b>${esc(r.it.party || r.it.description || "(no name)")}</b>${r.it.priority === "High" ? ' <span class="pill s-bad">High</span>' : ""}${needsWeek(r.it, today()) && r.left > 0.5 ? ' <span class="rp-warn small">Date to be updated</span>' : ""}<div class="small muted">${esc([r.it.party && r.it.description, r.it.estimate && "monthly amount, not yet in the payables", r.rolled && "from an earlier week", h.scopeUnits().length > 1 && h.ushort(r.it.unit)].filter(Boolean).join(" · "))}</div></td><td class="small">${esc(dMini(r.date))}</td><td class="num">${mny(r.planned)}</td><td class="num">${mny(r.done)}${r.byBalance > 0.5 ? `<div class="small muted" title="The unit lowered what remains on this line, without a daily entry for it">${esc(h.plain(r.byBalance))} from the balance</div>` : ""}</td><td class="num"><b>${mny(r.left)}</b></td><td class="small">${r.it.estimate ? "" : link("Trace", "item|" + r.it.id, "Who entered it and every payment against it")}</td></tr>`).join("");
      return `<div class="panel" style="margin-bottom:14px"><div class="panel-head"><h2>${title}</h2><span class="small muted">${rs.length ? hint : "Nothing planned for this week"}</span></div>
        ${rs.length ? `<div class="scroll"><table class="cf-table"><thead><tr><th>Urgency</th><th>Who</th><th>Due</th><th class="num">Planned</th><th class="num">${lbl}</th><th class="num">Left</th><th></th></tr></thead><tbody>${body}<tr class="tot"><td colspan="3"><b>Total</b></td><td class="num"><b>${mny(sum(rs, (r) => r.planned), false)}</b></td><td class="num"><b>${mny(sum(rs, (r) => r.done), false)}</b></td><td class="num"><b>${mny(lf, false)}</b></td><td></td></tr></tbody></table></div>
        ${rs.length > cut ? `<div class="pad"><button class="btn small ghost" data-cf="${short ? "top-tab" : "top-all"}" data-d="${short ? "plan" : kind}">${open ? "Show the first " + cut : "Show all " + rs.length}</button></div>` : ""}` : ""}</div>`;
    };
    return part("out", "Payments due this week", `${ordered()}. What is not paid moves to next week.`, "Paid") + part("in", "Money expected this week", ordered(), "Received") + leftOut(ws);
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
      return `<div class="panel cf-drill" style="margin-bottom:14px"><div class="panel-head"><h2>${esc(it.code || "Line")} · ${esc(it.party || it.description || "")}</h2><span class="small muted">${it.kind === "in" ? "Collection" : "Payment"} · ${esc(it.priority || "Normal")} priority</span><button class="lnk" type="button" data-cf="trace" data-id="${esc(it.id)}" data-t="item">Full history</button>${h.ask.button({ unit: it.unit, topic: "item|" + it.id, title: `${it.code || "Line"} · ${it.party || it.description || ""}` })}${close}</div>
        <div class="cf-note">Planned <b>${esc(h.plain(etb(it, h.fx())))}</b> · due ${esc(dFull(dateFor(it)))} · ${esc(it.status || "open")}${it.settledOn ? " on " + esc(dFull(it.settledOn)) : ""}<br>Entered ${who(it) || "–"}${it.ref ? " · ref " + esc(it.ref) : ""}${it.note ? " · " + esc(it.note) : ""}</div>
        <div class="scroll"><table class="cf-table">${head}<tbody>${entryRows(lg) || '<tr><td colspan="7" class="muted" style="padding:14px">Nothing paid or collected against this line yet.</td></tr>'}</tbody></table></div></div>`;
    }
    if (k === "gap") {
      const L = { log: S.log, bank: S.bank, fx: h.fx() }, gs = h.scopeUnits().map((u) => gapByBank(L, a, u)).filter((g) => g && (g.rows.length || Math.abs(g.rest) >= 1));
      return gs.map((g) => { const w = h.canWrite(g.unit), span = g.prev === addDays(a, -1) ? "" : ` There is no bank report between ${dMini(g.prev)} and ${dMini(a)}, so the entries of those days are missing too.`;
        return `<div class="panel cf-drill" style="margin-bottom:14px"><div class="panel-head"><h2>Not explained, ${esc(dFull(a))}: ${mny(g.total)}</h2><span class="small muted">${esc(h.ushort(g.unit))}</span>${close}</div><div class="cf-note">These balances moved by more or less than the payments and collections listed.${esc(span)}</div>
        <div class="scroll"><table class="cf-table"><thead><tr><th>Bank</th><th class="num">Balance ${esc(dMini(g.prev))}</th><th class="num">Balance ${esc(dMini(a))}</th><th class="num">Listed in</th><th class="num">Listed out</th><th class="num">Not explained</th><th></th></tr></thead><tbody>${g.rows.map((r) => {
          const n = h.plain(Math.abs(r.gap)), q = r.gap < 0 ? `${r.bank} went from ${h.plain(r.before)} on ${dMini(g.prev)} to ${h.plain(r.after)} on ${dMini(a)}. ${r.in || r.out ? `The entries listed do not explain ${n} of it.` : "No entry is listed for it."} Where did the ${n} go?` : `${r.bank} has ${n} more on ${dMini(a)} than the entries listed. Where did it come from?`;
          return `<tr><td><b>${esc(r.bank)}</b></td><td class="num">${mny(r.before, false)}</td><td class="num">${mny(r.after, false)}</td><td class="num">${mny(r.in)}</td><td class="num">${mny(r.out)}</td><td class="num"><b>${mny(r.gap)}</b></td><td class="ask-a">${h.ask.button({ unit: g.unit, topic: `gap|${a}|${r.bank}`, title: `${r.bank}, ${dFull(a)}: ${n} not explained`, day: a, q })}${w ? ` <button type="button" class="btn small" data-cf="fix" data-t="${r.gap < 0 ? "pay" : "col"}" data-unit="${esc(g.unit)}" data-day="${esc(a)}" data-row="${esc(JSON.stringify({ bank: r.bank, amount: Math.abs(r.gap) }))}">Add the missing ${r.gap < 0 ? "payment" : "collection"}</button> <button type="button" class="btn small" data-cf="fix" data-t="bank" data-unit="${esc(g.unit)}" data-day="${esc(a)}">Correct the balance</button>` : ""}</td></tr>`; }).join("")}${Math.abs(g.rest) >= 1 ? `<tr><td class="muted">Other differences</td><td colspan="4"></td><td class="num">${mny(g.rest)}</td><td></td></tr>` : ""}</tbody></table></div></div>`; }).join("") || "";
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
    const ws = wk(), we = addDays(ws, 6), m0 = T.cm || ws.slice(0, 7), [y, m] = m0.split("-").map(Number), first = `${y}-${String(m).padStart(2, "0")}-01`, pad = (new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7, days = new Date(Date.UTC(y, m, 0)).getUTCDate(), rep = have(), cells = [];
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
    const t = T.tab, d = drillBlock(), body = t === "plan" ? d + planBlock(ws, rows) : t === "col" ? R.entries(ws, "in") : t === "pay" ? R.entries(ws, "out") : t === "bank" ? R.banks(ws) + d + `<div class="panel rp-p">${trend()}</div>` : t === "ar" ? R.open(ws, "in", items()) : t === "ap" ? R.open(ws, "out", items())
      : R.flow(ws) + d + planBlock(ws, rows, true);
    if (t === "f13") return `${pick ? `<div class="cf-daybar">${pick}</div>` : ""}${R.tabs()}${F13.render(items())}`;
    return `${nav}${head}${h.ask.panel()}${R.tabs()}${body}`;
  }

  function onAction(el) {
    const x = el.dataset.cf, d = el.dataset.d, y = window.scrollY; let to = "";
    if (x === "top-shift") { T.ws = addDays(wk(), 7 * Number(d)); T.drill = null; T.day = ""; } else if (x === "top-week") { T.ws = d || ""; T.drill = null; T.day = ""; } else if (x === "top-drill") { T.drill = T.drill === d ? null : d; if (T.drill) to = ".cf-drill"; }
    else if (x === "top-cal") T.cal = !T.cal; else if (x === "top-cm") T.cm = d; else if (x === "top-pick") { T.ws = weekStart(d) === curWeek() ? "" : weekStart(d); T.day = d; T.drill = null; T.cm = d.slice(0, 7); if (T.view === "day") to = "#rp-" + d; }
    else if (x === "top-tab") { T.tab = d; T.drill = null; T.open = ""; to = ".rp-tabs"; } else if (x === "top-view") { T.view = d; T.day = ""; } else if (x === "top-day") { T.view = "day"; T.day = d; to = "#rp-" + d; } else if (x === "top-open") T.open = T.open === d ? "" : d;
    else if (x === "top-grp") { setFilter(T.tab === "ap" ? T.fltPay : T.flt, d); T.open = ""; }
    else if (x === "top-close") T.drill = null; else if (x === "top-all") T.all[d] = !T.all[d];
    c.render(); window.scrollTo(0, y); const n = to && document.querySelector(to); if (n) n.scrollIntoView({ block: "nearest" });
  }
  function onControl(el) { const k = el.dataset.cfc; if (k === "topown") T.own = el.checked; else if (k === "tophist") T.hist = el.checked; else T.asof = el.value; T.open = ""; c.render(); }
  return { renderTop, onAction, onControl, keepForecast: () => F13.keep() };
}
