/**
 * 進階版計算引擎：自動配置 + 手動修改（覆寫）+ 重新檢核
 * 重用根目錄 calc.js / materials.js / design.js / layout.js，計算邏輯與行動版相同。
 * 單位：長度 mm、力 N、應力 MPa（側壓力 kPa）
 */
(function (root) {
  'use strict';
  const C = root.FormworkCalc || (typeof require !== 'undefined' && require('./core/calc.js'));
  const M = root.FormworkMaterials || (typeof require !== 'undefined' && require('./core/materials.js'));
  const D = root.FormworkDesign || (typeof require !== 'undefined' && require('./core/design.js'));
  const LY = root.FormworkLayout || (typeof require !== 'undefined' && require('./core/layout.js'));

  const floor10 = (v) => Math.floor(v / 10) * 10;
  const r10 = (v) => Math.round(v / 10) * 10;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const statusOf = (ratio, warn) => (ratio > 1 ? 'ng' : ratio > warn ? 'warn' : 'ok');
  const RANK = { ok: 0, warn: 1, ng: 2 };
  const worst = (list) => list.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'ok');

  /** 預設輸入（與行動版相同） */
  const DEFAULTS = {
    element: 'column', B: 1.3, D: 1.3, htotal: 8.5, prepour: 0.2,
    rate: 2.0, temp: 25, density: 2400, chemistry: 'plain', hydro: false, factor: 1.0,
    plySize: '1220x2440', plyThk: 18, plyOrient: 'vertical', plyGrade: 'A', plyTerm: 'short',
    secType: 'TopBeam', secThk: 2.3, s1auto: true, s1: 250,
    priType: 'BaseBeam', s2auto: true, s2round: 100, s2: 1500, botMin: 300, botMax: 400,
    s3: 1200, tieType: 'TR17', tieCap: 0, support: 'continuous',
    plyDeflAbs: 3, plyDeflRatio: 0, stDeflRatio: 360, stDeflAbs: 0, warnPct: 90, steelFy: 245, steelE: 200000,
  };

  /** 依輸入求自動配置（與行動版 app.js renderDesign 相同流程） */
  function autoDesign(inp) {
    const isWall = inp.element === 'wall';
    const h = inp.htotal - (inp.prepour || 0);
    const errors = [];
    if (!(inp.B > 0) || !(inp.D > 0)) errors.push('結構尺寸須大於 0');
    if (!(h > 0)) errors.push('淨澆置高度須大於 0（全高度須大於預澆置高度）');
    if (errors.length) return { ok: false, errors };
    const r = C.lateralPressure({
      element: inp.element, height: h, rate: inp.rate, temp: inp.temp, density: inp.density,
      chemistry: inp.chemistry, forceHydrostatic: !!inp.hydro,
    });
    if (!r.ok) return { ok: false, errors: r.errors };
    const factor = inp.factor > 0 ? inp.factor : 1;
    const pd = r.pmax * factor;
    const q = pd / 1000;
    const coef = D.SUPPORT[inp.support] || D.SUPPORT.continuous;
    const coefPri = isWall ? coef : D.SUPPORT.simple;
    const deflPly = { ratio: inp.plyDeflRatio || 0, abs: inp.plyDeflAbs || 0 };
    const deflSteel = { ratio: inp.stDeflRatio || 0, abs: inp.stDeflAbs || 0 };
    if (!(deflPly.ratio > 0 || deflPly.abs > 0) || !(deflSteel.ratio > 0 || deflSteel.abs > 0)) {
      return { ok: false, errors: ['合板及鋼材須各設定至少一項撓度限制（L/n 或上限 mm）'] };
    }
    const warn = Math.min(1, Math.max(0.5, (inp.warnPct || 90) / 100));
    const steel = { Fy: inp.steelFy, E: inp.steelE };
    const tieOpt = M.TIE_RODS.find((x) => x.key === inp.tieType) || null;
    const tieCap = tieOpt ? tieOpt.safeKN : (inp.tieCap || 0);
    const tieShare = isWall ? 1 : 0.5;

    const t = +inp.plyThk;
    const orient = inp.plyOrient;
    const dir = orient === 'vertical' ? '90' : '0';
    const allow = M.plywoodAllowable(t, inp.plyGrade, dir, inp.plyTerm);
    const plywood = M.plywoodSection(t, allow);
    const secOpt = M.SECONDARY_OPTIONS.find((o) => o.key === inp.secType) || M.SECONDARY_OPTIONS[3];
    const priOpt = M.PRIMARY_OPTIONS.find((o) => o.key === inp.priType) || M.PRIMARY_OPTIONS[4];
    const secThk = secOpt.tube ? (M.TUBE_THICKNESS[secOpt.tube].includes(+inp.secThk) ? +inp.secThk : (secOpt.tube === 50 ? 2.3 : 3.2)) : null;
    const secondary = M.steelSection(secOpt, { steel, thickness: secThk });
    let primary = M.steelSection(priOpt, { steel });
    const size = M.PLYWOOD_SIZES.find((s) => s.key === inp.plySize) || M.PLYWOOD_SIZES[0];

    let s1max = inp.s1auto ? floor10(D.maxSpan(plywood, (q * plywood.b) / warn, coef, deflPly)) : inp.s1;
    s1max = Math.max(50, s1max || 0);
    const aMax0 = Math.max(100, floor10(D.maxSpan(secondary, (q * s1max) / warn, D.SUPPORT.cantilever, D.cantDefl(deflSteel))));
    const base = {
      element: inp.element, B: inp.B * 1000, D: inp.D * 1000, H: Math.round(h * 1000),
      sheet: size, orient, tPly: t, dSec: secondary.depth, dPri: primary.depth, wPri: primary.width,
      s1max, s3max: inp.s3 || 1200, aMax: aMax0, botMin: inp.botMin || 0, botMax: inp.botMax || Infinity,
      secLengths: secondary.lengths || null, priLengths: primary.lengths || null,
    };
    const L1 = LY.computeLayout({ ...base, s2max: inp.s2 || 600 });
    if (L1.splicesPerBeam > 0 && primary.maker) primary = M.steelSection(priOpt, { steel, joint: true });

    let s2max;
    const lim = [];
    if (inp.s2auto) {
      const a = D.maxSpan(secondary, (q * L1.s1act) / warn, coef, deflSteel);
      const b = (D.maxLoad(primary, L1.s3act, coefPri, deflSteel) * warn) / q;
      lim.push(['次墊條', a], ['主墊條', b]);
      if (tieCap > 0) lim.push(['繫桿', (warn * tieCap * 1000) / (tieShare * q * L1.s3act)]);
      const unit = inp.s2round || 100;
      s2max = Math.floor(Math.min(...lim.map((x) => x[1])) / unit) * unit;
    } else s2max = inp.s2;
    s2max = Math.max(100, s2max || 0);
    const triCap = Math.min((D.maxLoad(primary, L1.s3act, coefPri, deflSteel) * warn) / q,
      tieCap > 0 ? (warn * tieCap * 1000) / (tieShare * q * L1.s3act) : Infinity);
    base.aMax = Math.max(100, Math.min(aMax0, floor10(triCap - s2max / 2)));
    const L = LY.computeLayout({ ...base, s2max });
    return {
      ok: true, inp, isWall, h, r, factor, pd, q, coef, coefPri, deflPly, deflSteel, warn, steel,
      tieOpt, tieCap, tieShare, t, orient, dir, allow, plywood, secOpt, priOpt, secThk, secondary, primary, size,
      s1max, s2max, aMax0, aMax: base.aMax, lim, base, L,
    };
  }

  /** 重新計算配置之衍生量（間距、負擔寬度、數量） */
  function derive(L, m) {
    const H = L.H;
    L.faces.forEach((f) => {
      f.secX.sort((a, b) => a - b);
      let g = 0;
      for (let i = 1; i < f.secX.length; i++) g = Math.max(g, f.secX[i] - f.secX[i - 1]);
      f.s1 = g;
    });
    L.s1act = Math.max(...L.faces.map((f) => f.s1));
    L.priZ.sort((a, b) => a - b);
    const z = L.priZ;
    let g2 = 0;
    for (let i = 1; i < z.length; i++) g2 = Math.max(g2, z[i] - z[i - 1]);
    L.s2act = z.length > 1 ? g2 : Math.max(z[0], H - z[0]);
    L.levels = z.length;
    L.bottomGap = z[0];
    L.topGap = H - z[z.length - 1];
    L.trib = z.map((zz, i) => (i === 0 ? zz : (zz - z[i - 1]) / 2) + (i === z.length - 1 ? H - zz : (z[i + 1] - zz) / 2));
    L.tribMax = Math.max(...L.trib);
    // 上頂樑：搭接段由分段起點重新計算
    const s = L.sec;
    s.total = Math.max(...s.pieces.map((p, i) => s.starts[i] + p));
    s.laps = [];
    for (let i = 1; i < s.pieces.length; i++) {
      const z0 = s.starts[i], z1 = s.starts[i - 1] + s.pieces[i - 1];
      s.laps.push({ z0, z1, len: z1 - z0 });
    }
    // 數量
    L.secLines = L.faces.reduce((n, f) => n + f.secX.length * f.count, 0);
    const secCount = {};
    s.pieces.forEach((l) => { secCount[l] = (secCount[l] || 0) + L.secLines; });
    const priCount = {};
    L.pri.pieces.forEach((l) => { priCount[l] = (priCount[l] || 0) + L.levels * L.beamsPerLevel; });
    L.splices = L.splicesPerBeam * L.beamsPerLevel * L.levels;
    L.quantities = { ...L.quantities, secondary: secCount, primary: priCount, ties: L.tiesPerLevel * L.levels };
    // 搭接段內之主墊條（供圖面標示）
    L.secJointZ = z.filter((zz) => s.laps.some((lp) => zz >= lp.z0 && zz <= lp.z1));
    void m;
    return L;
  }

  /** 主墊條斷面帶（柱：X、Y 向上下錯開，帶寬 2w；牆：w） */
  const priBand = (m, z) => {
    const w = m.primary.width;
    return { lo: z - w / 2, hi: z + (m.isWall ? w / 2 : 1.5 * w) };
  };

  /**
   * 求解：自動配置 → 套用手動修改 → 檢核
   * @param {object} inp 輸入
   * @param {object} [ov] 手動修改 { priZ?, sec?:{pieces, starts}, secX?:{X?,Y?,W?} }
   */
  function solve(inp, ov) {
    ov = ov || {};
    const m = autoDesign(inp);
    if (!m.ok) return m;
    const auto = clone({ priZ: m.L.priZ, sec: { pieces: m.L.sec.pieces, starts: m.L.sec.starts }, secX: Object.fromEntries(m.L.faces.map((f) => [f.key, f.secX])) });
    const L = m.L;
    const edits = [];
    if (ov.priZ && ov.priZ.length) { L.priZ = ov.priZ.map(r10); edits.push('主墊條高度／層數'); }
    if (ov.sec && ov.sec.pieces && ov.sec.pieces.length && m.secondary.lengths) {
      L.sec = { ...L.sec, pieces: [...ov.sec.pieces], starts: ov.sec.starts.map(Math.round) };
      edits.push('次墊條分段／搭接位置');
    }
    if (ov.secX) {
      L.faces.forEach((f) => { if (ov.secX[f.key] && ov.secX[f.key].length) { f.secX = ov.secX[f.key].map(Math.round); edits.push(`次墊條位置（${f.label}）`); } });
    }
    derive(L, m);
    m.auto = auto;
    m.edits = edits;
    m.manual = edits.length > 0;

    const res = D.designFormwork({
      pressure: m.pd, plywood: m.plywood, secondary: m.secondary, primary: m.primary,
      s1: L.s1act, s2: L.s2act, s3: L.s3act, cantilever: Math.max(L.bottomGap, L.topGap), trib2: L.tribMax,
      support: inp.support, deflPly: m.deflPly, deflSteel: m.deflSteel,
      tieCapacity: m.tieCap > 0 ? m.tieCap : 0,
      primarySupport: m.isWall ? undefined : 'simple', tieShare: m.tieShare,
    });
    if (!res.ok) return { ok: false, errors: res.errors };
    m.res = res;

    // 端部懸臂分別檢核（底部、頂部）
    const cantW = m.q * L.s1act;
    m.cantBot = D.checkBeam(cantW, L.bottomGap, m.secondary, D.SUPPORT.cantilever, D.cantDefl(m.deflSteel));
    m.cantTop = D.checkBeam(cantW, L.topGap, m.secondary, D.SUPPORT.cantilever, D.cantDefl(m.deflSteel));

    // 使用率項目
    const st = (x) => statusOf(x, m.warn);
    const items = res.members.map((mb) => ({
      key: mb.key, label: mb.label, ratio: mb.ratio, status: st(mb.ratio),
      ctrl: [['彎矩', mb.rb], ['剪力', mb.rv], ['撓度', mb.rd]].reduce((a, b) => (b[1] > a[1] ? b : a))[0],
    }));
    if (res.tie.capacity) items.push({ key: 'tie', label: '繫桿', ratio: res.tie.ratio, status: st(res.tie.ratio), ctrl: '拉力' });
    m.items = items;

    // 配置規則檢核
    m.rules = ruleChecks(m);
    m.overall = worst([...items.map((x) => x.status), ...m.rules.map((x) => x.status)]);
    m.levelInfo = levelInfo(m);
    return m;
  }

  /** 配置規則：夾板接縫、上頂樑搭接、最底層位置、主墊條重疊 */
  function ruleChecks(m) {
    const L = m.L, H = L.H, out = [];
    // 1. 夾板垂直接縫處須有次墊條
    L.faces.forEach((f) => {
      const miss = f.grid.jointX.filter((j) => !f.secX.some((x) => Math.abs(x - j) <= 30));
      out.push({
        key: `joint-${f.key}`, group: '夾板接縫', label: `夾板接縫次墊條（${f.label}）`,
        status: miss.length ? 'ng' : 'ok',
        detail: f.grid.jointX.length
          ? (miss.length ? `接縫 ${miss.map(Math.round).join('、')} mm 處無次墊條` : `接縫 ${f.grid.jointX.map(Math.round).join('、')} mm 皆有次墊條`)
          : '無垂直接縫',
      });
    });
    // 2. 次墊條間距：相鄰兩支過近（< 60 mm）
    L.faces.forEach((f) => {
      const close = [];
      for (let i = 1; i < f.secX.length; i++) if (f.secX[i] - f.secX[i - 1] < 60) close.push(Math.round(f.secX[i]));
      if (close.length) out.push({ key: `secclose-${f.key}`, group: '次墊條', label: `次墊條間距過近（${f.label}）`, status: 'ng', detail: `x = ${close.join('、')} mm 與相鄰次墊條間距 < 60 mm` });
      const outside = f.secX.filter((x) => x < 25 - 1 || x > f.width - 25 + 1);
      if (outside.length) out.push({ key: `secout-${f.key}`, group: '次墊條', label: `次墊條超出面板（${f.label}）`, status: 'ng', detail: `x = ${outside.map(Math.round).join('、')} mm` });
    });
    // 3. 上頂樑分段（僅有標準長度之構件）
    if (m.secondary.lengths) {
      const s = L.sec;
      const cover = s.starts[0] <= 0.5 && s.total >= H - 0.5;
      out.push({ key: 'seccover', group: '上頂樑搭接', label: '上頂樑全高覆蓋', status: cover ? 'ok' : 'ng',
        detail: `分段 ${s.pieces.map((p) => 'TB' + p).join('+')}，覆蓋 ${Math.round(s.starts[0])}～${Math.round(s.total)} mm（模板 0～${H}）` });
      if (s.total - H > 300) out.push({ key: 'secover', group: '上頂樑搭接', label: '上頂樑伸出模板頂', status: 'warn', detail: `伸出 ${Math.round(s.total - H)} mm（> 300 mm），建議改用較短之上段` });
      s.laps.forEach((lp, i) => {
        if (lp.len <= 0) {
          out.push({ key: `lap${i}`, group: '上頂樑搭接', label: `搭接段 ${i + 1}`, status: 'ng', detail: lp.len === 0 ? '上下兩支對接（上頂樑不可對接，須並排搭接）' : `上下兩支未相接（間隙 ${Math.round(-lp.len)} mm）` });
          return;
        }
        const inside = L.priZ.filter((z) => { const b = priBand(m, z); return b.lo >= lp.z0 - 0.5 && b.hi <= lp.z1 + 0.5; });
        out.push({
          key: `lap${i}`, group: '上頂樑搭接', label: `搭接段 ${i + 1}（${Math.round(lp.z0)}～${Math.round(lp.z1)}，長 ${Math.round(lp.len)}）`,
          status: inside.length >= 2 ? 'ok' : 'ng', count: inside.length,
          detail: `段內整寬壓住之主墊條 ${inside.length} 排${inside.length ? `（距底 ${inside.map(Math.round).join('、')}）` : ''}，需 ≥ 2 排`,
        });
      });
    }
    // 4. 最底層主墊條距模板底
    const b0 = L.priZ[0], bMin = m.inp.botMin || 0, bMax = m.inp.botMax || Infinity;
    out.push({ key: 'bottom', group: '主墊條', label: '最底層主墊條距模板底', status: b0 >= bMin && b0 <= bMax ? 'ok' : 'warn',
      detail: `${Math.round(b0)} mm（建議 ${bMin}～${bMax} mm，防止漏漿）` });
    // 5. 主墊條重疊
    const over = [];
    for (let i = 1; i < L.priZ.length; i++) {
      const a = priBand(m, L.priZ[i - 1]), b = priBand(m, L.priZ[i]);
      if (b.lo < a.hi - 0.5) over.push(Math.round(L.priZ[i]));
    }
    const outZ = L.priZ.filter((z) => z < m.primary.width / 2 || z > H - (m.isWall ? 0.5 : 1.5) * m.primary.width);
    out.push({ key: 'overlap', group: '主墊條', label: '主墊條層間淨距／範圍', status: over.length || outZ.length ? 'ng' : 'ok',
      detail: over.length ? `距底 ${over.join('、')} mm 與下層主墊條斷面重疊` : outZ.length ? `距底 ${outZ.map(Math.round).join('、')} mm 超出模板` : `${L.levels} 層，斷面無重疊` });
    return out;
  }

  /** 各層主墊條之負擔寬度與使用率 */
  function levelInfo(m) {
    const L = m.L;
    return L.priZ.map((z, i) => {
      const w = m.q * L.trib[i];
      const chk = D.checkBeam(w, L.s3act, m.primary, m.coefPri, m.deflSteel);
      const tie = (m.tieShare * m.q * L.trib[i] * L.s3act) / 1000;
      const tr = m.tieCap > 0 ? tie / m.tieCap : 0;
      const ratio = Math.max(chk.ratio, tr);
      return { i, z, trib: L.trib[i], below: i ? z - L.priZ[i - 1] : z, above: i < L.priZ.length - 1 ? L.priZ[i + 1] - z : L.H - z, chk, tie, tieRatio: tr, ratio, status: statusOf(ratio, m.warn) };
    });
  }

  /** 材料數量表（不含價格） */
  function bom(m, nQty) {
    const L = m.L, items = [];
    const t = m.t, size = m.size, secondary = m.secondary, primary = m.primary;
    const thkName = t === 18 ? '六分夾板' : t === 15 ? '五分夾板' : '夾板';
    const shortName = (s) => s.name.replace(/（.*）/, '');
    const ply = L.quantities.plywood;
    const pieceTxt = ply.list.map((g) => `${Math.round(g.w)}×${Math.round(g.h)} × ${g.n}`).join('、');
    const cutTxt = ply.layouts.map((parts, i) => {
      const cnt = {}; parts.forEach((k) => { cnt[k] = (cnt[k] || 0) + 1; });
      return `第 ${i + 1} 張裁 ${Object.entries(cnt).map(([k, n]) => `${k}×${n}`).join('＋')}`;
    }).join('；');
    items.push({ key: 'ply', name: `${thkName} t=${t} mm`, spec: `${size.w}×${size.l}`, qty: ply.sheets, unit: '片',
      note: `整片 ${ply.full} 片＋裁切用 ${ply.cut} 片。所需板片：${pieceTxt}${ply.cut ? `。裁切：${cutTxt}` : ''}` });
    Object.entries(L.quantities.secondary).forEach(([l, n]) => {
      items.push({ key: 'sec', name: `次墊條 ${shortName(secondary)}`, spec: secondary.lengths ? `TB${l}` : `L = ${Math.round(l)} mm`, qty: n, unit: '支',
        note: secondary.kg ? `約 ${(secondary.kg * l / 1000 * n).toFixed(0)} kg` : '' });
    });
    Object.entries(L.quantities.primary).forEach(([l, n]) => {
      const w = primary.unitWeights ? primary.unitWeights[l] * n : (primary.kg ? primary.kg * l / 1000 * n : null);
      items.push({ key: 'pri', name: `主墊條 ${shortName(primary)}`, spec: primary.lengths ? `BB${l}` : `L = ${Math.round(l)} mm`, qty: n, unit: '支', note: w ? `約 ${w.toFixed(0)} kg` : '' });
    });
    if (L.splices > 0) items.push({ key: 'bolt', name: '蜂巢鋼續接螺栓', spec: M.BASEBEAM_SPLICE.spec, qty: L.splices * M.BASEBEAM_SPLICE.bolts, unit: '組', note: `續接處 ${L.splices} 處 × ${M.BASEBEAM_SPLICE.bolts} 組` });
    if (L.sec.laps.length && L.faces.some((f) => f.grid.jointX.length)) {
      items.push({ key: 'timber', name: '角木補強', spec: '夾板接縫處', qty: 'by site', unit: '', note: '上頂樑錯開段之夾板接縫補強，現場自備（不計數量）' });
    }
    const tieLenR = Math.ceil(L.tieLen / 50) * 50;
    items.push({ key: 'tie', name: m.tieOpt ? `螺桿 ${m.tieOpt.code} Ø${m.tieOpt.dia}` : '繫桿（含螺帽、墊板）', spec: `長約 ${tieLenR} mm`, qty: L.quantities.ties, unit: '支', note: `${L.levels} 層 × ${L.tiesPerLevel} 支` });
    const n = Math.max(1, Math.round(nQty || 1));
    items.forEach((it) => { it.total = typeof it.qty === 'number' ? it.qty * n : it.qty; });
    return { items, nQty: n };
  }

  const api = { DEFAULTS, autoDesign, solve, derive, bom, statusOf, worst, priBand, r10 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FormworkAdv = api;
})(typeof self !== 'undefined' ? self : this);
