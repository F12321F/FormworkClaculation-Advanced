/**
 * CAD 輸出（DXF R12，單位 mm，1:1）
 * 由 App 畫面上的立面、斷面、平面圖（SVG，座標即 mm）轉為 DXF，依構件類別分圖層。
 * 蜂巢鋼、上頂樑、盤帽 WN-92P 以公司產品 CAD 圖塊（assets/cad/blocks.js，僅存於私有進階版）插入（BLOCK／INSERT），
 * 依圖面所見之正視、側視、端視取對應視圖，長度依實際分段；其餘構件依公司圖塊實測尺寸繪製。
 * 中文以 \U+XXXX 表示，AutoCAD 可正確顯示（字型 STYLE「CHT」）。
 */
(function (root) {
  'use strict';

  // SVG class → 圖層（ASCII 名稱，AutoCAD 相容）與顏色（ACI）、線型
  const LAYERS = [
    ['FW-PLY', 30, 'CONTINUOUS', '合板', ['ply', 'plyt']],
    ['FW-TOPBEAM', 4, 'CONTINUOUS', '次墊條／上頂樑', ['sec', 'tbs', 'tbring', 'tbhole', 'tbslot']],
    ['FW-BASEBEAM', 5, 'CONTINUOUS', '主墊條／蜂巢鋼', ['pri', 'priend', 'splice', 'bbslot', 'bbplate', 'bbring', 'bbhole', 'bbpin', 'bbstiff']],
    ['FW-BASEBEAM-H', 5, 'DASHED', '主墊條／蜂巢鋼（另一層，虛線）', []],
    ['FW-BBFOOT', 42, 'CONTINUOUS', '蜂巢鋼底端墊高（楔木／下調整座）', ['bbfoot']],
    ['FW-TIE', 1, 'CONTINUOUS', '螺桿', ['tie', 'rod']],
    ['FW-NUT', 1, 'CONTINUOUS', '盤帽', ['nut']],
    ['FW-SLEEVE', 8, 'CONTINUOUS', 'PVC 套管', ['sleeve']],
    ['FW-CHANNEL', 3, 'CONTINUOUS', '槽鋼', ['chan', 'filler']],
    ['FW-PIPE', 3, 'CONTINUOUS', '鋼管／緊結', ['pipe', 'pipesec', 'clamp', 'diag']],
    ['FW-BRACE', 6, 'CONTINUOUS', '斜撐', ['brace', 'braceseat', 'bracebase', 'bracet', 'braceadj', 'bracebb', 'braceaxis', 'bracetube', 'bracethread', 'seat90', 'seat90pin', 'seat90hole']],
    ['FW-PLATFORM', 2, 'CONTINUOUS', '施工平台', ['plat', 'platb', 'platboard', 'platseat', 'coupler']],
    ['FW-CORNER', 6, 'CONTINUOUS', '矩形連接器／斜拉桿座', ['conn', 'corner', 'cornerrod', 'seat', 'diagseat']],
    ['FW-CLIP', 4, 'CONTINUOUS', 'Top Beam Clip（上頂樑夾具）', ['tbclip']],
    ['FW-CONCRETE', 8, 'CONTINUOUS', '混凝土／既有結構', ['concrete', 'hatch', 'hatchline', 'exist']],
    ['FW-GROUND', 8, 'CONTINUOUS', '地面線', ['ground']],
    ['FW-JOINT', 9, 'DASHED', '接縫線', ['secjoint', 'pjoint', 'unitline', 'timber']],
    ['FW-WELD', 1, 'CONTINUOUS', '焊接', ['weld']],
    ['FW-DIM', 7, 'CONTINUOUS', '尺寸', ['dim', 'ext', 'dimt']],
    ['FW-NOTE', 7, 'CONTINUOUS', '標註', ['leader', 'leaderdot', 'lbl', 'lbl2', 'title']],
    ['FW-FRAME', 7, 'CONTINUOUS', '圖框', ['tframe']],
    ['FW-MISC', 7, 'CONTINUOUS', '其他', []],
  ];
  const byClass = {};
  LAYERS.forEach((l) => l[4].forEach((c) => { byClass[c] = l[0]; }));
  const layerOf = (el) => {
    const cls = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
    for (const c of cls) if (byClass[c]) return byClass[c];
    return 'FW-MISC';
  };

  // 中文等非 ASCII 字元 → \U+XXXX
  const esc = (s) => String(s).replace(/[^\x20-\x7e]/g, (ch) => {
    const cp = ch.codePointAt(0);
    return cp > 0xffff ? '?' : `\\U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
  }).replace(/\r?\n/g, ' ');
  const f = (v) => (Math.round(v * 1000) / 1000).toString();

  /** 由 SVG 元素收集圖元（座標：SVG 使用者座標 → DXF：x 不變、y 反向，加偏移） */
  function collect(svg, ox, oy, used) {
    const ents = [];
    const rootM = svg.getScreenCTM();
    if (!rootM) return ents;
    const inv = rootM.inverse();
    // bbgap 為白色遮罩（蜂巢鋼中央縫留白），CAD 不需要；tbin 為上頂樑斷面底色
    const skip = (el) => el.closest('defs, pattern, .wm, .hits, .marks, title, clipPath, mask, .selbox, .selline, .bbgap, .tbin, .grid, .axis, .area, .hydro');
    const P = (m, x, y) => { const p = svg.createSVGPoint(); p.x = x; p.y = y; const q = p.matrixTransform(m); return [q.x + ox, -q.y + oy]; };
    svg.querySelectorAll('line, rect, circle, ellipse, polyline, polygon, text').forEach((el) => {
      if (skip(el) || (used && used.has(el))) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      const tag = el.tagName.toLowerCase();
      if (tag === 'text' && !el.getAttribute('class')) return; // 浮水印微縮文字
      const sm = el.getScreenCTM();
      if (!sm) return;
      const m = inv.multiply(sm);
      const sc = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
      const layer = layerOf(el);
      const num = (a) => parseFloat(el.getAttribute(a)) || 0;
      if (tag === 'line') {
        ents.push({ t: 'LINE', layer, p: [P(m, num('x1'), num('y1')), P(m, num('x2'), num('y2'))] });
      } else if (tag === 'rect') {
        const x = num('x'), y = num('y'), w = num('width'), h = num('height');
        if (!(w > 0 && h > 0)) return;
        ents.push({ t: 'PLINE', layer, closed: true, p: [P(m, x, y), P(m, x + w, y), P(m, x + w, y + h), P(m, x, y + h)] });
      } else if (tag === 'circle' || tag === 'ellipse') {
        const r = tag === 'circle' ? num('r') : (num('rx') + num('ry')) / 2;
        if (!(r > 0)) return;
        ents.push({ t: 'CIRCLE', layer, c: P(m, num('cx'), num('cy')), r: r * sc });
      } else if (tag === 'polyline' || tag === 'polygon') {
        const pts = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
        const p = [];
        for (let i = 0; i + 1 < pts.length; i += 2) p.push(P(m, pts[i], pts[i + 1]));
        if (p.length > 1) ents.push({ t: 'PLINE', layer, closed: tag === 'polygon', p });
      } else if (tag === 'text') {
        const txt = el.textContent.trim();
        if (!txt) return;
        const h = (parseFloat(cs.fontSize) || 10) * sc;
        const anchor = el.getAttribute('text-anchor') || cs.textAnchor || 'start';
        const ang = Math.atan2(-m.b, m.a) * 180 / Math.PI;
        ents.push({ t: 'TEXT', layer, p: P(m, num('x'), num('y')), h: h * 0.8, s: txt, rot: ang, just: anchor === 'middle' ? 1 : anchor === 'end' ? 2 : 0 });
      }
    });
    return ents;
  }

  /** 圖元 → DXF R12 文字 */
  function write(ents, meta) {
    const o = [];
    const g = (code, val) => { o.push(String(code).padStart(3, ' '), String(val)); };
    let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
    const ext = (p) => { xmin = Math.min(xmin, p[0]); ymin = Math.min(ymin, p[1]); xmax = Math.max(xmax, p[0]); ymax = Math.max(ymax, p[1]); };
    ents.forEach((e) => (e.p ? (Array.isArray(e.p[0]) ? e.p.forEach(ext) : ext(e.p)) : ext(e.c)));
    if (meta && meta.frameExt) { ext(meta.frameExt.slice(0, 2)); ext(meta.frameExt.slice(2)); }
    if (!isFinite(xmin)) { xmin = ymin = 0; xmax = ymax = 1000; }
    g(0, 'SECTION'); g(2, 'HEADER');
    g(9, '$ACADVER'); g(1, 'AC1009');
    g(9, '$INSUNITS'); g(70, 4);
    g(9, '$MEASUREMENT'); g(70, 1);
    g(9, '$EXTMIN'); g(10, f(xmin)); g(20, f(ymin)); g(30, 0);
    g(9, '$EXTMAX'); g(10, f(xmax)); g(20, f(ymax)); g(30, 0);
    g(9, '$LTSCALE'); g(40, 50);
    g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'TABLES');
    g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 2);
    g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, 0);
    g(0, 'LTYPE'); g(2, 'DASHED'); g(70, 0); g(3, '__ __ __'); g(72, 65); g(73, 2); g(40, 0.75); g(49, 0.5); g(49, -0.25);
    g(0, 'ENDTAB');
    g(0, 'TABLE'); g(2, 'LAYER'); g(70, LAYERS.length + 1);
    g(0, 'LAYER'); g(2, '0'); g(70, 0); g(62, 7); g(6, 'CONTINUOUS');
    LAYERS.forEach(([name, color, lt]) => { g(0, 'LAYER'); g(2, name); g(70, 0); g(62, color); g(6, lt); });
    g(0, 'ENDTAB');
    g(0, 'TABLE'); g(2, 'STYLE'); g(70, 2);
    g(0, 'STYLE'); g(2, 'STANDARD'); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 2.5); g(3, 'txt'); g(4, '');
    g(0, 'STYLE'); g(2, 'CHT'); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 2.5); g(3, 'msjh.ttc'); g(4, '');
    g(0, 'ENDTAB');
    g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'BLOCKS');
    Object.entries((meta && meta.blockDefs) || {}).forEach(([name, list]) => {
      g(0, 'BLOCK'); g(8, '0'); g(2, name); g(70, 0); g(10, 0); g(20, 0); g(30, 0); g(3, name);
      list.forEach((q) => {
        if (q[0] === 'L') { g(0, 'LINE'); g(8, '0'); g(10, f(q[1])); g(20, f(q[2])); g(30, 0); g(11, f(q[3])); g(21, f(q[4])); g(31, 0); }
        else if (q[0] === 'C') { g(0, 'CIRCLE'); g(8, '0'); g(10, f(q[1])); g(20, f(q[2])); g(30, 0); g(40, f(q[3])); }
        else if (q[0] === 'A') { g(0, 'ARC'); g(8, '0'); g(10, f(q[1])); g(20, f(q[2])); g(30, 0); g(40, f(q[3])); g(50, f(q[4])); g(51, f(q[5])); }
        else if (q[0] === 'T') { g(0, 'TEXT'); g(8, '0'); g(10, f(q[1])); g(20, f(q[2])); g(30, 0); g(40, f(q[3] || 2.5)); g(1, esc(q[5])); if (Math.abs(q[4]) > 0.01) g(50, f(q[4])); g(7, 'STANDARD'); }
      });
      g(0, 'ENDBLK'); g(8, '0');
    });
    const fr = meta && meta.frame;
    if (fr) {
      // 公司圖框圖塊（圖框座標 mm；INSERT 時依比例放大），標題欄為屬性（ATTDEF）
      g(0, 'BLOCK'); g(8, '0'); g(2, fr.name); g(70, 2); g(10, 0); g(20, 0); g(30, 0); g(3, fr.name);
      fr.F.lines.forEach((l) => { g(0, 'LINE'); g(8, '0'); g(10, f(l[0])); g(20, f(l[1])); g(30, 0); g(11, f(l[2])); g(21, f(l[3])); g(31, 0); });
      fr.F.solids.forEach((t) => { g(0, 'SOLID'); g(8, '0'); g(10, f(t[0])); g(20, f(t[1])); g(30, 0); g(11, f(t[2])); g(21, f(t[3])); g(31, 0); g(12, f(t[4])); g(22, f(t[5])); g(32, 0); g(13, f(t[4])); g(23, f(t[5])); g(33, 0); });
      fr.F.texts.forEach((t) => {
        g(0, 'TEXT'); g(8, '0'); g(10, f(t[0])); g(20, f(t[1])); g(30, 0); g(40, f(t[2])); g(1, esc(t[4]));
        if (Math.abs(t[3]) > 0.01) g(50, f(t[3])); if (Math.abs(t[8] - 1) > 0.01) g(41, f(t[8])); g(7, 'CHT');
        if (t[5] || t[6]) { if (t[5]) g(72, t[5]); g(11, f(t[0])); g(21, f(t[1])); g(31, 0); if (t[6]) g(73, t[6]); }
      });
      Object.entries(fr.F.fields).forEach(([k, a]) => {
        g(0, 'ATTDEF'); g(8, '0'); g(10, f(a[0])); g(20, f(a[1])); g(30, 0); g(40, f(a[2])); g(1, ''); g(3, esc(k)); g(2, fr.tags[k]); g(70, 0); g(7, 'CHT');
        if (a[3] || a[4]) { if (a[3]) g(72, a[3]); g(11, f(a[0])); g(21, f(a[1])); g(31, 0); if (a[4]) g(74, a[4]); }
      });
      g(0, 'ENDBLK'); g(8, '0');
    }
    g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'ENTITIES');
    ents.forEach((e) => {
      if (e.t === 'INSERT') {
        g(0, 'INSERT'); g(8, e.layer); g(2, e.name); g(10, f(e.p[0])); g(20, f(e.p[1])); g(30, 0);
        if (Math.abs(e.sx - 1) > 1e-6) g(41, f(e.sx)); if (Math.abs(e.sy - 1) > 1e-6) g(42, f(e.sy));
        if (Math.abs(e.rot) > 1e-6) g(50, f(e.rot));
        if (e.attribs && e.attribs.length) {
          // R12：INSERT 66=1 後接 ATTRIB……SEQEND（屬性位置已依插入比例換算）
          g(66, 1);
          e.attribs.forEach((a) => {
            g(0, 'ATTRIB'); g(8, e.layer); g(10, f(a.p[0])); g(20, f(a.p[1])); g(30, 0); g(40, f(a.h)); g(1, esc(a.v)); g(2, a.tag); g(70, 0); g(7, 'CHT');
            if (a.ha || a.va) { if (a.ha) g(72, a.ha); g(11, f(a.p[0])); g(21, f(a.p[1])); g(31, 0); if (a.va) g(74, a.va); }
          });
          g(0, 'SEQEND'); g(8, e.layer);
        }
      } else if (e.t === 'LINE') {
        g(0, 'LINE'); g(8, e.layer); g(10, f(e.p[0][0])); g(20, f(e.p[0][1])); g(30, 0); g(11, f(e.p[1][0])); g(21, f(e.p[1][1])); g(31, 0);
      } else if (e.t === 'CIRCLE') {
        g(0, 'CIRCLE'); g(8, e.layer); g(10, f(e.c[0])); g(20, f(e.c[1])); g(30, 0); g(40, f(e.r));
      } else if (e.t === 'PLINE') {
        g(0, 'POLYLINE'); g(8, e.layer); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, e.closed ? 1 : 0);
        e.p.forEach((p) => { g(0, 'VERTEX'); g(8, e.layer); g(10, f(p[0])); g(20, f(p[1])); g(30, 0); });
        g(0, 'SEQEND'); g(8, e.layer);
      } else if (e.t === 'TEXT') {
        g(0, 'TEXT'); g(8, e.layer); g(10, f(e.p[0])); g(20, f(e.p[1])); g(30, 0); g(40, f(e.h)); g(1, esc(e.s));
        if (Math.abs(e.rot) > 0.01) g(50, f(e.rot));
        g(7, 'CHT');
        if (e.just) { g(72, e.just); g(11, f(e.p[0])); g(21, f(e.p[1])); g(31, 0); }
      }
    });
    g(0, 'ENDSEC'); g(0, 'EOF');
    return o.join('\r\n') + '\r\n';
  }

  /**
   * views: [{ svg, title }]（依序排列：第一列左右並排，plan 放下方）
   * meta: { lines: [...] } 圖面說明文字（工程名稱、報告編號等）
   */
  // ---------------------------------------------------------------- 公司產品圖塊
  const BLK = () => root.__CAD_BLOCKS || null;
  /** 長度 L 之圖塊（無此長度時由較長者截短：保留兩端各 E，刪除中段；孔距 100／150 之倍數時圖樣連續） */
  function lenBlock(defs, kind, L) {
    const B = BLK(), name = `${kind}${Math.round(L)}`;
    if (defs[name]) return name;
    if (B[name]) { defs[name] = B[name]; return name; }
    const have = Object.keys(B).filter((k) => k.startsWith(kind) && /^\d+$/.test(k.slice(kind.length))).map((k) => +k.slice(kind.length)).sort((a, b) => a - b);
    if (!have.length) return null;
    const S = have.find((h) => h >= L) || have[have.length - 1];
    let src = B[kind + S];
    // 槽鋼中段孔位依單元而異：非原長時僅保留兩端孔（距端 100、200）
    if (kind === 'CHF' && Math.abs(L - S) > 1) src = src.filter((q) => { const x = q[0] === 'L' ? (q[1] + q[3]) / 2 : q[1], len = q[0] === 'L' ? Math.hypot(q[3] - q[1], q[4] - q[2]) : 0; return !(x > 300 && x < S - 300 && (q[0] !== 'L' || len < 60)); });
    if (Math.abs(L - S) < 0.5) { defs[name] = src; return name; }
    const out = [];
    if (L > S) { // 加長：x ≥ S − 250 之圖元右移，跨越者拉長
      const a = S - 250, sh = L - S;
      src.forEach((q) => {
        if (q[0] === 'L') { const [x1, y1, x2, y2] = q.slice(1); out.push(['L', x1 >= a - 1e-6 ? x1 + sh : x1, y1, x2 >= a - 1e-6 ? x2 + sh : x2, y2]); }
        else out.push(q[1] >= a ? [q[0], q[1] + sh, ...q.slice(2)] : q);
      });
      defs[name] = out; return name;
    }
    const E = Math.min(250, L / 2), a = L - E, b = S - E, sh = L - S;
    src.forEach((q) => {
      if (q[0] === 'L') {
        const [x1, y1, x2, y2] = q.slice(1), lo = Math.min(x1, x2), hi = Math.max(x1, x2);
        const fy = (x) => (Math.abs(x2 - x1) > 1e-9 ? y1 + (y2 - y1) * (x - x1) / (x2 - x1) : y1);
        if (hi <= a + 1e-6) out.push(q);
        else if (lo >= b - 1e-6) out.push(['L', x1 + sh, y1, x2 + sh, y2]);
        else { if (lo < a) out.push(['L', lo, fy(lo), a, fy(a)]); if (hi > b) out.push(['L', b + sh, fy(b), hi + sh, fy(hi)]); }
      } else if (q[1] <= a) out.push(q);
      else if (q[1] >= b) out.push([q[0], q[1] + sh, ...q.slice(2)]);
    });
    defs[name] = out; return name;
  }
  const near = (v, t, tol) => Math.abs(v - t) <= tol;
  /** 元素於 SVG 根座標之外框 */
  function boxOf(svg, el) {
    const sm = el.getScreenCTM(), rm = svg.getScreenCTM(); if (!sm || !rm) return null;
    const m = rm.inverse().multiply(sm), b = el.getBBox();
    const pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => { const p = svg.createSVGPoint(); p.x = x; p.y = y; return p.matrixTransform(m); });
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), get w() { return this.x1 - this.x0; }, get h() { return this.y1 - this.y0; }, get cx() { return (this.x0 + this.x1) / 2; }, get cy() { return (this.y0 + this.y1) / 2; } };
  }
  function polyPts(svg, el) {
    const sm = el.getScreenCTM(), rm = svg.getScreenCTM(), m = rm.inverse().multiply(sm);
    const a = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number), out = [];
    for (let i = 0; i + 1 < a.length; i += 2) { const p = svg.createSVGPoint(); p.x = a[i]; p.y = a[i + 1]; const q = p.matrixTransform(m); out.push([q.x, q.y]); }
    return out;
  }
  const has = (el, c) => (el.getAttribute('class') || '').split(/\s+/).includes(c);

  /**
   * 圖面辨識 → 圖塊插入：回傳 { ins: [{ name, layer, M: [a,b,c,d,e,f] }]（局部 → SVG：X = a·u + c·v + e，Y = b·u + d·v + f）, used: Set }
   * model：App 模型（平面圖蜂巢鋼分段順序用）
   */
  function blockify(svg, defs, model) {
    const ins = [], used = new Set();
    if (!BLK()) return { ins, used };
    const all = Array.from(svg.querySelectorAll('rect, line, circle, polygon, polyline')).filter((el) => !el.closest('defs, pattern, .wm, .hits, .marks, title, clipPath, mask'));
    const cls = (c) => all.filter((el) => has(el, c));
    const inside = (b, el, pad = 2) => { const q = boxOf(svg, el); return q && q.cx >= b.x0 - pad && q.cx <= b.x1 + pad && q.cy >= b.y0 - pad && q.cy <= b.y1 + pad; };
    const eat = (b, list, pad) => list.forEach((el) => { if (!used.has(el) && inside(b, el, pad)) used.add(el); });
    // DXF 之 y 與 SVG 相反：插入時避免鏡射（鏡射會使圖塊內文字反向），改沿圖塊對稱軸翻轉（蜂巢鋼、上頂樑正視、盤帽沿橫向；上頂樑側視、斷面沿長度／寬度中心）
    const put = (name, layer, M) => {
      if (!name) return;
      const [a, b, c, d, e, f] = M;
      if (a * d - b * c > 0 && !/^(PLATBK|CLAMPS|DIAG|SFS|CHT|CHE)/.test(name)) { // 不對稱且無文字之圖塊允許鏡射插入
        if (/^TBE$/.test(name)) M = [-a, -b, c, d, e + 50 * a, f + 50 * b];
        else if (/^CLIP/.test(name)) M = [-a, -b, c, d, e, f]; // 沿寬度中心左右對稱
        else if (/^TBS/.test(name)) { const u0 = +name.slice(3) / 2; M = [-a, -b, c, d, e + 2 * u0 * a, f + 2 * u0 * b]; }
        else M = [a, b, -c, -d, e, f];
      }
      if (ins.some((q) => q.name === name && q.M.every((v, i) => Math.abs(v - M[i]) < 0.5))) return; // 同位置重複（如搭接段兩支上頂樑）只插一次
      ins.push({ name, layer, M });
    };
    const use = (B) => { if (!BLK()[B]) return false; if (!defs[B]) defs[B] = BLK()[B]; return true; };
    // 沿 (x0,y0) 單位向 (ux,uy) 為長度軸、(vx,vy) 為橫向軸之仿射
    const Maff = (ux, uy, vx, vy, ex, ey) => [ux, uy, vx, vy, ex, ey];
    const L = model && model.L, K = L && L.corner;
    const BBK = ['bbslot', 'bbplate', 'bbring', 'bbhole', 'bbpin', 'bbstiff', 'splice', 'bbgap'];
    // 蜂巢鋼本身之孔（大孔 Ø90、外環）；Ø21 之 bbhole 為斜撐眼孔／底座插銷孔，不屬蜂巢鋼
    const bbParts = all.filter((el) => BBK.some((k) => has(el, k)) && !(el.tagName === 'circle' && has(el, 'bbhole') && +el.getAttribute('r') < 20));
    // ---- 蜂巢鋼：長向（正視 161 面／側視 200 面）
    const pri = cls('pri').filter((el) => el.tagName === 'rect');
    const small = [];
    pri.forEach((el) => {
      const b = boxOf(svg, el); if (!b) return;
      const horiz = b.w >= b.h, Lt = horiz ? b.w : b.h, S = horiz ? b.h : b.w;
      if (Lt < 250) { small.push({ el, b }); return; }
      const kind = near(S, 161, 20) ? 'BBF' : near(S, 200, 20) ? 'BBS' : null;
      if (!kind) return;
      // 分段：續接線（正視）或端板（側視）；皆無時依模型分段
      const pos = [];
      bbParts.forEach((q) => {
        if (!(has(q, 'splice') || has(q, 'bbplate'))) return;
        const c = boxOf(svg, q); if (!c || !inside(b, q, 12)) return;
        pos.push(horiz ? c.cx : c.cy);
      });
      const a0 = horiz ? b.x0 : b.y0, a1 = horiz ? b.x1 : b.y1;
      let cuts = [];
      pos.sort((x, y) => x - y).forEach((v) => { if (v - a0 > 40 && a1 - v > 40 && !cuts.some((c) => Math.abs(c - v) < 30)) cuts.push(v); });
      // 端板成對（相距 10）→ 取中點
      cuts = cuts.map((v) => { const pair = pos.filter((w) => Math.abs(w - v) < 30); return pair.reduce((s2, w) => s2 + w, 0) / pair.length; });
      let segs = [];
      if (cuts.length) { let st = a0; cuts.concat([a1]).forEach((c) => { segs.push([st, c - st]); st = c; }); }
      else {
        let pcs = null, rev = false;
        if (K && K.beams) {
          const cand = K.beams.map((bm, k) => ({ k, bm })).filter(({ bm }) => Math.abs(bm.total - Lt) < 2);
          if (cand.length) {
            // 風車式：上（X 正向）、下（X 反向）、左（Y 正向，SVG 向下）、右（Y 反向）
            const k = horiz ? (b.cy < 0 ? 0 : 1) : (b.cx < 0 ? 2 : 3);
            pcs = K.beams[k] && Math.abs(K.beams[k].total - Lt) < 2 ? K.beams[k].pieces : cand[0].bm.pieces; rev = k === 1 || k === 3;
          }
        }
        if (!pcs && L && L.pri && Math.abs(L.pri.total - Lt) < 2) pcs = L.pri.pieces;
        if (!pcs) pcs = [Lt];
        const seq = rev ? pcs.slice().reverse() : pcs;
        let st = a0; seq.forEach((l) => { segs.push([st, l]); st += l; });
      }
      const layer = has(el, 'other') ? 'FW-BASEBEAM-H' : 'FW-BASEBEAM';
      segs.forEach(([st, len]) => {
        const name = lenBlock(defs, kind, len);
        put(name, layer, horiz ? Maff(1, 0, 0, 1, st, b.cy) : Maff(0, 1, 1, 0, b.cx, st));
      });
      used.add(el); eat(b, bbParts, 1);
    });
    // ---- 蜂巢鋼：端視（斷面兩半＋縫、或端面 200×161）
    const ends = small.concat(cls('priend').filter((el) => el.tagName === 'rect').map((el) => ({ el, b: boxOf(svg, el) })).filter(({ b }) => b && ((near(b.w, 200, 15) && near(b.h, 161, 15)) || (near(b.w, 161, 15) && near(b.h, 200, 15)))));
    const groups = [];
    ends.forEach((it) => {
      const g = groups.find((G) => it.b.x0 <= G.x1 + 60 && it.b.x1 >= G.x0 - 60 && it.b.y0 <= G.y1 + 60 && it.b.y1 >= G.y0 - 60 && Math.max(G.x1, it.b.x1) - Math.min(G.x0, it.b.x0) < 230 && Math.max(G.y1, it.b.y1) - Math.min(G.y0, it.b.y0) < 230);
      if (g) { g.x0 = Math.min(g.x0, it.b.x0); g.y0 = Math.min(g.y0, it.b.y0); g.x1 = Math.max(g.x1, it.b.x1); g.y1 = Math.max(g.y1, it.b.y1); g.els.push(it.el); }
      else groups.push({ x0: it.b.x0, y0: it.b.y0, x1: it.b.x1, y1: it.b.y1, els: [it.el] });
    });
    groups.forEach((G) => {
      const w = G.x1 - G.x0, h = G.y1 - G.y0;
      if (!((near(w, 161, 25) && near(h, 200, 25)) || (near(w, 200, 25) && near(h, 161, 25)))) return;
      const cx = (G.x0 + G.x1) / 2, cy = (G.y0 + G.y1) / 2;
      // BBE：x 寬度（161）、y 深度（200）
      put('BBE', 'FW-BASEBEAM', near(w, 161, 25) ? Maff(1, 0, 0, 1, cx, cy) : Maff(0, 1, 1, 0, cx, cy));
      if (!defs.BBE) defs.BBE = BLK().BBE;
      // Top Beam Clip（公司組裝圖）：蜂巢鋼端視貼上頂樑側視時，蜂巢鋼兩側翼板各 1 組
      if (BLK().CLIP2) {
        const eatClip = (px, py) => cls('tbclip').forEach((q) => { if (used.has(q)) return; const r = boxOf(svg, q); if (r && Math.abs(r.cx - px) < 125 && Math.abs(r.cy - py) < 125) used.add(q); });
        const vert = near(w, 161, 25); // 深度方向為 SVG y
        cls('sec').filter((q) => q.tagName === 'rect').forEach((q) => {
          const r = boxOf(svg, q); if (!r) return;
          const S2 = Math.min(r.w, r.h); if (!near(S2, 135, 15)) return;
          if (vert) {
            if (!(r.x0 < G.x0 + 5 && r.x1 > G.x1 - 5)) return;
            const dn = Math.abs(r.y0 - G.y1) < 6, upv = Math.abs(r.y1 - G.y0) < 6; if (!dn && !upv) return;
            use('CLIP2'); put('CLIP2', 'FW-CLIP', dn ? Maff(1, 0, 0, 1, cx, G.y1) : Maff(1, 0, 0, -1, cx, G.y0)); eatClip(cx, dn ? G.y1 : G.y0);
          } else {
            if (!(r.y0 < G.y0 + 5 && r.y1 > G.y1 - 5)) return;
            const rt = Math.abs(r.x0 - G.x1) < 6, lf = Math.abs(r.x1 - G.x0) < 6; if (!rt && !lf) return;
            use('CLIP2'); put('CLIP2', 'FW-CLIP', rt ? Maff(0, 1, 1, 0, G.x1, cy) : Maff(0, 1, -1, 0, G.x0, cy)); eatClip(rt ? G.x1 : G.x0, cy);
          }
        });
      }
      G.els.forEach((el) => used.add(el)); eat(G, bbParts, 2);
    });
    // ---- 上頂樑：長向（正視 50 面／側視 135 面）
    const tbParts = all.filter((el) => ['tbslot', 'tbring', 'tbhole'].some((k) => has(el, k)));
    const priBoxes = pri.concat(cls('priend')).map((el) => boxOf(svg, el)).filter(Boolean);
    cls('sec').filter((el) => el.tagName === 'rect').forEach((el) => {
      const b = boxOf(svg, el); if (!b) return;
      const horiz = b.w >= b.h, Lt = horiz ? b.w : b.h, S = horiz ? b.h : b.w;
      if (Lt < 300) return;
      const layer = 'FW-TOPBEAM';
      if (near(S, 50, 8)) {
        const name = lenBlock(defs, 'TBF', Lt);
        put(name, layer, horiz ? Maff(1, 0, 0, 1, b.x0, b.cy) : Maff(0, 1, 1, 0, b.cx, b.y0));
      } else if (near(S, 135, 15)) {
        // 縫側（局部 y = 0）朝向蜂巢鋼
        const ov = (q) => (horiz ? Math.min(q.x1, b.x1) - Math.max(q.x0, b.x0) : Math.min(q.y1, b.y1) - Math.max(q.y0, b.y0)) > 0;
        const cand = priBoxes.filter(ov), c0 = horiz ? b.cy : b.cx;
        let dir = 1;
        if (cand.length) { const q = cand.sort((p, r) => Math.abs((horiz ? p.cy : p.cx) - c0) - Math.abs((horiz ? r.cy : r.cx) - c0))[0]; dir = (horiz ? q.cy : q.cx) > c0 ? 1 : -1; }
        const name = lenBlock(defs, 'TBS', Lt);
        // 縫側在 +dir 側：局部 y = 0 對應該側，y 增加朝 −dir
        if (horiz) put(name, layer, Maff(1, 0, 0, -dir, b.x0, dir > 0 ? b.y1 : b.y0));
        else put(name, layer, Maff(0, 1, -dir, 0, dir > 0 ? b.x1 : b.x0, b.y0));
      } else return;
      used.add(el); eat(b, tbParts, 1);
    });
    // ---- 上頂樑斷面（tbLip：tbin 外框＋唇形多邊形）
    cls('tbs').filter((el) => el.tagName === 'polygon').forEach((el) => {
      const p = polyPts(svg, el); if (p.length < 4) return;
      const tin = cls('tbin').find((r) => { const q = boxOf(svg, r); return q && Math.abs(q.cx - (Math.min(...p.map((v) => v[0])) + Math.max(...p.map((v) => v[0]))) / 2) < 2 && Math.abs(q.cy - (Math.min(...p.map((v) => v[1])) + Math.max(...p.map((v) => v[1]))) / 2) < 2; });
      const xs = p.map((v) => v[0]), ys = p.map((v) => v[1]), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
      const [p0, p1] = p;
      let M;
      if (Math.abs(p0[1] - p1[1]) < 0.5) M = Math.abs(p0[1] - y) < 0.5 ? Maff(w / 50, 0, 0, h / 135, x, y) : Maff(w / 50, 0, 0, -h / 135, x, y + h); // 縫在上／下
      else M = Math.abs(p0[0] - x) < 0.5 ? Maff(0, h / 50, w / 135, 0, x, y) : Maff(0, h / 50, -w / 135, 0, x + w, y); // 縫在左／右
      if (!defs.TBE) defs.TBE = BLK().TBE;
      put('TBE', 'FW-TOPBEAM', M);
      used.add(el); if (tin) used.add(tin);
      // Top Beam Clip（公司組裝圖）：取代上頂樑斷面旁之示意小方塊，一組置中於上頂樑、貼蜂巢鋼面
      const clips = cls('tbclip').filter((q) => !used.has(q) && (() => { const r = boxOf(svg, q); return r && r.cx > x - 55 && r.cx < x + w + 55 && r.cy > y - 55 && r.cy < y + h + 55; })());
      if (clips.length && use('CLIPF')) { const [a, b, c, d, e, f2] = M; put('CLIPF', 'FW-CLIP', [a, b, c, d, e + 25 * a, f2 + 25 * b]); clips.forEach((q) => used.add(q)); }
    });
    // ---- 盤帽 WN-92P 側視（底板 8×118＋錐座＋頭部；可任意角度）
    const nuts = cls('nut').filter((el) => el.tagName === 'polygon');
    nuts.forEach((el) => {
      if (used.has(el)) return;
      const p = polyPts(svg, el); if (p.length !== 4) return;
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1]], e2 = [p[2][0] - p[1][0], p[2][1] - p[1][1]], l1 = Math.hypot(...e1), l2 = Math.hypot(...e2);
      const tk = Math.min(l1, l2), thin = (near(tk, 8, 1.5) || near(tk, 10, 1.5)) && near(Math.max(l1, l2), 118, 3); if (!thin) return;
      const c = [(p[0][0] + p[2][0]) / 2, (p[0][1] + p[2][1]) / 2];
      const sv = l1 < l2 ? e1 : e2, ln = Math.hypot(...sv), u = [sv[0] / ln, sv[1] / ln];
      // 頭部（66 寬）方向決定朝外
      const head = nuts.find((q) => q !== el && !used.has(q) && (() => { const r = polyPts(svg, q); if (r.length !== 4) return false; const cc = [(r[0][0] + r[2][0]) / 2, (r[0][1] + r[2][1]) / 2]; return Math.hypot(cc[0] - c[0], cc[1] - c[1]) < 90; })());
      let s2 = 1;
      if (head) { const r = polyPts(svg, head), cc = [(r[0][0] + r[2][0]) / 2, (r[0][1] + r[2][1]) / 2]; s2 = ((cc[0] - c[0]) * u[0] + (cc[1] - c[1]) * u[1]) >= 0 ? 1 : -1; }
      const U = [u[0] * s2, u[1] * s2], V = [-U[1], U[0]], off = tk > 9 ? 8 : 4, o = [c[0] - U[0] * off, c[1] - U[1] * off]; // 貼合面：底板 3～13（新畫法）或 0～8
      if (!defs.NUTS) defs.NUTS = BLK().NUTS;
      put('NUTS', 'FW-NUT', Maff(U[0], U[1], V[0], V[1], o[0], o[1]));
      used.add(el);
      all.filter((q) => (has(q, 'nut') || has(q, 'tie')) && q.tagName === 'polygon' && !used.has(q)).forEach((q) => { const r = polyPts(svg, q); const cc = r.reduce((a2, v) => [a2[0] + v[0] / r.length, a2[1] + v[1] / r.length], [0, 0]); const t = (cc[0] - o[0]) * U[0] + (cc[1] - o[1]) * U[1], d = Math.abs((cc[0] - o[0]) * V[0] + (cc[1] - o[1]) * V[1]); if (t > -5 && t < 95 && d < 60 && (has(q, 'nut') || Math.hypot(r[0][0] - r[2][0], r[0][1] - r[2][1]) < 100)) used.add(q); });
    });
    // ---- 盤帽 WN-92P 正視（底板 118×118＋錐座 Ø80＋頭部 Ø66＋螺桿 Ø17）
    cls('nut').filter((el) => el.tagName === 'rect' || (el.tagName === 'polygon' && polyPts(svg, el).length === 8)).forEach((el) => {
      if (used.has(el)) return;
      const b = boxOf(svg, el); if (!b || !near(b.w, 118, 3) || !near(b.h, 118, 3)) return;
      if (!defs.NUTF) defs.NUTF = BLK().NUTF;
      put('NUTF', 'FW-NUT', Maff(1, 0, 0, 1, b.cx, b.cy));
      used.add(el);
      all.filter((q) => q.tagName === 'circle' && (has(q, 'nut') || has(q, 'tie') || has(q, 'bbhole'))).forEach((q) => { const r = boxOf(svg, q); if (r && Math.hypot(r.cx - b.cx, r.cy - b.cy) < 70 && r.w <= 86 && (has(q, 'bbhole') ? r.w < 10 : Math.hypot(r.cx - b.cx, r.cy - b.cy) < 1)) used.add(q); });
    });
    // ---- 90° 蜂巢鋼斜撐座（Spindle Connector 90）側視：端板 15×100、扁方管 80×40（插入蜂巢鋼縫）、二片鐵 80×50、Ø21 孔
    const s90 = cls('seat90').filter((el) => el.tagName === 'rect');
    s90.forEach((el) => {
      if (has(el, 'plate')) return;
      const b = boxOf(svg, el); if (!b) return;
      const hz = near(b.w, 15, 2) && near(b.h, 100, 3), vt = near(b.h, 15, 2) && near(b.w, 100, 3);
      if (!hz && !vt) return;
      const tube = s90.find((q) => q !== el && !has(q, 'plate') && (() => { const r = boxOf(svg, q); return r && Math.hypot(r.cx - b.cx, r.cy - b.cy) < 80 && ((near(r.w, 80, 3) && near(r.h, 40, 3)) || (near(r.h, 80, 3) && near(r.w, 40, 3))); })());
      const pl = s90.filter((q) => has(q, 'plate') && (() => { const r = boxOf(svg, q); return r && Math.hypot(r.cx - b.cx, r.cy - b.cy) < 80; })());
      if (!tube && pl.length < 2) return;
      const top = !tube; // 俯視（平面）：無扁方管（在蜂巢鋼內），見二片鐵
      const t = tube ? boxOf(svg, tube) : null, pc = pl.map((q) => boxOf(svg, q)).reduce((a2, r) => [a2[0] + r.cx / pl.length, a2[1] + r.cy / pl.length], [0, 0]);
      const d = top ? (hz ? [-Math.sign(pc[0] - b.cx), 0] : [0, -Math.sign(pc[1] - b.cy)]) : hz ? [Math.sign(t.cx - b.cx), 0] : [0, Math.sign(t.cy - b.cy)]; // 指向蜂巢鋼
      const face = [b.cx + d[0] * (hz ? b.w : b.h) / 2, b.cy + d[1] * (hz ? b.w : b.h) / 2]; // 端板貼蜂巢鋼面
      const U = [-d[0], -d[1]], V = [-U[1], U[0]];
      const bn = top ? 'SEAT90P' : 'SEAT90S';
      if (!BLK()[bn]) return;
      if (!defs[bn]) defs[bn] = BLK()[bn];
      put(bn, 'FW-BRACE', Maff(U[0], U[1], V[0], V[1], face[0], face[1]));
      used.add(el); if (tube) used.add(tube);
      const reach = { x0: Math.min(face[0], face[0] + U[0] * 100) - 55, x1: Math.max(face[0], face[0] + U[0] * 100) + 55, y0: Math.min(face[1], face[1] + U[1] * 100) - 55, y1: Math.max(face[1], face[1] + U[1] * 100) + 55 };
      all.filter((q) => (has(q, 'seat90') && has(q, 'plate')) || has(q, 'seat90hole')).forEach((q) => { if (!used.has(q) && inside(reach, q, 0)) used.add(q); });
    });
    // ---- 矩形連接器（Right Angle Connector）：平面 200×200 俯視、立面 200×161 正視
    cls('conn').filter((el) => el.tagName === 'polygon').forEach((el) => { // 正視（倒角八邊形＋6 孔＋中心孔）
      const p = polyPts(svg, el); if (p.length !== 8 || !use('RACF')) return;
      const xs = p.map((v) => v[0]), ys = p.map((v) => v[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), c = [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2];
      put('RACF', 'FW-CORNER', near(w, 161, 12) ? Maff(1, 0, 0, 1, c[0], c[1]) : Maff(0, 1, 1, 0, c[0], c[1])); used.add(el);
      all.filter((q) => !used.has(q) && q.tagName === 'circle' && has(q, 'bbhole')).forEach((q) => { const r = boxOf(svg, q); if (r && Math.abs(r.cx - c[0]) < w / 2 && Math.abs(r.cy - c[1]) < h / 2) used.add(q); });
    });
    cls('conn').filter((el) => el.tagName === 'rect' && !has(el, 'in')).forEach((el) => {
      const b = boxOf(svg, el); if (!b) return;
      if (near(b.w, 200, 12) && near(b.h, 200, 12) && BLK().RACP) { if (!defs.RACP) defs.RACP = BLK().RACP; put('RACP', 'FW-CORNER', Maff(1, 0, 0, 1, b.cx, b.cy)); used.add(el); cls('conn').filter((q) => has(q, 'in') && !used.has(q)).forEach((q) => { if (inside(b, q, 0)) used.add(q); }); }
      else if (BLK().RACF && ((near(b.w, 200, 12) && near(b.h, 161, 12)) || (near(b.w, 161, 12) && near(b.h, 200, 12)))) {
        if (!defs.RACF) defs.RACF = BLK().RACF;
        put('RACF', 'FW-CORNER', near(b.w, 161, 12) ? Maff(1, 0, 0, 1, b.cx, b.cy) : Maff(0, 1, 1, 0, b.cx, b.cy)); used.add(el);
      }
    });
    const ctr = (pts) => pts.reduce((a2, v) => [a2[0] + v[0] / pts.length, a2[1] + v[1] / pts.length], [0, 0]);
    /** bar()：起點、終點、寬 */
    const barOf = (el) => { const p = polyPts(svg, el); if (p.length !== 4) return null; const s0 = [(p[0][0] + p[3][0]) / 2, (p[0][1] + p[3][1]) / 2], e0 = [(p[1][0] + p[2][0]) / 2, (p[1][1] + p[2][1]) / 2]; return { s: s0, e: e0, w: Math.hypot(p[0][0] - p[3][0], p[0][1] - p[3][1]), l: Math.hypot(e0[0] - s0[0], e0[1] - s0[1]) }; };
    const axisM = (s0, e0) => { const l = Math.hypot(e0[0] - s0[0], e0[1] - s0[1]) || 1, ux = (e0[0] - s0[0]) / l, uy = (e0[1] - s0[1]) / l; return [ux, uy, -uy, ux, s0[0], s0[1]]; };
    // 軸線上之眼孔（Ø20.5／Ø21 圓）：自 p 沿 ±dir 找最近者
    const holes = all.filter((q) => q.tagName === 'circle' && has(q, 'bbhole')).map((q) => ({ q, b: boxOf(svg, q) })).filter((h) => h.b && near(h.b.w, 21, 1.5));
    const onAxis = (s0, u, h) => { const dx = h.b.cx - s0[0], dy = h.b.cy - s0[1]; return { t: dx * u[0] + dy * u[1], d: Math.abs(dx * u[1] - dy * u[0]) }; };
    const eatCorr = (A, B, test) => { const l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, u = [(B[0] - A[0]) / l, (B[1] - A[1]) / l]; all.forEach((q) => { if (used.has(q) || !test(q)) return; const r = boxOf(svg, q); if (!r) return; const dx = r.cx - A[0], dy = r.cy - A[1], t = dx * u[0] + dy * u[1], d = Math.abs(dx * u[1] - dy * u[0]); if (t > -45 && t < l + 45 && d < 100) used.add(q); }); };
    // ---- 可調斜撐桿（Push-Pull）：中管（Ø60）＋兩端螺桿／眼孔端塊 → 兩端螺桿（眼孔距＝斜撐長）＋中管置中
    cls('bracetube').filter((el) => el.tagName === 'polygon' && !has(el, 'collar')).forEach((el) => {
      const tb = barOf(el); if (!tb || !BLK().PPSCREW || !BLK().PPTUBE) return;
      const u = [(tb.e[0] - tb.s[0]) / tb.l, (tb.e[1] - tb.s[1]) / tb.l];
      const on = holes.map((h) => ({ h, ...onAxis(tb.s, u, h) })).filter((o) => o.d < 3);
      const A = on.filter((o) => o.t < 0).sort((a2, b2) => b2.t - a2.t)[0], Bh = on.filter((o) => o.t > tb.l).sort((a2, b2) => a2.t - b2.t)[0];
      if (!A || !Bh) return;
      const pA = [A.h.b.cx, A.h.b.cy], pB = [Bh.h.b.cx, Bh.h.b.cy], l = Math.round(Math.hypot(pB[0] - pA[0], pB[1] - pA[1])), name = `PP${l}`;
      if (!defs[name]) {
        const mir = (q) => (q[0] === 'L' ? ['L', l - q[1], q[2], l - q[3], q[4]] : q[0] === 'C' ? ['C', l - q[1], q[2], q[3]] : q[0] === 'A' ? ['A', l - q[1], q[2], q[3], (540 - q[5]) % 360, (540 - q[4]) % 360] : q);
        const sh = (q, dx) => (q[0] === 'L' ? ['L', q[1] + dx, q[2], q[3] + dx, q[4]] : [q[0], q[1] + dx, ...q.slice(2)]);
        // 公司圖塊為 1.0～1.7 m 型（中管 900、兩端螺桿外露約 420）；較長型號兩端螺桿同，中管於中段拉長
        const T = Math.max(900, l - 840), ext2 = T - 900;
        const tube = BLK().PPTUBE.map((q) => (q[0] === 'L' ? ['L', q[1] > 450 ? q[1] + ext2 : q[1], q[2], q[3] > 450 ? q[3] + ext2 : q[3], q[4]] : (q[1] > 450 ? [q[0], q[1] + ext2, ...q.slice(2)] : q)));
        defs[name] = [...BLK().PPSCREW, ...BLK().PPSCREW.map(mir), ...tube.map((q) => sh(q, l / 2 - T / 2))];
      }
      put(name, 'FW-BRACE', axisM(pA, pB)); used.add(el); used.add(A.h.q); used.add(Bh.h.q);
      eatCorr(pA, pB, (q) => has(q, 'bracethread') || has(q, 'bracetube'));
    });
    // ---- 蜂巢鋼斜撐（蜂巢鋼段，寬 161 之斜向帶狀）→ 蜂巢鋼正視圖塊
    cls('bracebb').filter((el) => el.tagName === 'polygon').forEach((el) => {
      const b = barOf(el); if (!b || !near(b.w, 161, 15) || b.l < 100) return;
      const name = lenBlock(defs, 'BBF', b.l); if (!name) return;
      put(name, 'FW-BRACE', axisM(b.s, b.e)); used.add(el);
      all.filter((q) => has(q, 'bbplate') && q.tagName === 'polygon' && !used.has(q)).forEach((q) => { const c = ctr(polyPts(svg, q)); const t = ((c[0] - b.s[0]) * (b.e[0] - b.s[0]) + (c[1] - b.s[1]) * (b.e[1] - b.s[1])) / (b.l * b.l), dd = Math.abs((c[0] - b.s[0]) * (b.e[1] - b.s[1]) - (c[1] - b.s[1]) * (b.e[0] - b.s[0])) / b.l; if (t > -0.05 && t < 1.05 && dd < 20) used.add(q); });
    });
    // ---- 蜂巢鋼調整器（Base Beam Jack）：端板（10 × 161）定貼合面，軸線上眼孔定調整長（眼孔至端板外面）
    cls('braceadj').filter((el) => el.tagName === 'polygon' && has(el, 'plate')).forEach((el) => {
      const pb = barOf(el); if (!pb || !BLK().JACKB || !BLK().JACKR) return;
      const u = [(pb.e[0] - pb.s[0]) / (pb.l || 1), (pb.e[1] - pb.s[1]) / (pb.l || 1)];
      const on = holes.filter((h) => !used.has(h.q)).map((h) => ({ h, ...onAxis(pb.s, u, h) })).filter((o) => o.d < 3 && Math.abs(o.t) < 800).sort((a2, b2) => Math.abs(a2.t) - Math.abs(b2.t));
      if (!on.length) return;
      const eye = [on[0].h.b.cx, on[0].h.b.cy], face = on[0].t > 0 ? pb.s : pb.e; // 貼合面＝端板遠離眼孔之一面
      const a2 = Math.round(Math.hypot(eye[0] - face[0], eye[1] - face[1])), name = `JACK${a2}`;
      if (!defs[name]) defs[name] = [...BLK().JACKB, ...BLK().JACKR.map((q) => (q[0] === 'L' ? ['L', q[1] + a2, q[2], q[3] + a2, q[4]] : [q[0], q[1] + a2, ...q.slice(2)]))];
      put(name, 'FW-BRACE', axisM(face, eye)); used.add(el); used.add(on[0].h.q);
      eatCorr(face, eye, (q) => has(q, 'braceadj'));
    });
    // ---- 斜撐底座（Spindle Foot）側視：底板 200×10＋耳板
    const bb0 = cls('bracebase');
    bb0.filter((el) => el.tagName === 'rect').forEach((el) => {
      const b = boxOf(svg, el); if (!b) return;
      if (near(b.w, 200, 3) && near(b.h, 10, 2) && use('SFS')) {
        const lug = bb0.find((q) => q !== el && q.tagName === 'rect' && (() => { const r = boxOf(svg, q); return r && (near(r.w, 60, 3) || near(r.w, 50, 3)) && Math.abs(r.cx - b.cx) < 2 && Math.abs(r.cy - b.cy) < 100; })());
        const up = !lug || boxOf(svg, lug).cy < b.cy;
        put('SFS', 'FW-BRACE', up ? Maff(1, 0, 0, -1, b.cx, b.y1) : Maff(1, 0, 0, 1, b.cx, b.y0));
        used.add(el); if (lug) used.add(lug);
        all.filter((q) => q.tagName === 'circle' && (has(q, 'bracebase') || has(q, 'bbhole'))).forEach((q) => { const r = boxOf(svg, q); if (r && Math.abs(r.cx - b.cx) < 2 && Math.abs(r.cy - b.cy) < 100) used.add(q); });
      } else if (((near(b.w, 100, 3) && near(b.h, 100, 3)) || (near(b.w, 200, 3) && near(b.h, 161, 3))) && use('SFT')) {
        // 俯視：耳板方向（局部 x）＝斜撐方向（取端點最近之斜撐線）
        let dir = near(b.w, 200, 3) ? [0, 1] : [1, 0], best = 1e9;
        all.filter((q) => q.tagName === 'line' && has(q, 'brace')).forEach((q) => {
          const m = svg.getScreenCTM().inverse().multiply(q.getScreenCTM()), P2 = (x, y) => { const pt = svg.createSVGPoint(); pt.x = x; pt.y = y; const r = pt.matrixTransform(m); return [r.x, r.y]; };
          const a2 = P2(+q.getAttribute('x1'), +q.getAttribute('y1')), b2 = P2(+q.getAttribute('x2'), +q.getAttribute('y2'));
          [[a2, b2], [b2, a2]].forEach(([n1, n2]) => { const dd = Math.hypot(n1[0] - b.cx, n1[1] - b.cy); if (dd < best && dd < 60) { best = dd; const l = Math.hypot(n2[0] - n1[0], n2[1] - n1[1]) || 1; dir = [(n1[0] - n2[0]) / l, (n1[1] - n2[1]) / l]; } });
        });
        put('SFT', 'FW-BRACE', [dir[0], dir[1], -dir[1], dir[0], b.cx, b.cy]); used.add(el);
      }
    });
    // ---- 斜撐底座俯視（八角底板＋耳板 2 片，耳板沿斜撐方向）
    bb0.filter((el) => el.tagName === 'polygon' && !has(el, 'ear')).forEach((el) => {
      const p = polyPts(svg, el); if (p.length !== 8 || !use('SFT')) return;
      const c = ctr(p), ear = bb0.find((q) => has(q, 'ear') && (() => { const r = polyPts(svg, q); return r.length === 4 && Math.hypot(ctr(r)[0] - c[0], ctr(r)[1] - c[1]) < 50; })());
      let dir = [1, 0];
      if (ear) { const r = polyPts(svg, ear), l = Math.hypot(r[1][0] - r[0][0], r[1][1] - r[0][1]) || 1; dir = [(r[1][0] - r[0][0]) / l, (r[1][1] - r[0][1]) / l]; }
      put('SFT', 'FW-BRACE', [dir[0], dir[1], -dir[1], dir[0], c[0], c[1]]); used.add(el);
      all.filter((q) => !used.has(q) && (has(q, 'bracebase') || (q.tagName === 'circle' && has(q, 'bbhole')))).forEach((q) => { const r = boxOf(svg, q); if (r && Math.hypot(r.cx - c[0], r.cy - c[1]) < 115) used.add(q); });
    });
    // ---- 蜂巢鋼緊結（Base Beam Clamp）斷面：插板（縫內）＋扣環 r36
    cls('clamp').filter((el) => el.tagName === 'rect' && has(el, 'hid')).forEach((el) => {
      const b = boxOf(svg, el); if (!b || !use('CLAMPS')) return; const nw = near(b.w, 75, 3) && near(b.h, 100, 3); if (!nw && !(near(b.w, 79, 3) && near(b.h, 70, 3))) return;
      const ring = cls('clamp').find((q) => q.tagName === 'circle' && (() => { const r = boxOf(svg, q); return r && near(r.w, 72, 3) && Math.abs(r.cy - b.cy) < 2 && Math.abs(r.cx - b.cx) < 140; })());
      if (!ring) return;
      const g = boxOf(svg, ring).cx > b.cx ? 1 : -1, face = g > 0 ? b.x1 + (nw ? 0 : 6) : b.x0 - (nw ? 0 : 6);
      put('CLAMPS', 'FW-PIPE', Maff(g, 0, 0, -1, face, b.cy));
      const zone = { x0: Math.min(face - g * 90, face + g * 100), x1: Math.max(face - g * 90, face + g * 100), y0: b.cy - 80, y1: b.cy + 60 };
      all.filter((q) => (has(q, 'clamp') || (q.tagName === 'circle' && has(q, 'bbhole') && +q.getAttribute('r') < 6)) && !used.has(q)).forEach((q) => { if (inside(zone, q, 0)) used.add(q); });
    });
    // ---- 施工平台托架（Platform Bracket for 200×161 Base Beam）側視
    all.filter((el) => el.tagName === 'polygon' && has(el, 'platbk')).forEach((el) => {
      const p = polyPts(svg, el); if (p.length !== 4 || !use('PLATBK')) return;
      const g = Math.sign(p[1][0] - p[0][0]) || 1, xe = p[0][0], xEnd = p[1][0], ym = (p[0][1] + p[3][1]) / 2;
      put('PLATBK', 'FW-PLATFORM', Maff(g, 0, 0, -1, xe, ym)); used.add(el);
      const zone = { x0: Math.min(xe, xEnd + g * 100), x1: Math.max(xe, xEnd + g * 100), y0: ym - 200, y1: ym + 60 };
      all.filter((q) => (has(q, 'platstop') || has(q, 'platdeck') || (has(q, 'plat') && q.tagName === 'circle') || has(q, 'platseat')) && !used.has(q)).forEach((q) => { if (inside(zone, q, 0)) used.add(q); });
    });
    // 托架管畫成矩形（新畫法）：立桿套管所在側為外端，另一側為舌板端
    all.filter((el) => el.tagName === 'rect' && has(el, 'platbk')).forEach((el) => {
      const b = boxOf(svg, el); if (!b || !use('PLATBK')) return;
      const seat = all.find((q) => has(q, 'platseat') && (() => { const r = boxOf(svg, q); return r && Math.abs(r.cy - b.cy) < 120 && (Math.abs(r.x0 - b.x1) < 70 || Math.abs(r.x1 - b.x0) < 70); })());
      const g = seat ? (boxOf(svg, seat).cx > b.cx ? 1 : -1) : 1, xe = g > 0 ? b.x0 : b.x1, xEnd = g > 0 ? b.x1 : b.x0;
      put('PLATBK', 'FW-PLATFORM', Maff(g, 0, 0, -1, xe, b.cy)); used.add(el);
      const zone = { x0: Math.min(xe, xEnd + g * 100), x1: Math.max(xe, xEnd + g * 100), y0: b.cy - 200, y1: b.cy + 60 };
      all.filter((q) => (has(q, 'platstop') || has(q, 'platdeck') || (has(q, 'plat') && q.tagName === 'circle') || has(q, 'platseat')) && !used.has(q)).forEach((q) => { if (inside(zone, q, 0)) used.add(q); });
    });
    // ---- L 型斜拉桿座：行動版 db74938 改用公司 Angle Bracket（方管 60×40 L80、板 6t），Triangle Plate 圖塊已不適用；
    //      取得 Angle Bracket 圖塊前不插入圖塊，保留 App 依新尺寸繪製之圖形（FW-CORNER）
    const DIAG_BLOCK = false;
    all.filter((el) => DIAG_BLOCK && el.tagName === 'polygon' && has(el, 'diagseat') && has(el, 'tube')).forEach((el) => {
      const p = polyPts(svg, el); if (p.length !== 4 || !use('DIAG')) return;
      // 扁方管 u ±30；v −35～40（公司 2D 圖塊，新畫法）或 −40～40（舊）：插銷原點 = p0 + 30U + |v0|·V
      const hV = Math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1]) || 1, v0 = near(hV, 75, 2) ? 35 : 40;
      const U = [(p[1][0] - p[0][0]) / 60, (p[1][1] - p[0][1]) / 60], V = [(p[3][0] - p[0][0]) / hV, (p[3][1] - p[0][1]) / hV], O = [p[0][0] + 30 * U[0] + v0 * V[0], p[0][1] + 30 * U[1] + v0 * V[1]];
      put('DIAG', 'FW-CORNER', [U[0], U[1], V[0], V[1], O[0], O[1]]);
      all.filter((q) => has(q, 'diagseat') && q.tagName === 'polygon' && !used.has(q)).forEach((q) => { const c = ctr(polyPts(svg, q)); if (Math.hypot(c[0] - O[0], c[1] - O[1]) < 280) used.add(q); });
      all.filter((q) => q.tagName === 'circle' && has(q, 'seat90hole') && !used.has(q)).forEach((q) => { const r = boxOf(svg, q); if (r && Math.hypot(r.cx - O[0], r.cy - O[1]) < 3) used.add(q); });
    });
    // ---- 槽鋼 75×40（公司圖 GB-75…蜂巢鋼用）
    const nearBox = (b) => priBoxes.concat(cls('conn').map((q) => boxOf(svg, q)).filter(Boolean)).sort((p, r) => Math.hypot(p.cx - b.cx, p.cy - b.cy) - Math.hypot(r.cx - b.cx, r.cy - b.cy))[0];
    cls('chan').forEach((el) => {
      if (el.tagName === 'polygon') { // 平面 C 斷面
        const p = polyPts(svg, el); if (p.length !== 8 || !use('CHE')) return;
        const A2 = [(p[1][0] - p[0][0]) / 40, (p[1][1] - p[0][1]) / 40], W2 = [(p[7][0] - p[0][0]) / 75, (p[7][1] - p[0][1]) / 75], O = [(p[0][0] + p[7][0]) / 2, (p[0][1] + p[7][1]) / 2];
        put('CHE', 'FW-CHANNEL', [A2[0], A2[1], W2[0], W2[1], O[0], O[1]]); used.add(el); return;
      }
      if (el.tagName !== 'rect') return;
      const b = boxOf(svg, el); if (!b) return;
      const horiz = b.w >= b.h, Lt = horiz ? b.w : b.h, S = horiz ? b.h : b.w;
      if (Lt >= 250) {
        if (near(S, 75, 4)) { const name = lenBlock(defs, 'CHF', Lt); if (!name) return; put(name, 'FW-CHANNEL', horiz ? Maff(1, 0, 0, 1, b.x0, b.cy) : Maff(0, 1, 1, 0, b.cx, b.y0)); used.add(el); all.filter((q) => q.tagName === 'circle' && has(q, 'bbhole') && !used.has(q) && near(+q.getAttribute('r'), 10.5, 1)).forEach((q) => { if (inside(b, q, 0)) used.add(q); }); }
        else if (near(S, 40, 4)) {
          const name = lenBlock(defs, 'CHT', Lt); if (!name) return; const q = nearBox(b);
          // 腹板背面（局部 y = 0）朝向蜂巢鋼／連接器
          if (horiz) { const dn = q && q.cy > b.cy; put(name, 'FW-CHANNEL', Maff(1, 0, 0, dn ? -1 : 1, b.x0, dn ? b.y1 : b.y0)); }
          else { const rt = q && q.cx > b.cx; put(name, 'FW-CHANNEL', Maff(0, 1, rt ? -1 : 1, 0, rt ? b.x1 : b.x0, b.y0)); }
          used.add(el);
        }
      } else if (((near(b.w, 75, 4) && near(b.h, 40, 4)) || (near(b.w, 40, 4) && near(b.h, 75, 4))) && use('CHE')) {
        const q = nearBox(b), wide = b.w > b.h;
        // 斷面：腹板（局部 x = 0）貼蜂巢鋼端板
        if (wide) { const dn = q && q.cy > b.cy; put('CHE', 'FW-CHANNEL', dn ? Maff(0, -1, 1, 0, b.cx, b.y1) : Maff(0, 1, 1, 0, b.cx, b.y0)); }
        else { const rt = q && q.cx > b.cx; put('CHE', 'FW-CHANNEL', rt ? Maff(-1, 0, 0, 1, b.x1, b.cy) : Maff(1, 0, 0, 1, b.x0, b.cy)); }
        used.add(el);
      }
    });
    return { ins, used };
  }

  /** 圖塊插入（局部 → SVG 仿射 M，再轉 DXF：y 反向＋偏移）→ INSERT 參數 */
  function toInsert(it, ox, oy) {
    const [a, b, c, d, e, f2] = it.M;
    const A = a, B = -b, C = c, D = -d, det = A * D - B * C, sx = Math.hypot(A, B), sy = Math.hypot(C, D);
    const rot = det >= 0 ? Math.atan2(B, A) : Math.atan2(-B, -A);
    return { t: 'INSERT', layer: it.layer, name: it.name, p: [e + ox, -f2 + oy], sx: det >= 0 ? sx : -sx, sy, rot: rot * 180 / Math.PI };
  }

  /** 公司圖框：依全部圖元範圍選標準比例，圖框置中包住圖面，標題欄屬性填入 meta.frameVals（比例自動） */
  const SCALES = [1, 2, 5, 10, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000];
  function frame(ents, meta, FR) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const ext = (p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); };
    ents.forEach((e) => {
      if (e.t === 'CIRCLE') { ext([e.c[0] - e.r, e.c[1] - e.r]); ext([e.c[0] + e.r, e.c[1] + e.r]); }
      else if (e.t === 'TEXT') { ext(e.p); ext([e.p[0] + e.s.length * e.h * 0.9, e.p[1] + e.h]); }
      else if (e.p) (Array.isArray(e.p[0]) ? e.p.forEach(ext) : ext(e.p));
    });
    const F = FR.F, d = F.draw, mg = 4, aw = d[2] - d[0] - 2 * mg, ah = d[3] - d[1] - 2 * mg;
    const need = Math.max((x1 - x0) / aw, (y1 - y0) / ah);
    const S = SCALES.find((v) => v >= need) || Math.ceil(need / 500) * 500;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, fx = cx - ((d[0] + d[2]) / 2) * S, fy = cy - ((d[1] + d[3]) / 2) * S;
    const vals = { ...meta.frameVals, 比例: `1:${S}` };
    const attribs = Object.entries(F.fields).map(([k, a]) => ({ tag: FR.FIELDS[k], v: vals[k] == null ? '' : String(vals[k]), p: [fx + a[0] * S, fy + a[1] * S], h: a[2] * S, ha: a[3], va: a[4] }));
    meta.frame = { name: 'SUCOOT_FRAME_A3', F, tags: FR.FIELDS };
    meta.frameScale = S;
    ents.push({ t: 'INSERT', layer: 'FW-FRAME', name: 'SUCOOT_FRAME_A3', p: [fx, fy], sx: S, sy: S, rot: 0, attribs });
    meta.frameExt = [fx, fy, fx + F.w * S, fy + F.h * S];
  }

  function build(views, meta) {
    const boxes = views.map((v) => { const vb = v.svg.viewBox.baseVal; return { v, x: vb.x, y: vb.y, w: vb.width, h: vb.height }; });
    const gap = Math.max(...boxes.map((b) => Math.max(b.w, b.h))) * 0.08;
    const top = boxes.filter((b) => !b.v.below), below = boxes.filter((b) => b.v.below);
    const rowH = Math.max(0, ...top.map((b) => b.h));
    let ents = [], cx = 0;
    // DXF y = −(SVG y − 視框上緣) + 列偏移：第一列上緣在 y = 0
    const defs = {};
    const one = (b, ox, oy) => {
      const bk = blockify(b.v.svg, defs, meta && meta.model);
      ents = ents.concat(collect(b.v.svg, ox, oy, bk.used), bk.ins.map((it) => toInsert(it, ox, oy)));
    };
    top.forEach((b) => { one(b, cx - b.x, b.y); cx += b.w + gap; });
    cx = 0;
    below.forEach((b) => { one(b, cx - b.x, b.y - rowH - gap); cx += b.w + gap; });
    meta = { ...(meta || {}), blockDefs: defs };
    // 圖面說明
    const lines = (meta && meta.lines) || [];
    const th = Math.max(80, rowH / 60);
    let ty = -rowH - gap - Math.max(0, ...below.map((b) => b.h)) - gap;
    lines.forEach((s) => { ents.push({ t: 'TEXT', layer: 'FW-NOTE', p: [0, ty], h: th, s, rot: 0, just: 0 }); ty -= th * 1.6; });
    ents.push({ t: 'TEXT', layer: 'FW-NOTE', p: [0, ty], h: th * 0.8, s: '圖層說明：', rot: 0, just: 0 });
    for (let i = 0; i < LAYERS.length; i += 3) { ty -= th * 1.3; ents.push({ t: 'TEXT', layer: 'FW-NOTE', p: [0, ty], h: th * 0.7, s: LAYERS.slice(i, i + 3).map((l) => `${l[0]}＝${l[3]}`).join('　　'), rot: 0, just: 0 }); }
    const FR = root.FormworkFrame;
    if (FR && FR.ok && meta.frameVals) frame(ents, meta, FR);
    return write(ents, meta);
  }

  const api = { build, write, collect, LAYERS, esc };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FormworkDxf = api;
})(typeof self !== 'undefined' ? self : this);
