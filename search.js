/* Understands what is typed in the search box. "ski Buscat", "partia buscat" and "Buscta" all mean Buscat: words that only
   say what kind of place it is are taken off, accents don't matter, and small typing mistakes are forgiven. */
(() => {
  'use strict';
  const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const KIND = {
    ski: /^(ski|skii|schi|schiabil|skiresort|skiing|partie|partia|partii|partiile|piste|slopes?|resort|statiunea?|domeniul?|telescaunu?l?|teleschiu?l?|telegondola|gondola|telecabina|skilift|lift|snowboard|skipass)$/,
    hut: /^(cabana|cabane|cab|refugiul?|hut|hutte|chalet|rifugio)$/, peak: /^(varful?|vf|peak|munte|muntele|mount|mt)$/,
    lake: /^(lacul?|lake)$/, pass: /^(pasul?|saua|pass)$/, range: /^(muntii|masivul?|mountains)$/, trail: /^(traseul?|trasee|poteca|poteci|trail|trails|hike|marcajul?)$/,
    town: /^(sat|satul|comuna|orasul?|municipiul|catunul?|village|town)$/, cave: /^(pestera|pesteri|avenul?|cave)$/, fall: /^(cascada|canionul?|waterfall|canyon)$/
  };
  const FILL = /^(de|la|din|in|pe|the|at|to|si|and|webcams?|camera|camere|vremea?|weather|meteo)$/, LONG = { vf: 'Vârful', cab: 'Cabana', mt: 'Muntele' };
  // "7 scari" and "Șapte Scări" are the same.
  const NUM = { 1: 'unu', 2: 'doua', 3: 'trei', 4: 'patru', 5: 'cinci', 6: 'sase', 7: 'sapte', 8: 'opt', 9: 'noua', 10: 'zece', 12: 'doisprezece' };

  // What was typed, taken apart: the words that name the place, and the kinds of place that were mentioned.
  function parse(q) {
    const raw = q.trim().split(/\s+/), kinds = new Set(), core = [], text = [];
    raw.forEach((r) => {
      const w = norm(r).split(' '), k = w.length === 1 && Object.keys(KIND).find((x) => KIND[x].test(w[0]));
      if (k) kinds.add(k); else if (w[0] && !(w.length === 1 && FILL.test(w[0]))) { core.push(...w); text.push(r); }
    });
    return { core, kinds, text: text.join(' '), full: raw.map((r) => LONG[norm(r)] || r).join(' ') };
  }
  // How many letters differ, up to a limit; two letters swapped count as one.
  function apart(a, b, most) {
    if (Math.abs(a.length - b.length) > most) return most + 1;
    let p2 = [], p1 = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        row[j] = Math.min(p1[j] + 1, row[j - 1] + 1, p1[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], p2[j - 2] + 1);
      }
      p2 = p1; p1 = row;
    }
    return p1[b.length];
  }
  function word(w, list) {
    let best = 0;
    list.forEach((t) => {
      let s = 0;
      if (t === w || NUM[t] === w || NUM[w] === t) s = 1; else if (t.startsWith(w)) s = 0.9; else if (w.length > 3 && t.includes(w)) s = 0.6;
      else if (w.length > 3 && (t[0] === w[0] || t[1] === w[0] || t[0] === w[1])) { const n = w.length > 6 ? 2 : 1, d = Math.min(apart(w, t, n), apart(w, t.slice(0, w.length), n)); if (d <= n) s = 0.5 - d * 0.1; }
      if (s > best) best = s;
    });
    return best;
  }
  // 0 = no match, 1 = the name itself. Every word has to be found; other names of a place count a little less.
  function score(core, name, also = '') { // name: as text, or already taken apart into words
    if (!core.length) return 0;
    const a = Array.isArray(name) ? name : norm(name).split(' '), b = norm(also).split(' ').filter(Boolean); let sum = 0, own = false;
    for (const w of core) {
      const x = word(w, a), y = b.length ? word(w, b) * 0.7 : 0; if (!x && !y) return 0;
      if (x >= y) own = true; sum += Math.max(x, y);
    }
    return sum / core.length + (own && a[0].startsWith(core[0]) ? 0.05 : 0);
  }
  window.TuraSearch = { norm, parse, score };
})();
