"""Makes data/places.json: ski resorts with their own website, and webcams, so the app can link to them straight away.

Romania is kept by hand below. The Alps come from OpenSkiMap (© OpenStreetMap contributors, OpenSkiMap, Skimap.org, ODbL)
and from the public camera list of foto-webcam.eu, which allows links to its cameras and small live pictures that open them.
Webcams in Romania: Roxy World first (Bogdan's choice), then WebcamRomania and FreeCam for resorts that Roxy has no working camera for.
Nothing is copied from these sites: the app only links to their pages. Looked at one by one in a browser on 2026-12-30 and 31:
no camera worked anywhere for Feleacu and Șumuleu, so these have none here.

usage: places.py ski_areas.geojson cameras.json out.json"""
import json, re, sys

WR, ROXY, FREE = 'https://webcamromania.ro/', 'https://www.roxy-world.ro/', 'https://www.freecam.ro/partii-de-schi/partia-de-schi-'
SKI, HIGH = WR + 'webcam-partii-de-schi/webcam-', WR + 'webcam-munte/webcam-'
# name, latitude, longitude, website, webcam page
ROMANIA = [
    ('Poiana Brașov', 45.585, 25.555, 'https://www.discoverpoiana.ro/ro/instalatii-poiana-brasov', ROXY + 'camere-live-poiana-brasov'),
    ('Sinaia', 45.355, 25.516, 'https://sinaiago.ro/', ROXY + 'webcam-sinaia'),
    ('Kalinderu', 45.418, 25.52, 'https://partiakalinderu.ro/', ROXY + 'webcam-busteni-kalinderu'),
    ('Azuga', 45.439, 25.59, 'https://azugaresort.ro/', ROXY + 'webcam-azuga-sorica'),
    ('Predeal', 45.493, 25.586, 'https://predeal.ro/domeniul-schiabil', ROXY + 'webcam-predeal-clabucet'),
    ('Bâlea Lac', 45.604, 24.617, 'https://www.balealac.ro/', ROXY + 'webcam-balea-lac'),
    ('Păltiniș', 45.651, 23.93, 'https://telescaunpaltinis.ro/', SKI + 'telescaun-paltinis/'),
    ('Arena Platoș', 45.673, 23.939, 'https://paltinisarena.ro/', FREE + 'arena-platos'),
    ('Straja', 45.314, 23.244, 'https://skistraja.ro/', ROXY + 'info-schi-straja'),
    ('Pasul Vâlcan', 45.328, 23.29, '', SKI + 'partia-pasul-vulcan/'),
    ('Parâng', 45.392, 23.464, 'https://www.facebook.com/DomeniulSchiabilParang', FREE + 'parang'),
    ('Rânca', 45.285, 23.692, 'https://skiranca.ro/', ROXY + 'webcam-ranca'),
    ('Transalpina', 45.42, 23.72, 'https://transalpinaski.ro/', ROXY + 'info-schi-transalpina'),
    ('Șureanu', 45.57, 23.508, 'https://www.sureanu.com/', ROXY + 'webcam-sureanu'),
    ('Arieșeni-Vârtop', 46.508, 22.674, 'https://telescaunvartop.ro/', ROXY + 'webcam-arieseni'),
    ('Muntele Mic', 45.362, 22.476, 'https://weski.ro/', ROXY + 'webcam-muntele-mic'),
    ('Borșa', 47.607, 24.787, 'https://skiborsa.eu/', SKI + 'partia-borsa/'),
    ('Prislop', 47.604, 24.846, '', SKI + 'partia-prislop/'),
    ('SuperSki Cavnic', 47.659, 23.89, 'https://www.superskicavnic.ro/', FREE + 'cavnic'),
    ('Icoana Cavnic', 47.665, 23.893, 'https://www.icoanacavnic.ro/', FREE + 'cavnic'),
    ('Șuior', 47.674, 23.778, 'https://suior.ro/', ROXY + 'webcam-suior'),
    ('Izvoare', 47.755, 23.717, 'https://izvoareresort.ro/', ROXY + 'webcam-izvoare'),
    ('Luna Șes', 47.806, 23.522, '', ROXY + 'webcam-luna-ses'),
    ('Vatra Dornei', 47.332, 25.341, 'https://www.visitvatradornei.ro/instalatii-de-transport-pe-cablu/', ROXY + 'webcam-vatra-dornei'),
    ('Gura Humorului', 47.537, 25.884, 'https://www.primariagh.ro/partia-soimul-gura-humorului/', SKI + 'partia-soimul-gura-humorului/'),
    ('Rarău', 47.477, 25.562, '', SKI + 'live-partia-rarau/'),
    ('Pârtia Bucovina', 47.507, 25.626, 'https://rarauresort.com/', SKI + 'partia-bucovina/'),
    ('Cârlibaba', 47.563, 25.104, 'https://partiacarlibaba.com/', SKI + 'partia-carlibaba/'),
    ('Mestecăniș', 47.482, 25.332, '', ''),
    ('Durău', 46.995, 25.925, 'https://duraupark.ro/', SKI + 'live-partia-durau/'),
    ('Cozla', 46.94, 26.375, 'https://telegondolapiatraneamt.ro/', SKI + 'live-partia-cozla-piatra-neamt/'),
    ('Slănic-Moldova', 46.21, 26.453, 'https://www.partianemira.ro/', SKI + 'slanic-moldova-partia-nemira/'),
    ('Toplița', 46.903, 25.329, 'https://partiatoplita.ro/', SKI + 'partia-toplita/'),
    ('Borsec', 46.977, 25.582, 'https://www.visitborsec.ro/atractii/partia-de-schi', ROXY + 'webcam-borsec'),
    ('Harghita-Băi', 46.386, 25.648, 'https://harghitaski.ro/', ROXY + 'webcam-baile-harghita'),
    ('Mădăraș Harghita', 46.438, 25.576, 'https://www.madarasihargita.hu/', ROXY + 'webcam-madaras-harghita'),
    ('Băile Homorod', 46.349, 25.474, 'https://lobogo.ro/', ROXY + 'webcam-baile-homorod'),
    ('Băile Tușnad', 46.157, 25.874, 'https://www.bailetusnad.ro/partia-de-schi-baile-tusnad/', ROXY + 'webcam-baile-tusnad'),
    ('Ciumani', 46.643, 25.497, 'https://www.facebook.com/VERESVIRAGPANZIO', FREE + 'ciumani'),
    ('Șugaș Băi', 45.896, 25.705, 'https://www.rekreativ.club/partii-de-schi/', ROXY + 'webcam-baile-sugas'),
    ('Covasna', 45.832, 26.187, '', ROXY + 'webcam-lorincz-zsigmond'),
    ('Pârtia Oprea', 45.744, 26.043, '', ROXY + 'webcam-partia-oprea'),
    ('Pârtia Bogdan', 46.619, 25.257, 'https://bogdanmountain.ro/', FREE + 'bogdan-praid'),
    ('Bucin', 46.643, 25.297, 'https://bucsin.ro/', FREE + 'havas-bucsin'),
    ('Șumuleu Ciuc', 46.379, 25.833, '', ''),
    ('Ghimeș', 46.519, 25.956, 'https://skigyimes.ro/', ROXY + 'webcam-partia-ghimes'),
    ('Oxygen Resort', 46.774, 25.723, 'https://oxygenresort.ro/', ''),
    ('Stâna de Vale', 46.685, 22.617, 'https://stanadevale.ro/', FREE + 'stana-de-vale'),
    ('Mărișel', 46.668, 23.071, 'https://marisel-skibikeresort.ro/', ROXY + 'webcam-partia-marisel'),
    ('Buscat', 46.535, 23.29, 'https://buscat.ro/', FREE + 'buscat'),
    ('Feleacu', 46.719, 23.641, 'https://www.partiafeleacu.ro/', ''),
    ('Brava Park Bran', 45.485, 25.39, 'https://www.bravapark.ro/', ROXY + 'webcam-bran-zanoaga'),
    ('Cheile Grădiștei', 45.451, 25.295, 'https://cheilegradistei.ro/', SKI + 'cheile-gradistei-moieciu/'),
    ('Râușor', 45.414, 22.84, 'https://clifalpinretezat.ro/', ROXY + 'webcam-rausor'),
    ('Semenic', 45.193, 22.047, '', ROXY + 'webcam-semenic'),
    ('Casa Baraj', 45.215, 22.031, 'https://casa-baraj.ro/', ROXY + 'webcam-valiug'),
    ('Gărâna', 45.225, 22.09, '', SKI + 'partia-garana/'),
    ('Bunloc', 45.603, 25.661, 'https://www.facebook.com/FunBunloc', ROXY + 'webcam-varful-bunloc'),
    ('Sovata', 46.646, 25.153, '', FREE + 'sovata'),
    ('Vărșag', 46.532, 25.39, '', ROXY + 'partia-varsag-harghita'),
    ('Ciceu Piricske', 46.367, 25.688, '', FREE + 'ciceu-piricske'),
    ('Valea Blaznei', 47.476, 24.899, '', FREE + 'valea-blaznei'),
    ('Moțul Drăgușului', 45.752, 24.778, '', FREE + 'motul-dragusului'),
]
# webcams away from the slopes: name, latitude, longitude, page
HUTS = [
    ('Cabana Dochia', 46.9651, 25.9486, HIGH + 'ceahlau/'), ('Cabana Fântânele', 46.999, 25.9475, HIGH + 'ceahlau-cabana-fantanele/'),
    ('Vârful Toaca', 46.9775, 25.9499, ROXY + 'webcam-ceahlau'), ('Cabana Vlădeasa', 46.779, 22.8125, ROXY + 'webcam-cabana-vladeasa'),
    ('Vârful Bihor', 46.4411, 22.6892, ROXY + 'webcam-varful-bihor'), ('Vârful Igniș', 47.7315, 23.6729, ROXY + 'webcam-varful-ignis'),
    ('Bârnărel', 47.3626, 25.3986, ROXY + 'webcam-varful-barnarel'), ('Piatra Craiului', 45.52, 25.21, ROXY + 'webcam-piatra-craiului'),
    ('Bușteni, Bucegi', 45.412, 25.537, ROXY + 'webcam-panorama-bucegi'), ('Peștera, Bucegi', 45.394, 25.441, ROXY + 'webcam-pestera'),
    ('Vârful Postăvaru', 45.569, 25.5679, ROXY + 'webcam-varful-postavaru'), ('Cabana Postăvaru', 45.572, 25.5545, ROXY + 'webcam-cabana-postavaru'),
    ('Piatra Secuiului', 46.4464, 23.5877, ROXY + 'webcam-rimetea-piatra-secuiului'),
    ('Pasul Mestecăniș', 47.482, 25.334, HIGH + 'pasul-mestecanis/'), ('Bucin, Bujdosó', 46.651, 25.293, FREE + 'bujdoso-bucin'),
    ('Lacul Roșu', 46.791, 25.79, ROXY + 'webcam-lacul-rosu'),
]
# other words people search a resort by: the town, the mountain, the main slope
ALSO = {
    'Buscat': 'Muntele Băișorii Băișoara', 'Kalinderu': 'Bușteni', 'Sinaia': 'Valea Dorului Cota 1400 Bucegi', 'Azuga': 'Sorica Cazacu', 'Predeal': 'Clăbucet', 'Bâlea Lac': 'Transfăgărășan Făgăraș',
    'Poiana Brașov': 'Postăvaru', 'Arena Platoș': 'Păltiniș', 'Păltiniș': 'Oncești', 'Straja': 'Lupeni Vâlcan', 'Pasul Vâlcan': 'Vulcan', 'Parâng': 'Petroșani', 'Transalpina': 'Vidra Voineasa', 'Șureanu': 'Aușel Poarta Raiului',
    'Arieșeni-Vârtop': 'Piatra Grăitoare Bihor Apuseni', 'Muntele Mic': 'Caransebeș Țarcu', 'Borșa': 'Olimpică Rodnei', 'Prislop': 'Borșa', 'SuperSki Cavnic': 'Roata', 'Șuior': 'Baia Sprie', 'Izvoare': 'Baia Mare Igniș', 'Luna Șes': 'Negrești Oaș',
    'Vatra Dornei': 'Dealul Negru Veverița Parc', 'Gura Humorului': 'Șoimul', 'Rarău': 'Câmpulung Moldovenesc', 'Pârtia Bucovina': 'Câmpulung Moldovenesc', 'Durău': 'Ceahlău', 'Cozla': 'Piatra Neamț', 'Slănic-Moldova': 'Nemira',
    'Harghita-Băi': 'Kossuth Miklós Csipike', 'Băile Homorod': 'Lobogó', 'Șugaș Băi': 'Sfântu Gheorghe', 'Covasna': 'Lőrincz Zsigmond', 'Pârtia Oprea': 'Valea Mare Covasna', 'Pârtia Bogdan': 'Praid', 'Bucin': 'Praid Havas Bucsin', 'Șumuleu Ciuc': 'Miercurea Ciuc Somlyó',
    'Ghimeș': 'Lunca de Sus Gyimes', 'Oxygen Resort': 'Lacul Roșu', 'Feleacu': 'Cluj', 'Brava Park Bran': 'Zănoaga', 'Cheile Grădiștei': 'Fundata Moieciu', 'Râușor': 'Retezat Clif Alpin', 'Semenic': 'Goznuța', 'Casa Baraj': 'Văliug Crivaia',
    'Gărâna': 'Brebu Nou', 'Bunloc': 'Săcele', 'Ciceu Piricske': 'Miercurea Ciuc', 'Valea Blaznei': 'Șanț', 'Moțul Drăgușului': 'Drăguș', 'Vărșag': 'Măgheruș', 'Ciumani': 'Veresvirág',
}
# big ones in the Alps that OpenSkiMap has no website for
MISSING = {'Courchevel': 'https://www.courchevel.com/', 'Megève': 'https://megeve.com/', 'Parsenn': 'https://www.davosklosters.ch/', 'Madrisa': 'https://www.davosklosters.ch/',
           'Val Thorens': 'https://www.valthorens.com/', 'Val Thorens - Orelle': 'https://www.valthorens.com/', 'Les Ménuires': 'https://lesmenuires.com/',
           'Ski Gastein - Schlossalm/Angertal/Stubnerkogel': 'https://www.skigastein.com/', 'Braunwald': 'https://www.braunwald.ch/', 'Warth-Schröcken': 'https://www.warth-schroecken.at/',
           'St. Anton/St. Christoph/Stuben': 'https://www.skiarlberg.at/'}
