// A calendar that opens under a date cell. The date can still be typed in the cell; picking a day, or "Next week / 2 / 3 / 4 weeks", fills it in.
import { addDays, weekStart, MONTHS } from "./cashcalc.js";
const ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
const mini = (iso) => { const [, m, d] = iso.split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };

// the same weekday, k weeks after the week the line is in now
export const inWeeks = (base, due, k) => addDays(base, 7 * k + (ok(due) ? (new Date(due + "T00:00:00Z").getUTCDay() + 6) % 7 : 4));

export function createCalendar({ today, onPick }) {
  let box = null, cell = null, ym = "", opt = {};
  const close = () => { if (box) box.remove(); box = null; cell = null; };
  function draw() {
    const [y, m] = ym.split("-").map(Number), pad = (new Date(ym + "-01T00:00:00Z").getUTCDay() + 6) % 7, n = new Date(Date.UTC(y, m, 0)).getUTCDate(), sel = cell.value.trim(), go = (k) => new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 7);
    const days = Array.from({ length: n }, (_, i) => { const d = `${ym}-${String(i + 1).padStart(2, "0")}`; return `<button type="button" tabindex="-1" class="wk-cal-d${d === sel ? " on" : ""}${d === today() ? " today" : ""}" data-d="${d}" ${opt.max && d > opt.max ? "disabled" : ""}>${i + 1}</button>`; }).join("");
    box.innerHTML = `${opt.move ? `<div class="xl-mv"><span class="small muted">Move to</span>${[1, 2, 3, 4].map((k) => { const d = inWeeks(opt.move, opt.due, k); return `<button type="button" tabindex="-1" class="btn small" data-d="${d}">${k === 1 ? "Next week" : k + " weeks"}<small>${mini(d)}</small></button>`; }).join("")}</div>` : ""}
      <div class="wk-cal-h"><button type="button" tabindex="-1" class="btn small" data-m="${go(-1)}" aria-label="Previous month">‹</button><b>${MONTHS[m - 1]} ${y}</b><button type="button" tabindex="-1" class="btn small" data-m="${go(1)}" aria-label="Next month">›</button></div>
      <div class="wk-cal-g">${["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((x) => `<span class="small muted">${x}</span>`).join("")}${"<span></span>".repeat(pad)}${days}</div><div class="small muted">Or type it: 2027-01-20 or 20/1/2027</div>`;
  }
  function place() { const r = cell.getBoundingClientRect(), h = box.offsetHeight, w = box.offsetWidth; box.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px"; box.style.top = (r.bottom + h + 6 > innerHeight && r.top > h + 6 ? r.top - h - 4 : Math.max(8, Math.min(r.bottom + 4, innerHeight - h - 8))) + "px"; }
  function open(el, o) {
    if (cell === el && box) return; close(); cell = el; opt = o || {}; ym = (ok(el.value) && (!opt.move || el.value >= today()) ? el.value : today()).slice(0, 7);
    box = document.createElement("div"); box.className = "xl-cal"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Choose a date");
    box.addEventListener("mousedown", (e) => e.preventDefault());   // the cell keeps the cursor, so typing goes on
    box.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.m) { ym = b.dataset.m; draw(); place(); } else if (b.dataset.d) { const c = cell; c.value = b.dataset.d; close(); onPick(c); } });
    document.body.append(box); draw(); place();
  }
  const follow = (iso) => { if (box && ok(iso)) { ym = iso.slice(0, 7); draw(); const b = box.querySelector(`.wk-cal-d[data-d="${iso}"]`); if (b) { box.querySelectorAll(".wk-cal-d.on").forEach((x) => x.classList.remove("on")); b.classList.add("on"); } } };
  return { open, close, follow, isOpen: () => !!box };
}
