#!/usr/bin/env python3
"""
由公司圖框 DXF（「圖框-20261229.dxf」，A3 橫式 420×297）萃取圖框圖元，輸出 assets/cad/frame.js（self.__CAD_FRAME）。
僅存於私有進階版（公司圖框不得放入公開儲存庫）。

用法：python3 tools/build-frame.py <圖框 DXF>

輸出（圖框座標 mm，原點為左下角，y 向上）：
  w, h            420, 297
  lines           [[x1, y1, x2, y2], ...]
  texts           [[x, y, h, rot, text, ha, va, font, wf], ...]   ha：0 左 1 中 2 右；va：0 基線 1 下 2 中 3 上；font：kai／arial／times
  solids          [[x1, y1, x2, y2, x3, y3], ...]                  公司 logo（實心 HATCH 三角化，DXF R12 以 SOLID 輸出）
  fields          { 欄位: [x, y, h, ha, va] }                       標題欄屬性：工程名稱、客戶、圖名、繪圖、校核、日期、單位、圖號、版次、比例
  draw            [x0, y0, x1, y1]                                  可放圖面之範圍（內框扣標題欄）

動態圖塊取目前可見之狀態（中文注意事項）；「圓盤系統支撐架」產品重點與模板無關，不納入。
"""
import sys, os, json, math, logging
logging.disable(logging.WARNING)
import ezdxf
from ezdxf.disassemble import recursive_decompose
from ezdxf.math.triangulation import mapbox_earcut_2d
from ezdxf.math import Vec2

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'cad', 'frame.js')
R = lambda v: round(v, 2)
doc = ezdxf.readfile(SRC)
ins = [e for e in doc.modelspace() if e.dxftype() == 'INSERT'][0]
blk = doc.blocks[ins.dxf.name]

FONT = {'Frame-C': 'kai', 'Frame': 'times', 'ARIAL': 'arial'}
TAGS = {'工程名稱': '工程名稱', '客戶': '客戶', '圖名': '圖名', '繪圖': '繪圖', '校核': '校核', '日期': '日期', '單位': '單位', 'SUCOOT-001A': '圖號', '版次': '版次'}
lines, texts, solids, fields = [], [], [], {}

def place(e):
    ha, va = e.dxf.get('halign', 0), e.dxf.get('valign', 0)
    p = e.dxf.align_point if (ha or va) and e.dxf.hasattr('align_point') else e.dxf.insert
    return R(p.x), R(p.y), min(ha, 2), va

def walk(entities, M=None, sub=None):
    for e in entities:
        if e.dxf.get('invisible', 0): continue
        t = e.dxftype()
        if t == 'INSERT':
            walk(list(e.virtual_entities()), None, e.dxf.name)
            continue
        if t == 'LINE':
            a, b = e.dxf.start, e.dxf.end
            if sub == 'A$C35E12E77' and abs(a.x - b.x) < 1e-6 and a.x > 100: continue  # 產品重點分隔線
            lines.append([R(a.x), R(a.y), R(b.x), R(b.y)])
        elif t == 'TEXT':
            x, y, ha, va = place(e)
            if sub == 'A$C35E12E77' and x > 105: continue
            s = e.dxf.text
            if s.strip() == 'N/A': fields['比例'] = [x, y, R(e.dxf.height), ha, va]; continue
            texts.append([x, y, R(e.dxf.height), R(e.dxf.get('rotation', 0)), s, ha, va, FONT.get(e.dxf.get('style'), 'kai'), R(e.dxf.get('width', 1))])
        elif t == 'ATTDEF':
            x, y, ha, va = place(e)
            tag = TAGS.get(e.dxf.tag)
            if tag: fields[tag] = [x, y, R(e.dxf.height), ha, va]
        elif t == 'HATCH':
            polys = []
            from ezdxf import path as zpath
            for p in zpath.from_hatch(e):
                pts = [Vec2(v) for v in p.flattening(0.02)]
                if len(pts) > 2: polys.append(pts)
            area = lambda q: abs(sum(q[i].x * q[i - 1].y - q[i - 1].x * q[i].y for i in range(len(q)))) / 2
            polys.sort(key=area, reverse=True)
            if not polys: continue
            ext, holes = polys[0], polys[1:]
            for tri in mapbox_earcut_2d(ext, holes):
                solids.append([R(tri[0].x), R(tri[0].y), R(tri[1].x), R(tri[1].y), R(tri[2].x), R(tri[2].y)])

walk(list(blk))
need = ['工程名稱', '客戶', '圖名', '繪圖', '校核', '日期', '單位', '圖號', '版次', '比例']
miss = [k for k in need if k not in fields]
if miss: sys.exit('缺少欄位：' + '、'.join(miss))
# 可放圖面範圍：內框（5..415 × 5..292）扣除底部標題欄（上緣 y≈31）
tb = max(l[1] for l in lines if abs(l[1] - l[3]) < 1e-6 and l[1] < 60 and abs(l[0] - l[2]) > 100)
out = {'w': 420, 'h': 297, 'lines': lines, 'texts': texts, 'solids': solids, 'fields': fields, 'draw': [5, R(tb), 415, 292]}
with open(OUT, 'w', encoding='utf-8') as f:
    f.write('/* 公司圖框（A3 橫式 420×297，由 tools/build-frame.py 產生；私有，不得放入公開儲存庫） */\n')
    f.write('self.__CAD_FRAME = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n')
print('lines', len(lines), 'texts', len(texts), 'solids', len(solids), 'fields', sorted(fields), 'draw', out['draw'], 'bytes', os.path.getsize(OUT))
