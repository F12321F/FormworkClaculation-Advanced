#!/usr/bin/env python3
"""
由公司 3D 圖塊 Angle_Bracket.dxf（L 型柱模斜拉桿座，網格／線框模型）投影俯視圖，寫入 assets/cad/blocks.js 之 DIAG 圖塊。
僅存於私有進階版（公司圖塊不得放入公開儲存庫）。

用法：python3 tools/build-angle-bracket.py <Angle_Bracket.dxf>
（tools/build-cad-blocks.py 重跑後會把 DIAG 寫回舊 Triangle Plate，需再跑本工具）

模型座標（mm）：x 沿蜂巢鋼軸（方管寬 60：x 80.5～140.5）、y 為高度（全高 125）、z 自插銷向外（方管長 80：z 0～80）。
插銷軸沿 y，位於 x = 110.5、z = 40。
DIAG 局部座標（與 App 俯視圖相同）：u = x − 110.5、v = z − 40（插銷為原點；方管 u ±30、v −40～40；底板 u −110.5～30、v 40～46）。
俯視圖取網格之稜線（相鄰面法向夾角 > 20° 或邊界邊；圓角細分線略去），髮夾不繪，投影至 u-v 平面，去除零長及重複線段，密集平行線（間距 < 1.2 mm）只留外緣。
"""
import sys, os, json, math, logging
logging.disable(logging.WARNING)
import ezdxf
from ezdxf.render import MeshBuilder

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'cad', 'blocks.js')
X0, Z0 = 110.5, 40.0

doc = ezdxf.readfile(SRC)
edges = []  # 3D 線段

def norm(a, b, c):
    u = [b[i] - a[i] for i in range(3)]; v = [c[i] - a[i] for i in range(3)]
    n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    L = math.sqrt(sum(q * q for q in n)) or 1
    return [q / L for q in n]

def mesh_edges(m):
    key = lambda p: tuple(round(q, 3) for q in p)
    E = {}
    for f in m.faces:
        if len(f) < 3: continue
        pts = [m.vertices[i] for i in f]
        n = norm(pts[0], pts[1], pts[2])
        for i in range(len(pts)):
            a, b = key(pts[i]), key(pts[(i + 1) % len(pts)])
            if a == b: continue
            k = (a, b) if a < b else (b, a)
            E.setdefault(k, []).append(n)
    for (a, b), ns in E.items():
        if len(ns) == 1 or any(abs(sum(ns[0][j] * q[j] for j in range(3))) < 0.94 for q in ns[1:]):
            edges.append((a, b))

def walk(ents):
    for e in ents:
        t = e.dxftype()
        if t == 'INSERT':
            if e.dxf.name == '髮夾': continue  # 髮夾（細線網格）俯視不繪
            walk(list(e.virtual_entities())); continue
        if t == 'LINE': edges.append((tuple(e.dxf.start), tuple(e.dxf.end)))
        elif t == 'POLYLINE' and (e.is_poly_face_mesh or e.is_polygon_mesh): mesh_edges(MeshBuilder.from_polyface(e))
        elif t == 'POLYLINE':
            pts = [tuple(v.dxf.location) for v in e.vertices]
            if e.is_closed and pts: pts.append(pts[0])
            edges.extend(zip(pts, pts[1:]))
        elif t in ('CIRCLE', 'ARC'):
            for p in zip(list(e.flattening(0.05))[:-1], list(e.flattening(0.05))[1:]): edges.append((tuple(p[0]), tuple(p[1])))

walk(list(doc.modelspace()))
R = lambda v: round(v, 2)
seen, prims = set(), []
for a, b in edges:
    p = (R(a[0] - X0), R(a[2] - Z0)); q = (R(b[0] - X0), R(b[2] - Z0))
    if math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05: continue
    k = (p, q) if p < q else (q, p)
    if k in seen: continue
    seen.add(k)
    prims.append(['L', k[0][0], k[0][1], k[1][0], k[1][1]])

# 圓角／圓孔細分之密集平行線（同端點範圍、間距 < 1.2 mm）合併，只留每簇最外兩條
def thin(prims):
    keep, groups = [], {}
    for p in prims:
        x1, y1, x2, y2 = p[1:]
        if abs(y1 - y2) < 0.01: groups.setdefault(('h', round(min(x1, x2)), round(max(x1, x2))), []).append((y1, p))
        elif abs(x1 - x2) < 0.01: groups.setdefault(('v', round(min(y1, y2)), round(max(y1, y2))), []).append((x1, p))
        else: keep.append(p)
    for g in groups.values():
        g.sort(key=lambda t: t[0])
        cl = [[g[0]]]
        for t in g[1:]:
            (cl[-1].append(t) if t[0] - cl[-1][-1][0] < 1.2 else cl.append([t]))
        for c in cl:
            keep.append(c[0][1])
            if len(c) > 1: keep.append(c[-1][1])
    return keep
prims = thin(prims)

with open(OUT, encoding='utf-8') as f: src = f.read()
head, body = src.split('self.__CAD_BLOCKS = ', 1)
data = json.loads(body.rstrip().rstrip(';'))
data['DIAG'] = prims
with open(OUT, 'w', encoding='utf-8') as f:
    f.write(head + 'self.__CAD_BLOCKS = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')
us = [q for p in prims for q in (p[1], p[3])]; vs = [q for p in prims for q in (p[2], p[4])]
print('DIAG lines', len(prims), 'u', min(us), max(us), 'v', min(vs), max(vs))
