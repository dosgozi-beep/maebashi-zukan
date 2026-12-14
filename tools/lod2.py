# PLATEAU 前橋市 LOD2（テクスチャ付き）を、ゆかりの地のまわりだけ取り出して、ページで読める GLB にする
# 出典：3D都市モデル（Project PLATEAU）前橋市（2023年度）国土交通省
import json, math, struct, time, io, os, sys
import requests, numpy as np
from PIL import Image
S = requests.Session(); S.headers['User-Agent'] = 'maebashi-zukan-lod2/1.0'
TS = 'https://assets.cms.plateau.reearth.io/assets/7c/4010a7-82ca-4fba-9c2f-43b327c6534b/10201_maebashi-shi_city_2023_citygml_2_op_bldg_3dtiles_lod2/tileset.json'
OUT = 'walk/lod2'; os.makedirs(OUT, exist_ok=True)
for f in os.listdir(OUT): os.remove(f'{OUT}/{f}')
meta = json.load(open('walk/data/meta.json')); spots = json.load(open('walk/spots.json'))
LAT0, LON0, KX, KZ = meta['lat0'], meta['lon0'], meta['kx'], meta['kz']
X0, Z0, X1, Z1 = meta['ext']; DW, DH = meta['dem']['w'], meta['dem']['h']
dem = np.fromfile('walk/data/dem.bin', '<u2').reshape(DH, DW).astype(np.float64) / 100
def Hm(x, z):
    u = np.clip((x - X0) / (X1 - X0) * (DW - 1), 0, DW - 1.001); v = np.clip((z - Z0) / (Z1 - Z0) * (DH - 1), 0, DH - 1.001)
    i = u.astype(int); j = v.astype(int); fu = u - i; fv = v - j
    return (dem[j, i] * (1 - fu) + dem[j, i + 1] * fu) * (1 - fv) + (dem[j + 1, i] * (1 - fu) + dem[j + 1, i + 1] * fu) * fv
RAD = float(os.environ.get('LOD2_RADIUS', '180'))
centers = [(s['lat'], s['lon']) for s in spots['spots']] + [(spots['start']['lat'], spots['start']['lon'])]
def get(u):
    for k in range(4):
        try:
            r = S.get(u, timeout=180); r.raise_for_status(); return r.content
        except Exception as e: print('retry', u, e); time.sleep(3 + 4 * k)
    return None
def near_region(reg):
    w, s, e, n = [math.degrees(v) for v in reg[:4]]
    for la, lo in centers:
        dx = max(w - lo, 0, lo - e) * KX; dz = max(s - la, 0, la - n) * KZ
        if math.hypot(dx, dz) < RAD: return True
    return False
tiles = []
def walk(node, base):
    bv = node.get('boundingVolume', {})
    if 'region' in bv and not near_region(bv['region']): return
    kids = node.get('children', []); c = node.get('content') or (node.get('contents') or [None])[0]
    if c:
        uri = c.get('uri') or c.get('url'); full = requests.compat.urljoin(base, uri)
        if uri.endswith('.json'): walk(json.loads(get(full))['root'], full)
        elif not kids: tiles.append((full, node.get('transform'), bv.get('region')))
    for k in kids: walk(k, base)
walk(json.loads(get(TS))['root'], TS)
print('tiles near spots', len(tiles))

A = 6378137.0; F = 1 / 298.257222101; E2 = F * (2 - F)
def ecef2llh(x, y, z):
    lon = np.arctan2(y, x); p = np.hypot(x, y); lat = np.arctan2(z, p * (1 - E2))
    for _ in range(5):
        N = A / np.sqrt(1 - E2 * np.sin(lat) ** 2); h = p / np.cos(lat) - N; lat = np.arctan2(z, p * (1 - E2 * N / (N + h)))
    N = A / np.sqrt(1 - E2 * np.sin(lat) ** 2); return np.degrees(lat), np.degrees(lon), p / np.cos(lat) - N
def llh2ecef(la, lo, h):
    la, lo = math.radians(la), math.radians(lo); N = A / math.sqrt(1 - E2 * math.sin(la) ** 2)
    return np.array([(N + h) * math.cos(la) * math.cos(lo), (N + h) * math.cos(la) * math.sin(lo), (N * (1 - E2) + h) * math.sin(la)])
