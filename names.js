/* Names for the search box: peaks, huts, passes, mountain groups, lakes, slopes, lifts, trails, towns and villages in Romania
   (data/names.json, made by tools/osm.py), the ski resorts, and what the map search on the internet finds, all put in one
   order. The list is in the app itself, so it forgives typing mistakes and works without signal. */
(() => {
  'use strict';
  const S = window.TuraSearch;
  // kind: [what it is called, zoom, how much it counts among equals]
  const KINDS = { range: ['Mountains', 11, 0.14], peak: ['Peak', 14, 0.04], hut: ['Hut', 14, 0.08], shelter: ['Shelter', 14, 0.05], pass: ['Pass', 14, 0.04], lake: ['Lake', 14, 0.03], cave: ['Cave', 15, 0.02], fall: ['Waterfall', 15, 0.03],
    ridge: ['Ridge', 14, 0], valley: ['Valley', 14, 0], slope: ['Ski slope', 15, 0.03], lift: ['Ski lift', 15, 0.02], town: ['Town', 13, 0.14], village: ['Village', 14, 0.03], trail: ['Marked trail', 14, -0.1] };
  // The kinds that a word such as "refugiul" or "sat" in the search stands for.
  const ASKED = { hut: ['hut', 'shelter'], peak: ['peak', 'range'], range: ['range'], pass: ['pass'], lake: ['lake'], town: ['village', 'town'], trail: ['trail'], cave: ['cave'], fall: ['fall', 'valley'], ski: ['slope', 'lift'] };
  const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lng - b.lng) * 78);
  let list = null;
  function load() {
    if (!list) {
      list = Conditions.json('data/names.json').then((j) => Object.keys(KINDS).flatMap((k) => (j[k] || []).map(([name, lat, lng, c, more]) => ({ k, name, lat, lng, county: j.c[c], more, words: S.norm(name).split(' ') }))));
      list.catch(() => { list = null; });
    }
    return list;
  }
  const wanted = (kinds) => new Set([...kinds].flatMap((k) => ASKED[k] || []));

  // How well something fits: the words first, then the kind that was asked for, then what is close by, high or well known.
  function rank(asked, near, mode, x, s) {
    const kind = KINDS[x.k], ski = asked.kinds.has('ski'), want = wanted(asked.kinds), own = S.parse(x.name).core.length;
    let r = s + (kind ? kind[2] : 0) + 0.15 * Math.exp(-km(near, x) / 60);
    if (own <= asked.core.length) r += 0.15; // the whole name, not a part of a longer one
    if (want.has(x.k)) r += ski ? 0.3 : 0.4;
    if (x.k === 'peak' && x.more) r += x.more / 25000;
    if ((x.k === 'slope' || x.k === 'lift') && !ski) r -= mode === 'ski' ? 0 : 0.15;
    if (x.k === 'trail' && mode === 'hike') r += 0.08;
    return r;
  }
  async function find(asked, near, mode, most = 6) {
    if (!asked.core.length) return [];
    const all = await load(), want = wanted(asked.kinds), hits = [];
    all.forEach((x) => { const s = S.score(asked.core, x.words); if (s > 0) hits.push([s, x]); });
    const best = Math.max(0, ...hits.map(([s]) => s)), floor = best >= 0.75 ? 0.6 : 0.3;
    // "refugiul Călțun" wants the shelter and not the lake, as long as there is one.
    const only = !asked.kinds.has('ski') && hits.some(([s, x]) => s >= 0.75 && want.has(x.k));
    const count = {}, seen = [];
    const out = hits.filter(([s, x]) => s >= floor && (!only || want.has(x.k) || s >= 0.95)).map(([s, x]) => ({ x, r: rank(asked, near, mode, x, s) })).sort((a, b) => b.r - a.r)
      .filter(({ x }) => { if (seen.some((y) => y.k === x.k && y.name === x.name && km(x, y) < 3)) return false; seen.push(x); count[x.k] = (count[x.k] || 0) + 1; return count[x.k] <= (want.has(x.k) || x.k === 'peak' ? most : 3); }).slice(0, most)
      .map(({ x, r }) => ({ lat: x.lat, lng: x.lng, name: x.name, r, k: x.k, kind: KINDS[x.k][0], zoom: KINDS[x.k][1], trail: x.k === 'trail' ? x.more : 0,
        sub: [KINDS[x.k][0], x.k !== 'trail' && x.more ? `${x.more} m` : '', x.county].filter(Boolean).join(' · ') }));
    // Slopes and lifts are known by their resort.
    await Promise.all(out.filter((x) => x.k === 'slope' || x.k === 'lift').map(async (x) => { const r = await TuraResorts.at(x.lat, x.lng, 6).catch(() => null); if (r) x.sub = `${x.kind} · ${r.name}`; }));
    return out;
  }
  window.TuraNames = { load, find, rank };
})();
