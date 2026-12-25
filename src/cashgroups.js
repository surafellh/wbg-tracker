// What a line's category means for the plan. The category column of the units' Excel is used as it is.
//  - Sister companies and related parties count as not collectable: never in a weekly plan, and out of the collectable view and its total. Any other line can be marked Not collectable by hand (stored as group A).
//  - LC goods that are not here yet: the money comes only after the goods do. The ones planned first are two months ahead of the current week, the next ones a week later, and so on; they roll on by themselves and are not in a weekly plan.
//    One that finance moves in the app stays where it was put.
//  - LC goods at customs or in stock: finance says in which week the money is expected. Until then, or when that week has passed, the line is held two months ahead and finance is asked for the week.
//  - LC payments: finance is asked to confirm the week, because the dates in the Excel follow an old as-of date.
import { num, sum, weekStart, addDays, dateOf } from "./cashcalc.js";
const nm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), open = (it) => !it.status || it.status === "open";
export const isOwn = (it) => /^(rp$|sister|related)/.test(nm(it.typeCode));
// [stage, short label, the category as finance writes it]
export const STAGES = [["wait", "LC, to be opened", "LC / Trade (Lc to be open (Proforma based))"], ["open", "LC, opened and processing", "LC / Trade (Opened & Processing)"], ["customs", "LC, at customs", "LC / Trade (At Customs)"], ["stock", "LC, in stock", "LC / Trade (Stock Received)"]];
export function lcStage(it) {
  const n = nm(it.typeCode); if (it.kind !== "in" || !/^(lc|l c)\b/.test(n)) return "";
  return /stock|received/.test(n) ? "stock" : /custom/.test(n) ? "customs" : /processing|opened/.test(n) ? "open" : "wait";
}
export const lcEarly = (it) => ["wait", "open"].includes(lcStage(it)), lcHere = (it) => ["customs", "stock"].includes(lcStage(it));
export const lcPay = (it) => it.kind === "out" && /^(lc|l c)\b|import obligation/.test(nm(it.typeCode));
// the whole of a loan: it is owed and stays in the payables, but what is paid is its instalments, so it is in no plan and no forecast
export const TOTAL_LOAN = "Total loan (not a payment)";
export const isTotalLoan = (it) => it.kind === "out" && /^total loan/.test(nm(it.typeCode));
const rank = (it) => STAGES.findIndex((s) => s[0] === lcStage(it));
// marked further along in the app than in the unit's Excel: the app's stage and date stay
export const stageAhead = (it, file) => rank(file) >= 0 && rank(it) >= 2 && rank(it) > rank(file);

// The lines and week plans in use, given once by cash.js: where one LC line falls depends on the others.
let src = () => ({ items: [], week: [] }), memo = {};
export const useLines = (f) => { src = f; memo = {}; };
export const WEEK_SET = "Week set", MOVED = "Moved here";   // notes on a week plan row: finance gave the week / finance moved LC goods that are not here yet
const setIds = () => { const w = src().week; if (memo.w !== w) { memo.w = w; const of = (f) => new Set((w || []).filter((x) => x.itemId && f(x)).map((x) => x.itemId + "|" + x.week)); memo.set = of((x) => x.note === WEEK_SET && num(x.planned) > 0.5); memo.moved = of((x) => x.note === MOVED); } return memo; };
const inWeek = (s, it) => !!it.expected && s.has(it.id + "|" + weekStart(String(it.expected).slice(0, 10)));
// finance said in the app which week this line is for, and the line still has that week
export const weekSet = (it) => inWeek(lcEarly(it) ? setIds().moved : setIds().set, it);
export const rightWeek = (it, today) => weekSet(it) && weekStart(String(it.expected).slice(0, 10)) >= weekStart(today);
export const needsWeek = (it, today) => open(it) && (lcHere(it) || lcPay(it)) && !rightWeek(it, today);