ALPS = {'AT', 'CH', 'IT', 'FR', 'DE', 'SI', 'LI'}


def short(n):
    n = n.split(',')[0].strip()
    return n if len(n) <= 34 else re.sub(r'[\s/–-]+\S*$', '', n[:34]) + '…'


def points(c):
    if isinstance(c[0], (int, float)):
        yield c
    else:
        for x in c:
            yield from points(x)


def main(areas, cams, out):
    resorts, skipped = [[n, la, lo, site, cam] for n, la, lo, site, cam in ROMANIA], []
    for f in json.load(open(areas))['features']:
        p = f['properties']
        land = {x.get('iso3166_1Alpha2') for x in p.get('places') or []}
        site = next((u for u in p.get('websites') or [] if u.startswith('http')), MISSING.get(p.get('name'), ''))
        if not land & ALPS or p.get('status') != 'operating' or 'downhill' not in p.get('activities', []) or not p.get('name'):
            continue
        q = list(points(f['geometry']['coordinates']))
        w, e, s, n = min(x[0] for x in q), max(x[0] for x in q), min(x[1] for x in q), max(x[1] for x in q)
        if not (43.5 < s and n < 48.4 and 5 < w and e < 17):
            continue
        if not site or len(site) > 160:
            skipped.append((sum(x.get('count', 0) for x in ((p.get('statistics') or {}).get('lifts', {}).get('byType') or {}).values()), p['name'], round(s, 2), round(w, 2)))
            continue
        resorts.append([short(p['name']), round((s + n) / 2, 3), round((w + e) / 2, 3), site, '', *(round(v, 3) for v in (s, w, n, e)), sorted(land & ALPS)[0]])
    data = json.load(open(cams))
    data = data.get('cams') if isinstance(data, dict) and 'cams' in data else list(data.values()) if isinstance(data, dict) else data
    near = [[n, la, lo, u] for n, la, lo, u in HUTS]
    for c in data:
        # Only their own cameras: partners have rules of their own.
        if c.get('offline') or c.get('hidden') or c.get('partner') or not c.get('latitude'):
            continue
        near.append([c['name'][:40], round(float(c['latitude']), 3), round(float(c['longitude']), 3), c['id'], round(float(c.get('direction') or 0))])
    assert not set(ALSO) - {r[0] for r in ROMANIA}, 'a name in ALSO that is not in ROMANIA'
    json.dump({'r': resorts, 'c': near, 'also': ALSO}, open(out, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(resorts), 'resorts,', len(near), 'cameras,', len(skipped), 'without a website, the largest:', sorted(skipped, reverse=True)[:14])


if __name__ == '__main__':
    main(*sys.argv[1:])
