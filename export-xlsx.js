/**
 * Excel 匯出（純前端，ExcelJS）：內容與「輸出 PDF」完全相同
 *   依輸出 PDF 勾選（計算書／配置圖／數量表）取得同一批 A4 頁面，逐頁依實際排版位置轉成儲存格：
 *   - 文字區塊、表格儲存格 → 合併儲存格（字型、粗體、上下標、顏色、底色、框線、換行位置同 PDF）
 *   - 配置圖、剪力／彎矩／變形圖、斷面圖、附件原件 → 圖片（同位置、同大小）
 *   - 浮水印 → 透明圖層；每頁 A4 一頁，分頁位置同 PDF（邊界 0、縮放至頁寬）
 *   欄寬 1 mm 格線，列高依各頁元素上下緣切分。
 */
(function (root) {
  'use strict';
  const MM = 96 / 25.4;                 // px / mm（CSS 96 dpi）
  const PT = 72 / 25.4;                 // pt / mm
  const SNAP = 0.5;                     // 列切分精度 mm
  const RASTER = 2.5;                   // 圖片解析度倍率

  // ------------------------------------------------------------ 載入函式庫、圖片資料
  const loadScript = (src) => new Promise((ok, ng) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ng(new Error('無法載入 ' + src)); document.head.appendChild(s); });
  async function ensureLibs() {
    if (!root.ExcelJS) await loadScript('vendor/exceljs.min.js');
    if (!root.__ATT_DATA) await loadScript('assets/book/att-data.js');
  }

  // ------------------------------------------------------------ 顏色、字型
  const argb = (css) => {
    const m = /rgba?\(([^)]+)\)/.exec(css || ''); if (!m) return null;
    const p = m[1].split(',').map((x) => parseFloat(x)); if (p.length > 3 && p[3] === 0) return null;
    const a = p.length > 3 ? p[3] : 1;
    const c = p.slice(0, 3).map((v) => Math.round(v * a + 255 * (1 - a))); // 半透明先與白色混合
    return 'FF' + c.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  const fontName = (ff) => (/sans|system-ui|JhengHei|Arial|Helvetica/i.test(ff.split(',')[0]) ? 'Microsoft JhengHei' : '新細明體');

  // ------------------------------------------------------------ 圖片轉 PNG（SVG 須內嵌計算後樣式）
  const SVG_PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-size', 'font-weight', 'font-family', 'text-anchor', 'dominant-baseline', 'visibility', 'display'];
  function svgString(svg) {
    const cl = svg.cloneNode(true), src = [svg, ...svg.querySelectorAll('*')], dst = [cl, ...cl.querySelectorAll('*')];
    src.forEach((el, i) => {
      const cs = getComputedStyle(el), d = dst[i];
      d.removeAttribute('class');
      d.setAttribute('style', SVG_PROPS.map((k) => `${k}:${cs.getPropertyValue(k)}`).join(';'));
      if (cs.getPropertyValue('vector-effect') === 'non-scaling-stroke') d.setAttribute('vector-effect', 'non-scaling-stroke');
    });
    const r = svg.getBoundingClientRect();
    cl.setAttribute('width', r.width); cl.setAttribute('height', r.height);
    cl.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); cl.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    return new XMLSerializer().serializeToString(cl);
  }
  const imgLoad = (src) => new Promise((ok, ng) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ng(new Error('圖片載入失敗')); im.src = src; });
  async function rasterSvg(svg, wpx, hpx) {
    const im = await imgLoad('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgString(svg)));
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(wpx * RASTER)); cv.height = Math.max(1, Math.round(hpx * RASTER));
    const g = cv.getContext('2d');
    // 大張配置圖以 JPEG（白底）壓縮檔案大小；小圖（剪力／彎矩／變形圖）維持 PNG
    const big = wpx * hpx > 300 * 300;
    if (big) { g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); }
    g.drawImage(im, 0, 0, cv.width, cv.height);
    return big ? cv.toDataURL('image/jpeg', 0.9) : cv.toDataURL('image/png');
  }
  function imgData(img) {
    const key = img.getAttribute('src');
    if (root.__ATT_DATA && root.__ATT_DATA[key]) return root.__ATT_DATA[key];
    if (/^data:/.test(key)) return key;
    try { const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight; cv.getContext('2d').drawImage(img, 0, 0); return cv.toDataURL('image/png'); } catch (e) { return null; }
  }
  /** 浮水印：與頁面相同之平鋪圖樣，畫成透明 PNG */
  async function rasterWatermark(el, wmm, hmm) {
    const cs = getComputedStyle(el), m = /url\("?(.*?)"?\)$/.exec(cs.backgroundImage);
    if (!m) return null;
    const tile = await imgLoad(m[1].replace(/\\"/g, '"'));
    const sz = cs.backgroundSize.split(' ').map((v) => parseFloat(v) / MM);
    const k = 2, cv = document.createElement('canvas'); cv.width = Math.round(wmm * MM * k); cv.height = Math.round(hmm * MM * k);
    const g = cv.getContext('2d'); g.globalAlpha = parseFloat(cs.opacity) || 0.06;
    const tw = sz[0] * MM * k, th = (sz[1] || sz[0]) * MM * k;
    for (let y = 0; y < cv.height; y += th) for (let x = 0; x < cv.width; x += tw) g.drawImage(tile, x, y, tw, th);
    return cv.toDataURL('image/png');
  }

  // ------------------------------------------------------------ 版面擷取
  const INLINE = new Set(['inline', 'inline-block', 'inline-flex', 'contents', 'none']);
  const isInline = (n) => n.nodeType === 3 || (n.nodeType === 1 && (n.tagName === 'BR' || (INLINE.has(getComputedStyle(n).display) && !/^(IMG|svg|TABLE)$/i.test(n.tagName) && !n.querySelector('img,svg,table'))));
  const visible = (el) => { const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden'; };

  /** 依實際換行拆成文字段（rich text runs），換行處插入 \n */
  function runsOf(el) {
    const runs = []; let lastTop = null, lastBr = false;
    const push = (text, cs, va) => {
      const fw = parseInt(cs.fontWeight, 10) >= 600 || cs.fontWeight === 'bold';
      const font = { name: fontName(cs.fontFamily), size: Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2, bold: fw, italic: cs.fontStyle === 'italic' };
      const col = argb(cs.color); if (col && col !== 'FF111111' && col !== 'FF000000') font.color = { argb: col };
      if (va) font.vertAlign = va;
      if (cs.textDecorationLine && cs.textDecorationLine.includes('underline')) font.underline = true;
      const prev = runs[runs.length - 1];
      if (prev && JSON.stringify(prev.font) === JSON.stringify(font)) prev.text += text; else runs.push({ text, font });
    };
    const walk = (n, va) => {
      if (n.nodeType === 3) {
        const t = n.textContent; if (!t.trim() && !runs.length) return;
        const cs = getComputedStyle(n.parentElement), rg = document.createRange(); let buf = '';
        for (let i = 0; i < t.length; i++) {
          const ch = t[i]; if (/\s/.test(ch) && (/\s$/.test(buf) || (!buf && runs.length && /[\s\n]$/.test(runs[runs.length - 1].text)))) continue;
          rg.setStart(n, i); rg.setEnd(n, i + 1);
          const r = rg.getClientRects()[0];
          if (r && r.width > 0) {
            if (lastTop != null && r.top > lastTop + r.height * 0.6) {
              if (!lastBr) { buf = buf.replace(/\s+$/, ''); if (buf) push(buf, cs, va); buf = ''; push('\n', cs, va); }
              lastTop = r.top;
            } else if (lastTop == null) lastTop = r.top;
            lastBr = false;
          }
          buf += /\s/.test(ch) ? ' ' : ch;
        }
        if (buf) push(buf, cs, va);
        return;
      }
      if (n.nodeType !== 1 || !visible(n)) return;
      if (n.tagName === 'BR') { push('\n', getComputedStyle(n.parentElement), va); lastBr = true; lastTop = null; return; }
      const v = n.tagName === 'SUB' ? 'subscript' : n.tagName === 'SUP' ? 'superscript' : va;
      const cs = getComputedStyle(n);
      if (cs.display === 'inline-block' && parseFloat(cs.paddingLeft) > 8) push('　'.repeat(Math.round(parseFloat(cs.paddingLeft) / parseFloat(cs.fontSize))), cs, v);
      n.childNodes.forEach((c) => walk(c, v));
    };
    // 段落首行縮排
    const ti = parseFloat(getComputedStyle(el).textIndent) || 0;
    if (ti > 4) push('　'.repeat(Math.round(ti / parseFloat(getComputedStyle(el).fontSize))), getComputedStyle(el), null);
    el.childNodes.forEach((c) => walk(c, null));
    while (runs.length && !runs[runs.length - 1].text.trim()) runs.pop();
    if (runs.length) runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/[ \n]+$/, '');
    if (runs.length && !ti) { while (runs.length && !runs[0].text.trim()) runs.shift(); if (runs.length) runs[0].text = runs[0].text.replace(/^[ \n]+/, ''); }
    return runs;
  }

  function borderOf(cs) {
    const b = {};
    ['top', 'right', 'bottom', 'left'].forEach((s) => {
      const w = parseFloat(cs.getPropertyValue(`border-${s}-width`)), st = cs.getPropertyValue(`border-${s}-style`);
      if (w > 0 && st !== 'none' && st !== 'hidden') {
        const col = argb(cs.getPropertyValue(`border-${s}-color`)) || 'FF000000';
        b[s] = { style: st === 'dotted' ? 'dotted' : st === 'dashed' ? 'dashed' : w >= 3 ? 'thick' : w >= 1.8 ? 'medium' : 'thin', color: { argb: col } };
      }
    });
    return Object.keys(b).length ? b : null;
  }

  let WMC = {}, IMC = new Map(); // 浮水印、圖片快取（同一圖只嵌入一次）
  /** 擷取一頁：文字框、圖片、框線／底色框（mm，相對頁左上） */
  async function capture(page) {
    const P = page.getBoundingClientRect();
    const box = (r) => ({ x0: (r.left - P.left) / MM, y0: (r.top - P.top) / MM, x1: (r.right - P.left) / MM, y1: (r.bottom - P.top) / MM });
    const texts = [], pics = [], frames = [];
    const wm = page.querySelector(':scope > .wm-sheet');
    if (wm && visible(wm)) { const k = `${Math.round(P.width)}x${Math.round(P.height)}`; WMC[k] = WMC[k] || await rasterWatermark(wm, P.width / MM, P.height / MM); if (WMC[k]) pics.push({ x0: 0, y0: 0, x1: P.width / MM, y1: P.height / MM, data: WMC[k], wm: true }); }
    const deco = (el, b, leaf) => {
      const cs = getComputedStyle(el), bd = borderOf(cs), fill = argb(cs.backgroundColor);
      if (leaf) return { border: bd, fill };
      if (bd || (fill && fill !== 'FFFFFFFF')) frames.push({ ...b, border: bd, fill });
      return null;
    };
    const textBox = (el, b, d) => { const cs = getComputedStyle(el); texts.push({ ...b, runs: runsOf(el), align: cs.textAlign, valign: cs.verticalAlign === 'middle' ? 'middle' : 'top', ...d, pad: parseFloat(cs.paddingLeft) / MM }); };
    const visit = async (el) => {
      if (!visible(el) || el.classList.contains('wm-sheet')) return;
      const r = el.getBoundingClientRect(); if (r.width < 0.5 || r.height < 0.5) return;
      const b = box(r), tag = el.tagName;
      if (tag === 'IMG') { const d = imgData(el); if (d) pics.push({ ...b, data: d }); return; }
      if (tag.toLowerCase() === 'svg') { pics.push({ ...b, data: await rasterSvg(el, r.width, r.height) }); return; }
      if (tag === 'TABLE') {
        deco(el, b, false);
        for (const row of el.rows) for (const c of row.cells) {
          const cb = box(c.getBoundingClientRect());
          textBox(c, cb, deco(c, cb, true));
          for (const im of c.querySelectorAll('img,svg')) await visit(im);
        }
        return;
      }
      const kids = Array.from(el.childNodes).filter((n) => !(n.nodeType === 3 && !n.textContent.trim()));
      if (kids.every(isInline)) {
        if (/\S/.test(el.textContent)) textBox(el, b, deco(el, b, true)); else deco(el, b, false);
        return;
      }
      deco(el, b, false);
      for (const k of kids) if (k.nodeType === 1) await visit(k);
    };
    for (const k of page.children) await visit(k);
    return { w: P.width / MM, h: P.height / MM, texts, pics, frames };
  }

  // ------------------------------------------------------------ 寫入工作表
  function sheetFor(wb, name, land) {
    const ws = wb.addWorksheet(name, {
      views: [{ showGridLines: false }],
      pageSetup: { paperSize: 9, orientation: land ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
        margins: { left: 0, right: 0, top: 0, bottom: 0, header: 0, footer: 0 } },
    });
    const W = land ? 297 : 210;
    for (let c = 1; c <= W; c++) ws.getColumn(c).width = MM / 7; // 1 mm（Calibri 11 最大數字寬 7 px：px ≈ 7 × width）
    return { ws, row: 1, W };
  }

  function writePage(wb, S, pg) {
    const { ws } = S;
    const H = pg.h - 0.6, sn = (v) => Math.max(0, Math.min(H, Math.round(v / SNAP) * SNAP)); // 每頁略小於 A4，避免列印時多出空白頁
    const ys = new Set([0, sn(H)]);
    [...pg.texts, ...pg.pics.filter((p) => !p.wm), ...pg.frames].forEach((b) => { ys.add(sn(b.y0)); ys.add(sn(b.y1)); });
    let edges = [...ys].sort((a, b) => a - b);
    const MAXR = 400 / PT, ex = [edges[0]]; // 單列不得超過 409 pt
    for (let i = 1; i < edges.length; i++) { const a = ex[ex.length - 1], b = edges[i], n = Math.ceil((b - a) / MAXR); for (let k = 1; k <= n; k++) ex.push(a + (b - a) * k / n); }
    edges = ex.filter((v, i, a) => i === 0 || v - a[i - 1] > 1e-6);
    const r0 = S.row;
    edges.slice(1).forEach((y, i) => { ws.getRow(r0 + i).height = (y - edges[i]) * PT; });
    const idx = (y) => { const v = sn(y); let bi = 0; edges.forEach((e, k) => { if (Math.abs(e - v) < Math.abs(edges[bi] - v)) bi = k; }); return bi; };
    const rowOf = (y) => r0 + idx(y);
    const colOf = (x) => Math.max(1, Math.min(S.W + 1, Math.round(x) + 1));
    const used = new Set(), key = (r, c) => r * 1000 + c;
    const free = (ra, rb, ca, cb) => { for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) if (used.has(key(r, c))) return false; return true; };
    const take = (ra, rb, ca, cb) => { for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) used.add(key(r, c)); };
    const edgeBorder = (ra, rb, ca, cb, bd) => {
      if (!bd) return;
      for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) {
        const e = {};
        if (bd.top && r === ra) e.top = bd.top; if (bd.bottom && r === rb) e.bottom = bd.bottom;
        if (bd.left && c === ca) e.left = bd.left; if (bd.right && c === cb) e.right = bd.right;
        if (Object.keys(e).length) { const cell = ws.getCell(r, c); cell.border = { ...(cell.border || {}), ...e }; }
      }
    };
    const fillRange = (ra, rb, ca, cb, fill) => { if (!fill || fill === 'FFFFFFFF') return; for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) ws.getCell(r, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }; };
    pg.frames.forEach((f) => { const ra = rowOf(f.y0), rb = rowOf(f.y1) - 1, ca = colOf(f.x0), cb = colOf(f.x1) - 1; if (rb < ra || cb < ca) return; fillRange(ra, rb, ca, cb, f.fill); edgeBorder(ra, rb, ca, cb, f.border); });
    // 先配置所有文字框（原尺寸），再讓單行文字向空格延伸（避免 Excel 字寬較寬時截斷），最後寫入
    const placed = [];
    pg.texts.forEach((t) => {
      const ra = rowOf(t.y0); let ca = colOf(t.x0), rb = Math.max(ra, rowOf(t.y1) - 1), cb = Math.max(ca, colOf(t.x1) - 1);
      if (!free(ra, rb, ca, cb)) { while (rb > ra && !free(ra, rb, ca, cb)) rb--; while (cb > ca && !free(ra, rb, ca, cb)) cb--; if (!free(ra, rb, ca, cb)) return; }
      take(ra, rb, ca, cb);
      placed.push({ t, ra, rb, ca, cb, one: t.runs.length && !t.runs.some((r) => r.text.includes('\n')) && !t.border && !t.fill });
    });
    placed.forEach((q) => {
      if (!q.one) return;
      const al0 = q.t.align === 'center' ? 'c' : q.t.align === 'right' || q.t.align === 'end' ? 'r' : 'l';
      for (let n = 0; n < 30; n++) {
        const gl = al0 !== 'l' && q.ca > 1 && free(q.ra, q.rb, q.ca - 1, q.ca - 1), gr = al0 !== 'r' && q.cb < S.W && free(q.ra, q.rb, q.cb + 1, q.cb + 1);
        if (al0 === 'c' && !(gl && gr)) break;
        if (gl) { q.ca--; take(q.ra, q.rb, q.ca, q.ca); } if (gr) { q.cb++; take(q.ra, q.rb, q.cb, q.cb); }
        if (!gl && !gr) break;
      }
    });
    placed.forEach(({ t, ra, rb, ca, cb, one }) => {
      fillRange(ra, rb, ca, cb, t.fill); edgeBorder(ra, rb, ca, cb, t.border);
      if (rb > ra || cb > ca) ws.mergeCells(ra, ca, rb, cb);
      const cell = ws.getCell(ra, ca);
      if (t.runs.length) { cell.value = t.runs.length === 1 ? t.runs[0].text : { richText: t.runs }; cell.font = t.runs[0].font; }
      const al = t.align === 'center' ? 'center' : t.align === 'right' || t.align === 'end' ? 'right' : 'left';
      cell.alignment = { horizontal: al, vertical: t.valign, wrapText: !one };
    });
    const fr = (y) => { const v = Math.max(0, Math.min(H, y)); let i = 0; while (i < edges.length - 2 && edges[i + 1] <= v) i++; const h = edges[i + 1] - edges[i] || 1; return r0 - 1 + i + (v - edges[i]) / h; };
    pg.pics.forEach((p) => {
      const m = /^data:image\/(\w+);base64,(.*)$/.exec(p.data); if (!m) return;
      let id = IMC.get(p.data);
      if (id == null) { id = wb.addImage({ base64: m[2], extension: m[1] === 'jpg' ? 'jpeg' : m[1] }); IMC.set(p.data, id); }
      const y1 = Math.min(p.y1, H - 1.5); // 不超出本頁（否則列印多出空白頁）
      ws.addImage(id, { tl: { col: Math.max(0, p.x0), row: fr(p.y0) }, ext: { width: (p.x1 - p.x0) * MM, height: Math.max(1, y1 - p.y0) * MM }, editAs: 'oneCell' });
    });
    if (r0 > 1) ws.getRow(r0 - 1).addPageBreak(); // 分頁加在頁與頁之間（最後一頁後不加，避免多出空白頁）
    S.row = r0 + edges.length - 1;
  }

  /** nodes：輸出 PDF 之頁面節點（.a4 計算書／數量表頁、.dpage 配置圖頁），與預覽、列印相同 */
  async function exportPages(nodes, fname, onProgress) {
    await ensureLibs();
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:-30000px;top:0;';
    document.body.appendChild(host);
    nodes.forEach((n) => host.appendChild(n));
    try {
      await Promise.all(Array.from(host.querySelectorAll('img')).map((im) => (im.complete ? 0 : new Promise((ok) => { im.onload = im.onerror = ok; }))));
      WMC = {}; IMC = new Map();
      const wb = new root.ExcelJS.Workbook();
      wb.creator = 'SUCOOT 模板設計'; wb.created = new Date();
      const sheets = {}; let k = 0, dwgN = 0;
      for (const n of nodes) {
        const kind = n.classList.contains('dpage') ? 'dwg' : n.dataset.out === 'bom' ? 'bom' : 'book';
        const key = kind === 'dwg' ? `dwg${++dwgN}` : kind;
        if (!sheets[key]) sheets[key] = sheetFor(wb, kind === 'book' ? '計算書' : kind === 'bom' ? '數量表' : `配置圖${dwgN}`, n.classList.contains('land'));
        writePage(wb, sheets[key], await capture(n));
        const S = sheets[key]; S.ws.pageSetup.printArea = `A1:${S.ws.getColumn(S.W).letter}${S.row - 1}`; // 列印範圍固定為整張 A4（否則只印有內容之欄並置中）
        if (onProgress) onProgress(++k, nodes.length);
      }
      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = fname; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return { pages: nodes.length, size: buf.byteLength };
    } finally { host.remove(); }
  }

  root.FormworkXlsx = { exportPages };
})(typeof self !== 'undefined' ? self : this);
