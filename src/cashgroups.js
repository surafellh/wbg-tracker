// What a line's category means for the plan. The category column of the units' Excel is used as it is.
//  - Sister companies and related parties: never in a weekly plan; at the bottom of the receivables and out of the total unless asked for.
//  - LC trade: the money comes only after the goods do. Until finance marks the line "at customs" or "in stock" it is kept two months ahead of the current week, whatever date it has, and is not in a weekly plan.
//  - Not collectable (marked by hand, stored as group A): not expected.
import { sum, weekStart, dateOf } from "./cashcalc.js";
const nm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const isOwn = (it) => /^(rp$|sister|related)/.test(nm(it.typeCode));
// [stage, short label, the category as finance writes it]
export const STAGES = [["wait", "LC, to be opened", "LC / Trade (Lc to be open (Proforma based))"], ["open", "LC, opened and processing", "LC / Trade (Opened & Processing)"], ["customs", "LC, at customs", "LC / Trade (At Customs)"], ["stock", "LC, in stock", "LC / Trade (Stock Received)"]];
export function lcStage(it) {
  const n = nm(it.typeCode); if (it.kind !== "in" || !/^(lc|l c)\b/.test(n)) return "";
  return /stock|received/.test(n) ? "stock" : /custom/.test(n) ? "customs" : /processing|opened/.test(n) ? "open" : "wait";
}
export const lcEarly = (it) => ["wait", "open"].includes(lcStage(it));
const rank = (it) => STAGES.findIndex((s) => s[0] === lcStage(it));
// marked further along in the app than in the unit's Excel: the app's stage and date stay
export const stageAhead = (it, file) => rank(file) >= 0 && rank(it) >= 2 && rank(it) > rank(file);
// two months after the Monday of this week
export function rollDate(today) { const [y, m, d] = weekStart(today).split("-").map(Number), last = new Date(Date.UTC(y, m + 2, 0)).getUTCDate(); return new Date(Date.UTC(y, m + 1, Math.min(d, last))).toISOString().slice(0, 10); }
export const dueOf = (it, today) => { const d = dateOf(it, today); if (!lcEarly(it) || (it.status && it.status !== "open")) return d; const r = rollDate(today); return d > r ? d : r; };

export const groupMap = (rows) => new Map((rows || []).filter((r) => r.grp).map((r) => [r.itemId, r.grp]));
export const isLost = (map, it) => map.get(it.id) === "A";
export const LOST = "Not collectable";
// why a line cannot be put in a weekly plan ("" = it can)
export const notPlanned = (it, map) => (isOwn(it) ? "sister companies and related parties are not planned" : lcEarly(it) ? "LC goods are not here yet. Mark it at customs or in stock first" : isLost(map, it) ? "it is marked Not collectable" : "");

export const catOf = (it) => { const s = STAGES.find((x) => x[0] === lcStage(it)); return s ? s[1] : String(it.typeCode || "").trim() || "No category"; };
// f: "" = everything (own companies only when asked for), "!" = not collectable, or a category
export const inCat = (map, f, it, own) => (f === "!" ? isLost(map, it) : f ? catOf(it) === f : own || !isOwn(it));
// the filter at the top: every category with its number of lines and amount, and the tick for sister companies and related parties
export function catBar({ items, map, left, on, own, act, attr, ownAct, show, esc }) {
  const n = (l) => `${l.length} · ${show(Math.round(sum(l, left))) || 0}`, chip = (f, label, l) => `<button type="button" class="xl-seg grp${on === f ? " on" : ""}" aria-pressed="${on === f}" data-cf="${act}" data-${attr}="${esc(f)}"><span>${esc(label)}</span><small>${n(l)}</small></button>`;
  const cats = new Map(); for (const i of items) { const k = catOf(i); (cats.get(k) || cats.set(k, []).get(k)).push(i); }
  const at = ([k, l]) => { const s = STAGES.findIndex((x) => x[1] === k); return isOwn(l[0]) ? 90 : s >= 0 ? 10 + s : 0; }, list = [...cats].sort((a, b) => at(a) - at(b) || sum(b[1], left) - sum(a[1], left)), mine = items.filter(isOwn), lost = items.filter((i) => isLost(map, i));
  return `<div class="grp-bar" role="group" aria-label="Show one category">${chip("", "All", items.filter((i) => own || !isOwn(i)))}${list.map(([k, l]) => chip(k, k, l)).join("")}${lost.length || on === "!" ? chip("!", LOST, lost) : ""}</div>${mine.length ? `<label class="grp-own small"><input type="checkbox" data-cfc="${ownAct}" ${own ? "checked" : ""}> Show sister companies and related parties and count them in the total <span class="muted">(${n(mine)})</span></label>` : ""}`;
}
