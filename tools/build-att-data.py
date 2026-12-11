#!/usr/bin/env python3
"""產生 assets/book/att-data.js：計算書附件與斷面圖之 base64（匯出 Excel 時嵌入圖片用；以 file:// 開啟時瀏覽器不允許讀取圖片內容）"""
import base64, json, os, glob
D = os.path.join(os.path.dirname(__file__), '..', 'assets', 'book')
out = {}
for f in sorted(glob.glob(os.path.join(D, '*.jpg')) + glob.glob(os.path.join(D, '*.png'))):
    ext = 'jpeg' if f.endswith('.jpg') else 'png'
    out['assets/book/' + os.path.basename(f)] = 'data:image/%s;base64,' % ext + base64.b64encode(open(f, 'rb').read()).decode()
with open(os.path.join(D, 'att-data.js'), 'w') as fh:
    fh.write('/* 由 tools/build-att-data.py 產生，勿手改 */\nself.__ATT_DATA = ' + json.dumps(out) + ';\n')
print(len(out), 'images')
