"""Cuts the Romanian trails, ski slopes, lifts, peaks and huts out of an OpenStreetMap extract, into one small
file for each square of the map (data/osm/<x>_<y>.json). The app draws them without asking a busy public server.
Also writes every name that people may type in the search box into one file (data/names.json).

usage: osm.py filtered.osm.pbf romania.poly out_dir names_file
Data © OpenStreetMap contributors, ODbL."""
import json, math, os, re, shutil, sys, unicodedata
from collections import defaultdict
import osmium

CW, CH = 0.24, 0.18  # the same squares as in relief.js
TRAIL = {'red', 'blue', 'yellow', 'green', 'orange', 'black', 'purple', 'brown'}
PAINT = re.compile(r'^(red|blue|yellow|green|orange|black|purple|brown)_(stripe|triangle|cross|dot|circle|bar)$')
PISTE = {'downhill', 'skitour', 'nordic'}
LIFT = {'cable_car', 'gondola', 'mixed_lift', 'chair_lift', 'drag_lift', 't-bar', 'j-bar', 'platter', 'rope_tow', 'magic_carpet'}
HUT = {'alpine_hut', 'wilderness_hut'}


# Mountain groups, each at its highest peak: the map data has only a few of them.
RANGES = '''Făgăraș: Moldoveanu 2544 | Bucegi: Omu 2505 | Retezat: Peleaga 2509 | Parâng: Parângu Mare 2519 | Rodnei: Pietrosul Rodnei 2303 | Călimani: Pietrosul 2100 |
Ceahlău: Ocolașul Mare 1907 | Piatra Craiului: La Om 2238 | Iezer-Păpușa: Roșu 2469 | Leaota: Leaota 2133 | Cindrel: Cindrel 2244 | Șureanu: Pătru 2130 | Lotrului: Șteflești 2242 |
Căpățânii: Nedeia 2130 | Latoriței: Bora 2055 | Vâlcan: Oslea 1946 | Godeanu: Gugu 2291 | Țarcu: Țarcu 2190 | Mehedinți: Stan 1466 | Baiului: Neamțu 1923 | Ciucaș: Ciucaș 1954 |
Postăvaru: Postăvaru 1799 | Piatra Mare: Piatra Mare 1843 | Maramureșului: Farcău 1957 | Țibleș: Țibleș 1839 | Gutâi: Gutâi 1443 | Igniș: Igniș 1307 | Suhard: Omu 1932 | Bârgău: Heniu 1611 |
Rarău: Rarău 1651 | Giumalău: Giumalău 1857 | Bistriței: Pietrosu 1791 | Stânișoarei: Bivolu 1530 | Hășmaș: Hășmașu 1792 | Gurghiu: Saca 1776 | Harghita: Harghita 1800 | Ciucului: Noșcolat 1553 |
Tarcău: Grinduș 1664 | Nemira: Nemira 1649 | Vrancei: Goru 1785 | Penteleu: Penteleu 1772 | Siriu: Mălâia 1662 | Bihor: Cucurbăta 1849 | Vlădeasa: Vlădeasa 1836 |
Trascău: Dâmbău 1369 | Metaliferi: Poienița 1437 | Codru-Moma: Pleșu 1112 | Zarand: Drocea 836 | Semenic: Gozna 1447 | Almăj: Svinecea 1224 | Poiana Ruscă: Padeș 1374 |
Cozia: Ciuha Mare 1668 | Buila-Vânturarița: Vânturarița 1885 | Apuseni: Cucurbăta 1849 | Măcin: Țuțuiatu 467 | Cernei: Dobrii 1928 | Baraolt: Gurgău 1017 | Perșani: Măgura Codlei 1292'''
SHORT = re.compile(r'^(refugiu|caban|adăpost|bivuac)', re.I)


def county(t):
    return t.get('boundary') == 'administrative' and t.get('admin_level') == '4' and t.get('ISO3166-2', '').startswith('RO-')


