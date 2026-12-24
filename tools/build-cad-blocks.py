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

def vis_prims(doc, name, M):
    return prims(doc, name, M)

def find_circle(p):
    return [q for q in p if q[0] == 'C']

# ---------------- 可調斜撐桿（Push-Pull 1.0～1.7m）：螺桿端（眼孔為原點，沿 +x）、中管（x 0..900，置中）
pp = find('Push-Pull', None)
for b in pp.blocks:
    if not b.name.startswith('A$C'): continue
    p0 = prims(pp, b.name, Matrix44()); x0, x1, y0, y1 = ext(p0)
    cs = find_circle(p0)
    if cs and abs((x1 - x0) - 510) < 3:
        hx, hy = cs[0][1], cs[0][2]
        blocks['PPSCREW'] = prims(pp, b.name, mtx(1, 0, 0, 1, -hx, -hy))
    elif abs((x1 - x0) - 900) < 3:
        ax = [q for q in p0 if q[0] == 'L' and abs(q[2] - q[4]) < 0.01 and abs(q[3] - q[1]) > 800]
        yc = ax[0][2] if ax else (y0 + y1) / 2
        blocks['PPTUBE'] = prims(pp, b.name, mtx(1, 0, 0, 1, -x0, -yc))

# ---------------- 斜撐底座（Spindle Foot）：側視（底板底面中心為原點，y 向上）、俯視（中心，x 為耳板方向＝斜撐方向）
sf = find('Spindle_Foot', 'Spindle Foot')
for b in sf.blocks:
    if not b.name.startswith('*U'): continue
    p0 = prims(sf, b.name, Matrix44())
    if not p0: continue
    x0, x1, y0, y1 = ext(p0)
    if (y1 - y0) < 120 and 'SFS' not in blocks: blocks['SFS'] = prims(sf, b.name, mtx(1, 0, 0, 1, -(x0 + x1) / 2, -y0))
    elif (y1 - y0) > 150 and 'SFT' not in blocks: blocks['SFT'] = prims(sf, b.name, mtx(1, 0, 0, 1, -(x0 + x1) / 2, -(y0 + y1) / 2))

# ---------------- 蜂巢鋼緊結（Base Beam Clamp）側視：u 自蜂巢鋼外緣向外（插板插銷 u = −40），v 向上
bc = find('Base_Beam_Clamp', 'Base Beam Clamp')
blocks['CLAMPS'] = prims(bc, 'Base Beam Clamp', mtx(1, 0, 0, 1, -40, 0))

# ---------------- 施工平台托架（Platform Bracket for 200x161 Base Beam）側視：u 自舌板端（插銷 u = 30），v 置中於托架高
pf = find('Platform_Bracket', None)
for b in pf.blocks:
    if not b.name.startswith('A$C'): continue
    p0 = prims(pf, b.name, Matrix44())
    if not p0: continue
    x0, x1, y0, y1 = ext(p0)
    if abs((x1 - x0) - 800) < 5 and (y1 - y0) < 200:
        cs = sorted(find_circle(p0), key=lambda q: q[1])
        yc = cs[0][2] if cs else (y0 + y1) / 2
        blocks['PLATBK'] = prims(pf, b.name, mtx(1, 0, 0, 1, -x0, -yc))

# ---------------- L 型斜拉桿座（Triangle Plate）俯視：插銷孔為原點，u 沿蜂巢鋼軸（底板長端在 −u），v 向外（蜂巢鋼外緣 v = 40）
tp = find('Triangle_Plate', None)
for b in tp.blocks:
    if not b.name.startswith('*U'): continue
    vis = [q for q in b if not q.dxf.get('invisible', 0)]
    p0 = prims(tp, b.name, Matrix44())
    cs = find_circle(p0)
    if not cs: continue
    # 俯視：含斜板（斜線）＋插銷孔
    if any(q[0] == 'L' and abs(q[1] - q[3]) > 5 and abs(q[2] - q[4]) > 5 for q in p0):
        hx, hy = cs[0][1], cs[0][2]
        blocks['DIAG'] = prims(tp, b.name, mtx(0, 10, 10, 0, -10 * hy, -10 * hx))  # u = 10(y − hy)，v = 10(x − hx)
        break

# ---------------- 槽鋼 75×40（公司圖 GB-75…蜂巢鋼用）：正視（75 面，Ø21 孔距端 100、200）、俯視（40 面）、斷面 C
ch = find('', None) if False else None
for f in sorted(glob.glob(os.path.join(SRC, '*.dxf'))):
    d = ezdxf.readfile(f)
    t = ' '.join(e.plain_text() for e in d.modelspace().query('MTEXT'))
    if 'GB-75-B' in t and '蜂巢鋼用' in t: ch = d; break
