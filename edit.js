/**
 * 進階版圖面：沿用行動版 draw.js 繪製立面、平面配置圖，再疊上可點選之構件熱區與狀態標示
 * 熱區：<… class="hit" data-k="pri|sec|secline|ply|tie|pritype" data-i data-face data-j data-p>
 */
(function (root) {
  'use strict';
  const DR = root.FormworkDraw;
  const r1 = (v) => Math.round(v * 10) / 10;
  const rect = (x, y, w, h, attrs) => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(Math.max(w, 0))}" height="${r1(Math.max(h, 0))}" ${attrs}/>`;
  const attr = (o) => Object.entries(o).map(([k, v]) => `data-${k}="${v}"`).join(' ');
  const hit = (x, y, w, h, o, title) => rect(x, y, w, h, `class="hit" ${attr(o)}`).replace('/>', `><title>${title || ''}</title></rect>`);
  const COLOR = { ok: '#16a34a', warn: '#d97706', ng: '#dc2626' };

  /** 圖面標註文字（與行動版相同） */
  function names(m) {
    const L = m.L, t = m.t;
    const thkName = t === 18 ? '六分夾板' : t === 15 ? '五分夾板' : '夾板';
    const orientName = m.orient === 'vertical' ? '直放' : '橫放';
    const shortName = (s) => s.name.replace(/（.*）/, '');
    const secPieces = L.sec.pieces.map((l) => (m.secondary.lengths ? `TB${l}` : Math.round(l))).join('+');
    const priPieces = L.pri.pieces.map((l) => (m.primary.lengths ? `BB${l}` : Math.round(l))).join('+');
    return {
      ply: [`${thkName} t=${t}`, `${m.size.w}×${m.size.l}（${orientName}）`],
      sec: [`次墊條 ${shortName(m.secondary)}`, `間距 ≤ ${Math.round(L.s1act)}，長 ${secPieces}`],
      pri: [`主墊條 ${shortName(m.primary)}`, `間距 ≤ ${Math.round(L.s2act)}，長 ${priPieces}`],
      tie: [m.tieOpt ? `螺桿${m.tieOpt.code} Ø${m.tieOpt.dia}` : '繫桿', L.wall ? `每支蜂巢鋼 ${L.levels} 支，長${L.oneSide ? '' : '約'} ${Math.ceil(L.tieLen / 50) * 50}${L.oneSide ? '，內端焊牆內鋼筋' : ''}` : `每層 ${L.tiesPerLevel} 支，長約 ${Math.ceil(L.tieLen / 50) * 50}`],
      nut: m.tieOpt && m.tieOpt.plate ? [`盤帽 ${m.tieOpt.plate.code}`, `${m.tieOpt.thread} Ø${m.tieOpt.dia}，${L.oneSide ? '螺桿外端 1 個' : '螺桿兩端各 1 個'}`] : ['盤帽／螺帽', L.oneSide ? '螺桿外端 1 個' : '螺桿兩端各 1 個'],
      cornerRod: L.corner ? [`角隅斜拉螺桿${m.tieOpt ? ` ${m.tieOpt.code} Ø${m.tieOpt.dia}` : '（五分）'} 長度不拘（約 ${L.corner.rodLen} 以上）`, `每層 2 支，對穿斜拉桿座，兩端${m.tieOpt && m.tieOpt.plate ? `盤帽 ${m.tieOpt.plate.code}` : '盤帽'}`] : null,
      joint: L.joints && L.joints.length ? [`單元續接螺桿${m.tieOpt ? ` ${m.tieOpt.code}` : ''}（長度不拘）`, `每交界 ${L.linkZ.length} 處，穿兩排蜂巢鋼大孔，兩端${m.tieOpt && m.tieOpt.plate ? `盤帽 ${m.tieOpt.plate.code}` : '盤帽'}`] : null,
      base: ['斜撐底座 200×161×10t', '插銷 ×1，膨脹螺絲 by site'],
      seat: ['90° 蜂巢鋼斜撐座', '六角插銷 ×2'],
    };
  }

  function drawCtx(m, swap, noBrace) {
    const inp = m.inp;
    return {
      isWall: m.isWall, B: (swap ? inp.D : inp.B) * 1000, D: (swap ? inp.B : inp.D) * 1000,
      prePour: Math.round((inp.prepour - Math.min(inp.prepour, Math.max(0, inp.prelap || 0))) * 1000), Htotal: inp.htotal * 1000,
      tPly: m.t, dSec: m.secondary.depth, dPri: m.primary.depth, wPri: m.primary.width, names: names(m),
      brace: !noBrace && m.brace && m.brace.top ? { ...m.brace } : null,
      plat: m.plat && m.plat.z.length ? m.plat : null,
    };
  }

  /**
   * 立面圖
   * @param {object} m solve() 結果
   * @param {string} faceKey 'X' | 'Y' | 'W'
   * @param {object} [o] { hits:true, sel }
   */
  function elevation(m, faceKey, o = {}) {
    const L = m.L;
    const fi = Math.max(0, L.faces.findIndex((f) => f.key === faceKey));
    const f = L.faces[fi];
    const Lv = fi === 0 ? L : { ...L, faces: [f, ...L.faces.filter((_, k) => k !== fi)], tieX: L.tieY || L.tieX, tieY: L.tieX };
    const c = drawCtx(m, fi === 1, o.noBrace);
    const title = m.isWall ? '牆模立面配置圖' : `柱模立面配置圖（${f.label}，面寬 ${Math.round(f.width)}）`;
    const ev = DR.elevation(Lv, { ...c, title });
    if (o.hits === false) return ev;
    if (L.wall) return wallElevationHits(m, ev, c, o.sel || {});

    const W = f.width, H = L.H, priLen = L.pri.total, w = m.primary.width;
    const fs = Math.max(W + 2000, c.Htotal) / 52;
    const bx0 = m.isWall ? -(priLen - W) / 2 : W / 2 - priLen / 2;
    const tiesX = m.isWall ? L.tieX : L.tieMode === 'inside' ? Lv.tieX.map((x) => x + m.t) : [W / 2 - L.tieSpan / 2, W / 2 + L.tieSpan / 2];
    const sel = o.sel || {};
    let s = '<g class="hits">';
    // 合板
    let z0 = 0;
    f.grid.rows.forEach((h) => {
      let x0 = 0;
      f.grid.cols.forEach((cw) => { s += hit(x0, -(z0 + h), cw, h, { k: 'ply' }, `合板 ${Math.round(cw)}×${Math.round(h)}`); x0 += cw; });
      z0 += h;
    });
    // 次墊條（各分段）
    const hw = Math.max(50, fs * 0.45);
    f.secX.forEach((x, j) => {
      const dir = x < W / 2 ? 1 : -1;
      L.sec.pieces.forEach((len, p) => {
        const off = (p % 2) * 50 * dir;
        s += hit(x + off - hw / 2, -(L.sec.starts[p] + len), hw, len, { k: 'sec', face: f.key, j, p }, `次墊條 #${j + 1} 第 ${p + 1} 段 ${len}`);
      });
    });
    // 主墊條（各層）
    const hh = Math.max(w, fs * 0.9);
    L.priZ.forEach((z, i) => { s += hit(bx0, -z - hh / 2, priLen, hh, { k: 'pri', i }, `主墊條第 ${i + 1} 層 距底 ${Math.round(z)}（可上下拖曳）`); });
    // 繫桿
    const tr = Math.max(28, fs * 0.25) * 1.8;
    L.priZ.forEach((z) => tiesX.forEach((tx) => { s += `<circle cx="${r1(tx)}" cy="${r1(-z)}" r="${r1(tr)}" class="hit" data-k="tie"><title>繫桿</title></circle>`; }));
    // 柱角斜撐（與 draw.js 相同幾何）
    let braceLine = null;
    if (c.brace && c.brace.wall) {
      const hr = fs * 0.8;
      c.brace.x.forEach((x) => { s += `<circle cx="${r1(x)}" cy="${r1(-c.brace.z)}" r="${r1(hr)}" class="hit basehit" data-k="bracetop"><title>斜撐上端（上下拖曳調整高度）</title></circle>`; });
      if (sel.k === 'brace') c.brace.x.forEach((x) => { s += `<circle cx="${r1(x)}" cy="${r1(-c.brace.z)}" r="${r1(hr)}" class="selbox" pointer-events="none"/>`; });
    } else if (c.brace) {
      const bxA = W + c.dSec + c.dPri, zA = c.brace.z + c.wPri;
      braceLine = [bxA, -zA, bxA + c.brace.d, c.prePour - 100];
      s += `<line x1="${r1(braceLine[0])}" y1="${r1(braceLine[1])}" x2="${r1(braceLine[2])}" y2="${r1(braceLine[3])}" class="hit hitline" data-k="brace" stroke-width="${r1(fs * 0.9)}"><title>柱角斜撐（點選修改）</title></line>`;
      const hb = fs * 0.9;
      s += hit(braceLine[2] - hb, c.prePour - hb, 2 * hb, 2 * hb, { k: 'bracebase' }, '斜撐底座（左右拖曳設定水平距）').replace('class="hit"', 'class="hit basehit"');
    }
    s += '</g>';

    // 狀態標示：各層主墊條左端圓點、高程
    let mk = '<g class="marks" pointer-events="none">';
    (m.levelInfo || []).forEach((li) => {
      const x = Math.min(bx0, 0) - fs * 0.9;
      mk += `<circle cx="${r1(x)}" cy="${r1(-li.z)}" r="${r1(fs * 0.38)}" fill="${COLOR[li.status]}" stroke="#fff" stroke-width="${r1(fs * 0.06)}"/>`;
      mk += `<text x="${r1(x - fs * 0.6)}" y="${r1(-li.z)}" font-size="${r1(fs * 0.62)}" text-anchor="end" dominant-baseline="middle" class="zlbl">z=${Math.round(li.z)}</text>`;
    });
    // 搭接段標示（依規則結果著色）
    (m.rules || []).filter((r) => /^lap\d/.test(r.key)).forEach((r) => {
      const lp = L.sec.laps[+r.key.slice(3)];
      if (!lp || lp.len <= 0) return;
      mk += rect(-fs * 0.35, -lp.z1, fs * 0.25, lp.len, `fill="${COLOR[r.status]}" opacity=".8"`);
    });
    // 選取框
    const pad = fs * 0.25;
    if (sel.k === 'pri' && L.priZ[sel.i] !== undefined) {
      const z = L.priZ[sel.i];
      mk += rect(bx0 - pad, -z - w / 2 - pad, priLen + 2 * pad, w + 2 * pad, 'class="selbox"');
    }
    if ((sel.k === 'sec' || sel.k === 'secline') && sel.face === f.key && f.secX[sel.j] !== undefined) {
      const x = f.secX[sel.j], dir = x < W / 2 ? 1 : -1;
      L.sec.pieces.forEach((len, p) => {
        const off = (p % 2) * 50 * dir;
        const on = sel.k === 'secline' || +sel.p === p;
        mk += rect(x + off - 25 - pad, -(L.sec.starts[p] + len) - pad, 50 + 2 * pad, len + 2 * pad, `class="selbox${on ? '' : ' dim'}"`);
      });
    }
    if (sel.k === 'brace' && braceLine) mk += `<line x1="${r1(braceLine[0])}" y1="${r1(braceLine[1])}" x2="${r1(braceLine[2])}" y2="${r1(braceLine[3])}" class="selline" stroke-width="${r1(fs * 0.5)}"/>`;
    mk += '</g>';
    return { svg: ev.svg + mk + s, vb: ev.vb, fs, bx0, face: f };
  }

  /** 牆模立面熱區：上頂樑列（各分段）、直立蜂巢鋼、螺桿、斜撐上端 */
  function wallElevationHits(m, ev, c, sel) {
    const L = m.L, f = L.faces[0], W = f.width, H = L.H, w = c.wPri;
    const fs = Math.max(W + 2000, c.Htotal) / 52, pad = fs * 0.25;
    const st = L.sec.starts || [0];
    let s = '<g class="hits">', mk = '<g class="marks" pointer-events="none">';
    let z0 = 0;
    f.grid.rows.forEach((h) => { let x0 = 0; f.grid.cols.forEach((cw) => { s += hit(x0, -(z0 + h), cw, h, { k: 'ply' }, `合板 ${Math.round(cw)}×${Math.round(h)}`); x0 += cw; }); z0 += h; });
    const hh = Math.max(50, fs * 0.45);
    const offOf = (z, p) => (p % 2) * 50 * (z < H / 2 ? 1 : -1);
    L.secZ.forEach((z, i) => L.sec.pieces.forEach((len, p) => {
      const zc = z + offOf(z, p);
      s += hit(st[p], -zc - hh / 2, len, hh, { k: 'wsec', i, p }, `上頂樑第 ${i + 1} 列（距底 ${Math.round(z)}）第 ${p + 1} 段 TB${len}`);
    }));
    const pz0 = 50, hw = Math.max(w, fs * 0.9);
    L.priX.forEach((x, i) => { s += hit(x - hw / 2, -(pz0 + L.pri.total), hw, L.pri.total, { k: 'wpri', i }, `直立蜂巢鋼 #${i + 1}（距牆端 ${Math.round(x)}，可左右拖曳）`); });
    const tr = Math.max(28, fs * 0.25) * 1.8;
    L.tieZ.forEach((z, i) => L.priX.forEach((x) => { s += `<circle cx="${r1(x)}" cy="${r1(-z)}" r="${r1(tr)}" class="hit" data-k="wtie" data-i="${i}"><title>螺桿第 ${i + 1} 列（距底 ${Math.round(z)}，可上下拖曳）</title></circle>`; }));
    if (c.brace && c.brace.wall) {
      const hr = fs * 0.8;
      c.brace.x.forEach((x) => { s += `<circle cx="${r1(x)}" cy="${r1(-c.brace.z)}" r="${r1(hr)}" class="hit basehit" data-k="bracetop"><title>斜撐上端（上下拖曳調整高度）</title></circle>`; });
      if (sel.k === 'brace') c.brace.x.forEach((x) => { mk += `<circle cx="${r1(x)}" cy="${r1(-c.brace.z)}" r="${r1(hr)}" class="selbox"/>`; });
    }
    s += '</g>';
    // 狀態：螺桿列（左側圓點）、直立蜂巢鋼（頂部圓點）、搭接段
    (m.levelInfo || []).forEach((li) => {
      const x = -fs * 0.9;
      mk += `<circle cx="${r1(x)}" cy="${r1(-li.z)}" r="${r1(fs * 0.38)}" fill="${COLOR[li.status]}" stroke="#fff" stroke-width="${r1(fs * 0.06)}"/>`;
      mk += `<text x="${r1(x - fs * 0.6)}" y="${r1(-li.z)}" font-size="${r1(fs * 0.62)}" text-anchor="end" dominant-baseline="middle" class="zlbl">z=${Math.round(li.z)}</text>`;
    });
    (m.priInfo || []).forEach((pi) => { mk += `<circle cx="${r1(pi.x)}" cy="${r1(-H - fs * 0.6)}" r="${r1(fs * 0.32)}" fill="${COLOR[pi.status]}" stroke="#fff" stroke-width="${r1(fs * 0.05)}"/>`; });
    (m.rules || []).filter((r) => /^lap\d/.test(r.key)).forEach((r) => {
      const lp = L.sec.laps[+r.key.slice(3)];
      if (lp && lp.len > 0) mk += rect(lp.z0, fs * 0.1, lp.len, fs * 0.25, `fill="${COLOR[r.status]}" opacity=".8"`);
    });
    if (sel.k === 'wsec' && L.secZ[sel.i] !== undefined) {
      const z = L.secZ[sel.i];
      L.sec.pieces.forEach((len, p) => { mk += rect(st[p] - pad, -(z + offOf(z, p) + 25) - pad, len + 2 * pad, 50 + 2 * pad, `class="selbox${+sel.p === p ? '' : ' dim'}"`); });
    }
    if (sel.k === 'wpri' && L.priX[sel.i] !== undefined) { const x = L.priX[sel.i]; mk += rect(x - w / 2 - pad, -(pz0 + L.pri.total) - pad, w + 2 * pad, L.pri.total + 2 * pad, 'class="selbox"'); }
    if (sel.k === 'wtie' && L.tieZ[sel.i] !== undefined) { const z = L.tieZ[sel.i]; mk += rect(-pad, -z - tr, W + 2 * pad, 2 * tr, 'class="selbox"'); }
    mk += '</g>';
    return { svg: ev.svg + mk + s, vb: ev.vb, fs, face: f };
  }

  /** 平面圖 */
  function plan(m, o = {}) {
    const L = m.L, c = drawCtx(m, false, o.noBrace);
    const pv = DR.plan(L, { ...c, title: m.isWall ? '牆模平面配置圖' : '柱模平面配置圖' });
    if (o.hits === false) return pv;
    const t = c.tPly, ds = c.dSec, dp = c.dPri, priLen = L.pri.total, sel = o.sel || {};
    const fs = (m.isWall ? Math.min(c.B, 4000) + 2000 : Math.max(c.B, c.D) + 2 * (t + ds + dp) + 1500) / 45;
    let s = '<g class="hits">', mk = '<g class="marks" pointer-events="none">';
    const pad = fs * 0.2;
    const box = (x, y, w, h) => rect(x - pad, y - pad, w + 2 * pad, h + 2 * pad, 'class="selbox"');
    const T = Math.max(t, fs * 0.6);
    if (!m.isWall) {
      const B = c.B, Dd = c.D, fX = L.faces[0], fY = L.faces[1];
      // 合板
      [[-B / 2 - t, -Dd / 2 - t, B + t, t], [B / 2, -Dd / 2 - t, t, Dd + t], [-B / 2, Dd / 2, B + t, t], [-B / 2 - t, -Dd / 2, t, Dd + t]].forEach(([x, y, w, h]) => {
        const ww = w < h ? T : w, hh = h < w ? T : h;
        s += hit(x + (w - ww) / 2, y + (h - hh) / 2, ww, hh, { k: 'ply' }, '合板');
      });
      // 主墊條
      const oy = Dd / 2 + t + ds, ox = B / 2 + t + ds;
      [-1, 1].forEach((g) => {
        s += hit(-priLen / 2, g < 0 ? -oy - dp : oy, priLen, dp, { k: 'pritype' }, '主墊條（X 向）');
        s += hit(g < 0 ? -ox - dp : ox, -priLen / 2, dp, priLen, { k: 'pritype' }, '主墊條（Y 向）');
      });
      if (sel.k === 'pritype' || sel.k === 'pri') [-1, 1].forEach((g) => { mk += box(-priLen / 2, g < 0 ? -oy - dp : oy, priLen, dp) + box(g < 0 ? -ox - dp : ox, -priLen / 2, dp, priLen); });
      // 次墊條
      const hw = Math.max(50, fs * 0.9);
      const secRects = (f, x) => (f.key === 'X'
        ? [[-B / 2 - t + x - 25, -Dd / 2 - t - ds, 50, ds], [B / 2 + t - x - 25, Dd / 2 + t, 50, ds]]
        : [[B / 2 + t, -Dd / 2 - t + x - 25, ds, 50], [-B / 2 - t - ds, Dd / 2 + t - x - 25, ds, 50]]);
      [fX, fY].forEach((f) => f.secX.forEach((x, j) => secRects(f, x).forEach(([rx, ry, w, h]) => {
        const ww = w === 50 ? hw : w, hh = h === 50 ? hw : h;
        s += hit(rx + (w - ww) / 2, ry + (h - hh) / 2, ww, hh, { k: 'secline', face: f.key, j }, `次墊條（${f.label}）#${j + 1}`);
        if ((sel.k === 'sec' || sel.k === 'secline') && sel.face === f.key && +sel.j === j) mk += box(rx, ry, w, h);
      })));
      // 繫桿
      const ts = L.tieSpan / 2, rodY = oy + dp + 120, rodX = ox + dp + 120, rw = fs * 0.5;
      const inside = L.tieMode === 'inside';
      const xs = inside ? L.tieX.map((x) => -B / 2 + x) : [-ts, ts];
      const ys = inside ? L.tieY.map((y) => -Dd / 2 + y) : [-ts, ts];
      xs.forEach((x) => { s += hit(x - rw / 2, -rodY, rw, 2 * rodY, { k: 'tie' }, '繫桿'); if (sel.k === 'tie') mk += box(x - 15, -rodY, 30, 2 * rodY); });
      ys.forEach((y) => { s += hit(-rodX, y - rw / 2, 2 * rodX, rw, { k: 'tie' }, '繫桿'); if (sel.k === 'tie') mk += box(-rodX, y - 15, 2 * rodX, 30); });
      if (sel.k === 'ply') mk += box(-B / 2 - t, -Dd / 2 - t, B + 2 * t, Dd + 2 * t);
    } else {
      // 牆：上頂樑橫放（平面呈連續帶）、直立蜂巢鋼、螺桿
      const tw = c.D, show = Math.min(c.B, 4000), x0 = -show / 2;
      const px = L.priX.map((x, i) => ({ x, i })).filter((q) => q.x <= show);
      // 螺桿熱區先畫（在下層），蜂巢鋼熱區疊在上層
      const yy = tw / 2 + t + ds + dp + 120, rw = fs * 0.5;
      px.forEach((q) => {
        s += hit(x0 + q.x - rw / 2, -yy, rw, 2 * yy, { k: 'tie' }, '螺桿');
        if (sel.k === 'tie') mk += box(x0 + q.x - 15, -yy, 30, 2 * yy);
      });
      [-1, 1].forEach((g) => {
        const y = g < 0 ? -tw / 2 - t : tw / 2;
        s += hit(x0, y + (t - T) / 2, show, T, { k: 'ply' }, '合板');
        if (sel.k === 'ply') mk += box(x0, y, show, t);
        const ys = g < 0 ? y - ds : y + t;
        s += hit(x0, ys, show, ds, { k: 'wsec', i: 0, p: 0 }, '上頂樑（橫放）');
        if (sel.k === 'wsec') mk += box(x0, ys, show, ds);
        const yp = g < 0 ? -tw / 2 - t - ds - dp : tw / 2 + t + ds;
        px.forEach((q) => {
          const hw = Math.max(c.wPri, fs * 0.9);
          s += hit(x0 + q.x - hw / 2, yp, hw, dp, { k: 'wpri', i: q.i }, `直立蜂巢鋼 #${q.i + 1}`);
          if (sel.k === 'wpri' && +sel.i === q.i) mk += box(x0 + q.x - c.wPri / 2, yp, c.wPri, dp);
        });
      });

    }
    s += '</g>';
    mk += '</g>';
    return { svg: pv.svg + mk + s, vb: pv.vb };
  }

  /** 斷面圖（沿用行動版 draw.js：柱切於 X 向面中央、牆切於直立蜂巢鋼） */
  function section(m, o = {}) {
    const c = drawCtx(m, false, o.noBrace);
    return DR.section(m.L, { ...c, title: m.isWall ? '牆模斷面圖（切於直立蜂巢鋼）' : '柱模斷面圖（切於 X 向面中央）' });
  }

  root.FormworkEdit = { elevation, plan, section, names, COLOR };
})(typeof self !== 'undefined' ? self : this);
