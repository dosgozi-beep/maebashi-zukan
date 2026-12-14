# 前橋3Dさんぽ用のデータを作る（GitHub Actions で実行）
# 出典：OpenStreetMap（© OpenStreetMap contributors, ODbL）／国土地理院（地理院タイル：シームレス空中写真・標高タイル）
import json, math, os, struct, time, io, sys
import requests, numpy as np
from PIL import Image

OUT = 'walk/data'; os.makedirs(OUT, exist_ok=True)
S = requests.Session(); S.headers['User-Agent'] = 'maebashi-zukan-bake/1.0 (github.com/dosgozi-beep/maebashi-zukan)'

# 街なかの範囲（前橋駅〜県庁〜敷島公園〜前橋高校）
S_, W_, N_, E_ = 36.376, 139.038, 36.424, 139.110
LAT0, LON0 = (S_ + N_) / 2, (W_ + E_) / 2
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
def xy(lat, lon): return ((lon - LON0) * KX, -(lat - LAT0) * KZ)   # x=東, z=南（three.js 向け）

def tile_xy(lat, lon, z):
    n = 2 ** z; x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y
def tile_bounds(z, x0, y0, x1, y1):  # 左上タイル角とピクセル→緯度経度
    def ll(px, py):
        n = 2 ** z; lon = px / n * 360 - 180
        lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * py / n)))); return lat, lon
    return ll(x0, y0), ll(x1, y1)

def get(url, tries=4):
    for k in range(tries):
        try:
            r = S.get(url, timeout=60)
            if r.status_code == 404: return None
            r.raise_for_status(); return r.content
        except Exception as e:
            print('retry', url, e); time.sleep(3 + 5 * k)
    return None

def mosaic(tmpl, z, s, w, n, e, kind='img'):
    fx0, fy0 = tile_xy(n, w, z); fx1, fy1 = tile_xy(s, e, z)
    tx0, ty0, tx1, ty1 = int(fx0), int(fy0), int(fx1), int(fy1)
    W = (tx1 - tx0 + 1) * 256; H = (ty1 - ty0 + 1) * 256
    if kind == 'img': im = Image.new('RGB', (W, H), (120, 130, 110))
    else: im = np.full((H, W), np.nan, np.float32)
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            b = get(tmpl.format(z=z, x=tx, y=ty))
            if not b: continue
            t = Image.open(io.BytesIO(b))
            ox, oy = (tx - tx0) * 256, (ty - ty0) * 256
            if kind == 'img': im.paste(t.convert('RGB'), (ox, oy))
            else:
                a = np.asarray(t.convert('RGB')).astype(np.int64)
                v = a[..., 0] * 65536 + a[..., 1] * 256 + a[..., 2]
                h = np.where(v < 2 ** 23, v, v - 2 ** 24).astype(np.float32) * 0.01
                h[v == 2 ** 23] = np.nan
                im[oy:oy + 256, ox:ox + 256] = h
            time.sleep(0.05)
    # 範囲ぴったりに切り抜く
    cx0 = int(round((fx0 - tx0) * 256)); cy0 = int(round((fy0 - ty0) * 256))
    cx1 = int(round((fx1 - tx0) * 256)); cy1 = int(round((fy1 - ty0) * 256))
    if kind == 'img': return im.crop((cx0, cy0, cx1, cy1))
    return im[cy0:cy1, cx0:cx1]

def fill_nan(a):
    a = a.copy(); m = np.isnan(a)
    if m.all(): return np.zeros_like(a)
    while m.any():
        p = np.pad(a, 1, mode='edge'); acc = np.zeros_like(a); cnt = np.zeros_like(a)
        for dy in (0, 1, 2):
            for dx in (0, 1, 2):
                q = p[dy:dy + a.shape[0], dx:dx + a.shape[1]]; ok = ~np.isnan(q)
                acc[ok] += q[ok]; cnt[ok] += 1
        upd = m & (cnt > 0); a[upd] = acc[upd] / cnt[upd]; m = np.isnan(a)
    return a

meta = {'lat0': LAT0, 'lon0': LON0, 'kx': KX, 'kz': KZ, 'bbox': [S_, W_, N_, E_]}
x0, z0 = xy(N_, W_); x1, z1 = xy(S_, E_); meta['ext'] = [x0, z0, x1, z1]
print('extent m', x1 - x0, z1 - z0)

