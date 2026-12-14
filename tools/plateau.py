# PLATEAU（国土交通省）前橋市 3D都市モデル LOD1 から、建物ごとの実際の高さを取り出して bld.bin に入れる
import json, math, struct, sys, time, io, os
import requests, numpy as np
S = requests.Session(); S.headers['User-Agent'] = 'maebashi-zukan-plateau/1.0'
TS = 'https://assets.cms.plateau.reearth.io/assets/de/df015e-3897-4ed3-af00-05bee1eb9d78/10201_maebashi-shi_city_2023_citygml_2_op_bldg_3dtiles_lod1/tileset.json'
meta = json.load(open('walk/data/meta.json'))
Sb, Wb, Nb, Eb = meta['bbox']
LAT0, LON0, KX, KZ = meta['lat0'], meta['lon0'], meta['kx'], meta['kz']
def get(u):
    for k in range(4):
        try:
            r = S.get(u, timeout=120); r.raise_for_status(); return r.content
        except Exception as e: print('retry', u, e); time.sleep(3 + 4 * k)
    return None

# --- タイルを集める ---
def inter(bv):
    if 'region' in bv:
        w, s, e, n = [math.degrees(v) for v in bv['region'][:4]]
        return not (e < Wb or w > Eb or n < Sb or s > Nb)
    return True
tiles = []
def walk(node, base, depth=0):
    if 'boundingVolume' in node and not inter(node['boundingVolume']): return
    kids = node.get('children', [])
    c = node.get('content') or (node.get('contents') or [None])[0]
    if c:
        uri = c.get('uri') or c.get('url'); full = requests.compat.urljoin(base, uri)
        if uri.endswith('.json'):
            j = json.loads(get(full)); walk(j['root'], full, depth + 1)
        elif not kids or node.get('refine', 'ADD') == 'ADD':
            tiles.append((full, node.get('transform')))
        elif kids and depth > 30: tiles.append((full, node.get('transform')))
    for k in kids: walk(k, base, depth + 1)
root = json.loads(get(TS)); print('root keys', list(root.keys()), 'asset', root.get('asset'))
walk(root['root'], TS)
print('tiles', len(tiles))

# --- b3dm を読む ---
A = 6378137.0; F = 1 / 298.257222101; E2 = F * (2 - F)
def ecef2llh(x, y, z):
    lon = np.arctan2(y, x); p = np.hypot(x, y); lat = np.arctan2(z, p * (1 - E2))
    for _ in range(5):
        N = A / np.sqrt(1 - E2 * np.sin(lat) ** 2); h = p / np.cos(lat) - N; lat = np.arctan2(z, p * (1 - E2 * N / (N + h)))
    N = A / np.sqrt(1 - E2 * np.sin(lat) ** 2); h = p / np.cos(lat) - N
    return np.degrees(lat), np.degrees(lon), h
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
def accessor(gl, binb, i):
    a = gl['accessors'][i]; bv = gl['bufferViews'][a['bufferView']]; n = NC[a['type']]; dt = np.dtype(CT[a['componentType']])
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride', 0) or dt.itemsize * n
    raw = np.frombuffer(binb, dtype=np.uint8, count=stride * (a['count'] - 1) + dt.itemsize * n, offset=off)
    out = np.lib.stride_tricks.as_strided(raw, shape=(a['count'], dt.itemsize * n), strides=(stride, 1)).copy().view(dt).reshape(a['count'], n)
    if a.get('normalized'): out = out.astype(np.float32) / np.iinfo(dt).max
    return out.astype(np.float64)
