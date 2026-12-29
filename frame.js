/**
 * 公司圖框（私有）：assets/cad/frame.js 之 self.__CAD_FRAME（A3 橫式 420×297 mm，由 tools/build-frame.py 產生）
 * - svg(vals)：整張圖框 SVG（viewBox 0 0 420 297），標題欄填入欄位值；PDF 配置圖頁用
 * - FIELDS：欄位名 → DXF 屬性標籤（ASCII）
 * 欄位：工程名稱、客戶、圖名、繪圖、校核、日期、單位、圖號、版次、比例
 */
(function (root) {
  'use strict';
  const F = root.__CAD_FRAME || null;
  const FIELDS = { 工程名稱: 'PROJECT', 客戶: 'CLIENT', 圖名: 'TITLE', 繪圖: 'DRAWN', 校核: 'CHECKED', 日期: 'DATE', 單位: 'UNIT', 圖號: 'DWGNO', 版次: 'REV', 比例: 'SCALE' };
  // 各欄可用寬度（mm，圖框座標），超出時壓縮字距
  const MAXW = { 工程名稱: 82, 客戶: 26, 圖名: 55, 繪圖: 11, 校核: 30, 日期: 11, 單位: 9, 圖號: 30, 版次: 9, 比例: 9 };
  const FAM = { kai: "'DFKai-SB','BiauKai','KaiTi','Kaiti TC','標楷體',serif", arial: "Arial,'Helvetica Neue',sans-serif", times: "'Times New Roman',Times,serif" };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cjk = (s) => /[\u3000-\u9fff\uff00-\uffef]/.test(s);
  // CAD 字高（大寫字母高）→ SVG font-size
  const fsOf = (h, s) => h * (cjk(s) ? 1.12 : 1.38);
  const estW = (s, fs) => [...String(s)].reduce((w, ch) => w + (cjk(ch) ? fs : /[A-Z0-9]/.test(ch) ? fs * 0.64 : fs * 0.52), 0);
  const ANCH = ['start', 'middle', 'end'];
  const BASE = ['alphabetic', 'text-after-edge', 'central', 'hanging'];

  function txt(x, y, h, rot, s, ha, va, font, wf, maxW) {
    const fs = fsOf(h, s), Y = 297 - y;
    const w = estW(s, fs) * (wf || 1);
    const fit = maxW && w > maxW ? ` textLength="${maxW.toFixed(2)}" lengthAdjust="spacingAndGlyphs"` : '';
    const tf = [rot ? `rotate(${-rot} ${x} ${Y})` : '', wf && Math.abs(wf - 1) > 0.01 ? `translate(${x} ${Y}) scale(${wf} 1) translate(${-x} ${-Y})` : ''].filter(Boolean).join(' ');
    return `<text x="${x}" y="${Y}" font-size="${fs.toFixed(2)}" font-family="${FAM[font] || FAM.arial}" text-anchor="${ANCH[ha] || 'start'}" dominant-baseline="${BASE[va] || 'alphabetic'}"${tf ? ` transform="${tf}"` : ''}${fit}>${esc(s)}</text>`;
  }

  function svg(vals) {
    if (!F) return '';
    let s = `<g class="tframe" fill="#000" stroke="none">`;
    s += F.solids.map((t) => `<path d="M${t[0]} ${297 - t[1]}L${t[2]} ${297 - t[3]}L${t[4]} ${297 - t[5]}Z" stroke="#000" stroke-width=".05"/>`).join('');
    s += `<g stroke="#000" stroke-width=".25" fill="none">${F.lines.map((l) => `<line x1="${l[0]}" y1="${297 - l[1]}" x2="${l[2]}" y2="${297 - l[3]}"/>`).join('')}</g>`;
    s += F.texts.map((t) => txt(t[0], t[1], t[2], t[3], t[4], t[5], t[6], t[7], t[8])).join('');
    Object.entries(F.fields).forEach(([k, f]) => {
      const v = vals && vals[k] != null ? String(vals[k]) : '';
      if (v) s += txt(f[0], f[1], f[2], 0, v, f[3], f[4], cjk(v) ? 'kai' : 'arial', 1, MAXW[k]);
    });
    return s + '</g>';
  }

  /** 日期 yyyy-mm-dd（或空白＝今天）→ yyyy/mm/dd */
  function date(d) {
    const t = d ? new Date(d + 'T00:00:00') : new Date();
    if (isNaN(t)) return String(d || '');
    return `${t.getFullYear()}/${String(t.getMonth() + 1).padStart(2, '0')}/${String(t.getDate()).padStart(2, '0')}`;
  }

  root.FormworkFrame = { ok: !!F, F, FIELDS, svg, date };
})(typeof self !== 'undefined' ? self : this);
