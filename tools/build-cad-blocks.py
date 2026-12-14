#!/usr/bin/env python3
"""
由公司產品 CAD 圖塊（DXF）萃取 App 配置圖所需之視圖，攤平為 DXF R12 可用之基本圖元，輸出 assets/cad/blocks.js。
僅存於私有進階版（公司圖塊不得放入公開儲存庫）。

用法：python3 tools/build-cad-blocks.py <公司 DXF 資料夾>
  資料夾內需有 basebeam.dxf、topbeam*.dxf、WN-92P*.dxf（檔名含關鍵字即可）

各圖塊之局部座標（JS 端依此對應 App 圖面）：
  BBF<L>  蜂巢鋼正視（中央 50 縫之 161 面）：x 沿長度 0..L，y 寬度方向置中 ±80.5
  BBS<L>  蜂巢鋼側視（大孔之 200 面）：x 沿長度 0..L，y 深度方向置中 ±100
  BBE     蜂巢鋼端視（端板）：x 寬度方向置中，y 深度方向置中
  TBF<L>  上頂樑正視（50 面）：x 沿長度 0..L，y 置中 ±25
  TBS<L>  上頂樑側視（135 面，減重孔）：x 沿長度 0..L，y 0..135（y = 0 為貼蜂巢鋼之縫側）
  TBE     上頂樑斷面：x 0..50，y 0..135（y = 0 為縫側）
  NUTS    盤帽 WN-92P 側視：x 自貼合面向外，y 置中（螺桿軸 y = 0）
  NUTF    盤帽 WN-92P 正視：中心 (0, 0)
  SEAT90S 90° 蜂巢鋼斜撐座（Spindle Connector 90）側視：u 自蜂巢鋼外緣沿斜撐方向（扁方管 u < 0），v 置中
  SEAT90P 同上俯視（二片鐵）
  RACP    矩形連接器（Right Angle Connector）俯視 200×200，中心 (0, 0)
  RACF    矩形連接器正視（貼蜂巢鋼端板之面）：x 寬 161、y 深 200，中心 (0, 0)
"""
import sys, os, glob, json, math, logging
logging.disable(logging.WARNING)
import ezdxf
from ezdxf.disassemble import recursive_decompose
from ezdxf.math import Matrix44

SRC = sys.argv[1] if len(sys.argv) > 1 else '.'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'cad', 'blocks.js')

def find(key, need=None):
    """檔名含 key 且（若指定）含圖塊 need 之 DXF"""
    for f in sorted(glob.glob(os.path.join(SRC, '*.dxf'))):
        if key.lower() not in os.path.basename(f).lower(): continue
        d = ezdxf.readfile(f)
        if need is None or need in d.blocks: return d
    sys.exit('找不到 ' + key)

R = lambda v: round(v, 2)

def prims(doc, name, M):
    """圖塊 → 基本圖元（已套用 M）：['L',x1,y1,x2,y2] ['C',x,y,r] ['A',x,y,r,a0,a1] ['T',x,y,h,rot,text]"""
    out = []
    bk = doc.blocks.get(name)
    for e in recursive_decompose([q for q in bk if not q.dxf.get('invisible', 0)]):  # 動態圖塊：略過不可見之視圖
        t = e.dxftype()
        try:
            if t in ('DIMENSION', 'HATCH', 'POINT', 'ATTDEF', 'LEADER', 'MULTILEADER', 'SOLID', '3DFACE', 'WIPEOUT', 'IMAGE', 'XLINE', 'RAY'):
                continue
            e = e.copy(); e.transform(M)
            t = e.dxftype()
            if t == 'LINE':
                a, b = e.dxf.start, e.dxf.end
                if a.distance(b) > 1e-3: out.append(['L', R(a.x), R(a.y), R(b.x), R(b.y)])
            elif t == 'CIRCLE':
                c = e.ocs().to_wcs(e.dxf.center)
                out.append(['C', R(c.x), R(c.y), R(e.dxf.radius)])
            elif t == 'ARC':
                c = e.ocs().to_wcs(e.dxf.center)
                a0, a1 = e.dxf.start_angle % 360, e.dxf.end_angle % 360
                if e.dxf.extrusion.z < 0: a0, a1 = (180 - a1) % 360, (180 - a0) % 360  # 鏡射後之弧（OCS −Z）：轉為 WCS 正向
                out.append(['A', R(c.x), R(c.y), R(e.dxf.radius), R(a0), R(a1)])
            elif t in ('LWPOLYLINE', 'POLYLINE'):
                for v in e.virtual_entities():
                    if v.dxftype() == 'LINE':
                        a, b = v.dxf.start, v.dxf.end
                        if a.distance(b) > 1e-3: out.append(['L', R(a.x), R(a.y), R(b.x), R(b.y)])
                    elif v.dxftype() == 'ARC':
                        c = v.ocs().to_wcs(v.dxf.center); a0, a1 = v.dxf.start_angle % 360, v.dxf.end_angle % 360
                        if v.dxf.extrusion.z < 0: a0, a1 = (180 - a1) % 360, (180 - a0) % 360
                        out.append(['A', R(c.x), R(c.y), R(v.dxf.radius), R(a0), R(a1)])
            elif t in ('ELLIPSE', 'SPLINE'):
                pts = list(e.flattening(0.2))
                for a, b in zip(pts, pts[1:]): out.append(['L', R(a.x), R(a.y), R(b.x), R(b.y)])
            elif t in ('TEXT', 'MTEXT'):
                txt = e.plain_text() if t == 'MTEXT' else e.dxf.text
                txt = ' '.join(str(txt).split())
                if not txt: continue
                h = e.dxf.char_height if t == 'MTEXT' else e.dxf.height
                ins = e.ocs().to_wcs(e.dxf.insert) if t == 'TEXT' else e.dxf.insert
                rot = e.dxf.get('rotation', 0) if t == 'TEXT' else math.degrees(math.atan2(e.dxf.text_direction.y, e.dxf.text_direction.x)) if e.dxf.hasattr('text_direction') else e.dxf.get('rotation', 0)
                out.append(['T', R(ins.x), R(ins.y), R(h), R(rot), txt])
        except Exception:
            continue
    return out

