// Reading finance's daily cash file (Wagwago_Cash_Flow dd mm yy.xlsx): pure functions, no screen code.
// The file has Daily Collection, Daily Payment and Bank Positions sheets. What the checks found in the real files, and how they are handled here:
//  - "Money Transfer From X To Y" rows are in the payment list but are moves between our own banks, not payments. They are paired (out of one bank, into another) and typed "Transfer".
//  - A collection from the company itself (e.g. Dashen to CBE) is the same transfer seen from the other side.
//  - The Daily Collection sheet keeps old rows (a 4 December row sits in every later file) and misses real inflows that only appear in Bank Positions. Only rows dated that day are read; other inflows come from the bank sheet.
//  - Bank in/out cells are sums typed as formulas ("=9000+11332"); each term is matched to a payment so every payment gets its bank, and what is left over is kept as "not listed".
//  - The date comes from the file name; the title inside is often stale.
import { num as n } from "./cashcalc.js";
import { readBalances } from "./cashlines.js";

export const XFER = "Transfer";
export const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const STOP = new Set(["bank", "cash", "at", "plc", "the", "and", "of", "for", "to", "from", "month", "tax", "branch", "ltd", "pvt"]);
const toks = (s) => norm(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w));
const bankToks = (s) => norm(s).split(" ").filter((w) => w && !["bank", "cash", "at"].includes(w));
const iso = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const r2 = (x) => Math.round(x * 100) / 100;

export function dayFromName(name) {
  const m = String(name).match(/(\d{1,3})\s+(\d{1,2})\s+(\d{2})(?!\d)/); if (!m) return "";
  const d = +m[1], mo = +m[2], y = 2000 + +m[3]; return d >= 1 && d <= 31 && mo >= 1 && mo <= 12 ? iso(y, mo, d) : "";
}
const dateOf = (v) => {
  if (v == null || v === "") return ""; if (v instanceof Date) return new Date(Math.round(v.getTime() / 864e5) * 864e5).toISOString().slice(0, 10);
  if (typeof v === "number") return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  const m = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : "";
};

// ---------- reading the workbook (SheetJS) ----------
export function parseDaily(X, wb, fileName) {
  const out = { name: fileName, day: dayFromName(fileName), banks: [], payments: [], collections: [], notes: [] };
  const sheet = (re) => { const k = wb.SheetNames.find((s) => re.test(s)); return k ? wb.Sheets[k] : null; };
  const at = (ws, r, c) => ws[X.utils.encode_cell({ r: r - 1, c: c - 1 })];
  const rows = (ws) => (ws && ws["!ref"] ? X.utils.decode_range(ws["!ref"]).e.r + 1 : 0);
  const terms = (cl) => {
    if (!cl) return { total: 0, terms: [] };
    const total = n(cl.v), f = cl.f ? String(cl.f).replace(/\s/g, "").replace(/^=/, "") : "";
    if (f) return { total, terms: /^[\d.]+(\+[\d.]+)*$/.test(f) ? f.split("+").map(Number).filter((x) => x) : null };
    return { total, terms: total ? [total] : [] };
  };
  const bp = sheet(/^bank positions/i), dp = sheet(/^daily payment/i), dc = sheet(/^daily collection/i);
  if (bp) for (let r = 5; r <= Math.min(rows(bp), 80); r++) {
    const name = at(bp, r, 2) && String(at(bp, r, 2).v).trim(); if (!name) continue; if (/^total/i.test(name)) break;
    const i = terms(at(bp, r, 5)), o = terms(at(bp, r, 6)), op = n(at(bp, r, 4) && at(bp, r, 4).v), cached = at(bp, r, 7) && typeof at(bp, r, 7).v === "number" ? at(bp, r, 7).v : null;
    out.banks.push({ name, opening: op, in: i.total, out: o.total, inTerms: i.terms, outTerms: o.terms, closing: r2(op + i.total - o.total), cachedClosing: cached });
  }
  if (dp) for (let r = 2; r <= rows(dp); r++) {
    const party = at(dp, r, 2) && String(at(dp, r, 2).v).trim(), amt = at(dp, r, 12) && at(dp, r, 12).v; if (!party || typeof amt !== "number" || !(amt > 0) || /^total/i.test(party)) continue;
    const g = (c) => (at(dp, r, c) ? String(at(dp, r, c).v).trim() : "");
    out.payments.push({ row: r, party, desc: g(6), amount: r2(amt), method: g(15), bankHint: g(16), date: dateOf(at(dp, r, 17) && at(dp, r, 17).v) });
  }
  if (dc) for (let r = 2; r <= Math.min(rows(dc), 200); r++) {
    const party = at(dc, r, 2) && String(at(dc, r, 2).v).trim(), amt = at(dc, r, 4) && at(dc, r, 4).v; if (!party || typeof amt !== "number" || !(amt > 0)) continue;
    const g = (c) => (at(dc, r, c) ? String(at(dc, r, c).v).trim() : "");
    out.collections.push({ row: r, party, type: g(3), amount: r2(amt), bankName: g(5), date: dateOf(at(dc, r, 6) && at(dc, r, 6).v) });
  }
  const grid = (re) => { const ws = sheet(re); return ws ? readBalances(X.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }), dateOf) : null; };
  out.ar = grid(/receivable/i); out.ap = grid(/payable/i);
  if (!out.day) { const ds = out.payments.map((p) => p.date).filter(Boolean).sort(); out.day = ds[ds.length - 1] || ""; if (out.day) out.notes.push("The day is not in the file name: taken from the payment dates."); }
  return out;
}

