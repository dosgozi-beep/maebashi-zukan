# 2Dツアー用の地図タイル（PMTiles）を、リポジトリにある実データから作る
#   道・川・公園：OpenStreetMap（walk/data/osm.json）
#   建物：国土地理院の基盤地図・OSM の形 ＋ PLATEAU（国土交通省）の高さ（walk/data/bld.bin）
import json, math, struct, gzip
import mapbox_vector_tile as mvt
from shapely.geometry import LineString, Polygon, Point, box
from shapely.strtree import STRtree
from shapely import affinity
from pmtiles.tile import zxy_to_tileid, TileType, Compression
from pmtiles.writer import Writer

meta = json.load(open('walk/data/meta.json')); osm = json.load(open('walk/data/osm.json'))
LAT0, LON0, KX, KZ = meta['lat0'], meta['lon0'], meta['kx'], meta['kz']
S_, W_, N_, E_ = meta['bbox']

def merc(x, z):  # ローカル座標 → Webメルカトル（0..1）
    lat = LAT0 - z / KZ; lon = LON0 + x / KX
    return ((lon + 180) / 360, (1 - math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) / math.pi) / 2)
def ll2m(lat, lon):
    return ((lon + 180) / 360, (1 - math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) / math.pi) / 2)

feats = {}  # layer -> [(geom in merc, props, minzoom)]
# 航空写真（国土地理院シームレス空中写真、walk/data/photo_*.webp）から色を拾う
import numpy as np, cv2, colorsys
from PIL import Image
PH = np.vstack([np.hstack([np.array(Image.open(f'walk/data/photo_{j}_{i}.webp').convert('RGB')) for i in range(4)]) for j in range(4)])
PHH, PHW = PH.shape[:2]
mS = ll2m(S_, W_)[1]; mN = ll2m(N_, W_)[1]; mW = ll2m(S_, W_)[0]; mE = ll2m(S_, E_)[0]
def m2px(mx, my): return ((mx - mW) / (mE - mW) * PHW, (my - mN) / (mS - mN) * PHH)
def px2m(px, py): return (mW + px / PHW * (mE - mW), mN + py / PHH * (mS - mN))
PXM = (meta['ext'][2] - meta['ext'][0]) / PHW  # 1ピクセルの大きさ[m]
def roof_color(poly_m):
    pts = np.array([m2px(*c) for c in poly_m.exterior.coords], np.float32)
    x0, y0 = np.floor(pts.min(0)).astype(int); x1, y1 = np.ceil(pts.max(0)).astype(int)
    x0, y0 = max(0, x0), max(0, y0); x1, y1 = min(PHW - 1, x1), min(PHH - 1, y1)
    if x1 <= x0 or y1 <= y0: return None
    roi = PH[y0:y1 + 1, x0:x1 + 1]; mk = np.zeros(roi.shape[:2], np.uint8)
    cv2.fillPoly(mk, [np.round(pts - [x0, y0]).astype(np.int32)], 1)
    if mk.sum() > 12: mk = cv2.erode(mk, np.ones((3, 3), np.uint8))
    px = roi[mk > 0]
    if len(px) < 2: cy, cx = int((y0 + y1) / 2), int((x0 + x1) / 2); px = PH[max(0, cy - 1):cy + 2, max(0, cx - 1):cx + 2].reshape(-1, 3)
    r, g, b = np.median(px, 0) / 255
    h, l, sat = colorsys.rgb_to_hls(r, g, b)
    l = min(.9, max(.5, .32 + l * .75)); sat = min(.42, sat * .8)  # 影を明るく、くすみを整える
    r, g, b = colorsys.hls_to_rgb(h, l, sat)
    return '#%02x%02x%02x' % (int(r * 255), int(g * 255), int(b * 255))

def add(layer, g, props, mz):
    if g.is_empty: return
    feats.setdefault(layer, []).append((g, props, mz))

# 道
RK = {'trunk': ('major', 12, 11), 'primary': ('major', 11, 11), 'secondary': ('secondary', 9.5, 12), 'tertiary': ('tertiary', 8, 12),
      'primary_link': ('secondary', 7, 13), 'trunk_link': ('secondary', 7, 13), 'tertiary_link': ('tertiary', 6, 13),
      'residential': ('street', 5, 13), 'unclassified': ('street', 5, 13), 'living_street': ('street', 4, 14), 'busway': ('street', 5, 14),
      'service': ('service', 3.6, 15), 'pedestrian': ('path', 5, 14), 'cycleway': ('path', 2.5, 15)}
