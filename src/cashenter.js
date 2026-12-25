// Cash flow, "Enter data": the units' six sheets (cashgrid.js) with the upload of their Excel on top (cashimport.js).
import { addDays, MONTHS } from "./cashcalc.js";
const dMini = (iso) => { const [, m, d] = String(iso).slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };

export function createEnter(h) {
  const { S, c, esc } = h;
  // days of the last two weeks without a bank report, for one unit (Sundays are not counted)
  function missingDays() {
    const w = h.writableUnits(), u = S.scope !== "all" && w.includes(S.scope) ? S.scope : w.length === 1 ? w[0] : ""; if (!u) return [];
    const have = new Set(S.bank.filter((b) => b.unit === u).map((b) => b.day)), first = [...have].sort()[0], out = []; if (!first) return [];
    for (let k = 14; k >= 1; k--) { const d = addDays(c.todayIso, -k); if (d >= first && !have.has(d) && new Date(d + "T00:00:00Z").getUTCDay() !== 0) out.push(d); }
    return out;
  }
  function renderEnter() {
    const miss = missingDays();
    return `<div class="cf-body"><div class="xl-top"><button class="btn small" data-cf="t-imp-pick">Upload the unit's Excel</button><input type="file" id="cfImportDaily" accept=".xlsx,.xls,.zip" multiple hidden><button class="btn small" data-cf="g-xl">Download to Excel</button>${h.regular.button()}${h.types.button()}${h.remind.button()}${miss.length ? `<span class="small neg">No bank balance for ${miss.map((d) => esc(dMini(d))).join(", ")}</span>` : ""}</div>${h.grid.dlPanel()}${h.regular.panel()}${h.types.panel()}${h.remind.panel()}${h.ask.panel()}${h.imp.renderPanel()}${h.grid.render()}</div>`;
  }
  return { renderEnter };
}
