# 2Dツアー用：ゆかりの地をつなぐ徒歩ルート（歩道側）を前もって計算する
import json, math, heapq
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree
meta = json.load(open('walk/data/meta.json')); osm = json.load(open('walk/data/osm.json')); sp = json.load(open('walk/spots.json'))
LAT0, LON0, KX, KZ = meta['lat0'], meta['lon0'], meta['kx'], meta['kz']
xy = lambda la, lo: ((lo - LON0) * KX, -(la - LAT0) * KZ)
ll = lambda x, z: (round(LAT0 - z / KZ, 6), round(LON0 + x / KX, 6))
WID = {'trunk': 12, 'primary': 11, 'secondary': 9.5, 'tertiary': 8, 'primary_link': 7, 'secondary_link': 6, 'tertiary_link': 6, 'residential': 5, 'unclassified': 5, 'living_street': 4, 'service': 3.6, 'pedestrian': 5}
# 道のネットワーク
nodes, NP, adj = {}, [], []
def nid(x, z):
    k = (round(x * 2), round(z * 2))
    if k not in nodes: nodes[k] = len(NP); NP.append((x, z)); adj.append([])
    return nodes[k]
segs = []
for r in osm['roads']:
    if r['k'] in ('motorway', 'motorway_link', 'trunk_link'): continue
    w = WID.get(r['k'], 4); prev = -1
    # 大通りは少しだけ遠回りしても静かな道を選ぶ
    cost = {'trunk': 1.35, 'primary': 1.25, 'secondary': 1.15}.get(r['k'], 1.0)
    for x, z in r['p']:
        i = nid(x, z)
        if prev >= 0 and prev != i:
            d = math.dist(NP[i], NP[prev]); adj[i].append((prev, d * cost, w)); adj[prev].append((i, d * cost, w))
        prev = i
    if r['k'] in WID:
        for a, b in zip(r['p'], r['p'][1:]): segs.append((LineString([a, b]), WID[r['k']]))
# いちばん大きいまとまり
comp = [-1] * len(NP); best, bestn = -1, 0
for i in range(len(NP)):
    if comp[i] >= 0 or not adj[i]: continue
    st = [i]; comp[i] = i; n = 0
    while st:
        u = st.pop(); n += 1
        for v, _, _ in adj[u]:
            if comp[v] < 0: comp[v] = i; st.append(v)
    if n > bestn: best, bestn = i, n
main = [i for i in range(len(NP)) if comp[i] == best]
tree_n = STRtree([Point(NP[i]) for i in main])
def near(x, z): return main[tree_n.nearest(Point(x, z))]
tree_s = STRtree([s for s, _ in segs])
def on_road(x, z, m=-0.2):
    p = Point(x, z)
    for i in tree_s.query(p.buffer(8)):
        s, w = segs[i]
        if s.distance(p) < w / 2 + m: return True
    return False
def dijkstra(s, t):
    dist = {s: 0}; prev = {}; pw = {}; pq = [(0, s)]
    tx, tz = NP[t]
    while pq:
        d, u = heapq.heappop(pq)
        if u == t: break
        if d > dist.get(u, 1e18) + 1e-9: continue
        for v, w, rw in adj[u]:
            nd = dist[u] + w
            if nd < dist.get(v, 1e18): dist[v] = nd; prev[v] = u; pw[v] = rw; heapq.heappush(pq, (nd, v))
    path, ws = [t], []
    while path[-1] != s: ws.append(pw[path[-1]]); path.append(prev[path[-1]])
    path.reverse(); ws.reverse(); return [NP[i] for i in path], ws
off = lambda w: w / 2 + 1.1 if w >= 7.4 else max(0.9, w / 2 - 0.6)
def walkside(p, ws):
    if len(p) < 2: return p
    seg = []; last = 1
    for k in range(len(p) - 1):
        dx, dz = p[k + 1][0] - p[k][0], p[k + 1][1] - p[k][1]; L = math.hypot(dx, dz) or 1; dx /= L; dz /= L; w = ws[k]; o = off(w); sd = last
        if w >= 7.4:
            mx, mz = (p[k][0] + p[k + 1][0]) / 2, (p[k][1] + p[k + 1][1]) / 2
            r_ = on_road(mx - dz * o, mz + dx * o); l_ = on_road(mx + dz * o, mz - dx * o)
            sd = -1 if r_ and not l_ else 1 if l_ and not r_ else last
        last = sd; seg.append((dx, dz, -dz * o * sd, dx * o * sd, o))
    out = [(p[0][0] + seg[0][2], p[0][1] + seg[0][3])]
    for k in range(1, len(p) - 1):
        a, b = seg[k - 1], seg[k]; P1 = (p[k][0] + a[2], p[k][1] + a[3]); P2 = (p[k][0] + b[2], p[k][1] + b[3])
        cr = a[0] * b[1] - a[1] * b[0]
        if abs(cr) < 0.25: out.append(P1 if abs(cr) < 0.05 else ((P1[0] + P2[0]) / 2, (P1[1] + P2[1]) / 2)); continue
        t = ((P2[0] - P1[0]) * b[1] - (P2[1] - P1[1]) * b[0]) / cr; X = (P1[0] + a[0] * t, P1[1] + a[1] * t)
        out += [X] if math.dist(X, p[k]) < max(a[4], b[4]) * 2.2 else [P1, P2]
    L = seg[-1]; out.append((p[-1][0] + L[2], p[-1][1] + L[3])); return out
pts = [('start', sp['start']['lat'], sp['start']['lon'])] + [(s['id'], s['lat'], s['lon']) for s in sp['spots']]
legs = []; total = 0
for (a, la1, lo1), (b, la2, lo2) in zip(pts, pts[1:]):
    x1, z1 = xy(la1, lo1); x2, z2 = xy(la2, lo2)
    path, ws = dijkstra(near(x1, z1), near(x2, z2))
    line = [(x1, z1)] + walkside(path, ws) + [(x2, z2)]
    simp = LineString(line).simplify(1.0)
    m = LineString(line).length; total += m
    legs.append({'from': a, 'to': b, 'm': round(m), 'min': max(1, round(m / 75)), 'pts': [ll(x, z) for x, z in simp.coords]})
    print(a, '->', b, round(m), 'm')
json.dump({'start': sp['start'], 'spots': sp['spots'], 'far': sp['far'], 'legs': legs, 'total_m': round(total)}, open('tour/tour.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('total', round(total), 'm')
