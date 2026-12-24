// Groups of receivables, set by hand (tick lines in Account receivable). A group changes no amount; it is for sorting out and filtering.
import { sum } from "./cashcalc.js";
export const GROUPS = [["A", "Not collectable"], ["B", "Goods in transit"], ["C", "In stock"], ["D", "Invoiced"], ["E", "Maintenance and advance collection"]];
export const groupName = (g) => { const x = GROUPS.find((q) => q[0] === g); return x ? `${x[0]}. ${x[1]}` : ""; };
export const groupMap = (rows) => new Map((rows || []).filter((r) => r.grp).map((r) => [r.itemId, r.grp]));
// f: "" = all, "-" = no group yet, or a letter
export const inGroup = (map, f, id) => !f || (f === "-" ? !map.get(id) : map.get(id) === f);
// the filter at the top: every group with its number of lines and amount
export function groupBar({ items, map, left, on, act, attr, show, esc }) {
  const chip = (f, label) => { const l = items.filter((i) => inGroup(map, f, i.id)); return `<button type="button" class="xl-seg grp${on === f ? " on" : ""}" aria-pressed="${on === f}" data-cf="${act}" data-${attr}="${f}"><span>${esc(label)}</span><small>${l.length} · ${show(Math.round(sum(l, left))) || 0}</small></button>`; };
  return `<div class="grp-bar" role="group" aria-label="Show one group">${chip("", "All")}${GROUPS.map(([g]) => chip(g, groupName(g))).join("")}${chip("-", "No group yet")}</div>`;
}
