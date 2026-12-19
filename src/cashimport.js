// Import finance's daily cash files (Wagwago_Cash_Flow dd mm yy.xlsx, or a zip of them) into the daily log and the bank page.
// Nothing is saved until the preview is confirmed. What is saved goes through the same functions as the daily upload, so Reconcile, the Summary and the 13-week page all see it.
import { parseDaily, planAll, shortBank, matchBank, XFER } from "./cashimportcalc.js";
import { num, sum, MONTHS } from "./cashcalc.js";

const dLong = (iso) => { if (!iso) return "?"; const [y, m, d] = iso.split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };

export function createImport(h, T) {
  const { S, c, esc } = h, A = h.A, plain = h.plain;
  const unitsOk = () => h.writableUnits();
  const defaultUnit = () => { const u = unitsOk(); return u.includes("wagwago-electric") ? "wagwago-electric" : u[0] || ""; };
  const known = (unit) => h.knownBanks(unit).map((name) => ({ name, inTerms: null, outTerms: null }));
  const appBank = (unit, name) => { const k = known(unit), m = k.length ? matchBank(shortBank(name), k, 0, "in") : null; return m ? m.name : shortBank(name); };
  const replan = () => {
    const im = T.imp; if (!im) return;
    im.plans = planAll(im.files, { unit: im.unit, items: S.items, log: S.log, bank: h.realBank(), types: S.types });
    for (const p of im.plans) for (const r of p.rows) { if (r.typeCode && r.typeCode !== XFER && !S.types.some((t) => t.code === r.typeCode)) r.typeCode = ""; }
    const old = im.keep || {}; for (const p of im.plans) { for (const r of p.rows) if (old[r.id]) Object.assign(r, old[r.id]); for (const b of p.bankRows) if (old[b.id]) Object.assign(b, old[b.id]); }
  };
  const remember = () => { const im = T.imp, k = {}; for (const p of im.plans) { for (const r of p.rows) k[r.id] = { include: r.include, itemId: r.itemId }; for (const b of p.bankRows) k[b.id] = { include: b.include }; } im.keep = k; };

  async function onFiles(list) {
    const files = [...list]; if (!files.length) return; if (!unitsOk().length) { c.toast("You cannot edit any unit's cash flow"); return; }
    if (!c.libsReady("xlsx")) return; const X = c.XLSX(), parsed = [], bad = [];
    const readOne = (buf, name) => { try { const wb = X.read(buf, { type: "array" }); if (!wb.SheetNames.some((s) => /^bank positions/i.test(s))) { bad.push(`${name}: no Bank Positions sheet`); return; } parsed.push(parseDaily(X, wb, name)); } catch (e) { bad.push(`${name}: could not be read`); } };
    for (const f of files) {
      if (/\.zip$/i.test(f.name)) { try { const JSZip = (await import("jszip")).default, z = await JSZip.loadAsync(await f.arrayBuffer()); for (const e of Object.values(z.files)) if (!e.dir && /\.xlsx?$/i.test(e.name) && !/^__MACOSX|\/~\$|^~\$/.test(e.name)) readOne(await e.async("arraybuffer"), e.name.split("/").pop()); } catch (e) { bad.push(`${f.name}: could not open the zip`); } }
      else readOne(await f.arrayBuffer(), f.name);
    }
    if (!parsed.length) { c.toast(bad[0] || "No daily cash file found"); return; }
    T.imp = { files: parsed, unit: defaultUnit(), plans: [], bad, keep: {} }; replan(); if (S.view !== "t13") S.view = "enter"; c.render();
  }

  const shortB = (n) => esc(shortBank(n || "") || "no bank");
  const tag = (t, cls) => `<span class="tag${cls ? " " + cls : ""}">${esc(t)}</span>`;
  function renderPanel() {
    const im = T.imp; if (!im) return "";
    const cnt = importCounts(im);
    const fileBlock = (p) => {
      const rows = p.rows.map((r) => {
        const opts = r.type === "pay" ? `<select data-cfc="t13imp-item" data-id="${esc(r.id)}"><option value="">No line (unplanned)</option>${(r.options || []).map((o) => `<option value="${esc(o.id)}" ${o.id === r.itemId ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>` : "";
        const note = r.type === "xfer" ? tag("Transfer") : r.review ? tag("Check", "warn") : r.dupe ? tag("Already recorded") : "";
        return `<tr class="${r.dupe ? "muted" : ""}"><td><input type="checkbox" data-cfc="t13imp-inc" data-id="${esc(r.id)}" ${r.include ? "checked" : ""} aria-label="Import this row"></td><td>${r.kind === "in" ? "In" : "Out"}</td><td>${shortB(r.bank)}</td><td>${esc(r.party || "")}<div class="small muted">${esc(r.description || "")}</div></td><td class="num">${plain(r.amount)}</td><td class="small">${esc(r.typeCode || "")}</td><td>${opts}</td><td>${note}</td></tr>`;
      }).join("");
      const banks = p.bankRows.filter((b) => !b.baseline);
      return `<div class="cf-sub-card"><h4 style="margin-top:14px">${esc(dLong(p.day))} <span class="muted">· ${esc(p.name)}</span></h4>
        ${p.warn.map((w) => `<div class="cf-note warn">${esc(w)}</div>`).join("")}${p.ignored.map((w) => `<div class="small muted">${esc(w)}</div>`).join("")}${(p.notes || []).map((w) => `<div class="small muted">${esc(w)}</div>`).join("")}
        ${rows ? `<div class="scroll"><table class="cf-table"><thead><tr><th></th><th></th><th>Bank</th><th>Who / what</th><th class="num">Amount</th><th>Type</th><th>Take off this line</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="small muted">No cash moved this day.</div>'}
        <div class="small muted">Bank page: ${banks.length ? banks.map((b) => `${esc(shortBank(b.bank))} in ${plain(b.in)} out ${plain(b.out)}${b.flags.length ? ` <b class="neg">(${esc(b.flags.join("; "))})</b>` : ""}`).join(" · ") : "no bank movement"}${p.bankRows.some((b) => b.baseline) ? ` · ${p.bankRows.filter((b) => b.baseline).length} opening balances to start from` : ""}</div></div>`;
    };
    return `<section class="cf-card"><div class="cf-split"><h3>Import daily files</h3><span class="cf-group"><button class="btn small ghost" data-cf="t-imp-x">Cancel</button></span></div>
      <div class="small muted">${im.files.length} file${im.files.length > 1 ? "s" : ""} read. Bank-to-bank transfers are kept apart from collections and payments, old rows in the Daily Collection sheet are left out, and a payment is taken off an open line only where you accept the match. Nothing is saved yet.</div>
      <div class="cf-filters"><label class="small muted">Unit <select data-cfc="t13imp-unit">${unitsOk().map((u) => `<option value="${esc(u)}" ${u === im.unit ? "selected" : ""}>${esc(h.uname(u))}</option>`).join("")}</select></label></div>
      ${im.bad.map((b) => `<div class="cf-note warn">${esc(b)}</div>`).join("")}${im.plans.map(fileBlock).join("")}
      <div class="toolbar"><button class="btn primary" data-cf="t-imp-go" ${cnt.logs + cnt.banks ? "" : "disabled"}>Import ${cnt.logs} movement${cnt.logs === 1 ? "" : "s"} and ${cnt.banks} bank day${cnt.banks === 1 ? "" : "s"}</button> <span class="small muted">${cnt.linked} taken off open lines. You can undo right after.</span></div></section>`;
  }
  const importCounts = (im) => ({ logs: sum(im.plans, (p) => p.rows.filter((r) => r.include && !r.dupe).length), banks: sum(im.plans, (p) => p.bankRows.filter((b) => b.include && !b.dupe).length), linked: sum(im.plans, (p) => p.rows.filter((r) => r.include && !r.dupe && r.itemId).length) });

  function onControl(el) {
    const im = T.imp; if (!im) return; const k = el.dataset.cfc, id = el.dataset.id;
    if (k === "t13imp-unit") { im.unit = el.value; im.keep = {}; replan(); return; }
    remember();
    for (const p of im.plans) { const r = p.rows.find((x) => x.id === id); if (!r) continue;
      if (k === "t13imp-inc") r.include = el.checked; else if (k === "t13imp-item") r.itemId = el.value; }
    remember();
  }

  async function go() {
    const im = T.imp; if (!im) return; remember(); const unit = im.unit, A_ = A(), undo = [], touched = new Map(); let nLog = 0, nBank = 0, nLink = 0; const notes = [];
    await h.run(async () => {
      for (const p of im.plans) {
        for (const r of p.rows) {
          if (!r.include || r.dupe) continue; const it = r.itemId ? S.items.find((q) => q.id === r.itemId) : null, bank = r.bank ? appBank(unit, r.bank) : h.lastBank(unit, r.kind);
          if (!bank) { notes.push(`${p.name}: “${r.party || r.description}” has no bank, not saved.`); continue; }
          const res = await c.api().saveCfLog(A_, { unit, day: r.day, kind: r.kind, bank, amount: r.amount, currency: "ETB", party: r.party || "", description: r.description || "", typeCode: (it && it.typeCode) || r.typeCode || "", itemId: it ? it.id : "", itemCode: it ? it.code || "" : "", note: "Imported from " + p.name + (r.line ? ", row " + r.line : ""), fxRate: "" });
          if (res && res.error) return res; nLog++; if (it) { nLink++; touched.set(it.id, r.day); }
          undo.push(async () => { const d = await c.api().deleteCf(A_, "cf_log", res.id); if (d && d.error) return d; return it ? h.syncLine(it.id, 0, null, res.id) : d; });
        }
        for (const b of p.bankRows) {
          if (!b.include || b.dupe) continue; const bank = appBank(unit, b.bank), saved = S.bank.find((q) => q.unit === unit && q.bank === bank && q.day === p.day);
          const res = await c.api().saveCfBank(A_, { unit, day: p.day, bank, opening: b.opening, inflow: b.in, outflow: b.out, closing: b.closing }); if (res && res.error) return res; nBank++;
          if (saved) { const sv = { unit, day: p.day, bank, opening: num(saved.opening), inflow: num(saved.inflow), outflow: num(saved.outflow), closing: num(saved.closing) }; undo.push(() => c.api().saveCfBank(A_, sv)); } else undo.push(() => c.api().deleteCf(A_, "cf_bank", res.id));
        }
      }
      for (const [id, day] of touched) { const e = await h.syncLine(id, 0, day); if (e && e.error) return e; }
      return { ok: true };
    });
    const lines = [nLog ? `Collections and payments: <b>${nLog}</b> movement${nLog > 1 ? "s" : ""} recorded${nLink ? `, <b>${nLink}</b> taken off open lines` : ""}.` : "", nBank ? `Bank: <b>${nBank}</b> bank day${nBank > 1 ? "s" : ""} saved.` : ""].filter(Boolean);
    if (!lines.length) lines.push("Nothing new to save.");
    const check = im.plans.flatMap((p) => p.warn.map((w) => `${dLong(p.day)}: ${w}`)); if (check.length) notes.push("Check these in the files (they are not fixed by the import):", ...check);
    if (undo.length) S.uu = { label: "The daily import", steps: undo }; T.imp = null; S.m = { type: "result", title: "Import finished", lines, notes }; h.drawModal();
  }

  async function onAction(el) {
    const x = el.dataset.cf;
    if (x === "t-imp-pick") { const i = document.getElementById("cfImportDaily"); if (i) i.click(); }
    else if (x === "t-imp-x") { T.imp = null; c.render(); }
    else if (x === "t-imp-go") await go();
  }
  return { renderPanel, onControl, onAction, onFiles };
}
