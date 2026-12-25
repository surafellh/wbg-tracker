// Import finance's daily cash files (Wagwago_Cash_Flow dd mm yy.xlsx, or a zip of them) into the daily log and the bank page.
// and what still remains in its Account Receivables and Account Payables sheets. Units send only the remaining balances, or leave a finished line out:
// the import compares them with the saved lines and records the difference. Nothing is saved until the preview is confirmed, and it can be undone.
import { parseDaily, planAll, shortBank, matchBank, XFER } from "./cashimportcalc.js";
import { num, sum, MONTHS, addDays, weekStart } from "./cashcalc.js";
import { compareBalances, amountFor, originalOf, r2, matchTaken, weekPlan, laterDate, leaveDeleted } from "./cashlines.js";

const dLong = (iso) => { if (!iso) return "?"; const [y, m, d] = iso.split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };

export function createImport(h, T) {
  const { S, c, esc } = h, A = h.A, plain = h.plain;
  const unitsOk = () => h.writableUnits();
  const defaultUnit = () => { const u = unitsOk(); if (S.scope !== "all" && u.includes(S.scope)) return S.scope; return u.includes("wagwago-electric") ? "wagwago-electric" : u[0] || ""; };
  const known = (unit) => h.knownBanks(unit).map((name) => ({ name, inTerms: null, outTerms: null }));
// the app's name for a bank of the file: the same name, or the same name with a typo. "Dashen Bank" and "Dashen Bank 2" stay two accounts.
  const words = (x) => shortBank(x).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && w !== "bank").length;
  const appBank = (unit, name) => { const k = known(unit), s = shortBank(name).replace(/^(.*\D)[\s-]+1$/, (all, x) => (k.find((b) => b.name.toLowerCase().replace(/\s*bank$/, "") === x.trim().toLowerCase().replace(/\s*bank$/, "")) || { name: all }).name), same = k.find((x) => x.name.toLowerCase() === s.toLowerCase()); if (same) return same.name; const c = k.filter((x) => words(x.name) === words(s)), m = c.length ? matchBank(s, c, 0, "in") : null;
    // the file lists both names: two accounts, however alike ("Hibret Bank" and "Hbret BANK")
    const inFile = m && T.imp && T.imp.files.some((f) => f.banks.some((b) => shortBank(b.name).toLowerCase() === m.name.toLowerCase())); return m && !inFile ? m.name : s; };
  const replan = () => {
    const im = T.imp; if (!im) return;
    im.plans = planAll(im.files, { unit: im.unit, items: S.items, log: S.log, bank: h.realBank(), types: S.types, bankName: (b) => (b ? appBank(im.unit, b) : "") });
    for (const p of im.plans) for (const r of p.rows) { if (r.typeCode && r.typeCode !== XFER && !S.types.some((t) => t.active && t.code === r.typeCode)) r.typeCode = ""; }
    // the balances of the newest file only: an older file would bring paid lines back
    const f = im.plans.length ? im.files.slice().sort((a, b) => (a.day || "").localeCompare(b.day || "")).filter((x) => x.ar || x.ap).pop() : null, was = im.bal ? { ar: im.bal.ar && im.bal.ar.on, ap: im.bal.ap && im.bal.ap.on } : {};
    const newest = S.bank.concat(S.log).filter((x) => x.unit === im.unit).reduce((m, x) => (x.day > m ? x.day : m), ""), stale = f && f.day && f.day < newest && S.items.some((i) => i.unit === im.unit) ? newest : "";
    im.bal = f ? { name: f.name, day: f.day, stale, ...Object.fromEntries([["ar", "in"], ["ap", "out"]].map(([k, kind]) => [k, f[k] ? { bad: f[k].bad, ...leaveDeleted(compareBalances(f[k].rows, S.items, S.log, im.unit, kind), S.itemsAll, im.unit, kind), on: was[k] === undefined ? !stale && f[k].rows.length > 0 : was[k] } : null])) } : null;
    // With the accounts pages in the file, payments are matched afterwards by what really came off each line (matchTaken), not by a guess on the words.
    if (im.bal && im.bal.ap && im.bal.ap.on) for (const p of im.plans) for (const r of p.rows) r.itemId = "";
    const old = im.keep || {}; for (const p of im.plans) { for (const r of p.rows) if (old[r.id]) Object.assign(r, old[r.id]); for (const b of p.bankRows) if (old[b.id]) Object.assign(b, old[b.id]); }
  };
  const remember = () => { const im = T.imp, k = {}; for (const p of im.plans) { for (const r of p.rows) k[r.id] = { include: r.include, itemId: r.itemId }; for (const b of p.bankRows) k[b.id] = { include: b.include }; } im.keep = k; };

  async function onFiles(list) {
    const files = [...list]; if (!files.length) return; if (!unitsOk().length) { c.toast("You cannot edit any unit's cash flow"); return; }
    if (!c.libsReady("xlsx")) return; const X = c.XLSX(), parsed = [], bad = [];
    const readOne = (buf, name) => { try { const wb = X.read(buf, { type: "array" }); if (!wb.SheetNames.some((s) => /^(bank positions|daily (collection|payment))|receivable|payable/i.test(s))) { bad.push(`${name}: none of the cash sheets were found (Daily Collection, Daily Payment, Bank Positions, Account Receivables, Account Payables)`); return; } parsed.push(parseDaily(X, wb, name)); } catch (e) { bad.push(`${name}: could not be read`); } };
    for (const f of files) {
      if (/\.zip$/i.test(f.name)) { try { const JSZip = (await import("jszip")).default, z = await JSZip.loadAsync(await f.arrayBuffer()); for (const e of Object.values(z.files)) if (!e.dir && /\.xlsx?$/i.test(e.name) && !/^__MACOSX|\/~\$|^~\$/.test(e.name)) readOne(await e.async("arraybuffer"), e.name.split("/").pop()); } catch (e) { bad.push(`${f.name}: could not open the zip`); } }
      else readOne(await f.arrayBuffer(), f.name);
    }
    if (!parsed.length) { c.toast(bad[0] || "No daily cash file found"); return; }
    T.imp = { files: parsed, unit: defaultUnit(), plans: [], bad, keep: {} }; replan(); S.view = "enter"; c.render();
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
    return `<section class="cf-card"><div class="cf-split"><h3>Upload the unit's Excel</h3><span class="cf-group"><button class="btn small ghost" data-cf="t-imp-x">Cancel</button></span></div>
      <div class="small muted">${im.files.length} file${im.files.length > 1 ? "s" : ""} read. Bank-to-bank transfers are kept apart from collections and payments, rows carried over from an earlier file count once, and payments are matched with what came off the accounts pages. Nothing is saved yet.</div>
      <div class="cf-filters"><label class="small muted">Unit <select data-cfc="t13imp-unit">${unitsOk().map((u) => `<option value="${esc(u)}" ${u === im.unit ? "selected" : ""}>${esc(h.uname(u))}</option>`).join("")}</select></label></div>
      ${im.bad.map((b) => `<div class="cf-note warn">${esc(b)}</div>`).join("")}${balBlock(im)}${im.plans.map(fileBlock).join("")}
      <div class="toolbar"><button class="btn primary" data-cf="t-imp-go" ${cnt.logs + cnt.banks + balCount(im) ? "" : "disabled"}>Import ${cnt.logs} movement${cnt.logs === 1 ? "" : "s"} , ${cnt.banks} bank balance${cnt.banks === 1 ? "" : "s"} and ${balCount(im)} line change${balCount(im) === 1 ? "" : "s"}</button> <span class="small muted">${cnt.linked} taken off open lines. You can undo right after.</span></div></section>`;
  }
  const ACT = { lower: "Lowered", clear: "Finished (not in the file any more)", add: "New", raise: "Raised", date: "New details", same: "No change" };
  function balBlock(im) {
    const b = im.bal; if (!b) return "";
    return `<h4>What remains, from ${esc(b.name)}</h4>${b.stale ? `<div class="cf-note warn">This file is older than the last day already entered (${esc(dLong(b.stale))}). Its balances are left out unless you tick them.</div>` : ""}` + [["ar", "Account receivable"], ["ap", "Account payable"]].map(([k, label]) => {
      const x = b[k]; if (!x) return ""; const n = (a) => x.rows.filter((r) => r.act === a), show = ["clear", "lower", "raise", "add", "date"].flatMap(n), open = im.open === k, big = n("clear").length > 5 && n("clear").length > x.rows.length / 3;
      return `<div class="cf-sub-card"><label><input type="checkbox" data-cfc="t13imp-bal" data-id="${k}" ${x.on ? "checked" : ""}> <b>${label}</b></label> <span class="small muted">${["add", "lower", "clear", "raise", "date", "same"].filter((a) => n(a).length).map((a) => `${n(a).length} ${ACT[a].toLowerCase()}`).join(" · ") || "no lines"}</span> ${show.length ? `<button class="lnk" data-cf="t-imp-show" data-v="${k}">${open ? "Hide" : "Show"} the lines</button>` : ""}
        ${big ? `<div class="cf-note warn">${n("clear").length} saved lines are not in this file and would be marked as finished. Check that the sheet is complete.</div>` : ""}${x.out.length ? `<div class="small muted">Not added again, because you deleted ${x.out.length > 1 ? "them" : "it"} here: ${esc(x.out.map((r) => `${r.r.party} ${plain(r.to)}`).join(", "))}</div>` : ""}${x.bad.map((w) => `<div class="small neg">${esc(w)}</div>`).join("")}
        ${open ? `<div class="scroll"><table class="cf-table"><thead><tr><th>Change</th><th>Who</th><th class="num">Saved</th><th class="num">In the file</th></tr></thead><tbody>${show.map((r) => { const q = r.r || r.it; return `<tr><td class="small">${ACT[r.act]}</td><td>${esc(q.party)}<div class="small muted">${esc([q.ref, q.description, r.r && r.r.expected].filter(Boolean).join(" · "))}</div></td><td class="num">${r.from === undefined ? "" : plain(r.from)}</td><td class="num">${plain(r.to)}</td></tr>`; }).join("")}</tbody></table></div>` : ""}</div>`; }).join("");
  }
  const balCount = (im) => (im.bal ? sum(["ar", "ap"], (k) => (im.bal[k] && im.bal[k].on ? im.bal[k].rows.filter((r) => r.act !== "same").length : 0)) : 0);
  const importCounts = (im) => ({ logs: sum(im.plans, (p) => p.rows.filter((r) => r.include && !r.dupe).length), banks: sum(im.plans, (p) => p.bankRows.filter((b) => b.include && !b.dupe).length), linked: sum(im.plans, (p) => p.rows.filter((r) => r.include && !r.dupe && r.itemId).length) });

  function onControl(el) {
    const im = T.imp; if (!im) return; const k = el.dataset.cfc, id = el.dataset.id;
    if (k === "t13imp-unit") { im.unit = el.value; im.keep = {}; replan(); return; }
    if (k === "t13imp-bal") { im.bal[id].on = el.checked; return; }
    remember();
    for (const p of im.plans) { const r = p.rows.find((x) => x.id === id); if (!r) continue;
      if (k === "t13imp-inc") r.include = el.checked; else if (k === "t13imp-item") r.itemId = el.value; }
    remember();
  }

  async function go() {
    const im = T.imp; if (!im) return; remember(); const unit = im.unit, A_ = A(), undo = [], touched = new Map(), base = new Map(); for (const l of S.log) if (l.itemId) base.set(l.itemId, num(base.get(l.itemId)) + num(l.amount));
    const items2 = new Map(S.items.map((i) => [i.id, i])), log2 = new Map(S.log.map((l) => [l.id, l])), items0 = S.items.filter((i) => i.unit === unit), log0 = S.log.slice(); let nLog = 0, nBank = 0, nLink = 0, nBal = 0, nMatch = 0; const notes = [], bal = im.bal;
    await h.run(async () => {
      for (const p of im.plans) {
        for (const r of p.rows) {
          if (!r.include || r.dupe) continue; const it = r.itemId ? S.items.find((q) => q.id === r.itemId) : null, bank = r.bank ? appBank(unit, r.bank) : h.lastBank(unit, r.kind);
          if (!bank) { notes.push(`${p.name}: “${r.party || r.description}” has no bank, not saved.`); continue; }
          const row = { unit, day: r.day, kind: r.kind, bank, amount: r.amount, currency: "ETB", party: r.party || "", description: r.description || "", typeCode: (it && it.typeCode) || r.typeCode || "", itemId: it ? it.id : "", itemCode: it ? it.code || "" : "", note: "Imported from " + p.name + (r.line ? ", row " + r.line : ""), fxRate: "", src: p.name }, res = await c.api().saveCfLog(A_, row);
          if (res && res.error) return res; nLog++; log2.set(res.id, { ...row, id: res.id }); if (it) { nLink++; touched.set(it.id, r.day); base.set(it.id, r2(num(base.get(it.id)) + r.amount)); }
          undo.push(async () => { const d = await c.api().deleteCf(A_, "cf_log", res.id); return d; });
        }
        for (const b of p.bankRows) {
          if (!b.include || b.dupe) continue; const bank = appBank(unit, b.bank), saved = S.bank.find((q) => q.unit === unit && q.bank === bank && q.day === p.day);
          const res = await c.api().saveCfBank(A_, { unit, day: p.day, bank, opening: b.opening, inflow: b.in, outflow: b.out, closing: b.closing }); if (res && res.error) return res; nBank++;
          if (saved) { const sv = { unit, day: p.day, bank, opening: num(saved.opening), inflow: num(saved.inflow), outflow: num(saved.outflow), closing: num(saved.closing) }; undo.push(() => c.api().saveCfBank(A_, sv)); } else undo.push(() => c.api().deleteCf(A_, "cf_bank", res.id));
        }
      }
      // the remaining balances: the amount off a line is worked out against what was recorded, this upload included
      // first upload of a new week: keep last week's list as it stood, so its plan can still be read later
      if (bal && bal.day && !bal.stale && !log0.concat(S.bank).some((x) => x.unit === unit && x.day >= weekStart(bal.day) && x.day < bal.day)) { const pw = addDays(weekStart(bal.day), -7), lines = weekPlan({ items: items0.filter((i) => (i.enteredOn || "") <= addDays(pw, 6)), log: log0, week: S.week, groups: S.groups }, pw, addDays(pw, 6)).filter((x) => !x.saved);
        for (let i = 0; i < lines.length; i += 6) { const rs = await Promise.all(lines.slice(i, i + 6).map((x) => h.grid.saveWeek(x.it, pw, x.planned))), e = rs.find((x) => x && x.error); if (e) return e; } }
      const jobs = []; if (bal) for (const k of ["ar", "ap"]) if (bal[k] && bal[k].on) for (const r of bal[k].rows) if (r.act !== "same" || touched.has(r.it.id)) jobs.push({ r, kind: k === "ar" ? "in" : "out" });
      const one = async ({ r, kind }) => {
        const src = bal.name; if (r.act === "add") { const row = { ...h.todayRow(kind), unit, ...r.r, total: r.r.amount, section: "operating", enteredOn: bal.day || c.todayIso }, res = await c.api().saveCfItem(A_, h.itemRow(row, src)); if (res && res.error) return res; nBal++; items2.set(res.id, { ...row, id: res.id, code: res.code || "" }); undo.push(() => c.api().deleteCf(A_, "cf_items", res.id)); return res; }
        const it = r.it, logged = num(base.get(it.id)), amount = amountFor(r.to, logged), open = r.to > 0.005; touched.delete(it.id);
        if (r.act === "lower" || r.act === "clear") { const k = await h.grid.keepPlan(it, bal.day); if (k && k.error) return k; }
        const t = r.r || {}, row = { ...it, party: t.party || it.party, description: t.description || it.description, ref: t.ref || it.ref, typeCode: t.typeCode || it.typeCode, amount, total: Math.max(originalOf(it), amount), expected: laterDate(t.expected, it.expected), status: open ? "open" : "settled", settledOn: open ? "" : bal.day || c.todayIso }, res = await c.api().saveCfItem(A_, h.itemRow(row, src)); if (res && res.error) return res; nBal++; items2.set(it.id, row); undo.push(() => c.api().saveCfItem(A_, h.itemRow(it, "upload undone"))); return res;
      };
      for (let i = 0; i < jobs.length; i += 6) { const rs = await Promise.all(jobs.slice(i, i + 6).map(one)), e = rs.find((x) => x && x.error); if (e) return e; }
      for (const [id, day] of touched) { const before = S.items.find((q) => q.id === id), e = await h.setOpen(id, num(base.get(id)), day); if (e && e.error) return e; if (e && before) undo.push(() => c.api().saveCfItem(A_, h.itemRow(before, "upload undone"))); }
      // the daily entries that explain what came off, also from earlier days: the accounts page is often lowered a day or two later
      if (bal) for (const m of matchTaken([...items2.values()], [...log2.values()], unit)) if (m.sure) { const e = await h.grid.link(m.it, m.logs, undo); if (e && e.error) return e; nMatch++; }
      return { ok: true };
    }, "", true);
    const lines = [nLog ? `Collections and payments: <b>${nLog}</b> movement${nLog > 1 ? "s" : ""} recorded${nLink ? `, <b>${nLink}</b> taken off open lines` : ""}.` : "", nBank ? `Bank: <b>${nBank}</b> bank day${nBank > 1 ? "s" : ""} saved.` : "", nBal ? `Receivables and payables: <b>${nBal}</b> line${nBal > 1 ? "s" : ""} updated.` : "", nMatch ? `Matched: <b>${nMatch}</b> of them with the daily payments and collections that explain the change.` : ""].filter(Boolean);
    if (!lines.length) lines.push("Nothing new to save.");
    const check = im.plans.flatMap((p) => p.warn.map((w) => `${dLong(p.day)}: ${w}`)); if (check.length) notes.push("Check these in the files (they are not fixed by the import):", ...check);
    if (undo.length) h.pushUndo("Upload finished", { steps: undo }); T.imp = null; S.m = { type: "result", title: "Upload finished", lines, notes }; h.drawModal();
  }

  async function onAction(el) {
    const x = el.dataset.cf;
    if (x === "t-imp-pick") { const i = document.getElementById("cfImportDaily"); if (i) i.click(); }
    else if (x === "t-imp-x") { T.imp = null; c.render(); }
    else if (x === "t-imp-show") { T.imp.open = T.imp.open === el.dataset.v ? "" : el.dataset.v; c.render(); }
    else if (x === "t-imp-go") await go();
  }
  return { renderPanel, onControl, onAction, onFiles };
}
