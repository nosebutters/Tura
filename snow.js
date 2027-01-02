/* Snow seen by satellite (window.TuraSnow, drawn as the "snow" layer of TuraTerrain).
   Two sources go together. Sharp: the Romanian mountains at about 20 m from Sentinel-2, prepared every day by tools/snow.py.
   Rough: everywhere, about 400 m, from three NASA satellites that pass daily. Both say for every point which was the last
   day with a clear view and what was there then, so "no snow" and "hidden by clouds" are never mixed up. */
window.TuraSnow = (() => {
  'use strict';
  const G = window.TuraTerrain, DAY = 864e5, dayNow = () => Math.floor(Date.now() / DAY);
  const HOME = 'https://raw.githubusercontent.com/nosebutters/Tura/snow-data/';
  const canvas = (n = 256) => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
  // A small store for finished work: the newest pieces stay, a failed one may be asked again.
  const store = (max) => { const m = new Map(); return (k, make) => { let v = m.get(k); if (v) { m.delete(k); m.set(k, v); return v; } v = make(); m.set(k, v); v.catch(() => m.delete(k)); if (m.size > max) m.delete(m.keys().next().value); return v; }; };

  // ---------- rough: NASA ----------
  const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/{s}_NDSI_Snow_Cover/default/{d}/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png';
  const SATS = ['VIIRS_NOAA20', 'VIIRS_NOAA21', 'MODIS_Aqua'], BACK = 10;
  // NASA's pictures keep a number for each point (0 bare, 1-100 snow, above that clouds, night, water...), but show most of
  // them as "nothing". With a plain grey palette put in, the browser hands the numbers over as they are.
  const crc = (b) => { let c = -1; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; } return ~c >>> 0; };
  const GREY = (() => { const b = new Uint8Array(780), v = new DataView(b.buffer); v.setUint32(0, 768); b.set([80, 76, 84, 69], 4); for (let i = 0; i < 256; i++) b.fill(i, 8 + i * 3, 11 + i * 3); v.setUint32(776, crc(b.subarray(4, 776))); return b; })();
  async function numbers(url) {
    const r = await fetch(url); if (!r.ok) throw new Error('no picture');
    const b = new Uint8Array(await r.arrayBuffer()), v = new DataView(b.buffer), keep = [b.subarray(0, 8)], water = new Set();
    if (b[25] !== 3) throw new Error('not the kind of picture we know');
    for (let p = 8; p < b.length;) {
      const n = v.getUint32(p), t = String.fromCharCode(...b.subarray(p + 4, p + 8));
      if (t === 'PLTE') {
        if (b[p + 9] !== 255 || b[p + 8] || b[p + 10]) throw new Error('an empty picture'); // the day has not been worked out yet: other colours, all points 0
        for (let i = 101; i < n / 3; i++) { const [x, y, z] = b.subarray(p + 8 + i * 3, p + 11 + i * 3); if ((!x && !y && z === 255) || (x === 35 && y === 35 && z === 117)) water.add(i); }
        keep.push(GREY);
      }
      else if (/IHDR|IDAT|IEND/.test(t)) keep.push(b.subarray(p, p + 12 + n));
      p += 12 + n;
    }
    return { px: await pixels(new Blob(keep, { type: 'image/png' }), 256), water };
  }
  // The red part of a picture is all there is: these are numbers, not colours.
  async function pixels(blob, size) {
    const im = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = size ? canvas(size) : Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(im, 0, 0); const d = ctx.getImageData(0, 0, c.width, c.height).data, out = new Uint8Array(c.width * c.height);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
    return out;
  }
  const dateOf = (day) => new Date(day * DAY).toISOString().slice(0, 10);
  const roughs = store(20);
  // For each point of a tile: the share of ground under snow (0-1) and the day it was last seen, 0 = hidden all along.
  const rough = (z, x, y) => roughs(`${dayNow()}/${z}/${x}/${y}`, async () => {
    const share = new Float32Array(65536), day = new Uint16Array(65536), now = dayNow(); let left = 65536, got = 0;
    // From today backwards, and only as far as needed.
    for (const some of [[0, 1, 2], [3, 4, 5], [6, 7, 8, 9]]) {
      const days = await Promise.all(some.map((back) => Promise.all(SATS.map((s) => numbers(L.Util.template(GIBS, { s, d: dateOf(now - back), z, x, y })).catch(() => null)))));
      days.forEach((day1, n) => {
        const seen = day1.filter(Boolean), d = now - some[n]; if (!seen.length) return; got++;
        for (let i = 0; i < 65536; i++) {
          if (day[i]) continue;
          let sum = 0, k = 0;
          for (const { px, water } of seen) { const v = px[i]; if (v <= 100) { k++; sum += v ? Math.min(1, v * 0.0145) : 0; } else if (water.has(v)) k++; }
          if (k) { share[i] = sum / k; day[i] = d; left--; }
        }
      });
      if (left < 1300) break;
    }
    if (!got) throw new Error('no pictures');
    return { share, day };
  });

  // ---------- sharp: Sentinel-2, prepared by tools/snow.py ----------
  let about = null, asked = 0;
  function info() {
    if (!about || Date.now() - asked > 36e5) {
      asked = Date.now();
      about = fetch(`${HOME}index.json`).then((r) => (r.ok ? r.json() : null)).then((j) => j && { ...j, has: new Set(j.squares), last: Math.floor(Date.parse(j.made) / DAY) }).catch(() => { asked = 0; return null; });
    }
    return about;
  }
  const open = (j, name) => fetch(`${HOME}${name}.png`).then(async (r) => {
    if (!r.ok) throw new Error('no map');
    const v = await pixels(await r.blob()), top = j.last + 2, old = dayNow() - 31, share = new Uint8Array(v.length), day = new Uint16Array(v.length); // one byte a point: see tools/snow.py
    for (let i = 0; i < v.length; i++) if (v[i] >= 32) { const d = top - ((top - v[i]) & 31); if (d >= old) { day[i] = d; share[i] = v[i] >> 5; } }
    return { kind: share, day };
  });
  const sharps = store(14), wholes = store(1);
  const square = async (x, y) => { const j = await info(); return j && j.has.has(`${x}_${y}`) ? sharps(`${j.made}/${x}_${y}`, () => open(j, `${x}_${y}`)).catch(() => null) : null; };
  const whole = async () => { const j = await info(); return j && wholes(j.made, async () => { const w = await open(j, 'all'), xs = j.squares.map((s) => +s.split('_')[0]); return { ...w, x: j.x, y: j.y, w: (Math.max(...xs) - j.x + 1) * j.small, n: j.small }; }).catch(() => null); };

  // ---------- the two together ----------
  const SHARE = [0, 0, 0.22, 0.36, 0.5, 0.64, 0.78, 1]; // what the kinds 1-7 of the sharp map stand for
  const PATCHY = 0.15;
  // One answer from both. mean = what the sharp map shows on average over a whole rough point, to compare like with like.
  function both(kind, day, mean, rShare, rDay) {
    if (!day) return rDay ? { s: rShare, d: rDay, rough: true } : null;
    const s = SHARE[kind];
    if (rDay > day) {
      if (rShare >= 0.5 && mean <= 1.5) return { s: rShare, d: rDay, rough: true }; // it has snowed since, or there is snow under trees that hide it from the sharp eye
      if ((rShare >= 0.4 && mean >= 4) || (rShare < PATCHY && mean <= 1.5)) return { s, d: rDay, sharp: day }; // still the same
    }
    return { s, d: day };
  }
  const soft = (f, x, y, get) => { // between four neighbours, so rough points don't look like bricks
    const x0 = Math.max(0, Math.min(254, Math.floor(x))), y0 = Math.max(0, Math.min(254, Math.floor(y))), a = Math.max(0, Math.min(1, x - x0)), b = Math.max(0, Math.min(1, y - y0)), i = y0 * 256 + x0;
    return (get(i) * (1 - a) + get(i + 1) * a) * (1 - b) + (get(i + 256) * (1 - a) + get(i + 257) * a) * b;
  };
  const NEW = [0, 122, 255], OLD = [132, 128, 236], FRESH = 7;
  const pieces = store(26);
  // A painted piece of the map: snow in colour, and apart from it where clouds hid the ground.
  const piece = (z, x, y) => pieces(`${dayNow()}/${z}/${x}/${y}`, async () => {
    const up = Math.max(0, z - 8), n = 2 ** up, rx = Math.floor(x / n), ry = Math.floor(y / n), [r, sq, all] = await Promise.all([rough(z - up, rx, ry).catch(() => null), up ? square(x, y) : null, whole()]);
    if (!r && !sq && !all) throw new Error('no pictures');
    const N = sq ? 1024 : 256, c = canvas(N), m = canvas(N), cx = c.getContext('2d'), mx = m.getContext('2d'), P = cx.createImageData(N, N), M = mx.createImageData(N, N), now = dayNow();
    const ox = (x - rx * n) * 256 / n, oy = (y - ry * n) * 256 / n, step = 256 / n / N; let hid = 0;
    // The overview of the sharp map has the same points as NASA's pictures at zoom 8.
    const q = 2 ** (8 - Math.min(8, z)), at = (gx, gy) => { if (!all) return -1; const X = (rx * 256 + gx) * q - all.x * all.n, Y = (ry * 256 + gy) * q - all.y * all.n; return X >= 0 && Y >= 0 && X < all.w && Y * all.w + X < all.kind.length ? Y * all.w + X : -1; };
    for (let j = 0, i = 0; j < N; j++) for (let k = 0; k < N; k++, i++) {
      const fx = ox + (k + 0.5) * step, fy = oy + (j + 0.5) * step, gx = Math.floor(fx), gy = Math.floor(fy), g = gy * 256 + gx, o = at(gx, gy);
      let rs = 0, rd = 0;
      if (r) { rd = r.day[g]; rs = r.share[g]; if (step < 1 && !(sq && sq.day[i])) { const w = soft(0, fx - 0.5, fy - 0.5, (e) => (r.day[e] ? 1 : 0)); if (w > 0.5) { rs = soft(0, fx - 0.5, fy - 0.5, (e) => (r.day[e] ? r.share[e] : 0)) / w; if (!rd) rd = r.day[g - 1] || r.day[g + 1] || r.day[g - 256] || r.day[g + 256] || 0; } else rd = 0; } }
      const a = sq ? both(sq.kind[i], sq.day[i], o < 0 ? 0 : all.kind[o], rs, rd) : o >= 0 ? both(all.kind[o], all.day[o], all.kind[o], rs, rd) : both(0, 0, 0, rs, rd);
      if (!a) { M.data[i * 4 + 3] = 255; hid++; } else if (a.s >= PATCHY) { const q4 = i * 4, col = now - a.d <= FRESH ? NEW : OLD; P.data[q4] = col[0]; P.data[q4 + 1] = col[1]; P.data[q4 + 2] = col[2]; P.data[q4 + 3] = (70 + 125 * Math.min(1, a.s / 0.75)) * (a.rough && (sq || o >= 0) ? 0.55 : 1); // next to the sharp map a rough reading stays paler
      }
    }
    cx.putImageData(P, 0, 0); mx.putImageData(M, 0, 0);
    return { c, m: hid ? m : null, N };
  });
  // Thin slanted lines where clouds hid the ground, dark next to light so that they show on any map, the same size at every zoom.
  let lines = null;
  const hatch = (ctx) => { if (!lines) { lines = canvas(8); const g = lines.getContext('2d'); for (const [c, k] of [['rgba(40,48,66,.85)', 0], ['rgba(255,255,255,.9)', 1.5]]) { g.strokeStyle = c; g.lineWidth = 1.3; g.beginPath(); for (const o of [-8, 0, 8, 16]) { g.moveTo(o - 1 + k, 9); g.lineTo(o + 9 + k, -1); } g.stroke(); } } return ctx.createPattern(lines, 'repeat'); };

  const Layer = L.GridLayer.extend({
    options: { minZoom: 5, maxZoom: 18, tileSize: 256, opacity: 0.6, attribution: 'Snow: contains modified Copernicus Sentinel data, <a href="https://earthdata.nasa.gov/gibs" target="_blank" rel="noopener">NASA GIBS</a>' },
    createTile(c, done) {
      const el = canvas(), z = c.z >= 10 ? 10 : Math.min(8, c.z), n = 2 ** (c.z - z);
      piece(z, Math.floor(c.x / n), Math.floor(c.y / n)).then((p) => {
        const size = p.N / n, from = [(c.x % n) * size, (c.y % n) * size, size, size, 0, 0, 256, 256], ctx = el.getContext('2d');
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        if (p.m) { ctx.drawImage(p.m, ...from); ctx.globalCompositeOperation = 'source-in'; ctx.fillStyle = hatch(ctx); ctx.fillRect(0, 0, 256, 256); ctx.globalCompositeOperation = 'source-over'; }
        ctx.drawImage(p.c, ...from);
        done(null, el);
      }).catch((e) => done(e, el));
      return el;
    }
  });
  G.snow = new Layer();

  // ---------- one point ----------
  // { share, day, rough, since } or { hidden: days } when clouds were in the way all along. Days are dates.
  async function at(lat, lng) {
    const p = L.CRS.EPSG3857.latLngToPoint(L.latLng(lat, lng), 10), x = Math.floor(p.x / 256), y = Math.floor(p.y / 256), rx = x >> 2, ry = y >> 2;
    const [r, sq, all] = await Promise.all([rough(8, rx, ry).catch(() => null), square(x, y), whole()]);
    const gx = Math.floor(p.x / 4) - rx * 256, gy = Math.floor(p.y / 4) - ry * 256, g = gy * 256 + gx, i = sq ? Math.floor((p.y / 256 - y) * 1024) * 1024 + Math.floor((p.x / 256 - x) * 1024) : 0;
    if (!r && !sq) throw new Error('no pictures');
    const o = all ? (ry * 256 + gy - all.y * all.n) * all.w + rx * 256 + gx - all.x * all.n : -1;
    const a = both(sq ? sq.kind[i] : 0, sq ? sq.day[i] : 0, sq && all ? all.kind[o] : 0, r ? r.share[g] : 0, r ? r.day[g] : 0), date = (d) => new Date(d * DAY + DAY / 2);
    if (!a) return { hidden: sq ? 28 : BACK };
    return { share: a.s, snow: a.s >= PATCHY, day: date(a.sharp || a.d), again: a.sharp ? date(a.d) : null, ago: dayNow() - (a.sharp || a.d), rough: !!a.rough };
  }
  return { at, info, piece, rough };
})();