// ---------- bank names ----------
const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
const sameTok = (x, w) => x === w || x.startsWith(w) || (w.length >= 5 && x.length >= 5 && lev(x, w) <= 1);   // Siinqee / Siinquee
export function matchBank(hint, banks, amount, side) {
  const h = bankToks(hint); if (!h.length) return null;
  const cands = banks.filter((b) => { const t = bankToks(b.name); return h.every((w) => t.some((x) => sameTok(x, w))); });
  if (!cands.length) return null; if (cands.length === 1) return cands[0];
  const key = side === "in" ? "inTerms" : "outTerms";
  return cands.find((b) => b[key] && b[key].some((t) => Math.abs(t - amount) < 0.01)) || cands[0];
}
export const shortBank = (name) => String(name).replace(/^cash\s+at\s+bank\s+/i, "").replace(/^cash\s+at\s+/i, "").trim();

// ---------- the plan for one file ----------
const isSelf = (p) => /^wagwago trading( plc)?$/.test(norm(p));
const isTransferText = (d) => /money\s*transfer|transfer\s+from|\btransfer\s+to\b/i.test(d);
const takeTerm = (arr, v) => {
  if (!arr) return false; const i = arr.findIndex((t) => Math.abs(t - v) < 0.01); if (i >= 0) { arr.splice(i, 1); return true; }
  const pick = (start, left, chosen) => { if (Math.abs(left) < 0.01 && chosen.length > 1) return chosen; if (chosen.length >= 4 || arr.length > 14) return null;
    for (let k = start; k < arr.length; k++) { if (arr[k] > left + 0.01) continue; const r = pick(k + 1, left - arr[k], [...chosen, k]); if (r) return r; } return null; };
  const hit = pick(0, v, []); if (!hit) return false; hit.sort((a, b) => b - a).forEach((k) => arr.splice(k, 1)); return true;
};
const hasTerm = (b, side, v) => { const a = side === "in" ? b.inLeft : b.outLeft; if (!a) return false; const c = [...a]; return takeTerm(c, v); };
export const descType = (party, desc) => {   // a code finance already uses, only where the words are plain
  const t = norm(desc + " " + party);
  if (/\bsalary\b/.test(t)) return "Salary"; if (/with ?hold/.test(t)) return "WHT"; if (/\bpension\b/.test(t)) return "Pension"; if (/income tax/.test(t)) return "Inc Tax"; if (/\bvat\b/.test(t)) return "VAT";
  if (/\b(rent|rental)\b/.test(t)) return /\bcar\b|vehicle/.test(t) ? "Car Rent" : /show ?room/.test(t) ? "Showroom rent" : /ware ?house/.test(t) ? "Warehouse rent" : /factory/.test(t) ? "Factory rent" : /office/.test(t) ? "Office rent" : "Rent";
  return "";
};

// a payment recorded on a line in the app and the same one in the unit's Excel, with the name written a little differently
const alikeName = (a, b) => { const w = (x) => norm(x).split(" ").filter((t) => t.length > 3 && !/^(bank|trading|share|company)$/.test(t)), B = w(b); return w(a).some((x) => B.some((y) => x === y || (x.length > 5 && y.length > 5 && lev(x, y) <= 1))); };

