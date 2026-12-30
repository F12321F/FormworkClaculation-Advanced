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

  /**
   * 剪力檢核比照公司計算書（進階版）：實固 Top Beam、Base Beam 以 f_v = V / A_w ≦ F_v（F_v = 1440 kgf/cm²）檢核，
   * A_w：Top Beam 5.63 cm²、Base Beam 14.2 cm²（公司計算書）；續接點仍採繫接點容許剪力 90 kN
   */
  const XL_SHEAR = { Fv: 1440, Aw: { TopBeam: 563, BaseBeam: 1420 } };
  function xlShear(sec) {
    if (!sec || !sec.maker || sec.joint) return sec;
    const key = /TopBeam/.test(sec.name) ? 'TopBeam' : /BaseBeam/.test(sec.name) ? 'BaseBeam' : null;
    if (!key) return sec;
    const Fv = XL_SHEAR.Fv * M.KGF, Aw = XL_SHEAR.Aw[key]; // MPa、mm²
    return Object.assign(sec, { Aw, Fv, FvKgf: XL_SHEAR.Fv, VallowCat: sec.Vallow, Vallow: Fv * Aw, shearXl: true });
  }

  /** 預設輸入（與行動版相同） */
  const DEFAULTS = {
    element: 'column', B: 1.3, D: 1.3, htotal: 6.3, prepour: 0.2, prelap: 0.05, freeboard: 0.1,
    rate: 2.0, temp: 25, density: 2400, chemistry: 'plain', hydro: false, factor: 1.0,
    plySize: '1220x2440', plyThk: 18, plyOrient: 'vertical', plyGrade: 'C', plyTerm: 'short', plyBasis: 'default', plyFb: 140, plyFv: 12, plyE: 70000,
    secType: 'TopBeam', secThk: 2.3, s1auto: true, s1: 250, s1grade: true, s1cap: 350,
    priType: 'BaseBeam', s2auto: true, s2round: 100, s2: 1500, botMin: 300, botMax: 400,
    pDist: true, s2cap: 2000, tieMode: 'outside', braceType: 'auto', braceFaces: 4, bracePer: 'auto', braceSides: 1, braceAng: 60, braceP0: 0, braceQ: 1.5, platLive: 2.45, braceD: 0, braceSp: 2400,
    s3: 1200, tieType: 'TR17', nutType: 'WN-92P', tieCap: 0, unitW: 2440, unitList: '', platLv: 'auto', platSides: 1, wallType: 2, tieLenIn: 0, weldLen: 100, weldLeg: 6, weldN: 2, weldCap: 0, platGapMin: 1800, platGapMax: 2400, unitType: 'rc', pipeMax: 2400, seamLv: 3, seamLen: 1200, bbFoot: 'wedge', tieSleeve: 'pvc', cornerPlan: 'auto', chanBottom: false, unitOverride: {}, braceRowN: '1', support: 'continuous',
    plyDeflAbs: 3, plyDeflRatio: 0, stDeflRatio: 360, stDeflAbs: 0, warnPct: 90, steelFy: 245, steelE: 200000,
  };

  /** 穿柱／穿牆螺桿做法說明（同行動版 807a6fb） */
  const sleeveTx = (inp) => ({ pvc: 'PVC 套管 by site，拆模後螺桿抽出回收', none: '不用套管，螺桿埋入不回收（拆模後切除外露段並防鏽）', coupler: '埋入段＋兩端內牙接頭接可回收外段' })[inp.tieSleeve || 'pvc'];
  const crossTx = (inp) => ((inp.tieSleeve || 'pvc') === 'pvc'
    ? '於蜂巢鋼中央縫（50 mm）內上下錯開（X 向偏下、Y 向偏上），PVC 套管外徑須能錯開'
    : '於蜂巢鋼中央縫（50 mm）內上下錯開（X 向偏下、Y 向偏上），螺桿中心可錯開約 33 mm');

  /** 依輸入求自動配置（與行動版 app.js renderDesign 相同流程） */
  function autoDesign(inp) {
    const isWall = inp.element === 'wall';
    const free = Math.max(0, inp.freeboard || 0);
    const lap = Math.min(inp.prepour || 0, Math.max(0, inp.prelap || 0)); // 模板往下搭接預澆置段（不超過預澆置高度）
    const h = inp.htotal - (inp.prepour || 0) - free;
    const errors = [];
    if (!(inp.B > 0) || !(inp.D > 0)) errors.push('結構尺寸須大於 0');
    if (!(h > 0)) errors.push('淨澆置高度須大於 0（全高度須大於預澆置高度＋模板頂高出）');
    if ((inp.prelap || 0) > (inp.prepour || 0) + 1e-9) errors.push('模板下搭不可大於預澆置高度');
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
    const corner = !isWall && inp.tieMode === 'corner'; // L 型柱模（角隅斜拉＋矩形連接器，同行動版 a6a8aa0）
    let inside = !isWall && inp.tieMode === 'inside';
    let coefPri = isWall ? coef : D.SUPPORT.simple;
    const deflPly = { ratio: inp.plyDeflRatio || 0, abs: inp.plyDeflAbs || 0 };
    const deflSteel = { ratio: inp.stDeflRatio || 0, abs: inp.stDeflAbs || 0 };
    if (!(deflPly.ratio > 0 || deflPly.abs > 0) || !(deflSteel.ratio > 0 || deflSteel.abs > 0)) {
      return { ok: false, errors: ['合板及鋼材須各設定至少一項撓度限制（L/n 或上限 mm）'] };
    }
    const warn = Math.min(1, Math.max(0.5, (inp.warnPct || 90) / 100));
    const steel = { Fy: inp.steelFy, E: inp.steelE };
    const tieBase = M.TIE_RODS.find((x) => x.key === inp.tieType) || null;
    const tieOpt = tieBase ? M.tieWith(tieBase, inp.nutType || 'WN-92P') : null;
    const tieCap = tieOpt ? tieOpt.safeKN : (inp.tieCap || 0);
    // 柱外對拉：每支螺桿負擔柱箍一端反力（½·w·L）；L 型角隅斜拉：相鄰兩面反力合成 √2·½·w·L
    let tieShare = isWall || inside ? 1 : corner ? Math.SQRT1_2 : 0.5;

    const t = +inp.plyThk;
    const orient = inp.plyOrient;
    // 跨距方向：柱（次墊條直立）合板水平跨；牆（上頂樑橫放）合板垂直跨。跨距與面板長邊（纖維）垂直時為弱向（同行動版）
    const dir = (orient === 'vertical') !== isWall ? '90' : '0';
    // 合板容許值依據（同行動版 dd83e89）：預設 Fb 140／Fv 12／E 70,000 kgf/cm²；木構造規範（等級、長短期）；自訂
    const plyBasis = ['code', 'custom'].includes(inp.plyBasis) ? inp.plyBasis : 'default', PD = M.PLYWOOD_DEFAULT;
    const allow = plyBasis === 'code' ? M.plywoodAllowable(t, inp.plyGrade, dir, inp.plyTerm)
      : plyBasis === 'custom' ? M.plywoodAllowableKgf(+inp.plyFb || PD.Fb, +inp.plyFv || PD.Fv, +inp.plyE || PD.E)
        : M.plywoodAllowableKgf(PD.Fb, PD.Fv, PD.E);
    const plyBasisTx = plyBasis === 'code' ? `木構造規範 ${inp.plyTerm === 'long' ? '長期' : '短期'}` : plyBasis === 'custom' ? '自訂' : '預設';
    const plywood = M.plywoodSection(t, allow);
    const secOpt = M.SECONDARY_OPTIONS.find((o) => o.key === inp.secType) || M.SECONDARY_OPTIONS[3];
    if (corner) inp.priType = 'BaseBeam'; // L 型柱模限蜂巢鋼（同行動版 c96f15c）
    const priOpt = M.PRIMARY_OPTIONS.find((o) => o.key === inp.priType) || M.PRIMARY_OPTIONS[4];
    const secThk = secOpt.tube ? (M.TUBE_THICKNESS[secOpt.tube].includes(+inp.secThk) ? +inp.secThk : (secOpt.tube === 50 ? 2.3 : 3.2)) : null;
    const secondary = xlShear(M.steelSection(secOpt, { steel, thickness: secThk }));
    let primary = xlShear(M.steelSection(priOpt, { steel }));
    const size = M.PLYWOOD_SIZES.find((s) => s.key === inp.plySize) || M.PLYWOOD_SIZES[0];

    let s1max = inp.s1auto ? floor10(D.maxSpan(plywood, (q * plywood.b) / warn, coef, deflPly)) : inp.s1;
    s1max = Math.max(50, s1max || 0);
    // 實際側壓分佈 p(z)（kPa，z 距模板底 mm）：自頂部依液壓增加至 Pmax（與行動版相同）
    // 模板高 = 淨澆置高度 + 頂高出 + 下搭；z 自模板底起算，混凝土頂在 z = 下搭 + h
    const Hmm = Math.round((h + free + lap) * 1000);
    const zTop = Math.round((lap + h) * 1000);
    const pDist = inp.pDist !== false;
    const pz = (z) => (pDist ? Math.min(r.gamma * Math.max(0, zTop - z) / 1000, r.pmax) : r.pmax) * factor;
    const s2cap = inp.s2cap || 2000;
    const aCant = (pk, s1) => D.maxSpan(secondary, (pk / 1000 * s1) / warn, D.SUPPORT.cantilever, D.cantDefl(deflSteel));
    const base = {
      element: inp.element, B: inp.B * 1000, D: inp.D * 1000, H: Hmm,
      sheet: size, orient, tPly: t, dSec: secondary.depth, dPri: primary.depth, wPri: primary.width, sleeve: inp.tieSleeve || 'pvc',
      s1max, s3max: inp.s3 || 1200, botMin: inp.botMin || 0, botMax: inp.botMax || Infinity,
      secLengths: secondary.lengths || null, priLengths: primary.lengths || null, tieMode: inside ? 'inside' : 'outside', corner,
      stiffeners: primary.lengths ? M.BASEBEAM_STIFFENERS : null, stiffT: M.BASEBEAM_SLOT.stiffT, slotMargin: M.BASEBEAM_SLOT.margin, tieDia: tieOpt ? tieOpt.dia : 17,
    };
    // 牆模：上頂樑橫放、蜂巢鋼直立、螺桿沿蜂巢鋼上下排列（與行動版相同）
    const s3in = inp.s3 || 1200;
    let unitInfo = null;
    if (isWall) {
      const aPriC = (pk, tw) => D.maxSpan(primary, (pk / 1000 * tw) / warn, D.SUPPORT.cantilever, D.cantDefl(deflSteel));
      const tieLim = (pk, tw) => (tieCap > 0 ? (warn * tieCap * 1000) / (pk / 1000 * tw) : Infinity);
      const priLim = (pk, tw) => Math.min(D.maxSpan(primary, (pk / 1000 * tw) / warn, D.SUPPORT[inp.support] || coef, deflSteel), tieLim(pk, tw));
      base.limAt = (pk, tw) => ({ pri: D.maxSpan(primary, (pk / 1000 * tw) / warn, D.SUPPORT[inp.support] || coef, deflSteel), tie: tieLim(pk, tw) });
      base.s3fnFor = (tw) => (z) => Math.min(pDist ? 1.5 * s3in : s3in, priLim(Math.max(pz(z), 0.5), tw));
      // 系統模單元：直立蜂巢鋼間距由單元決定（RC 1.7 m／SCC 0.85 m），上頂樑列距另受上頂樑跨距及單元端懸臂控制（同行動版）
      const uType = inp.unitType === 'scc' ? 'scc' : 'rc', uMain = +inp.unitW || 2440;
      // 預設全用同一單元寬；手動輸入單元組合（m 或 mm，以 + 、, 或空白分隔）時依輸入；arrangeWallUnits 僅作建議
      const WU = M.WALL_UNITS.map((u) => u.w), Bmm = inp.B * 1000;
      const uTxt = String(inp.unitList || '').trim();
      let manualU = null; const badU = [];
      if (uTxt) {
        manualU = uTxt.split(/[+,，、\s]+/).filter(Boolean).map((t) => { const v = parseFloat(t); const mm = v < 10 ? Math.round(v * 1000) : Math.round(v); const w = WU.find((x) => Math.abs(x - mm) <= 20); if (!w) badU.push(t); return w; }).filter(Boolean);
        if (!manualU.length) manualU = null;
      }
      const arr = manualU ? { list: manualU, total: manualU.reduce((a, b) => a + b, 0), gap: Bmm - manualU.reduce((a, b) => a + b, 0) } : LY.uniformWallUnits(Bmm, uMain);
      const sug = LY.arrangeWallUnits(Bmm, uMain, WU, 600, true); // 建議組合：足長、超出量最小
      const used = [...new Set(arr.list)].map((w) => M.WALL_UNITS.find((u) => u.w === w));
      const span = Math.max(...used.map((u) => (u.cfg[uType].n > 1 ? u.cfg[uType].s : 0)));
      const cant = Math.max(...used.map((u) => (u.tb - (u.cfg[uType].n - 1) * u.cfg[uType].s) / 2));
      const sSpan = span > 0 ? (D.maxLoad(secondary, span, coef, deflSteel) * warn) / q : Infinity;
      const sCant = cant > 0 ? (D.maxLoad(secondary, cant, D.SUPPORT.cantilever, D.cantDefl(deflSteel)) * warn) / q : Infinity;
      unitInfo = { arr, used, span, cant, sSpan, sCant, s1ply: s1max, uType, uMain, manual: !!manualU, badU, sug };
      if (inp.s1auto) s1max = Math.max(50, floor10(Math.min(s1max, sSpan, sCant)));
      // 依側壓分段（同行動版 22cea4e、43f0c73）：列距（下緣 z）≤ 該高度側壓下之合板、上頂樑跨距、單元端懸臂容許值，且 ≤ 分段列距上限 s1cap
      if (inp.s1auto && pDist && inp.s1grade !== false) {
        const cap = Math.max(s1max, +inp.s1cap || 350); // 分段列距上限（預設 350）
        base.s1fn = (z) => {
          const pk = Math.max(pz(z), 0.5) / 1000;
          const ply = D.maxSpan(plywood, (pk * plywood.b) / warn, coef, deflPly);
          const sp = span > 0 ? (D.maxLoad(secondary, span, coef, deflSteel) * warn) / pk : Infinity;
          const ct = cant > 0 ? (D.maxLoad(secondary, cant, D.SUPPORT.cantilever, D.cantDefl(deflSteel)) * warn) / pk : Infinity;
          return Math.max(50, Math.floor(Math.min(cap, ply, sp, ct) / 10) * 10);
        };
      } else delete base.s1fn;
      // 單面牆模螺桿長度：空白 = 自動（外露盤帽 120＋蜂巢鋼＋上頂樑＋夾板，伸入牆內至牆厚 − 保護層 50，至少 150；取 50 mm 倍數）
      const tStack = 120 + primary.depth + secondary.depth + t, Dmm = inp.D * 1000;
      const tieAuto = Math.max(Math.ceil((tStack + 150) / 50) * 50, Math.floor((tStack + Dmm - 50) / 50) * 50);
      Object.assign(base, { tieLenAuto: tieAuto, tieLenManual: +inp.tieLenIn > 0, oneSide: +inp.wallType === 1, tieLenIn: +inp.tieLenIn > 0 ? +inp.tieLenIn : tieAuto, s1max, wallUnits: M.WALL_UNITS, mainUnit: uMain, unitList: arr.list, unitType: uType, pipeMax: inp.pipeMax || M.WALL_UNIT_PARTS.pipeMax,
        chanBoltsPer: M.WALL_UNIT_PARTS.channel.boltsPer, clampPins: M.WALL_UNIT_PARTS.clamp.pins, chanBottom: !!inp.chanBottom, unitOverride: inp.unitOverride || {}, bbFoot: inp.bbFoot || 'wedge', footGap: Math.max(0, Math.round(((inp.prepour || 0) - lap) * 1000)),
        unitParts: { lens: M.WALL_UNIT_PARTS.lens, diagDef: M.WALL_UNIT_PARTS.diag.def, couplerMargin: M.WALL_UNIT_PARTS.couplerMargin, chanStd: M.WALL_UNIT_PARTS.channel.std, chanPitch: M.WALL_UNIT_PARTS.channel.pitch, chanShift: M.WALL_UNIT_PARTS.channel.shift, pipeStd: M.WALL_UNIT_PARTS.pipe.std } });
      base.aPriFor = (tw) => {
        const lim = (pk, sp) => Math.max(100, Math.min(1000, aPriC(pk, tw), tieLim(pk, tw) - sp / 2));
        const bot = lim(pz(0), s3in);
        let a = bot;
        for (let k = 0; k < 6; k++) a = lim(Math.max(pz(Hmm - a), 0.5), base.s3fnFor(tw)(Hmm - a));
        return { bot: floor10(bot), top: floor10(a) };
      };
    }
    // L 型：同時計算「只用角隅」與「角隅＋只在長邊面補穿柱螺桿」兩種，皆依面板、次墊條、主墊條、螺桿等檢核設計主墊條層距，
    // 取層數少者（同層數取只用角隅）；兩者皆排不下才改雙向穿柱（同行動版 4b2f197）
    let L1, s3, tieW, s1a, limAt, lim, s2max, L, aBot, aTop, rsMax = 0, cornerTxt = '';
    const unit = inp.s2round || 100;
    const variable = inp.s2auto && pDist && !isWall;
    const gapMin = primary.width || 160;
    let hyb = false, both = false;
    const runPass = () => {
      const cc = corner && (!inside || hyb || both); // 角隅斜拉／連接器參與檢核
      L1 = LY.computeLayout({ ...base, s2max: inp.s2 || 600, aMax: 500 });
      if (L1.splicesPerBeam > 0 && primary.maker) primary = M.steelSection(priOpt, { steel, joint: true });
      if (hyb) coefPri = coef;
      else if (inside) coefPri = L1.priCoef || ((L1.tieX.length > 2 || L1.tieY.length > 2) ? coef : D.SUPPORT.simple); // 穿柱螺桿：依實際螺桿位置分析（同行動版 aad3a4d）
      else coefPri = isWall ? coef : D.SUPPORT.simple;
      s3 = isWall ? s3in : L1.s3act; tieW = isWall ? s3in : inside ? L1.tieWidth : L1.s3act; s1a = L1.s1act;
      limAt = (pk) => {
        const w = pk / 1000;
        const l = [['次墊條', D.maxSpan(secondary, (w * s1a) / warn, coef, deflSteel)], ['主墊條', (D.maxLoad(primary, s3, coefPri, deflSteel) * warn) / w]];
        if (hyb) l.push(['短邊主墊條', (D.maxLoad(primary, L1.shortSpan, D.SUPPORT.simple, deflSteel) * warn) / w]);
        if (tieCap > 0) l.push(['繫桿', (warn * tieCap * 1000) / (tieShare * w * tieW)]);
        if (both && tieCap > 0) l.push(['角隅斜拉螺桿', (warn * tieCap * 1000) / (w * L1.cornerRw.T)]);
        if (hyb && tieCap > 0) l.push(['角隅斜拉螺桿', (warn * tieCap * 1000) / (w * 0.5 * Math.hypot(L1.s3act, L1.shortSpan))]);
        return l;
      };
      lim = limAt(pd);
      if (inp.s2auto) s2max = Math.floor(Math.min(...lim.map((x) => x[1])) / unit) * unit;
      else s2max = inp.s2;
      s2max = Math.max(100, Math.min(s2max || 0, s2cap));
      let shrink = 1;
      const iterMax = cc ? 60 : 10; // L 型：層距依檢核縮小至通過為止
      for (let iter = 0; iter < iterMax; iter++) {
        const sFn = variable ? (z) => shrink * Math.min(s2cap, ...limAt(Math.max(pz(z), 0.5)).map((x) => x[1])) : () => shrink * s2max;
        const triCap = (pk) => Math.min(...limAt(pk).slice(1).map((x) => x[1]));
        aBot = Math.max(100, floor10(shrink * Math.min(aCant(pz(0), s1a), triCap(pz(0)) - sFn(0) / 2)));
        aTop = aBot;
        if (variable) {
          let a = aBot;
          for (let k = 0; k < 6; k++) {
            const pk = Math.max(pz(Hmm - a), 0.5);
            a = Math.min(s2cap / 2, aCant(pk, s1a), Math.max(100, triCap(pk) - sFn(Hmm - a) / 2));
          }
          aTop = Math.max(100, floor10(shrink * a));
        }
        L = LY.computeLayout({ ...base, s2max, s2fn: sFn, aMax: aBot, aTop });
        const cs = isWall ? governingWall(L, pz) : governing(L, pz);
        const tieWd = isWall ? L.tribMax : tieW;
        const rs = [
          D.checkBeam(cs.secondary.q / 1000 * (cs.secondary.s1 || L.s1act), cs.secondary.L, secondary, coef, deflSteel).ratio,
          D.checkBeam(cs.cantilever.q / 1000 * (cs.cantilever.s1 || L.s1act), cs.cantilever.L, secondary, D.SUPPORT.cantilever, D.cantDefl(deflSteel)).ratio,
          D.checkBeam(cs.primary.q / 1000 * cs.primary.trib, cs.primary.L || L.s3act, primary, coefPri, deflSteel).ratio,
          tieCap > 0 ? (tieShare * cs.tie.q / 1000 * cs.tie.trib * tieWd / 1000) / tieCap : 0,
          cs.priCantilever ? D.checkBeam(cs.priCantilever.q / 1000 * cs.primary.trib, cs.priCantilever.L, primary, D.SUPPORT.cantilever, D.cantDefl(deflSteel)).ratio : 0,
        ];
        if (cc && primary.A > 0) { // L 型：角隅斜拉螺桿、矩形連接器螺栓、蜂巢鋼軸拉＋彎矩
          const qh = cs.tie.q / 1000 * cs.tie.trib;
          const Ta = 0.6 * (primary.Fy || 245) * primary.A / 1000, Rc = 4 * 303 * 198 / 1000;
          if (both) {
            const RT = qh * L.cornerRw.T / 1000, RE = qh * L.cornerRw.R / 1000;
            rs.push(tieCap > 0 ? RT / tieCap : 0, RE / Rc, rs[2] + RE / Ta);
          } else if (hyb) {
            const RL = 0.5 * qh * L.s3act / 1000, RS = 0.5 * qh * L.shortSpan / 1000;
            const rShort = D.checkBeam(cs.primary.q / 1000 * cs.primary.trib, L.shortSpan, primary, D.SUPPORT.simple, deflSteel).ratio;
            rs.push(rShort, tieCap > 0 ? Math.hypot(RL, RS) / tieCap : 0, Math.max(RL, RS) / Rc, Math.max(rs[2] + RS / Ta, rShort + RL / Ta));
          } else {
            const R = 0.5 * qh * tieW / 1000;
            rs.push(rs[2] + R / Ta, R / Rc);
          }
        }
        rsMax = Math.max(...rs);
        if (isWall || !inp.s2auto || rsMax <= warn + 0.005) break;
        if (cc && L.priZ.length > 1 && Math.min(...L.priZ.slice(1).map((z, i) => z - L.priZ[i])) < gapMin) break; // 層距已小於蜂巢鋼寬，排不下
        shrink *= 0.96;
      }
      const zs = L.priZ || [];
      const gmin = zs.length > 1 ? Math.min(...zs.slice(1).map((z, i) => z - zs[i])) : Infinity;
      return { ok: rsMax <= 1.0005 && gmin >= gapMin, n: zs.length, rsMax, gmin, ties: L.quantities.ties };
    };
    const setMode = (md) => {
      hyb = md === 'hyb'; both = /^both/.test(md); inside = md !== 'corner';
      base.tieN = md === 'both1' ? 1 : null;
      tieShare = md === 'corner' ? Math.SQRT1_2 : 1;
      base.tieMode = inside ? 'inside' : 'outside'; base.tieDir = hyb ? 'long' : both ? 'both' : null;
    };
    if (corner && !inside) {
      // 候選（同行動版 83b0e55）：只用角隅、角隅＋單向（長邊）補穿柱、角隅＋雙向補穿柱（每面 1 支／依 s₃ 支數）；取層數最少，同層數取每層螺桿少者，再依此順序
      const dirTxOf = () => `${L.tieDir} 向${Math.abs(inp.B - inp.D) > 1e-9 ? '（長邊）' : ''}面`;
      const C = [];
      [['corner', '只用角隅'], ['hyb', null], ['both1', '角隅＋雙向補穿柱螺桿（每面 1 支）'], ['both', null]].forEach(([md, nm]) => {
        setMode(md); const R = runPass();
        const n = L.tiesPerLevel || 0;
        const name = md === 'hyb' ? `角隅＋${dirTxOf()}補穿柱螺桿每層 ${n} 支` : md === 'both' ? `角隅＋雙向補穿柱螺桿每層 ${n} 支` : md === 'both1' ? `${nm}，每層 ${n} 支` : nm;
        if (md === 'both' && C.some((x) => x.m === 'both1' && x.ties === n)) return; // 與每面 1 支相同
        C.push({ m: md, name, R, ties: n });
      });
      const cmp = C.map((x) => `${x.name} ${x.R.ok ? `${x.R.n} 層` : `不可行（${Math.round(x.R.rsMax * 100)}%）`}`).join('；');
      const okC = C.filter((x) => x.R.ok).sort((a, b) => a.R.n - b.R.n || a.ties - b.ties);
      const want = inp.cornerPlan || 'auto'; // L 型螺桿配置手動指定（同行動版 0316fa7）
      const man = want !== 'auto' ? (C.find((x) => x.m === want) || C.find((x) => x.m === 'both1')) : null;
      if (man) {
        const P = man;
        setMode(P.m); runPass();
        cornerTxt = `L 型配置比較：${cmp} → <b>手動指定：${P.name.replace(/，?每層 \d+ 支$/, '')}</b>（每層 ${P.ties} 支；${P.R.ok ? `最大使用率 ${Math.round(P.R.rsMax * 100)}%，最小層距 ${Math.round(P.R.gmin)} mm` : `⚠ 層距縮至蜂巢鋼寬仍不足（${Math.round(P.R.rsMax * 100)}%），請改其他配置`}）${okC.length && okC[0].m !== P.m ? `；自動會選「${okC[0].name}」${okC[0].R.n} 層` : ''}。`;
      } else if (okC.length) {
        const P = okC[0];
        setMode(P.m); runPass();
        const why = P.m === 'corner' ? '螺桿不穿柱'
          : P.m === 'hyb' ? `螺桿平行短邊穿柱，${sleeveTx(inp)}`
            : `兩向螺桿同層交叉，${crossTx(inp)}；${sleeveTx(inp)}`;
        cornerTxt = `L 型配置比較：${cmp} → 採<b>${P.name.replace(/，?每層 \d+ 支$/, '')}</b>（${why}；最大使用率 ${Math.round(P.R.rsMax * 100)}%，最小層距 ${Math.round(P.R.gmin)} mm）。`;
      } else {
        setMode('inside'); runPass();
        cornerTxt = `L 型配置比較：${cmp}，皆排不下（層距 < 蜂巢鋼寬 ${gapMin}）→ 改<b>雙向穿柱螺桿</b>（間距 ≤ s₃），角隅斜拉與矩形連接器照常配置。`;
      }
    } else runPass();
    return {
      ok: true, limAt: base.limAt || null, s3in, inp, isWall, inside, corner, cornerTxt, h, free, lap, hForm: h + free + lap, r, factor, pd, q, pz, pDist, variable, s2cap, coef, coefPri, deflPly, deflSteel, warn, steel,
      tieOpt, tieCap, tieShare, tieW, t, orient, dir, allow, plyBasis, plyBasisTx, plywood, secOpt, priOpt, secThk, secondary, primary, size,
      s1max, s2max, aMax: aBot, aBot, aTop, lim, base, L, unitInfo,
    };
  }

  /** 依實際側壓分佈找出各構件控制位置（與行動版 governing() 相同） */
  function governing(L, pz) {
    const Z = L.priZ, H = L.H;
    const f1 = (v) => v.toFixed(1);
    const tag = (a, b, pk) => `距底 ${Math.round(a)}～${Math.round(b)}，p = ${f1(pk)} kPa`;
    let sec = null;
    for (let i = 1; i < Z.length; i++) {
      const g = Z[i] - Z[i - 1], pk = pz(Z[i - 1]);
      if (!sec || pk * g * g > sec.q * sec.L * sec.L) sec = { q: pk, L: g, label: tag(Z[i - 1], Z[i], pk) };
    }
    if (!sec) sec = { q: pz(0), L: Math.max(Z[0], H - Z[0], 100), label: '' };
    const cb = { q: pz(0), L: Z[0], label: `底部懸臂 ${Math.round(Z[0])} mm，p = ${f1(pz(0))} kPa` };
    const zt = Z[Z.length - 1];
    const ct = { q: pz(zt), L: H - zt, label: `頂部懸臂 ${Math.round(H - zt)} mm，p = ${f1(pz(zt))} kPa` };
    const cant = cb.q * cb.L * cb.L >= ct.q * ct.L * ct.L ? cb : ct;
    let pri = null;
    Z.forEach((z, i) => {
      const lo = i === 0 ? 0 : (z + Z[i - 1]) / 2, hi = i === Z.length - 1 ? H : (z + Z[i + 1]) / 2;
      const pk = pz(lo), trib = hi - lo;
      if (!pri || pk * trib > pri.q * pri.trib) pri = { q: pk, trib, label: `第 ${i + 1} 層（距底 ${Math.round(z)}），p = ${f1(pk)} kPa` };
    });
    return { secondary: sec, cantilever: cant, primary: pri, tie: pri };
  }

  /** 牆模（上頂樑橫放、蜂巢鋼直立）控制位置（與行動版 governingWall() 相同） */
  function governingWall(L, pz) {
    const X = L.priX, Z = L.tieZ, H = L.H, p0 = pz(0), f1 = (v) => v.toFixed(1);
    let gx = 0;
    if (L.units) gx = L.secSpan;
    else for (let i = 1; i < X.length; i++) gx = Math.max(gx, X[i] - X[i - 1]);
    // 上頂樑負擔寬度：各列（上下半距）× 負擔範圍下緣壓力，取 p·b 最大者；合板跨距：取 p·s² 最大之列距（同行動版 22cea4e）
    const SZ = L.secZ || [];
    let tb = { q: p0, b: L.s1act, label: '' }, ply = null;
    if (L.s1graded && SZ.length > 1) {
      tb = null;
      SZ.forEach((z, i) => {
        const lo = i === 0 ? 0 : (z + SZ[i - 1]) / 2, hi = i === SZ.length - 1 ? H : (z + SZ[i + 1]) / 2, pk = pz(lo), b = hi - lo;
        if (!tb || pk * b > tb.q * tb.b) tb = { q: pk, b, label: `距底 ${Math.round(z)} 之上頂樑，負擔 ${Math.round(b)} mm` };
      });
      for (let i = 1; i < SZ.length; i++) {
        const g = SZ[i] - SZ[i - 1], pk = pz(SZ[i - 1]);
        if (!ply || pk * g * g > ply.q * ply.L * ply.L) ply = { q: pk, L: g, label: `上頂樑列距 ${Math.round(SZ[i - 1])}～${Math.round(SZ[i])}，p = ${f1(pk)} kPa` };
      }
    }
    const sec = { q: tb.q, s1: tb.b, L: gx || L.s2act, label: `${L.units ? '單元內' : ''}直立蜂巢鋼最大間距 ${Math.round(gx)} mm，${tb.label ? `${tb.label}，` : '底部 '}p = ${f1(tb.q)} kPa` };
    const aC = Math.max(L.bottomGap, L.topGap);
    const cant = { q: tb.q, s1: tb.b, L: aC, label: `上頂樑${L.units ? '單元端' : '牆端'}懸臂 ${Math.round(aC)} mm，p = ${f1(tb.q)} kPa` };
    let pri = null;
    for (let i = 1; i < Z.length; i++) {
      const g = Z[i] - Z[i - 1], pk = pz(Z[i - 1]);
      if (!pri || pk * g * g > pri.q * pri.L * pri.L) pri = { q: pk, L: g, trib: L.tribMax, label: `螺桿距底 ${Math.round(Z[i - 1])}～${Math.round(Z[i])}，p = ${f1(pk)} kPa` };
    }
    if (!pri) pri = { q: p0, L: Math.max(Z[0], H - Z[0]), trib: L.tribMax, label: '' };
    const cb = { q: p0, L: Z[0], label: `蜂巢鋼底部懸臂 ${Math.round(Z[0])} mm，p = ${f1(p0)} kPa` };
    const zt = Z[Z.length - 1];
    const ct = { q: pz(zt), L: H - zt, label: `蜂巢鋼頂部懸臂 ${Math.round(H - zt)} mm，p = ${f1(pz(zt))} kPa` };
    const pc = cb.q * cb.L * cb.L >= ct.q * ct.L * ct.L ? cb : ct;
    let tie = null;
    Z.forEach((z, i) => {
      const lo = i === 0 ? 0 : (z + Z[i - 1]) / 2, hi = i === Z.length - 1 ? H : (z + Z[i + 1]) / 2;
      const pk = pz(lo), trib = hi - lo;
      if (!tie || pk * trib > tie.q * tie.trib) tie = { q: pk, trib, label: `第 ${i + 1} 支（距底 ${Math.round(z)}），p = ${f1(pk)} kPa` };
    });
    // 螺桿拉力＝直立蜂巢鋼連續梁之支點反力（依實際螺桿位置、隨高度變化之側壓，含上下端外伸），與負擔高度法取大者（同行動版 aad3a4d）
    if (Z.length >= 2) {
      const an = D.beamAnalyze(Z, (z) => pz(z) / 1000, 0, H);
      const R = an.R.map(Math.abs), k = R.indexOf(Math.max(...R)), zk = an.sup[k], pk = Math.max(pz(zk), 0.5);
      const h = R[k] / (pk / 1000); // 等效負擔高度：T = p·h·b
      if (!tie || pk * h > tie.q * tie.trib) tie = { q: pk, trib: h, beam: true, label: `第 ${k + 1} 支（距底 ${Math.round(zk)}），p = ${f1(pk)} kPa；直立蜂巢鋼依實際螺桿位置之連續梁支點反力` };
    }
    return { secondary: sec, cantilever: cant, primary: pri, priCantilever: pc, tie, plywood: ply };
  }

  /** 上頂樑列距文字：分段配置時列出下段～上段範圍（同行動版 s1Tx） */
  function s1Tx(L, u = '') {
    const Z = L.secZ || [];
    if (!L.s1graded || Z.length < 3) return `列距 ≤ ${Math.round(L.s1act)}${u}`;
    const g = Z.slice(1).map((z, i) => z - Z[i]).filter((x) => x > 60);
    return `列距依側壓分段 ${Math.round(Math.min(...g))}～${Math.round(L.s1act)}${u}，下密上疏`;
  }

  /** 重新計算配置之衍生量（間距、負擔寬度、數量） */
  function deriveWall(L) {
    const H = L.H, B = L.B, f = L.faces[0];
    const gap = (a) => a.slice(1).reduce((g, v, i) => Math.max(g, v - a[i]), 0);
    L.secZ.sort((a, b) => a - b); L.priX.sort((a, b) => a - b); L.tieZ.sort((a, b) => a - b);
    f.secZ = L.secZ;
    L.s1act = gap(L.secZ);
    const X = L.priX;
    if (!L.units) {
      L.s2act = X.length > 1 ? gap(X) : Math.max(X[0], B - X[0]);
      L.trib = X.map((x, i) => (i === 0 ? x : (x - X[i - 1]) / 2) + (i === X.length - 1 ? B - x : (X[i + 1] - x) / 2));
      L.tribMax = Math.max(...L.trib);
      L.bottomGap = X[0]; L.topGap = B - X[X.length - 1];
    }
    const Z = L.tieZ;
    L.s3act = Z.length > 1 ? gap(Z) : H; L.tieSpan = L.s3act;
    L.tieTrib = Z.map((z, i) => (i === 0 ? z : (z - Z[i - 1]) / 2) + (i === Z.length - 1 ? H - z : (Z[i + 1] - z) / 2));
    L.tieGapBot = Z[0]; L.tieGapTop = H - Z[Z.length - 1];
    L.levels = Z.length; L.tieX = X; L.tiesPerLevel = X.length; L.tieWidth = L.tribMax;
    const s = L.sec;
    if (!L.units) {
      s.total = Math.max(...s.pieces.map((p, i) => s.starts[i] + p));
      s.laps = [];
      for (let i = 1; i < s.pieces.length; i++) { const z0 = s.starts[i], z1 = s.starts[i - 1] + s.pieces[i - 1]; s.laps.push({ z0, z1, len: z1 - z0 }); }
    }
    L.secJointX = X.filter((x) => s.laps.some((lp) => x >= lp.z0 && x <= lp.z1));
    const NS = L.oneSide ? 1 : 2; // 單面牆模只有一側模板
    L.secLines = L.secZ.length * NS;
    const secCount = {}; s.pieces.forEach((l) => { secCount[l] = (secCount[l] || 0) + L.secLines; });
    const priCount = {}; L.pri.pieces.forEach((l) => { priCount[l] = (priCount[l] || 0) + X.length * NS; });
    L.splices = L.splicesPerBeam * X.length * NS;
    L.quantities = { ...L.quantities, secondary: secCount, primary: priCount, ties: X.length * Z.length, beamClips: L.secZ.length * NS * clipsPerLine(L.sec, X) }; // Top Beam Clip：依目前上頂樑列數、蜂巢鋼位置，搭接段各計（同行動版 41ee83a）
    // 單元續接螺桿高度：依目前螺桿高度重新挑選（同行動版 layout：穿蜂巢鋼大孔 Ø90（距端 75 起每 150），約每 2 m 一處、至少 2 處，
    // 避開螺桿、緊結鋼管 100 mm 及加勁板／封板 45 + t/2 + 5）
    if (L.joints && L.joints.length && L.pri) {
      const H = L.H, jn = Math.max(2, Math.round(H / 2000)), pz = (L.pipeZ || []).concat(L.pipeAlt || []), SL = M.BASEBEAM_SLOT;
      const big = []; let zb = L.priZ0 != null ? L.priZ0 : 50;
      L.pri.pieces.forEach((l) => { for (let d = SL.bigFirst; d < l; d += SL.bigPitch) big.push(zb + d); zb += l; });
      const obst = L.priObst || [];
      const jCand = big.filter((z) => z >= 300 && z <= H - 300 && L.tieZ.every((t) => Math.abs(t - z) >= 100) && pz.every((q) => Math.abs(q - z) >= 100) && obst.every((o) => Math.abs(o.z - z) >= 45 + o.t / 2 + 5));
      const lz = [];
      for (let k = 1; k <= jn; k++) { const tgt = (H * k) / (jn + 1); const c = jCand.filter((z) => !lz.includes(z)).sort((a, b) => Math.abs(a - tgt) - Math.abs(b - tgt))[0]; if (c != null) lz.push(c); }
      L.linkZ = lz.sort((a, b) => a - b); L.linkN = jn;
      L.quantities.jointRods = L.joints.reduce((a, j) => { a[j.len] = (a[j.len] || 0) + L.linkZ.length * NS; return a; }, {});
    }
    return L;
  }

  /** Top Beam Clip：每支上頂樑與每支蜂巢鋼交點 2 組；搭接段內兩支上頂樑並排，各自計（同行動版 41ee83a layout.clipsPerLine） */
  function clipsPerLine(sec, pos) {
    const starts = sec.starts || [0];
    return 2 * sec.pieces.reduce((n, l, i) => { const a = starts[i] ?? 0; return n + pos.filter((z) => z >= a - 1 && z <= a + l + 1).length; }, 0);
  }

  function derive(L, m) {
    if (L.wall) return deriveWall(L);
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
    if (L.corner) L.corner.beams.forEach((b) => b.pieces.forEach((l) => { priCount[l] = (priCount[l] || 0) + L.levels; }));
    if (L.corner && L.corner.chans && L.priZ.length) L.corner.chanLen = Math.ceil(((L.priZ[L.priZ.length - 1] - L.priZ[0]) + 200) / 500) * 500; // 四角槽鋼長依目前層位
    else L.pri.pieces.forEach((l) => { priCount[l] = (priCount[l] || 0) + L.levels * L.beamsPerLevel; });
    L.splices = L.corner ? L.corner.beams.reduce((a, b) => a + b.pieces.length - 1, 0) * L.levels : L.splicesPerBeam * L.beamsPerLevel * L.levels;
    L.quantities = { ...L.quantities, secondary: secCount, primary: priCount, ties: L.tiesPerLevel * L.levels, beamClips: L.secLines * clipsPerLine(s, z) };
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
    if (L.wall) {
      m.auto = clone({ secZ: L.secZ, priX: L.priX, tieZ: L.tieZ, sec: { pieces: L.sec.pieces, starts: L.sec.starts } });
      if (ov.wSecZ && ov.wSecZ.length) { L.secZ = ov.wSecZ.map(Math.round); edits.push('上頂樑列高'); }
      if (ov.priX && ov.priX.length && !L.units) { L.priX = ov.priX.map(Math.round); edits.push('直立蜂巢鋼位置'); }
      if (ov.tieZ && ov.tieZ.length) { L.tieZ = ov.tieZ.map(Math.round); edits.push('螺桿高度'); }
    }
    if (!L.wall && ov.priZ && ov.priZ.length) { L.priZ = ov.priZ.map(r10); edits.push('主墊條高度／層數'); }
    if (ov.sec && ov.sec.pieces && ov.sec.pieces.length && m.secondary.lengths && !L.units) {
      L.sec = { ...L.sec, pieces: [...ov.sec.pieces], starts: ov.sec.starts.map(Math.round) };
      edits.push('次墊條分段／搭接位置');
    }
    if (ov.secX && !L.wall) {
      L.faces.forEach((f) => { if (ov.secX[f.key] && ov.secX[f.key].length) { f.secX = ov.secX[f.key].map(Math.round); edits.push(`次墊條位置（${f.label}）`); } });
    }
    derive(L, m);
    if (!L.wall) m.auto = auto;
    m.edits = edits;
    m.manual = edits.length > 0;

    m.cases = L.wall ? governingWall(L, m.pz) : governing(L, m.pz);
    const res = D.designFormwork({
      pressure: m.pd, plywood: m.plywood, secondary: m.secondary, primary: m.primary,
      s1: L.s1act, s2: L.s2act, s3: L.wall ? m.cases.primary.L : L.s3act, cantilever: Math.max(L.bottomGap, L.topGap), trib2: L.tribMax,
      cases: m.cases, tieWidth: L.wall ? L.tribMax : m.tieW,
      support: inp.support, deflPly: m.deflPly, deflSteel: m.deflSteel,
      tieCapacity: m.tieCap > 0 ? m.tieCap : 0,
      primarySupport: m.isWall ? undefined : m.coefPri && m.coefPri.beam ? m.coefPri : m.coefPri === m.coef ? inp.support : 'simple', tieShare: m.tieShare,
    });
    if (!res.ok) return { ok: false, errors: res.errors };
    m.res = res;

    // 端部懸臂分別檢核（底部、頂部）
    if (L.wall) {
      // 牆：上頂樑左、右牆端懸臂（取底部 Pmax）
      const cc = m.cases.cantilever, b1 = cc.s1 || L.s1act; // 分段配置時取 p·負擔寬度最大之列
      m.cantBot = D.checkBeam(cc.q / 1000 * b1, L.bottomGap, m.secondary, D.SUPPORT.cantilever, D.cantDefl(m.deflSteel)); m.cantBot.p = cc.q;
      m.cantTop = D.checkBeam(cc.q / 1000 * b1, L.topGap, m.secondary, D.SUPPORT.cantilever, D.cantDefl(m.deflSteel)); m.cantTop.p = cc.q;
    } else {
      const ztop = L.priZ[L.priZ.length - 1];
      m.cantBot = D.checkBeam(m.pz(0) / 1000 * L.s1act, L.bottomGap, m.secondary, D.SUPPORT.cantilever, D.cantDefl(m.deflSteel));
      m.cantBot.p = m.pz(0);
      m.cantTop = D.checkBeam(m.pz(ztop) / 1000 * L.s1act, L.topGap, m.secondary, D.SUPPORT.cantilever, D.cantDefl(m.deflSteel));
      m.cantTop.p = m.pz(ztop);
    }
    m.brace = braceOf(m, ov);
    if (ov.braceZ != null && m.brace) { edits.push('斜撐上端位置'); m.manual = true; }
    m.plat = platOf(m);

    // 使用率項目
    const st = (x) => statusOf(x, m.warn);
    // 蜂巢鋼有續接（同行動版 dd83e89）：主墊條本體以全斷面容許值（26.8 kN·m／90.9 kN）列一行，另列「續接點」一行以繫接點容許值（13.0 kN·m／90 kN）檢核
    const BBd = M.SUCOOT.BaseBeam;
    m.memRows = [];
    res.members.forEach((mb) => {
      if (!(mb.sec && mb.sec.joint)) { m.memRows.push(mb); return; }
      const bend = { ...mb.bend, allow: BBd.Mallow / 1e6 }, shear = { ...mb.shear, allow: XL_SHEAR.Fv * M.KGF * XL_SHEAR.Aw.BaseBeam / 1e3 }; // 本體剪力比照公司計算書 V/Aw ≦ 1440 kgf/cm²
      const rb = bend.act / bend.allow, rv = shear.act / shear.allow;
      m.memRows.push({ ...mb, sec: { ...mb.sec, name: mb.sec.name.replace('（含續接點）', '') }, bend, shear, rb, rv, ratio: Math.max(rb, rv, mb.rd), body: true });
      m.memRows.push({ ...mb, key: `${mb.key}Splice`, label: `${mb.label}續接點`, tribLabel: '繫接點 4 組 5/8" A325，保守取最大 M、V', sec: { ...mb.sec, name: `${BBd.name.split(' ')[0]} 續接點` }, ratio: Math.max(mb.rb, mb.rv), splice: true });
    });
    const items = m.memRows.map((mb) => ({
      key: mb.key, label: mb.label, ratio: mb.ratio, status: st(mb.ratio),
      ctrl: [['彎矩', mb.rb], ['剪力', mb.rv], ...(mb.splice ? [] : [['撓度', mb.rd]])].reduce((a, b) => (b[1] > a[1] ? b : a))[0],
    }));
    m.cornerOnly = !!(L.corner && L.tieMode !== 'inside');
    m.tieName = m.cornerOnly ? '角隅斜拉螺桿' : '繫桿';
    if (res.tie.capacity) items.push({ key: 'tie', label: m.tieName, ratio: res.tie.ratio, status: st(res.tie.ratio), ctrl: '拉力' });
    // L 型柱模：柱箍端部反力 R = ½·p·h·b 由矩形連接器螺栓（每面 4 組 5/8" A325）受拉；蜂巢鋼另承受相鄰面反力之軸拉＋彎矩（同行動版）
    m.cornerChk = null;
    if (m.cornerOnly) {
      const t = res.tie, R = (0.5 * t.force) / t.share, Ft = 303, Ab = 198, Rcap = (4 * Ft * Ab) / 1000;
      const pm = res.members.find((x) => x.key === 'primary'), Fy = m.primary.Fy || 245, A = m.primary.A || 0;
      const Ta = A > 0 ? (0.6 * Fy * A) / 1000 : 0, rN = Ta > 0 ? R / Ta : 0;
      m.cornerChk = { R, Ft, Ab, Rcap, rC: R / Rcap, Fy, A, Ta, rN, rb: pm ? pm.rb : 0, rT: pm && Ta > 0 ? rN + pm.rb : null };
      items.push({ key: 'rectConn', label: '矩形連接器', ratio: m.cornerChk.rC, status: st(m.cornerChk.rC), ctrl: '螺栓拉力' });
      if (m.cornerChk.rT != null) items.push({ key: 'priAxial', label: '主墊條軸拉＋彎矩', ratio: m.cornerChk.rT, status: st(m.cornerChk.rT), ctrl: '組合' });
    }
    // L 型＋單向補穿柱螺桿：短邊蜂巢鋼（角隅支點單跨）、角隅斜拉螺桿（兩面端部反力合力）、矩形連接器、蜂巢鋼軸拉＋彎矩（同行動版）
    m.hybChk = null; m.bothChk = null;
    if (L.corner && L.tieDir === 'XY') {
      // L 型＋雙向補穿柱螺桿（同行動版 83b0e55）：蜂巢鋼為角隅＋螺桿支承之連續梁（已列於主墊條）；角隅斜拉螺桿＝兩向端部反力合力，矩形連接器＝單向端部反力
      const t = res.tie, qh = t.force / t.width, RT = qh * L.cornerRw.T, RE = qh * L.cornerRw.R;
      const Rcap = (4 * 303 * 198) / 1000, A = m.primary.A || 0, Fy = m.primary.Fy || 245;
      const pm = res.members.find((x) => x.key === 'primary'), Ta = A > 0 ? (0.6 * Fy * A) / 1000 : 0;
      m.bothChk = { qh, RT, RE, cap: t.capacity, rT: t.capacity ? RT / t.capacity : null, Rcap, rC: RE / Rcap, A, Fy, Ta, pmRb: pm ? pm.rb : 0, rAx: pm && Ta ? pm.rb + RE / Ta : null, label: t.label };
      if (m.bothChk.rT != null) items.push({ key: 'cornerRodT', label: '角隅斜拉螺桿', ratio: m.bothChk.rT, status: st(m.bothChk.rT), ctrl: '拉力' });
      items.push({ key: 'rectConn', label: '矩形連接器', ratio: m.bothChk.rC, status: st(m.bothChk.rC), ctrl: '螺栓拉力' });
      if (m.bothChk.rAx != null) items.push({ key: 'priAxial', label: '主墊條軸拉＋彎矩', ratio: m.bothChk.rAx, status: st(m.bothChk.rAx), ctrl: '組合' });
    } else if (L.corner && L.tieDir) {
      const t = res.tie, Lc = L.s3act, Ls = L.shortSpan, cp = m.cases.primary;
      const wS = cp.q / 1000 * cp.trib, sb = D.checkBeam(wS, Ls, m.primary, D.SUPPORT.simple, m.deflSteel);
      const rS = Math.max(sb.rb, sb.rv, sb.rd);
      const qh = t.force / t.width, RL = 0.5 * qh * Lc, RS = 0.5 * qh * Ls, T = Math.hypot(RL, RS);
      const Rcap = (4 * 303 * 198) / 1000, R = Math.max(RL, RS), A = m.primary.A || 0, Fy = m.primary.Fy || 245;
      const pm = res.members.find((x) => x.key === 'primary'), Ta = A > 0 ? (0.6 * Fy * A) / 1000 : 0;
      const c1 = pm && Ta ? pm.rb + RS / Ta : null, c2 = Ta ? sb.rb + RL / Ta : null;
      m.hybChk = { Lc, Ls, wS, sb, rS, label: cp.label, qh, RL, RS, T, cap: t.capacity, rT: t.capacity ? T / t.capacity : null, Rcap, R, rC: R / Rcap, A, Fy, Ta, pmRb: pm ? pm.rb : 0, c1, c2, rAx: c1 != null ? Math.max(c1, c2) : null, dir: L.tieDir };
      items.push({ key: 'shortPri', label: '短邊主墊條', ratio: rS, status: st(rS), ctrl: [['彎矩', sb.rb], ['剪力', sb.rv], ['撓度', sb.rd]].reduce((a, b) => (b[1] > a[1] ? b : a))[0] });
      if (m.hybChk.rT != null) items.push({ key: 'cornerRodT', label: '角隅斜拉螺桿', ratio: m.hybChk.rT, status: st(m.hybChk.rT), ctrl: '拉力' });
      items.push({ key: 'rectConn', label: '矩形連接器', ratio: m.hybChk.rC, status: st(m.hybChk.rC), ctrl: '螺栓拉力' });
      if (m.hybChk.rAx != null) items.push({ key: 'priAxial', label: '主墊條軸拉＋彎矩', ratio: m.hybChk.rAx, status: st(m.hybChk.rAx), ctrl: '組合' });
    }
    m.items = items;

    // 配置規則檢核
    if (m.brace && m.brace.check && m.brace.cap) {
      const k = m.brace.check;
      items.push({ key: 'brace', label: m.brace.lower ? '斜撐（上支）' : '斜撐', ratio: k.ratio, status: st(k.ratio), ctrl: '軸壓', book: false });
      if (m.brace.lower && m.brace.lower.cap) items.push({ key: 'braceLower', label: '斜撐（下支）', ratio: m.brace.lower.check.ratio, status: st(m.brace.lower.check.ratio), ctrl: '軸壓', book: false });
    }
    // 六角頭插銷（Ø19.5 10B33 10.9 級，單剪 0.4Fy·A；另檢核蜂巢鋼 C 腹板孔承壓，同行動版 69e1a34）：斜撐上端 2 支（牆 1）、下端 1 支承受斜撐軸力；施工平台托架 2 支（同行動版，列入計算書）
    m.pinChk = null; m.platChk = null;
    const HP = M.HEX_PIN, Va = HP.Va;
    if (m.brace && m.brace.check && m.brace.cap) {
      const b = m.brace, P = Math.max(b.check.P, b.lower && b.lower.check ? b.lower.check.P : 0);
      // 各接點 1 支、雙剪（同行動版 a9c47fa）：柱＝斜撐座扁方管插入蜂巢鋼縫（兩片 C 夾住）、斜撐–斜撐座二片鐵、斜撐–底座耳板；牆＝上端插入直立蜂巢鋼縫、下端底座耳板；串聯受力相同
      const Vd = 2 * Va, joints = b.wall ? '上端（插入直立蜂巢鋼縫）、下端（底座耳板）' : '斜撐座–蜂巢鋼、斜撐–斜撐座、斜撐–底座耳板';
      const Rb = HP.Rb, r1 = P / Vd, r2 = P / Rb;
      m.pinChk = { P, Va, Vd, Rb, Fu: HP.bb.Fu, tw: HP.bb.tw, mat: HP.mat, dia: HP.dia, Fy: HP.Fy, joints, r1, r2, ratio: Math.max(r1, r2) };
      items.push({ key: 'bracePin', label: '斜撐插銷', ratio: m.pinChk.ratio, status: st(m.pinChk.ratio), ctrl: r1 >= r2 ? '雙剪' : '承壓' });
    }
    // 施工平台（同行動版 dd83e89，公司圖塊新式施工平台）：托架 □80×40×4t 懸臂 Lc = 673（M = wL²/2、V = wL、δ ≤ L/180）；
    // 插銷 ×1 雙剪，力偶由插銷與擋塊下緣承壓構成（力臂 = 托架高/2）：F = √(V² + (M/a)²)，另檢核蜂巢鋼腹板 3.2t 承壓 2×1.2Fu·d·t
    m.platBkChk = null; m.platRailChk = null; m.platPlankChk = null;
    if (m.plat && m.plat.n) {
      const PF = M.PLATFORM, K = PF.bracket, q = Math.max(0, +m.inp.platLive || 0), sTr = m.plat.trib;
      const w = q * sTr / 1e3, Lc = K.Lc, V = w * Lc / 1e3, Mq = w * Lc * Lc / 2 / 1e6;
      // 護欄立桿：營造安全衛生設施標準第 20 條，75 kgf 作用於立桿頂（距座板約 90 cm），保守全數疊加為托架彎矩（同行動版 ef1d31f）
      const Pr = 75 * 9.80665 / 1000, hr = 900, Mr = Pr * hr / 1000, Mo = Mq + Mr;
      const { H, B, t } = K, I = (B * H ** 3 - (B - 2 * t) * (H - 2 * t) ** 3) / 12, Sx = I / (H / 2), Aw = 2 * t * (H - 2 * t);
      const fb = Mo * 1e6 / Sx, Fb = 0.6 * K.Fy, fv = V * 1e3 / Aw, Fv = 0.4 * K.Fy, dl = w * Lc ** 4 / (8 * K.E * I), da = Lc / K.deflRatio;
      const rb = fb / Fb, rv = fv / Fv, rdl = dl / da, rA = Math.max(rb, rv, rdl);
      m.platBkChk = { q, s: sTr, w, Lc, V, Mq, Pr, hr, Mr, M: Mo, H, B, t, I, Sx, Aw, fb, Fb, fv, Fv, dl, da, rb, rv, rd: rdl, ratio: rA, Fy: K.Fy, deflRatio: K.deflRatio };
      items.push({ key: 'platBk', label: '施工平台托架', ratio: rA, status: st(rA), ctrl: rA === rb ? '彎矩' : rA === rv ? '剪力' : '撓度' });
      const arm = H / 2, Hp = Mo * 1e3 / arm, F = Math.hypot(V, Hp), Vd = 2 * Va;
      const { Fu, tw } = HP.bb, Rb = HP.Rb;
      const r1 = F / Vd, r2 = F / Rb;
      m.platChk = { q, s: sTr, V, M: Mo, arm, Hp, F, n: PF.pins, Va, Vd, Fu, tw, Rb, mat: HP.mat, dia: HP.dia, Fy: HP.Fy, r1, r2, ratio: Math.max(r1, r2) };
      items.push({ key: 'platPinChk', label: '施工平台插銷', ratio: m.platChk.ratio, status: st(m.platChk.ratio), ctrl: r1 >= r2 ? '雙剪' : '承壓' });
      // 護欄桿柱（同行動版 69e1a34）：75 kgf 作用於桿柱頂 90 cm，懸臂；fb = M/Z ≤ 0.6Fy、τ = 2V/A ≤ 0.4Fy
      { const Pp = PF.post, Do = Pp.D, Di = Do - 2 * Pp.t, A = Math.PI / 4 * (Do ** 2 - Di ** 2), I = Math.PI / 64 * (Do ** 4 - Di ** 4), Z = I / (Do / 2);
        const Mp = Pr * 1e3 * hr, fb = Mp / Z, Fb = 0.6 * Pp.Fy, fv = 2 * Pr * 1e3 / A, Fv = 0.4 * Pp.Fy, dl = Pr * 1e3 * hr ** 3 / (3 * Pp.E * I);
        const rb2 = fb / Fb, rv2 = fv / Fv, rp = Math.max(rb2, rv2);
        m.platRailChk = { spec: Pp.spec, Fy: Pp.Fy, Pr, hr, A, I, Z, M: Mp / 1e6, fb, Fb, fv, Fv, dl, rb: rb2, rv: rv2, ratio: rp };
        items.push({ key: 'platRail', label: '護欄桿柱', ratio: rp, status: st(rp), ctrl: '彎矩' }); }
      // 踏板：215×1.2t 簡支於相鄰托架間，w = q × 0.215；M = wL²/8、δ = 5wL⁴/384EI ≤ 6 mm（公司計算書 Zb 2.5 cm³、I 8.69 cm⁴）
      { const PK = PF.plank, Lp = sTr, wp = q * PK.w / 1e3;
        const Mk = wp * Lp ** 2 / 8, fb = Mk / PK.Z, Fb = 0.6 * PK.Fy, dl = 5 * wp * Lp ** 4 / (384 * PK.E * PK.I);
        const rk1 = fb / Fb, rk2 = dl / PK.deflAbs, rk = Math.max(rk1, rk2);
        m.platPlankChk = { w: PK.w, t: PK.t, L: Lp, wp, M: Mk / 1e6, Z: PK.Z, I: PK.I, E: PK.E, fb, Fb, dl, da: PK.deflAbs, rb: rk1, rd: rk2, ratio: rk, Fy: PK.Fy, q };
        items.push({ key: 'platPlank', label: '踏板', ratio: rk, status: st(rk), ctrl: rk1 >= rk2 ? '彎矩' : '撓度' }); }
    }
    // 單面牆模：螺桿內端焊牆內鋼筋之焊接強度（進階版專屬，僅 App 顯示，不列入計算書）
    m.weld = null; m.emb = null;
    if (L.oneSide) {
      const inp = m.inp, stack = 120 + m.primary.depth + m.secondary.depth + m.t;
      m.emb = { stack, emb: L.tieLen - stack, D: inp.D * 1000, max: Math.floor((stack + inp.D * 1000 - 50) / 50) * 50 };
      const fv = 0.3 * 490, Lw = +inp.weldLen || 0, a = +inp.weldLeg || 0, nW = +inp.weldN === 1 ? 1 : 2, capIn = +inp.weldCap || 0;
      const Ra = capIn > 0 ? capIn : fv * 0.707 * a * Lw * nW / 1000;
      const T = res.tie.force;
      m.weld = { T, fv, Lw, a, nW, capIn, Ra, ratio: Ra > 0 ? T / Ra : Infinity };
      items.push({ key: 'weld', label: '螺桿焊接', ratio: m.weld.ratio, status: st(m.weld.ratio), ctrl: '焊道剪力', book: false });
    }
    m.rules = ruleChecks(m);
    m.overall = worst([...items.map((x) => x.status), ...m.rules.map((x) => x.status)]);
    m.levelInfo = L.wall ? wallTieInfo(m) : levelInfo(m);
    if (L.wall) m.priInfo = wallPriInfo(m);
    return m;
  }

  /** 牆斜撐位置：自直立蜂巢鋼位置挑選，兩端必取、間距 ≤ sp；先求支數最少，再使最大間距最小（同行動版 pickBraceX） */
  function pickBraceX(px, sp) {
    const n = px.length;
    if (n <= 2) return px.slice();
    const ok = (i, j) => j === i + 1 || px[j] - px[i] <= sp + 1e-6;
    const best = Array(n).fill(null); best[0] = [1, 0, -1];
    for (let j = 1; j < n; j++) for (let i = 0; i < j; i++) {
      if (!best[i] || !ok(i, j)) continue;
      const cand = [best[i][0] + 1, Math.max(best[i][1], px[j] - px[i]), i];
      if (!best[j] || cand[0] < best[j][0] || (cand[0] === best[j][0] && cand[1] < best[j][1] - 1e-6)) best[j] = cand;
    }
    const out = [];
    for (let k = n - 1; k >= 0; k = best[k][2]) out.unshift(px[k]);
    return out;
  }

  /**
   * 柱角斜撐（與行動版相同）：
   * - 上端接「距底 ≥ 模板高 × 比例（預設 67%）」之最低一層主墊條；撐不到則取可達之最高層並警示
   * - 型式 auto：可調斜撐桿撐得到即用，否則改蜂巢鋼斜撐（蜂巢鋼 1～3 支續接＋兩端調整器）
   * - 手動時 ov.braceZ 指定上端主墊條高度
   * - 軸壓檢核（AISC-ASD89）：設計荷重取模板頂側向力 q（預設 1.5 kN/m）換算軸力（指定 P0 則取代），上端高度 ≥ 模板高 50%
   * 斜撐僅供垂直度調整（側壓由繫桿承受），只於 App 檢核及數量表／Excel 顯示，不列入計算書。
   */
  function braceOf(m, ov) {
    const inp = m.inp;
    if (inp.braceType === 'none') return null;
    const L = m.L, ang0 = Math.min(70, Math.max(40, inp.braceAng || 60)) * Math.PI / 180;
    // 水平距：0 ＝ 依夾角；有值 ＝ 固定水平距，長度、夾角隨上端高度配合（夾角限 30°～80°）
    const dFix = inp.braceD > 0 ? inp.braceD : 0;
    const geo = (h) => (dFix ? { d: dFix, len: Math.hypot(h, dFix), a: Math.atan2(h, dFix) } : { d: h / Math.tan(ang0), len: h / Math.sin(ang0), a: ang0 });
    const angOk = (a) => a >= 30 * Math.PI / 180 - 1e-9 && a <= 80 * Math.PI / 180 + 1e-9;
    // 柱：撐四面或相鄰兩面，每面 1 支（面中央）或 2 支（靠兩側，可抗扭轉；auto：面寬 ≥ 1.0 m 或模板高 ≥ 6 m 取 2）
    // 牆：單側或雙側，每側依間距 braceSp 配置（距牆端 500 mm 起），斜撐上端以插銷直接接直立蜂巢鋼
    let n, braceX = null, faces = 0, per = 0, sides = 0, nSide = 0;
    if (m.isWall) {
      // 牆斜撐以插銷接直立蜂巢鋼：系統模單元每單元 2 排（單元兩端蜂巢鋼）；非單元模式自蜂巢鋼位置挑選
      braceX = L.units ? L.units.flatMap((u) => (u.bbX.length > 1 ? [u.bbX[0], u.bbX[u.bbX.length - 1]] : [u.bbX[0]])) : pickBraceX(L.priX, Math.max(600, inp.braceSp || 2400));
      sides = +inp.braceSides === 2 && !L.oneSide ? 2 : 1;
      nSide = braceX.length; n = nSide * sides;
    } else {
      faces = +inp.braceFaces === 2 ? 2 : 4;
      const pv = String(inp.bracePer || 'auto');
      per = pv === 'auto' ? (Math.max(inp.B, inp.D) >= 1 - 1e-9 || L.H >= 6000 ? 2 : 1) : (pv === '2' ? 2 : 1);
      n = faces * per;
    }
    const ratio = 0.5; // 斜撐上端高度 ≥ 模板高 50%（固定，同行動版 b1df087）
    const AD = M.BB_ADJUSTER, BBL = M.SUCOOT.BaseBeam.lengths, base = 100;
    const range = (ty) => (ty === 'bb' ? [BBL[0] + 2 * AD.min, 3 * BBL[BBL.length - 1] + 2 * AD.max] : [M.BRACES[0].min, M.BRACES[M.BRACES.length - 1].max]);
    const pre = Math.round(((inp.prepour || 0) - Math.min(inp.prepour || 0, Math.max(0, inp.prelap || 0))) * 1000); // 模板底距地面
    const zTarget = ratio * L.H;
    // 牆：上端取直立蜂巢鋼 Ø21 插銷孔（每 150 mm，避開加勁板／封板）
    const zs = m.isWall ? (L.pinZ && L.pinZ.length ? L.pinZ.filter((z) => z >= 300 && z <= L.H - 150) : Array.from({ length: Math.max(0, Math.floor((L.H - 150) / 100) - 2) }, (_, k) => (k + 3) * 100)) : L.priZ;
    const all = zs.map((z, i) => { const h = pre + z - base; return { i, z, h, ...geo(h) }; });
    const inR = (c, ty) => { const [lo, hi] = range(ty); return c.len >= lo && c.len <= hi && angOk(c.a); };
    all.forEach((c) => { c.adj = inR(c, 'adj'); c.bb = inR(c, 'bb'); });
    const pick = (ty) => {
      const cand = all.filter((c) => inR(c, ty));
      if (!cand.length) return null;
      const ok = cand.find((c) => c.z >= zTarget - 1);
      return { top: ok || cand[cand.length - 1], reach: !!ok };
    };
    let type = inp.braceType || 'auto', sel = null, manual = false;
    if (ov && ov.braceZ != null) {
      const top = all.reduce((a, c) => (!a || Math.abs(c.z - ov.braceZ) < Math.abs(a.z - ov.braceZ) ? c : a), null);
      if (type === 'auto') type = top.adj ? 'adj' : 'bb';
      sel = { top, reach: top.z >= zTarget - 1 };
      manual = true;
    } else if (type === 'auto') {
      sel = pick('adj'); type = sel && sel.reach ? 'adj' : 'bb'; if (type === 'bb') sel = pick('bb');
    } else sel = pick(type);
    const [minL, maxL] = range(type);
    const typeName = type === 'bb' ? '蜂巢鋼斜撐' : '可調斜撐桿';
    const out = { type, typeName, n, faces, per, sides, nSide, wall: m.isWall, x: braceX, dFix, ang: Math.round(ang0 * 180 / Math.PI), ratio, zTarget, cands: all, minL, maxL, manual, top: sel ? sel.top : null, reach: sel ? sel.reach : false };
    if (!sel) return out;
    const top = sel.top;
    Object.assign(out, { z: top.z, h: top.h, len: top.len, d: top.d, level: top.i, valid: inR(top, type), angRad: top.a, ang: Math.round(top.a * 180 / Math.PI) });
    const Fy = 247, Es = 2.1e6 * M.KGF; // 鋼管／調整器材料固定：Fy 2520 kgf/cm²（247 MPa）、E 2.1×10⁶ kgf/cm²（同行動版 b1df087）
    // 依上端位置與型式組成斜撐（蜂巢鋼 1～3 支＋調整器，或可調斜撐桿）
    const build = (c, ty) => {
      const b = { type: ty, z: c.z, h: c.h, len: c.len, d: c.d, level: c.i, angRad: c.a, ang: Math.round(c.a * 180 / Math.PI), valid: inR(c, ty) };
      if (ty === 'bb') {
        const mid = AD.min + AD.max, len = c.len;
        const combos = BBL.map((l) => [l]).concat(BBL.flatMap((x, k) => BBL.slice(k).map((y) => [y, x])),
          BBL.flatMap((x, k) => BBL.slice(k).flatMap((y, j2) => BBL.slice(k + j2).map((w) => [w, y, x]))));
        const sum = (q) => q.reduce((x, y) => x + y, 0);
        const fit = combos.filter((q) => { const r = len - sum(q); return r >= 2 * AD.min && r <= 2 * AD.max; });
        if (fit.length) {
          const best = fit.reduce((a2, q) => { const sa = sum(a2), sq = sum(q);
            return (q.length < a2.length || (q.length === a2.length && Math.abs(len - sq - mid) < Math.abs(len - sa - mid))) ? q : a2; });
          b.bbPieces = best; b.bbLen = sum(best); b.adjLen = (len - b.bbLen) / 2;
          b.cap = D.braceCapacity({ type: 'bb', L: len, bb: M.SUCOOT.BaseBeam, adj: AD, adjLen: b.adjLen, Fy, E: Es });
          b.label = `蜂巢鋼斜撐 ${best.map((l) => 'BB' + l).join('+')}＋調整器×2`;
        } else b.valid = false;
      } else {
        b.model = M.BRACES.find((x) => c.len >= x.min && c.len <= x.max) || null;
        if (b.model) { b.cap = D.braceCapacity({ type: 'adj', L: c.len, model: b.model, Fy, E: Es }); b.label = `可調斜撐桿 ${b.model.tube}`; } else b.valid = false;
      }
      if (!b.label) b.label = `${ty === 'bb' ? '蜂巢鋼斜撐' : '可調斜撐桿'}（超出適用長度）`;
      return b;
    };
    Object.assign(out, build(top, type));
    // 設計荷重（同行動版 eb8d2df）：斜撐僅調整垂直度、抵抗風力與施工側推力（混凝土側壓由螺桿承受）→ 側向力 q（kN/m，作用於模板頂）× 每支負擔寬度，
    // 對底座插銷取力矩：H = q·b·h頂 / h撐，軸力 P = H / cosθ；另可輸入指定設計軸力 P0（取代）。容許軸力依 AISC-ASD89 計算
    const P0 = Math.max(0, +inp.braceP0 || 0), qv = +inp.braceQ, qH = inp.braceQ !== '' && inp.braceQ != null && Number.isFinite(qv) ? Math.max(0, qv) : 1.5;
    const bTrib = m.isWall ? (inp.B * 1000) / Math.max(1, nSide) : (Math.max(inp.B, inp.D) * 1000) / Math.max(1, per);
    const hTop = pre + L.H - base;
    const chk1 = (b) => {
      const H = qH * bTrib / 1000 * hTop / Math.max(1, b.h), PL = H / Math.cos(b.angRad);
      const P = P0 > 0 ? P0 : PL;
      return { P, P0, PL, H, qH, bTrib, hTop, hB: b.h, E: Es, Fy, Pa: b.cap ? b.cap.Pa : 0, ratio: b.cap && b.cap.Pa > 0 ? P / b.cap.Pa : Infinity };
    };
    out.check = chk1(out);
    out.perRow = 1;
    // 自動型式：可調斜撐桿檢核不過（> 100%）改用蜂巢鋼斜撐
    if ((inp.braceType || 'auto') === 'auto' && !manual && out.type === 'adj' && out.check.ratio > 1) {
      const sb = pick('bb');
      if (sb && sb.reach) {
        const r0 = out.check.ratio;
        Object.keys(out).forEach((k) => { if (['model', 'bbPieces', 'bbLen', 'adjLen', 'cap', 'label'].includes(k)) delete out[k]; });
        Object.assign(out, build(sb.top, 'bb'), { type: 'bb', typeName: '蜂巢鋼斜撐', top: sb.top, reach: true, swapFrom: r0 });
        const [l2, h2] = range('bb'); out.minL = l2; out.maxL = h2;
        out.check = chk1(out);
      }
    }
    // 牆：每排可選 2 支（下支上端約上支高度一半），兩支各以全部側向力檢核（保守）；下支可調斜撐桿 OK 即用，否則蜂巢鋼斜撐
    const rowSel = String(inp.braceRowN || '1');
    if (m.isWall && rowSel === '2') {
      const zs2 = all.filter((c) => c.z <= out.z - 1500);
      const tgt = out.z / 2;
      const near = (ty) => zs2.filter((c) => inR(c, ty)).sort((p1, p2) => Math.abs(p1.z - tgt) - Math.abs(p2.z - tgt))[0];
      const opts = ['adj', 'bb'].filter((ty) => near(ty)).map((ty) => { const b = build(near(ty), ty); b.check = chk1(b); return b; });
      const lo = opts.find((b) => b.cap && b.check.ratio <= 1) || opts[opts.length - 1];
      if (lo) { out.lower = lo; out.perRow = 2; } else out.lowerMissing = true;
    }
    return out;
  }

  /**
   * 施工平台（同行動版）：牆預設直立蜂巢鋼上端 1 層（托架以六角插銷 ×1 鎖蜂巢鋼小孔，每支蜂巢鋼 1 支 × 側數），
   * 柱預設不設（托架接水平蜂巢鋼，90° 斜撐座＋插銷 ×2，每層 4 面 × 2 支，避開斜撐座所在層）
   */
  /** 施工平台層數設定（同行動版 815d343）：nLv、層距上下限 */
  function platCfg(m) {
    const inp = m.inp, lvSel = String(inp.platLv ?? 'auto');
    const nLv = !m.isWall ? 0 : lvSel === 'auto' ? 1 : parseInt(lvSel, 10) || 0; // 柱模不提供施工平台（同行動版 36ba5d0）
    const gMin = Math.max(1000, +inp.platGapMin || 1800), gMax = Math.max(gMin, +inp.platGapMax || 2400);
    return { lvSel, nLv, gMin, gMax };
  }
  /** 施工平台高度搜尋（可傳入暫定斜撐，判斷斜撐是否擋到平台；同行動版 platLevels） */
  function platLevels(m, brace) {
    const L = m.L, PF = M.PLATFORM, { nLv, gMin, gMax } = platCfg(m);
    const bz = brace && brace.z != null ? [brace.z, brace.lower ? brace.lower.z : -1e9] : [];
    const busy = [...(L.pipeZ || []), ...(L.pipeAlt || []), ...bz];
    const cand = m.isWall
      ? (L.pinZ || []).filter((z) => z >= 600 && L.tieZ.every((t) => Math.abs(t - z) >= 150) && busy.every((b) => Math.abs(b - z) >= 100))
      : (() => { const a = L.priZ.filter((z) => z >= 600); const b = a.filter((z) => !bz.includes(z)); return b.length ? b : a; })();
    // 平台與斜撐同一排蜂巢鋼：斜撐在托架範圍（距模板 0～臂長＋50）內的高度，不可落在平台占用高度（托架下 300～立桿頂 1500）（同行動版）
    const deck = (z) => (m.isWall ? z : z + m.primary.width / 2);
    const braces = brace && brace.z != null ? [brace, ...(brace.lower ? [brace.lower] : [])] : [];
    const clash = (z) => braces.some((b) => { const hi = b.z, lo = b.z - (PF.arm + 50) * (b.h / b.d), zd = deck(z); return hi >= zd - 300 && lo <= zd + PF.post.len; });
    const okZ = cand.filter((z) => !clash(z)).sort((a, b) => b - a);
    const top = cand.length ? Math.max(...cand) : 0;
    // 最上層：頂部可行位置，最多下移 900；層距 1.8～2.1 m，找不到時放寬至 2.4 m
    const next = (last, lo, hi) => okZ.filter((z) => z >= 600 && last - z >= lo && last - z <= hi);
    let zs = [], relax = false;
    const warn = [];
    const dfs = (list) => {
      if (list.length > zs.length) zs = list.slice();
      if (list.length >= nLv) return true;
      const last = list[list.length - 1];
      return (relax ? next(last, gMin, gMax) : next(last, gMin, Math.min(gMax, Math.max(gMin, 2100)))).some((z) => dfs([...list, z]));
    };
    const tops = okZ.filter((z) => z >= top - 900);
    let done = tops.some((z) => dfs([z]));
    if (!done && nLv > 1) { const strict = zs; zs = []; relax = true; done = tops.some((z) => dfs([z])); if (!done && strict.length >= zs.length) zs = strict; }
    if (!done && !zs.length && okZ.length) { dfs([okZ[0]]); warn.push(`頂部 0.9 m 內無可設平台之高度（避開螺桿、緊結、斜撐），改設於距底 ${Math.round(zs[0])}`); }
    if (!okZ.length) warn.push('找不到可設置施工平台之高度（與斜撐、螺桿或緊結衝突）');
    else if (zs.length < nLv) warn.push(`只能設 ${zs.length} 層：層距須 ${(gMin / 1000).toFixed(1)}～${(gMax / 1000).toFixed(1)} m，最上層距頂 ≤ 0.9 m，且平台不可與斜撐、螺桿、緊結衝突${m.isWall ? '' : `（柱：平台只能設於主墊條層，距底 ${L.priZ.map(Math.round).join('、')}）`}；可放寬層距上限，或降低斜撐高度`);
    return { zs, warn, okZ };
  }
  function platOf(m) {
    const inp = m.inp, L = m.L, PF = M.PLATFORM, brace = m.brace && m.brace.top ? m.brace : null;
    const { nLv } = platCfg(m);
    if (nLv <= 0) return null;
    const { zs, warn } = platLevels(m, brace);
    const gaps = zs.slice(1).map((z, k) => zs[k] - z);
    const sides = m.isWall && !L.oneSide ? (+inp.platSides === 2 ? 2 : 1) : 1;
    const faces = 0, perLv = L.priX.length * sides; // 施工平台只提供牆模
    // 每段（牆：每單元每側；柱：每面）：立桿 = 托架數（每支托架 1 支，至少 2 支）、扶手 ×2、萬向活扣 = 立桿 × 扶手數、踏板 ×3
    const uList = L.units || [{ w: Math.round(L.Bf || inp.B * 1000), n: L.priX.length }];
    // 系統模：扶手、踏板以單元配置（每單元每側；柱每面），依單元寬選制式長度（同行動版）
    const segLens = uList.flatMap((u) => Array(sides).fill(u.w));
    const segPosts = uList.flatMap((u) => Array(sides).fill(Math.max(PF.post.n, u.n || 0)));
    const postsLv = segPosts.reduce((a, b) => a + b, 0);
    const pMin = Math.min(...segPosts), pMax = Math.max(...segPosts), postTx = pMin === pMax ? `${pMin}` : `${pMin}～${pMax}`;
    const trib = Math.max(...segLens.map((l, i) => l / Math.max(1, (uList[Math.floor(i / sides)] || {}).n || 1)));
    return { trib, z: zs, gaps, warn, sides, faces, perLv, n: perLv * zs.length, wall: m.isWall, arm: PF.arm, x: m.isWall ? L.priX : null, nLv, segLens, segs: segLens.length * zs.length, posts: postsLv * zs.length, postTx, swivelTx: pMin === pMax ? `${pMin * PF.rail.n}` : `${postTx}×${PF.rail.n}` };
  }

  /** 配置規則：夾板接縫、上頂樑搭接、最底層位置、主墊條重疊 */
  function ruleChecks(m) {
    const L = m.L, H = L.H, out = [];
    if (L.wall) out.push(...wallRules(m));
    else {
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
    // 柱內繫：螺桿須避開上頂樑（距上頂樑中心 ≥ 60 mm）
    if (L.tieMode === 'inside') {
      [[L.faces[0], L.tieX], [L.faces[1], L.tieY]].forEach(([f, ts]) => {
        const bad = ts.filter((x) => f.secX.some((sx) => Math.abs(sx - (x + m.t)) < 60));
        out.push({ key: `tieclash-${f.key}`, group: '繫桿', label: `穿柱螺桿避開上頂樑（${f.label}）`, status: bad.length ? 'ng' : 'ok',
          detail: bad.length ? `螺桿 ${bad.map(Math.round).join('、')} mm 與上頂樑距離 < 60 mm` : `螺桿位置 ${ts.map(Math.round).join('、')} mm（距柱角）` });
      });
    }
    // 4. 最底層主墊條距模板底（柱）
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
    }
    if (m.plat) m.plat.warn.forEach((w, k) => out.push({ key: `plat${k}`, group: '施工平台', book: false, label: '施工平台', status: 'warn', detail: w }));
    // 盤帽型號：指定型號無此規格時改用另一型號
    if (m.tieOpt && m.tieOpt.swapped) out.push({ key: 'nutswap', group: '繫桿', label: '盤帽型號', status: 'warn', detail: `${m.inp.nutType} 無 ${m.tieOpt.thread} Ø${m.tieOpt.dia} 規格，改用 ${m.tieOpt.plate.code}（安全荷重 ${m.tieOpt.plate.safe.toLocaleString()} kgf）` });
    // 柱角斜撐（僅 App 檢核，不列入計算書：book = false）
    if (m.brace) {
      const b = m.brace;
      if (!b.top) out.push({ key: 'brace', group: '斜撐', book: false, label: `${b.typeName}長度`, status: 'warn', detail: `無斜撐長度在 ${(b.minL / 1000).toFixed(2)}～${(b.maxL / 1000).toFixed(2)} m 之主墊條層，請調整夾角或水平距${b.dFix ? '（指定水平距時夾角限 30°～80°）' : ''}` });
      else {
        out.push({ key: 'brace', group: '斜撐', book: false, label: `${b.typeName}長度`, status: b.valid ? 'ok' : 'ng',
          detail: `${b.wall ? `${b.sides === 2 ? '雙側' : '單側'}，${L.units ? '每單元 2 排（單元兩端蜂巢鋼）' : `每側 ${b.nSide} 處`}，每排 ${b.perRow} 支，共 ${b.n * b.perRow} 支；${b.perRow === 2 ? '上支' : ''}上端以插銷接直立蜂巢鋼 Ø21 孔，距底 ${Math.round(b.z)}` : `${b.faces === 4 ? '四面' : '相鄰兩面'}每面 ${b.per} 支共 ${b.n} 支，上端第 ${b.level + 1} 層主墊條（距底 ${Math.round(b.z)}）`}，水平距 ${Math.round(b.d)} mm${b.dFix ? '（指定）' : ''}、夾角 ${b.ang}°，長 ${(b.len / 1000).toFixed(2)} m → ${b.valid ? b.label : `超出適用範圍 ${(b.minL / 1000).toFixed(2)}～${(b.maxL / 1000).toFixed(2)} m（夾角 30°～80°）`}${b.type === 'bb' && b.adjLen ? `；調整器各伸長約 ${Math.round(b.adjLen)} mm` : ''}` });
        if (b.swapFrom) out.push({ key: 'braceSwap', group: '斜撐', book: false, label: '斜撐型式（自動）', status: 'ok', detail: `可調斜撐桿檢核 ${Math.round(b.swapFrom * 100)}% 不過，改用蜂巢鋼斜撐` });
        if (b.lower) out.push({ key: 'braceLower', group: '斜撐', book: false, label: '每排第 2 支（下支）', status: b.lower.valid ? 'ok' : 'ng',
          detail: `下支上端距底 ${Math.round(b.lower.z)}，長 ${(b.lower.len / 1000).toFixed(2)} m、夾角 ${b.lower.ang}° → ${b.lower.label}；兩支各以全部側向力檢核` });
        if (b.lowerMissing) out.push({ key: 'braceLower', group: '斜撐', book: false, label: '每排第 2 支（下支）', status: 'ng', detail: '找不到適用之下支斜撐高度' });
        out.push({ key: 'braceHt', group: '斜撐', book: false, label: '斜撐上端高度', status: b.reach ? 'ok' : 'warn',
          detail: `接於模板高 ${Math.round(b.z / L.H * 100)}%（目標 ≥ ${Math.round(b.ratio * 100)}%，距底 ${Math.round(b.zTarget)}）${b.reach ? '' : b.type === 'adj' ? '，可調斜撐桿撐不到，建議改用蜂巢鋼斜撐' : '，請調整夾角／水平距'}` });
        if (!b.wall && b.faces === 2) out.push({ key: 'braceFaces', group: '斜撐', book: false, label: '斜撐配置（相鄰兩面）', status: 'warn', detail: '只撐相鄰兩面時，每方向僅一支斜撐，風向相反時斜撐受拉：須用可受拉之斜撐（插銷／螺栓接合），底座膨脹螺絲須檢核拉拔' });
        if (!b.wall && b.per === 1 && (Math.max(m.inp.B, m.inp.D) >= 1 || L.H >= 6000)) out.push({ key: 'bracePer', group: '斜撐', book: false, label: '斜撐每面支數', status: 'warn', detail: '每面 1 支（面中央）時斜撐通過柱心，無法抵抗扭轉；面寬 ≥ 1.0 m 或模板高 ≥ 6 m 建議每面 2 支' });
        if (b.wall && b.sides === 1 && L.H >= 6000) out.push({ key: 'braceSides', group: '斜撐', book: false, label: '牆斜撐單側', status: 'warn', detail: L.oneSide ? '單面牆模只能撐模板側，牆高 ≥ 6 m 時斜撐須可受拉且底座須檢核拉拔' : '牆高 ≥ 6 m 只撐單側，斜撐須可受拉且底座須檢核拉拔；建議改雙側' });
        if (b.ang > 75) out.push({ key: 'braceAng', group: '斜撐', book: false, label: '斜撐夾角', status: 'warn', detail: `夾角 ${b.ang}° 偏陡，斜撐水平分力小、軸力放大，且底座承受較大上拔／下壓，建議水平距 ≥ 上端高度 × 0.27（約 ${Math.ceil(b.h * 0.27 / 50) * 50} mm）` });
      }
    }
    return out;
  }

  /** 牆模配置規則：上頂樑列與水平接縫、搭接段 2 支直立蜂巢鋼、螺桿避開上頂樑、最下支螺桿位置、蜂巢鋼重疊 */
  function wallRules(m) {
    const L = m.L, H = L.H, B = L.B, f = L.faces[0], w = m.primary.width, out = [];
    const miss = f.grid.jointZ.filter((j) => !L.secZ.some((z) => Math.abs(z - j) <= 30));
    out.push({ key: 'joint-W', group: '夾板接縫', label: '夾板水平接縫上頂樑', status: miss.length ? 'ng' : 'ok',
      detail: f.grid.jointZ.length ? (miss.length ? `水平接縫 ${miss.map(Math.round).join('、')} mm 處無上頂樑` : `水平接縫 ${f.grid.jointZ.map(Math.round).join('、')} mm 皆有上頂樑`) : '無水平接縫' });
    const close = L.secZ.filter((z, i) => i && z - L.secZ[i - 1] < 60);
    if (close.length) out.push({ key: 'secclose-W', group: '上頂樑', label: '上頂樑列距過近', status: 'ng', detail: `距底 ${close.map(Math.round).join('、')} mm 與相鄰列距 < 60 mm` });
    const outZ = L.secZ.filter((z) => z < 25 - 1 || z > H - 25 + 1);
    if (outZ.length) out.push({ key: 'secout-W', group: '上頂樑', label: '上頂樑超出面板', status: 'ng', detail: `距底 ${outZ.map(Math.round).join('、')} mm` });
    if (L.units) {
      // 系統模單元
      out.push({ key: 'units', group: '牆模單元', label: '單元排列', status: L.unitGap > 0 ? 'warn' : 'ok',
        detail: `每面 ${L.unitList.map((w) => (w / 1000).toFixed(2)).join(' + ')} = ${(L.Bf / 1000).toFixed(2)} m${L.unitGap > 0 ? `，不足牆長 ${Math.round(L.unitGap)} mm，請增加單元` : L.unitGap < 0 ? `，超出牆長 ${Math.round(-L.unitGap)} mm（牆端封頭板置於模板內）` : ''}` });
      const ui = m.unitInfo;
      if (ui && ui.badU.length) out.push({ key: 'unitbad', group: '牆模單元', label: '單元組合輸入', status: 'warn', detail: `「${ui.badU.join('、')}」非制式單元寬（1.22／2.44／3.05／3.66 m），已略過` });
      L.units.filter((u, i, a) => u.note && a.findIndex((v) => v.w === u.w) === i).forEach((u) => out.push({ key: `unitnote-${u.w}`, group: '牆模單元', label: `${(u.w / 1000).toFixed(2)} m 單元`, status: 'warn', detail: u.note }));
      (L.unitWarn || []).forEach((w, k) => out.push({ key: `unitwarn-${k}`, group: '牆模單元', label: '單元配件長度', status: 'warn', detail: w }));
      if (L.joints && L.joints.length) out.push({ key: 'jointRod', group: '牆模單元', label: '單元續接螺桿', status: L.linkZ.length >= (L.linkN || 2) ? 'ok' : 'warn',
        detail: `相鄰單元交界 ${L.joints.length} 處，每處 ${L.linkZ.length} 支（需 ${L.linkN || 2}），距底 ${L.linkZ.map(Math.round).join('、') || '—'}${L.linkZ.length < (L.linkN || 2) ? '；可用大孔不足（須避開螺桿、緊結鋼管 100 mm 及加勁板、封板）' : ''}` });
      const pc = (L.pipeZ || []).filter((pz) => L.tieZ.some((t) => Math.abs(t - pz) < 150));
      out.push({ key: 'pipeclash', group: '牆模單元', label: '緊結鋼管避開螺桿', status: pc.length ? 'warn' : 'ok',
        detail: pc.length ? `鋼管層距底 ${pc.map(Math.round).join('、')} mm 距螺桿 < 150 mm（盤帽干涉，請調整螺桿高度）` : `鋼管 ${L.pipeZ.length} 層（距底 ${L.pipeZ.map(Math.round).join('、')}），距螺桿皆 ≥ 150 mm` });
    } else if (m.secondary.lengths) {
      const s = L.sec, cover = s.starts[0] <= 0.5 && s.total >= B - 0.5;
      out.push({ key: 'seccover', group: '上頂樑搭接', label: '上頂樑全長覆蓋', status: cover ? 'ok' : 'ng', detail: `分段 ${s.pieces.map((p) => 'TB' + p).join('+')}，覆蓋 ${Math.round(s.starts[0])}～${Math.round(s.total)} mm（牆長 0～${B}）` });
      if (s.total - B > 300) out.push({ key: 'secover', group: '上頂樑搭接', label: '上頂樑伸出牆端', status: 'warn', detail: `伸出 ${Math.round(s.total - B)} mm（> 300 mm）` });
      s.laps.forEach((lp, i) => {
        if (lp.len <= 0) { out.push({ key: `lap${i}`, group: '上頂樑搭接', label: `搭接段 ${i + 1}`, status: 'ng', detail: lp.len === 0 ? '左右兩支對接（上頂樑不可對接，須並排搭接）' : `左右兩支未相接（間隙 ${Math.round(-lp.len)} mm）` }); return; }
        const inside = L.priX.filter((x) => x - w / 2 >= lp.z0 - 0.5 && x + w / 2 <= lp.z1 + 0.5);
        out.push({ key: `lap${i}`, group: '上頂樑搭接', label: `搭接段 ${i + 1}（距牆端 ${Math.round(lp.z0)}～${Math.round(lp.z1)}，長 ${Math.round(lp.len)}）`, status: inside.length >= 2 ? 'ok' : 'ng', count: inside.length,
          detail: `段內整寬壓住之直立蜂巢鋼 ${inside.length} 支${inside.length ? `（${inside.map(Math.round).join('、')}）` : ''}，需 ≥ 2 支` });
      });
    }
    if (m.emb) {
      const e = m.emb;
      out.push({ key: 'tieEmb', group: '繫桿', book: false, label: '螺桿伸入牆內長度（單面）', status: e.emb < 150 || e.emb > e.D - 50 ? 'warn' : 'ok',
        detail: e.emb < 150 ? `螺桿 L${L.tieLen} 太短：模板外側至混凝土面約 ${Math.round(e.stack)}，伸入牆內僅 ${Math.round(e.emb)} mm（需 ≥ 150），無法焊牆內鋼筋`
          : e.emb > e.D - 50 ? `螺桿 L${L.tieLen} 太長：伸入牆內 ${Math.round(e.emb)} mm，超過牆厚 ${Math.round(e.D)} − 保護層 50，建議 ≤ ${e.max} mm`
          : `螺桿 L${L.tieLen}${m.base.tieLenManual ? '' : '（自動）'}，伸入牆內約 ${Math.round(e.emb)} mm（150 ～ ${Math.round(e.D - 50)}），內端焊牆內鋼筋` });
    }
    const bad = L.tieZ.filter((z) => L.secZ.some((sz) => Math.abs(sz - z) < 60));
    out.push({ key: 'tieclash-W', group: '繫桿', label: '螺桿避開上頂樑列', status: bad.length ? 'ng' : 'ok', detail: bad.length ? `螺桿距底 ${bad.map(Math.round).join('、')} mm 與上頂樑列距離 < 60 mm` : `螺桿距底 ${L.tieZ.map(Math.round).join('、')} mm` });
    // 螺桿中心距板中心 ≥ 板厚/2 + 螺桿半徑 + 10 mm（加勁板厚 6 mm；封板 10 mm）
    const rr = L.tieClear || ((m.tieOpt ? m.tieOpt.dia : 17) / 2 + 10), obst = L.priObst || [];
    const hitO = L.tieZ.filter((z) => obst.some((o) => Math.abs(o.z - z) < o.t / 2 + rr));
    out.push({ key: 'tieobst', group: '繫桿', label: '螺桿避開蜂巢鋼加勁板／封板', status: hitO.length ? 'ng' : 'ok',
      detail: (hitO.length ? `螺桿距底 ${hitO.map(Math.round).join('、')} mm 與加勁板或續接封板淨距不足（50 mm 縫非連續）` : `中心距皆 ≥ 板厚/2 + ${rr.toFixed(1)} mm`) + `；加勁板／封板距底 ${obst.map((o) => Math.round(o.z)).sort((a, b) => a - b).join('、')}（${M.BASEBEAM_SLOT.stiffNote}）` });
    const b0 = L.tieZ[0], bMin = m.inp.botMin || 0, bMax = m.inp.botMax || Infinity;
    out.push({ key: 'bottom', group: '繫桿', label: '最下支螺桿距模板底', status: b0 >= bMin && b0 <= bMax ? 'ok' : 'warn', detail: `${Math.round(b0)} mm（建議 ${bMin}～${bMax} mm）` });
    const tz = L.tieZ.filter((z) => z < 60 || z > H - 60);
    if (tz.length) out.push({ key: 'tieout', group: '繫桿', label: '螺桿超出模板', status: 'ng', detail: `距底 ${tz.map(Math.round).join('、')} mm` });
    const ov = L.priX.filter((x, i) => i && x - L.priX[i - 1] < w);
    const Bf = L.Bf || B, ox = L.priX.filter((x) => x < w / 2 || x > Bf - w / 2); // 單元模式以模板總長判斷
    out.push({ key: 'overlap', group: '主墊條', label: '直立蜂巢鋼間距／範圍', status: ov.length || ox.length ? 'ng' : 'ok',
      detail: ov.length ? `距牆端 ${ov.map(Math.round).join('、')} mm 與左側蜂巢鋼重疊` : ox.length ? `距牆端 ${ox.map(Math.round).join('、')} mm 超出牆端` : `每面 ${L.priX.length} 支，無重疊` });
    return out;
  }

  /** 牆：各支螺桿（沿直立蜂巢鋼）之負擔高度、局部側壓與拉力（負擔寬度 = 蜂巢鋼最大負擔寬） */
  function wallTieInfo(m) {
    const L = m.L, Z = L.tieZ;
    // 支點反力（同行動版 aad3a4d）：直立蜂巢鋼連續梁依實際螺桿位置分析，與負擔高度法取大者
    const R = Z.length >= 2 ? D.beamAnalyze(Z, (z) => m.pz(z) / 1000, 0, L.H).R.map(Math.abs) : null;
    return Z.map((z, i) => {
      const lo = i === 0 ? 0 : (z + Z[i - 1]) / 2, pk = m.pz(lo);
      const tie = Math.max(pk / 1000 * L.tieTrib[i], R ? R[i] : 0) * L.tribMax / 1000;
      const tr = m.tieCap > 0 ? tie / m.tieCap : 0;
      return { i, z, p: pk, trib: L.tieTrib[i], below: i ? z - Z[i - 1] : z, above: i < Z.length - 1 ? Z[i + 1] - z : L.H - z, tie, tieRatio: tr, ratio: tr, status: statusOf(tr, m.warn) };
    });
  }
  /** 牆：各支直立蜂巢鋼之負擔寬度與使用率（跨距 = 控制螺桿間距） */
  function wallPriInfo(m) {
    const L = m.L, cp = m.cases.primary;
    return L.priX.map((x, i) => {
      const chk = D.checkBeam(cp.q / 1000 * L.trib[i], cp.L, m.primary, m.coefPri, m.deflSteel);
      return { i, x, trib: L.trib[i], left: i ? x - L.priX[i - 1] : x, right: i < L.priX.length - 1 ? L.priX[i + 1] - x : L.B - x, chk, ratio: chk.ratio, status: statusOf(chk.ratio, m.warn) };
    });
  }

  /** 各層主墊條之負擔寬度與使用率 */
  function levelInfo(m) {
    const L = m.L;
    const Z = L.priZ;
    return Z.map((z, i) => {
      const lo = i === 0 ? 0 : (z + Z[i - 1]) / 2;
      const pk = m.pz(lo);
      const w = pk / 1000 * L.trib[i];
      const chk = D.checkBeam(w, L.s3act, m.primary, m.coefPri, m.deflSteel);
      const tie = (m.tieShare * pk / 1000 * L.trib[i] * m.tieW) / 1000;
      const tr = m.tieCap > 0 ? tie / m.tieCap : 0;
      const ratio = Math.max(chk.ratio, tr);
      return { i, z, p: pk, trib: L.trib[i], below: i ? z - L.priZ[i - 1] : z, above: i < L.priZ.length - 1 ? L.priZ[i + 1] - z : L.H - z, chk, tie, tieRatio: tr, ratio, status: statusOf(ratio, m.warn) };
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
    // 牆模直立蜂巢鋼懸空搭設（同行動版 1357728）：底端與地面間以楔木（預設）或蜂巢鋼下調整座墊高
    if (L.wall && L.bbFoot && L.bbFoot !== 'ground' && L.footGap > 0) {
      const nBB = L.priX.length * (L.oneSide ? 1 : 2);
      if (L.bbFoot === 'jack') items.push({ key: 'bbJack', name: '蜂巢鋼下調整座', spec: `墊高約 ${L.footGap} mm（規格依公司型錄）`, qty: nBB, unit: '個', note: `每支直立蜂巢鋼底端 1 個（${L.priX.length} 支 × ${L.oneSide ? 1 : 2} 面），調整模板高程` });
      else items.push({ key: 'bbWedge', name: '楔木', spec: `墊高約 ${L.footGap} mm`, qty: 'by site', unit: '', note: `現場自備；每支直立蜂巢鋼底端 1 處（${nBB} 處），對楔調整模板高程` });
    }
    if (L.splices > 0) items.push({ key: 'bolt', name: '蜂巢鋼螺栓組（主墊條續接）', spec: M.BASEBEAM_SPLICE.spec, qty: L.splices * M.BASEBEAM_SPLICE.bolts, unit: '組', note: `續接處 ${L.splices} 處 × ${M.BASEBEAM_SPLICE.bolts} 組` });
    if (L.sec.laps.length && L.faces.some((f) => (L.wall ? f.grid.jointZ : f.grid.jointX).length)) {
      items.push({ key: 'timber', name: '角木補強', spec: '夾板接縫處', qty: 'by site', unit: '', note: '上頂樑錯開段之夾板接縫補強，現場自備（不計數量）' });
    }
    if (L.units) {
      const WP = M.WALL_UNIT_PARTS, Q = L.quantities;
      const lvTxt = `鋼管 ${L.pipeZ.length} 層，距底 ${L.pipeZ.map(Math.round).join('、')}`;
      Object.entries(Q.channel).forEach(([l, n]) => items.push({ key: 'chan', name: WP.channel.name, spec: `${WP.channel.spec} L${l}`, qty: n, unit: '支', note: `鎖於直立蜂巢鋼${L.chanBottom ? '頂端及底端' : '頂端'}封板，固定蜂巢鋼間距（吊模、移模時防位移）${+l === WP.channel.std / 2 ? `；由 L${WP.channel.std} 裁半` : ''}${L.units.some((u) => u.chans && u.chans.length > 1) ? '；多支時串接，共用之蜂巢鋼封板上下兩列錯開鎖固' : ''}` }));
      items.push({ key: 'chanBolt', name: '蜂巢鋼螺栓組（槽鋼固定）', spec: WP.channel.bolt, qty: Q.chanBolts, unit: '組', note: `每支槽鋼每處（每支蜂巢鋼）${WP.channel.boltsPer} 組；串接共用之蜂巢鋼、或槽鋼內移避免伸出單元邊時，每處 1 組（封板 4 孔錯開）` });
      items.push({ key: 'clamp', name: WP.clamp.name, spec: WP.clamp.spec, qty: Q.clamps, unit: '個', note: `每層每支蜂巢鋼 1 個（鋼管串接共用之蜂巢鋼 2 個，錯開相鄰小孔），${lvTxt}（配合蜂巢鋼小孔，避開螺桿）` });
      items.push({ key: 'clampPin', name: WP.pin.name, spec: WP.pin.spec, qty: Q.pins, unit: '組', note: `每個緊結 ${WP.clamp.pins} 組` });
      Object.entries(Q.pipe).forEach(([l, n]) => items.push({ key: 'pipe', name: `${WP.pipe.name}（水平）`, spec: `${WP.pipe.spec} L${l}`, qty: n, unit: '支', note: `鎖於蜂巢鋼緊結，固定蜂巢鋼間距；每層依單元串接${+l === M.WALL_UNIT_PARTS.pipe.std / 2 ? `；由 L${M.WALL_UNIT_PARTS.pipe.std} 裁半` : ''}` }));
      if (Q.diagTotal) {
        Object.entries(Q.diag).forEach(([l, n]) => items.push({ key: 'pipeDiag', name: WP.diag.name, spec: `${WP.diag.spec} L${l}`, qty: n, unit: '支', note: '相鄰兩層水平鋼管間各 1 支，以萬向活扣鎖於水平鋼管' }));
        items.push({ key: 'swivel', name: WP.swivel.name, spec: WP.swivel.spec, qty: Q.swivel, unit: '個', note: '每支斜拉鋼管 2 個' });
      }
      if (L.unitGap > 0) items.push({ key: 'filler', name: '補板（牆長差額）', spec: `寬約 ${Math.round(L.unitGap)} mm`, qty: 'by site', unit: '', note: '夾板＋角木，現場自備' });
    }
    const b = m.brace;
    if (b && b.top && b.valid) {
      const P = M.BRACE_PARTS, n = b.n, topPins = b.wall ? 1 : P.topPins;
      const list = b.lower && b.lower.valid ? [[b, '上支'], [b.lower, '下支']] : [[b, '']];
      // 同型號合併數量
      const add = (key, row) => { const ex = items.find((x) => x.key === key); if (ex) { ex.qty += row.qty; ex.note += `；${row.note}`; } else items.push({ key, ...row }); };
      list.forEach(([bb, tg]) => {
        const where = b.wall ? `上端距底 ${Math.round(bb.z)} 直接接直立蜂巢鋼` : `上端接第 ${bb.level + 1} 層主墊條`;
        const pre = tg ? `${tg}：` : '';
        if (bb.type === 'bb') {
          const AD = M.BB_ADJUSTER, cnt = {};
          bb.bbPieces.forEach((l) => { cnt[l] = (cnt[l] || 0) + 1; });
          Object.entries(cnt).forEach(([l, k]) => add(`braceBB-${l}`, { name: '蜂巢鋼斜撐（蜂巢鋼）', spec: `BB${l}`, qty: n * k, unit: '支', note: `${pre}每支斜撐 ${bb.bbPieces.map((x) => 'BB' + x).join('+')}，長約 ${(bb.len / 1000).toFixed(2)} m、夾角 ${bb.ang}°，${where}` }));
          add('braceAdj', { name: AD.name, spec: `Ø${AD.dia}，可調 ${AD.min}～${AD.max} mm`, qty: n * 2, unit: '支', note: `${pre}每支斜撐兩端各 1` });
          const sp = bb.bbPieces.length - 1;
          add('braceBolt', { name: '蜂巢鋼螺栓組（斜撐調整器／續接）', spec: AD.boltSpec, qty: n * (2 + sp) * AD.bolts, unit: '組', note: `${pre}每端 ${AD.bolts} 組${sp ? `＋續接 ${sp} 處 × 4 組` : ''}` });
        } else {
          add(`brace-${bb.model.tube}`, { name: '可調斜撐桿', spec: `${bb.model.tube}，適用 ${bb.model.min / 1000}～${bb.model.max / 1000} m`, qty: n, unit: '支', note: `${pre}長約 ${(bb.len / 1000).toFixed(2)} m、夾角 ${bb.ang}°，${where}` });
        }
      });
      const nAll = n * list.length;
      if (!b.wall) items.push({ key: 'braceSeat', name: P.topSeat, spec: '扁方管 80×40×Ø21 + 二片鐵中間距 50 mm×Ø21 孔', qty: nAll, unit: '組', note: '斜撐上端' });
      items.push({ key: 'braceBase', name: '斜撐底座', spec: '200×161×10t 熱浸鍍鋅', qty: nAll, unit: '組', note: '斜撐下端，膨脹螺絲（Ø18 孔）by site' });
      items.push({ key: 'bracePin', name: P.pin, spec: '六角插銷', qty: nAll * (topPins + P.basePins), unit: '組', note: `上端 ${topPins}＋下端 ${P.basePins}／支${b.wall ? '（牆模免 90° 斜撐座，上端直接插銷接蜂巢鋼）' : ''}` });
    }
    const pl = m.plat;
    if (pl && pl.n) {
      const PF = M.PLATFORM, nz = pl.z.length, lvTx = `${nz} 層（距底 ${pl.z.map(Math.round).join('、')}）`;
      items.push({ key: 'plat', name: PF.name, spec: PF.spec, qty: pl.n, unit: '支', note: `${lvTx} × 每層 ${pl.perLv} 支${pl.wall ? '，鎖直立蜂巢鋼小孔' : '，接水平蜂巢鋼'}` });
      items.push({ key: 'platPin', name: `${M.BRACE_PARTS.pin}（施工平台）`, spec: '六角插銷', qty: pl.n * PF.pins, unit: '組', note: `每支平台 ${PF.pins} 組（托架–蜂巢鋼）` });
      const segTx = pl.wall ? '每單元每側每層' : '每面每層';
      items.push({ key: 'platPost', name: '鋼管（施工平台立桿）', spec: `${PF.post.spec} L${PF.post.len}`, qty: pl.posts, unit: '支', note: `${segTx} ${pl.postTx} 支（每支托架 1 支）` });
      const railC = {}, plankC = {}, sideTx = pl.wall ? '每單元每側每層' : '每面每層';
      pl.segLens.forEach((len) => {
        Object.entries(M.stdCombo(len, PF.rail.lens)).forEach(([l, k]) => { if (k) railC[l] = (railC[l] || 0) + k * nz; });
        Object.entries(M.stdCombo(len, PF.plank.lens)).forEach(([l, k]) => { if (k) plankC[l] = (plankC[l] || 0) + k * nz; });
      });
      const ws = [...new Set(pl.segLens.map(Math.round))];
      const lenTx = pl.wall ? `依單元寬 ${ws.join('／')} 配制式長度` : `長 ${ws[0]}（手動）以制式長度配置`;
      Object.entries(railC).forEach(([l, k]) => items.push({ key: `platRail-${l}`, name: '鋼管（施工平台扶手）', spec: `${PF.rail.spec} L${l}`, qty: k * PF.rail.n, unit: '支', note: `${sideTx} ${PF.rail.n} 排，${lenTx}` }));
      Object.entries(plankC).forEach(([l, k]) => items.push({ key: `platPlank-${l}`, name: '踏板（施工平台）', spec: `${PF.plank.w}×${l}×${PF.plank.t}t`, qty: k * PF.plank.n, unit: '片', note: `${sideTx} ${PF.plank.n} 排，${lenTx}` }));
      items.push({ key: 'platSwivel', name: `${M.WALL_UNIT_PARTS.swivel.name}（施工平台）`, spec: M.WALL_UNIT_PARTS.swivel.spec, qty: pl.posts * PF.rail.n, unit: '個', note: `每支立桿 ${PF.rail.n} 個，固定立桿與扶手` });
    }
    // 穿柱／穿牆螺桿做法（同行動版 807a6fb）：PVC 套管（回收）／不用套管（埋入不回收）／埋入段＋兩端可回收（內牙接頭）
    const sleeveMode = L.oneSide || (!L.wall && L.tieMode !== 'inside') ? null : (m.inp.tieSleeve || 'pvc');
    const thkGroups = L.wall ? [{ n: L.quantities.ties, T: m.inp.D * 1000 }]
      : [{ n: (L.tieX || []).length * L.levels, T: m.inp.D * 1000 }, { n: (L.tieY || []).length * L.levels, T: m.inp.B * 1000 }].filter((g) => g.n > 0);
    const REC = 40; // 埋入段兩端各凹入混凝土面 40 mm（錐形塞成孔）
    if (L.oneSide) {
      items.push({ key: 'weld', name: '螺桿焊牆內鋼筋', spec: '焊接', qty: 'by site', unit: '', note: `每支螺桿內端 1 處（${L.quantities.ties} 處），焊接強度及鋼筋錨定由現場確認；螺桿埋入不回收` });
    } else if (L.wall && sleeveMode === 'pvc') {
      items.push({ key: 'pvc', name: 'PVC 套管（螺桿穿牆）', spec: `長 ${Math.round(m.inp.D * 1000)} mm（＝牆厚）`, qty: 'by site', unit: '', note: `現場自備；參考每支螺桿 1 支（${L.quantities.ties} 支），兩端錐形止水塞，拆模後螺桿抽出回收` });
    } else if (L.tieMode === 'inside' && sleeveMode === 'pvc') {
      items.push({ key: 'pvc', name: 'PVC 套管（螺桿穿柱）', spec: L.tieDir && L.tieDir !== 'XY' ? `長 ${Math.round((L.tieDir === 'X' ? m.inp.D : m.inp.B) * 1000)} mm` : `長 ${Math.round(m.inp.B * 1000)}／${Math.round(m.inp.D * 1000)} mm`, qty: 'by site', unit: '', note: `現場自備；參考每支螺桿 1 支（${L.quantities.ties} 支），含錐形止水塞` });
    }
    const tieLenR = Math.ceil(L.tieLen / 50) * 50;
    const plate = m.tieOpt && m.tieOpt.plate;
    if (L.quantities.ties > 0) {
      const rodNm = m.tieOpt ? `螺桿${m.tieOpt.code} ${m.tieOpt.thread} Ø${m.tieOpt.dia}` : '繫桿（含螺帽、墊板）';
      if (sleeveMode === 'coupler') {
        // 埋入段（一次性）＋兩端可回收外段，以內牙接頭連接
        const embs = {};
        thkGroups.forEach((g) => { const E = Math.floor((g.T - 2 * REC) / 50) * 50; embs[E] = embs[E] || { n: 0, T: g.T }; embs[E].n += g.n; });
        Object.entries(embs).forEach(([E, g]) => items.push({ key: `tieEmb-${E}`, name: `埋入段${rodNm}`, spec: `長 ${E} mm`, qty: g.n, unit: '支', note: `混凝土厚 ${Math.round(g.T)}，兩端各凹入 ${REC} mm；埋入不回收（一次性）` }));
        const outs = {};
        thkGroups.forEach((g) => { const E = Math.floor((g.T - 2 * REC) / 50) * 50, Lo = Math.ceil(((tieLenR - E) / 2 + 30) / 50) * 50; outs[Lo] = (outs[Lo] || 0) + 2 * g.n; });
        Object.entries(outs).forEach(([Lo, n]) => items.push({ key: `tieOut-${Lo}`, name: `可回收外段${rodNm}`, spec: `長 ${Lo} mm`, qty: n, unit: '支', note: '每支螺桿兩端各 1（旋入內牙接頭約 30 mm），拆模後拆下回收' }));
        items.push({ key: 'tieCoupler', name: '內牙接頭（連接器）', spec: m.tieOpt ? `${m.tieOpt.thread} Ø${m.tieOpt.dia}（與螺桿同牙型）` : '配繫桿', qty: 2 * L.quantities.ties, unit: '個', note: '每支螺桿兩端各 1，置於蓮霧頭內' });
        items.push({ key: 'tieCone', name: '蓮霧頭（錐形塞）', spec: m.tieOpt ? `配 ${m.tieOpt.thread} Ø${m.tieOpt.dia}` : '配繫桿', qty: 2 * L.quantities.ties, unit: '個', note: `每支螺桿兩端各 1，貼模板內側成凹孔（深約 ${REC} mm）；拆模後取出` });
        items.push({ key: 'tieRecess', name: '凹孔補平（無收縮水泥砂漿）', spec: '拆模後', qty: 'by site', unit: '', note: `每支螺桿兩端各 1 處（${2 * L.quantities.ties} 處）` });
      } else {
        items.push({ key: 'tie', name: m.tieOpt ? `螺桿${m.tieOpt.code} ${m.tieOpt.thread} Ø${m.tieOpt.dia}` : '繫桿（含螺帽、墊板）', spec: `長${L.oneSide ? '' : '約'} ${tieLenR} mm`, qty: L.quantities.ties, unit: '支', note: L.wall ? `直立蜂巢鋼 ${L.tiesPerLevel} 支 × 每支 ${L.levels} 支${L.oneSide ? '；外端盤帽、內端焊牆內鋼筋' : ''}` : `${L.levels} 層 × ${L.tiesPerLevel} 支` });
        if (sleeveMode) items[items.length - 1].note += sleeveMode === 'pvc' ? '；拆模後抽出回收' : '；埋入不回收（一次性耗材）';
        if (sleeveMode === 'none') items.push({ key: 'tieCut', name: '外露螺桿切除＋防鏽處理', spec: '拆模後', qty: 'by site', unit: '', note: `螺桿埋入不回收；每支兩端切除磨平（${2 * L.quantities.ties} 處），凹切後補砂漿防鏽` });
      }
      items.push({ key: 'platenut', name: `${plate ? `盤帽 ${plate.code}` : '盤帽'}（墊板＋螺帽）`, spec: m.tieOpt ? `${m.tieOpt.thread} Ø${m.tieOpt.dia}（與螺桿${m.tieOpt.code}同牙型）${plate ? `，底板 ${plate.base}` : ''}` : '配繫桿', qty: L.quantities.ties * (L.oneSide ? 1 : 2), unit: '個', note: `${L.oneSide ? '每支螺桿外端 1' : '每支螺桿兩端各 1'}${plate ? `，安全荷重 ${plate.safe.toLocaleString()} kgf` : '，規格另洽'}${L.wall ? '，壓於蜂巢鋼 50 mm 縫外側' : ''}` });
    }
    // 牆模系統單元（同行動版 39e05ea）：相鄰單元接縫以跨片續接螺桿（橫穿兩單元端部直立蜂巢鋼）＋兩端盤帽拉緊，每縫預設 3 層，每面皆計
    if (L.wall && L.units && L.units.length > 1) {
      const seams = (L.units.length - 1) * (L.oneSide ? 1 : 2), lv = Math.max(1, Math.round(+m.inp.seamLv || 3)), len = +m.inp.seamLen || 1200;
      items.push({ key: 'seamRod', name: '跨片續接螺桿', spec: `鋼筋牙 Ø17 長 ${len} mm`, qty: seams * lv, unit: '支', note: `單元接縫 ${L.units.length - 1} 處 × ${L.oneSide ? 1 : 2} 面 = ${seams} 縫，每縫 ${lv} 層` });
      items.push({ key: 'seamNut', name: '跨片續接盤帽 WN-92P（墊板＋螺帽）', spec: '鋼筋牙 Ø17（與續接螺桿同牙型），底板 118×118', qty: seams * lv * 2, unit: '個', note: '每支續接螺桿兩端各 1' });
    }
    // L 型柱模：矩形連接器、斜拉桿座、角隅斜拉螺桿＋盤帽（同行動版）
    if (L.corner) {
      const K = L.corner, nl = L.levels, nutName = plate ? `盤帽 ${plate.code}` : '盤帽';
      items.push({ key: 'rectConn', name: '矩形連接器', spec: '200×200（蜂巢鋼直角轉向）', qty: K.connectors * nl, unit: '個', note: `每層 ${K.connectors} 個（2 組 L 之直角）` });
      items.push({ key: 'rectConnBolt', name: '蜂巢鋼螺栓組（矩形連接器）', spec: M.BASEBEAM_SPLICE.spec, qty: K.bolts * nl, unit: '組', note: '每個連接器每面 4 組' });
      items.push({ key: 'diagSeat', name: '斜拉桿座', spec: 'Angle Bracket：方管 60×40 L80＋底板 140.5×125×6t／直立板／三角肋板 ×2／45° 斜板 6t（全高 125）', qty: K.seats * nl, unit: '個', note: `每層 ${K.seats} 個（斜拉角每角 2 個）；插入蜂巢鋼中央縫，插銷鎖小孔（X 向距自由端 ${K.geo.dX}、Y 向 ${K.geo.dY}，避開加勁板所在小孔），螺桿穿底板長槽、直立板開口與斜板長孔，角度可微調（本配置與蜂巢鋼夾 ${K.geo.deg}°），閃封板與加勁板${K.tbShift ? `；角隅上頂樑（X 向面第 1 支）內移 ${K.tbShift} mm 讓螺桿通過` : ''}${K.rodOk ? '' : '；<span class="bom-red">螺桿淨距不足，請調整蜂巢鋼長度或角隅上頂樑位置</span>'}` });
      items.push({ key: 'diagSeatPin', name: '六角頭插銷組（斜拉桿座）', spec: '六角插銷＋髮夾', qty: K.pins * nl, unit: '組', note: '每個斜拉桿座 1 組' });
      items.push({ key: 'cornerRod', name: `角隅斜拉螺桿${m.tieOpt ? ` ${m.tieOpt.code} ${m.tieOpt.thread} Ø${m.tieOpt.dia}` : '（五分）'}`, spec: `長度不拘，夠長可鎖即可（約 ${K.rodLen} mm 以上）`, qty: K.rods * nl, unit: '支', note: `每層 ${K.rods} 支，對穿兩個斜拉桿座；連接器與斜拉角方向不拘` });
      if (K.chans) {
        items.push({ key: 'cornerChan', name: '槽鋼', spec: `75×40×5×7 L${K.chanLen}`, qty: K.chans, unit: '支', note: `直立，開口朝外：兩自由角各 2 支（鎖 X、Y 向蜂巢鋼自由端端板）＋兩矩形連接器角各 1 支，鎖每層主墊條，防移模／吊模時主墊條間距跑掉；長度涵蓋第 1～${nl} 層（距底 ${Math.round(L.priZ[0])}～${Math.round(L.priZ[nl - 1])}），依層距鑽孔` });
        items.push({ key: 'cornerChanBolt', name: '蜂巢鋼螺栓組（槽鋼固定）', spec: M.BB_BOLT, qty: K.chans * nl * K.chanBoltsPer, unit: '組', note: `每支槽鋼每層 ${K.chanBoltsPer} 組（${K.chans} 支 × ${nl} 層 × ${K.chanBoltsPer}）` });
      }
      items.push({ key: 'cornerNut', name: `${nutName}（角隅斜拉）`, spec: m.tieOpt ? `${m.tieOpt.thread} Ø${m.tieOpt.dia}（與螺桿同牙型）` : '配螺桿', qty: K.nuts * nl, unit: '個', note: '每支斜拉螺桿兩端各 1' });
    }
    // Top Beam Clip（上頂樑夾具，固定上頂樑與蜂巢鋼；使用者確認非梁夾 Beam Clip）：每交點 2 組，柱模各型式及牆模皆列
    const clipN = L.quantities.beamClips || (L.secLines || 0) * (L.levels || 0) * 2;
    if (clipN) items.push({ key: 'beamClip', name: 'Top Beam Clip（上頂樑夾具）', spec: '上頂樑固定於蜂巢鋼（蜂巢鋼用）', qty: clipN, unit: '組',
      note: L.wall ? `直立蜂巢鋼與上頂樑每交點 2 組（上頂樑 ${L.secZ.length} 列 × 蜂巢鋼 ${L.priX.length} 支${L.sides === 1 || L.oneSide ? '' : ' × 兩面'} × 2）` : (() => { const per = L.secLines ? clipN / L.secLines / 2 : 0, lapX = per - (L.levels || 0); return `每支上頂樑與蜂巢鋼交點 2 組（上頂樑 ${L.secLines} 列 ×（${L.levels} 層${lapX > 0 ? `＋搭接段並排 ${lapX} 層` : ''}）× 2）`; })() });
    // 單元續接螺桿＋盤帽（系統模相鄰單元交界，同行動版）
    if (L.quantities.jointRods) {
      const jr = L.quantities.jointRods, nJ = Object.values(jr).reduce((a, b) => a + b, 0), nutName = plate ? `盤帽 ${plate.code}` : '盤帽';
      if (nJ) items.push({ key: 'jointRod', name: `單元續接螺桿${m.tieOpt ? ` ${m.tieOpt.code} ${m.tieOpt.thread} Ø${m.tieOpt.dia}` : ''}`, spec: `長度不拘，夠長可鎖即可（約 ${Math.max(...Object.keys(jr).map(Number))} mm 以上）`, qty: nJ, unit: '支',
        note: `相鄰單元交界 ${L.joints.length} 處${L.sides === 2 ? ' × 兩面' : ''} × 每處 ${L.linkZ.length} 支（距底 ${L.linkZ.map(Math.round).join('、')}），穿交界兩支直立蜂巢鋼大孔` });
      if (nJ) items.push({ key: 'jointNut', name: `${nutName}（單元續接）`, spec: m.tieOpt ? `${m.tieOpt.thread} Ø${m.tieOpt.dia}（與螺桿同牙型）` : '配螺桿', qty: nJ * 2, unit: '個', note: '每支續接螺桿兩端各 1' });
    }
    const n = Math.max(1, Math.round(nQty || 1));
    items.forEach((it) => { it.total = typeof it.qty === 'number' ? it.qty * n : it.qty; });
    return { items, nQty: n };
  }

  /**
   * 報告編號：SC-日期-雜湊（由全部輸入值、手動修改及工程資訊計算，與行動版同一格式）。
   * 以相同輸入重算可比對圖面數字是否被改動。
   */
  function reportId(obj, date) {
    const d = date || new Date();
    const ds = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const vals = JSON.stringify(obj);
    let h = 0x811c9dc5;
    for (const ch of vals + ds) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
    return `SC-${ds}-${h.toString(36).toUpperCase().padStart(7, '0')}`;
  }

  const api = { sleeveTx, crossTx, DEFAULTS, reportId, pickBraceX, governing, governingWall, s1Tx, autoDesign, solve, derive, bom, statusOf, worst, priBand, r10 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FormworkAdv = api;
})(typeof self !== 'undefined' ? self : this);
