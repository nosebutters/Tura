/* Ski resorts and webcams near a place. A tap on a ski slope or lift shows whose it is, with a button to the resort's own
   website. The list is prepared by tools/places.py. The app only links to these sites; the small live pictures come from
   foto-webcam.eu, which allows them as long as they open the camera's page. */
(() => {
  'use strict';
  const T = window.Tura; if (!T) return;
  const { el } = T, FOTO = 'https://www.foto-webcam.eu/webcam/', RAD = Math.PI / 180;
  const far = (a, b, c, d) => Math.hypot((a - c) * 111.2, (b - d) * 111.2 * Math.cos(a * RAD)); // km
  let list = null;
  function load() {
    if (!list) {
      list = Conditions.json('data/places.json').then((j) => ({
        r: j.r.map(([name, lat, lng, site, cam, s, w, n, e, land]) => ({ name, lat, lng, site, cam, land: e == null ? 'RO' : land || '', also: e == null && (j.also || {})[name] || '', box: e == null ? null : [s, w, n, e] })),
        c: j.c.map(([name, lat, lng, u, dir]) => (dir == null ? { name, lat, lng, url: u } : { name, lat, lng, url: `${FOTO}${u}/`, pic: `${FOTO}${u}/current/180.jpg` }))
      }));
      list.catch(() => { list = null; });
    }
    return list;
  }
  const host = (u) => { try { return new URL(u).hostname.replace(/^(www|m)\./, ''); } catch { return ''; } };
  // The resort a place belongs to. In the Alps resorts have an outline, and the smallest one around the place wins.
  async function at(lat, lng, km = 5) {
    let best = null;
    (await load()).r.forEach((r) => {
      let d;
      if (r.box) {
        const [s, w, n, e] = r.box; d = far(lat, lng, Math.min(n, Math.max(s, lat)), Math.min(e, Math.max(w, lng)));
        if (d > Math.min(km, 1.5)) return; d += far(s, w, n, e) / 100;
      } else { d = far(lat, lng, r.lat, r.lng); if (d > km) return; }
      if (!best || d < best.d) best = { ...r, d };
    });
    return best;
  }
  async function cams(lat, lng, km = 15, most = 2) {
    const j = await load(), seen = new Set();
    return [...j.r.filter((r) => r.cam).map((r) => ({ name: r.name, lat: r.lat, lng: r.lng, url: r.cam })), ...j.c].map((c) => ({ ...c, d: far(lat, lng, c.lat, c.lng), host: host(c.url) }))
      .filter((c) => c.d <= km).sort((a, b) => a.d - b.d).filter((c) => !seen.has(c.url) && seen.add(c.url)).slice(0, most);
  }

  // Ski resorts for the search box; "ski" or "pârtie" alone gives the ones closest to the middle of the map.
  const LAND = { RO: 'Romania', AT: 'Austria', CH: 'Switzerland', IT: 'Italy', FR: 'France', DE: 'Germany', SI: 'Slovenia', LI: 'Liechtenstein' };
  async function find(asked, near, most = 5) {
    const ski = asked.kinds.has('ski'), hit = (r, s) => ({ lat: r.lat, lng: r.lng, name: r.name, s, sub: ['Ski resort', LAND[r.land]].filter(Boolean).join(' · ') });
    const all = (await load()).r, away = (r) => far(near.lat, near.lng, r.lat, r.lng);
    if (!asked.core.length) return ski ? all.map((r) => [away(r), r]).sort((a, b) => a[0] - b[0]).slice(0, most).map(([d, r]) => ({ ...hit(r, 1), sub: `Ski resort · ${Math.round(d)} km away` })) : [];
    // "Cabana Omu" is no ski resort, "Muntele Mic" is: without the word ski, all the words have to fit.
    const words = ski || !asked.kinds.size ? asked.core : TuraSearch.norm(asked.full).split(' ');
    const found = all.map((r) => [TuraSearch.score(words, r.name, r.also), r]).filter(([s]) => s > 0), best = Math.max(0, ...found.map(([s]) => s));
    return found.filter(([s]) => s >= (best >= 0.6 ? 0.6 : 0.3)).sort((a, b) => b[0] - a[0] || (b[1].land === 'RO') - (a[1].land === 'RO') || away(a[1]) - away(b[1])).slice(0, most).map(([s, r]) => hit(r, s));
  }

  // Every other webcam: Roxy World's list in Romania, Windy's map anywhere else.
  const all = (lat, lng) => (Access.inRomania(lat, lng)
    ? { title: 'All webcams in Romania', sub: 'roxy-world.ro', url: `https://www.roxy-world.ro/camere-live-${T.mode() === 'hike' ? 'munte' : 'schi'}` }
    : { title: 'More webcams on a map', sub: 'Windy', url: `https://www.windy.com/-Webcams/webcams?${lat.toFixed(3)},${lng.toFixed(3)},11` });
  // A resort's own webcams, or the closest camera when it is practically next door.
  const camOf = async (r) => r.cam || ((await cams(r.lat, r.lng, 4, 1))[0] || {}).url;

  // ---------- the slope or lift under a tap ----------
  const KIND = { '#2E9E4F': 'Green slope', '#1E6FD6': 'Blue slope', '#D7263D': 'Red slope', '#15191f': 'Black slope', '#F08A00': 'Freeride slope', '#0E9488': 'Cross-country track' };
  function line(p) {
    const R = window.TuraRelief; if (!R || !R.skiAt || !T.overlayIds().includes('ski')) return null;
    const px = 40075016 * Math.cos(p.lat * RAD) / (256 * 2 ** T.zoom());
    return R.skiAt(p.lat, p.lng, Math.max(12, px * (T.is3d() ? 22 : 16)));
  }
  // Top part of the small card on the map; null when there is no slope or lift there.
  function head(p, changed) {
    const l = line(p); if (!l) return null;
    const box = el('div', 'skiHead'), lift = l.t === 'lift', kind = lift ? 'Ski lift' : l.t === 'tour' ? 'Ski touring route' : l.c === '#1E6FD6' && !l.d ? 'Ski slope' : KIND[l.c] || 'Ski slope';
    const name = el('b', `skiPill${lift ? ' lift' : ''}`, l.n || kind); if (l.n) name.translate = false; if (!lift) name.style.background = l.c;
    const sub = el('small', 'muted'); if (l.n) sub.append(el('span', '', kind));
    box.append(name, sub);
    at(p.lat, p.lng, 6).then(async (r) => {
      if (!r) return;
      const cam = await camOf(r);
      if (sub.childNodes.length) sub.append(' · '); const who = el('span', '', r.name); who.translate = false; sub.append(who);
      const row = el('div', 'skiGo'), go = (text, url, cls) => { const a = el('a', cls, text); a.href = url; a.target = '_blank'; a.rel = 'noopener'; row.append(a); return a; };
      if (r.site) go('Resort website', r.site, 'main').title = host(r.site); if (cam) go('Webcams', cam, r.site ? '' : 'main');
      if (row.childNodes.length) box.append(row); changed();
    }).catch(() => {});
    return box;
  }
  window.TuraResorts = { find, load, at, cams, camOf, all, line, head, host };
})();