def arcpts(x, y, r, a0, a1):
    """弧之端點與經過之象限點"""
    a1 = a1 if a1 > a0 else a1 + 360
    angs = [a0, a1] + [k * 90 for k in range(0, 9) if a0 < k * 90 < a1]
    return [(x + r * math.cos(math.radians(t)), y + r * math.sin(math.radians(t))) for t in angs]

def ext(p):
    xs, ys = [], []
    for q in p:
        if q[0] == 'L': xs += [q[1], q[3]]; ys += [q[2], q[4]]
        elif q[0] == 'C': xs += [q[1] - q[3], q[1] + q[3]]; ys += [q[2] - q[3], q[2] + q[3]]
        elif q[0] == 'A':
            for (u, v) in arcpts(*q[1:6]): xs.append(u); ys.append(v)
    return min(xs), max(xs), min(ys), max(ys)

def trim(p, S, L, E=250):
    """由長 S 之圖塊產生長 L（< S）：保留 [0, L−E]，[S−E, S] 平移 L−S，中段刪除（孔距 100／150 之倍數時圖樣連續）"""
    a, b, sh, out = L - E, S - E, L - S, []
    def cut(x1, y1, x2, y2):
        segs = []
        lo, hi = min(x1, x2), max(x1, x2)
        f = lambda x: (y1 + (y2 - y1) * (x - x1) / (x2 - x1)) if abs(x2 - x1) > 1e-9 else y1
        if hi <= a + 1e-6: return [[x1, y1, x2, y2]]
        if lo >= b - 1e-6: return [[x1 + sh, y1, x2 + sh, y2]]
        if lo < a: segs.append([lo, f(lo), a, f(a)])
        if hi > b: segs.append([b + sh, f(b), hi + sh, f(hi)])
        return segs
    for q in p:
        if q[0] == 'L':
            for s in cut(q[1], q[2], q[3], q[4]): out.append(['L'] + [R(v) for v in s])
        elif q[0] in ('C', 'A', 'T'):
            x = q[1]
            if x <= a: out.append(q)
            elif x >= b: out.append([q[0], R(x + sh)] + q[2:])
    return out

def mtx(a, b, c, d, e, f):
    """x' = a·x + c·y + e，y' = b·x + d·y + f"""
    return Matrix44([a, b, 0, 0, c, d, 0, 0, 0, 0, 1, 0, e, f, 0, 1])

blocks = {}
# ---------------- 蜂巢鋼
bb = find('basebeam', 'BBSN')
LENS = [150, 300, 450, 600, 900, 1200, 1500, 1800, 2100, 2400, 2700, 3000]
for L in LENS:
    k = L // 100
    if L == 150: f, s = 'BB15P', 'BB15E'
    elif L == 450: f, s = 'BB45P', 'bb0.45m'
    else: f, s = f'B{k}(P)', f'B{k}'
    for nm, tag, half in ((f, 'BBF', 80.5), (s, 'BBS', 100)):
        p0 = prims(bb, nm, Matrix44())
        x0, x1, y0, y1 = ext(p0)
        if (y1 - y0) > (x1 - x0):   # 直立：x 寬度、y 長度 → 轉為 x 長度
            M = mtx(0, 1, 1, 0, -y0, -(x0 + x1) / 2)  # x' = y − y0，y' = x − xc
        else:
            M = mtx(1, 0, 0, 1, -x0, -(y0 + y1) / 2)
        blocks[f'{tag}{L}'] = prims(bb, nm, M)
p0 = prims(bb, 'BBSN', Matrix44()); x0, x1, y0, y1 = ext(p0)
blocks['BBE'] = prims(bb, 'BBSN', mtx(1, 0, 0, 1, -(x0 + x1) / 2, -(y0 + y1) / 2))

# ---------------- 上頂樑
tb = find('topbeam', 'TBsect')
src = {}
for b in tb.blocks:
    n = b.name
    if n.startswith('Tp_'):
        p = prims(tb, n, Matrix44()); x0, x1, y0, y1 = ext(p)
        kind = 'TBF' if n.endswith('PL') else 'TBS'
        src[(kind, round(x1 - x0))] = (n, x0, y0, y1)
