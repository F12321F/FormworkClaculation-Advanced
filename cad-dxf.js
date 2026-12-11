/**
 * CAD 輸出（DXF R12，單位 mm，1:1）
 * 由 App 畫面上的立面、斷面、平面圖（SVG，座標即 mm）轉為 DXF，依構件類別分圖層。
 * 構件外形依公司 CAD 圖塊實測尺寸繪製（不內嵌原始圖塊）。
 * 中文以 \U+XXXX 表示，AutoCAD 可正確顯示（字型 STYLE「CHT」）。
 */
(function (root) {
  'use strict';

  // SVG class → 圖層（ASCII 名稱，AutoCAD 相容）與顏色（ACI）、線型
  const LAYERS = [
    ['FW-PLY', 30, 'CONTINUOUS', '合板', ['ply', 'plyt']],
    ['FW-TOPBEAM', 4, 'CONTINUOUS', '次墊條／上頂樑', ['sec', 'tbs', 'tbring', 'tbhole', 'tbslot']],
    ['FW-BASEBEAM', 5, 'CONTINUOUS', '主墊條／蜂巢鋼', ['pri', 'priend', 'splice', 'bbslot', 'bbplate', 'bbring', 'bbhole', 'bbpin', 'bbstiff']],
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
  function collect(svg, ox, oy) {
    const ents = [];
    const rootM = svg.getScreenCTM();
    if (!rootM) return ents;
    const inv = rootM.inverse();
    // bbgap 為白色遮罩（蜂巢鋼中央縫留白），CAD 不需要；tbin 為上頂樑斷面底色
    const skip = (el) => el.closest('defs, pattern, .wm, .hits, .marks, title, clipPath, mask, .selbox, .selline, .bbgap, .tbin, .grid, .axis, .area, .hydro');
    const P = (m, x, y) => { const p = svg.createSVGPoint(); p.x = x; p.y = y; const q = p.matrixTransform(m); return [q.x + ox, -q.y + oy]; };
    svg.querySelectorAll('line, rect, circle, ellipse, polyline, polygon, text').forEach((el) => {
      if (skip(el)) return;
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
    g(0, 'SECTION'); g(2, 'BLOCKS'); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'ENTITIES');
    ents.forEach((e) => {
      if (e.t === 'LINE') {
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
  function build(views, meta) {
    const boxes = views.map((v) => { const vb = v.svg.viewBox.baseVal; return { v, x: vb.x, y: vb.y, w: vb.width, h: vb.height }; });
    const gap = Math.max(...boxes.map((b) => Math.max(b.w, b.h))) * 0.08;
    const top = boxes.filter((b) => !b.v.below), below = boxes.filter((b) => b.v.below);
    const rowH = Math.max(0, ...top.map((b) => b.h));
    let ents = [], cx = 0;
    // DXF y = −(SVG y − 視框上緣) + 列偏移：第一列上緣在 y = 0
    top.forEach((b) => { ents = ents.concat(collect(b.v.svg, cx - b.x, b.y)); cx += b.w + gap; });
    cx = 0;
    below.forEach((b) => { ents = ents.concat(collect(b.v.svg, cx - b.x, b.y - rowH - gap)); cx += b.w + gap; });
    // 圖面說明
    const lines = (meta && meta.lines) || [];
    const th = Math.max(80, rowH / 60);
    let ty = -rowH - gap - Math.max(0, ...below.map((b) => b.h)) - gap;
    lines.forEach((s) => { ents.push({ t: 'TEXT', layer: 'FW-NOTE', p: [0, ty], h: th, s, rot: 0, just: 0 }); ty -= th * 1.6; });
    ents.push({ t: 'TEXT', layer: 'FW-NOTE', p: [0, ty], h: th * 0.8, s: '圖層說明：', rot: 0, just: 0 });
    for (let i = 0; i < LAYERS.length; i += 3) { ty -= th * 1.3; ents.push({ t: 'TEXT', layer: 'FW-NOTE', p: [0, ty], h: th * 0.7, s: LAYERS.slice(i, i + 3).map((l) => `${l[0]}＝${l[3]}`).join('　　'), rot: 0, just: 0 }); }
    return write(ents, meta);
  }

  const api = { build, write, collect, LAYERS, esc };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FormworkDxf = api;
})(typeof self !== 'undefined' ? self : this);
