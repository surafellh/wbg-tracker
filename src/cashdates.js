// "Which week?": the lines whose week finance still has to give (LC goods in stock or at customs, LC payments with a date from the old Excel), and the monthly salaries that are due.
import { num, sum, addDays, weekStart, MONTHS } from "./cashcalc.js";
import { needsWeek, lcHere, isLost, groupMap, dueOf, lcEarly, WEEK_SET, MOVED } from "./cashgroups.js";
import { remainingOf, r2 } from "./cashlines.js";
const dM = (iso) => { const [, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };
export const waiting = (S, units, today) => { const gm = groupMap(S.groups); return S.items.filter((i) => units.includes(i.unit) && needsWeek(i, today) && !isLost(gm, i) && remainingOf(i, S.log) > 0.5).sort((a, b) => lcHere(b) - lcHere(a) || dueOf(a, today).localeCompare(dueOf(b, today))); };

export function createDates(h) {
  const { S, c, esc } = h, st = { open: false }, today = () => c.todayIso, show = (n) => h.plain(n);
  // Give a line its week: the date, the plan of that week, and nothing planned any more in the other weeks from now on. Finished weeks keep what they planned.
  async function setWeek(it, due) {
    const cur = weekStart(today()), w = weekStart(due), left = remainingOf(it, S.log);
    for (const x of S.week.filter((q) => q.itemId === it.id && q.week >= cur && q.week !== w && (num(q.planned) > 0.5 || q.note === MOVED))) { const paid = sum(S.log.filter((l) => l.itemId === it.id && l.day >= x.week && l.day <= addDays(x.week, 6)), (l) => l.amount); const r = await h.grid.saveWeek({ ...it, expected: due }, x.week, paid, ""); if (r && r.error) return r; }
    if (lcEarly(it)) return h.grid.saveWeek({ ...it, expected: due }, w, 0, MOVED);   // not a plan, only where finance put it
    const paid = sum(S.log.filter((l) => l.itemId === it.id && l.day >= w && l.day <= addDays(w, 6)), (l) => l.amount);
    return h.grid.saveWeek({ ...it, expected: due }, w, r2(left + paid), WEEK_SET);
  }
  function bar() {
    const us = h.grid.units(), ls = waiting(S, us, today()), until = addDays(weekStart(today()), 13), reg = S.plan ? h.regular.due(us, until) : [], here = ls.filter(lcHere).length, pay = ls.length - here;
    const what = [here && `${here} LC line${here > 1 ? "s" : ""} in stock or at customs`, pay && `${pay} LC payment${pay > 1 ? "s" : ""}`].filter(Boolean).join(" and ");
    return (ls.length ? (st.open ? panel(ls) : `<div class="xl-bar dt-bar"><span class="small"><b>Which week?</b> ${what} need${ls.length === 1 ? "s" : ""} a date from finance.</span><button class="btn small" data-cf="dt-open">Set the weeks</button></div>`) : "") +
      (reg.length ? `<div class="xl-bar dt-bar"><span class="small"><b>Due soon:</b> ${reg.map((r) => `${esc(r.description)}${us.length > 1 ? ` ${esc(h.ushort(r.unit))}` : ""} ${show(r.amount)}`).join(", ")}</span><button class="btn small" data-cf="reg-add" data-v="${until}">Add to payables</button></div>` : "");
  }
  function panel(ls) {
    const w0 = weekStart(today()), ws = Array.from({ length: 20 }, (_, i) => addDays(w0, 7 * i)), opt = `<option value="">Choose</option>` + ws.map((w, i) => `<option value="${w}">${i === 0 ? "This week, " : i === 1 ? "Next week, " : ""}${dM(w)} – ${dM(addDays(w, 6))}</option>`).join("");
    return `<div class="xl-match"><div class="xl-bar"><b>Which week?</b><button class="btn small primary" data-cf="dt-save">Save the weeks</button><button class="btn small ghost" data-cf="dt-open">Hide</button></div><div class="small muted">Money for goods in stock or at customs is kept two months ahead until you give its week. LC payments stay on the date of the Excel until you confirm or change the week. If the week passes and it is not done, you are asked again.</div>
      <div class="scroll"><table class="cf-table"><thead><tr><th>Line</th><th></th><th class="num">Remaining</th><th>Date now</th><th>Expected week</th></tr></thead><tbody>${ls.map((i) => `<tr><td><b>${esc(i.party || i.description)}</b><div class="small muted">${esc(i.code || "")}${h.grid.units().length > 1 ? " · " + esc(h.ushort(i.unit)) : ""}</div></td><td class="small">${lcHere(i) ? "Money to collect" : "Payment"}</td><td class="num">${show(remainingOf(i, S.log))}</td><td class="small">${lcHere(i) ? "Not set" : esc(`${dM(i.expected || today())} ${String(i.expected || today()).slice(0, 4)}`)}</td><td><select class="dt-in" data-id="${esc(i.id)}" aria-label="Expected week">${opt}</select></td></tr>`).join("")}</tbody></table></div></div>`;
  }
  async function save() {
    const ch = [...document.querySelectorAll(".dt-in")].filter((e) => e.value).map((e) => ({ it: S.items.find((i) => i.id === e.dataset.id), w: e.value })).filter((x) => x.it); if (!ch.length) { c.toast("Choose a week first"); return; }
    if (h.grid.changed()) { c.toast("Save or discard the changes in the sheet first"); return; }
    await h.run(async () => { for (const { it, w } of ch) { const due = w === weekStart(today()) ? (addDays(w, 4) < today() ? today() : addDays(w, 4)) : addDays(w, 4), r = await c.api().saveCfItem(h.A(), h.itemRow({ ...it, expected: due })); if (r && r.error) return r; const k = await setWeek(it, due); if (k && k.error) return k; } return { ok: true }; }, `Week saved for ${ch.length} line${ch.length > 1 ? "s" : ""}`);
  }
  async function onAction(el) { if (el.dataset.cf === "dt-open") { st.open = !st.open; c.render(); } else if (el.dataset.cf === "dt-save") await save(); }
  return { bar, onAction, setWeek };
}
