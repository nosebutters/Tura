"""Draws the snow map of the Romanian mountains from the free Sentinel-2 satellite pictures (20 m, every 2-3 days).

For every point it keeps the latest day on which the sky was clear: was there snow, how much of the ground did it
cover, and when was that. Clouds are never taken for snow or for bare ground, they only leave the older reading.

usage: snow.py out_dir        (out_dir may hold the previous map: then only new pictures are read)

out_dir/<x>_<y>.png   one square of the map (zoom 10, 1024 px, about 27 m a point), one byte for each point:
                      0 = not seen in the last weeks, else kind * 32 + day % 32, where day counts from 1970-01-01 and
                      kind is 1 for bare ground and 2-7 for snow, from patchy to everywhere
out_dir/all.png       the whole area in one picture, 16 times coarser
out_dir/index.json    when it was made and which squares there are
out_dir/read.json     the pictures read so far, so that the next run only reads new ones

Contains modified Copernicus Sentinel data, read from the open archive of Element 84 on AWS."""
import concurrent.futures as cf, datetime as dt, json, math, os, re, sys, threading, time, urllib.parse, urllib.request
import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.warp import reproject, transform, transform_bounds

os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif', GDAL_HTTP_MAX_RETRY='4',
                  GDAL_HTTP_RETRY_DELAY='2', GDAL_HTTP_MERGE_CONSECUTIVE_RANGES='YES', GDAL_HTTP_TIMEOUT='60')
STORE = 'https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/'
Z, S, SMALL = 10, 1024, 64        # squares of zoom 10; the overview has 64 points for each square
KEEP = 28                         # days a reading stays on the map (must stay under 32, see the byte above)
WORLD = 20037508.342789244
SIDE = 2 * WORLD / 2 ** Z
DAY0 = dt.date(1970, 1, 1)


# ---------- where ----------
def squares():
    """Map squares with mountains: around every peak, ridge or pass above 900 m and every ski slope."""
    n = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'data', 'names.json')))
    at = [(p[1], p[2]) for k in ('peak', 'range', 'ridge', 'pass') for p in n[k] if len(p) > 4 and p[4] and p[4] >= 900] + [(p[1], p[2]) for p in n['slope']]
    out = set()
    for lat, lng in at:
        for a in (-6, 0, 6):
            for b in (-6, 0, 6):
                x, y = (lng + b / 78 + 180) / 360, (1 - math.asinh(math.tan(math.radians(lat + a / 111))) / math.pi) / 2
                out.add((int(x * 2 ** Z), int(y * 2 ** Z)))
    return sorted(out)


def corner(x, y):
    return x * SIDE - WORLD, WORLD - y * SIDE