def sort_of(t):
    """Which list of names.json something belongs in, or None."""
    name = t.get('name') or t.get('piste:name')
    if not name:
        return None
    if t.get('natural') in ('peak', 'volcano'):
        return 'peak'
    if t.get('tourism') == 'alpine_hut' or t.get('tourism') in ('chalet', 'hotel', 'guest_house', 'hostel') and re.match(r'caban', name, re.I):
        return 'hut'
    if t.get('tourism') == 'wilderness_hut' or t.get('amenity') == 'shelter' and SHORT.match(name):
        return 'shelter'
    if t.get('aerialway') in LIFT:
        return 'lift'
    if t.get('piste:type') in PISTE:
        return 'slope'
    if t.get('natural') == 'saddle' or t.get('mountain_pass') == 'yes':
        return 'pass'
    if t.get('place') in ('village', 'hamlet', 'town', 'city'):
        return 'town' if t['place'] in ('town', 'city') else 'village'
    if t.get('natural') == 'cave_entrance':
        return 'cave'
    if t.get('waterway') == 'waterfall' or t.get('natural') == 'waterfall':
        return 'fall'
    if t.get('natural') == 'water' and t.get('water', 'lake') in ('lake', 'reservoir', 'pond', 'lagoon'):
        return 'lake'
    if t.get('natural') in ('gorge', 'valley', 'ridge', 'arete'):
        return 'ridge' if t['natural'] in ('ridge', 'arete') else 'valley'
    return None


