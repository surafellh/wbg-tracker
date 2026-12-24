// Cash flow: ask about a figure, and answer. A question stays with what it is about (a day, a bank, a line) until it is closed.
export const topicsOf = (notes) => {
  const by = new Map(); for (const n of notes.slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))) { const k = n.unit + "|" + n.topic; (by.get(k) || by.set(k, { key: k, unit: n.unit, topic: n.topic, title: n.title, day: n.day || "", msgs: [] }).get(k)).msgs.push(n); }
  return [...by.values()].map((t) => { const last = t.msgs[t.msgs.length - 1]; return { ...t, state: last.kind === "ask" ? "open" : last.kind === "reply" ? "answered" : "closed", at: last.createdAt }; }).sort((a, b) => String(b.at).localeCompare(String(a.at)));
};
export function createAsk(h) {
  const { S, c, esc } = h; let show = false;
  const all = () => topicsOf(S.notes || []).filter((t) => h.allUnits().includes(t.unit)), one = (unit, topic) => all().find((t) => t.unit === unit && t.topic === topic);
  const when = (at) => { const d = new Date(new Date(at).getTime() + 3 * 36e5).toISOString(); return `${+d.slice(8, 10)}/${+d.slice(5, 7)} ${d.slice(11, 16)}`; };
  // the button next to a figure. `q` = the question it suggests
  const button = (o, label) => { if (!S.notes) return "";   // the questions table (upgrade 39) is not there yet
    const t = one(o.unit, o.topic), st = t && t.state; return `<button type="button" class="btn small${st === "open" ? " ask-open" : ""}" data-cf="ask" data-unit="${esc(o.unit)}" data-topic="${esc(o.topic)}" data-title="${esc(o.title)}" data-day="${esc(o.day || "")}" data-q="${esc(o.q || "")}">${st === "open" ? "Asked" : st === "answered" ? "See the answer" : label || "Ask finance"}</button>`; };
  const thread = (t) => t.msgs.map((m) => `<div class="ask-m ${m.kind}"><b>${esc(m.byName)}</b> <span class="small muted">${esc(when(m.createdAt))}${m.kind === "close" ? " · closed the question" : m.kind === "reply" ? " · answer" : ""}</span>${m.body ? `<div>${esc(m.body)}</div>` : ""}</div>`).join("");
  function open(d) { S.m = { type: "ask", unit: d.unit, topic: d.topic, title: d.title, day: d.day, q: d.q || "" }; h.drawModal(); setTimeout(() => { const e = document.getElementById("cfAskText"); if (e) e.focus(); }, 0); }
  function view(m) {
    const t = one(m.unit, m.topic), live = t && t.state !== "closed", mine = h.canWrite(m.unit), text = !live ? m.q : "";
    return `<div class="panel-head"><h2>${esc(m.title)}</h2><span class="small muted">${esc(h.ushort(m.unit))}</span></div><div class="ask-b">${t ? thread(t) : `<p class="small muted">The people who fill in this unit's cash get a message. Their answer shows here and next to the figure.</p>`}
      <textarea id="cfAskText" rows="4" maxlength="2000" aria-label="Your message" placeholder="${live && mine ? "Write the answer, or ask something more" : "Write your question"}">${esc(text)}</textarea></div>
      <div class="save-bar"><button class="btn" data-cf="close">Cancel</button><span>${live ? `<button class="btn" data-cf="ask-send" data-k="close">Close the question</button> ` : ""}${live && mine ? `<button class="btn" data-cf="ask-send" data-k="ask">Ask again</button> <button class="btn primary" data-cf="ask-send" data-k="reply">Send the answer</button>` : `<button class="btn primary" data-cf="ask-send" data-k="ask">Send the question</button>`}</span></div>`;
  }
  async function send(kind) {
    const m = S.m; if (!m || m.type !== "ask") return; const e = document.getElementById("cfAskText"), body = e ? e.value.trim() : ""; if (kind !== "close" && !body) { c.toast("Write something first"); return; }
    const ok = await h.run(() => c.api().saveCfNote(h.A(), { unit: m.unit, topic: m.topic, title: m.title, day: m.day, kind, body }), kind === "ask" ? "Question sent" : kind === "reply" ? "Answer sent" : "Question closed"); if (ok) { S.m = null; h.drawModal(); c.render(); }
  }
  function panel() {
    const ts = all().filter((t) => t.state !== "closed" && h.scopeUnits().includes(t.unit)); if (!ts.length) return ""; const n = ts.filter((t) => t.state === "open").length;
    return `<div class="panel ask-p"><div class="panel-head"><h2>Questions about the cash</h2><span class="small ${n ? "rp-warn" : "muted"}">${n ? `${n} waiting for an answer` : "All answered"}</span><button class="lnk" data-cf="ask-show" style="margin-left:auto">${show ? "Hide" : "Show"}</button></div>${show ? ts.map((t) => `<div class="ask-t"><div class="ask-h"><b>${esc(t.title)}</b><span class="cf13-chip ${t.state === "open" ? "u1" : "u3"}">${t.state === "open" ? "Waiting" : "Answered"}</span><button class="btn small" data-cf="ask" data-unit="${esc(t.unit)}" data-topic="${esc(t.topic)}" data-title="${esc(t.title)}" data-day="${esc(t.day)}">${h.canWrite(t.unit) && t.state === "open" ? "Answer" : "Open"}</button></div>${thread(t)}</div>`).join("") : ""}</div>`;
  }
  function onAction(el) { const x = el.dataset.cf; if (x === "ask") open(el.dataset); else if (x === "ask-send") return send(el.dataset.k); else if (x === "ask-show") { show = !show; c.render(); } }
  return { button, panel, view, onAction };
}
