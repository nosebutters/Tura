/* "Last 7 days" in the detailed weather: what fell, how hard it blew and how warm it got, day by day until now.
   The numbers come from the weather model. Checked against the depth measured at eight stations (Omu, Bâlea, Cuntu ...)
   in December 2026 they were mostly within a few cm. Where a station is close by, its own measurement is shown too. */
window.TuraRecent = (() => {
  'use strict';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const r0 = (v) => Math.round(v) || 0;
  const weekday = (d, long) => new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: long ? 'long' : 'short' });
  const amount = (v) => (v >= 0.95 ? `${r0(v)}` : v >= 0.3 ? '<1' : '');

  // past: hours up to now, oldest first. Gives the last seven days, today included.
  function days(past) {
    const by = new Map();
    past.forEach((h) => {
      const k = h.time.slice(0, 10), d = by.get(k) || { date: k, snow: 0, rain: 0, gust: 0, dir: null, max: -99 };
      const f = Conditions.fall(h.code, h.snow, h.precip);
      d.snow += h.snow || 0; if (f && !f.snow) d.rain += h.precip || 0;
      const w = Math.max(h.gust || 0, h.ridge || 0); if (w > d.gust) { d.gust = w; d.dir = h.dir; }
      if (h.temp != null) d.max = Math.max(d.max, h.temp);
      by.set(k, d);
    });
    return [...by.values()].slice(-7);
  }

  async function draw(box, past, spot) {
    box.hidden = true; box.textContent = '';
    if (!past || past.length < 48) return;
    const list = days(past), sum = (a, k) => a.reduce((s, d) => s + d[k], 0);
    const snowy = sum(list, 'snow') >= 0.5, wet = sum(list, 'rain') >= 0.5, unit = snowy || !wet ? 'cm' : 'mm', key = unit === 'cm' ? 'snow' : 'rain';
    const day24 = days(past.slice(-24));
    const head = el('div', 'modHead'); head.append(el('h4', 'hikeH', 'Last 7 days')); box.append(head);

    const sums = el('div', 'rcSums');
    [['Last 24 h', sum(day24, key)], [`Since ${weekday(list[Math.max(0, list.length - 3)].date, true)}`, sum(list.slice(-3), key)], [`Since ${weekday(list[0].date, true)}`, sum(list, key)]].forEach(([name, v]) => {
      const s = el('div', v >= 0.5 ? key : ''); s.append(el('b', '', `${v > 0.05 && v < 0.95 ? '<1' : r0(v)} ${unit}`), el('small', '', name)); sums.append(s);
    });
    box.append(sums);

    const t = el('div', 'rcTbl'); t.style.gridTemplateColumns = `minmax(44px, 58px) repeat(${list.length}, minmax(0, 1fr))`;
    const row = (name, fn, cls) => { t.append(el('span', 'rcN', name)); list.forEach((d, i) => { const c = fn(d, i); c.classList.add('rcC'); if (cls) c.classList.add(cls); if (i === list.length - 1) c.classList.add('now'); t.append(c); }); };
    row('', (d, i) => el('span', 'rcD', i === list.length - 1 ? 'Today' : weekday(d.date)));
    if (snowy || wet) {
      const top = Math.max(20, ...list.map((d) => d.snow)), full = Math.max(15, ...list.map((d) => d.rain));
      row(snowy && wet ? 'Rain, snow' : snowy ? 'Snow' : 'Rain', (d) => {
        const c = el('span', 'rcB');
        [['snow', d.snow, top], ['rain', d.rain, full]].forEach(([k, v, max]) => { if (v < 0.3) return; const b = el('span', k), i = el('i'); i.style.height = `${Math.max(3, v / max * 48).toFixed(1)}px`; b.append(el('b', '', amount(v)), i); c.append(b); });
        if (!c.children.length) c.append(el('span', 'none', '–'));
        return c;
      });
    }
    row('Gusts', (d) => {
      const c = el('span', d.gust >= 60 ? 'rcW strong' : 'rcW');
      if (d.dir != null) { const a = el('i'); a.innerHTML = `<svg viewBox="0 0 24 24"><path transform="rotate(${r0(d.dir + 180)} 12 12)" d="M12 3l5 9h-3.5v9h-3v-9H7z"/></svg>`; c.append(a); }
      c.append(el('b', '', String(r0(d.gust)))); return c;
    });
    row('Warmest', (d) => el('span', d.max > 0 ? 'rcT warm' : 'rcT cold', d.max === -99 ? '–' : `${r0(d.max)}°`));
    box.append(t);

    // The same answer as in the Ski day card, and only when there was snow to blow around.
    const ski = window.TuraSki, near = (a, b) => a && b && Math.abs(a.lat - b.lat) < 0.002 && Math.abs(a.lng - b.lng) < 0.002;
    if (ski && near(ski.spot, spot) && ski.r.loaded.length && sum(list, 'snow') >= 3) {
      const p = el('p', 'rcNote'); p.append(el('b', '', 'Wind-loaded slopes'), ' ', el('span', '', ski.r.loaded.join(', '))); box.append(p);
    }
    const seen = el('p', 'rcNote'); seen.hidden = true; box.append(seen);
    const units = unit === 'cm' && wet ? 'Snow in cm, rain in mm, gusts in km/h.' : unit === 'cm' ? 'Snow in cm, gusts in km/h.' : 'Rain in mm, gusts in km/h.';
    const foot = el('small', 'modUnit'); foot.append(el('span', '', units), ' ', el('span', '', 'From the weather model, today until now.')); box.append(foot);
    box.hidden = false;

    const m = await Conditions.measured(spot).catch(() => null); if (!m || !seen.isConnected) return;
    const on = (x) => { const d = new Date(x.at); return `${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' })}`; };
    seen.append(el('b', '', 'Measured'), ' ', el('span', '', `${m.name}: ${m.now.cm} cm deep on ${on(m.now)}${m.before ? `, ${m.before.cm} cm on ${on(m.before)}` : ''}`)); seen.hidden = false;
  }
  return { draw };
})();