yup = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], float)
index = []; total = 0; exts = set(); mimes = {}
for ti, (url, tr, reg) in enumerate(tiles):
    b = get(url)
    if not b or b[:4] != b'b3dm': continue
    _, ver, blen, ftj, ftb, btj, btb = struct.unpack_from('<4sIIIIII', b, 0)
    o = 28; ft = json.loads(b[o:o + ftj] or b'{}'); o += ftj + ftb + btj + btb
    glb = b[o:]
    jl, = struct.unpack_from('<I', glb, 12); gl = json.loads(glb[20:20 + jl]); bo = 20 + jl; bl, = struct.unpack_from('<I', glb, bo); binb = bytearray(glb[bo + 8: bo + 8 + bl])
    for e in gl.get('extensionsUsed', []): exts.add(e)
    rtc = np.array(ft.get('RTC_CENTER', [0, 0, 0]), float) + np.array(gl.get('extensions', {}).get('CESIUM_RTC', {}).get('center', [0, 0, 0]), float)
    T = np.array(tr, float).reshape(4, 4).T if tr else np.eye(4)
    Trtc = np.eye(4); Trtc[:3, 3] = rtc
    G = T @ Trtc @ yup        # glTF の座標 → 地球中心座標（ECEF）
    # タイルの中心で、東・北・上の向きをつくる
    w, s, e, n = [math.degrees(v) for v in reg[:4]] if reg else (LON0, LAT0, LON0, LAT0)
    lac, loc = (s + n) / 2, (w + e) / 2; p0 = llh2ecef(lac, loc, 0)
    la_r, lo_r = math.radians(lac), math.radians(loc)
    E = np.array([-math.sin(lo_r), math.cos(lo_r), 0]); Nn = np.array([-math.sin(la_r) * math.cos(lo_r), -math.sin(la_r) * math.sin(lo_r), math.cos(la_r)]); U = np.array([math.cos(la_r) * math.cos(lo_r), math.cos(la_r) * math.sin(lo_r), math.sin(la_r)])
    xc, zc = (loc - LON0) * KX, -(lac - LAT0) * KZ
    L = np.eye(4); L[0, :3] = E; L[1, :3] = U; L[2, :3] = -Nn; L[:3, 3] = [-E @ p0 + xc, -U @ p0, Nn @ p0 + zc]
    # 頂点（Draco）を読んで、建物ごとの足もとの高さを地形に合わせる
    import DracoPy
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    allp = []
    def nodemat(nd):
        if 'matrix' in nd: return np.array(nd['matrix'], float).reshape(4, 4).T
        M = np.eye(4)
        if 'translation' in nd: M[:3, 3] = nd['translation']
        return M
    mats = []
    def wn(ni, M):
        nd = gl['nodes'][ni]; M2 = M @ nodemat(nd)
        if 'mesh' in nd: mats.append((nd['mesh'], M2))
        for c in nd.get('children', []): wn(c, M2)
    for ni in gl['scenes'][gl.get('scene', 0)]['nodes']: wn(ni, np.eye(4))
    pts_local = []; bases = []; drop_bv = []
    for mi, M in mats:
        keep = []
        for pr in gl['meshes'][mi]['primitives']:
            d = pr.get('extensions', {}).get('KHR_draco_mesh_compression')
            mt = gl['materials'][pr['material']] if 'material' in pr and gl.get('materials') else {}
            if not d or 'baseColorTexture' not in mt.get('pbrMetallicRoughness', {}): drop_bv.append(d['bufferView'] if d else None); continue
            keep.append(pr)
            bv = gl['bufferViews'][d['bufferView']]
            m = DracoPy.decode(bytes(binb[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]))
            P = np.array(m.points, float).reshape(-1, 3); Fc = np.array(m.faces, int).reshape(-1, 3)
            Q = (np.c_[P, np.ones(len(P))] @ (L @ G @ M).T)[:, :3]
            _, inv = np.unique(np.round(P, 3), axis=0, return_inverse=True); inv = inv.reshape(-1); Fv = inv[Fc]; nv = inv.max() + 1
            r_ = np.r_[Fv[:, 0], Fv[:, 1], Fv[:, 2]]; c_ = np.r_[Fv[:, 1], Fv[:, 2], Fv[:, 0]]
            nc, lab = connected_components(coo_matrix((np.ones(len(r_)), (r_, c_)), shape=(nv, nv)), directed=False); lab = lab[inv]
            cnt = np.bincount(lab, minlength=nc); cx = np.bincount(lab, Q[:, 0], nc) / np.maximum(cnt, 1); cz = np.bincount(lab, Q[:, 2], nc) / np.maximum(cnt, 1)
            ymin = np.full(nc, 1e9); np.minimum.at(ymin, lab, Q[:, 1])
            ok = cnt > 0
            pts_local += [[round(float(a), 1), round(float(c), 1)] for a, c in zip(cx[ok], cz[ok])]
            bases += list(Hm(cx[ok], cz[ok]) - ymin[ok])
        gl['meshes'][mi]['primitives'] = keep
    if not pts_local: print('tile', ti, 'no textured buildings'); continue
    for nd in gl['nodes']:
        if 'mesh' in nd and not gl['meshes'][nd['mesh']]['primitives']: del nd['mesh']
    drop_set = set(x for x in drop_bv if x is not None)
    off = float(np.median(bases)); L2 = L.copy(); L2[1, 3] += off
    Mfinal = L2 @ G
    # 画像を小さくして（最大1024px）、GLB を組み直す
    gl.get('extensions', {}).pop('CESIUM_RTC', None)
    for k in ('extensionsUsed', 'extensionsRequired'):
        if k in gl: gl[k] = [x for x in gl[k] if x != 'CESIUM_RTC']
        if k in gl and not gl[k]: del gl[k]
    if 'extensions' in gl and not gl['extensions']: del gl['extensions']
    newimg = {}
    for ii, im in enumerate(gl.get('images', [])):
        if 'bufferView' not in im: continue
        bv = gl['bufferViews'][im['bufferView']]; raw = bytes(binb[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']])
        mimes[im.get('mimeType')] = mimes.get(im.get('mimeType'), 0) + 1
        try:
            I = Image.open(io.BytesIO(raw)).convert('RGB'); sc = min(1, 1024 / max(I.size))
            if sc < 1: I = I.resize((max(1, int(I.size[0] * sc)), max(1, int(I.size[1] * sc))), Image.LANCZOS)
            bio = io.BytesIO(); I.save(bio, 'JPEG', quality=72, optimize=True); newimg[im['bufferView']] = bio.getvalue(); im['mimeType'] = 'image/jpeg'
        except Exception as ex: print('img skip', ex)
    out = bytearray()
    for vi, bv in enumerate(gl['bufferViews']):
        data = b'\0\0\0\0' if vi in drop_set else newimg.get(vi) or bytes(binb[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']])
        while len(out) % 8: out += b'\0'
        bv['byteOffset'] = len(out); bv['byteLength'] = len(data); bv['buffer'] = 0; out += data
        if vi in newimg: bv.pop('byteStride', None)
    while len(out) % 4: out += b'\0'
    gl['buffers'] = [{'byteLength': len(out)}]
    js = json.dumps(gl, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    glbo = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(out)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(out), b'BIN\0') + bytes(out)
    fn = f't{len(index)}.glb'; open(f'{OUT}/{fn}', 'wb').write(glbo); total += len(glbo)
    index.append({'file': fn, 'matrix': [round(float(v), 9) for v in Mfinal.T.reshape(-1)], 'pts': pts_local, 'yoff': round(off, 2)})
    print('tile', ti, fn, len(glbo) // 1024, 'KB', 'bldgs', len(pts_local), 'yoff', round(off, 2))
json.dump({'tiles': index, 'source': '3D都市モデル（Project PLATEAU）前橋市（2023年度）LOD2 国土交通省', 'radius': RAD}, open(f'{OUT}/index.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('extensions', exts); print('mimes', mimes); print('total MB', round(total / 1e6, 1), 'tiles', len(index))