if ch:
    ents = [e for e in ch.modelspace() if e.dxf.layer not in ('DIM',) and e.dxftype() in ('LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE')]
    tmp = ch.blocks.new('__CH_ALL')
    for e in ents: tmp.add_entity(e.copy())
    allp = prims(ch, '__CH_ALL', Matrix44())
    # 依區域分視圖：長 2000 之兩外框（高 75＝正視、高 40＝俯視），其餘為斷面
    rects = [q for q in allp if q[0] == 'L' and abs(abs(q[3] - q[1]) - 2000) < 1]
    ys = sorted(set(round(q[2], 1) for q in rects))
    xL = min(min(q[1], q[3]) for q in rects); xR = xL + 2000
    def region(y0, y1, xa=xL - 1, xb=xR + 1):
        out = []
        for q in allp:
            if q[0] == 'L': xs_, ys_ = (q[1], q[3]), (q[2], q[4])
            else: xs_, ys_ = (q[1] - q[3], q[1] + q[3]), (q[2] - q[3], q[2] + q[3])
            if min(xs_) >= xa and max(xs_) <= xb and min(ys_) >= y0 - 1 and max(ys_) <= y1 + 1: out.append(q)
        return out
    # 正視：高 75 之框
    groups = {}
    for y in ys:
        for y2 in ys:
            if abs((y2 - y) - 75) < 0.6: groups['F'] = (y, y2)
            if abs((y2 - y) - 40) < 0.6: groups['T'] = (y, y2)
    if 'F' in groups:
        y0, y1 = groups['F']; fp = region(y0, y1)
        Mf = mtx(1, 0, 0, 1, -xL, -(y0 + y1) / 2)
        blocks['CHF2000'] = [[q[0]] + [round(v, 2) for v in ([q[1] - xL, q[2] - (y0 + y1) / 2, q[3] - xL, q[4] - (y0 + y1) / 2] if q[0] == 'L' else [q[1] - xL, q[2] - (y0 + y1) / 2] + q[3:])] for q in fp]
    if 'T' in groups:
        y0, y1 = groups['T']; tpp = region(y0, y1)
        # 腹板線（距一側 5）：y = 0 為腹板背面
        web = [q for q in tpp if q[0] == 'L' and abs(abs(q[3] - q[1]) - 2000) < 1 and min(abs(q[2] - y0), abs(q[2] - y1)) > 1]
        flip = web and abs(web[0][2] - y1) < abs(web[0][2] - y0)
        blocks['CHT2000'] = [[q[0]] + [round(v, 2) for v in ([q[1] - xL, (y1 - q[2]) if flip else (q[2] - y0), q[3] - xL, (y1 - q[4]) if flip else (q[4] - y0)] if q[0] == 'L' else [q[1] - xL, (y1 - q[2]) if flip else (q[2] - y0)] + ([q[3]] + ([round((-q[5]) % 360, 2), round((-q[4]) % 360, 2)] if (flip and q[0] == 'A') else q[4:])))] for q in tpp]
    # 斷面：x 範圍在長向視圖左側、寬 40 高 75 者（腹板在 x 小側）
    secp = [q for q in allp if (q[1] if q[0] != 'L' else min(q[1], q[3])) < xL - 50]
    if secp:
        x0, x1, y0, y1 = ext(secp)
        # 取寬 40、高 75 之斷面（直立 C）
        cand = [q for q in secp]
        vl = [q for q in cand if q[0] == 'L' and abs(q[1] - q[3]) < 0.01 and abs(abs(q[4] - q[2]) - 75) < 0.6]
        if vl:
            v0 = sorted(vl, key=lambda q: q[1])[0]
            xa, ya, yb = v0[1], min(v0[2], v0[4]), max(v0[2], v0[4])
            sec = region(ya, yb, xa - 1, xa + 41)
            ax0 = xa; ym = (ya + yb) / 2
            blocks['CHE'] = [[q[0]] + [round(v, 2) for v in ([q[1] - ax0, q[2] - ym, q[3] - ax0, q[4] - ym] if q[0] == 'L' else [q[1] - ax0, q[2] - ym] + q[3:])] for q in sec]