recs = []; keys_seen = None; ext_seen = set()
for ti, (url, tr) in enumerate(tiles):
    b = get(url)
    if not b or b[:4] != b'b3dm': print('skip', url, b[:4] if b else None); continue
    _, ver, blen, ftj, ftb, btj, btb = struct.unpack_from('<4sIIIIII', b, 0)
    o = 28; ft = json.loads(b[o:o + ftj] or b'{}'); o += ftj + ftb
    bt = json.loads(b[o:o + btj] or b'{}') if btj else {}; o += btj + btb
    if keys_seen is None: keys_seen = list(bt.keys()); print('batch keys', keys_seen[:40]); print('feature table', ft)
    glb = b[o:]
    jl, = struct.unpack_from('<I', glb, 12); gl = json.loads(glb[20:20 + jl]); bo = 20 + jl; bl, = struct.unpack_from('<I', glb, bo); binb = glb[bo + 8: bo + 8 + bl]
    for e in gl.get('extensionsUsed', []): ext_seen.add(e)
    rtc = np.array(ft.get('RTC_CENTER', [0, 0, 0]), float)
    # ノードの変換（y-up → z-up も）
    def nodemat(n):
        if 'matrix' in n: return np.array(n['matrix'], float).reshape(4, 4).T
        M = np.eye(4)
        if 'translation' in n: M[:3, 3] = n['translation']
        return M
    yup = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], float)
    T = np.array(tr, float).reshape(4, 4).T if tr else np.eye(4)
    meshes_nodes = []
    def wn(ni, M):
        n = gl['nodes'][ni]; M2 = M @ nodemat(n)
        if 'mesh' in n: meshes_nodes.append((n['mesh'], M2))
        for c in n.get('children', []): wn(c, M2)
    scn = gl.get('scenes', [{'nodes': list(range(len(gl.get('nodes', []))))}])[gl.get('scene', 0)]
    for ni in scn['nodes']: wn(ni, np.eye(4))
    allP = []; allB = []; boff = 0
    rtc2 = np.array(gl.get('extensions', {}).get('CESIUM_RTC', {}).get('center', [0, 0, 0]), float)
    for mi, M in meshes_nodes:
        for pr in gl['meshes'][mi]['primitives']:
            at = pr['attributes']
            if 'KHR_draco_mesh_compression' in pr.get('extensions', {}):
                import DracoPy
                d = pr['extensions']['KHR_draco_mesh_compression']; bv = gl['bufferViews'][d['bufferView']]
                m = DracoPy.decode(binb[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']])
                P = np.array(m.points, float).reshape(-1, 3); Fc = np.array(m.faces, int).reshape(-1, 3)
            else:
                P = accessor(gl, binb, at['POSITION'])
                Fc = accessor(gl, binb, pr['indices']).astype(int).reshape(-1, 3) if 'indices' in pr else np.arange(len(P)).reshape(-1, 3)
            # つながっている面ごとに1棟とみなす
            from scipy.sparse import coo_matrix
            from scipy.sparse.csgraph import connected_components
            # 同じ位置の頂点をまとめる
            _, inv = np.unique(np.round(P, 3), axis=0, return_inverse=True); inv = inv.reshape(-1)
            Fv = inv[Fc]; nv = inv.max() + 1
            r_ = np.r_[Fv[:, 0], Fv[:, 1], Fv[:, 2]]; c_ = np.r_[Fv[:, 1], Fv[:, 2], Fv[:, 0]]
            ncomp, lab = connected_components(coo_matrix((np.ones(len(r_)), (r_, c_)), shape=(nv, nv)), directed=False)
            Bt = lab[inv] + boff; boff += ncomp
            Ph = (np.c_[P, np.ones(len(P))] @ (yup @ M).T)[:, :3] + rtc + rtc2
            Ph = (np.c_[Ph, np.ones(len(Ph))] @ T.T)[:, :3]
            allP.append(Ph); allB.append(Bt)
    if not allP: continue
    P = np.vstack(allP); Bt = np.concatenate(allB).astype(int)
    lat, lon, h = ecef2llh(P[:, 0], P[:, 1], P[:, 2])
    nb = Bt.max() + 1
    cnt = np.bincount(Bt, minlength=nb); sl = np.bincount(Bt, lat, nb); so = np.bincount(Bt, lon, nb)
    hmax = np.full(nb, -1e9); hmin = np.full(nb, 1e9); np.maximum.at(hmax, Bt, h); np.minimum.at(hmin, Bt, h)
    mh = None; bt = {}
    for k in ('bldg:measuredHeight', 'measuredHeight', '計測高さ'):
        if k in bt and isinstance(bt[k], list): mh = bt[k]; break
    use = None
    for k in ('bldg:usage', 'usage', '用途'):
        if k in bt and isinstance(bt[k], list): use = bt[k]; break
    for i in range(nb):
        if not cnt[i]: continue
        la, lo = sl[i] / cnt[i], so[i] / cnt[i]
        if not (Sb <= la <= Nb and Wb <= lo <= Eb): continue
        hh = hmax[i] - hmin[i]
        try: m2 = float(mh[i]) if mh is not None and mh[i] not in (None, '') else None
        except: m2 = None
        recs.append(((lo - LON0) * KX, -(la - LAT0) * KZ, m2 if m2 and m2 > 0 else hh, (use[i] if use else '') or ''))
    if ti % 20 == 0: print('tile', ti, len(recs))
print('extensions', ext_seen); print('records', len(recs))
if not recs: sys.exit('no plateau records')

# --- bld.bin の建物に高さを入れる ---
from shapely.geometry import Point, Polygon
from shapely.strtree import STRtree
pts = [Point(r[0], r[1]) for r in recs]; tree = STRtree(pts)
b = bytearray(open('walk/data/bld.bin', 'rb').read()); n, = struct.unpack_from('<I', b, 0); o = 4; hit = 0; uses = {}
USEK = {'住宅': 6, '共同住宅': 7, '店舗等併用住宅': 8, '店舗等併用共同住宅': 7, '業務施設': 8, '商業施設': 8, '宿泊施設': 8, '文教厚生施設': 4, '官公庁施設': 9, '工場': 11, '倉庫運輸関係施設': 11, '運輸倉庫施設': 11}
for bi in range(n):
    nv, h, mhh, k = struct.unpack_from('<HHHB', b, o)
    xy = [struct.unpack_from('<hh', b, o + 7 + 4 * j) for j in range(nv)]
    poly = Polygon([(x / 10, z / 10) for x, z in xy])
    if not poly.is_valid: poly = poly.buffer(0)
    best = None
    for i in tree.query(poly):
        if poly.contains(pts[i]):
            r = recs[i]
            if best is None or r[2] > best[2]: best = r
    if best and 1.5 < best[2] < 400:
        struct.pack_into('<H', b, o + 2, int(best[2] * 10)); hit += 1
        u = str(best[3]); uses[u] = uses.get(u, 0) + 1
        if k in (0, 13) and u in USEK: struct.pack_into('<B', b, o + 6, USEK[u])
    o += 7 + 4 * nv
open('walk/data/bld.bin', 'wb').write(b)
meta['plateau'] = {'matched': hit, 'total': n, 'source': '3D都市モデル（PLATEAU）前橋市 2023 LOD1'}
meta['attribution'] = meta['attribution'].split('／PLATEAU')[0] + '／建物の高さ：3D都市モデル（PLATEAU）国土交通省'
json.dump(meta, open('walk/data/meta.json', 'w'), ensure_ascii=False, indent=1)
print('matched', hit, 'of', n); print('uses', sorted(uses.items(), key=lambda x: -x[1])[:20])
