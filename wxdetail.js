/* Detailed weather screen: a 7-day chart, an hour-by-hour table and a week list. */
window.WxDetail = (() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const r0 = (n) => Math.round(n);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const ico = (html, cls) => { const e = el('span', cls); e.innerHTML = html; return e; }; // html only from icons.js
  const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });
  const DATE = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
  const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const NS = 'http://www.w3.org/2000/svg';

  let onClose = null, views = 0, skip = false; // skip: the next step back only closes the full screen chart
  const screen0 = window.screen.orientation || { lock: () => Promise.reject(new Error('no')), unlock() {} };
  const KINDS = [['all', 'Overview'], ['wind', 'Wind'], ['cloud', 'Clouds'], ['snow', 'Rain and snow'], ['frz', 'Freezing level']];

  const dayName = (d, i) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : DAY.format(new Date(d + 'T12:00')));

  function svgEl(tag, attrs) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  }

  // One forecast on the page. `at` holds the elements it draws into; `toTop` runs when a day in the week list is picked.
  function view(at, toTop) {
  let data = null, dayIdx = 0, place = null;
  const gid = `tg${++views}`;
  // What a day brings: ['snow', '12 cm']. When the other weather models see something quite different it is a range, '5–12 cm'.
  let others = null;
  function fallen(d) {
    const all = [d.snow || 0, ...((others && others[d.date]) || [])], lo = r0(Math.min(...all)), hi = r0(Math.max(...all));
    if (hi - lo >= 5 && hi >= 1.5 * lo) return ['snow', `${lo}–${hi} cm`];
    return d.snow >= 0.5 ? ['snow', `${r0(d.snow)} cm`] : d.precip >= 0.5 ? ['rain', `${r0(d.precip)} mm`] : null;
  }

  // One wide, scrollable chart for all 7 days. The buttons above it pick what it shows; the days, icons and hours stay the same.
  const W = 14, PAD = 38; // px per hour, room for the numbers on the left
  const mid = (i) => PAD + i * W + W / 2;
  const third = (h) => +h.time.slice(11, 13) % 3 === 0;
  const max = (list, f) => Math.max(...list.map(f).filter((v) => v != null));
  function drawChart() {
    const hrs = data.hours, H = show === 'all' ? 278 : 232, width = PAD + hrs.length * W + 12, last = width - 12;
    const k = at.fit ? at.fit(H) : 1, svg = svgEl('svg', { width: width * k, height: H * k, viewBox: `0 0 ${width} ${H}` }), marks = []; // marks: the numbers on the left
    const text = (x, y, t, o = {}) => { const e = svgEl('text', { x, y, 'font-size': 10, 'text-anchor': 'middle', fill: 'var(--ink)', ...o }); e.textContent = t; svg.append(e); return e; };
    const halo = { 'font-weight': 600, stroke: 'var(--paper)', 'stroke-width': 3, 'paint-order': 'stroke', 'stroke-linejoin': 'round' };
    const rule = (y, t, zero) => { svg.append(svgEl('line', { x1: PAD, x2: last, y1: y, y2: y, stroke: zero ? '#4fb6e8' : 'var(--line)', 'stroke-width': zero ? 1.5 : 1, 'stroke-dasharray': zero ? '4 3' : '' })); if (t != null) marks.push([y, t]); };
    const path = (f, y) => hrs.map((h, i) => (f(h) == null ? '' : `${mid(i)},${y(f(h)).toFixed(1)}`)).filter(Boolean).join(' ');
    const line = (f, y, color, o = {}) => svg.append(svgEl('polyline', { points: path(f, y), fill: 'none', stroke: color, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...o }));
    // Where a line changes colour: above and below one height on the chart.
    const split = (at0, up, down) => {
      const g = svgEl('linearGradient', { id: gid, x1: 0, y1: 0, x2: 0, y2: H, gradientUnits: 'userSpaceOnUse' }), z = Math.max(0, Math.min(1, at0 / H)), d = svgEl('defs', {});
      g.append(svgEl('stop', { offset: z, 'stop-color': up }), svgEl('stop', { offset: z, 'stop-color': down })); d.append(g); svg.append(d); return `url(#${gid})`;
    };

    // Night a little darker, a line between the days; next to its name what falls that day and when the sun is up.
    for (let i = 0, n; i < hrs.length; i = n) { n = i + 1; while (n < hrs.length && !hrs[n].isDay === !hrs[i].isDay) n++; if (!hrs[i].isDay) svg.append(svgEl('rect', { x: PAD + i * W, y: 18, width: (n - i) * W, height: H - 18, fill: 'var(--ground)', opacity: 0.6 })); }
    data.days.forEach((d, di) => {
      const i = hrs.findIndex((h) => h.time.startsWith(d.date)); if (i < 0) return;
      const x = PAD + i * W; if (di) svg.append(svgEl('line', { x1: x, x2: x, y1: 0, y2: H, stroke: 'var(--line)', 'stroke-width': 1 }));
      const n = text(x + 6, 13, dayName(d.date, di), { 'font-size': 12, 'font-weight': 700, 'text-anchor': 'start' });
      const fell = fallen(d);
      requestAnimationFrame(() => { // the name is first translated, then measured
        const at = x + 6 + (n.getComputedTextLength() || 40) + 8;
        let to = at;
        if (fell) { svg.append(svgEl('rect', { x: at, y: 4, width: 9, height: 9, rx: 2, fill: `var(--${fell[0]})` })); to += 13 + text(at + 13, 13, fell[1], { 'font-size': 12, 'font-weight': 700, 'text-anchor': 'start' }).getComputedTextLength() + 10; }
        text(to, 13, `☀ ${d.rise.slice(11)}–${d.set.slice(11)}`, { 'font-size': 11, 'text-anchor': 'start', fill: 'var(--ink2)' });
      });
    });
    hrs.forEach((h, i) => {
      if (!third(h)) return;
      const g = svgEl('g', { transform: `translate(${mid(i) - 9} 20)` }); g.innerHTML = Icons.weather(h.code, h.isDay).replace('<svg class="ic"', '<svg width="18" height="18"'); svg.append(g);
      text(mid(i), 51, h.time.slice(11, 13), { 'font-size': 9, fill: 'var(--ink2)' });
    });

    // Snow piles up through the day: dark is what falls in these three hours (the number on it), light what already fell since
    // midnight, so the last pile is the whole day. The top is 50 cm, more than nearly any day brings (Bogdan's limit); only
    // a bigger day makes it higher. Rain doesn't pile up: a bar for each three hours, full at 15 mm.
    // The overview keeps it simple: only what falls in the three hours, from the bottom, with 20 cm as the top.
    const bars = (base, tall, piles) => {
      const sums = [], add = (p, snow) => p.reduce((a, h) => { const f = Conditions.fall(h.code, h.snow, h.precip); return a + (f && f.snow === snow ? parseFloat(f.text) : 0); }, 0);
      for (let i = hrs.findIndex(third), day = '', pile = 0; i < hrs.length; i += 3) {
        const p = hrs.slice(i, i + 3), d = p[0].time.slice(0, 10); if (d !== day) { day = d; pile = 0; }
        const snow = add(p, true); sums.push({ i, snow, rain: add(p, false), old: pile }); if (piles) pile += snow;
      }
      const top = Math.max(piles ? 50 : 20, max(sums, (x) => x.old + x.snow)), wet = Math.max(15, max(sums, (x) => x.rain));
      const rect = (x, y, w, h, fill, opacity) => svg.append(svgEl('rect', { x, y, width: w, height: h, rx: Math.min(3, h / 2), fill, opacity }));
      sums.forEach(({ i, snow, rain, old }) => {
        const x = PAD + i * W + 2, w = 3 * W - 4, both = snow >= 0.3 && rain >= 0.3, half = both ? w / 2 - 1 : w, low = old / top * tall;
        if (old >= 0.5) rect(x, base - low, half, low, 'var(--snow)', 0.3);
        if (snow >= 0.1) { const h = Math.max(2.5, snow / top * tall), y = base - low - h; rect(x, y, half, h, 'var(--snow)', 1); if (snow >= 0.3) text(x + half / 2, y - 3, both ? r0(snow) || '<1' : `${snow < 1 ? snow.toFixed(1) : r0(snow)} cm`, halo); }
        if (rain >= 0.1) { const h = Math.max(2.5, rain / wet * tall); rect(x + w - half, base - h, half, h, 'var(--rain)', 1); if (rain >= 0.3) text(x + w - half / 2, base - h - 3, both ? r0(rain) || '<1' : `${rain < 1 ? rain.toFixed(1) : r0(rain)} mm`, halo); }
      });
      return top;
    };
    // Under the chart: one number for each three hours, right under the bars.
    const block = (fn) => { for (let i = hrs.findIndex(third); i < hrs.length; i += 3) fn(PAD + (i + 1.5) * W, hrs.slice(i, i + 3)); };
    const windRow = (y, f) => block((x, p) => { // the strongest of the three hours; the arrow points where it blows to
      const h = p.reduce((a, b) => (f(b) > f(a) ? b : a)), v = f(h), strong = v >= 60;
      const g = svgEl('g', { transform: `translate(${x - 10} ${y - 4}) rotate(${h.dir + 180}) scale(.52)` }); g.append(svgEl('path', { d: 'M0-9l5 9H1.5v9h-3V0H-5z', fill: strong ? '#e4572e' : 'var(--wind)' })); svg.append(g);
      text(x - 3, y, `${r0(v)}`, { ...halo, 'text-anchor': 'start', 'font-weight': strong ? 700 : 500, fill: strong ? 'var(--hot)' : 'var(--ink)' });
    });
    const cell = (x, y, t, color, dark, bold) => { if (dark > 0) svg.append(svgEl('rect', { x: x - 1.5 * W + 2, y: y - 14, width: 3 * W - 4, height: 20, rx: 5, fill: color, opacity: dark.toFixed(2) })); text(x, y, t, { 'font-weight': bold ? 700 : 500 }); };
    const every3 = (f, y, t) => hrs.forEach((h, i) => { if (third(h) && f(h) != null) text(mid(i), y(f(h)) - 7, t(f(h)), halo); });

    // Clouds are drawn as clouds: one for each three hours, bigger and darker the more of the sky it covers.
    // The higher the level, the paler.
    const every = (f, fn) => block((x, p) => { const v = p.reduce((a, h) => a + (f(h) || 0), 0) / p.length; if (v >= 5) fn(x, v, 0.4 + 0.6 * Math.sqrt(v / 100)); });
    const clouds = (f, base, tall, wide, dark) => every(f, (x, v, k) => svg.append(svgEl('path', { d: 'M7 19h10.5a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6-1.2A4.6 4.6 0 0 0 7 19z', transform: `translate(${x} ${base}) scale(${(k * wide / 19.8).toFixed(3)} ${(k * tall / 13.4).toFixed(3)}) translate(-12.1 -19)`, fill: 'var(--cloud)', opacity: (dark * (0.35 + 0.65 * v / 100)).toFixed(2) })));

    const V = {
      all() {
        clouds((h) => h.cloud, 68, 13, 28, 1);
        const lo = Math.floor(Math.min(...hrs.map((h) => h.temp))) - 1, hi = Math.max(lo + 8, Math.ceil(max(hrs, (h) => h.temp)) + 1), y = (t) => 142 - (t - lo) / (hi - lo) * 56;
        for (let t = Math.ceil(lo / 5) * 5; t <= hi; t += 5) rule(y(t), `${t}°`, t === 0);
        bars(208, 48);
        line((h) => h.temp, y, split(y(0), '#e4572e', '#2f80ed')); every3((h) => h.temp, y, (t) => `${r0(t) || 0}°`);
        windRow(225, (h) => h.gust);
        block((x, p) => { const v = Math.min(...p.map((h) => h.feels)); cell(x, 249, `${r0(v) || 0}°`, v <= 0 ? '#2f80ed' : '#e4572e', Math.min(0.45, 0.08 + Math.abs(v) / 50), v <= -15); });
        block((x, p) => cell(x, 271, `${Math.round(p.reduce((a, h) => a + h.frz, 0) / p.length / 50) * 50}`, '', 0));
        marks.push([61, 'Clouds'], [221, 'Gusts'], [245, 'Feels'], [267, '0° m']);
        return [['lt', 'Temperature'], ['ls', 'Snow in 3 hours'], ['lr', 'Rain in 3 hours']];
      },
      wind() {
        const high = hrs.some((h) => h.ridge != null), top = Math.max(40, Math.ceil(max(hrs.flatMap((h) => [h.gust, h.ridge]), (v) => v) / 20) * 20), y = (v) => 204 - v / top * 122;
        for (let v = 0; v <= top; v += top > 100 ? 40 : 20) rule(y(v), v);
        svg.append(svgEl('polygon', { points: `${mid(0)},204 ${path((h) => h.wind, y)} ${mid(hrs.length - 1)},204`, fill: 'var(--wind)', opacity: 0.16 }));
        line((h) => h.wind, y, 'var(--wind)'); if (high) line((h) => h.ridge, y, 'var(--ridge)', { 'stroke-dasharray': '1 5' }); line((h) => h.gust, y, 'var(--gust)');
        every3((h) => h.gust, y, (v) => `${r0(v)}`); windRow(225, (h) => h.wind); marks.push([221, 'Wind']);
        return [['lw', 'Wind, km/h'], ['lg', 'Gusts'], ...(high ? [['lh', 'On ridges']] : [])];
      },
      cloud() {
        const rows = [['Upper', 'high', '8 km +'], ['Middle', 'midC', '3–8 km'], ['Lower', 'low', '0–3 km']];
        rows.forEach(([n, k, high], r) => { const y0 = 60 + r * 35; marks.push([y0 + 12, n], [y0 + 24, high]); clouds((h) => h[k], y0 + 30, 29, 3 * W - 1, [0.42, 0.7, 1][r]); });
        marks.push([178, 'All'], [206, 'Vis.']);
        block((x, p) => { // right under the clouds: the average of the three hours, and the worst view
          text(x, 182, `${r0(p.reduce((a, h) => a + h.cloud, 0) / p.length)}%`, { 'font-weight': 600 });
          const seen = p.map((h) => h.vis).filter((v) => v != null); if (!seen.length) return; const vis = Math.min(...seen), fog = vis < 1000; text(x, 210, vis >= 10000 ? '10+' : vis >= 1000 ? r0(vis / 1000) : (vis / 1000).toFixed(1), { 'font-weight': fog ? 700 : 500, fill: fog ? 'var(--hot)' : 'var(--ink2)' });
        });
        return [['lc', 'Bigger cloud = more of the sky covered'], ['', 'Vis.: how far you can see, in km']];
      },
      snow() {
        const under = svgEl('g', {}); svg.append(under);
        const top = bars(188, 108, true); for (let v = 0; v <= top; v += top > 100 ? 50 : 10) { rule(188 - v / top * 108, v % 50 ? v : v ? `${v} cm` : 0); under.append(svg.lastChild); }
        marks.push([211, '%']);
        block((x, p) => { const v = Math.max(...p.map((h) => h.prob || 0)); cell(x, 214, `${v}`, 'var(--rain)', v / 100 * 0.35, v >= 50); });
        return [['ls', 'Snow in 3 hours'], ['lo', 'Already fallen'], ['lr', 'Rain in 3 hours'], ['', '%: chance']];
      },
      frz() {
        const here = data.elevation, f = (h) => h.frz, lo = Math.floor(Math.min(here, ...hrs.map(f)) / 500) * 500, hi = Math.max(lo + 1500, Math.ceil(max(hrs, f) / 500) * 500), y = (v) => 210 - (v - lo) / (hi - lo) * 128, step = hi - lo > 2500 ? 1000 : 500;
        for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) rule(y(v), v);
        svg.append(svgEl('line', { x1: PAD, x2: last, y1: y(here), y2: y(here), stroke: 'var(--ink)', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }));
        line(f, y, split(y(here), '#e4572e', '#2f80ed')); every3(f, y, (v) => `${Math.round(v / 50) * 50}`);
        return [['lt', 'Height where it is 0°, in m'], ['lm', 'This spot']];
      }
    };
    // Rain and snow are only explained when there is some this week.
    const falls = hrs.map((h) => Conditions.fall(h.code, h.snow, h.precip)), wet = falls.some((f) => f && !f.snow), white = falls.some((f) => f && f.snow);
    const legend = V[show]().filter(([c]) => (c !== 'lr' || wet) && (!/^l[so]$/.test(c) || white));
    at.legend.textContent = '';
    legend.forEach(([c, t]) => { const s = el('span'); if (c) s.append(el('i', c)); s.append(t); at.legend.append(s); });
    const nowIdx = hrs.findIndex((h) => new Date(h.time) > new Date()) - 1;
    if (nowIdx >= 0) svg.append(svgEl('line', { x1: mid(nowIdx), x2: mid(nowIdx), y1: 56, y2: H, stroke: 'var(--ink)', 'stroke-width': 1.5, 'stroke-dasharray': '2 2' }));

    // The numbers on the left stay in view while the chart scrolls under them.
    const axis = el('div', 'chartAxis'); marks.forEach(([y, t]) => { const m = el('span', '', `${t}`); m.style.top = `${y * k}px`; axis.append(m); });
    const tip = el('div', 'chartTip'), cur = svgEl('line', { y1: 56, y2: H, stroke: 'var(--ink)', 'stroke-width': 1, opacity: 0 }); tip.hidden = true; svg.append(cur);
    const keep = at.wrap.scrollLeft; at.chart.textContent = ''; at.chart.append(axis, svg, tip); at.wrap.scrollLeft = keep;
    at.chart.style.setProperty('--k', k);
    // How far along the chart, also when the full screen is turned on its side with CSS.
    const along = (e) => { const r = svg.getBoundingClientRect(); return at.turned && at.turned() ? e.clientY - r.top : e.clientX - r.left; };
    // Everything about one hour: a tap, or the mouse over it.
    const point = (e) => {
      const i = Math.floor((along(e) / k - PAD) / W), h = hrs[i];
      if (!h || (e.type === 'click' && !tip.hidden && tip.dataset.i === `${i}`)) { hide(); return; }
      const f = Conditions.fall(h.code, h.snow, h.precip), row = (k, ...v) => { const d = el('div'); d.append(el('span', '', k), el('b', '', v.join(''))); tip.append(d); };
      tip.textContent = ''; tip.dataset.i = i; tip.hidden = false; const when = el('strong'); when.append(el('span', '', dayName(h.time.slice(0, 10), data.days.findIndex((d) => h.time.startsWith(d.date)))), ` ${h.time.slice(11, 16)}`); tip.append(when);
      row('Temperature', `${r0(h.temp) || 0}°`); row('Feels like', `${r0(h.feels) || 0}°`); row(f && f.snow ? 'Snow' : 'Rain', f ? f.text : '0', h.prob != null ? ` · ${h.prob}%` : '');
      row('Wind', `${r0(h.wind)} km/h`); row('Wind gusts', `${r0(h.gust)} km/h`); if (h.ridge != null) row('Ridges', `${r0(h.ridge)} km/h`);
      row('Clouds', `${r0(h.cloud)}%`); row('Freezing level', `${Math.round(h.frz / 50) * 50} m`);
      const x = mid(i), px = x * k, left = at.wrap.scrollLeft, side = px + 14 + tip.offsetWidth > left + at.wrap.clientWidth - 20;
      tip.style.left = `${side ? px - 10 - tip.offsetWidth : px + 10}px`; cur.setAttribute('x1', x); cur.setAttribute('x2', x); cur.setAttribute('opacity', 0.7);
    };
    const hide = () => { tip.hidden = true; cur.setAttribute('opacity', 0); };
    svg.addEventListener('click', (e) => { if (!matchMedia('(hover: hover)').matches) point(e); });
    svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') point(e); });
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    return { W: W * k, PAD: PAD * k };
  }

  // What the chart shows. The choice stays for the next place too.
  const kept = () => { try { const v = localStorage.getItem('tura.chart'); return KINDS.some(([k]) => k === v) ? v : 'all'; } catch { return 'all'; } };
  let show = kept();
  function drawPicker() {
    at.picker.textContent = '';
    KINDS.forEach(([k, name]) => {
      const b = el('button', k === show ? 'on' : '', name); b.type = 'button'; b.setAttribute('aria-pressed', k === show);
      b.onclick = () => { if (k === show) return; show = k; try { localStorage.setItem('tura.chart', k); } catch { /* private window */ } const h = hour(); drawPicker(); geo = drawChart(); hour(h); at.picker.querySelector('.on').scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); };
      at.picker.append(b);
    });
  }

  function arrow(deg) {
    // Arrow points where the wind blows to.
    return `<svg class="ic" viewBox="0 0 24 24"><g transform="rotate(${deg + 180} 12 12)"><path d="M12 3l5 9h-3.5v9h-3v-9H7z" fill="#14a3a3"/></g></svg>`;
  }

  // The wind with its gusts underneath, so the numbers never run into the next column.
  function windCell(icon, speed, gust) {
    const c = el('span', 'wd'), n = el('span', 'wn', `${r0(speed)}`);
    if (gust >= 40) n.append(el('small', gust >= 60 ? 'gust' : '', `${r0(gust)}`));
    c.append(ico(icon, 'arr'), n); return c;
  }

  function drawTable() {
    const d = data.days[dayIdx];
    at.dayTitle.textContent = `Hour by hour · ${DATE.format(new Date(d.date + 'T12:00'))}`;
    const box = at.table;
    box.textContent = '';
    // High up, the wind on open ridges gets its own column.
    const high = data.hours.some((h) => h.ridge != null); box.classList.toggle('high', high);
    const head = el('div', 'hrow hhead');
    ['Hour', '', 'Temp', 'Rain/snow', 'Wind km/h', ...(high ? ['Ridges'] : []), 'Clouds', '0° lvl m', 'Vis. km'].forEach((t) => head.append(el('span', null, t)));
    box.append(head);
    data.hours.filter((h) => h.time.startsWith(d.date)).forEach((h) => {
      const row = el('div', 'hrow');
      const f = Conditions.fall(h.code, h.snow, h.precip), pr = f ? f.text : '–';
      const prEl = el('span', f ? (f.snow ? 'sn' : 'rn') : 'muted', pr);
      if (h.prob != null && h.prob >= 20) {
        if (pr === '–') prEl.textContent = '';
        prEl.append(el('small', null, `${h.prob}%`));
      }
      const wind = windCell(arrow(h.dir), h.wind, h.gust);
      const temp = el('span', 'tp');
      temp.append(el('b', h.temp <= 0 ? 'cold' : 'warm', `${r0(h.temp)}°`), el('small', null, `${r0(h.feels)}°`));
      row.append(el('span', 'tm', h.time.slice(11, 13)), ico(Icons.weather(h.code, h.isDay), 'wi'), temp, prEl, wind, ...(high ? [el('span', h.ridge >= 50 ? 'rdg strong' : 'rdg', h.ridge != null ? `${r0(h.ridge)}` : '–')] : []),
        el('span', null, `${r0(h.cloud)}%`), el('span', null, `${Math.round(h.frz / 50) * 50}`),
        el('span', null, h.vis >= 10000 ? '10+' : h.vis >= 1000 ? `${(h.vis / 1000).toFixed(0)}` : `${(h.vis / 1000).toFixed(1)}`));
      box.append(row);
    });
  }

  function drawChips() {
    const box = at.chips;
    box.textContent = '';
    data.days.forEach((d, i) => {
      const b = el('button', 'chipBtn' + (i === dayIdx ? ' on' : ''));
      b.type = 'button';
      b.append(el('span', null, dayName(d.date, i)), ico(Icons.weather(d.code, 1), 'ci'), el('b', null, `${r0(d.max)}°`), el('small', null, `${r0(d.min)}°`));
      b.onclick = () => { dayIdx = i; drawChips(); drawTable(); scrollChartTo(i); };
      box.append(b);
    });
  }

  let geo = null;
  function scrollChartTo(i) {
    const wrap = at.wrap;
    const first = data.hours.findIndex((h) => h.time.startsWith(data.days[i].date));
    if (geo && first >= 0) wrap.scrollTo({ left: Math.max(0, first * geo.W - 6), behavior: 'smooth' });
  }

  function drawWeek() {
    const ol = at.week;
    ol.textContent = '';
    data.days.forEach((d, i) => {
      const li = el('li');
      const left = el('div');
      left.append(el('b', null, dayName(d.date, i)), el('small', null, d.word));
      const fell = fallen(d), precip = fell ? el('span', fell[0] === 'snow' ? 'sn' : 'rn', fell[1]) : el('span', 'muted', d.prob >= 20 ? '' : '–');
      if (d.prob != null && d.prob >= 20) precip.append(el('small', null, `${d.prob}%`));
      const wind = windCell(Icons.wind(), d.wind, d.gust);
      li.append(ico(Icons.weather(d.code, 1), 'wi'), left, precip, wind, (() => { const t = el('span', 'tp'); t.append(el('b', null, `${r0(d.max)}°`), el('small', null, `${r0(d.min)}°`)); return t; })());
      li.onclick = () => { dayIdx = i; drawChips(); drawTable(); scrollChartTo(i); toTop(); };
      ol.append(li);
    });
  }

  let seq = 0;
  async function load(spot) {
    const mine = ++seq;
    at.chart.textContent = 'Loading forecast…';
    at.chips.textContent = ''; at.table.textContent = ''; at.week.textContent = '';
    try {
      const d = await Conditions.detail(spot.lat, spot.lng);
      if (mine !== seq) return true;
      place = spot; show = kept(); data = d; dayIdx = 0; others = null;
      at.ele.textContent = `${r0(data.elevation)} m`;
      drawPicker(); geo = drawChart();
      drawChips(); drawTable(); drawWeek();
      const nowIdx = Math.max(0, data.hours.findIndex((h) => new Date(h.time) > new Date()) - 2);
      at.wrap.scrollLeft = nowIdx * geo.W - 6;
      if (window.TuraModels) TuraModels.snow({ lat: spot.lat, lng: spot.lng, alt: spot.alt || data.elevation }).then((o) => { if (mine === seq) { others = o; geo = drawChart(); drawWeek(); } }).catch(() => {});
      return true;
    } catch {
      if (mine === seq) at.chart.textContent = 'The detailed forecast needs an internet connection.';
      return false;
    }
  }
  // Where the chart is scrolled to, in hours; and drawing it again after the screen turned or the full screen closed.
  const hour = (h) => (h == null ? (geo ? at.wrap.scrollLeft / geo.W : 0) : (at.wrap.scrollLeft = h * geo.W));
  const redraw = () => { if (!data) return; const h = hour(); show = kept(); drawPicker(); geo = drawChart(); hour(h); };
  if (at.max) at.max.onclick = () => { if (data) full.open(place, hour(), redraw); };
  return { load, hour, redraw };
  }

  const svgIcon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  function maxBtn(b) { b.type = 'button'; b.title = 'Full screen'; b.setAttribute('aria-label', 'Full screen'); b.innerHTML = svgIcon('M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5'); return b; }
  maxBtn($('wxdMax'));

  // The chart alone on the whole screen, on its side on a phone. Android turns the screen by itself in full screen mode;
  // where that isn't allowed (iPhone) the page is turned with CSS instead.
  const full = (() => {
    const box = el('section', 'chartFull'), bar = el('div', 'chartFullBar'), name = el('b'), wrap = el('div', 'chartWrap'), chart = el('div', 'chart'), legend = el('div', 'legend'), picker = el('div', 'chartPick'), x = el('button', 'chartMax');
    name.translate = false; x.type = 'button'; x.title = 'Close'; x.setAttribute('aria-label', 'Close'); x.innerHTML = svgIcon('M6 6l12 12M18 6L6 18');
    wrap.append(chart); bar.append(name, picker, x); box.append(bar, wrap, legend); box.hidden = true; document.body.append(box);
    let done = null, busy = false; const touch = matchMedia('(pointer: coarse)');
    const turned = () => box.classList.contains('turned');
    const v = view({ chart, wrap, legend, picker, chips: el('div'), table: el('div'), week: el('ol'), dayTitle: el('b'), ele: el('i'), turned,
      fit: (H) => Math.max(0.8, Math.min(1.8, (box.clientHeight - bar.offsetHeight - 40) / H)) }, () => {});
    const settle = () => { if (box.hidden || busy) return; box.classList.toggle('turned', touch.matches && innerHeight > innerWidth); v.redraw(); };
    async function open(spot, hour, after) {
      done = after; busy = true; name.textContent = spot.name || ''; box.hidden = false; box.classList.remove('turned');
      history.pushState({ chart: 1 }, '');
      if (touch.matches) {
        try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen0.lock('landscape'); await new Promise((r) => setTimeout(r, 350)); } catch { /* not allowed here: turned with CSS */ }
        box.classList.toggle('turned', innerHeight > innerWidth);
      }
      await v.load(spot); busy = false; if (!box.hidden) { v.redraw(); v.hour(hour); }
    }
    function close(fromHistory) {
      if (box.hidden) return; box.hidden = true;
      try { screen0.unlock(); } catch { /* nothing locked */ }
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      if (!fromHistory) { skip = true; history.back(); }
      if (done) done();
    }
    x.onclick = () => close(false);
    window.addEventListener('resize', settle);
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && !busy) close(false); }); // the phone's back button leaves full screen first
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !box.hidden) { e.stopPropagation(); close(false); } }, true);
    return { open, close, shown: () => !box.hidden };
  })();

  const screen = view({ chart: $('wxdChart'), chips: $('wxdChips'), table: $('wxdTable'), week: $('wxdWeek'), dayTitle: $('wxdDayTitle'), ele: $('wxdEle'), wrap: document.querySelector('#wxDetail .chartWrap'), picker: $('wxdPicker'), max: $('wxdMax'), legend: document.querySelector('#wxDetail .legend') },
    () => $('wxDetail').querySelector('.screenBody').scrollTo({ top: 0, behavior: 'smooth' }));

  // The same forecast as a block inside another panel. load() is up to the caller, so nothing is fetched until it is needed.
  function inline(title) {
    const box = el('div', 'wxInline');
    const at = { chips: el('div', 'dayChips'), chart: el('div', 'chart'), wrap: el('div', 'chartWrap'), dayTitle: el('h3', null, 'Hour by hour'), table: el('div', 'hourTable'), week: el('ol', 'week'), ele: el('span'), picker: el('div', 'chartPick'), max: maxBtn(el('button', 'chartMax')), legend: el('div', 'legend') };
    const bar = el('div', 'chartBar'); bar.append(at.picker, at.max);
    at.wrap.append(at.chart);
    const foot = el('p', 'muted small'); foot.append("Forecast from Open-Meteo for this spot's height (", at.ele, ').');
    const head = el('h3', 'wxiHead', title);
    box.append(head, at.chips, bar, at.wrap, at.legend, at.dayTitle, at.table, el('h3', null, 'Next 7 days'), at.week, foot);
    const v = view(at, () => head.scrollIntoView({ block: 'start', behavior: 'smooth' }));
    return { box, load: v.load, wrap: at.wrap };
  }

  function open(spot, closeCb) {
    onClose = closeCb;
    $('wxdName').textContent = spot.name || 'This spot';
    $('wxdSub').textContent = spot.alt != null ? `${spot.alt} m` : '';
    $('wxDetail').hidden = false;
    history.pushState({ wx: 1 }, '');
    return screen.load(spot);
  }

  function close(fromHistory) {
    if ($('wxDetail').hidden) return;
    $('wxDetail').hidden = true;
    if (!fromHistory) history.back();
    if (onClose) onClose();
  }
  $('wxBack').onclick = () => close(false);
  // Android back button closes the screen.
  window.addEventListener('popstate', () => { if (skip) { skip = false; return; } if (full.shown()) full.close(true); else close(true); });

  return { open, inline };
})();