for kind in ('TBF', 'TBS'):
    have = sorted(Lx for (k, Lx) in src if k == kind)
    for L in range(1200, 4801, 300):
        S = min([h for h in have if h >= L] or [max(have)])
        n, x0, y0, y1 = src[(kind, S)]
        M = mtx(1, 0, 0, 1, -x0, -(y0 + y1) / 2 if kind == 'TBF' else -y0)
        p = prims(tb, n, M)
        blocks[f'{kind}{L}'] = p if S == L else trim(p, S, L)
p0 = prims(tb, 'TBsect', Matrix44()); x0, x1, y0, y1 = ext(p0)
blocks['TBE'] = prims(tb, 'TBsect', mtx(1, 0, 0, 1, -x0, -y0))

# ---------------- 盤帽 WN-92P（側視、正視）
wn = find('WN-92P')
cand = [b.name for b in wn.blocks if b.name.startswith('A$C')]
side = face = None
for n in cand:
    p = prims(wn, n, Matrix44())
    if not p: continue
    x0, x1, y0, y1 = ext(p)
    if abs((x1 - x0) - 90) < 2 and abs((y1 - y0) - 118) < 2 and not any(q[0] == 'T' for q in p) and side is None: side = (n, x0, y0, y1)
    if abs((x1 - x0) - 124) < 2 and abs((y1 - y0) - 124) < 2 and face is None: face = (n, x0, x1, y0, y1)
if side:
    n, x0, y0, y1 = side
    blocks['NUTS'] = prims(wn, n, mtx(1, 0, 0, 1, -x0, -(y0 + y1) / 2))
if face:
    n, x0, x1, y0, y1 = face
    blocks['NUTF'] = prims(wn, n, mtx(1, 0, 0, 1, -(x0 + x1) / 2, -(y0 + y1) / 2))

# ---------------- 90° 蜂巢鋼斜撐座（Spindle Connector 90）側視：u 自蜂巢鋼外緣（端板貼合面）沿斜撐方向，扁方管在 u < 0（插入蜂巢鋼縫），v 置中
sc = find('Spindle_Connector', 'Spindle Connector')
side = next((b.name for b in sc.blocks if b.name.startswith('A$C') and abs(ext(prims(sc, b.name, Matrix44()))[1] - ext(prims(sc, b.name, Matrix44()))[0] - 175) < 2), None)
if side:
    # 該視圖於 Spindle Connector 內插入點 (−25, −50)；端板貼蜂巢鋼面於 x = 70 → u = 95 − x，v = y − 50
    blocks['SEAT90S'] = prims(sc, side, mtx(-1, 0, 0, 1, 95, -50))
# 俯視（二片鐵內淨距 50 可見）：Spindle Connector 本身線條，端板貼蜂巢鋼面於 x = 70 → u = 70 − x
blocks['SEAT90P'] = prims(sc, 'Spindle Connector', mtx(-1, 0, 0, 1, 70, 0))

# ---------------- 矩形連接器（Right Angle Connector）：俯視 200×200、正視（貼蜂巢鋼端板之面）161×200
rac = find('Right_Angle', None)
for b in rac.blocks:
    if not b.name.startswith('*U'): continue
    vis = [q for q in b if not q.dxf.get('invisible', 0)]
    if vis and all(q.dxftype() != 'INSERT' for q in vis):  # 俯視：本身線條（cm）
        p0 = prims(rac, b.name, Matrix44()); x0, x1, y0, y1 = ext(p0)
        blocks['RACP'] = prims(rac, b.name, mtx(10, 0, 0, 10, -(x0 + x1) / 2 * 10, -(y0 + y1) / 2 * 10))
        break
for b in rac.blocks:
    if not b.name.startswith('A$C'): continue
    p0 = prims(rac, b.name, Matrix44())
    if not p0: continue
    x0, x1, y0, y1 = ext(p0)
    if abs((x1 - x0) - 161) < 2 and abs((y1 - y0) - 200) < 2:  # 正視（x 寬 161、y 深 200）
        blocks['RACF'] = prims(rac, b.name, mtx(1, 0, 0, 1, -(x0 + x1) / 2, -(y0 + y1) / 2))

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w') as fh:
    fh.write('/* 公司產品 CAD 圖塊（由 tools/build-cad-blocks.py 產生，勿手改；僅存於私有進階版） */\n')
    fh.write('self.__CAD_BLOCKS = ' + json.dumps(blocks, ensure_ascii=False, separators=(',', ':')) + ';\n')
print(len(blocks), 'blocks', sum(len(v) for v in blocks.values()), 'entities', os.path.getsize(OUT) // 1024, 'KB')
for k in ('BBF300', 'BBS300', 'BBE', 'TBF1200', 'TBS1200', 'TBE', 'NUTS', 'NUTF', 'SEAT90S', 'SEAT90P', 'RACP', 'RACF'):
    if k in blocks: print(k, [round(v, 1) for v in ext(blocks[k])], len(blocks[k]))