for r in osm['roads']:
    if r['k'] not in RK: continue
    c, w, mz = RK[r['k']]
    add('road', LineString([merc(x, z) for x, z in r['p']]), {'c': c, 'w': w, 'n': r.get('n', '')}, mz)
# 川（線の太さは実際の幅[m]）
for w in osm['water']:
    n = w.get('n', ''); wd = 110 if n == '利根川' else 16 if n == '広瀬川' else {'river': 8, 'canal': 5, 'stream': 3}.get(w['k'], 3)
    add('water', LineString([merc(x, z) for x, z in w['p']]), {'c': w['k'], 'w': wd, 'n': n}, 10 if wd > 20 else 12)
# 公園・緑
for p in osm['parks']:
    if len(p['p']) < 3: continue
    g = Polygon([merc(x, z) for x, z in p['p']])
    if not g.is_valid: g = g.buffer(0)
    add('green', g, {'c': p['k'], 'n': p.get('n', '')}, 11)
# 木
for x, z in osm['trees']: add('tree', Point(merc(x, z)), {}, 15)
# 建物（高さ m。わからないものは 0）
b = open('walk/data/bld.bin', 'rb').read(); n, = struct.unpack_from('<I', b, 0); o = 4
for _ in range(n):
    nv, h, mhh, k = struct.unpack_from('<HHHB', b, o)
    pts = [struct.unpack_from('<hh', b, o + 7 + 4 * j) for j in range(nv)]; o += 7 + 4 * nv
    g = Polygon([merc(x / 10, z / 10) for x, z in pts])
    if not g.is_valid: g = g.buffer(0)
    rc = roof_color(g) if g.geom_type == 'Polygon' else None
    add('building', g, {'h': round(h / 10, 1), 'k': k, 'rc': rc or '#dcd6cc'}, 14)