export function planFile(f, ctx) {
  // ctx: { unit, items, log, bank (saved bank rows), types, used (Map itemId -> amount already planned) }
  // the app keeps its own bank names ("CBE"), the file says "Cash at bank CBE": compare them as the import saves them, or a second upload would count twice
  const nm = (b) => norm(shortBank(ctx.bankName ? ctx.bankName(b) : b));
  const warn = [], rows = [], ignored = [], day = f.day, banks = f.banks.map((b) => ({ ...b, inLeft: b.inTerms ? [...b.inTerms] : null, outLeft: b.outTerms ? [...b.outTerms] : null }));
  const add = (r) => rows.push({ id: `${f.name}#${rows.length}`, include: true, unit: ctx.unit, ...r });
  if (!day) warn.push("The day could not be read from the file name.");
  // transfers between our own banks
  let xOut = 0, xIn = 0;
  for (const p of f.payments) {
    if (!(isTransferText(p.desc) || (isSelf(p.party) && /transfer/i.test(p.desc)))) continue;
    const after = p.desc.split(/\bfrom\b/i)[1] || p.desc, srcTxt = after.split(/\bto\s*/i)[0], dstTxt = (after.match(/\bto\s*(.+)$/i) || [])[1] || "";
    const s0 = matchBank(srcTxt, banks, p.amount, "out") || matchBank(p.bankHint, banks, p.amount, "out"), src = s0 && hasTerm(s0, "out", p.amount) ? s0 : banks.find((x) => hasTerm(x, "out", p.amount)) || s0, dst = matchBank(dstTxt, banks, p.amount, "in");
    if (src) takeTerm(src.outLeft, p.amount);
    const inOk = dst && hasTerm(dst, "in", p.amount); if (dst) takeTerm(dst.inLeft, p.amount);
    xOut += p.amount; if (inOk) xIn += p.amount; else warn.push(`Transfer of ${p.amount.toLocaleString("en-US")} to ${dstTxt.trim() || "?"} is not in that bank's inflow in the file.`);
    const date = p.date || day;
    add({ type: "xfer", day: date, kind: "out", bank: src ? src.name : p.bankHint, amount: p.amount, party: "Transfer to " + (dst ? shortBank(dst.name) : dstTxt.trim()), description: p.desc, typeCode: XFER });
    add({ type: "xfer", day: date, kind: "in", bank: dst ? dst.name : dstTxt.trim(), amount: p.amount, party: "Transfer from " + (src ? shortBank(src.name) : srcTxt.trim()), description: p.desc, typeCode: XFER });
  }
  // payments
  for (const p of f.payments) {
    if (isTransferText(p.desc) || (isSelf(p.party) && /transfer/i.test(p.desc))) continue;
    const hinted = matchBank(p.bankHint, banks, p.amount, "out"); let b = hinted && hasTerm(hinted, "out", p.amount) ? hinted : banks.find((x) => hasTerm(x, "out", p.amount)) || hinted;
    if (b) takeTerm(b.outLeft, p.amount);
    const date = p.date || day; if (date !== day && p.date) warn.push(`Payment “${p.desc.slice(0, 30)}” has the date ${p.date}, not ${day}.`);
    add({ type: "pay", day: date, kind: "out", bank: b ? b.name : "", amount: p.amount, party: p.party, description: p.desc, typeCode: descType(p.party, p.desc), line: p.row });
  }
  // Collections. The sheet is often sent on without clearing yesterday's rows: the same payer and amount as the file before (or an old date on a row already counted) counts once.
  const K = (c) => norm(c.party) + "|" + c.amount.toFixed(2), prevC = new Set(((ctx.prev && ctx.prev.collections) || []).map(K)), old = (c) => c.date && day && c.date < day;
  const counted = (c) => prevC.has(K(c)) || (old(c) && ((ctx.seen && ctx.seen.has(K(c))) || (ctx.log || []).some((l) => l.unit === ctx.unit && l.kind === "in" && l.day < day && l.day >= c.date && Math.abs(n(l.amount) - c.amount) < 0.005)));
  for (const c of f.collections) {
    const say = `Collection ${c.amount.toLocaleString("en-US")} from ${c.party}`, hint = matchBank(c.bankName, banks, c.amount, "in"), b = hint && hasTerm(hint, "in", c.amount) ? hint : banks.find((x) => hasTerm(x, "in", c.amount)) || null;
    if (counted(c)) { ignored.push(`${say} was already in an earlier file: not counted again.`); continue; }
    if (ctx.seen) ctx.seen.add(K(c));
    if (isSelf(c.party) && !b) { ignored.push(`${say} is a transfer between our own banks, already listed as one.`); continue; }
    if (old(c) && !b) { ignored.push(`${say} is dated ${c.date} and no bank shows it on ${day}: left out.`); continue; }
    if (b) takeTerm(b.inLeft, c.amount);
    add({ type: "coll", day, kind: "in", bank: (b || hint) ? (b || hint).name : c.bankName, amount: c.amount, party: isSelf(c.party) ? "" : c.party, description: isSelf(c.party) ? `Written in the sheet as from ${c.party}, ${c.bankName}. Add who paid.` : c.type, typeCode: "", line: c.row, review: isSelf(c.party) });
  }
  // The same for the bank sheet: an amount no list explains that is the one of the file before was not cleared. It is taken out of the balance too.
  for (const b of banks) for (const [side, left, terms] of [["in", b.inLeft, "inTerms"], ["out", b.outLeft, "outTerms"]]) {
    if (!left) continue; const p = ctx.prev && ctx.prev.banks.find((x) => nm(x.name) === nm(b.name)), sv = !ctx.prev && (ctx.bank || []).filter((x) => x.unit === ctx.unit && nm(x.bank) === nm(b.name) && x.day < day && (Date.parse(day) - Date.parse(x.day)) / 864e5 <= 3).sort((x, y) => y.day.localeCompare(x.day))[0];
    const was = p ? [...(p[terms] || [])] : sv ? [n(side === "in" ? sv.inflow : sv.outflow)] : [];
    for (const t of [...left]) { const i = was.findIndex((x) => x > 0.5 && Math.abs(x - t) < 0.005); if (i < 0) continue; was.splice(i, 1); left.splice(left.indexOf(t), 1); b[side] = r2(b[side] - t); b.closing = r2(b.closing + (side === "in" ? -t : t)); b.cachedClosing = null;
      warn.push(`${shortBank(b.name)}: the ${side === "in" ? "inflow" : "outflow"} of ${t.toLocaleString("en-US")} is the one of the file before, not cleared. Counted once, so this bank closes at ${b.closing.toLocaleString("en-US")}.`); }
  }
  // what the bank sheet shows that no list explains
  for (const b of banks) {
    const inRest = b.inLeft ? b.inLeft.reduce((a, x) => a + x, 0) : Math.max(0, b.in - rows.filter((r) => r.bank === b.name && r.kind === "in").reduce((a, r) => a + r.amount, 0));
    const outRest = b.outLeft ? b.outLeft.reduce((a, x) => a + x, 0) : Math.max(0, b.out - rows.filter((r) => r.bank === b.name && r.kind === "out").reduce((a, r) => a + r.amount, 0));
    if (inRest > 0.5) add({ type: "in-unlisted", day, kind: "in", bank: b.name, amount: r2(inRest), party: "", description: "Bank inflow, not in the Daily Collection sheet. Add who paid.", typeCode: "", review: true });
    if (outRest > 0.5) add({ type: "out-unlisted", day, kind: "out", bank: b.name, amount: r2(outRest), party: "", description: "Bank outflow, not in the Daily Payment sheet.", typeCode: "", review: true });
    if (b.cachedClosing != null && Math.abs(b.cachedClosing - b.closing) > 1) warn.push(`${shortBank(b.name)}: closing in the file (${b.cachedClosing.toLocaleString("en-US")}) is not opening + in − out (${b.closing.toLocaleString("en-US")}).`);
  }
  if (Math.abs(xOut - xIn) > 0.5) warn.push(`Transfers out of banks (${xOut.toLocaleString("en-US")}) do not equal transfers into banks (${xIn.toLocaleString("en-US")}): total cash falls or rises by the difference.`);
  // the bank balance against the saved ones
  const bankRows = [];
  for (const b of banks) {
    const saved = (ctx.bank || []).filter((x) => x.unit === ctx.unit && nm(x.bank) === nm(b.name) && x.day < day).sort((a, c) => c.day.localeCompare(a.day))[0], moved = b.in !== 0 || b.out !== 0;
    // a bank without movement is left out only when its balance is already known to be this one; otherwise the total would be short of the file's
    const run = ctx.run || new Map(), prev = run.has(nm(b.name)) ? run.get(nm(b.name)) : saved ? n(saved.closing) : null; run.set(nm(b.name), b.closing);
    const sameDay = (ctx.bank || []).some((x) => x.unit === ctx.unit && nm(x.bank) === nm(b.name) && x.day === day && Math.abs(n(x.closing) - b.closing) < 1);
    if (!moved && !sameDay && (prev === null ? !b.opening : Math.abs(prev - b.opening) < 1)) continue;
    const flags = []; if (saved && Math.abs(n(saved.closing) - b.opening) > 1) flags.push(`opening ${b.opening.toLocaleString("en-US")} is not the saved closing ${n(saved.closing).toLocaleString("en-US")} of ${saved.day}`);
    bankRows.push({ id: `${f.name}@${b.name}`, include: true, bank: b.name, opening: r2(b.opening), in: r2(b.in), out: r2(b.out), closing: b.closing, baseline: !moved, flags });
  }
  // match payments to open lines (what is paid is taken off the line)
  const open = (ctx.items || []).filter((it) => it.unit === ctx.unit && it.status === "open");
  const leftOf = (it) => { const done = (ctx.log || []).filter((l) => l.itemId === it.id).reduce((a, l) => a + n(l.amount), 0) + n(ctx.used && ctx.used.get(it.id)); return Math.max(0, n(it.amount) - done); };
  for (const r of rows) {
    if (r.type !== "pay") continue;     const opts = open.filter((it) => it.kind === "out" && leftOf(it) + 0.005 >= r.amount).map((it) => {
      const party = new Set(toks(it.party)), all = new Set([...party, ...toks(it.description)]); let s = 0, d = 0;
      for (const w of toks(r.party)) if (party.has(w)) s += 1; for (const w of toks(r.description)) if (all.has(w)) d += 1;
      return { id: it.id, code: it.code || "", label: `${it.code ? it.code + " · " : ""}${it.party || it.description || ""} · left ${Math.round(leftOf(it)).toLocaleString("en-US")}`, score: s + 3 * d, desc: d, left: leftOf(it) };
    }).filter((o) => o.score > 0).sort((a, b) => b.score - a.score || Math.abs(a.left - r.amount) - Math.abs(b.left - r.amount)).slice(0, 6);
    r.options = opts; r.itemId = opts.length && opts[0].desc >= 1 && opts[0].score >= 4 ? opts[0].id : "";
    if (r.itemId && ctx.used) ctx.used.set(r.itemId, n(ctx.used.get(r.itemId)) + r.amount);
  }
  // already recorded
  for (const r of rows) r.dupe = (ctx.log || []).some((l) => l.unit === ctx.unit && l.day === r.day && l.kind === r.kind && Math.abs(n(l.amount) - r.amount) < 0.005 && (nm(l.bank) === nm(r.bank) || !l.bank || !r.bank) && (norm(l.party) === norm(r.party) || (l.itemId && alikeName(l.party, r.party)) || r.type === "in-unlisted" || r.type === "out-unlisted")), r.include = !r.dupe;
  for (const b of bankRows) { const s = (ctx.bank || []).find((x) => x.unit === ctx.unit && nm(x.bank) === nm(b.bank) && x.day === day); b.saved = !!s; if (s && Math.abs(n(s.inflow) - b.in) < 0.005 && Math.abs(n(s.outflow) - b.out) < 0.005 && Math.abs(n(s.closing) - b.closing) < 1) { b.dupe = true; b.include = false; } }
  return { name: f.name, day, rows, bankRows, warn, ignored, notes: f.notes, banksTotal: { opening: r2(banks.reduce((a, b) => a + b.opening, 0)), in: r2(banks.reduce((a, b) => a + b.in, 0)), out: r2(banks.reduce((a, b) => a + b.out, 0)) } };
}

// Files in day order; the closing of one day should be the opening of the next.
export function planAll(files, ctx) {
  const used = new Map(), run = new Map(), seen = new Set(), sorted = files.slice().sort((a, b) => (a.day || "").localeCompare(b.day || "") || a.name.localeCompare(b.name)), plans = sorted.map((f, i) => planFile(f, { ...ctx, used, run, seen, prev: i ? sorted[i - 1] : null }));
  for (let i = 1; i < plans.length; i++) { const a = plans[i - 1], b = plans[i]; if (a.day && b.day && a.banksTotal.opening + a.banksTotal.in - a.banksTotal.out && Math.abs(a.banksTotal.opening + a.banksTotal.in - a.banksTotal.out - b.banksTotal.opening) > 1)
    b.warn.push(`Opening cash ${b.banksTotal.opening.toLocaleString("en-US")} is not the closing of ${a.day} (${r2(a.banksTotal.opening + a.banksTotal.in - a.banksTotal.out).toLocaleString("en-US")}): a day may be missing between the two files.`); }
  return plans;
}