class Relations(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.colour, self.marks, self.border = {}, defaultdict(list), set()

    def relation(self, r):
        if county(r.tags):
            self.border.update(m.ref for m in r.members if m.type == 'w' and m.role in ('outer', ''))
        if r.tags.get('route') not in ('hiking', 'foot'):
            return
        sym = r.tags.get('osmc:symbol', '').split(':')
        paint = next((x for x in sym[2:4] if PAINT.match(x)), None)
        c = next((x for x in ((paint or '').split('_')[0], sym[0], r.tags.get('colour', '')) if x in TRAIL), '')
        for m in r.members:
            if m.type != 'w':
                continue
            if c or m.ref not in self.colour:
                self.colour[m.ref] = c
            if paint and len(self.marks[m.ref]) < 2 and paint not in self.marks[m.ref]:
                self.marks[m.ref].append(paint)


def simplify(p, tol):
    """Drops points that lie within tol metres of the line without them."""
    if len(p) < 3:
        return p
    kx, ky = 111320 * math.cos(math.radians(p[0][1])), 110540
    q, keep, stack = [(x * kx, y * ky) for x, y in p], {0, len(p) - 1}, [(0, len(p) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = q[a], q[b]
        dx, dy = bx - ax, by - ay
        n, far, at = dx * dx + dy * dy, 0, None
        for i in range(a + 1, b):
            px, py = q[i][0] - ax, q[i][1] - ay
            t = max(0, min(1, (px * dx + py * dy) / n)) if n else 0
            d = math.hypot(px - t * dx, py - t * dy)
            if d > far:
                far, at = d, i
        if far > tol:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return [p[i] for i in sorted(keep)]


class Shapes(osmium.SimpleHandler):
    def __init__(self, rel):
        super().__init__()
        self.rel, self.cells = rel, defaultdict(lambda: {'l': [], 'n': []})
        self.names, self.mid, self.lines, self.counties = [], {}, {}, []

    def named(self, o, lon, lat, k=None, name=None, more=0):
        k = k or sort_of(o.tags)
        if k and (hasattr(o, 'location') or k not in ('town', 'village')):  # a town's outline has its name too
            self.names.append((k, ' '.join((name or o.tags.get('name') or o.tags.get('piste:name')).split())[:100], round(lat, 4), round(lon, 4), more))

    def place(self, o, lon, lat):
        name, hut = o.tags.get('name'), o.tags.get('tourism') in HUT
        if not name or not (hut or o.tags.get('natural') == 'peak'):
            return
        m = re.match(r'\s*(\d+(?:\.\d+)?)', o.tags.get('ele', ''))
        self.cells[(math.floor(lon / CW), math.floor(lat / CH))]['n'].append([name[:28], round(float(m[1])) if m else 0, int(hut), round(lon, 5), round(lat, 5)])

    def node(self, n):
        self.named(n, n.location.lon, n.location.lat, more=height(n.tags))
        self.place(n, n.location.lon, n.location.lat)

    def way(self, w):
        p = [(n.location.lon, n.location.lat) for n in w.nodes if n.location.valid()]
        if len(p) < 2:
            return
        box = (min(x for x, _ in p) + max(x for x, _ in p)) / 2, (min(y for _, y in p) + max(y for _, y in p)) / 2
        self.mid[w.id] = box, p[len(p) // 2]
        if w.id in self.rel.border:
            self.lines[w.id] = simplify(p, 60)
        k = sort_of(w.tags)
        # A point on the line itself for slopes and lifts, the middle for lakes and houses.
        self.named(w, *(p[len(p) // 2] if k in ('slope', 'lift', 'ridge', 'valley') else box), more=height(w.tags))
        if w.tags.get('tourism') in HUT:
            self.place(w, (min(x for x, _ in p) + max(x for x, _ in p)) / 2, (min(y for _, y in p) + max(y for _, y in p)) / 2)
        piste, marks = w.tags.get('piste:type'), None
        if w.tags.get('aerialway') in LIFT:
            kind, key = 'l', ''
        elif piste == 'skitour':
            kind, key = 's', ''
        elif piste in PISTE:
            kind, key = 'p', 'nordic' if piste == 'nordic' else w.tags.get('piste:difficulty', '')
        elif w.id in self.rel.colour:
            kind, key, marks = 'h', self.rel.colour[w.id], self.rel.marks.get(w.id)
        else:
            return
        name = w.tags.get('name') or w.tags.get('piste:name') or ''
        q = [(round(x * 1e5), round(y * 1e5)) for x, y in simplify(p, 2.5)]
        flat = [*q[0]] + [d for a, b in zip(q, q[1:]) for d in (b[0] - a[0], b[1] - a[1])]
        # Every square that the line passes through gets the whole line.
        hit = {(math.floor(x / CW), math.floor(y / CH)) for a, b in zip(p, p[1:]) for t in (0, .25, .5, .75, 1) for x, y in [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)]}
        for c in hit:
            self.cells[c]['l'].append([kind, key, ','.join(marks or []), name, flat])


    def relation(self, r):
        if county(r.tags) and r.tags.get('name'):
            self.counties.append((re.sub(r'^Județul ', '', r.tags['name']), [s for m in r.members if m.ref in self.lines and m.type == 'w' for s in zip(self.lines[m.ref], self.lines[m.ref][1:])]))
        ways = [m.ref for m in r.members if m.type == 'w' and m.ref in self.mid]
        if not ways:
            return
        if r.tags.get('route') in ('hiking', 'foot'):
            t = r.tags
            name = t.get('name') or ' – '.join(x for x in (t.get('from'), t.get('to')) if x)
            if name:
                self.named(r, *self.mid[ways[len(ways) // 2]][1], 'trail', name, r.id)
        else:
            self.named(r, *self.mid[ways[0]][0], more=height(r.tags))


def height(t):
    m = re.match(r'\s*(\d+(?:\.\d+)?)', t.get('ele', ''))
    return round(float(m[1])) if m else 0


def write_names(shapes, path):
    """names.json: for each kind of place [name, lat, lng, number of the county, height or number of the trail]."""
    lands = [(n, s, min(y for a in s for _, y in a), max(y for a in s for _, y in a), min(x for a in s for x, _ in a), max(x for a in s for x, _ in a)) for n, s in sorted(shapes.counties) if len(s) > 20]

    def where(lat, lng):
        for i, (_, segs, s, n, w, e) in enumerate(lands):
            if s <= lat <= n and w <= lng <= e and sum((ay > lat) != (by > lat) and lng < (bx - ax) * (lat - ay) / (by - ay) + ax for (ax, ay), (bx, by) in segs) % 2:
                return i
        return None
    out, kept = defaultdict(list), defaultdict(list)
    for k, name, lat, lng, more in sorted(shapes.names, key=lambda x: (x[0], x[1], -x[4], x[2], x[3])):
        # A slope or a trail often comes in several pieces with one name.
        near = 0.05 if k in ('slope', 'lift', 'trail', 'lake', 'ridge', 'valley', 'range') else 0.006
        if any(abs(lat - a) < near and abs(lng - b) < near for a, b in kept[(k, name.lower())]):
            continue
        i = where(lat, lng)
        if i is None:
            continue
        kept[(k, name.lower())].append((lat, lng))
        small = k in ('village', 'town')
        out[k].append([name, round(lat, 3) if small else lat, round(lng, 3) if small else lng, i] + ([more] if more else []))
    plain = lambda x: ''.join(c for c in unicodedata.normalize('NFD', x.lower()) if not unicodedata.combining(c))
    for part in re.split(r' \|\s', RANGES):
        name, (top, ele) = part.split(': ')[0], part.split(': ')[1].rsplit(' ', 1)
        hit = min((p for p in out['peak'] if len(p) > 4 and plain(top)[:7] in plain(p[0]) and abs(p[4] - int(ele)) < 60), key=lambda p: abs(p[4] - int(ele)), default=None)
        if hit:
            out['range'].append([f'Munții {name}', *hit[1:]])
        else:
            print('No peak for', part)
    text = json.dumps({'credit': '© OpenStreetMap contributors, ODbL', 'c': [c[0] for c in lands], **out}, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(lands)} counties, names: {len(text.encode()) / 1e6:.2f} MB', {k: len(v) for k, v in out.items()})
    for k in ('range', 'pass', 'lift', 'slope'):
        print(k, ' | '.join(x[0] for x in out[k][:: max(1, len(out[k]) // 60)]))
    if len(lands) != 42 or len(out['peak']) < 3000:
        sys.exit('Names look wrong: not saving them')
    open(path, 'w', encoding='utf-8').write(text)


def border(path):
    ring, rings = [], []
    for line in open(path):
        s = line.split()
        if len(s) == 2:
            ring.append((float(s[0]), float(s[1])))
        elif ring:
            rings.append(ring)
            ring = []
    return max(rings, key=len)


def inside(ring, x, y):
    ok = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            ok = not ok
    return ok


def main(src, poly, out, names):
    rel = Relations()
    rel.apply_file(src)
    shapes = Shapes(rel)
    shapes.apply_file(src, locations=True)
    ring = border(poly)
    # Only squares that lie wholly in Romania: at the border the neighbour's side would be missing.
    xs, ys = [x for x, _ in ring], [y for _, y in ring]
    whole = [(x, y) for x in range(math.floor(min(xs) / CW), math.ceil(max(xs) / CW)) for y in range(math.floor(min(ys) / CH), math.ceil(max(ys) / CH))
             if all(inside(ring, (x + i / 4) * CW, (y + j / 4) * CH) for i in range(5) for j in range(5))]
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    size, full = 0, []
    for c in whole:
        d = shapes.cells.get(c)
        if d and (d['l'] or d['n']):
            text = json.dumps(d, ensure_ascii=False, separators=(',', ':'))
            size += len(text.encode())
            full.append(f'{c[0]},{c[1]}')
            open(f'{out}/{c[0]}_{c[1]}.json', 'w', encoding='utf-8').write(text)
    empty = [f'{x},{y}' for x, y in whole if f'{x},{y}' not in set(full)]
    json.dump({'credit': '© OpenStreetMap contributors, ODbL', 'full': full, 'empty': empty}, open(f'{out}/index.json', 'w'), separators=(',', ':'))
    print(f'{len(whole)} squares, {len(full)} with something in them, {size / 1e6:.1f} MB,', sum(len(shapes.cells[tuple(map(int, k.split(",")))]["l"]) for k in full), 'lines')
    if len(full) < 100:
        sys.exit('Far too little: not saving this')
    write_names(shapes, names)


if __name__ == '__main__':
    main(*sys.argv[1:])