# ---------- 1. 航空写真（z17、4x4 に分割） ----------
GSI_PHOTO = 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg'
HAVE = os.path.exists(f'{OUT}/far.webp') and os.path.exists(f'{OUT}/meta_img.json')
if HAVE: meta.update(json.load(open(f'{OUT}/meta_img.json')))
photo = None if HAVE else mosaic(GSI_PHOTO, 17, S_, W_, N_, E_)
if photo is not None and photo.size[0] > 5200: photo = photo.resize((5200, int(5200 * photo.size[1] / photo.size[0])), Image.LANCZOS)
if not HAVE:
 print('photo', photo.size)
 GX, GY = 4, 4; pw, ph = photo.size
 for j in range(GY):
    for i in range(GX):
        c = photo.crop((i * pw // GX, j * ph // GY, (i + 1) * pw // GX, (j + 1) * ph // GY))
        c.save(f'{OUT}/photo_{j}_{i}.webp', quality=78, method=6)
 photo.resize((512, int(512 * ph / pw)), Image.LANCZOS).save(f'{OUT}/photo_low.webp', quality=80)
 meta['photo'] = {'grid': [GX, GY], 'size': [pw, ph]}

if not HAVE:
 # ---------- 2. 標高（街なか：dem5a z15 / 遠景：dem10b z12） ----------
 dem = mosaic('https://cyberjapandata.gsi.go.jp/xyz/dem5a_png/{z}/{x}/{y}.png', 15, S_, W_, N_, E_, 'dem')
 if np.isnan(dem).mean() > 0.5:
     dem = mosaic('https://cyberjapandata.gsi.go.jp/xyz/dem_png/{z}/{x}/{y}.png', 14, S_, W_, N_, E_, 'dem')
 dem = fill_nan(dem)
 # 約8mメッシュに縮める
 gw = int((x1 - x0) / 8); gh = int((z1 - z0) / 8)
 demS = np.asarray(Image.fromarray(dem).resize((gw, gh), Image.BILINEAR), np.float32)
 meta['dem'] = {'w': gw, 'h': gh, 'min': float(demS.min()), 'max': float(demS.max())}
 open(f'{OUT}/dem.bin', 'wb').write(np.round((demS - demS.min()) * 100).astype('<u2').tobytes())
 print('dem', gw, gh, demS.min(), demS.max())

 # 遠景（赤城山・榛名山・利根川まで）
 FS, FW, FN, FE = 36.22, 138.84, 36.62, 139.30
 far = mosaic('https://cyberjapandata.gsi.go.jp/xyz/dem_png/{z}/{x}/{y}.png', 12, FS, FW, FN, FE, 'dem')
 far = fill_nan(far)
 fx0, fz0 = xy(FN, FW); fx1, fz1 = xy(FS, FE)
 fw, fh = 320, int(320 * (fz1 - fz0) / (fx1 - fx0))
 farS = np.asarray(Image.fromarray(far).resize((fw, fh), Image.BILINEAR), np.float32)
 meta['far'] = {'ext': [fx0, fz0, fx1, fz1], 'w': fw, 'h': fh, 'min': float(farS.min()), 'max': float(farS.max())}
 open(f'{OUT}/far.bin', 'wb').write(np.round((farS - farS.min()) * 10).astype('<u2').tobytes())
 farp = mosaic(GSI_PHOTO, 12, FS, FW, FN, FE)
 farp.resize((1024, int(1024 * farp.size[1] / farp.size[0])), Image.LANCZOS).save(f'{OUT}/far.webp', quality=78)
 print('far', fw, fh, farS.min(), farS.max())


 if True:
  json.dump({k: meta[k] for k in ('photo','dem','far')}, open(f'{OUT}/meta_img.json','w'))
# ---------- 3. OpenStreetMap ----------
EPS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']
def op(body, bb):
    q = f"[out:json][timeout:180][bbox:{bb[0]},{bb[1]},{bb[2]},{bb[3]}];({body});out tags geom;"
    for rnd in range(3):
        for ep in EPS:
            try:
                r = S.post(ep, data={'data': q}, timeout=240)
                if r.status_code != 200: print('op', ep, r.status_code); continue
                j = r.json(); print('op ok', ep, len(j['elements'])); return j['elements']
            except Exception as e: print('op fail', ep, e)
        time.sleep(20 * (rnd + 1))
    sys.exit('overpass failed')
els = []; seen = set()
NS, NW = 4, 4
for a in range(NS):
    for b in range(NW):
        bb = (S_ + (N_ - S_) * a / NS, W_ + (E_ - W_) * b / NW, S_ + (N_ - S_) * (a + 1) / NS, W_ + (E_ - W_) * (b + 1) / NW)
        for e in op('way["building"];relation["building"];', bb):
            k = (e['type'], e['id'])
            if k not in seen: seen.add(k); els.append(e)
        time.sleep(3)
BB = (S_, W_, N_, E_)
for body in ['way["highway"];', 'node["natural"="tree"];way["leisure"~"park|garden"];way["landuse"~"forest|grass|cemetery|recreation_ground"];way["natural"~"wood|scrub"];way["waterway"~"river|canal|stream"];',
             'nwr["name"]["amenity"];nwr["name"]["tourism"];nwr["name"]["historic"];nwr["name"]["leisure"];nwr["name"]["railway"="station"];nwr["name"]["office"];']:
    for e in op(body, BB):
        k = (e['type'], e['id'])
        if k not in seen: seen.add(k); els.append(e)
    time.sleep(3)
print('elements', len(els))

def ring_of(el):
    if 'geometry' in el: return [(p['lat'], p['lon']) for p in el['geometry'] if p]
    return None
def centroid(el):
    if el['type'] == 'node': return el['lat'], el['lon']
    pts = []
    if 'geometry' in el: pts = [(p['lat'], p['lon']) for p in el['geometry'] if p]
    elif 'members' in el:
        for m in el['members']:
            if 'geometry' in m: pts += [(p['lat'], p['lon']) for p in m['geometry'] if p]
    if not pts: return None
    return sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)

def parse_h(t):
    for k in ('height', 'building:height'):
        if k in t:
            try: return float(str(t[k]).replace('m', '').split(';')[0])
            except: pass
    if 'building:levels' in t:
        try: return float(str(t['building:levels']).split(';')[0]) * 3.2 + 0.8
        except: pass
    return 0.0

KIND = {'church': 1, 'cathedral': 1, 'chapel': 1, 'temple': 2, 'shrine': 3, 'school': 4, 'university': 4, 'train_station': 5, 'house': 6, 'detached': 6, 'residential': 7, 'apartments': 7, 'commercial': 8, 'retail': 8, 'office': 8, 'public': 9, 'government': 9, 'civic': 9, 'garage': 10, 'shed': 10, 'warehouse': 11, 'industrial': 11, 'hospital': 12}
bld_parts = []; osm_bld_pts = []
roads = []; water = []; parks = []; trees = []; pois = []
for el in els:
    t = el.get('tags', {})
    rings = []
    if el['type'] == 'way' and 'geometry' in el: rings = [ring_of(el)]
    elif el['type'] == 'relation' and 'members' in el:
        rings = [[(p['lat'], p['lon']) for p in m['geometry'] if p] for m in el['members'] if m.get('role') == 'outer' and 'geometry' in m]
    if 'building' in t and rings:
        h = parse_h(t); mh = 0.0
        if 'min_height' in t:
            try: mh = float(t['min_height'])
            except: pass
        k = KIND.get(t.get('building'), KIND.get(t.get('amenity'), 0))
        if t.get('amenity') == 'place_of_worship': k = {'christian': 1, 'buddhist': 2, 'shinto': 3}.get(t.get('religion'), k)
        for rg in rings:
            if len(rg) < 4: continue
            pts = [xy(a, b) for a, b in rg]
            if pts[0] == pts[-1]: pts = pts[:-1]
            if len(pts) < 3 or len(pts) > 4000: continue
            if any(abs(x) > 3270 or abs(z) > 3270 for x, z in pts): continue
            bld_parts.append(struct.pack('<HHHB', len(pts), int(min(h, 600) * 10), int(min(mh, 600) * 10), k) + b''.join(struct.pack('<hh', int(round(x * 10)), int(round(z * 10))) for x, z in pts))
            osm_bld_pts.append(pts)
    hw = t.get('highway')
    if el['type'] == 'way' and hw and 'geometry' in el and hw not in ('footway', 'steps', 'path', 'track', 'corridor', 'proposed', 'construction', 'platform', 'elevator'):
        roads.append({'k': hw, 'n': t.get('name', ''), 'p': [[round(v, 1) for v in xy(a, b)] for a, b in ring_of(el)]})
    if el['type'] == 'way' and t.get('waterway') and 'geometry' in el:
        water.append({'k': t['waterway'], 'n': t.get('name', ''), 'w': t.get('width', ''), 'p': [[round(v, 1) for v in xy(a, b)] for a, b in ring_of(el)]})
    if el['type'] == 'way' and 'geometry' in el and (t.get('leisure') in ('park', 'garden') or t.get('landuse') in ('forest', 'grass', 'cemetery', 'recreation_ground') or t.get('natural') in ('wood', 'scrub')) and 'building' not in t:
        parks.append({'k': t.get('leisure') or t.get('landuse') or t.get('natural'), 'n': t.get('name', ''), 'p': [[round(v, 1) for v in xy(a, b)] for a, b in ring_of(el)]})
    if el['type'] == 'node' and t.get('natural') == 'tree':
        trees.append([round(v, 1) for v in xy(el['lat'], el['lon'])])
    if 'name' in t:
        c = centroid(el)
        if c:
            keep = {k: t[k] for k in ('name', 'name:en', 'amenity', 'tourism', 'historic', 'leisure', 'religion', 'building', 'office', 'railway', 'addr:full', 'memorial') if k in t}
            pois.append({'id': el['type'][0] + str(el['id']), 'lat': round(c[0], 6), 'lon': round(c[1], 6), 'xz': [round(v, 1) for v in xy(*c)], 't': keep})


# ---- 国土地理院ベクトルタイルの建物（OSMにない建物をおぎなう）----
try:
    import mapbox_vector_tile
    from shapely.geometry import Polygon, Point
    from shapely.strtree import STRtree
    osm_polys = [Polygon(p) for p in osm_bld_pts if len(p) >= 3]
    osm_polys = [p if p.is_valid else p.buffer(0) for p in osm_polys]
    tree = STRtree(osm_polys) if osm_polys else None
    z = 16; fx0, fy0 = tile_xy(N_, W_, z); fx1, fy1 = tile_xy(S_, E_, z)
    layers_seen = set(); added = 0; ftc = {}
    for ty in range(int(fy0), int(fy1) + 1):
        for tx in range(int(fx0), int(fx1) + 1):
            b = get(f'https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/{z}/{tx}/{ty}.pbf')
            if not b: continue
            try: dec = mapbox_vector_tile.decode(b, default_options={'y_coord_down': True})
            except TypeError: dec = mapbox_vector_tile.decode(b, y_coord_down=True)
            for lname, layer in dec.items():
                layers_seen.add(lname)
                if lname.lower() not in ('building', 'bldg', 'blda'): continue
                ext = layer.get('extent', 4096)
                for f in layer['features']:
                    g = f['geometry']; pr = f.get('properties', {})
                    code = pr.get('ftCode', pr.get('vt_code', 0)); ftc[code] = ftc.get(code, 0) + 1
                    polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates'] if g['type'] == 'MultiPolygon' else []
                    for poly in polys:
                        ring = poly[0]
                        pts = []
                        for X, Y in ring:
                            px_, py_ = tx + X / ext, ty + Y / ext; n = 2 ** z
                            lon = px_ / n * 360 - 180; lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * py_ / n))))
                            pts.append(xy(lat, lon))
                        if len(pts) < 4: continue
                        if pts[0] == pts[-1]: pts = pts[:-1]
                        if any(abs(x) > 3270 or abs(z_) > 3270 for x, z_ in pts): continue
                        P_ = Polygon(pts)
                        if not P_.is_valid: P_ = P_.buffer(0)
                        if P_.is_empty or P_.area < 6: continue
                        c = P_.representative_point()
                        if tree is not None:
                            hit = tree.query(c)
                            if len(hit) and any(osm_polys[i].contains(c) for i in hit): continue
                        k = {3102: 13, 3103: 14, 3111: 10, 3112: 10}.get(int(code) if str(code).isdigit() else 0, 0)
                        bld_parts.append(struct.pack('<HHHB', len(pts), 0, 0, k) + b''.join(struct.pack('<hh', int(round(x * 10)), int(round(z_ * 10))) for x, z_ in pts))
                        added += 1
            time.sleep(0.03)
    print('gsi layers', sorted(layers_seen)); print('gsi ftCode', ftc); print('gsi buildings added', added)
except Exception as e:
    import traceback; traceback.print_exc(); print('gsi buildings skipped', e)
nb = len(bld_parts); bld = b''.join(bld_parts)
open(f'{OUT}/bld.bin', 'wb').write(struct.pack('<I', nb) + bld)
json.dump({'roads': roads, 'water': water, 'parks': parks, 'trees': trees}, open(f'{OUT}/osm.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
json.dump(pois, open(f'{OUT}/pois.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
meta['counts'] = {'buildings': nb, 'roads': len(roads), 'water': len(water), 'parks': len(parks), 'trees': len(trees), 'pois': len(pois)}
meta['attribution'] = '地図データ © OpenStreetMap contributors（ODbL）／空中写真・標高：国土地理院（地理院タイル）'
meta['baked'] = time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime())
json.dump(meta, open(f'{OUT}/meta.json', 'w'), ensure_ascii=False, indent=1)
for f in sorted(os.listdir(OUT)): print(f, os.path.getsize(f'{OUT}/{f}'))
print(meta['counts'])
