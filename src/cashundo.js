// Cash flow: undo. Every save, removal or upload is remembered as it was before, so the last ones can be put back in one click.
// The recorder sits between the screens and the database calls: it keeps the first state of each row a save touches.
const TBL = { saveCfItem: "cf_items", saveCfLog: "cf_log", saveCfBank: "cf_bank", saveCfWeek: "cf_week_lines" };
export function createUndo({ S, api, auth, itemRow, logRow }) {
  S.undos = []; let batch = null;
  const rows = { cf_items: () => S.items, cf_log: () => S.log, cf_bank: () => S.bank, cf_week_lines: () => S.week };
  const find = (t, r) => t === "cf_bank" ? S.bank.find((b) => (r.id && b.id === r.id) || (b.unit === r.unit && b.day === r.day && b.bank === r.bank)) : t === "cf_week_lines" ? S.week.find((w) => (r.id && w.id === r.id) || (r.itemId && w.unit === r.unit && w.week === r.week && w.itemId === r.itemId)) : r.id ? rows[t]().find((x) => x.id === r.id) : null;
  const note = (t, id, old, how) => { if (!batch || !id) return; const k = t + "|" + id, e = batch.get(k); if (e) e[how] = true; else batch.set(k, { t, id, old: old ? { ...old } : null, [how]: true }); };
  const wrapped = () => { const a = api(); return new Proxy(a, { get(o, name) {
    if (TBL[name]) return async (au, row) => { const t = TBL[name], old = find(t, row), res = await o[name](au, row); if (!(res && res.error)) note(t, (old && old.id) || (res && res.id) || row.id, old, "saved"); return res; };
    if (name === "deleteCf") return async (au, t, id) => { const old = rows[t] && rows[t]().find((x) => x.id === id), res = await o.deleteCf(au, t, id); if (!(res && res.error)) note(t, id, old, "gone"); return res; };
    const v = o[name]; return typeof v === "function" ? v.bind(o) : v; } }); };
  const start = () => { batch = new Map(); }, stop = (label) => { const b = batch; batch = null; if (b && b.size) push(label, { rows: [...b.values()], at: new Date().toISOString() }); };
  const push = (label, x) => { S.undos.push({ label, t: performance.now(), ...x }); if (S.undos.length > 20) S.undos.shift(); S.said = true; };
  async function back(u) {
    const o = api(), A = auth(), me = String(A.name || "").trim();
    if (u.steps) { for (const f of [...u.steps].reverse()) { const r = await f(); if (r && r.error) return r; } return { ok: true }; }
    // someone else worked on the same row since: leave it alone
    for (const e of u.rows) { const now = rows[e.t]().find((x) => x.id === e.id); if (now && now.updatedBy && now.updatedBy !== me && String(now.updatedAt) > u.at) return { stop: `${now.updatedBy} changed ${now.party || now.bank || "this row"} after you. It was not undone.` }; }
    for (const e of [...u.rows].reverse()) {
      let r = null;
      if (!e.old) { if (!e.gone) r = await o.deleteCf(A, e.t, e.id); }
      else if (e.t === "cf_items" || e.t === "cf_log") { if (e.gone) { r = await o.restoreCf(A, e.t, e.id); if (r && r.error) return r; } if (e.saved) r = e.t === "cf_items" ? await o.saveCfItem(A, itemRow(e.old, "Undone")) : await o.saveCfLog(A, { ...logRow(e.old), src: "Undone" }); }
      else if (e.t === "cf_bank") { const b = e.old; r = await o.saveCfBank(A, { unit: b.unit, day: b.day, bank: b.bank, opening: b.opening, inflow: b.inflow, outflow: b.outflow, closing: b.closing, note: b.note || "" }); }
      else r = await o.saveCfWeek(A, { ...e.old, rolled: !!e.old.rolled });
      if (r && r.error) return r;
    }
    return { ok: true };
  }
  return { wrapped, start, stop, push, back };
}