// two months after the Monday of this week
export function rollDate(today) { const [y, m, d] = weekStart(today).split("-").map(Number), last = new Date(Date.UTC(y, m + 2, 0)).getUTCDate(); return new Date(Date.UTC(y, m + 1, Math.min(d, last))).toISOString().slice(0, 10); }
function slots(today) {
  const list = src().items, wk = src().week; if (memo.items === list && memo.today === today && memo.sw === wk) return memo.slot; const r = rollDate(today), by = new Map(), slot = new Map();
  for (const it of list) if (lcEarly(it) && open(it)) { const d = dateOf(it, today); if (!(weekSet(it) && d >= r)) (by.get(it.unit) || by.set(it.unit, []).get(it.unit)).push([weekStart(d), it.id, d]); }
  for (const l of by.values()) { const weeks = [...new Set(l.map((x) => x[0]))].sort(); const at = new Map(); let next = r; for (const w of weeks) { const own = l.filter((x) => x[0] === w).map((x) => x[2]).sort()[0], d = own > next ? own : next; at.set(w, d); next = addDays(d, 7); } for (const [w, id] of l) slot.set(id, at.get(w)); }
  memo.items = list; memo.sw = wk; memo.today = today; memo.slot = slot; return slot;
}
export function dueOf(it, today) {
  const d = dateOf(it, today); if (!open(it)) return d;
  if (lcEarly(it)) { const r = rollDate(today); return weekSet(it) && d >= r ? d : slots(today).get(it.id) || (d > r ? d : r); }
  return lcHere(it) && !rightWeek(it, today) ? rollDate(today) : d;
}
// not in a weekly plan for now
export const held = (it, today) => lcEarly(it) || (lcHere(it) && !rightWeek(it, today));

export const groupMap = (rows) => new Map((rows || []).filter((r) => r.grp).map((r) => [r.itemId, r.grp]));
export const isLost = (map, it) => map.get(it.id) === "A";
export const LOST = "Not collectable";
export const noCollect = (map, it) => isOwn(it) || isLost(map, it);
// why a line cannot be put in a weekly plan ("" = it can)
export const notPlanned = (it, map) => (isTotalLoan(it) ? "it is the total of a loan. Plan its instalment instead" : isOwn(it) ? "sister companies and related parties are not planned" : lcEarly(it) ? "LC goods are not here yet. Mark it at customs or in stock first" : isLost(map, it) ? "it is marked Not collectable" : "");

export const catOf = (it) => { const s = STAGES.find((x) => x[0] === lcStage(it)); return s ? s[1] : String(it.typeCode || "").trim() || "No category"; };
// The filter of the receivables: first Expected soon (collectable, without LC goods that are not here yet) / Collectable / Not collectable / Everything, then any number of categories in it (none pressed = all of them). st = { view, cats }
export const VIEWS = [["near", "Expected soon"], ["yes", "Collectable"], ["no", LOST], ["all", "Everything"]];
const inV = (map, v, it) => v === "near" ? !noCollect(map, it) && !lcEarly(it) : v === "all" || (v === "no") === noCollect(map, it);
export const newFilter = (view) => ({ view: view || "near", cats: [] });
export const inFilter = (map, st, it, cat = catOf) => inV(map, st.view, it) && (!st.cats.length || st.cats.includes(cat(it)));
export function setFilter(st, d) { const k = d.slice(0, 2), x = d.slice(2); if (k === "v|") { st.view = x; st.cats = []; } else if (!x) st.cats = []; else st.cats = st.cats.includes(x) ? st.cats.filter((q) => q !== x) : [...st.cats, x]; }
// cat = how a line's category is named; views false = only the categories (payables)
export function catBar({ items, map, left, st, act, attr, show, esc, cat = catOf, views = true }) {
  const n = (l) => `${l.length} · ${show(Math.round(sum(l, left))) || 0}`, chip = (d, on, label, l) => `<button type="button" class="xl-seg grp${on ? " on" : ""}" aria-pressed="${on}" data-cf="${act}" data-${attr}="${esc(d)}"><span>${esc(label)}</span><small>${n(l)}</small></button>`;
  const mine = items.filter((i) => inV(map, st.view, i)), cats = new Map(); for (const i of mine) { const k = cat(i); (cats.get(k) || cats.set(k, []).get(k)).push(i); }
  const at = ([k, l]) => { const s = STAGES.findIndex((x) => x[1] === k); return isOwn(l[0]) ? 90 : s >= 0 ? 10 + s : 0; }, list = [...cats].sort((a, b) => at(a) - at(b) || sum(b[1], left) - sum(a[1], left));
  return `${!views ? "" : `<div class="grp-bar" role="group" aria-label="What to show">${VIEWS.map(([v, l]) => chip("v|" + v, st.view === v, l, items.filter((i) => inV(map, v, i)))).join("")}</div>`}
    <div class="grp-bar sub" role="group" aria-label="Categories, press one or more"><span class="small muted">Categories, press one or more</span>${list.map(([k, l]) => chip("c|" + k, st.cats.includes(k), k, l)).join("")}${st.cats.length ? `<button type="button" class="lnk" data-cf="${act}" data-${attr}="c|">Show all of them</button>` : ""}</div>`;
}
