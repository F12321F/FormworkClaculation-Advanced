/**
 * 計算書（HTML，A4 分頁，列印另存 PDF）
 * 版面沿用使用者「三角背撐架 單面牆模」App 之計算書格式：
 *   封面 → 目錄（自動頁碼）→ 內文（頁首 DESIGN CALCULATION SHEET、頁尾「第 n 頁，共 N 頁」，表格可跨頁並重複表頭）
 */
(function (root) {
  'use strict';
  const D = root.FormworkDesign, M = root.FormworkMaterials, C = root.FormworkCalc;
  const E = root.FormworkEdit, WM = root.FormworkWatermark, DR = root.FormworkDraw, A = root.FormworkAdv;

  const n2 = (v, d = 2) => (v == null || !Number.isFinite(+v) ? '-' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const specHtml = (t) => esc(String(t ?? '').replace(/<br>/g, '\u0001').replace(/<span class="bom-red">(.*?)<\/span>/g, '\u0002$1\u0003')).replace(/\u0001/g, '<br>').replace(/\u0002/g, '<span class="bom-red">').replace(/\u0003/g, '</span>'); // 數量表規格：僅允許 <br> 與型錄紅字
  const ST = { ok: '<b class="ok">OK</b>', warn: '<b class="warn">⚠ 警示</b>', ng: '<b class="ng">NG</b>' };
  const KGF = 9.80665;
  const COEF_TXT = {
    continuous: { m: '1/10', v: '0.6', d: '1/145' },
    simple: { m: '1/8', v: '1/2', d: '5/384' },
    cantilever: { m: '1/2', v: '1', d: '1/8' },
  };
  const coefKey = (c) => (c === D.SUPPORT.simple ? 'simple' : c === D.SUPPORT.cantilever ? 'cantilever' : 'continuous');

  // 每頁浮水印圖樣（與 watermark.js 全頁圖層相同之 logo 平鋪）
  let tileUrl = null;
  function wmTile() {
    if (tileUrl) return tileUrl;
    const AR = 65 / 305;
    const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="300"><g transform="rotate(-22 210 150)" opacity=".9">
      <image href="${WM.LOGO}" x="40" y="60" width="230" height="${230 * AR}"/>
      <image href="${WM.LOGO}" x="250" y="190" width="140" height="${140 * AR}"/>
      <text x="30" y="160" font-size="11" fill="#1b1462" font-family="sans-serif">SUCOOT 實固股份有限公司</text></g></svg>`;
    tileUrl = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(tile)}")`;
    return tileUrl;
  }

  // ---------------------------------------------------------------- 圖
  function figSvg(o, cls, wmText) {
    return `<svg viewBox="${o.vb.join(' ')}" class="fig ${cls || ''}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${WM.wrap(o.svg, o.vb, wmText)}</svg>`;
  }

  // ---------------------------------------------------------------- 構件檢核計算式
  function memberHtml(m, mb, o) {
    const ck = coefKey(o.coef), ct = COEF_TXT[ck], sec = mb.sec;
    const st = A.statusOf(mb.ratio, m.warn);
    let h = `<div class="eq">`;
    const pk = o.p != null ? o.p : m.pd;
    h += o.loc ? `控制位置：${esc(o.loc)}<br>` : '';
    h += `<b>(1) 載重</b>　w = p × ${o.tribTxt} = ${n2(pk, 2)} kN/m² × ${n2(o.trib, 0)} mm ÷ 1000 = <b>${n2(mb.w, 3)} N/mm</b>（${n2(mb.w, 3)} kN/m）<br>`;
    h += `支承條件：${o.coef.label}；${o.spanTxt} L = <b>${n2(mb.L, 0)} mm</b><br>`;
    h += `<b>(2) 彎矩</b>　M = ${ct.m} · w · L² = ${ct.m} × ${n2(mb.w, 3)} × ${n2(mb.L, 0)}² = ${n2(mb.M / 1e6, 3)} kN·m<br>`;
    if (sec.Mallow) {
      h += `　　容許彎矩 Ma = ${n2(sec.Mallow / 1e6, 2)} kN·m（實固型錄${sec.joint ? '，繫接點' : ''}）⇒ M / Ma = ${n2(mb.rb, 3)}　${ST[A.statusOf(mb.rb, m.warn)]}<br>`;
    } else {
      h += `　　f<sub>b</sub> = M / Z = ${n2(mb.M, 0)} / ${n2(sec.Z, 0)} = ${n2(mb.bend.act, 3)} MPa ${mb.rb <= 1 ? '≦' : '&gt;'} F<sub>b</sub> = ${n2(sec.Fb, 3)} MPa ⇒ 比值 ${n2(mb.rb, 3)}　${ST[A.statusOf(mb.rb, m.warn)]}<br>`;
    }
    h += `<b>(3) 剪力</b>　V = ${ct.v} · w · L = ${ct.v} × ${n2(mb.w, 3)} × ${n2(mb.L, 0)} = ${n2(mb.V / 1e3, 3)} kN<br>`;
    if (sec.Mallow) {
      h += `　　容許剪力 Va = ${n2(sec.Vallow / 1e3, 1)} kN ⇒ V / Va = ${n2(mb.rv, 3)}　${ST[A.statusOf(mb.rv, m.warn)]}<br>`;
    } else {
      h += `　　f<sub>v</sub> = ${sec.shearFactor === 1.5 ? '1.5V / A' : 'V / Aw'} = ${sec.shearFactor === 1.5 ? '1.5 × ' : ''}${n2(mb.V, 0)} / ${n2(sec.Aw, 0)} = ${n2(mb.shear.act, 4)} MPa ${mb.rv <= 1 ? '≦' : '&gt;'} F<sub>v</sub> = ${n2(sec.Fv, 4)} MPa ⇒ 比值 ${n2(mb.rv, 3)}　${ST[A.statusOf(mb.rv, m.warn)]}<br>`;
    }
    const dl = mb.defl;
    const lim = [dl.ratio > 0 ? (dl.cant ? `2a/${dl.base} = ${n2(mb.L / dl.ratio, 2)}` : `L/${dl.ratio} = ${n2(mb.L / dl.ratio, 2)}`) : '', dl.abs > 0 ? `${dl.abs}` : ''].filter(Boolean).join('、');
    h += `<b>(4) 撓度</b>　δ = ${ct.d} · w · L⁴ / (E · I) = ${ct.d} × ${n2(mb.w, 3)} × ${n2(mb.L, 0)}⁴ / (${n2(sec.E, 0)} × ${n2(sec.I, 0)}) = ${n2(mb.delta, 3)} mm<br>`;
    h += `　　δa = min(${lim}) = ${n2(mb.deltaAllow, 2)} mm ⇒ δ / δa = ${n2(mb.rd, 3)}　${ST[A.statusOf(mb.rd, m.warn)]}<br>`;
    h += `<b>(5) 結果</b>　最大使用率 ${n2(mb.ratio * 100, 1)}%（容許最大跨距 ${n2(mb.Lmax, 0)} mm，${mb.Lctrl}控制）⇒ ${ST[st]}</div>`;
    return h;
  }

  function secProps(label, s) {
    return `<tr><td>${label}</td><td>${esc(s.name)}</td><td>${n2(s.I / 1e4, 1)}</td><td>${n2(s.Z / 1e3, 2)}</td><td>${n2(s.E, 0)}</td><td>${s.Mallow
      ? `Ma = ${n2(s.Mallow / 1e6, 1)} kN·m<br>Va = ${n2(s.Vallow / 1e3, 1)} kN` : `Fb = ${n2(s.Fb, 2)} MPa<br>Fv = ${n2(s.Fv, s.Fv < 5 ? 3 : 1)} MPa`}</td><td>${s.kg ? n2(s.kg, 2) : '-'}</td></tr>`;
  }

  // ---------------------------------------------------------------- 計算書內容
  /** 蜂巢鋼有續接：本體全斷面＋續接點兩行檢核（同行動版 dd83e89） */
  function spliceHtml(m) {
    const b = (m.memRows || []).find((x) => x.body), sp = (m.memRows || []).find((x) => x.splice);
    if (!b || !sp) return '';
    return `<div class="eq">蜂巢鋼有續接，上列以續接點（繫接點）容許值檢核（保守取最大 M、V；配置間距由續接點控制）。<br>`
      + `主墊條本體（全斷面）：M / Ma = ${n2(b.bend.act, 3)} / ${n2(b.bend.allow, 1)} = ${n2(b.rb, 3)}；V / Va = ${n2(b.shear.act, 2)} / ${n2(b.shear.allow, 1)} = ${n2(b.rv, 3)}；撓度 ${n2(b.rd, 3)} ⇒ ${n2(b.ratio, 3)}　${ST[A.statusOf(b.ratio, m.warn)]}<br>`
      + `續接點：M / 13.0 = ${n2(sp.rb, 3)}；V / 90 = ${n2(sp.rv, 3)} ⇒ ${n2(sp.ratio, 3)}　${ST[A.statusOf(sp.ratio, m.warn)]}</div>`;
  }

  // ---------------------------------------------------------------- 公司 Excel 計算書格式（kgf-cm 表示，計算結果同 App）
  const KG = (N) => N / KGF;                 // N → kgf
  const KGCM = (Nmm) => Nmm / (KGF * 10);    // N·mm → kgf·cm
  const KSC = (MPa) => MPa * 100 / KGF;      // MPa → kgf/cm²
  const W2 = (Nmm) => Nmm * 10 / KGF;        // N/mm → kgf/cm
  const okTx = (r, m) => ST[A.statusOf(r, m.warn)];
  const lt = (a, b) => (a <= b + 1e-9 ? '≦' : '&gt;');
  /** 構件名稱（Excel 用語） */
  const xlName = (sec) => (/TopBeam/.test(sec.name) ? 'Top Beam' : /BaseBeam/.test(sec.name) ? 'Base Beam' : esc(sec.name.replace(/（.*）/, '')));
  /** 斷面圖（公司計算書附圖） */
  const secImg = (sec) => (/TopBeam/.test(sec.name) ? 'assets/book/sec-topbeam.png' : /BaseBeam/.test(sec.name) ? 'assets/book/sec-basebeam.png' : '');

  /**
   * 依計算繪製剪力、彎矩、變形量圖（同 WinBeam 輸出）：連續梁以三跨等跨均布載重分析（M = wL²/10、V = 0.6wL、δ = wL⁴/145EI 與檢核係數一致），
   * 簡支梁、懸臂梁以解析式；w (N/mm)、L (mm)、E (MPa)、I (mm⁴) → M kN·m、V kN、δ mm
   */
  function beamModel(ck, w, L, E, I) {
    const pts = [], N = 48;
    if (ck === 'cantilever') {
      for (let k = 0; k <= N; k++) { const x = L * k / N; pts.push({ x, V: w * (L - x), M: -w * (L - x) ** 2 / 2, y: w * x * x * (6 * L * L - 4 * L * x + x * x) / (24 * E * I) }); }
      return { pts, sup: [0], span: L, n: 1, fixed: true };
    }
    const n = ck === 'continuous' ? 3 : 1, Ms = n === 3 ? [0, -w * L * L / 10, -w * L * L / 10, 0] : [0, 0];
    for (let j = 0; j < n; j++) {
      const Ml = Ms[j], Mr = Ms[j + 1], seg = [];
      for (let k = 0; k <= N; k++) { const x = L * k / N; seg.push({ x: j * L + x, xl: x, V: (Mr - Ml) / L + w * (L / 2 - x), M: Ml * (1 - x / L) + Mr * x / L + w * x * (L - x) / 2 }); }
      // y'' = −M/EI（下垂為正）；兩端 y = 0：先積分兩次再扣線性項
      let th = 0, y = 0; const ys = [0];
      for (let k = 1; k <= N; k++) { const h = L / N, m0 = seg[k - 1].M, m1 = seg[k].M; const th1 = th + (m0 + m1) / 2 * h / (E * I); y += (th + th1) / 2 * h; th = th1; ys.push(y); }
      const yl = ys[N];
      seg.forEach((p, k) => { p.y = -(ys[k] - yl * k / N); if (j && k === 0) return; pts.push(p); });
    }
    return { pts, sup: Array.from({ length: n + 1 }, (_, j) => j * L), span: L * n, n };
  }
  function beamPlot(kind, md, f, unit, dp) {
    const W = 640, H = 120, x0 = 30, x1 = W - 30, ym = 60, amp = 42;
    const val = md.pts.map((p) => (kind === 'V' ? p.V / 1e3 : kind === 'M' ? p.M / 1e6 : p.y));
    const vmax = Math.max(...val.map(Math.abs)) || 1;
    const sx = (x) => x0 + (x1 - x0) * x / md.span, sy = (v) => (kind === 'D' ? ym + amp * v / vmax : ym - amp * v / vmax);
    const poly = md.pts.map((p, k) => `${sx(p.x).toFixed(1)},${sy(val[k]).toFixed(1)}`).join(' ');
    const col = kind === 'M' ? '#16a34a' : kind === 'V' ? '#2563eb' : '#db2777';
    let sup = md.fixed ? `<path d="M${x0},${ym - 16} V${ym + 16}" stroke="#111" stroke-width="3"/>` : md.sup.map((x) => `<path d="M${sx(x)},${ym} l-6,10 h12 z" fill="#475569"/>`).join('');
    // 標示：各極值點數值（同 WinBeam）
    const marks = [];
    val.forEach((v, k) => { const a = val[k - 1], b = val[k + 1]; if (a == null || b == null) { if (Math.abs(v) > vmax * 0.05) marks.push(k); return; } if ((v >= a && v >= b) || (v <= a && v <= b)) if (Math.abs(v) > vmax * 0.05) marks.push(k); });
    const uniq = []; marks.forEach((k) => { if (!uniq.some((u) => Math.abs(md.pts[u].x - md.pts[k].x) < md.span * 0.06 && Math.abs(val[u] - val[k]) < vmax * 0.05)) uniq.push(k); });
    const lab = uniq.slice(0, 9).map((k) => { const v = val[k], X = sx(md.pts[k].x), Y = sy(v); const up = kind === 'D' ? Y + 13 : (v >= 0 ? Y - 5 : Y + 13); return `<circle cx="${X}" cy="${Y}" r="2" fill="${col}"/><text x="${Math.min(Math.max(X, x0 + 18), x1 - 18)}" y="${up}" text-anchor="middle" font-size="11" fill="#111">${n2(v, dp)}</text>`; }).join('');
    const base = `${sx(md.pts[0].x)},${ym} `, end = ` ${sx(md.pts[md.pts.length - 1].x)},${ym}`;
    return `<div class="xl-diag"><div class="xl-tag">${f}</div><svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><polygon points="${base}${poly}${end}" fill="${col}" fill-opacity=".12" stroke="none"/><polyline points="${poly}" fill="none" stroke="${col}" stroke-width="1.6"/><line x1="${x0}" y1="${ym}" x2="${x1}" y2="${ym}" stroke="#111" stroke-width="1.6"/>${sup}${lab}<text x="${x1}" y="12" text-anchor="end" font-size="11" fill="#555">${unit}</text></svg></div>`;
  }

  /**
   * 構件檢核（公司 Excel 計算書格式）：斷面性質 → 載重 → 支距 → 彎矩／剪力／撓度 → 結論
   * o: { coef, trib (mm), p (kPa), tribTxt, spanTxt, loc, isPly, spacingTxt, concl }
   */
  function xlMember(m, mb, o) {
    const sec = mb.sec, ck = coefKey(o.coef), ct = COEF_TXT[ck];
    const pk = o.p != null ? o.p : m.pd, tribM = o.trib / 1000;
    const wKg = W2(mb.w), Lcm = mb.L / 10, Wtot = wKg * Lcm;
    const E = sec.E * 10.1972, Zc = sec.Z / 1e3, Ic = sec.I / 1e4;
    const Mkgcm = KGCM(mb.M), Vkg = KG(mb.V), dcm = mb.delta / 10, dacm = mb.deltaAllow / 10;
    const dl = mb.defl, dlTx = dl.ratio > 0 ? (dl.cant ? `2a/${dl.base}` : `L/${dl.ratio}`) : '';
    const img = secImg(sec);
    let h = `<table class="xl"><colgroup><col style="width:30%"><col><col style="width:22%"></colgroup>`;
    const row = (a, b, c = '') => `<tr><td>${a}</td><td>${b}</td><td class="xr">${c}</td></tr>`;
    if (o.loc) h += row('控制位置', esc(o.loc));
    if (o.isPly) {
      const b = 100, t = m.t / 10;
      h += row('測試', `長 ${b} cm × 厚 ${n2(t, 1)} cm　木板`);
      h += `<tr><td colspan="3" class="xh">斷面性質：</td></tr>`;
      h += row('剖面模數 (Z)', `bh²/6 = ${b} × ${n2(t, 1)}² / 6 = ${n2(Zc, 2)}`, 'cm³');
      h += row('慣性矩 (I)', `bh³/12 = ${b} × ${n2(t, 1)}³ / 12 = ${n2(Ic, 2)}`, 'cm⁴');
      h += row('斷面積 (A)', `b × h = ${b} × ${n2(t, 1)} = ${n2(sec.Aw / 100, 1)}`, 'cm²');
      h += row('彈性係數 (E)', `= ${n2(m.allow.EKgf, 0)}`, 'kg/cm²');
      h += row('容許應力 (F<sub>b</sub>)', `= ${n2(m.allow.FbKgf, 0)}`, 'kg/cm²');
      h += row('容許剪力 (F<sub>v</sub>)', `= ${n2(m.allow.FvKgf, 1)}`, 'kg/cm²');
      h += `<tr><td colspan="3" class="xn">* ${m.plyBasis === 'code' ? '參照「木構造建築物設計及施工技術規範」規定' : m.plyBasis === 'custom' ? '容許值依使用者輸入' : '容許值同公司計算書（E 70000、Fb 140、Fv 12 kgf/cm²）'}</td></tr>`;
      h += row('最大側壓力 w', `= ${n2(pk / KGF, 2)} ton/m² × 1 m = ${n2(pk / KGF, 2)} ton/m = ${n2(wKg, 1)}`, 'kg/cm');
      h += row('模板最大支距 L<sub>2</sub>', `= ${n2(mb.L / 1000, 3)} m = ${n2(Lcm, 1)}`, 'cm');
      h += row('總重量 W', `= ${n2(wKg, 1)} kg/cm × ${n2(Lcm, 1)} cm = ${n2(Wtot, 1)}`, 'kg');
      h += `<tr><td colspan="3" class="xh">檢核面板強度 (strength of plywood)：</td></tr>`;
      h += row('計算彎曲力矩 M', `= ${ct.m} wL² = ${ct.m} × ${n2(wKg, 1)} × ${n2(Lcm, 1)}² = ${n2(Mkgcm, 1)}`, 'kg-cm');
      h += row('檢核彎曲應力 BS', `= M / Z = ${n2(Mkgcm, 1)} / ${n2(Zc, 2)} = ${n2(KSC(mb.bend.act), 2)} ${lt(mb.rb, 1)} ${n2(m.allow.FbKgf, 0)} kg/cm²`, okTx(mb.rb, m));
      h += row('檢核剪應力 SS', `V = ${ct.v} wL = ${n2(Vkg, 1)} kg；SS = 1.5V / A = 1.5 × ${n2(Vkg, 1)} / ${n2(sec.Aw / 100, 1)} = ${n2(KSC(mb.shear.act), 3)} ${lt(mb.rv, 1)} ${n2(m.allow.FvKgf, 1)} kg/cm²`, okTx(mb.rv, m));
      h += row('檢核撓曲 Def', `= ${ct.d} wL⁴ / EI = ${ct.d} × ${n2(wKg, 1)} × ${n2(Lcm, 1)}⁴ / (${n2(E, 0)} × ${n2(Ic, 2)}) = ${n2(dcm, 4)} ${lt(mb.rd, 1)} ${n2(dacm, 3)} cm${dlTx ? `（${dlTx}）` : ''}`, okTx(mb.rd, m));
      h += `</table><p class="xc">∴使用　長 100 cm × 厚 ${n2(t, 1)} cm 木板，取模板支距 ${n2(mb.L / 1000, 3)} m（配合次墊條之設計，${o.coef.label}；最大使用率 ${n2(mb.ratio * 100, 1)}%）　${okTx(mb.ratio, m)}</p>`;
      return h;
    }
    const nm = xlName(sec), maker = !!sec.Mallow;
    const FbK = maker ? KSC(sec.Mallow / sec.Z) : KSC(sec.Fb);
    h += row('測試', `${n2(sec.depth / 10, 1)} cm × ${n2((sec.width || 0) / 10, 1)} cm　${nm}`, img ? `<img src="${img}" class="xl-sec" alt="">` : '');
    h += `<tr><td colspan="3" class="xh">斷面性質：</td></tr>`;
    h += row('剖面模數 (Z)', `= ${n2(Zc, 2)}`, 'cm³');
    h += row('斷面積 (A)', `= ${n2((sec.Aw || sec.A) / 100, 2)}`, 'cm²');
    h += row('慣性矩 (I)', `= ${n2(Ic, 1)}`, 'cm⁴');
    h += row('彈性係數 (E)', `= ${n2(E, 0)}`, 'kg/cm²');
    h += row('容許應力 (F<sub>b</sub>)', maker ? `= M<sub>a</sub> / Z = ${n2(sec.Mallow / 1e6, 1)} kN·m / ${n2(Zc, 1)} cm³ = ${n2(FbK, 0)}${sec.joint ? '（續接點）' : ''}` : `= 0.6F<sub>y</sub> = ${n2(FbK, 0)}`, 'kg/cm²');
    h += row(maker && !sec.shearXl ? '容許剪力 (V<sub>a</sub>)' : '容許剪力 (F<sub>v</sub>)', sec.shearXl ? `= ${n2(sec.FvKgf, 0)}（f<sub>v</sub> = V / A<sub>w</sub>，同公司計算書）` : maker ? `= ${n2(sec.Vallow / 1e3, 1)} kN = ${n2(KG(sec.Vallow), 0)} kg（實固型錄${sec.joint ? '，續接點' : ''}）` : `= 0.4F<sub>y</sub> = ${n2(KSC(sec.Fv), 0)}`, maker && !sec.shearXl ? '' : 'kg/cm²');
    h += row(`${nm}間距`, `= ${n2(tribM, 3)} m = ${n2(o.trib / 10, 1)} cm${o.tribTxt ? `（${o.tribTxt}）` : ''}`);
    h += row('最大承載側壓力', `= ${n2(pk, 2)} kN/m² × ${n2(tribM, 3)} m = ${n2(mb.w, 2)} kN/m`);
    h += row(`∴ ${nm}最大支距 L<sub>2</sub>`, `= ${n2(mb.L / 1000, 3)} m = ${n2(Lcm, 1)} cm（${o.spanTxt}，${o.coef.label}）`);
    h += `</table><p class="xh">檢核${nm}強度 (strength of ${nm})：依結構分析結果，如下所示：</p>`;
    const md = beamModel(ck, mb.w, mb.L, sec.E, sec.I);
    h += beamPlot('M', md, 'Moment (kN-m)', 'kN·m', 3);
    h += `<table class="xl"><colgroup><col style="width:30%"><col><col style="width:22%"></colgroup>`;
    h += row('檢核彎曲應力 (Bending Stress)', `M<sub>max</sub> = ${ct.m} wL² = ${n2(mb.M / 1e6, 3)} kN·m = ${n2(Mkgcm, 1)} kg-cm<br>f<sub>b</sub> = M / Z = ${n2(Mkgcm, 1)} / ${n2(Zc, 2)} = ${n2(Mkgcm / Zc, 1)} ${lt(mb.rb, 1)} ${n2(FbK, 0)} kg/cm²`, okTx(mb.rb, m));
    h += `</table>` + beamPlot('V', md, 'Shear (kN)', 'kN', 2) + `<table class="xl"><colgroup><col style="width:30%"><col><col style="width:22%"></colgroup>`;
    h += row('檢核剪應力 (Shear Stress)', maker && sec.shearXl ? `V<sub>max</sub> = ${ct.v} wL = ${n2(mb.V / 1e3, 2)} kN = ${n2(Vkg, 1)} kg<br>f<sub>v</sub> = V / A<sub>w</sub> = ${n2(Vkg, 1)} / ${n2(sec.Aw / 100, 2)} = ${n2(Vkg / (sec.Aw / 100), 1)} ${lt(mb.rv, 1)} ${n2(sec.FvKgf, 0)} kg/cm²` : maker ? `V<sub>max</sub> = ${ct.v} wL = ${n2(mb.V / 1e3, 2)} kN = ${n2(Vkg, 1)} kg ${lt(mb.rv, 1)} V<sub>a</sub> = ${n2(sec.Vallow / 1e3, 1)} kN` : `V<sub>max</sub> = ${n2(mb.V / 1e3, 2)} kN = ${n2(Vkg, 1)} kg；f<sub>v</sub> = V / A<sub>w</sub> = ${n2(Vkg, 1)} / ${n2(sec.Aw / 100, 2)} = ${n2(KSC(mb.shear.act), 1)} ${lt(mb.rv, 1)} ${n2(KSC(sec.Fv), 0)} kg/cm²`, okTx(mb.rv, m));
    h += `</table>` + beamPlot('D', md, 'Deflection (mm)', 'mm', 3) + `<table class="xl"><colgroup><col style="width:30%"><col><col style="width:22%"></colgroup>`;
    h += row('檢核撓曲 (Deflection)', `δ<sub>max</sub> = ${ct.d} wL⁴ / EI = ${n2(dcm, 4)} cm ${lt(mb.rd, 1)} ${n2(dacm, 3)} cm${dlTx ? `（${dlTx}）` : ''}`, okTx(mb.rd, m));
    h += `</table><p class="xc">∴取 ${nm} 支距 ${n2(mb.L / 1000, 3)} m（最大使用率 ${n2(mb.ratio * 100, 1)}%，容許最大跨距 ${n2(mb.Lmax, 0)} mm，${mb.Lctrl}控制）　${okTx(mb.ratio, m)}</p>`;
    return h;
  }

  /** 附錄原件影像（公司型錄、試驗報告；僅存於私有進階版） */
  const ATT = {
    defl: [['defl-1', '容許撓度量（一）'], ['defl-2', '容許撓度量（二）'], ['defl-3', '容許撓度量（三）']],
    tie: [['tie-1', '螺桿 TR-81 Ø17 拉力試驗報告'], ['tie-2', '型錄：螺桿（牙條）、六角螺帽'], ['tie-3', '型錄：盤帽（Wing Nut）'], ['tie-4', '型錄：錐形螺帽、錨栓、繫結件'], ['tie-5', '材質證明']],
    bb: [['bb-1', '型錄：系統模板 蜂巢鋼'], ['bb-2', '型錄：蜂巢鋼 (Base Beam) 設計值'], ['bb-test-1', '蜂巢鋼試驗報告（一）'], ['bb-test-2', '蜂巢鋼試驗報告（二）']],
    tb: [['tb-1', '型錄：上頂梁 (Top Beam) 設計值'], ['tb-2', '上頂梁材質證明']],
  };

  // ---------------------------------------------------------------- 計算書可勾選項目（送審用）
  const CN = (n) => { const d = '零一二三四五六七八九'; return n <= 10 ? (n === 10 ? '十' : d[n]) : n < 20 ? '十' + d[n - 10] : d[Math.floor(n / 10)] + '十' + (n % 10 ? d[n % 10] : ''); };
  /** 固定必出（不可取消） */
  const FIXED = ['封面、目錄', '設計參考／設計範圍／模板性質（合板、次墊條、主墊條材料性質）', '側壓力計算', '面板（合板）', '次墊條（Top Beam）', '主墊條（Base Beam，含續接點）',
    '螺桿＋盤帽容許荷載', '上頂樑搭接及配置檢核', '檢核結果總表及結論', '附錄：容許撓度量、ACI 347、螺桿／盤帽設計值、Base Beam、Top Beam、木構造規範 4.6、配置圖'];
  /** 可勾選項目；本案未用到者 avail = false（灰掉） */
  function bookOptions(m) {
    const L = m.L, U = L.units || null;
    const hasChan = !!(U && U.some((u) => (u.chans || []).length));
    const hasPipe = !!(U && (L.pipeZ || []).length);
    return [
      { key: 'brace', label: '斜撐（AISC 軸壓）', def: false, avail: !!(m.brace && m.brace.check && m.brace.cap) },
      { key: 'bracePin', label: '斜撐插銷', def: false, avail: !!m.pinChk },
      { key: 'platBk', group: '施工平台', label: '托架', def: true, avail: !!m.platBkChk },
      { key: 'platPin', group: '施工平台', label: '插銷', def: true, avail: !!m.platChk },
      { key: 'platRail', group: '施工平台', label: `護欄桿柱 ${M.PLATFORM.post.spec}`, def: true, avail: !!m.platRailChk },
      { key: 'platPlank', group: '施工平台', label: `踏板 ${M.PLATFORM.plank.w}×${M.PLATFORM.plank.t}t`, def: true, avail: !!m.platPlankChk },
      { key: 'hexPin', label: '六角插銷（容許剪力）', def: true, avail: !!(m.pinChk || m.platChk || hasPipe) },
      { key: 'corner', label: 'L 型角隅／矩形連接器', def: true, avail: !!(m.cornerChk || m.hybChk) },
      { key: 'channel', label: '槽鋼', def: true, avail: hasChan },
      { key: 'clamp', label: '蜂巢鋼緊結＋鋼管', def: true, avail: hasPipe },
      { key: 'jointRod', label: '單元續接螺桿', def: true, avail: !!(L.joints && L.joints.length && L.linkZ) },
      { key: 'bom', label: '材料數量表', def: true, avail: true },
    ];
  }
  // 使用率項目所屬勾選項（未列者為固定必出）
  const OPT_OF = { brace: 'brace', braceLower: 'brace', bracePin: 'bracePin', platBk: 'platBk', platPinChk: 'platPin', platRail: 'platRail', platPlank: 'platPlank', rectConn: 'corner', priAxial: 'corner', shortPri: 'corner', cornerRodT: 'corner' };

  function build(m, P, bom, sel) {
    const inp = m.inp, r = m.r, L = m.L, res = m.res;
    const OPTS = bookOptions(m), opt = {};
    OPTS.forEach((o) => { opt[o.key] = o.avail && (sel && sel[o.key] != null ? !!sel[o.key] : o.def); });
    const inBook = (it) => (OPT_OF[it.key] ? opt[OPT_OF[it.key]] : it.book !== false);
    const pages = [];
    const rules = m.rules.filter((x) => x.book !== false);
    const items = bom.items.filter((it) => opt.brace || !String(it.key).startsWith('brace'));
    const RANK = { ok: 0, warn: 1, ng: 2 };
    const bookEdits = [...new Set(m.edits)].filter((e) => opt.brace || !/斜撐/.test(e));
    const bookItems = m.items.filter(inBook);
    const bookOverall = [...bookItems.map((x) => x.status), ...rules.map((x) => x.status)].reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'ok');
    const elName = m.isWall ? '牆模' : '柱模';
    const rhHtml = `<div class="rh"><span>DESIGN CALCULATION SHEET</span><span>${esc(P.name || '')}${P.item ? '　' + esc(P.item) : ''}</span></div>`;
    const dimTxt = m.isWall ? `牆長 ${n2(inp.B)} m × 牆厚 ${n2(inp.D)} m × H ${n2(inp.htotal)} m` : `柱 ${n2(inp.B)} m × ${n2(inp.D)} m × H ${n2(inp.htotal)} m`;
    const wmText = `SUCOOT 實固股份有限公司${P.name ? ' · ' + P.name : ''}`;
    // 章節編號依勾選結果自動排列
    const toc = [];
    let chap = 0, sub = 0, apx = 0;
    const H2 = (title, first) => { chap++; sub = 0; const t = `${CN(chap)}、${title}`; toc.push(t); return (first ? rhHtml : '') + `<h2>${t}</h2>`; };
    const H3 = (title) => { sub++; toc.push(`　　${chap}-${sub} ${title}`); return `<h3>&lt;${chap}-${sub}&gt; ${title}</h3>`; };
    const AP = (title, first) => { apx++; const t = `附錄${CN(apx)}、${title}`; toc.push(t); return (first ? rhHtml : '') + `<h2>${t}</h2>`; };
    const fig = () => `${chap}-${++figN}`; let figN = 0;
    const tie = m.tieOpt;
    const HP = M.HEX_PIN;

    // 封面（比照公司 Excel 計算書）
    const dimHead = m.isWall ? `L=${n2(inp.B)}m H=${n2(inp.htotal)}m` : `${n2(inp.B, 1)}m × ${n2(inp.D, 1)}m　H=${n2(inp.htotal)}m`;
    const kindTx = m.isWall ? (L.oneSide ? '單 面 牆 模 結 構 計 算 書' : '雙 面 牆 模 結 構 計 算 書') : '柱 模 結 構 計 算 書';
    pages.push(`<div class="cover xlcover">
      <div class="c1">${esc(P.name || '工程名稱')}</div><div class="c2">${esc(P.sub || '')}</div>
      <div class="c3">系 統 模 板 結 構 計 算</div>
      <div class="c4">${kindTx}</div>
      <div class="c5">${dimHead}${P.item ? `<br>構件編號 ${esc(P.item)}　共 ${P.qty} 座` : ''}</div>
      <div class="c6">${esc(P.client || '')}</div>
      <div class="c6b">${P.designer ? `設計單位：${esc(P.designer)}` : ''}</div>
      <div class="c7">${esc(P.date || '')}<br><span class="rid">版次 ${esc(P.rev || '0')}　報告編號 ${esc(P.reportId || '')}</span>${P.calc || P.check || P.approve ? `<br><span class="rid">計算 ${esc(P.calc || '')}　校核 ${esc(P.check || '')}　核准 ${esc(P.approve || '')}</span>` : ''}</div></div>`);
    // 目錄（內容完成後填入）
    pages.push('');

    // ---- 首頁：一、設計參考　二、設計範圍　三、模板性質 ----
    const chem = C.CHEMISTRY[inp.chemistry];
    const xhead = `<div class="xlhead">${esc(P.name || '')}${P.sub ? `<br>${esc(P.sub)}` : ''}</div>`;
    const tF = Math.round((inp.temp * 9 / 5 + 32) * 10) / 10;
    let pg = rhHtml + xhead + `<h2>${(() => { chap++; sub = 0; const t = `${CN(chap)}、設計參考`; toc.push(t); return t; })()}：</h2><div class="xlref">
      (一) 鋼構造建築物鋼結構設計技術規範（內政部）。<br>
      (二) 木構造建築物設計及施工技術規範（內政部）。<br>
      (三) 參考美國混凝土協會 ACI347R-14 設計載重。<br>
      <span class="ind">1. 混凝土單位重：<b class="hl">${n2(inp.density / 1000, 1)}</b> ton/m³</span><br>
      <span class="ind">2. 混凝土澆注速度 (R)：<b class="hl">${n2(inp.rate, 1)}</b> M/hr</span><br>
      <span class="ind">3. 澆注溫度 (T)：<b class="hl">${n2(inp.temp, 0)} °C</b>（${tF} °F）</span><br>
      (四) 實固股份有限公司「系統模板」型錄：上頂梁 Top Beam、蜂巢鋼 Base Beam 設計值，螺桿、盤帽試驗報告（詳附錄）。${opt.brace ? '<br>(五) AISC ASD-89（斜撐軸壓）。' : ''}${opt.platBk || opt.platRail ? `<br>(${opt.brace ? '六' : '五'}) 營造安全衛生設施標準 第 20 條（護欄）。` : ''}</div>`;
    pg += H2('設計範圍') .replace('</h2>', '：</h2>') + `<p class="xlpara">本計算書為系統${m.isWall ? (L.oneSide ? '單面牆模' : '雙面牆模') : '柱模'}結構計算，${m.isWall ? `牆長 ${n2(inp.B)} m、牆厚 ${n2(inp.D)} m` : `柱斷面 ${n2(inp.B)} m × ${n2(inp.D)} m`}，${m.isWall ? '牆' : '柱'}模為 ${n2(inp.htotal)} m 高（淨澆置高度 ${n2(m.h)} m），單位重取 ${n2(inp.density, 0)} kg/m³，以${inp.hydro ? '自充填混凝土 (Self-compacting Concrete，簡稱 SCC)' : '一般混凝土 (Reinforced Concrete，簡稱 RC)'}澆置，依規範 ACI347R-14 計算側壓力（${esc(chem.label)}，C<sub>c</sub> = ${chem.cc}${m.factor !== 1 ? `，載重係數 ${n2(m.factor, 2)}` : ''}），其計算範圍包含模板、次墊條、主墊條${m.tieName === '角隅斜拉螺桿' ? '、角隅斜拉螺桿' : '、螺桿及盤帽'}等。${L.oneSide ? `本案為單面模板（背側為既有結構或土壁），螺桿長 ${L.tieLen} mm，外端盤帽、內端焊牆內鋼筋（焊接 by site）。` : ''}${bookEdits.length ? `配置經手動修改（${bookEdits.join('、')}）。` : ''}</p>
      <p class="xlpara sm">判定準則：使用率（實際 ÷ 容許）≦ ${Math.round(m.warn * 100)}% 為 OK；${Math.round(m.warn * 100)}%～100% 為 ⚠ 警示；&gt; 100% 為 NG。撓度限制：合板 ${[m.deflPly.abs > 0 ? `${m.deflPly.abs} mm` : '', m.deflPly.ratio > 0 ? `L/${m.deflPly.ratio}` : ''].filter(Boolean).join('、')}；鋼材 ${[m.deflSteel.ratio > 0 ? `L/${m.deflSteel.ratio}` : '', m.deflSteel.abs > 0 ? `${m.deflSteel.abs} mm` : ''].filter(Boolean).join('、')}（詳附錄一~二）。</p>`;
    const plyNm = m.t === 18 ? '六分板' : m.t === 15 ? '五分板' : `${m.t} mm 合板`;
    const propSteel = (no, kind, sec) => {
      const maker = !!sec.Mallow, img = secImg(sec), Ek = n2(sec.E * 100 / KGF, 0);
      const Fb = maker ? n2(KSC(sec.Mallow / sec.Z), 0) : n2(KSC(sec.Fb), 0);
      return `<div class="xlprop">${img ? `<img src="${img}" class="xl-secimg" alt="">` : ''}(${no}) ${kind}型式：${xlName(sec)}${sec.Fy ? `（F<sub>y</sub> = ${n2(sec.Fy * 100 / KGF, 0)} kgf/cm²）` : ''}<br>
        <span class="ind">1. 性　質：E = ${Ek} kg/cm²，I = ${n2(sec.I / 1e4, 1)} cm⁴，F<sub>b</sub> = ${Fb} kg/cm²，${sec.shearXl ? `F<sub>v</sub> = ${n2(sec.FvKgf, 0)} kg/cm²，M<sub>a</sub> = ${n2(sec.Mallow / 1e6, 1)} kN·m` : maker ? `M<sub>a</sub> = ${n2(sec.Mallow / 1e6, 1)} kN·m，V<sub>a</sub> = ${n2(sec.Vallow / 1e3, 1)} kN` : `F<sub>v</sub> = ${n2(KSC(sec.Fv), 0)} kg/cm²`}。</span><br>
        <span class="ind">2. 尺　寸：<b class="hl">${esc(sec.name.replace(/（.*）/, '').replace(/^[^ ]+ /, ''))}</b></span><br>
        <span class="ind">3. Z<sub>x</sub> = ${n2(sec.Z / 1e3, 1)} cm³${sec.Aw ? `，A<sub>w</sub> = ${n2(sec.Aw / 100, 2)} cm²` : ''}${img ? '；斷面尺寸如右圖。' : '。'}</span></div>`;
    };
    pg += H2('模板性質').replace('</h2>', '：</h2>') + `<div class="xlprop">(一) 模板型式：${plyNm}，${m.plyBasis === 'code' ? '參照「木構造建築物設計及施工技術規範」規定' : '同公司計算書'}。<br>
        <span class="ind">1. 性　質：<b class="hl">E = ${n2(m.allow.EKgf, 0)} kg/cm²，F<sub>b</sub> = ${n2(m.allow.FbKgf, 0)} kg/cm²，F<sub>v</sub> = ${n2(m.allow.FvKgf, 1)} kg/cm²</b>。${m.plyBasis === 'code' ? `（CNS 11671 1 級 ${inp.plyGrade}，${inp.plyTerm === 'short' ? '短期' : '長期'}，跨距與纖維${m.dir === '90' ? '垂直' : '平行'}）` : ''}</span><br>
        <span class="ind">2. 尺　寸：<b class="hl">t = ${m.t} mm</b>，${m.size.w}×${m.size.l}，${m.orient === 'vertical' ? '直放' : '橫放'}。</span></div>`
      + propSteel('二', '次墊條', m.secondary) + propSteel('三', '主墊條', m.primary)
      + (m.primary.joint ? `<p class="xlpara sm">蜂巢鋼有續接（${M.BASEBEAM_SPLICE.bolts} 組 ${M.BASEBEAM_SPLICE.spec}）：本體以全斷面容許值檢核，另檢核續接點（M<sub>a</sub> = 13.0 kN·m、V<sub>a</sub> = 90 kN）。</p>` : '')
      + `<p class="xlpara sm">繫桿：${tie ? `${esc(tie.label)}，安全荷重 ${tie.rod.toLocaleString()} kgf${tie.plate ? `；盤帽 ${tie.plate.code}（${tie.thread}，底板 ${tie.plate.base}），安全荷重 ${tie.plate.safe.toLocaleString()} kgf` : ''}（詳附錄四）` : `自訂容許拉力 ${n2(m.tieCap, 1)} kN`}。</p>`;
    pages.push(pg);

    // ---- 四、尺寸 柱模計算：配置圖、側壓力、各構件檢核 ----
    const nbk = !opt.brace;
    let mh = H2(`${dimHead}　${m.isWall ? (L.oneSide ? '單面牆模' : '雙面牆模') : '柱模'}計算`, true);
    mh += `<div class="figwrap xl2fig">${figSvg(E.plan(m, { hits: false, noBrace: nbk }), 'drawing', wmText)}${figSvg(E.elevation(m, L.faces[0].key, { hits: false, noBrace: nbk }), 'drawing', wmText)}<div class="cap">${m.isWall ? '牆' : '柱'}模平面、立面配置（詳附錄配置圖）</div></div>`;
    const Tk = n2(inp.temp + 17.8, 1);
    mh += `<p class="xh">${m.isWall ? '牆' : '柱'}模之側壓力計算：</p><p class="xlpara">側壓力計算採 <u>ACI347R-14</u> 規範，假設混凝土澆注速度 (R) ${n2(inp.rate, 1)} M/hr，澆注溫度 (T) ${n2(inp.temp, 0)}°C（${tF}°F），以 C<sub>W</sub> = ${n2(r.Cw, 2)} 及 C<sub>C</sub> = ${n2(r.Cc, 1)} 計算，側壓力 P 為：</p>`;
    let fx = '';
    if (r.formulaKey === 'column' || r.formulaKey === 'wallA') fx = `P = C<sub>W</sub>C<sub>C</sub>（7.2 + 785R ÷ (T + 17.8)）(kPa)，詳附錄三 (4.2.2.1b)<br>= ${n2(r.Cw, 2)} × ${n2(r.Cc, 1)} × （7.2 + 785 × ${n2(inp.rate, 1)} ÷ ${Tk}）= ${n2(r.formula, 2)} kN/m² = ${n2(r.formula / KGF, 2)} ton/m² = ${n2(r.formula / KGF * 1000, 0)} kg/m²`;
    else if (r.formulaKey === 'wallB') fx = `P = C<sub>W</sub>C<sub>C</sub>（7.2 + 1156 ÷ (T + 17.8) + 244R ÷ (T + 17.8)）(kPa)，詳附錄三<br>= ${n2(r.Cw, 2)} × ${n2(r.Cc, 1)} × （7.2 + 1156 ÷ ${Tk} + 244 × ${n2(inp.rate, 1)} ÷ ${Tk}）= ${n2(r.formula, 2)} kN/m² = ${n2(r.formula / KGF, 2)} ton/m²`;
    else fx = `R &gt; 4.5 m/hr 或自充填混凝土，依規範以液壓計：P = ρgh`;
    mh += `<div class="xlbox">${fx}<br>P<sub>min</sub> = 30C<sub>W</sub> = ${n2(r.minP, 2)} kN/m²；P<sub>max</sub> = ρgh = ${n2(r.gamma, 2)} × ${n2(m.h, 2)} = ${n2(r.hydro, 2)} kN/m²${r.notes.length ? `<br>${esc(r.notes.join(' '))}` : ''}<br>
      採用 P = <b>${n2(r.pmax, 2)} kN/m²</b>${m.factor !== 1 ? ` × ${m.factor} = <b>${n2(m.pd, 2)} kN/m²</b>` : ''} = <b>${n2(m.pd / KGF, 2)} ton/m²</b><br>
      最大側向壓力之高度 = ${n2(r.pmax / KGF, 2)} ton/m² ÷ ${n2(r.gamma / KGF, 2)} ton/m³ = <b>${n2(r.hc, 2)} m</b></div>`;
    mh += `<p class="xlpara">側向壓力分佈示意如下${m.pDist ? `（主墊條間距依各高度之局部壓力 p(z) = min(γ(H − z), P<sub>max</sub>) 配置，上段間距放大，上限 ${m.s2cap} mm；各構件取控制位置之局部壓力檢核）` : '（全高以 P<sub>max</sub> 均布檢核）'}：</p>`;
    mh += `<div class="figwrap">${figSvg(DR.pressureChart(r, m.h, m.factor), 'pchart', wmText).replace('class="fig pchart"', 'class="fig pchart" style="max-height:72mm"')}</div>`;
    pages.push(mh);
    const mem = (k) => res.members.find((x) => x.key === k);
    const t = res.tie;
    // 構件檢核各節（每節另起一頁，如 Excel 之 DESIGN CALCULATION SHEET）
    const sheet = (title, body) => pages.push(rhHtml + H3(title) + body);
    const plyM = mem('plywood'), secM = mem('secondary'), priM = mem('primary');
    sheet(`檢核${plyNm}`, xlMember(m, plyM, { isPly: true, coef: m.coef, trib: 1000, spanTxt: L.wall ? '上頂樑列距' : '次墊條間距' }));
    sheet(`檢核${xlName(m.secondary)}${L.wall ? '（橫放）' : ''}`, xlMember(m, secM, { coef: m.coef, trib: L.s1act, tribTxt: '負擔寬度 s₁', spanTxt: L.wall ? '直立蜂巢鋼最大間距' : '主墊條最大間距', p: m.cases.secondary.q, loc: m.cases.secondary.label }));
    let priBody = xlMember(m, priM, { coef: m.coefPri, trib: m.cases.primary.trib, tribTxt: '負擔寬度', spanTxt: L.wall ? '控制之螺桿間距' : L.corner ? '相鄰面蜂巢鋼中心間距' : L.tieMode === 'inside' ? '螺桿間距' : '繫桿間距', p: m.cases.primary.q, loc: m.cases.primary.label }) + spliceHtml(m);
    priBody += L.wall
      ? `<table class="t sm"><tr><th>蜂巢鋼</th><th>距牆端 x (mm)</th><th>左側間距 (mm)</th><th>負擔寬度 (mm)</th><th>使用率</th><th>判定</th></tr>${m.priInfo.map((q) => `<tr><td>${q.i + 1}</td><td>${n2(q.x, 0)}</td><td>${n2(q.left, 0)}</td><td>${n2(q.trib, 0)}</td><td>${n2(q.ratio * 100, 1)}%</td><td>${ST[q.status]}</td></tr>`).join('')}</table>`
      : `<table class="t sm"><tr><th>層</th><th>距底 z (mm)</th><th>下方間距 (mm)</th><th>負擔寬度 (mm)</th><th>局部側壓 p (kN/m²)</th><th>主墊條使用率</th><th>繫桿拉力 (kN)</th><th>判定</th></tr>${m.levelInfo.map((li) => `<tr><td>${li.i + 1}</td><td>${n2(li.z, 0)}</td><td>${n2(li.below, 0)}</td><td>${n2(li.trib, 0)}</td><td>${n2(li.p, 2)}</td><td>${n2(li.chk.ratio * 100, 1)}%</td><td>${n2(li.tie, 2)}</td><td>${ST[li.status]}</td></tr>`).join('')}</table>`;
    sheet(`檢核${xlName(m.primary)}${m.primary.joint ? '（含續接點）' : ''}`, priBody);
    // 螺桿、盤帽之容許荷載（Excel：依試驗報告／型錄安全荷重）
    const shNum = t.share === 1 ? '' : t.share < 0.6 ? '0.5 × ' : '0.707 × ';
    const Tkg = t.force * 1000 / KGF;
    let tb = `<div class="xlbox">${t.label ? `控制位置：${esc(t.label)}<br>` : ''}${m.tieName}拉力 T = ${shNum}p × h × b = ${shNum}${n2(t.q, 2)} × ${n2(t.trib / 1000, 3)} × ${n2(t.width / 1000, 3)} = <b>${n2(t.force, 2)} kN</b> = ${n2(t.force / KGF, 3)} ton = <b>${n2(Tkg, 1)} kg</b></div>`;
    if (tie) {
      tb += `<div class="xlbox y">依據 ${esc(tie.code)} Ø${tie.dia} ${esc(tie.thread)}螺桿型錄／試驗報告（詳附錄四）：安全荷重 = <b>${tie.rod.toLocaleString()} kg</b><br>∴ ${esc(tie.code)} Ø${tie.dia} 螺桿之荷載 = ${n2(Tkg, 1)} kg ${lt(Tkg, tie.rod)} ${tie.rod.toLocaleString()} kg　${okTx(Tkg / tie.rod, m)}</div>`;
      if (tie.plate) tb += `<div class="xlbox y">依據 盤帽 ${esc(tie.plate.code)} Ø${tie.plate.dia}（${esc(tie.plate.thread)}）型錄（詳附錄四）：安全荷重 = <b>${tie.plate.safe.toLocaleString()} kg</b><br>∴ 盤帽 ${esc(tie.plate.code)} 之荷載 = ${n2(Tkg, 1)} kg ${lt(Tkg, tie.plate.safe)} ${tie.plate.safe.toLocaleString()} kg　${okTx(Tkg / tie.plate.safe, m)}</div>`;
      tb += `<p class="xc">容許拉力 T<sub>a</sub> = ${tie.plate ? 'min(螺桿, 盤帽)' : '螺桿'} = ${tie.safeKgf.toLocaleString()} kg = ${n2(t.capacity, 2)} kN；T / T<sub>a</sub> = ${n2(t.ratio, 3)}　${okTx(t.ratio, m)}</p>`;
    } else tb += t.capacity ? `<p class="xc">自訂容許拉力 ${n2(t.capacity, 2)} kN；T / T<sub>a</sub> = ${n2(t.ratio, 3)}　${okTx(t.ratio, m)}</p>` : '<p class="xc">未輸入容許拉力，不檢核。</p>';
    if (L.wall) tb += `<table class="t sm"><tr><th>螺桿列</th><th>距底 z (mm)</th><th>下方間距 (mm)</th><th>負擔高度 (mm)</th><th>局部側壓 p (kN/m²)</th><th>拉力 (kN)</th><th>判定</th></tr>${m.levelInfo.map((li) => `<tr><td>${li.i + 1}</td><td>${n2(li.z, 0)}</td><td>${n2(li.below, 0)}</td><td>${n2(li.trib, 0)}</td><td>${n2(li.p, 2)}</td><td>${n2(li.tie, 2)}</td><td>${ST[li.status]}</td></tr>`).join('')}</table>`;
    else if (L.corner) tb += `<p class="xlpara sm">L 型柱模${m.cornerOnly ? '：角隅斜拉螺桿拉力 = 相鄰兩面端部反力之合力 = √2 × ½·p·h·b' : `（已補穿柱螺桿）：每層 X 向 ${L.tieX.length} 支、Y 向 ${L.tieY.length} 支`}${opt.corner ? '；矩形連接器及蜂巢鋼軸拉檢核另見「L 型角隅／矩形連接器」章。' : '。'}</p>`;
    else tb += `<p class="xlpara sm">${L.tieMode === 'inside' ? `柱內繫：每層 X 向 ${L.tieX.length} 支、Y 向 ${L.tieY.length} 支螺桿穿柱（PVC 套管），每支負擔寬度 b = ${n2(t.width, 0)} mm。` : '柱模每層 X、Y 向各 2 支繫桿，每支承受柱箍載重之一半。'}</p>`;
    sheet(`檢核${m.tieName === '角隅斜拉螺桿' ? '角隅斜拉螺桿' : '螺桿'}、盤帽之容許荷載`, tb);
    // 端部懸臂
    const cm = mem('cantilever');
    if (cm) sheet(`檢核${xlName(m.secondary)}端部懸臂`, `<p class="xlpara">${L.wall ? (L.units ? `上頂樑於各單元最外側直立蜂巢鋼以外以懸臂檢核，最大懸臂 a = ${n2(L.secCant, 0)} mm。` : `上頂樑於牆端以懸臂檢核：左端 a = ${n2(L.bottomGap, 0)} mm、右端 a = ${n2(L.topGap, 0)} mm，取大者。`) : `模板上下端最外層主墊條以外之次墊條以懸臂檢核：底部 a = ${n2(L.bottomGap, 0)} mm（p = ${n2(m.cantBot.p, 2)} kN/m²）、頂部 a = ${n2(L.topGap, 0)} mm（p = ${n2(m.cantTop.p, 2)} kN/m²）${L.sec.total > L.H ? `，上頂樑另伸出模板頂 ${n2(L.sec.total - L.H, 0)} mm 不受力` : ''}，取大者。`}</p>`
      + xlMember(m, cm, { coef: D.SUPPORT.cantilever, trib: L.s1act, tribTxt: '負擔寬度 s₁', spanTxt: '懸臂長', p: m.cases.cantilever.q, loc: m.cases.cantilever.label }));
    const pcm = L.wall ? mem('priCantilever') : null;
    if (pcm) sheet(`檢核${xlName(m.primary)}端部懸臂`, `<p class="xlpara">直立蜂巢鋼於最下、最上支螺桿以外以懸臂檢核：底部 a = ${n2(L.tieGapBot, 0)} mm、頂部 a = ${n2(L.tieGapTop, 0)} mm，取 p·a² 大者。</p>`
      + xlMember(m, pcm, { coef: D.SUPPORT.cantilever, trib: m.cases.primary.trib, tribTxt: '負擔寬度', spanTxt: '懸臂長', p: m.cases.priCantilever.q, loc: m.cases.priCantilever.label }));

    // ---- 可勾選章節 ----
    let oh = '';
    const oH2 = (title) => H2(title, !oh);
    if (opt.corner) {
      oh += oH2('L 型角隅／矩形連接器');
      if (m.cornerChk) {
        const k = m.cornerChk;
        oh += `<p>L 型柱模：蜂巢鋼以相鄰面蜂巢鋼中心為支點之單跨簡支梁檢核（跨距 ${n2(L.s3act, 0)} mm）；角隅斜拉螺桿拉力 = 相鄰兩面端部反力之合力 = √2 × ½·p·h·b（見構件檢核章）；矩形連接器螺栓受拉 R = ½·p·h·b；蜂巢鋼另以相鄰面反力為軸拉，與彎矩組合檢核。</p>`
          + `<div class="eq">矩形連接器：R = ½ × ${n2(t.q, 2)} × ${n2(t.trib, 0)} × ${n2(t.width, 0)} ÷ 10⁶ = <b>${n2(k.R, 2)} kN</b>；容許 = 4 × F<sub>t</sub> × A<sub>b</sub> = 4 × ${k.Ft} × ${k.Ab} ÷ 1000 = ${n2(k.Rcap, 1)} kN（5/8" A325）⇒ R / Ra = ${n2(k.rC, 3)}　${ST[A.statusOf(k.rC, m.warn)]}</div>`
          + (k.rT != null ? `<div class="eq">主墊條軸拉＋彎矩：T<sub>a</sub> = 0.6 F<sub>y</sub> A = 0.6 × ${k.Fy} × ${n2(k.A, 0)} ÷ 1000 = ${n2(k.Ta, 1)} kN；N / T<sub>a</sub> + M / M<sub>a</sub> = ${n2(k.rN, 3)} + ${n2(k.rb, 3)} = ${n2(k.rT, 3)}　${ST[A.statusOf(k.rT, m.warn)]}</div>` : '');
      } else if (m.hybChk) {
        const k = m.hybChk, sb = k.sb;
        oh += `<p>L 型柱模（角隅＋${k.dir} 向長邊面補穿柱螺桿）：長邊蜂巢鋼以角隅及穿柱螺桿為支點之連續梁（最大跨距 ${n2(k.Lc, 0)} mm），穿柱螺桿拉力取中間支點反力 1.25·p·h·L（保守）；短邊蜂巢鋼以角隅為支點之單跨簡支梁（跨距 ${n2(k.Ls, 0)} mm）；角隅斜拉螺桿拉力 = 長、短邊端部反力（各取 ½·p·h·L，保守）之合力；矩形連接器螺栓受拉取兩者大值；蜂巢鋼另以相鄰面反力為軸拉，與彎矩組合檢核。</p>`
          + `<div class="eq">短邊主墊條（${esc(k.label)}）：w = ${n2(k.wS, 2)} N/mm，L = ${n2(k.Ls, 0)} mm，簡支：彎曲 ${n2(sb.bend.act, 2)} / ${n2(sb.bend.allow, 2)} ${sb.bend.unit}、剪力 ${n2(sb.shear.act, 2)} / ${n2(sb.shear.allow, 2)} ${sb.shear.unit}、撓度 ${n2(sb.delta, 2)} / ${n2(sb.deltaAllow, 2)} mm ⇒ 使用率 ${n2(k.rS, 3)}　${ST[A.statusOf(k.rS, m.warn)]}</div>`
          + (k.rT != null ? `<div class="eq">角隅斜拉螺桿：R<sub>L</sub> = ½·p·h·L<sub>L</sub> = ${n2(k.RL, 2)} kN、R<sub>S</sub> = ½·p·h·L<sub>S</sub> = ${n2(k.RS, 2)} kN，T = √(R<sub>L</sub>² + R<sub>S</sub>²) = <b>${n2(k.T, 2)} kN</b>；容許 ${n2(k.cap, 2)} kN ⇒ ${n2(k.rT, 3)}　${ST[A.statusOf(k.rT, m.warn)]}</div>` : '')
          + `<div class="eq">矩形連接器：R = max(R<sub>L</sub>, R<sub>S</sub>) = ${n2(k.R, 2)} kN；容許 4 × 303 × 198 ÷ 1000 = ${n2(k.Rcap, 1)} kN（5/8" A325）⇒ ${n2(k.rC, 3)}　${ST[A.statusOf(k.rC, m.warn)]}</div>`
          + (k.rAx != null ? `<div class="eq">主墊條軸拉＋彎矩：T<sub>a</sub> = 0.6 F<sub>y</sub> A = ${n2(k.Ta, 1)} kN；長邊 ${n2(k.RS / k.Ta, 3)} + ${n2(k.pmRb, 3)}、短邊 ${n2(k.RL / k.Ta, 3)} + ${n2(sb.rb, 3)} ⇒ ${n2(k.rAx, 3)}　${ST[A.statusOf(k.rAx, m.warn)]}</div>` : '')
          + `<p>每層 ${k.dir} 向（長邊）面穿柱螺桿 ${L.tiesPerLevel} 支，螺桿平行短邊穿柱（PVC 套管 by site）。</p>`;
      }
    }
    if (opt.brace) {
      const b = m.brace, k = b.check;
      oh += oH2('斜撐（AISC 軸壓）');
      const one = (bb, kk, tag) => `<div class="eq"><b>${esc(bb.label)}${tag}</b>，L = ${n2(bb.len, 0)} mm、θ = ${bb.ang}°<br>`
        + `容許軸力依 AISC 計算（ASD-89 E2，P<sub>a</sub> = F<sub>a</sub>·A）：${bb.cap.parts.map((q) => `${q.name}：KL/r = ${n2(q.KLr, 0)}，F<sub>a</sub> = ${n2(q.Fa, 1)} MPa，P<sub>a</sub> = ${n2(q.Pa, 1)} kN`).join('；')}，取小者 P<sub>a</sub> = ${n2(kk.Pa, 1)} kN<br>`
        + `P / P<sub>a</sub> = ${n2(kk.P, 2)} / ${n2(kk.Pa, 1)} = ${n2(kk.ratio, 3)}　${ST[A.statusOf(kk.ratio, m.warn)]}</div>`;
      oh += `<p>斜撐上端 ${b.wall ? `距底 ${n2(b.z, 0)} mm` : `第 ${b.level + 1} 層主墊條`}，共 ${b.n} 支${b.perRow === 2 ? '（每排上、下 2 支）' : ''}。斜撐上端高度 ≥ 模板高 50%。鋼管／調整器 F<sub>y</sub> = ${k.Fy} MPa（2,520 kgf/cm²）、E = ${n2(k.E / M.KGF / 1e6, 2)}×10⁶ kgf/cm²（固定）；蜂巢鋼依型錄。</p>`
        + `<div class="eq"><b>設計荷重取螺桿最大拉力</b>（保守，同公司計算書）：T<sub>max</sub> = ${n2(k.PT, 2)} kN（${n2(k.PT / KGF, 2)} t）${k.P0 ? `；指定設計軸力 P<sub>0</sub> = ${n2(k.P0, 1)} kN（${n2(k.P0 / KGF, 2)} t）` : ''}<br>`
        + `P = ${k.P0 ? 'max(T<sub>max</sub>, P<sub>0</sub>)' : 'T<sub>max</sub>'} = <b>${n2(k.P, 2)} kN</b>（${n2(k.P / KGF, 2)} t）</div>`
        + one(b, k, b.lower ? '（上支）' : '') + (b.lower && b.lower.cap ? one(b.lower, b.lower.check, '（下支）') : '');
    }
    if (opt.hexPin) {
      oh += oH2(`六角插銷（Ø${HP.dia} ${HP.mat}）`);
      const use = [m.pinChk ? '斜撐上、下端' : '', m.platChk ? '施工平台托架' : '', L.units && (L.pipeZ || []).length ? '蜂巢鋼緊結' : ''].filter(Boolean).join('、');
      oh += `<p>插銷材質 ${HP.mat}（ISO 898-1），F<sub>y</sub> = ${n2(HP.Fy, 0)} MPa（≈ ${n2(HP.Fy / KGF * 10, 0)} kgf/cm²），單剪容許 V<sub>a</sub> = 0.4 F<sub>y</sub> · π/4 · d² = 0.4 × ${n2(HP.Fy, 0)} × π/4 × ${HP.dia}² ÷ 1000 = <b>${n2(HP.Va, 2)} kN／支</b>（${n2(HP.Va * 1000 / KGF, 0)} kgf）；二片板夾住時為雙剪 2V<sub>a</sub> = ${n2(2 * HP.Va, 2)} kN。插銷穿蜂巢鋼小孔時，另檢核蜂巢鋼 C 腹板（${HP.bb.tw}t、F<sub>u</sub> = ${HP.bb.Fu} MPa）孔承壓 R<sub>b</sub> = 2 × 1.2F<sub>u</sub>·d·t = 2 × 1.2 × ${HP.bb.Fu} × ${HP.dia} × ${HP.bb.tw} ÷ 1000 = <b>${n2(HP.Rb, 1)} kN</b>，取雙剪與承壓之小者為容許值（通常由承壓控制）。本案使用位置：${use || '-'}。</p>`;
    }
    if (opt.bracePin) {
      const k = m.pinChk, b = m.brace, kk = b.check;
      oh += oH2('斜撐插銷');
      oh += `<div class="eq">設計軸力 P = ${kk.P0 ? `max(T<sub>max</sub> = ${n2(kk.PT, 1)}, P<sub>0</sub> = ${n2(kk.P0, 1)})` : `T<sub>max</sub>（螺桿最大拉力）`} = <b>${n2(k.P, 2)} kN</b>（${esc(b.label)}，θ = ${b.ang}°）<br>`
        + `各接點 1 支插銷、雙剪（接點：${k.joints}；二片板夾住，串聯受力相同）：插銷雙剪 2 V<sub>a</sub> = 2 × ${n2(k.Va, 2)} = ${n2(k.Vd, 2)} kN ⇒ ${n2(k.r1, 3)}；蜂巢鋼腹板承壓 R<sub>b</sub> = 2 × 1.2 × ${k.Fu} × ${k.dia} × ${k.tw} ÷ 1000 = ${n2(k.Rb, 1)} kN ⇒ ${n2(k.r2, 3)}；取大者 ${n2(k.ratio, 3)}　${ST[A.statusOf(k.ratio, m.warn)]}</div>`;
    }
    if (opt.platBk || opt.platPin || opt.platRail || opt.platPlank) {
      const b = m.platBkChk, p = m.platChk, PF = M.PLATFORM, pl = m.plat;
      oh += oH2('施工平台');
      oh += `<p>${PF.name}：${PF.spec}；${pl.wall ? `每層每支直立蜂巢鋼 1 支托架${pl.sides === 2 ? '（雙側）' : ''}` : `每層 ${pl.faces} 面 × ${PF.colPerFace} 支，接水平蜂巢鋼（90° 蜂巢鋼斜撐座）`}，共 ${pl.z.length} 層、${pl.n} 支；托架內端 ${PF.bracket.tongue} 舌板插入蜂巢鋼 50 縫，以六角插銷 ×${PF.pins} 固定，舌板後擋塊 ${PF.bracket.stopL}×${PF.bracket.stopW} 貼蜂巢鋼翼面承壓。</p>`;
      if (opt.platBk) oh += H3(`托架（□${b.H}×${b.B}×${b.t}t）`) + `<div class="eq"><b>托架</b>（□${b.H}×${b.B}×${b.t}t，F<sub>y</sub> = ${b.Fy} MPa）：活載重 q = ${n2(b.q, 2)} kN/m²（含踏板、人員、機具），托架負擔長 s = ${n2(b.s, 0)} mm，w = q · s = <b>${n2(b.w, 2)} kN/m</b>；懸臂 L = ${b.Lc} mm（擋塊面至托架端，保守全長均布）<br>`
        + `護欄立桿荷重 P<sub>r</sub> = 75 kgf = ${n2(b.Pr, 3)} kN 作用於立桿頂 h = ${b.hr} mm（營造安全衛生設施標準第 20 條），保守全數疊加：P<sub>r</sub>·h = ${n2(b.Mr, 3)} kN·m<br>`
        + `M = w·L²/2 + P<sub>r</sub>·h = ${n2(b.Mq, 3)} + ${n2(b.Mr, 3)} = ${n2(b.M, 3)} kN·m，f<sub>b</sub> = M/S = ${n2(b.fb, 1)} MPa（S = ${n2(b.Sx / 1e3, 1)}×10³ mm³）≦ 0.6F<sub>y</sub> = ${n2(b.Fb, 0)} MPa ⇒ ${n2(b.rb, 3)}<br>`
        + `V = w·L = ${n2(b.V, 2)} kN，f<sub>v</sub> = V/A<sub>w</sub> = ${n2(b.fv, 1)} MPa（A<sub>w</sub> = ${n2(b.Aw, 0)} mm²）≦ 0.4F<sub>y</sub> = ${n2(b.Fv, 0)} MPa ⇒ ${n2(b.rv, 3)}<br>`
        + `δ = wL⁴/8EI = ${n2(b.dl, 2)} mm（I = ${n2(b.I / 1e4, 1)}×10⁴ mm⁴）≦ L/${b.deflRatio} = ${n2(b.da, 2)} mm ⇒ ${n2(b.rd, 3)}；取大者 ${n2(b.ratio, 3)}　${ST[A.statusOf(b.ratio, m.warn)]}</div>`;
      if (opt.platPin) oh += H3('托架插銷') + `<div class="eq"><b>托架插銷</b>（每托架 ${p.n} 支，舌板插入蜂巢鋼縫由兩側夾住，雙剪）：力偶由插銷與擋塊下緣承壓構成，力臂 a = 托架高/2 = ${p.arm} mm<br>`
        + `H = M/a = ${n2(p.Hp, 2)} kN，F = √(V² + H²) = √(${n2(p.V, 2)}² + ${n2(p.Hp, 2)}²) = <b>${n2(p.F, 2)} kN</b><br>`
        + `插銷雙剪 2V<sub>a</sub> = ${n2(p.Vd, 2)} kN ⇒ ${n2(p.r1, 3)}；蜂巢鋼腹板承壓 2 × 1.2F<sub>u</sub>·d·t = 2 × 1.2 × ${p.Fu} × ${p.dia} × ${p.tw} ÷ 1000 = ${n2(p.Rb, 1)} kN ⇒ ${n2(p.r2, 3)}；取大者 ${n2(p.ratio, 3)}　${ST[A.statusOf(p.ratio, m.warn)]}</div>`;
      const rl = m.platRailChk, pk = m.platPlankChk;
      if (opt.platRail) oh += H3(`護欄桿柱（${rl.spec}）`) + `<div class="eq">護欄水平荷重 P = 75 kgf = ${n2(rl.Pr, 3)} kN 作用於桿柱頂 h = ${rl.hr} mm（營造安全衛生設施標準第 20 條），桿柱以懸臂檢核（F<sub>y</sub> = ${rl.Fy} MPa）<br>`
        + `Z = ${n2(rl.Z / 1e3, 2)} cm³、A = ${n2(rl.A / 100, 2)} cm²；M = P·h = ${n2(rl.M, 3)} kN·m，f<sub>b</sub> = M/Z = ${n2(rl.fb, 1)} MPa ≦ 0.6F<sub>y</sub> = ${n2(rl.Fb, 1)} MPa ⇒ ${n2(rl.rb, 3)}<br>`
        + `τ = 2V/A = ${n2(rl.fv, 2)} MPa ≦ 0.4F<sub>y</sub> = ${n2(rl.Fv, 1)} MPa ⇒ ${n2(rl.rv, 3)}；頂端撓度 PL³/3EI = ${n2(rl.dl, 1)} mm（參考）；取大者 ${n2(rl.ratio, 3)}　${ST[A.statusOf(rl.ratio, m.warn)]}</div>`;
      if (opt.platPlank) oh += H3(`踏板（${pk.w}×${pk.t}t）`) + `<div class="eq">踏板簡支於相鄰托架間，L = 托架間距 ${n2(pk.L, 0)} mm；每片寬 ${pk.w} mm 負擔 w = q × ${pk.w} = ${n2(pk.q, 2)} × ${pk.w} ÷ 1000 = <b>${n2(pk.wp, 3)} kN/m</b><br>`
        + `斷面（公司計算書）Z<sub>b</sub> = ${n2(pk.Z / 1e3, 2)} cm³、I = ${n2(pk.I / 1e4, 2)} cm⁴；M = wL²/8 = ${n2(pk.M, 3)} kN·m，f<sub>b</sub> = M/Z<sub>b</sub> = ${n2(pk.fb, 1)} MPa ≦ 0.6F<sub>y</sub> = ${n2(pk.Fb, 1)} MPa ⇒ ${n2(pk.rb, 3)}<br>`
        + `δ = 5wL⁴/384EI = ${n2(pk.dl, 2)} mm ≦ ${pk.da} mm ⇒ ${n2(pk.rd, 3)}；取大者 ${n2(pk.ratio, 3)}　${ST[A.statusOf(pk.ratio, m.warn)]}</div>`;
    }
    const WP = M.WALL_UNIT_PARTS;
    if (opt.channel) {
      oh += oH2(`槽鋼（${WP.channel.spec}）`);
      oh += `<p>蜂巢鋼${L.chanBottom ? '頂端及底端' : '頂端'}封板鎖${WP.channel.name} ${WP.channel.spec}（每處 ${WP.channel.boltsPer} 組 ${WP.channel.bolt}），連結同一單元內直立蜂巢鋼，維持蜂巢鋼間距；屬構造固定件，不承受混凝土側壓力。</p>`
        + `<table class="t sm"><tr><th>單元寬 (mm)</th><th>直立蜂巢鋼</th><th>${L.chanBottom ? '頂、底端' : '頂端'}槽鋼</th></tr>${
          L.units.filter((u, i, a) => a.findIndex((v) => v.w === u.w) === i).map((u) => `<tr><td>${u.w}</td><td>${u.n} 支 @ ${u.s}</td><td>${(u.chans || []).map((c) => 'L' + c.len).join('＋') || '-'}</td></tr>`).join('')}</table>`;
    }
    if (opt.clamp) {
      oh += oH2('蜂巢鋼緊結＋鋼管');
      oh += `<p>於蜂巢鋼小孔以六角插銷固定${WP.clamp.name}（${WP.clamp.spec}），鎖水平${WP.pipe.name} ${WP.pipe.spec} ${L.pipeZ.length} 層（距底 ${L.pipeZ.map((z) => n2(z, 0)).join('、')} mm，避開螺桿 ±150 mm）；相鄰兩層間各以${WP.swivel.name}鎖${WP.diag.name} 1 支（預設 ${WP.diag.def / 1000} m，不夠長加長、水平投影超過單元寬則縮短），防止吊模、移模時蜂巢鋼間距位移；屬構造固定件，不承受混凝土側壓力。</p>`
        + `<table class="t sm"><tr><th>單元寬 (mm)</th><th>水平鋼管</th><th>斜拉鋼管</th></tr>${
          L.units.filter((u, i, a) => a.findIndex((v) => v.w === u.w) === i).map((u) => `<tr><td>${u.w}</td><td>${(u.pipes || []).map((c) => 'L' + c.len).join('＋') || '-'}</td><td>${[...new Set((u.segs[0].diags || []).map((d) => 'L' + d.len))].join('／') || '-'}</td></tr>`).join('')}</table>`;
    }
    if (opt.jointRod) {
      const rr = m.rules.find((x) => x.key === 'jointRod');
      oh += oH2('單元續接螺桿');
      oh += `<p>相鄰牆模單元交界 ${L.joints.length} 處${L.sides === 2 ? '（兩面）' : ''}，每處以 ${L.linkZ.length} 支螺桿（${m.tieOpt ? `${m.tieOpt.code} ${m.tieOpt.thread} Ø${m.tieOpt.dia}` : '同繫桿'}）穿過交界兩支直立蜂巢鋼大孔（Ø${M.BASEBEAM_SLOT.bigDia}），兩端以盤帽鎖緊，距底 ${L.linkZ.map((z) => n2(z, 0)).join('、')} mm；須避開螺桿、緊結鋼管 100 mm 及縫內加勁板、封板。用於單元間定位連結，不承受混凝土側壓力（側壓力由對拉螺桿承受）。${rr ? `　判定：${ST[rr.status]}` : ''}</p>`;
    }
    if (oh) pages.push(oh);

    // ---- 上頂樑搭接及配置檢核（固定）----
    let lh = H2('上頂樑搭接及配置檢核', true);
    if (L.wall) {
      const w = m.primary.width;
      if (L.units) {
        lh += `<p>牆模採系統模單元，每面 ${L.unitList.map((x) => (x / 1000).toFixed(2)).join(' + ')} = ${(L.Bf / 1000).toFixed(2)} m${L.unitGap > 0 ? `，牆長差額 ${n2(L.unitGap, 0)} mm 以補板（by site）補足` : L.unitGap < 0 ? `，超出牆長 ${n2(-L.unitGap, 0)} mm（牆端封頭板置於模板內）` : ''}，兩面相同；混凝土類型 ${L.unitType === 'scc' ? 'SCC 自充填（蜂巢鋼間距 0.85 m）' : '一般 RC（蜂巢鋼間距 1.7 m）'}。</p>`;
        lh += `<table class="t"><tr><th>單元寬 (mm)</th><th>上頂樑</th><th>直立蜂巢鋼</th><th>上頂樑端懸臂 (mm)</th><th>備註</th></tr>${
          L.units.filter((u, i, a) => a.findIndex((v) => v.w === u.w) === i).map((u) => `<tr><td>${u.w}</td><td>TB${u.tb}</td><td>${u.n} 支 @ ${u.s}</td><td>${n2(u.cant, 0)}</td><td class="l sm">${esc(u.note || '')}</td></tr>`).join('')}</table>`;
        if ((L.unitWarn || []).length) lh += `<p>${L.unitWarn.map((x) => `⚠ ${esc(x)}`).join('<br>')}</p>`;
      } else if (m.secondary.lengths) {
        lh += `<p>上頂樑橫放，沿牆長以並排搭接接長（不可對接，次段錯開 50 mm、不在同一水平線）；每個搭接段內須有 2 支直立蜂巢鋼整寬壓住。夾板水平接縫上之錯開段以角木補強（by site，不計數量）。</p>`;
        lh += `<p>上頂樑分段（由左至右）：${L.sec.pieces.map((q, i) => `TB${q}（${n2(L.sec.starts[i], 0)}～${n2(L.sec.starts[i] + q, 0)}）`).join('、')}。</p>`;
        lh += `<table class="t"><tr><th>搭接段</th><th>範圍（距牆端 mm）</th><th>搭接長 (mm)</th><th>段內整寬壓住之直立蜂巢鋼 x (mm)</th><th>支數</th><th>判定</th></tr>${
          L.sec.laps.length ? L.sec.laps.map((lp, i) => {
            const rr = m.rules.find((x) => x.key === `lap${i}`) || {};
            const inside = L.priX.filter((x) => x - w / 2 >= lp.z0 - 0.5 && x + w / 2 <= lp.z1 + 0.5);
            return `<tr><td>${i + 1}</td><td>${n2(lp.z0, 0)}～${n2(lp.z1, 0)}</td><td>${n2(lp.len, 0)}</td><td>${inside.map((x) => n2(x, 0)).join('、') || '-'}</td><td>${inside.length}</td><td>${ST[rr.status || 'ng']}</td></tr>`;
          }).join('') : '<tr><td colspan="6">單支上頂樑，無搭接</td></tr>'}</table>`;
      }
      lh += `<table class="t"><tr><th>類別</th><th>項目</th><th>說明</th><th>判定</th></tr>${rules.map((x) => `<tr><td>${x.group}</td><td>${esc(x.label)}</td><td>${esc(x.detail)}</td><td>${ST[x.status]}</td></tr>`).join('')}</table>`;
      lh += `<p>上頂樑每面 ${L.secZ.length} 列，距底 ${L.secZ.map((z) => n2(z, 0)).join('、')} mm。<br>直立蜂巢鋼每面 ${L.priX.length} 支，距牆端 ${L.priX.map((x) => n2(x, 0)).join('、')} mm，長 ${L.pri.pieces.map((q) => 'BB' + q).join('+')}${L.splicesPerBeam ? `（續接 ${L.splicesPerBeam} 處，${M.BASEBEAM_SPLICE.bolts} 組 ${M.BASEBEAM_SPLICE.spec}）` : ''}。<br>螺桿沿每支蜂巢鋼 ${L.levels} 支，距底 ${L.tieZ.map((z) => n2(z, 0)).join('、')} mm，避開上頂樑列，穿過蜂巢鋼中央 50 mm 縫，並閃過縫內焊接加勁板（${M.BASEBEAM_SLOT.stiffNote}）及續接封板（10 mm）：螺桿中心距板中心 ≥ 板厚/2 + 螺桿半徑 + 10 mm；兩端以${tie && tie.plate ? `盤帽 ${tie.plate.code}` : '盤帽'}（墊板＋螺帽）鎖固；穿牆段加 PVC 套管（長＝牆厚，兩端錐形止水塞），拆模後螺桿抽出回收。</p>`;
    } else {
      if (m.secondary.lengths) {
        lh += `<p>上頂樑不可對接，僅能並排搭接（上段往面板中央側錯開 50 mm，不在同一垂直線）；每個搭接段內須有 2 排主墊條整寬壓住（柱模 X、Y 向主墊條上下錯開，斷面帶寬 2 × ${m.primary.width} mm）。夾板垂直接縫上之錯開段以角木補強（by site，不計數量）。</p>`;
        lh += `<p>上頂樑分段（由下而上）：${L.sec.pieces.map((p, i) => `TB${p}（${n2(L.sec.starts[i], 0)}～${n2(L.sec.starts[i] + p, 0)}）`).join('、')}。</p>`;
        lh += `<table class="t"><tr><th>搭接段</th><th>範圍 (mm)</th><th>搭接長 (mm)</th><th>段內整寬壓住之主墊條 z (mm)</th><th>排數</th><th>判定</th></tr>${
          L.sec.laps.length ? L.sec.laps.map((lp, i) => {
            const rr = m.rules.find((x) => x.key === `lap${i}`) || {};
            const inside = L.priZ.filter((z) => { const b = A.priBand(m, z); return b.lo >= lp.z0 - 0.5 && b.hi <= lp.z1 + 0.5; });
            return `<tr><td>${i + 1}</td><td>${n2(lp.z0, 0)}～${n2(lp.z1, 0)}</td><td>${n2(lp.len, 0)}</td><td>${inside.map((z) => n2(z, 0)).join('、') || '-'}</td><td>${inside.length}</td><td>${ST[rr.status || 'ng']}</td></tr>`;
          }).join('') : '<tr><td colspan="6">單支上頂樑，無搭接</td></tr>'}</table>`;
      } else lh += `<p>次墊條（${esc(m.secondary.name)}）無標準長度分段，不需搭接檢核。</p>`;
      if (L.tieMode === 'inside') lh += `<p>柱內繫螺桿穿柱（PVC 套管），距柱角位置：X 向 ${L.tieX.map((x) => n2(x, 0)).join('、')} mm；Y 向 ${L.tieY.map((x) => n2(x, 0)).join('、')} mm，須距上頂樑中心 ≥ 60 mm。</p>`;
      lh += `<table class="t"><tr><th>類別</th><th>項目</th><th>說明</th><th>判定</th></tr>${rules.map((x) => `<tr><td>${x.group}</td><td>${esc(x.label)}</td><td>${esc(x.detail)}</td><td>${ST[x.status]}</td></tr>`).join('')}</table>`;
      const f0 = L.faces[0];
      lh += `<p>次墊條位置（${esc(f0.label)}，距面板左緣 mm）：${f0.secX.map((x) => n2(x, 0)).join('、')}${L.faces[1] ? `；${esc(L.faces[1].label)}：${L.faces[1].secX.map((x) => n2(x, 0)).join('、')}` : ''}。<br>主墊條共 ${L.levels} 層，距模板底 ${L.priZ.map((z) => n2(z, 0)).join('、')} mm。</p>`;
    }
    pages.push(lh);

    // ---- 材料數量表（可勾選）----
    if (opt.bom) {
      pages.push(H2('材料數量表', true) + `<p>${elName}${P.item ? ' ' + esc(P.item) : ''}，每座數量 × ${bom.nQty} 座。數量為估算值，未計損耗、轉用及牆端模；夾板以裁切排版計算。${opt.brace ? '' : '斜撐僅供垂直度調整，未列入本表。'}</p>
      <table class="t"><tr><th style="width:6%">項次</th><th style="width:22%">材料名稱</th><th style="width:15%">規格</th><th style="width:9%">每座數量</th><th style="width:9%">總數量</th><th style="width:7%">單位</th><th>備註</th></tr>${
        items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.name)}</td><td>${specHtml(it.spec)}</td><td>${it.qty}</td><td>${it.total}</td><td>${it.unit}</td><td class="l sm">${esc(it.note)}</td></tr>`).join('')}</table>`);
    }

    // ---- 檢核結果總表及結論（固定）----
    const concl = bookOverall === 'ok'
      ? `經檢核，各構件使用率均 ≦ ${Math.round(m.warn * 100)}%，且上頂樑搭接、夾板接縫及主墊條配置均符合規定，本模板配置可承受設計側壓力 ${n2(m.pd, 2)} kN/m²，結構安全無虞。`
      : bookOverall === 'warn'
        ? `經檢核，各構件應力及變形均未超過容許值，惟部分項目使用率介於 ${Math.round(m.warn * 100)}%～100% 或配置建議未符合（標示 ⚠），施工時應確實依配置圖施作，必要時縮小間距以預留餘裕。`
        : '經檢核，有項目標示 NG（使用率 &gt; 100% 或配置規則不符），本配置不足以承受設計側壓力，須修改配置後重新檢核，不得依本配置施工。';
    pages.push(H2('檢核結果總表及結論', true) + `<table class="t"><tr><th>項次</th><th>檢核項目</th><th>控制因素</th><th>使用率</th><th>判定</th></tr>${
      bookItems.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.label)}</td><td>${x.ctrl}</td><td>${n2(x.ratio * 100, 1)}%</td><td>${ST[x.status]}</td></tr>`).join('')}
      ${rules.map((x, i) => `<tr><td>${bookItems.length + i + 1}</td><td>${esc(x.label)}</td><td>${x.group}</td><td>-</td><td>${ST[x.status]}</td></tr>`).join('')}</table>
      <h3>結論</h3><p class="concl ${bookOverall}">${concl}</p>
      <p class="disc">註：本計算書由程式依輸入條件產生，僅供模板設計參考；實際施工應由專業技師依相關規範及現場條件檢核確認。</p>`);

    // ---- 附錄（固定）：比照公司 Excel，附來源依據原件（型錄頁、試驗報告） ----
    const PC = M.PLYWOOD_CODE, PD = M.PLYWOOD_DEFAULT;
    const apxPages = (titleHtml, list, intro = '') => list.forEach(([k, cap], i) => pages.push((i ? rhHtml : titleHtml + intro) + `<div class="figwrap figpage att${i ? '' : ' first'}"><img src="assets/book/${k}.jpg" class="attimg" alt="${esc(cap)}"><div class="cap">${esc(cap)}</div></div>`));
    // 附錄一~二、容許撓度量
    apx = 2; toc.push('附錄一~二、容許撓度量');
    apxPages(rhHtml + '<h2>附錄一~二、容許撓度量</h2>', ATT.defl, `<p class="xlpara sm">本案採用：合板 ${[m.deflPly.abs > 0 ? `δ ≦ ${m.deflPly.abs} mm` : '', m.deflPly.ratio > 0 ? `L/${m.deflPly.ratio}` : ''].filter(Boolean).join('、')}；次墊條、主墊條 ${[m.deflSteel.ratio > 0 ? `L/${m.deflSteel.ratio}` : '', m.deflSteel.abs > 0 ? `${m.deflSteel.abs} mm` : ''].filter(Boolean).join('、')}；端部懸臂 2a/${m.deflSteel.ratio || 360}${opt.platBk ? `；施工平台托架 L/${M.PLATFORM.bracket.deflRatio}` : ''}${opt.platPlank ? `；踏板 ${M.PLATFORM.plank.deflAbs} mm` : ''}。</p>`);
    // 附錄三、ACI347R-14
    apxPages(AP('美國混凝土協會 ACI347R-14', true), [1, 2, 3, 4, 5, 6].map((i) => [`aci-${i}`, `ACI 347R-14 Guide to Formwork for Concrete　Chapter 4 Design（${i}/6）`]), '<p class="xlpara sm">側壓力公式摘要見本附錄末頁。</p>');
    pages.push(rhHtml + `<p class="xlpara"><b>ACI 347R-14　Guide to Formwork for Concrete</b>（§4.2.2 新拌混凝土側壓力）摘要：</p><table class="t"><tr><th>適用條件</th><th>側壓力 C<sub>max</sub> (kPa)</th></tr>
      <tr><td>柱（平面尺寸皆 ≦ 2 m），任何澆置速率</td><td>C<sub>W</sub>·C<sub>C</sub>【7.2 + 785R ÷ (T + 17.8)】</td></tr>
      <tr><td>牆，R &lt; 2.1 m/h 且 h ≦ 4.2 m</td><td>C<sub>W</sub>·C<sub>C</sub>【7.2 + 785R ÷ (T + 17.8)】</td></tr>
      <tr><td>牆，R &lt; 2.1 m/h 且 h &gt; 4.2 m；或 2.1 ≦ R ≦ 4.5 m/h</td><td>C<sub>W</sub>·C<sub>C</sub>【7.2 + 1156 ÷ (T + 17.8) + 244R ÷ (T + 17.8)】</td></tr>
      <tr><td>R &gt; 4.5 m/h、自充填混凝土、坍度 &gt; 175 mm 等</td><td>液壓 ρ·g·h</td></tr></table>
      <p class="xlpara sm">下限 30C<sub>W</sub> kPa；上限液壓 ρ·g·h。單位重係數 C<sub>W</sub>：w &lt; 2240 kg/m³ 時 0.5(1 + w/2320)（≥ 0.80）；2240～2400 時 1.0；w &gt; 2400 時 w/2320。</p>
      <table class="t sm"><tr><th>水泥／摻料</th><th>化學係數 C<sub>C</sub></th></tr>${Object.values(C.CHEMISTRY).map((c) => `<tr><td>${esc(c.label)}</td><td>${c.cc}</td></tr>`).join('')}</table>`);
    // 附錄四、螺桿、盤帽
    apxPages(AP('螺桿、盤帽', true), ATT.tie, `<p class="xlpara sm">本案：${tie ? `${esc(tie.label)} 安全荷重 ${tie.rod.toLocaleString()} kgf${tie.plate ? `；盤帽 ${tie.plate.code}（${tie.thread} Ø${tie.plate.dia}）安全荷重 ${tie.plate.safe.toLocaleString()} kgf` : ''}；容許拉力 = min(螺桿, 盤帽)` : `自訂容許拉力 ${n2(m.tieCap, 1)} kN`}。</p>`);
    // 附錄五、蜂巢鋼 (Base Beam)
    apxPages(AP('蜂巢鋼 (Base Beam)', true), ATT.bb);
    // 附錄六、上頂梁 (Top Beam)
    apxPages(AP('上頂梁 (Top Beam)', true), ATT.tb);
    // 合板依木構造規範時，附 §4.6 容許應力表
    if (m.plyBasis === 'code') pages.push(AP('木構造規範 §4.6 結構用合板容許應力', true) + `<table class="t"><tr><th rowspan="2">厚度 (mm)</th><th rowspan="2">層數</th><th colspan="3">長期容許彎曲應力 Lfb（強向）</th><th colspan="3">Lfb（弱向）</th><th rowspan="2">層內剪斷 Lfr</th><th rowspan="2">E（強／弱向）</th></tr>
      <tr><th>A</th><th>B</th><th>C</th><th>A</th><th>B</th><th>C</th></tr>${
      Object.entries(PC).map(([k, c]) => `<tr><td>${k}</td><td>${c.plies}</td><td>${c.fb0.A}</td><td>${c.fb0.B}</td><td>${c.fb0.C}</td><td>${c.fb90.A}</td><td>${c.fb90.B}</td><td>${c.fb90.C}</td><td>${c.fr.C}</td><td>${n2(c.E0, 0)} / ${n2(c.E90, 0)}</td></tr>`).join('')}</table>
      <p class="xlpara sm">單位 kgf/cm²；CNS 11671 結構用合板 1 級，全斷面，含水率 15%；短期容許應力 = 長期 × 2（預設值 F<sub>b</sub> ${PD.Fb}、F<sub>v</sub> ${PD.Fv}、E ${n2(PD.E, 0)} kgf/cm² 同公司計算書）。</p>`);
    // 附錄 配置圖
    const fv = L.faces[0], nb = !opt.brace;
    // 每張配置圖各佔一頁，置中放大
    const apTitle = AP('配置圖', true);
    figN = 0; const afig = () => `附${CN(apx)}-${++figN}`;
    const figs = [[E.plan(m, { hits: false, noBrace: nb }), `${elName}平面配置圖`], [E.elevation(m, fv.key, { hits: false, noBrace: nb }), `${elName}立面配置圖${m.isWall ? '' : `（${esc(fv.label)}${Math.abs(L.faces[0].width - L.faces[1].width) < 1 ? '，四面相同' : ''}）`}`]];
    if (!m.isWall && Math.abs(L.faces[0].width - L.faces[1].width) >= 1) figs.push([E.elevation(m, L.faces[1].key, { hits: false, noBrace: nb }), `柱模立面配置圖（${esc(L.faces[1].label)}）`]);
    figs.push([E.section(m, { noBrace: nb }), m.isWall ? '牆模斷面圖（切於直立蜂巢鋼）' : '柱模斷面圖（切於 X 向面中央）']);
    figs.forEach(([o, cap], k) => pages.push((k ? rhHtml : apTitle) + `<div class="figwrap figpage">${figSvg(o, 'drawing full', wmText)}<div class="cap">圖 ${afig()}　${cap}</div></div>`));

    pages[1] = `<h1 class="tc">— 目　錄 —</h1><ol class="toc">${toc.map((x) => `<li><span class="tl">${x}</span><span class="dots"></span><span class="pn"></span></li>`).join('')}</ol>`;
    return pages;
  }

  // ---------------------------------------------------------------- 排版：分頁、頁碼、目錄頁碼（同三角背撐架 App）
  function render(target, pagesHtml, rid) {
    const box = document.createElement('div');
    box.className = 'bookmeasure';
    box.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden';
    target.appendChild(box);
    const probe = document.createElement('div'); probe.style.height = '100mm'; box.appendChild(probe);
    const mm = probe.getBoundingClientRect().height / 100; probe.remove();
    const LIM = 262 * mm; // 297 − 上下邊距 2×14 − 頁尾
    const NUM = /^[\s\-−+±~～<>≦≧]*([\d.,]|OK|NG|⚠|Ø?\d)/;
    const alignTable = (tb) => {
      const cols = {};
      Array.from(tb.rows).forEach((r) => { let x = 0; Array.from(r.cells).forEach((c) => { const k = x; x += c.colSpan || 1; if (c.tagName !== 'TD') return; const tx = c.textContent.trim(); if (!tx || tx === '-') return; cols[k] = cols[k] || [0, 0]; cols[k][1]++; if (NUM.test(tx)) cols[k][0]++; }); });
      Array.from(tb.rows).forEach((r) => { let x = 0; Array.from(r.cells).forEach((c) => { const k = x; x += c.colSpan || 1; if (c.tagName !== 'TD' || c.classList.contains('l')) return; const s = cols[k]; c.style.textAlign = s && s[0] * 2 >= s[1] ? 'center' : 'left'; }); });
    };
    const sheets = [], start = []; let cur = null, rh = null;
    const Hh = () => cur.getBoundingClientRect().height;
    const base = () => (cur.firstElementChild && cur.firstElementChild.classList.contains('rh') ? 1 : 0);
    const newSheet = (cont) => {
      const s = document.createElement('div'); s.className = 'a4 pg';
      const w = document.createElement('div'); w.className = 'wm-sheet'; w.style.backgroundImage = wmTile(); s.appendChild(w);
      const b = document.createElement('div'); b.className = 'pgb'; s.appendChild(b); box.appendChild(s);
      sheets.push(s); cur = b;
      if (cont && rh) b.appendChild(rh.cloneNode(true));
    };
    const breakBefore = (el) => {
      if (el.parentNode) el.parentNode.removeChild(el);
      const prev = cur.lastElementChild;
      const carry = prev && /^H[1-4]$/.test(prev.tagName) && cur.children.length > base() + 1 ? prev : null;
      if (carry) cur.removeChild(carry);
      newSheet(true);
      if (carry) cur.appendChild(carry);
      cur.appendChild(el);
    };
    const splitTable = (tb) => {
      const rows = Array.from(tb.rows);
      let nh = rows.findIndex((r) => !Array.from(r.cells).every((c) => c.tagName === 'TH'));
      if (nh < 0) nh = 0;
      const hdr = rows.slice(0, nh);
      const mk = () => { const tt = tb.cloneNode(false), b = document.createElement('tbody'); tt.appendChild(b); hdr.forEach((r) => b.appendChild(r.cloneNode(true))); return tt; };
      let tt = mk(); cur.appendChild(tt); let n = 0;
      for (const r of rows.slice(nh)) {
        tt.tBodies[0].appendChild(r);
        if (Hh() > LIM) {
          if (n > 0) { tt.tBodies[0].removeChild(r); tt = mk(); newSheet(true); cur.appendChild(tt); tt.tBodies[0].appendChild(r); n = 0; }
          else if (cur.children.length > base() + 1) breakBefore(tt);
        }
        n++;
      }
    };
    const place = (node) => {
      if (node.nodeType === 3 && !node.textContent.trim()) return;
      cur.appendChild(node);
      if (node.nodeType !== 1 || Hh() <= LIM) return;
      if (node.tagName === 'TABLE' && node.rows.length > 1) { cur.removeChild(node); splitTable(node); return; }
      if (cur.children.length <= base() + 1) return;
      breakBefore(node);
    };
    pagesHtml.forEach((html) => {
      const tmp = document.createElement('div'); tmp.innerHTML = html;
      tmp.querySelectorAll('table.t').forEach(alignTable);
      rh = tmp.querySelector(':scope > .rh');
      const s0 = sheets.length;
      start.push(s0);
      newSheet(false);
      Array.from(tmp.childNodes).forEach(place);
      // 附件原件頁不加浮水印
      if (/figpage att/.test(html)) sheets.slice(s0).forEach((sh) => { const w = sh.querySelector('.wm-sheet'); if (w) w.remove(); sh.classList.add('nowm'); });
    });
    // 頁碼（封面、目錄不編）
    const n0 = start[2] != null ? start[2] : 0, total = sheets.length - n0;
    sheets.forEach((s, k) => {
      if (k < n0) return;
      const f = document.createElement('div'); f.className = 'pgf'; f.textContent = `${rid ? `報告編號 ${rid}　` : ''}第 ${k - n0 + 1} 頁，共 ${total} 頁`; s.appendChild(f);
    });
    // 目錄頁碼
    const heads = [];
    sheets.forEach((s, k) => { if (k >= n0) s.querySelectorAll('h2,h3').forEach((h) => heads.push({ t: h.textContent.trim(), pg: k - n0 + 1 })); });
    let last = 0;
    sheets.forEach((s) => s.querySelectorAll('ol.toc li').forEach((li) => {
      const lab = li.querySelector('.tl').textContent.replace(/^[\s　]+/, '');
      let mm2, key = lab;
      if ((mm2 = lab.match(/^(\S+?、)/))) key = mm2[1];
      else if ((mm2 = lab.match(/^(\d+-\d+)/))) key = `<${mm2[1]}>`;
      let i = heads.findIndex((h, j) => j >= last && h.t.startsWith(key));
      if (i < 0) i = heads.findIndex((h, j) => j >= last && h.t.includes(key));
      if (i >= 0) last = i;
      li.querySelector('.pn').textContent = heads.length ? heads[last].pg : '';
    }));
    sheets.forEach((s) => target.appendChild(s));
    box.remove();
    return sheets.length;
  }

  root.FormworkReport = { build, render, bookOptions, FIXED };
})(typeof self !== 'undefined' ? self : this);