# 木々（樹冠）と土のグラウンドを写真から
f = PH.astype(np.int16); R_, G_, B_ = f[..., 0], f[..., 1], f[..., 2]
exg = 2 * G_ - R_ - B_
veg = ((exg > 22) & (G_ > 55) & (G_ < 235)).astype(np.uint8)
veg = cv2.morphologyEx(veg, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)); veg = cv2.morphologyEx(veg, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
bright = (R_ + G_ + B_) / 3
soil = ((R_ > G_) & (G_ > B_) & (R_ - B_ > 22) & (bright > 120) & (veg == 0)).astype(np.uint8)
bm = np.zeros((PHH, PHW), np.uint8)  # 建物の範囲は土から外す
for g, _, _ in feats['building']:
    for p in ([g] if g.geom_type == 'Polygon' else list(g.geoms)):
        cv2.fillPoly(bm, [np.round(np.array([m2px(*c) for c in p.exterior.coords])).astype(np.int32)], 1)
soil[bm > 0] = 0
soil = cv2.morphologyEx(soil, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)); soil = cv2.morphologyEx(soil, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
def mask_polys(mk, min_m2, layer, mz, props):
    cs, hi = cv2.findContours(mk, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if hi is None: return 0
    hi = hi[0]; n = 0
    for i, c in enumerate(cs):
        if hi[i][3] != -1 or len(c) < 3: continue
        holes = []; j = hi[i][2]
        while j != -1:
            if len(cs[j]) >= 3 and cv2.contourArea(cs[j]) * PXM * PXM > 6: holes.append([px2m(x + .5, y + .5) for x, y in cs[j][:, 0]])
            j = hi[j][0]
        if cv2.contourArea(c) * PXM * PXM < min_m2: continue
        g = Polygon([px2m(x + .5, y + .5) for x, y in c[:, 0]], holes)
        if not g.is_valid: g = g.buffer(0)
        add(layer, g, props, mz); n += 1
    return n
print('canopy', mask_polys(veg, 14, 'canopy', 14, {}), 'soil', mask_polys(soil, 250, 'soil', 13, {}))
# 横断歩道：広い道が交わる交差点の手前に
deg = {}; rw = {}
for r in osm['roads']:
    if r['k'] not in RK: continue
    w = RK[r['k']][1]; P_ = [(round(x, 1), round(z, 1)) for x, z in r['p']]
    for a, b in zip(P_, P_[1:]):
        deg.setdefault(a, set()).add(b); deg.setdefault(b, set()).add(a)
        rw[(a, b)] = rw[(b, a)] = w
nx = 0
for nd, nb in deg.items():
    if len(nb) < 3: continue
    ws = [rw[(nd, b)] for b in nb]; W = max(ws)
    if W < 8: continue
    for b in nb:
        w = rw[(nd, b)]
        if w < 5: continue
        dx, dz = b[0] - nd[0], b[1] - nd[1]; L = math.hypot(dx, dz)
        o = W / 2 + 2.6
        if L < o + 2: continue
        dx /= L; dz /= L; cx, cz = nd[0] + dx * o, nd[1] + dz * o
        add('xwalk', LineString([merc(cx - dz * w / 2, cz + dx * w / 2), merc(cx + dz * w / 2, cz - dx * w / 2)]), {}, 16); nx += 1
print('crosswalks', nx)
# 名前（目立つもの）
pois = json.load(open('walk/data/pois.json'))
for p in pois:
    t = p['t']; nm = t.get('name')
    if not nm: continue
    kind = 'station' if t.get('railway') == 'station' or t.get('public_transport') == 'station' else 'historic' if 'historic' in t else 'tourism' if 'tourism' in t else 'worship' if t.get('amenity') == 'place_of_worship' else 'school' if t.get('amenity') in ('school', 'college', 'university') else 'park' if t.get('leisure') == 'park' else None
    if not kind: continue
    add('poi', Point(ll2m(p['lat'], p['lon'])), {'c': kind, 'n': nm}, 13 if kind == 'station' else 15)
# データのある範囲（外は国土地理院のタイルを見せる）
a = ll2m(S_, W_); c = ll2m(N_, E_)
add('area', box(a[0], c[1], c[0], a[1]), {}, 4)
for L_, fs in feats.items(): print(L_, len(fs))

# タイルに切る
EXT = 4096; BUF = 64
trees = {L_: STRtree([f[0] for f in fs]) for L_, fs in feats.items()}
tiles = {}
def tol(z): return 1.0 / (2 ** z * EXT) * 1.2  # 1ピクセルくらいで簡略化
for z in range(10, 17):
    n2 = 2 ** z
    x0 = int(a[0] * n2); x1 = int(c[0] * n2); y0 = int(c[1] * n2); y1 = int(a[1] * n2)
    for tx in range(x0, x1 + 1):
        for ty in range(y0, y1 + 1):
            bx = box((tx - BUF / EXT) / n2, (ty - BUF / EXT) / n2, (tx + 1 + BUF / EXT) / n2, (ty + 1 + BUF / EXT) / n2)
            layers = []
            for L_, fs in feats.items():
                out = []
                for i in trees[L_].query(bx):
                    g, props, mz = fs[i]
                    if z < mz: continue
                    if L_ == 'building' and z < 15 and g.area * n2 * n2 * EXT * EXT < 40: continue
                    gg = g.intersection(bx) if L_ != 'poi' and L_ != 'tree' else g
                    if gg.is_empty: continue
                    if z < 16 and L_ in ('road', 'water', 'green', 'building'): gg = gg.simplify(tol(z), preserve_topology=True)
                    gg = affinity.affine_transform(gg, [n2 * EXT, 0, 0, n2 * EXT, -tx * EXT, -ty * EXT])
                    if gg.is_empty: continue
                    out.append({'geometry': gg, 'properties': props})
                if out: layers.append({'name': L_, 'features': out})
            if not layers: continue
            data = mvt.encode(layers, default_options={'extents': EXT, 'y_coord_down': True, 'quantize_bounds': None})
            tiles[zxy_to_tileid(z, tx, ty)] = gzip.compress(data)
    print('z', z, 'tiles', sum(1 for k in tiles))

with open('tour/map/mz.pmtiles', 'wb') as f:
    w = Writer(f)
    for tid in sorted(tiles): w.write_tile(tid, tiles[tid])
    w.finalize({'tile_type': TileType.MVT, 'tile_compression': Compression.GZIP, 'min_zoom': 10, 'max_zoom': 16,
                'min_lon_e7': int(W_ * 1e7), 'min_lat_e7': int(S_ * 1e7), 'max_lon_e7': int(E_ * 1e7), 'max_lat_e7': int(N_ * 1e7),
                'center_zoom': 14, 'center_lon_e7': int(139.07 * 1e7), 'center_lat_e7': int(36.39 * 1e7)},
               {'name': 'maebashi-zukan', 'attribution': '© OpenStreetMap contributors / PLATEAU / 国土地理院',
                'vector_layers': [{'id': L_, 'fields': {}} for L_ in feats]})
print('done')
