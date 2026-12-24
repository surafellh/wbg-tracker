// Cash flow: the switch of the daily reminder (Enter data, super admins only). The message itself is sent by the database at 09:00 (upgrade 41).
export function createRemind(h) {
  const { S, c, esc } = h, R = { info: null, open: false, asked: false };
  const admin = () => (h.A() || {}).role === "super_admin" && h.canWrite("*");
  async function load(row) { const r = await c.api().cfReminder(h.A(), row).catch(() => null); if (r && !r.error) { R.info = r; c.render(); } else if (row) c.toast(r ? c.errText(r) : "Not saved"); return r; }
  const day = (iso) => (iso ? new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "");
  function button() { if (!admin()) return ""; if (!R.asked) { R.asked = true; load(); } return R.info ? `<button class="btn small" data-cf="rem-open" aria-expanded="${R.open}">Daily reminder: ${R.info.on ? "on" : "off"}</button>` : ""; }
  function panel() {
    const i = R.info; if (!R.open || !i || !admin()) return ""; const grps = [...new Set(i.people.map((p) => p.grp))], get = i.people.filter((p) => p.access && !p.skip);
    return `<div class="panel ask-p"><div class="panel-head"><h2>Daily reminder</h2><span class="small ${i.on ? "" : "muted"}">${i.on ? "On" : "Off: nobody gets a message"}</span><button class="btn small${i.on ? "" : " primary"}" data-cf="rem-on" style="margin-left:auto">${i.on ? "Turn it off" : "Turn it on"}</button><button class="lnk" data-cf="rem-open">Hide</button></div><div class="pad small">
      <p>Every morning at 09:00, Monday to Saturday, if a unit has no bank balance and no entry for the working day before. The message comes in the app's Messages.</p>
      <p>${i.missing.length ? `Not filled in for ${esc(day(i.day))}: <b>${i.missing.map((m) => esc(m.name)).join(", ")}</b>.` : i.day ? `Everything is filled in for ${esc(day(i.day))}.` : ""}</p>
      ${grps.map((g) => `<div class="rem-g"><b>${esc(g)}</b>${i.people.filter((p) => p.grp === g).map((p) => `<label><input type="checkbox" data-cfc="remwho" data-id="${esc(p.id)}" ${p.skip ? "" : "checked"}> ${esc(p.name)}${p.access ? "" : ' <span class="muted">(after you give cash access)</span>'}</label>`).join("")}</div>`).join("")}
      <p class="muted">${get.length ? `${get.length} would get it now: ${get.map((p) => esc(p.name)).join(", ")}.` : "Nobody ticked has cash access yet."}</p></div></div>`;
  }
  function onAction(el) { const x = el.dataset.cf; if (x === "rem-open") { R.open = !R.open; c.render(); } else if (x === "rem-on") return load({ on: !R.info.on, skip: R.info.people.filter((p) => p.skip).map((p) => p.id) }); }
  function onControl(el) { const p = R.info.people.find((q) => q.id === el.dataset.id); if (p) p.skip = !el.checked; return load({ on: R.info.on, skip: R.info.people.filter((q) => q.skip).map((q) => q.id) }); }
  return { button, panel, onAction, onControl };
}