# ---------------- 蜂巢鋼調整器（Base Beam Jack）：本體（端板貼蜂巢鋼斜撐端板 x = 0，161 面）＋螺桿（眼孔為原點，桿身朝 −x）
bj = find('Base_Beam_Jack', None)
for b in bj.blocks:
    if not b.name.startswith('A$C'): continue
    p0 = prims(bj, b.name, Matrix44())
    if not p0: continue
    x0, x1, y0, y1 = ext(p0)
    if abs((x1 - x0) - 230) < 2 and abs((y1 - y0) - 161) < 2: blocks['JACKB'] = prims(bj, b.name, mtx(1, 0, 0, 1, -x0, -(y0 + y1) / 2))
    elif abs((x1 - x0) - 300) < 2 and find_circle(p0) and 'JACKR' not in blocks:
        c = find_circle(p0)[0]; blocks['JACKR'] = prims(bj, b.name, mtx(1, 0, 0, 1, -c[1], -c[2]))

# ---------------- Top Beam Clip（公司組裝圖「蜂巢鋼與 topbeam_clip 固定」）
#   CLIPF：上頂樑斷面＋蜂巢鋼側視時之 clip（Top BeamClip2，置中於上頂樑）：原點＝上頂樑寬度中心、貼蜂巢鋼面，+y 朝上頂樑
#   CLIP2：蜂巢鋼端視＋上頂樑側視時之 clip（ForBaseBm，蜂巢鋼兩側各 1）：原點＝蜂巢鋼寬度中心、貼上頂樑面，+y 朝上頂樑
asm = None
for f in sorted(glob.glob(os.path.join(SRC, '*.dxf'))):
    if 'clip' not in os.path.basename(f).lower(): continue
    d = ezdxf.readfile(f)
    if 'BBSN' in d.blocks and 'TBsect' in d.blocks and 'Top BeamClipForBaseBm' in d.blocks: asm = d; break
if asm:
    ms = list(asm.modelspace().query('INSERT'))
    def visnames(n):
        return [q.dxf.name for q in asm.blocks.get(n) if q.dxftype() == 'INSERT' and not q.dxf.get('invisible', 0)]
    tbs = next(e for e in ms if e.dxf.name == 'TBsect'); bbs = next(e for e in ms if e.dxf.name == 'BBSN')
    k = 10.0  # 模型空間 cm、插入比例 0.1 → mm
    tx, ty = tbs.dxf.insert.x, tbs.dxf.insert.y
    cf = min((e for e in ms if e.dxf.name.startswith('*U') and 'Top BeamClip2' in visnames(e.dxf.name)), key=lambda e: abs(e.dxf.insert.x - tx))
    ox, oy = tx + 2.5, ty  # 上頂樑寬 50 之中心、斷面底（縫側）＝貼蜂巢鋼面
    blocks['CLIPF'] = prims(asm, cf.dxf.name, mtx(1, 0, 0, 1, (cf.dxf.insert.x - ox) * k, (cf.dxf.insert.y - oy) * k))
    side = [e for e in ms if e.dxf.name.startswith('*U') and 'Top BeamClipForBaseBm' in visnames(e.dxf.name)]
    bx, by = bbs.dxf.insert.x, ty  # 蜂巢鋼中心、上頂樑底面
    pair = []
    for e in side:
        sx = 1 if e.dxf.xscale > 0 else -1
        pair += prims(asm, e.dxf.name, mtx(sx, 0, 0, 1, (e.dxf.insert.x - bx) * k, (e.dxf.insert.y - by) * k))
    blocks['CLIP2'] = pair

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w') as fh:
    fh.write('/* 公司產品 CAD 圖塊（由 tools/build-cad-blocks.py 產生，勿手改；僅存於私有進階版） */\n')
    fh.write('self.__CAD_BLOCKS = ' + json.dumps(blocks, ensure_ascii=False, separators=(',', ':')) + ';\n')
print(len(blocks), 'blocks', sum(len(v) for v in blocks.values()), 'entities', os.path.getsize(OUT) // 1024, 'KB')
for k in ('BBF300', 'BBS300', 'BBE', 'TBF1200', 'TBS1200', 'TBE', 'NUTS', 'NUTF', 'SEAT90S', 'SEAT90P', 'RACP', 'RACF', 'PPSCREW', 'PPTUBE', 'SFS', 'SFT', 'CLAMPS', 'PLATBK', 'DIAG', 'CHF2000', 'CHT2000', 'CHE', 'JACKB', 'JACKR', 'CLIPF', 'CLIP2'):
    if k in blocks: print(k, [round(v, 1) for v in ext(blocks[k])], len(blocks[k]))