def scenes_over(sq):
    """Names of the satellite's own 100 km squares (such as 35TLL) under the map squares."""
    out = set()
    for x, y in sq:
        gx, gy = np.meshgrid(np.linspace(0, 1, 5), np.linspace(0, 1, 5))
        x0, y0 = corner(x, y)
        lng, lat = transform('EPSG:3857', 'EPSG:4326', (x0 + gx * SIDE).ravel(), (y0 - gy * SIDE).ravel())
        for ln, la in zip(lng, lat):
            zone = int((ln + 180) // 6) + 1
            e, n = (v[0] for v in transform('EPSG:4326', f'EPSG:{32600 + zone}', [ln], [la]))
            col = ('STUVWXYZ', 'ABCDEFGH', 'JKLMNPQR')[zone % 3][int(e // 1e5) - 1]
            row = 'ABCDEFGHJKLMNPQRSTUV'[(int(n // 1e5) + (0 if zone % 2 else 5)) % 20]
            out.add(f'{zone}{"CDEFGHJKLMNPQRSTUVWX"[int((la + 80) // 8)]}{col}{row}')
    return sorted(out)


# ---------- pictures ----------
def listing(prefix):
    for t in range(4):
        try:
            x = urllib.request.urlopen(f'{STORE}?list-type=2&delimiter=/&prefix={urllib.parse.quote(prefix)}', timeout=40).read().decode()
            return [p for p in re.findall(r'<Prefix>([^<]*)</Prefix>', x) if p != prefix]
        except OSError:
            if t == 3:
                raise
            time.sleep(3 * (t + 1))


def pictures(tile, since, today):
    out = []
    for y, m in sorted({(d.year, d.month) for d in (since, today)}):
        for p in listing(f'sentinel-2-c1-l2a/{tile[:2]}/{tile[2]}/{tile[3:]}/{y}/{m}/'):
            d = re.search(r'_(\d{8})T', p)
            if d and since <= (day := dt.datetime.strptime(d[1], '%Y%m%d').date()) <= today:
                out.append((day, p))
    return out


def band(path, name, n=None, how=Resampling.average):
    with rasterio.open(f'/vsicurl/{STORE}{path}{name}.tif') as s:
        a = s.read(1, out_shape=(n, n) if n else None, resampling=how)
        t = s.transform * s.transform.scale(s.width / a.shape[1], s.height / a.shape[0])
        return a, t, s.crs, (s.scales[0], s.offsets[0])


def read_snow(path):
    """Snow share (0-1) and "the ground was seen" (0 or 1) for each 20 m point of a picture, or None when it is all cloud."""
    kind, _, _, _ = band(path, 'SCL', 343, Resampling.nearest)
    if np.isin(kind, (2, 4, 5, 6, 7, 11)).mean() < 0.01:
        return None
    kind, t, crs, _ = band(path, 'SCL')
    with cf.ThreadPoolExecutor(2) as ex:
        (g, _, _, gs), (w, _, _, ws) = ex.map(lambda b: band(path, b, kind.shape[0]), ('B03', 'B11'))
    green, swir = g.astype('f4') * gs[0] + gs[1], w.astype('f4') * ws[0] + ws[1]
    ndsi = (green - swir) / np.maximum(green + swir, 1e-3)
    # 0 no data, 1 broken, 3 cloud shadow, 8-10 clouds
    seen = ~np.isin(kind, (0, 1, 3, 8, 9, 10)) & (g > 0) & (w > 0)
    seen &= ~((green > 0.3) & (swir > 0.28))                          # bright in both colours: a cloud that slipped through
    seen &= ~((green > 0.4) & (ndsi < 0.2) & (kind != 11))
    snow = (ndsi > 0.4) & (green > np.where(kind == 2, 0.04, 0.08))   # 2 = slopes in their own shade, dark even under snow
    snow |= (green > 0.35) & (ndsi > 0.2)                             # bright snow seen through thin haze
    share = np.clip(0.5 * np.tanh(2.65 * ndsi - 1.42) + 0.5, 0, 1) * 1.15   # Gascoin et al. 2020
    share = np.where(green > 0.35, np.maximum(share, 0.8), share)
    share = np.where(snow & (kind != 6), np.minimum(share, 1), 0)
    return (share * seen).astype('f4'), seen.astype('f4'), t, crs


# ---------- the map ----------
def main(out):
    today = dt.datetime.now(dt.timezone.utc).date()
    since = today - dt.timedelta(days=KEEP - 1)
    num = lambda d: (d - DAY0).days
    sq = squares()
    have = {}
    try:
        old = json.load(open(f'{out}/index.json'))
        have = {p: d for p, d in json.load(open(f'{out}/read.json')).items() if d >= since.isoformat()}
    except (OSError, ValueError, KeyError):
        old = None
    os.makedirs(out, exist_ok=True)
    kinds, days = {}, {}
    for s in sq:
        k, d = np.zeros((S, S), 'u1'), np.zeros((S, S), 'i4')
        f = f'{out}/{s[0]}_{s[1]}.png'
        if old and os.path.exists(f):
            v = np.array(Image.open(f)).astype('i4')
            last = num(dt.date.fromisoformat(old['made'][:10]))
            k, d = (v >> 5).astype('u1'), last - ((last - v) % 32)
            d[k == 0] = 0
        kinds[s], days[s] = k, d
    tiles = scenes_over(sq)
    with cf.ThreadPoolExecutor(12) as ex:
        found = sorted({p for ps in ex.map(lambda t: pictures(t, since, today), tiles) for p in ps}, reverse=True)
    todo = [(d, p) for d, p in found if p not in have]
    print(len(sq), 'squares,', len(tiles), 'scenes:', ' '.join(tiles), '|', len(found), 'pictures,', len(todo), 'new', flush=True)
    lock, used = threading.Lock(), []

    def add(job):
        day, path = job
        try:
            r = read_snow(path)
        except rasterio.errors.RasterioError as e:
            print('could not read', path, str(e)[:120], flush=True)   # tried again next time
            return
        if r:
            share, seen, t, crs = r
            n = share.shape[0]
            box = transform_bounds(crs, 'EPSG:3857', t.c, t.f + t.e * n, t.c + t.a * n, t.f)
            for s in sq:
                x0, y0 = corner(*s)
                if x0 > box[2] or x0 + SIDE < box[0] or y0 < box[1] or y0 - SIDE > box[3]:
                    continue
                to, got = from_origin(x0, y0, SIDE / S, SIDE / S), []
                for a in (share, seen):
                    b = np.zeros((S, S), 'f4')
                    reproject(a, b, src_transform=t, src_crs=crs, dst_transform=to, dst_crs='EPSG:3857', resampling=Resampling.average)
                    got.append(b)
                part = got[0] / np.maximum(got[1], 1e-6)
                kind = np.where(part < 0.15, 1, 2 + np.clip((part - 0.15) / 0.14, 0, 5).astype('u1')).astype('u1')
                with lock:
                    new = (got[1] > 0.5) & (num(day) > days[s])
                    kinds[s][new], days[s][new] = kind[new], num(day)
        with lock:
            have[path] = day.isoformat()
            if r:
                used.append(path)

    with cf.ThreadPoolExecutor(int(os.environ.get('WORKERS', 4))) as ex:
        for _ in ex.map(add, todo):
            pass
    gone = num(since)
    x1, y1 = min(x for x, _ in sq), min(y for _, y in sq)
    whole = np.zeros(((max(y for _, y in sq) - y1 + 1) * SMALL, (max(x for x, _ in sq) - x1 + 1) * SMALL), 'u1')
    clear = 0
    for s in sq:
        k, d = kinds[s], days[s]
        k[d < gone] = 0
        v = np.where(k > 0, k * 32 + d % 32, 0).astype('u1')
        clear += (k > 0).mean() / len(sq)
        Image.fromarray(v).save(f'{out}/{s[0]}_{s[1]}.png', optimize=True)
        # Overview: the average snow of 16 x 16 points, with the day in the middle.
        c = S // SMALL
        kk = k.reshape(SMALL, c, SMALL, c).swapaxes(1, 2).reshape(SMALL, SMALL, -1).astype('f4')
        dd = d.reshape(SMALL, c, SMALL, c).swapaxes(1, 2).reshape(SMALL, SMALL, -1).astype('f4')
        ok = kk > 0
        cnt = ok.sum(-1)
        mean = np.where(cnt, (kk * ok).sum(-1) / np.maximum(cnt, 1), 0)
        mid = np.sort(np.where(ok, dd, -1), -1)
        mid = np.take_along_axis(mid, (c * c - 1 - cnt // 2).clip(0, c * c - 1)[..., None], -1)[..., 0].astype('i4')
        small = np.where(cnt > c * c * 0.4, np.maximum(1, np.round(mean)).astype('i4') * 32 + mid % 32, 0).astype('u1')
        X, Y = (s[0] - x1) * SMALL, (s[1] - y1) * SMALL
        whole[Y:Y + SMALL, X:X + SMALL] = small
    Image.fromarray(whole).save(f'{out}/all.png', optimize=True)
    json.dump({'made': dt.datetime.now(dt.timezone.utc).isoformat(timespec='minutes'), 'newest': max((d.isoformat() for d, p in found), default=None),
               'z': Z, 'size': S, 'small': SMALL, 'x': x1, 'y': y1, 'squares': [f'{x}_{y}' for x, y in sq]}, open(f'{out}/index.json', 'w'), separators=(',', ':'))
    json.dump(dict(sorted(have.items())), open(f'{out}/read.json', 'w'), indent=0)
    print(len(used), 'pictures with clear ground,', f'{clear:.0%} of the area seen in {KEEP} days', flush=True)


if __name__ == '__main__':
    main(sys.argv[1])
