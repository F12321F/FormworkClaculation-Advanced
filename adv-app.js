/* 進階版主程式：輸入 → 求解 → 圖面（點選／拖曳修改）→ 檢核、數量、計算書、Excel */
(function () {
  'use strict';
  const C = window.FormworkCalc, M = window.FormworkMaterials, A = window.FormworkAdv;
  const E = window.FormworkEdit, WM = window.FormworkWatermark, Z = window.FormworkZoom;
  const RP = window.FormworkReport, XL = window.FormworkXlsx;
  WM.overlay();

  const $ = (id) => document.getElementById(id);
  const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '—');
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const TAG = { ok: '<span class="st ok">OK</span>', warn: '<span class="st warn">⚠ 警示</span>', ng: '<span class="st ng">NG</span>' };
  const OVERALL = { ok: '全部 OK', warn: '⚠ 有項目接近上限', ng: '有項目 NG' };

  // ------------------------------------------------------------ 表單初始化
  const fill = (sel, items) => { sel.innerHTML = items.map(([v, t]) => `<option value="${v}">${t}</option>`).join(''); };
  fill($('chemistry'), Object.entries(C.CHEMISTRY).map(([k, v]) => [k, `${v.label}（Cc = ${v.cc}）`]));
  fill($('plySize'), M.PLYWOOD_SIZES.map((s) => [s.key, s.label]));
  fill($('plyThk'), M.PLYWOOD_THICKNESS.map((t) => [t, `${t} mm${t === 18 ? '（六分）' : t === 15 ? '（五分）' : ''}`]));
  fill($('secType'), M.SECONDARY_OPTIONS.map((o) => [o.key, o.label]));
  fill($('priType'), M.PRIMARY_OPTIONS.map((o) => [o.key, o.label]));
  const TIE_ITEMS = [...M.TIE_RODS.map((t) => [t.key, `${t.label}　${t.safeKgf.toLocaleString()} kgf`]), ['custom', '自訂容許拉力']];
  fill($('tieType'), TIE_ITEMS);
  $('secType').value = 'TopBeam'; $('priType').value = 'BaseBeam'; $('tieType').value = 'TR17';
  $('projDate').value = new Date().toISOString().slice(0, 10);
  function syncTube() {
    const opt = M.SECONDARY_OPTIONS.find((o) => o.key === $('secType').value);
    $('secThkRow').hidden = !opt.tube;
    if (opt.tube) {
      const prev = parseFloat($('secThk').value), list = M.TUBE_THICKNESS[opt.tube];
      fill($('secThk'), list.map((t) => [t, `${t.toFixed(1)} mm`]));
      $('secThk').value = list.includes(prev) ? prev : (opt.tube === 50 ? 2.3 : 3.2);
    }
  }
  syncTube();

  const elementType = () => document.querySelector('input[name=element]:checked').value;
  const num = (id) => parseFloat($(id).value);
  function readInputs() {
    return {
      element: elementType(), B: num('B'), D: num('D'), htotal: num('htotal'), prepour: num('prepour') || 0, prelap: num('prelap') || 0, freeboard: num('freeboard') || 0,
      rate: num('rate'), temp: num('temp'), density: num('density'), chemistry: $('chemistry').value, hydro: $('hydro').checked,
      factor: num('factor') || 1, plySize: $('plySize').value, plyThk: +$('plyThk').value, plyOrient: $('plyOrient').value,
      plyGrade: $('plyGrade').value, plyTerm: $('plyTerm').value, plyBasis: $('plyBasis').value, plyFb: num('plyFb') || 0, plyFv: num('plyFv') || 0, plyE: num('plyE') || 0, secType: $('secType').value, secThk: num('secThk'),
      s1auto: $('s1auto').checked, s1: num('s1'), s1grade: $('s1grade').checked, s1cap: num('s1cap'), priType: $('priType').value, s2auto: $('s2auto').checked,
      s2round: num('s2round'), s2: num('s2'), botMin: num('botMin') || 0, botMax: num('botMax') || Infinity,
      pDist: $('pDist').checked, s2cap: num('s2cap') || 2000, tieMode: $('tieMode').value,
      braceType: $('braceType').value, braceFaces: +$('braceFaces').value, bracePer: $('bracePer').value, braceSides: +$('braceSides').value, braceAng: num('braceAng') || 60,
      braceP0: num('braceP0') || 0, braceQ: Number.isFinite(num('braceQ')) ? num('braceQ') : 1.5, platLive: Number.isFinite(num('platLive')) ? num('platLive') : 2.45, braceD: num('braceD') > 0 ? num('braceD') : 0,
      s3: num('s3'), tieType: $('tieType').value, nutType: $('nutType').value, unitW: +$('unitW').value, wallType: +$('wallType').value, tieLenIn: num('tieLenIn') || 0, weldLen: num('weldLen') || 0, weldLeg: num('weldLeg') || 0, weldN: +$('weldN').value, weldCap: num('weldCap') || 0, unitList: $('unitList').value, platLv: $('platLv').value, platSides: +$('platSides').value, platGapMin: num('platGapMin') || 1800, platGapMax: num('platGapMax') || 2400, unitType: $('unitType').value, pipeMax: num('pipeMax') || 2400, seamLv: num('seamLv') || 3, seamLen: num('seamLen') || 1200, chanBottom: $('chanBottom').value === '1', bbFoot: $('bbFoot').value, tieSleeve: $('tieSleeve').value, cornerPlan: $('cornerPlan').value, braceRowN: $('braceRowN').value, unitOverride: Object.fromEntries(M.WALL_UNITS.map((u) => [u.w, { chan: num(`chan${u.w}`) || 0, pipe: num(`pipe${u.w}`) || 0, diag: num(`diag${u.w}`) || 0 }])), tieCap: num('tieCap') || 0, support: $('support').value,
      plyDeflAbs: num('plyDeflAbs') || 0, plyDeflRatio: num('plyDeflRatio') || 0, stDeflRatio: num('stDeflRatio') || 0,
      stDeflAbs: num('stDeflAbs') || 0, warnPct: num('warnPct') || 90, steelFy: num('steelFy'), steelE: num('steelE'),
    };
  }
  /** 數量表規格：跳脫後僅還原 <br> 與紅字標示（型錄紅字尺寸） */
  const specHtml = (t) => esc(String(t ?? '').replace(/<br>/g, '\u0001').replace(/<span class="bom-red">(.*?)<\/span>/g, '\u0002$1\u0003')).replace(/\u0001/g, '<br>').replace(/\u0002/g, '<span class="bom-red">').replace(/\u0003/g, '</span>');
  function readProject() {
    const v = (id) => $(id).value.trim();
    return {
      name: v('projName'), sub: v('projSub'), client: v('projClient'), designer: v('projDesigner'), item: v('projItem'),
      qty: Math.max(1, Math.round(num('projQty') || 1)), date: v('projDate'), rev: v('projRev'), reportId: '',
      calc: v('projCalc'), check: v('projCheck'), approve: v('projApprove'),
    };
  }

  // ------------------------------------------------------------ 狀態
  let ov = {};
  let hist = [], redo = [];
  let sel = null;
  let model = null;
  let face = 'X';
  // 復原／重做：手動修改（含刪除構件）前先存目前狀態；三張配置圖皆由同一配置產生，刪除在平面／立面／斷面同步
  const snapshot = () => { hist.push(JSON.stringify(ov)); if (hist.length > 100) hist.shift(); redo = []; };
  const undo = () => { if (!hist.length) return; redo.push(JSON.stringify(ov)); ov = JSON.parse(hist.pop()); sel = null; update(); editMsg('已復原'); };
  const redoAct = () => { if (!redo.length) return; hist.push(JSON.stringify(ov)); ov = JSON.parse(redo.pop()); sel = null; update(); editMsg('已重做'); };
  let msgT = 0;
  const editMsg = (t) => { const e = document.getElementById('dEditMsg'); if (!e) return; e.textContent = t; clearTimeout(msgT); msgT = setTimeout(() => { e.textContent = ''; }, 4000); };
  const zElev = Z.attachZoom($('elev'), $('elevTools'));
  const zPlan = Z.attachZoom($('plan'), $('planTools'));
  const zSect = Z.attachZoom($('sect'), $('sectTools'));

  /** 報告編號：SC-日期-雜湊（輸入值、手動修改、工程資訊） */
  const reportId = () => A.reportId({ inp: readInputs(), ov, proj: readProject() });
  const wmText = () => {
    const n = $('projName').value.trim();
    return `SUCOOT 實固股份有限公司${n ? ' · ' + n : ''} · ${reportId()}`;
  };

  function update(formOnly) {
    // L 型柱模只支援蜂巢鋼（同行動版 c96f15c）：選 L 型時主墊條固定為蜂巢鋼，其他選項停用
    { const lType = elementType() !== 'wall' && $('tieMode').value === 'corner';
      [...$('priType').options].forEach((op) => { op.disabled = lType && op.value !== 'BaseBeam'; });
      if (lType && $('priType').value !== 'BaseBeam') $('priType').value = 'BaseBeam'; }
    const inp = readInputs();
    // 欄位顏色：選單選「自動／預設」時標示為自動值（同行動版 b1df087）
    document.querySelectorAll('#inputs select').forEach((el) => { const o = el.options[el.selectedIndex]; el.classList.toggle('is-auto', !!o && (el.value === 'auto' || /自動|預設/.test(o.textContent))); });
    const isWall = inp.element === 'wall';
    $('lbB').textContent = isWall ? '牆長 L (m)' : '柱寬 B (m)';
    $('lbD').textContent = isWall ? '牆厚 t (m)' : '柱深 D (m)';
    $('tieModeRow').hidden = isWall;
    // 穿柱／穿牆螺桿做法（同行動版 807a6fb）：單面牆、柱外繫不適用
    $('sleeveRow').hidden = (isWall && inp.wallType === 1) || (!isWall && inp.tieMode === 'outside');
    $('sleeveHint').hidden = $('sleeveRow').hidden;
    $('sleeveHint').textContent = { pvc: '螺桿穿 PVC 套管，拆模後抽出重複使用；貫穿孔以無收縮水泥砂漿填補，兩端錐形止水塞。',
      none: '螺桿直接埋入混凝土（一次性耗材）；拆模後切除外露段、磨平並做防鏽處理，無貫穿孔。',
      coupler: '混凝土內埋入段（一次性）＋兩端內牙接頭接可回收外段螺桿，兩端蓮霧頭成凹孔；拆模只拆外段並取出蓮霧頭，柱／牆面留小凹孔補平。' }[inp.tieSleeve] || '';
    $('cornerPlanRow').hidden = isWall || inp.tieMode !== 'corner';
    $('plyCustomRow').hidden = inp.plyBasis !== 'custom'; $('plyGradeRow').hidden = $('plyTermRow').hidden = inp.plyBasis !== 'code';
    const one = isWall && inp.wallType === 1; $('oneSideSet').hidden = !one;
    $('platSideRow').hidden = !isWall || one; $('platSet').hidden = !isWall; // 施工平台只提供牆模
    $('unitSet').hidden = !isWall; $('s1gradeRow').hidden = !isWall; $('s1capRow').hidden = !isWall || !$('s1grade').checked; $('s2Rows').hidden = isWall; $('s2capRow').hidden = isWall;
    $('braceLegend').textContent = isWall ? '牆模斜撐' : '柱角斜撐';
    $('braceFaceRow').hidden = isWall; $('bracePerRow').hidden = isWall; $('braceSideRow').hidden = !isWall || one; $('braceSpRow').hidden = !isWall;
    $('s3Row').hidden = !(isWall || inp.tieMode !== 'outside');
    $('botLabel').textContent = isWall ? '最下一支螺桿距模板底 (mm)' : '最下一支水平蜂巢鋼距模板底 (mm)';
    $('botFigTxt').textContent = isWall ? '最下一支螺桿' : '最下一支水平蜂巢鋼';
    $('s3Label').textContent = isWall ? '螺桿最大上下間距（沿直立蜂巢鋼，底部）' : '繫桿最大水平間距';
    $('tieCapRow').hidden = inp.tieType !== 'custom';
    $('s1').disabled = inp.s1auto; $('s2').disabled = inp.s2auto;
    { const fr = Math.max(0, inp.freeboard), lp = Math.min(inp.prepour, Math.max(0, inp.prelap)), hn = inp.htotal - inp.prepour - fr; $('hnet').textContent = fmt(hn, 2); $('hform').textContent = fmt(hn + fr + lp, 2); }
    document.querySelectorAll('.wp').forEach((e) => { e.textContent = Math.round(Math.min(100, Math.max(50, inp.warnPct))); });
    if (formOnly) return; // 手動計算模式：只更新表單本身
    lastSig = JSON.stringify(inp);
    model = A.solve(inp, ov);
    if (model && model.allow) $('plyAllow').innerHTML = plyAllowTxt(model);
    if (model && model.base && model.base.tieLenAuto) { $('tieLenIn').placeholder = `自動 ${model.base.tieLenAuto}`; $('tieLenHint').textContent = model.base.tieLenManual ? `（自動建議 ${model.base.tieLenAuto} mm）` : `目前自動取 ${model.base.tieLenAuto} mm（依牆厚，伸入牆內至牆厚 − 保護層 50）`; }
    if (!model.ok) {
      $('errors').hidden = false; $('errors').innerHTML = model.errors.map((e) => `• ${esc(e)}`).join('<br>');
      ['summary', 'chkTable', 'ruleTable', 'bomTable', 'pBody', 'elev', 'plan', 'sect'].forEach((id) => { $(id).innerHTML = ''; });
      return;
    }
    $('errors').hidden = true;
    if (inp.s1auto) $('s1').value = model.s1max;
    $('cornerHint').hidden = !model.corner; $('cornerHint').innerHTML = model.cornerTxt || '';
    { const L = model.L, z0 = L.wall ? L.tieZ[0] : L.priZ[0];
      $('priHint').innerHTML = `${L.wall ? '最下一支螺桿' : '最下一支水平蜂巢鋼'}：設定 ${inp.botMin || 0}～${Number.isFinite(inp.botMax) ? inp.botMax : '—'} mm，實際距模板底 <b>${Math.round(z0)}</b> mm${model.lap ? `（距預澆置面 ${Math.round(z0 - model.lap * 1000)} mm）` : ''}。`;
      $('s3Hint').hidden = !L.wall;
      if (L.wall && model.limAt) {
        const lw = model.limAt(model.pz(0), L.tribMax), gov = Math.min(lw.pri, lw.tie), s3in = model.s3in;
        $('s3Hint').innerHTML = `s₃ 是螺桿上下間距的<b>上限</b>，實際間距取「s₃、蜂巢鋼容許跨距、螺桿容許荷重」三者最小值。底部側壓下：蜂巢鋼容許 ${Math.floor(lw.pri)}、螺桿容許 ${Number.isFinite(lw.tie) ? Math.floor(lw.tie) : '—'} mm（每支蜂巢鋼負擔寬度 ${Math.round(L.tribMax)}）。`
          + (gov < s3in ? `目前由<b>${lw.pri <= lw.tie ? '蜂巢鋼' : '螺桿'}</b>控制（${Math.floor(gov)} mm），s₃ 再加大不會改變配置；要減少螺桿須改用較強螺桿或縮小直立蜂巢鋼間距。` : '目前由 s₃ 控制，調小可加密螺桿。');
      } }
    const pl = model.plat;
    const PF = M.PLATFORM;
    $('platInfo').innerHTML = !pl ? '不設施工平台。' : pl.z.length ? `${PF.name}：${pl.z.length} 層，距底 ${pl.z.map(Math.round).join('、')}${pl.gaps.length ? `（層距 ${pl.gaps.map((g) => (g / 1000).toFixed(2)).join('、')} m，自動）` : ''}；${pl.wall
      ? `每層每支直立蜂巢鋼 1 支${pl.sides === 2 ? '（雙側）' : '（單側）'}，以六角頭插銷 ×${PF.pins} 鎖蜂巢鋼小孔（避開螺桿、緊結、斜撐）`
      : ''}，共 ${pl.n} 支。`
      + `每${pl.wall ? '單元每側' : '面'}每層另配立桿 L${PF.post.len} ×${pl.postTx}（每支托架 1 支）、扶手 ×${PF.rail.n}、萬向活扣 ×${pl.swivelTx}、踏板 ${PF.plank.w} 寬 ×${PF.plank.n}（扶手 L${PF.rail.lens.join('／')}、踏板長 ${PF.plank.lens.join('／')} ${pl.wall ? `依單元寬 ${[...new Set(pl.segLens)].join('／')} 配置` : `依每面 ${pl.segLens[0]}（手動）配置`}）。` : '⚠ 找不到可設置施工平台之高度。';
    const ui = model.unitInfo;
    M.WALL_UNITS.forEach((u) => { $(`uo${u.w}`).hidden = !(ui && ui.arr.list.includes(u.w)); });
    $('unitInfo').innerHTML = ui ? `單元排列${inp.wallType === 1 ? '（單面）' : '（每面）'}：${ui.arr.list.map((w) => (w / 1000).toFixed(2)).join(' + ')} = ${(ui.arr.total / 1000).toFixed(2)} m${ui.arr.gap > 0 ? `，牆長不足 ${Math.round(ui.arr.gap)} mm 以補板（by site）補足` : ui.arr.gap < 0 ? `，超出牆長 ${Math.round(-ui.arr.gap)} mm（牆端封頭板置於模板內）` : ''}。直立蜂巢鋼間距 ${ui.uType === 'scc' ? '0.85' : '1.7'} m；上頂樑列距 ≤ ${model.s1max}（合板 ${Math.floor(ui.s1ply / 10) * 10}、上頂樑跨距 ${Math.round(ui.span)} 時 ${Math.floor(ui.sSpan / 10) * 10}、單元端懸臂 ${Math.round(ui.cant)} 時 ${Math.floor(ui.sCant / 10) * 10}，取小）。${ui.used.filter((u) => u.note).map((u) => `<br>⚠ ${u.note}`).join('')}${(model.L.unitWarn || []).map((w) => `<br>⚠ ${w}`).join('')}${ui.badU.length ? `<br>⚠ 單元組合「${esc(ui.badU.join('、'))}」非制式單元寬，已略過。` : ''}${ui.arr.gap > 0 ? `<br>⚠ 單元總長不足牆長 ${Math.round(ui.arr.gap)} mm，請增加單元。` : ''}${!ui.manual && ui.sug && ui.sug.gap > ui.arr.gap + 1 && ui.sug.list.join() !== ui.arr.list.join() ? `<br>建議：如需減少超出量，可於「單元組合」手動輸入 ${ui.sug.list.map((w) => (w / 1000).toFixed(2)).join('+')} = ${(ui.sug.total / 1000).toFixed(2)} m${ui.sug.gap < 0 ? `（超出 ${Math.round(-ui.sug.gap)}）` : ''}。` : ''}` : '';
    if (inp.s2auto) $('s2').value = model.s2max;
    // 面選擇
    const faces = model.L.faces;
    if (!faces.some((f) => f.key === face)) face = faces[0].key;
    $('faceSel').innerHTML = faces.map((f) => `<option value="${f.key}" ${f.key === face ? 'selected' : ''}>${f.label}</option>`).join('');
    $('faceSel').hidden = faces.length < 2;
    validateSel();
    render();
  }

  function validateSel() {
    if (!sel || !model || !model.ok) return;
    const L = model.L;
    if (L.wall && ['pri', 'sec', 'secline', 'pritype'].includes(sel.k)) sel = null;
    else if (!L.wall && ['wsec', 'wpri', 'wtie'].includes(sel.k)) sel = null;
    else if (sel.k === 'wsec') { if (!(sel.i < L.secZ.length)) sel = null; else if (!(sel.p < L.sec.pieces.length)) sel.p = 0; }
    else if (sel.k === 'wpri' && !(sel.i < L.priX.length)) sel = null;
    else if (sel.k === 'wtie' && !(sel.i < L.tieZ.length)) sel = null;
    else if (sel.k === 'pri' && !(sel.i < L.priZ.length)) sel = null;
    else if ((sel.k === 'sec' || sel.k === 'secline')) {
      const f = L.faces.find((x) => x.key === sel.face);
      if (!f || !(sel.j < f.secX.length)) sel = null;
      else if (sel.k === 'sec' && !(sel.p < L.sec.pieces.length)) sel.p = 0;
    }
  }

  function render() {
    renderDrawings();
    renderSummary();
    renderChecks();
    renderPanel();
    const mb = $('manualBar');
    mb.hidden = !model.manual;
    if (model.manual) mb.innerHTML = `✎ 手動配置中（已修改：${[...new Set(model.edits)].join('、')}），檢核已依修改後之配置重新計算。<button type="button" data-act="auto">回到自動配置</button>`;
    $('btnUndo').disabled = $('dUndo').disabled = !hist.length;
    $('btnRedo').disabled = $('dRedo').disabled = !redo.length;
    if (!$('viewBook').hidden) renderBook();
  }

  function renderDrawings() {
    const ev = E.elevation(model, face, { sel });
    $('elev').innerHTML = WM.wrap(ev.svg, ev.vb, wmText());
    if (!drag || !drag.mode) zElev.setBase(...ev.vb); // 拖曳中維持視圖不跳動
    const pv = E.plan(model, { sel });
    $('plan').innerHTML = WM.wrap(pv.svg, pv.vb, wmText());
    zPlan.setBase(...pv.vb);
    const sv = E.section(model);
    $('sect').innerHTML = WM.wrap(sv.svg, sv.vb, wmText());
    zSect.setBase(...sv.vb);
  }

  function renderSummary() {
    const m = model, L = m.L, b = A.bom(m, readProject().qty);
    const q = (k) => b.items.filter((x) => x.key === k).reduce((a, x) => a + (typeof x.total === 'number' ? x.total : 0), 0);
    const ng = m.rules.filter((r) => r.status !== 'ok');
    $('summary').innerHTML = `
      <div class="sum-status ${m.overall}">${OVERALL[m.overall]}${m.manual ? '<small>（手動配置）</small>' : ''}</div>
      <div class="sum-p">P<sub>max</sub> = <b>${fmt(m.pd / 9.80665, 2)}</b> ton/m² <small>（${fmt(m.pd, 1)} kN/m²＝kPa）</small>，hc = ${fmt(m.r.hc, 2)} m　${m.pDist ? '依實際側壓分佈配置、各構件取控制位置局部壓力檢核' : '全高以 P<sub>max</sub> 檢核'}</div>
      <div class="chips">${m.items.map((x) => `<span class="chip ${x.status}" data-focus="${x.key}">${x.label} ${fmt(x.ratio * 100, 0)}%<small>${x.ctrl}</small></span>`).join('')}
        ${ng.map((r) => `<span class="chip ${r.status}">${esc(r.label)}</span>`).join('')}</div>
      <div class="sum-qty"><span><b>${q('ply')}</b> 片夾板</span><span><b>${q('sec')}</b> 支次墊條</span><span><b>${q('pri')}</b> 支主墊條</span><span><b>${q('tie')}</b> 支繫桿</span>
        <span>${L.wall ? `上頂樑 ${L.secZ.length} 列（${A.s1Tx(L)}）・直立蜂巢鋼 ${L.priX.length} 支・螺桿每支 ${L.levels} 支・s₁ ${Math.round(L.s1act)}・s₂ ${Math.round(L.s2act)}・s₃ ${Math.round(L.s3act)} mm` : `主墊條 ${L.levels} 層・s₁ ${Math.round(L.s1act)}・s₂ ${Math.round(L.s2act)}・s₃ ${Math.round(L.s3act)} mm`}</span>
        <span>繫桿${m.isWall ? '' : L.corner ? (L.tieMode === 'inside' ? 'L 型＋穿柱' : 'L 型角隅斜拉') : L.tieMode === 'inside' ? '柱內（穿柱）' : '柱外'}${m.brace && m.brace.top ? `・${m.brace.label} × ${m.brace.n}` : ''}</span><span>報告編號 <b class="rid">${reportId()}</b></span></div>`;
  }

  /** 合板容許值說明（同行動版 dd83e89） */
  const plyAllowTxt = (m) => `跨距與面板纖維${m.dir === '90' ? '垂直（弱向）' : '平行（強向）'}；${m.plyBasisTx} F<sub>b</sub> = ${m.allow.FbKgf} kgf/cm² = ${fmt(m.allow.Fb)} MPa，F<sub>v</sub> = ${m.allow.FvKgf} kgf/cm² = ${fmt(m.allow.Fv, 3)} MPa，E = ${fmt(m.allow.EKgf / 1000, 0)}×10³ kgf/cm² = ${fmt(m.allow.E, 0)} MPa；剪應力 1.5V/A`;
  const deflTxt = (mb) => [mb.defl.abs > 0 ? `≤ ${mb.defl.abs} mm` : '', mb.defl.ratio > 0 ? (mb.defl.cant ? `2a/${mb.defl.base}` : `L/${mb.defl.ratio}`) : ''].filter(Boolean).join('、');
  function renderChecks() {
    const m = model, st = (r) => A.statusOf(r, m.warn);
    const dp = (x) => (x.unit === 'MPa' && x.allow < 5 ? 3 : 2);
    const pct = (r) => `<span class="pct ${st(r)}">${fmt(r * 100, 0)}%</span>`;
    const cell = (x, r) => `${fmt(x.act, dp(x))} / ${fmt(x.allow, dp(x))} ${x.unit}<br>${pct(r)}`;
    let h = `<thead><tr><th>構件</th><th>斷面</th><th>L (mm)</th><th>w (N/mm)</th><th>彎曲 實際/容許</th><th>剪力 實際/容許</th><th>撓度 δ/δa (mm)</th><th>判定</th></tr></thead><tbody>`;
    h += m.memRows.map((mb) => `<tr><td>${mb.label}<br><small>${mb.tribLabel}，${mb.supportLabel}</small></td><td>${mb.sec.name}</td><td>${fmt(mb.L, 0)}</td><td>${fmt(mb.w, 2)}</td>
      <td>${cell(mb.bend, mb.rb)}</td><td>${cell(mb.shear, mb.rv)}</td><td>${mb.splice ? '<small>同上</small>' : `${fmt(mb.delta, 2)} / ${fmt(mb.deltaAllow, 2)}<small>（${deflTxt(mb)}）</small><br>${pct(mb.rd)}`}</td><td>${TAG[st(mb.ratio)]}</td></tr>`).join('');
    const t = m.res.tie;
    h += `<tr><td>${m.tieName}${t.label ? `<br><small>${t.label}</small>` : ''}</td><td>${m.tieOpt ? esc(m.tieOpt.label) : '自訂'}</td><td colspan="5">T = ${t.share === 1 ? '' : t.share < 0.6 ? '½·' : '(√2/2)·'}p·h·b（h = ${fmt(t.trib, 0)}、b = ${fmt(t.width, 0)} mm）= ${fmt(t.force, 2)} kN${t.capacity ? ` / 容許 ${fmt(t.capacity, 1)} kN　${pct(t.ratio)}` : '（未檢核）'}</td><td>${t.capacity ? TAG[st(t.ratio)] : '—'}</td></tr>`;
    if (m.cornerChk) {
      const k = m.cornerChk;
      h += `<tr><td>矩形連接器<br><small>L 型直角接頭</small></td><td>每面 4 組 5/8" A325，F<sub>t</sub> = ${k.Ft} MPa、A<sub>b</sub> = ${k.Ab} mm²</td><td colspan="5">螺栓拉力 R = ½·p·h·b = ${fmt(k.R, 2)} kN / 容許 4·F<sub>t</sub>·A<sub>b</sub> = ${fmt(k.Rcap, 1)} kN　${pct(k.rC)}</td><td>${TAG[st(k.rC)]}</td></tr>`;
      if (k.rT != null) h += `<tr><td>主墊條 軸拉＋彎矩<br><small>相鄰面反力 R 為軸拉</small></td><td>T<sub>a</sub> = 0.6F<sub>y</sub>·A = 0.6 × ${k.Fy} × ${fmt(k.A, 0)} = ${fmt(k.Ta, 1)} kN</td><td colspan="5">N/T<sub>a</sub> + M/M<sub>a</sub> = ${fmt(k.rN, 3)} + ${fmt(k.rb, 3)} = ${pct(k.rT)}</td><td>${TAG[st(k.rT)]}</td></tr>`;
    }
    if (m.bothChk) { // L 型＋雙向補穿柱螺桿（同行動版 83b0e55）
      const k = m.bothChk;
      if (k.rT != null) h += `<tr><td>角隅斜拉螺桿<br><small>${esc(k.label || '')}</small></td><td>T = √(R<sub>X</sub>² + R<sub>Y</sub>²)<br><small>兩向蜂巢鋼端部（角隅）支點反力，依連續梁分析</small></td><td colspan="5">T = ${fmt(k.RT, 2)} kN / 容許 ${fmt(k.cap, 1)} kN　${pct(k.rT)}</td><td>${TAG[st(k.rT)]}</td></tr>`;
      h += `<tr><td>矩形連接器<br><small>L 型直角接頭</small></td><td>螺栓拉力 R = 端部支點反力<br><small>每面 4 組 5/8" A325，F<sub>t</sub> = 303 MPa</small></td><td colspan="5">R = ${fmt(k.RE, 2)} kN / 容許 ${fmt(k.Rcap, 1)} kN　${pct(k.rC)}</td><td>${TAG[st(k.rC)]}</td></tr>`;
      if (k.rAx != null) h += `<tr><td>主墊條 軸拉＋彎矩<br><small>相鄰面端部反力為軸拉</small></td><td>T<sub>a</sub> = 0.6F<sub>y</sub>·A = ${fmt(k.Ta, 1)} kN</td><td colspan="5">${fmt(k.RE / k.Ta, 3)} + ${fmt(k.pmRb, 3)} = ${pct(k.rAx)}</td><td>${TAG[st(k.rAx)]}</td></tr>`;
    }
    if (m.hybChk) {
      const k = m.hybChk, sb = k.sb;
      h += `<tr><td>短邊主墊條<br><small>${k.label}，角隅支點單跨簡支</small></td><td>${m.primary.name}</td><td>${fmt(k.Ls, 0)}</td><td>${fmt(k.wS, 2)}</td><td>${cell(sb.bend, sb.rb)}</td><td>${cell(sb.shear, sb.rv)}</td><td>${fmt(sb.delta, 2)} / ${fmt(sb.deltaAllow, 2)}<br>${pct(sb.rd)}</td><td>${TAG[st(k.rS)]}</td></tr>`;
      if (k.rT != null) h += `<tr><td>角隅斜拉螺桿<br><small>${esc(m.res.tie.label || '')}</small></td><td>T = √(R<sub>L</sub>² + R<sub>S</sub>²)<br><small>R<sub>L</sub> = ½·p·h·${fmt(k.Lc, 0)}、R<sub>S</sub> = ½·p·h·${fmt(k.Ls, 0)}</small></td><td colspan="5">R<sub>L</sub> = ${fmt(k.RL, 2)}、R<sub>S</sub> = ${fmt(k.RS, 2)} → T = ${fmt(k.T, 2)} kN / 容許 ${fmt(k.cap, 1)} kN　${pct(k.rT)}</td><td>${TAG[st(k.rT)]}</td></tr>`;
      h += `<tr><td>矩形連接器<br><small>L 型直角接頭</small></td><td>R = max(R<sub>L</sub>, R<sub>S</sub>)<br><small>每面 4 組 5/8" A325，F<sub>t</sub> = 303 MPa</small></td><td colspan="5">R = ${fmt(k.R, 2)} kN / 容許 ${fmt(k.Rcap, 1)} kN　${pct(k.rC)}</td><td>${TAG[st(k.rC)]}</td></tr>`;
      if (k.rAx != null) h += `<tr><td>主墊條 軸拉＋彎矩<br><small>相鄰面端部反力為軸拉</small></td><td>T<sub>a</sub> = 0.6F<sub>y</sub>·A = ${fmt(k.Ta, 1)} kN</td><td colspan="5">長邊 ${fmt(k.RS / k.Ta, 3)} + ${fmt(k.pmRb, 3)}；短邊 ${fmt(k.RL / k.Ta, 3)} + ${fmt(k.sb.rb, 3)} → ${pct(k.rAx)}</td><td>${TAG[st(k.rAx)]}</td></tr>`;
    }
    const bk = m.brace && m.brace.check && m.brace.cap ? m.brace : null;
    if (bk) {
      const k = bk.check;
      h += `<tr><td>斜撐軸壓${bk.lower ? '（上支）' : ''}<br><small>${esc(bk.label)}，L = ${fmt(bk.len, 0)}、θ = ${bk.ang}°（不列入計算書）</small></td><td>${k.P0 ? 'P = P<sub>0</sub>（指定）' : 'P = H / cosθ'}<br><small><b>側向力</b> q = ${fmt(k.qH, 2)} kN/m 作用於模板頂（風力、施工側推力；混凝土側壓由螺桿承受），每支負擔寬度 b = ${fmt(k.bTrib, 0)} mm；對底座取力矩 H = q·b·${fmt(k.hTop, 0)} / ${fmt(k.hB, 0)} = ${fmt(k.H, 2)} kN，P = ${fmt(k.PL, 2)} kN${k.P0 ? `；指定設計軸力 P<sub>0</sub> = ${fmt(k.P0, 1)} kN（${fmt(k.P0 / 9.80665, 2)} t）取代` : ''}</small></td>
        <td colspan="5">P = ${fmt(k.P, 2)} kN（${fmt(k.P / 9.80665, 2)} t）/ 容許 P<sub>a</sub> = ${fmt(k.Pa, 1)} kN　${pct(k.ratio)}<br><small><b>容許軸力依 AISC 計算</b>（ASD-89 E2，P<sub>a</sub> = F<sub>a</sub>·A）：${bk.cap.parts.map((q) => `${q.name}：KL/r = ${fmt(q.KLr, 0)}，F<sub>a</sub> = ${fmt(q.Fa, 1)} MPa，P<sub>a</sub> = ${fmt(q.Pa, 1)} kN`).join('<br>')}（鋼管／調整器 F<sub>y</sub> = ${k.Fy} MPa ≈ ${fmt(Math.round(k.Fy / M.KGF / 10) * 10, 0)} kgf/cm²、E = ${fmt(k.E / M.KGF / 1e6, 2)}×10⁶ kgf/cm²，取小者）</small></td><td>${TAG[st(k.ratio)]}</td></tr>`;
    }
    if (bk && bk.lower && bk.lower.cap) {
      const lo = bk.lower, k = lo.check;
      h += `<tr><td>斜撐軸壓（下支）<br><small>${esc(lo.label)}，L = ${fmt(lo.len, 0)}、θ = ${lo.ang}°（不列入計算書）</small></td><td>P = ${k.P0 ? 'max(T<sub>max</sub>, P<sub>0</sub>)' : 'T<sub>max</sub>'}（上、下支各自檢核）</td>
        <td colspan="5">P = ${fmt(k.P, 2)} kN / 容許 ${fmt(k.Pa, 1)} kN　${pct(k.ratio)}<br><small>${lo.cap.parts.map((q) => `${q.name}：KL/r = ${fmt(q.KLr, 0)}，P<sub>a</sub> = ${fmt(q.Pa, 1)} kN`).join('<br>')}</small></td><td>${TAG[st(k.ratio)]}</td></tr>`;
    }
    if (m.pinChk) {
      const k = m.pinChk;
      h += `<tr><td>斜撐插銷<br><small>六角頭插銷 Ø${k.dia} ${k.mat}，各接點 1 支雙剪</small></td><td>P / (2·V<sub>a</sub>)；P / R<sub>b</sub><br><small>V<sub>a</sub> = 0.4F<sub>y</sub>·A = 0.4 × ${fmt(k.Fy, 0)} × π/4 × ${k.dia}² = ${fmt(k.Va, 1)} kN（單剪），雙剪 ${fmt(k.Vd, 1)} kN；蜂巢鋼腹板承壓 R<sub>b</sub> = 2×1.2F<sub>u</sub>·d·t = ${fmt(k.Rb, 1)} kN</small></td><td colspan="5">P = ${fmt(k.P, 2)} kN${bk && bk.check.P0 ? `（含指定設計軸力 P<sub>0</sub> = ${fmt(bk.check.P0, 1)} kN）` : ''}：插銷雙剪 ${pct(k.r1)}；蜂巢鋼腹板承壓 ${pct(k.r2)}<br><small>接點：${k.joints}，各接點受力相同（串聯）；腹板 ${k.tw}t、F<sub>u</sub> = ${k.Fu} MPa，取大者</small></td><td>${TAG[st(k.ratio)]}</td></tr>`;
    }
    if (m.platBkChk) {
      const k = m.platBkChk;
      h += `<tr><td>施工平台托架<br><small>□${k.H}×${k.B}×${k.t}t 懸臂（公司圖塊），F<sub>y</sub> = ${k.Fy} MPa</small></td><td>M = w·L²/2 + P<sub>r</sub>·h、V = w·L<br><small>護欄 P<sub>r</sub> = 75 kgf 作用於立桿 h = ${k.hr}（營造安全衛生設施標準第 20 條）：P<sub>r</sub>·h = ${fmt(k.Mr, 3)} kN·m；w = q·s = ${fmt(k.q, 2)} kPa × ${fmt(k.s, 0)} = ${fmt(k.w, 2)} kN/m；L = ${k.Lc}（擋塊面至托架端，保守全長均布）</small></td><td colspan="5">M = ${fmt(k.Mq, 3)} + ${fmt(k.Mr, 3)} = ${fmt(k.M, 3)} kN·m：f<sub>b</sub> = ${fmt(k.fb, 1)} / 0.6F<sub>y</sub> ${fmt(k.Fb, 0)} MPa ${pct(k.rb)}；V = ${fmt(k.V, 2)} kN：f<sub>v</sub> = ${fmt(k.fv, 1)} / 0.4F<sub>y</sub> ${fmt(k.Fv, 0)} MPa ${pct(k.rv)}<br>δ = wL⁴/8EI = ${fmt(k.dl, 2)} / L/${k.deflRatio} = ${fmt(k.da, 2)} mm ${pct(k.rd)}<small>（S = ${fmt(k.Sx / 1e3, 1)}×10³ mm³、I = ${fmt(k.I / 1e4, 1)}×10⁴ mm⁴、A<sub>w</sub> = ${fmt(k.Aw, 0)} mm²）</small></td><td>${TAG[st(k.ratio)]}</td></tr>`;
    }
    if (m.platChk) {
      const k = m.platChk;
      h += `<tr><td>施工平台托架插銷<br><small>六角頭插銷 Ø${k.dia} ${k.mat} ×${k.n}／托架，雙剪</small></td><td>F = √(V² + (M/a)²)<br><small>力偶由插銷與擋塊下緣承壓構成，a = 托架高/2 = ${k.arm} mm</small></td><td colspan="5">F = √(${fmt(k.V, 2)}² + ${fmt(k.Hp, 2)}²) = ${fmt(k.F, 2)} kN：插銷雙剪 2V<sub>a</sub> = ${fmt(k.Vd, 1)} kN ${pct(k.r1)}；蜂巢鋼腹板承壓 2×1.2F<sub>u</sub>·d·t = ${fmt(k.Rb, 1)} kN ${pct(k.r2)}</td><td>${TAG[st(k.ratio)]}</td></tr>`;
    }
    if (m.platRailChk) {
      const k = m.platRailChk;
      h += `<tr><td>護欄桿柱<br><small>鋼管 ${k.spec}，F<sub>y</sub> = ${k.Fy} MPa</small></td><td>M = P·h、τ = 2V/A<br><small>P = 75 kgf = ${fmt(k.Pr, 3)} kN 作用於 h = ${k.hr} mm（營造安全衛生設施標準第 20 條）</small></td><td colspan="5">M = ${fmt(k.M, 3)} kN·m：f<sub>b</sub> = M/Z = ${fmt(k.fb, 1)} / 0.6F<sub>y</sub> ${fmt(k.Fb, 1)} MPa ${pct(k.rb)}；τ = ${fmt(k.fv, 2)} / ${fmt(k.Fv, 1)} MPa ${pct(k.rv)}<br><small>Z = ${fmt(k.Z / 1e3, 2)} cm³、A = ${fmt(k.A / 100, 2)} cm²；頂端撓度 PL³/3EI = ${fmt(k.dl, 1)} mm（參考）</small></td><td>${TAG[st(k.ratio)]}</td></tr>`;
    }
    if (m.platPlankChk) {
      const k = m.platPlankChk;
      h += `<tr><td>踏板<br><small>${k.w}×${k.t}t，簡支於托架間</small></td><td>M = wL²/8、δ = 5wL⁴/384EI<br><small>w = q × ${k.w} = ${fmt(k.wp, 3)} kN/m，L = 托架間距 ${fmt(k.L, 0)}；Z<sub>b</sub> = ${fmt(k.Z / 1e3, 2)} cm³、I = ${fmt(k.I / 1e4, 2)} cm⁴（公司計算書）</small></td><td colspan="5">f<sub>b</sub> = ${fmt(k.fb, 1)} / 0.6F<sub>y</sub> ${fmt(k.Fb, 1)} MPa ${pct(k.rb)}；δ = ${fmt(k.dl, 2)} / ${k.da} mm ${pct(k.rd)}</td><td>${TAG[st(k.ratio)]}</td></tr>`;
    }
    if (m.weld) {
      const w = m.weld;
      h += `<tr><td>螺桿焊接（單面）<br><small>內端焊牆內鋼筋（不列入計算書）</small></td><td>${w.capIn > 0 ? '容許拉力（輸入）' : `角焊 ${w.nW} 道 × ${fmt(w.Lw, 0)} mm，焊腳 ${fmt(w.a, 0)} mm`}</td>
        <td colspan="5">T = ${fmt(w.T, 2)} kN（同繫桿拉力）／容許 R<sub>a</sub> = ${w.capIn > 0 ? `${fmt(w.Ra, 1)} kN（輸入）` : `${fmt(w.fv, 0)} × 0.707 × ${fmt(w.a, 0)} × ${fmt(w.Lw, 0)} × ${w.nW} = ${fmt(w.Ra, 1)} kN`}　${pct(w.ratio)}${m.emb ? `<br><small>螺桿 L${m.L.tieLen}，伸入牆內約 ${Math.round(m.emb.emb)} mm</small>` : ''}</td><td>${TAG[st(w.ratio)]}</td></tr>`;
    }
    h += '</tbody>';
    $('chkTable').innerHTML = h;
    $('badge').textContent = OVERALL[m.overall]; $('badge').className = `badge ${m.overall}`;
    $('ruleTable').innerHTML = `<thead><tr><th>類別</th><th>項目</th><th>說明</th><th>判定</th></tr></thead><tbody>${
      m.rules.map((r) => `<tr class="${r.status}"><td>${r.group}</td><td>${esc(r.label)}</td><td>${esc(r.detail)}</td><td>${TAG[r.status]}</td></tr>`).join('')}</tbody>`;
    const b = A.bom(m, readProject().qty);
    $('bomTable').innerHTML = `<thead><tr><th>材料</th><th>規格</th><th>每座數量</th><th>總數量（× ${b.nQty} 座）</th><th>備註</th></tr></thead><tbody>${
      b.items.map((it) => `<tr><td>${esc(it.name)}</td><td>${specHtml(it.spec)}</td><td>${it.qty} ${it.unit}</td><td><b>${it.total}</b> ${typeof it.total === 'number' ? it.unit : ''}</td><td class="l">${esc(it.note)}</td></tr>`).join('')}</tbody>`;
  }

  // ------------------------------------------------------------ 修改操作
  const H = () => model.L.H;
  const curPriZ = () => (ov.priZ ? ov.priZ : (ov.priZ = [...model.L.priZ]));
  const curSec = () => (ov.sec ? ov.sec : (ov.sec = { pieces: [...model.L.sec.pieces], starts: [...model.L.sec.starts] }));
  const syncFaces = () => !model.isWall && $('syncXY') ? $('syncXY').checked : !model.isWall && Math.abs(model.L.faces[0].width - model.L.faces[1].width) < 1;
  const curSecX = (fk) => {
    ov.secX = ov.secX || {};
    if (!ov.secX[fk]) ov.secX[fk] = [...model.L.faces.find((f) => f.key === fk).secX];
    return ov.secX[fk];
  };
  function setSecX(fk, arr) {
    ov.secX = ov.secX || {};
    ov.secX[fk] = arr.map(Math.round).sort((a, b) => a - b);
    if (syncFaces()) model.L.faces.forEach((f) => { if (f.key !== fk && Math.abs(f.width - model.L.faces.find((g) => g.key === fk).width) < 1) ov.secX[f.key] = [...ov.secX[fk]]; });
  }

  // 牆模：上頂樑列高 wSecZ、直立蜂巢鋼位置 priX、螺桿高度 tieZ
  const curW = (key, src) => (ov[key] ? ov[key] : (ov[key] = [...model.L[src]]));
  const W_ = { wsec: ['wSecZ', 'secZ', 10], wpri: ['priX', 'priX', 10], wtie: ['tieZ', 'tieZ', 10] };
  /** 牆螺桿高度：避開蜂巢鋼加勁板／封板（中心距 ≥ 40），取最近之可行位置 */
  function snapTie(z) {
    const obst = model.L.priObst || [], rr = model.L.tieClear || 18.5;
    const ok = (v) => obst.every((o) => Math.abs(o.z - v) >= o.t / 2 + rr);
    for (let d = 0; d < 300; d += 5) { if (ok(z + d)) return z + d; if (ok(z - d)) return z - d; }
    return z;
  }
  function wSet(k, v) {
    const [key, src] = W_[k], a = curW(key, src), lim = k === 'wpri' ? model.L.B : model.L.H;
    a[sel.i] = Math.round(Math.min(Math.max(+v, 0), lim) / 5) * 5;
    if (k === 'wtie') a[sel.i] = snapTie(a[sel.i]);
    const val = a[sel.i]; a.sort((x, y) => x - y); sel = { ...sel, i: a.indexOf(val) };
  }
  const ACT = {
    wSet(v) { wSet(sel.k, v); update(); },
    wMove(d) { const [key, src] = W_[sel.k]; const a = curW(key, src); wSet(sel.k, a[sel.i] + d); update(); },
    wAdd(where) {
      const [key, src] = W_[sel.k], a = curW(key, src), i = sel.i, lim = sel.k === 'wpri' ? model.L.B : model.L.H;
      const nb = where === 'next' ? (i < a.length - 1 ? a[i + 1] : lim) : (i > 0 ? a[i - 1] : 0);
      const nv = Math.round((a[i] + nb) / 2 / 5) * 5;
      a.push(nv); a.sort((x, y) => x - y); sel = { ...sel, i: a.indexOf(nv) }; update();
    },
    wDel() { const [key, src] = W_[sel.k], a = curW(key, src); if (a.length <= (sel.k === 'wsec' ? 2 : 1)) return; a.splice(sel.i, 1); sel = null; update(); },
    wEven() {
      const [key, src] = W_[sel.k], a = curW(key, src), n = a.length;
      if (n < 3) return;
      if (sel.k === 'wsec') {
        // 保留上下緣及夾板水平接縫之上頂樑列，其餘於固定點間等分
        const J = model.L.faces[0].grid.jointZ;
        const fixed = a.filter((z, i) => i === 0 || i === n - 1 || J.some((j) => Math.abs(j - z) <= 30));
        const out = [];
        for (let k = 1; k < fixed.length; k++) { const c = a.filter((z) => z > fixed[k - 1] + 0.5 && z < fixed[k] - 0.5).length + 1; for (let q = 0; q < c; q++) out.push(Math.round(fixed[k - 1] + ((fixed[k] - fixed[k - 1]) * q) / c)); }
        out.push(fixed[fixed.length - 1]);
        ov[key] = out;
      } else { const lo = a[0], hi = a[n - 1]; for (let k = 0; k < n; k++) a[k] = Math.round((lo + ((hi - lo) * k) / (n - 1)) / 5) * 5; }
      update();
    },
    auto() { snapshot(); ov = {}; sel = null; update(); },
    priSet(v) { const z = curPriZ(); z[sel.i] = A.r10(Math.min(Math.max(v, 0), H())); reorderPri(); update(); },
    priMove(d) { const z = curPriZ(); z[sel.i] = A.r10(Math.min(Math.max(z[sel.i] + d, 0), H())); reorderPri(); update(); },
    priAdd(where) {
      const z = curPriZ(), i = sel.i, cur = z[i];
      const nb = where === 'above' ? (i < z.length - 1 ? z[i + 1] : H()) : (i > 0 ? z[i - 1] : 0);
      const nz = A.r10((cur + nb) / 2);
      z.push(nz); z.sort((a, b) => a - b); sel = { k: 'pri', i: z.indexOf(nz) }; update();
    },
    priDel() { const z = curPriZ(); if (z.length <= 1) return; z.splice(sel.i, 1); sel = null; update(); },
    priEven() {
      const z = curPriZ(), n = z.length;
      if (n < 3) return;
      const a = z[0], b = z[n - 1];
      for (let k = 0; k < n; k++) z[k] = A.r10(a + ((b - a) * k) / (n - 1));
      update();
    },
    pieceLen(p, v) { const s = curSec(); s.pieces[p] = +v; update(); },
    pieceStart(p, v) { const s = curSec(); if (p > 0) s.starts[p] = Math.round(+v); update(); },
    pieceAdd() {
      const s = curSec(), n = s.pieces.length, top = s.starts[n - 1] + s.pieces[n - 1];
      const len = M.TOPBEAM_LENGTHS[0];
      s.pieces.push(len); s.starts.push(Math.max(0, top - 800)); update();
    },
    pieceDel() { const s = curSec(); if (s.pieces.length <= 1) return; s.pieces.pop(); s.starts.pop(); sel = sel && sel.k === 'sec' ? { ...sel, p: 0 } : sel; update(); },
    braceLevel(v) { ov.braceZ = +v; update(); },
    braceAuto() { delete ov.braceZ; update(); },
    lineSet(v) { const a = [...curSecX(sel.face)]; a[sel.j] = Math.round(+v); setSecX(sel.face, a); const nv = Math.round(+v); sel.j = ov.secX[sel.face].indexOf(nv); update(); },
    lineDel() { const a = [...curSecX(sel.face)]; if (a.length <= 2) return; a.splice(sel.j, 1); setSecX(sel.face, a); sel = null; update(); },
    lineAdd() {
      const a = [...curSecX(sel.face)];
      let gi = 1;
      for (let i = 1; i < a.length; i++) if (a[i] - a[i - 1] > a[gi] - a[gi - 1]) gi = i;
      const nx = Math.round((a[gi] + a[gi - 1]) / 2);
      a.push(nx); setSecX(sel.face, a); sel = { k: 'secline', face: sel.face, j: ov.secX[sel.face].indexOf(nx) }; update();
    },
    lineEven() {
      // 保留夾板接縫及兩端次墊條，其餘於相鄰固定點間等分（支數不變）
      const f = model.L.faces.find((x) => x.key === sel.face);
      const a = [...curSecX(sel.face)];
      const fixed = a.filter((x, i) => i === 0 || i === a.length - 1 || f.grid.jointX.some((j) => Math.abs(j - x) <= 30));
      const out = [];
      for (let k = 1; k < fixed.length; k++) {
        const n = a.filter((x) => x > fixed[k - 1] + 0.5 && x < fixed[k] - 0.5).length + 1;
        for (let q = 0; q < n; q++) out.push(fixed[k - 1] + ((fixed[k] - fixed[k - 1]) * q) / n);
      }
      out.push(fixed[fixed.length - 1]);
      setSecX(sel.face, out); update();
    },
  };
  function reorderPri() {
    const z = ov.priZ, v = z[sel.i];
    z.sort((a, b) => a - b);
    sel = { k: 'pri', i: z.indexOf(v) };
  }
  /** 修改輸入欄位（更換構件） */
  function setField(id, value) {
    const el = $(id);
    el.value = value;
    fromPanel = true;
    try { el.dispatchEvent(new Event('change', { bubbles: true })); } finally { fromPanel = false; }
  }

  // ------------------------------------------------------------ 修改面板
  const opt = (items, v) => items.map(([k, t]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${t}</option>`).join('');
  function renderPanel() {
    const m = model, L = m.L, inp = m.inp;
    let title = '配置修改', h = '';
    const secTypeSel = `<label>次墊條斷面<select data-field="secType">${opt(M.SECONDARY_OPTIONS.map((o) => [o.key, o.label]), inp.secType)}</select></label>`
      + (m.secOpt.tube ? `<label>管厚<select data-field="secThk">${opt(M.TUBE_THICKNESS[m.secOpt.tube].map((t) => [t, t.toFixed(1) + ' mm']), m.secThk)}</select></label>` : '');
    const lType = !m.isWall && inp.tieMode === 'corner';
    const priTypeSel = `<label>主墊條斷面（全部層）<select data-field="priType">${opt(M.PRIMARY_OPTIONS.filter((o) => !lType || o.key === 'BaseBeam').map((o) => [o.key, o.label]), inp.priType)}</select></label>`;
    const itemRow1 = (k) => { const it = m.items.find((x) => x.key === k); return it ? `<div class="pstat">${it.label}使用率 <b class="pct ${it.status}">${fmt(it.ratio * 100, 0)}%</b> ${TAG[it.status]}<small>（${it.ctrl}控制）</small></div>` : ''; };
    const itemRow = (k) => itemRow1(k) + (k === 'primary' ? itemRow1('primarySplice') : '');
    if (!sel && L.wall) {
      h += `<p class="hint">牆模：上頂樑橫放、蜂巢鋼直立、螺桿沿蜂巢鋼上下排列。點選立面圖上的構件修改：上頂樑列可上下拖曳（分段可左右拖曳調整搭接）、直立蜂巢鋼可左右拖曳、螺桿可上下拖曳。</p>`;
      h += `<h4>螺桿高度（每支蜂巢鋼 ${L.levels} 支）</h4><table class="ptable"><thead><tr><th>#</th><th>距底 z</th><th>下方間距</th><th>負擔高</th><th>p (kPa)</th><th>拉力使用率</th></tr></thead><tbody>${
        m.levelInfo.slice().reverse().map((li) => `<tr data-sel-w="wtie:${li.i}"><td>${li.i + 1}</td><td>${Math.round(li.z)}</td><td>${Math.round(li.below)}</td><td>${Math.round(li.trib)}</td><td>${fmt(li.p, 1)}</td><td><span class="pct ${li.status}">${fmt(li.ratio * 100, 0)}%</span></td></tr>`).join('')}</tbody></table>`;
      h += `<h4>直立蜂巢鋼（每面 ${L.priX.length} 支）</h4><table class="ptable"><thead><tr><th>#</th><th>距牆端 x</th><th>左側間距</th><th>負擔寬</th><th>使用率</th></tr></thead><tbody>${
        m.priInfo.map((pi) => `<tr data-sel-w="wpri:${pi.i}"><td>${pi.i + 1}</td><td>${Math.round(pi.x)}</td><td>${Math.round(pi.left)}</td><td>${Math.round(pi.trib)}</td><td><span class="pct ${pi.status}">${fmt(pi.ratio * 100, 0)}%</span></td></tr>`).join('')}</tbody></table>`;
      h += `<h4>上頂樑（每面 ${L.secZ.length} 列）</h4><p>距底 ${L.secZ.map(Math.round).join('、')} mm<br>分段（由左至右）：${L.sec.pieces.map((q, i) => `TB${q}（${Math.round(L.sec.starts[i])}～${Math.round(L.sec.starts[i] + q)}）`).join('、')}</p>`;
      if (L.units) h += `<h4>系統模單元</h4><p>每面 ${L.unitList.map((w) => (w / 1000).toFixed(2)).join(' + ')} m；緊結鋼管 ${L.pipeZ.length} 層（距底 ${L.pipeZ.map(Math.round).join('、')}）</p>`;
    } else if (!sel) {
      h += `<p class="hint">點選立面圖或平面圖上的構件以修改。主墊條可直接上下拖曳；次墊條上段可上下拖曳調整搭接位置、左右拖曳調整位置。</p>`;
      h += `<h4>主墊條高程（${L.levels} 層）</h4><table class="ptable"><thead><tr><th>#</th><th>距底 z</th><th>下方間距</th><th>負擔寬</th><th>p (kPa)</th><th>使用率</th></tr></thead><tbody>${
        m.levelInfo.slice().reverse().map((li) => `<tr data-sel-pri="${li.i}"><td>${li.i + 1}</td><td>${Math.round(li.z)}</td><td>${Math.round(li.below)}</td><td>${Math.round(li.trib)}</td><td>${fmt(li.p, 1)}</td><td><span class="pct ${li.status}">${fmt(li.ratio * 100, 0)}%</span></td></tr>`).join('')}</tbody></table>`;
      h += `<div class="btns"><button type="button" data-act="priEven" title="保留最上、最下層，中間各層等分">中間層等分</button></div>`;
      if (m.secondary.lengths) h += `<h4>上頂樑分段</h4><p>${L.sec.pieces.map((p, i) => `第 ${i + 1} 段 TB${p}（${Math.round(L.sec.starts[i])}～${Math.round(L.sec.starts[i] + p)}）`).join('<br>')}</p>`;
    } else if (sel.k === 'wpri' && L.units) {
      const pi = m.priInfo[sel.i], u = L.units.find((v) => v.bbX.some((x) => Math.abs(x - pi.x) < 0.5));
      title = `直立蜂巢鋼 第 ${sel.i + 1} 支`;
      h += `<p>距左端 x = ${Math.round(pi.x)} mm，屬 ${(u.w / 1000).toFixed(2)} m 單元（TB${u.tb}，蜂巢鋼 ${u.n} 支 @ ${u.s}）。</p>
        <p class="hint">系統模單元之直立蜂巢鋼位置由單元制式決定，不可個別移動；可更換主要單元寬或混凝土類型。</p>
        <label>單元組合（手動，空白 = 全用單元寬）<input type="text" data-field="unitList" value="${esc(inp.unitList || '')}" placeholder="例：2.44+2.44+1.22" /></label>
        <label>單元寬<select data-field="unitW">${opt([['2440', '2.44 m（TB2400）'], ['1220', '1.22 m（TB1200）'], ['3050', '3.05 m（TB3000）'], ['3660', '3.66 m（TB3600）']], String(inp.unitW))}</select></label>
        <label>混凝土／直立蜂巢鋼間距<select data-field="unitType">${opt([['rc', '一般 RC：1.7 m'], ['scc', 'SCC 自充填：0.85 m']], inp.unitType)}</select></label>
        <table class="ptable kv"><tr><td>負擔寬度</td><td>${Math.round(pi.trib)} mm</td></tr><tr><td>本支蜂巢鋼</td><td><span class="pct ${pi.status}">${fmt(pi.ratio * 100, 0)}%</span> ${TAG[pi.status]}</td></tr></table>
        ${priTypeSel}${itemRow('primary')}${itemRow('priCantilever')}${itemRow('secondary')}${itemRow('cantilever')}
        ${m.rules.filter((r) => r.group === '牆模單元').map((r) => `<div class="pstat">${esc(r.label)} ${TAG[r.status]}<br><small>${esc(r.detail)}</small></div>`).join('')}`;
    } else if (sel.k === 'wsec' || sel.k === 'wpri' || sel.k === 'wtie') {
      const k = sel.k, nm = { wsec: '上頂樑列', wpri: '直立蜂巢鋼', wtie: '螺桿列' }[k];
      const arr = k === 'wsec' ? L.secZ : k === 'wpri' ? L.priX : L.tieZ;
      const v = arr[sel.i], axis = k === 'wpri' ? '距牆端 x' : '距模板底 z';
      const nbA = sel.i < arr.length - 1 ? arr[sel.i + 1] - v : (k === 'wpri' ? L.B : L.H) - v, nbB = sel.i ? v - arr[sel.i - 1] : v;
      title = `${nm} 第 ${sel.i + 1} ${k === 'wpri' ? '支' : '列'}`;
      const [lt, gt] = k === 'wpri' ? ['◀', '▶'] : ['▼', '▲'];
      h += `<label>${axis} (mm)<input type="number" step="5" data-act-input="wSet" value="${Math.round(v)}" /></label>
        <div class="btns"><button type="button" data-act="wMove" data-v="-50">${lt} 50</button><button type="button" data-act="wMove" data-v="-10">${lt} 10</button><button type="button" data-act="wMove" data-v="10">${gt} 10</button><button type="button" data-act="wMove" data-v="50">${gt} 50</button></div>
        <div class="btns"><button type="button" data-act="wAdd" data-v="next">＋ ${k === 'wpri' ? '右側' : '上方'}加一${k === 'wpri' ? '支' : '列'}</button><button type="button" data-act="wAdd" data-v="prev">＋ ${k === 'wpri' ? '左側' : '下方'}加一${k === 'wpri' ? '支' : '列'}</button><button type="button" class="danger" data-act="wDel">刪除</button><button type="button" data-act="wEven">${k === 'wsec' ? '等分（保留接縫）' : '中間等分'}</button></div>
        <table class="ptable kv"><tr><td>${k === 'wpri' ? '左側間距' : '下方間距'}</td><td>${Math.round(nbB)} mm</td></tr><tr><td>${k === 'wpri' ? '右側間距' : '上方間距'}</td><td>${Math.round(nbA)} mm</td></tr>`;
      if (k === 'wpri') { const pi = m.priInfo[sel.i]; h += `<tr><td>負擔寬度</td><td>${Math.round(pi.trib)} mm</td></tr><tr><td>本支蜂巢鋼</td><td><span class="pct ${pi.status}">${fmt(pi.ratio * 100, 0)}%</span> ${TAG[pi.status]}</td></tr></table>${priTypeSel}${itemRow('primary')}${itemRow('priCantilever')}${itemRow('secondary')}${itemRow('cantilever')}`; }
      else if (k === 'wtie') { const li = m.levelInfo[sel.i]; h += `<tr><td>負擔高度</td><td>${Math.round(li.trib)} mm</td></tr><tr><td>局部側壓 p</td><td>${fmt(li.p, 1)} kPa</td></tr><tr><td>拉力</td><td>${fmt(li.tie, 2)} kN <span class="pct ${li.status}">${fmt(li.ratio * 100, 0)}%</span></td></tr></table><p class="hint">螺桿穿過蜂巢鋼中央 50 mm 縫，須閃過縫內加勁板（${M.BASEBEAM_SLOT.stiffNote}）及續接封板 10 mm：中心距 ≥ 板厚/2 + 螺桿半徑 + 10 mm，拖曳或輸入時自動避開；兩端以${m.tieOpt && m.tieOpt.plate ? `盤帽 ${m.tieOpt.plate.code}` : '盤帽'}鎖固；須避開上頂樑列（中心距 ≥ 60 mm）；最下支建議距底 ${inp.botMin}～${inp.botMax} mm。</p>${itemRow('tie')}${itemRow('primary')}${itemRow('priCantilever')}`; }
      else {
        h += `</table><p class="hint">夾板水平接縫：${L.faces[0].grid.jointZ.map(Math.round).join('、') || '無'} mm（接縫處必須有上頂樑列）。</p>`;
        if (L.units) h += `<p class="hint">系統模單元：每單元上頂樑 ${[...new Set(L.units.map((u) => 'TB' + u.tb))].join('、')} 橫放（單元內不搭接）。</p>`;
        else if (m.secondary.lengths) {
          const sc = L.sec;
          h += `<h4>上頂樑分段（全部列同步，由左至右）</h4><table class="ptable"><thead><tr><th>段</th><th>長度</th><th>起點 x</th><th>終點</th></tr></thead><tbody>${
            sc.pieces.map((q, i) => `<tr class="${+sel.p === i ? 'on' : ''}"><td>${i + 1}</td><td><select data-act-input="pieceLen" data-p="${i}">${opt(M.TOPBEAM_LENGTHS.map((l) => [l, 'TB' + l]), q)}</select></td><td>${i ? `<input type="number" step="50" data-act-input="pieceStart" data-p="${i}" value="${Math.round(sc.starts[i])}" />` : '0'}</td><td>${Math.round(sc.starts[i] + q)}</td></tr>`).join('')}</tbody></table>
            <div class="btns"><button type="button" data-act="pieceAdd">＋ 加一段</button><button type="button" class="danger" data-act="pieceDel" ${sc.pieces.length <= 1 ? 'disabled' : ''}>刪除最右段</button></div>
            <p class="hint">上頂樑不可對接，須並排搭接；每個搭接段內須有 2 支直立蜂巢鋼整寬壓住。</p>`;
          m.rules.filter((r) => r.group === '上頂樑搭接').forEach((r) => { h += `<div class="pstat">${esc(r.label)} ${TAG[r.status]}<br><small>${esc(r.detail)}</small></div>`; });
        }
        h += secTypeSel + itemRow('secondary') + itemRow('cantilever') + itemRow('plywood');
      }
    } else if (sel.k === 'pri') {
      const li = m.levelInfo[sel.i];
      title = `主墊條 第 ${sel.i + 1} 層`;
      h += `<label>距模板底 z (mm)<input type="number" step="10" data-act-input="priSet" value="${Math.round(li.z)}" /></label>
        <div class="btns"><button type="button" data-act="priMove" data-v="-50">▼ 50</button><button type="button" data-act="priMove" data-v="-10">▼ 10</button><button type="button" data-act="priMove" data-v="10">▲ 10</button><button type="button" data-act="priMove" data-v="50">▲ 50</button></div>
        <div class="btns"><button type="button" data-act="priAdd" data-v="above">＋ 上方加一層</button><button type="button" data-act="priAdd" data-v="below">＋ 下方加一層</button><button type="button" class="danger" data-act="priDel" ${L.levels <= 1 ? 'disabled' : ''}>刪除此層</button></div>
        <table class="ptable kv"><tr><td>下方間距</td><td>${Math.round(li.below)} mm</td></tr><tr><td>上方間距</td><td>${Math.round(li.above)} mm</td></tr>
        <tr><td>負擔寬度</td><td>${Math.round(li.trib)} mm</td></tr><tr><td>局部側壓 p</td><td>${fmt(li.p, 1)} kPa</td></tr><tr><td>本層主墊條</td><td><span class="pct ${A.statusOf(li.chk.ratio, m.warn)}">${fmt(li.chk.ratio * 100, 0)}%</span> ${TAG[A.statusOf(li.chk.ratio, m.warn)]}</td></tr>
        <tr><td>本層繫桿</td><td>${fmt(li.tie, 2)} kN ${m.tieCap ? `<span class="pct ${A.statusOf(li.tieRatio, m.warn)}">${fmt(li.tieRatio * 100, 0)}%</span>` : ''}</td></tr></table>
        <p class="hint">上下層間距 = 次墊條跨距（底部容許 ${Math.round(m.s2max)} mm${m.variable ? `，上段依實際側壓放大，上限 ${m.s2cap} mm` : ''}）；端部容許懸臂：底部 ${Math.round(m.aBot)}、頂部 ${Math.round(m.aTop)} mm。</p>${priTypeSel}${itemRow('primary')}${itemRow('secondary')}${itemRow('cantilever')}`;
    } else if (sel.k === 'pritype') {
      title = '主墊條';
      h += priTypeSel + itemRow('primary') + itemRow('tie') + `<p class="hint">點選立面圖中的主墊條可調整各層高度、增減層數。</p>`;
    } else if (sel.k === 'sec' || sel.k === 'secline') {
      const f = L.faces.find((x) => x.key === sel.face);
      title = `次墊條 #${sel.j + 1}${L.faces.length > 1 ? `（${f.label}）` : ''}`;
      const sameW = !m.isWall && Math.abs(L.faces[0].width - L.faces[1].width) < 1;
      h += `<label>位置 x（距面板左緣，mm）<input type="number" step="5" data-act-input="lineSet" value="${Math.round(f.secX[sel.j])}" /></label>
        ${sameW ? `<label class="chk"><input type="checkbox" id="syncXY" checked /> X、Y 向面同步修改（四面配置相同）</label>` : ''}
        <div class="btns"><button type="button" data-act="lineAdd">＋ 於最大間距加一支</button><button type="button" class="danger" data-act="lineDel">刪除此支</button><button type="button" data-act="lineEven">等分（保留接縫）</button></div>
        <p class="hint">夾板垂直接縫：${f.grid.jointX.map(Math.round).join('、') || '無'} mm（接縫處必須有次墊條）。</p>`;
      if (m.secondary.lengths) {
        const s = L.sec;
        h += `<h4>上頂樑分段（全部次墊條同步）</h4><table class="ptable"><thead><tr><th>段</th><th>長度</th><th>起點 z</th><th>頂端</th></tr></thead><tbody>${
          s.pieces.map((p, i) => `<tr class="${sel.k === 'sec' && +sel.p === i ? 'on' : ''}"><td>${i + 1}</td><td><select data-act-input="pieceLen" data-p="${i}">${opt(M.TOPBEAM_LENGTHS.map((l) => [l, 'TB' + l]), p)}</select></td>
          <td>${i ? `<input type="number" step="50" data-act-input="pieceStart" data-p="${i}" value="${Math.round(s.starts[i])}" />` : '0'}</td><td>${Math.round(s.starts[i] + p)}</td></tr>`).join('')}</tbody></table>
          <div class="btns"><button type="button" data-act="pieceAdd">＋ 加一段</button><button type="button" class="danger" data-act="pieceDel" ${s.pieces.length <= 1 ? 'disabled' : ''}>刪除最上段</button></div>
          <p class="hint">上頂樑不可對接，須並排搭接；每個搭接段內須有 2 排主墊條整寬壓住。</p>`;
        m.rules.filter((r) => r.group === '上頂樑搭接').forEach((r) => { h += `<div class="pstat">${esc(r.label)} ${TAG[r.status]}<br><small>${esc(r.detail)}</small></div>`; });
      }
      h += secTypeSel + itemRow('secondary') + itemRow('cantilever') + itemRow('plywood');
    } else if (sel.k === 'ply') {
      title = '合板';
      h += `<label>尺寸<select data-field="plySize">${opt(M.PLYWOOD_SIZES.map((s) => [s.key, s.label]), inp.plySize)}</select></label>
        <label>厚度<select data-field="plyThk">${opt(M.PLYWOOD_THICKNESS.map((t) => [t, t + ' mm']), inp.plyThk)}</select></label>
        <label>擺放<select data-field="plyOrient">${opt([['vertical', '直放'], ['horizontal', '橫放']], inp.plyOrient)}</select></label>
        <label>容許值依據<select data-field="plyBasis">${opt([['default', '預設（Fb 140、Fv 12、E 70,000）'], ['code', '木構造規範'], ['custom', '自訂']], inp.plyBasis)}</select></label>
        ${inp.plyBasis === 'code' ? `<label>等級<select data-field="plyGrade">${opt([['A', 'A'], ['B', 'B'], ['C', 'C']], inp.plyGrade)}</select></label>` : ''}
        <p class="hint">${plyAllowTxt(m)}</p>
        <p class="hint">更換尺寸、厚度或方向會改變面板分割，手動修改之配置將重設為自動配置。</p>${itemRow('plywood')}`;
    } else if (sel.k === 'tie') {
      title = '繫桿';
      h += `<label>繫桿<select data-field="tieType">${opt(TIE_ITEMS, inp.tieType)}</select></label>
        <label>盤帽<select data-field="nutType">${opt([['WN-92P', 'WN-92P'], ['WN-94', 'WN-94']], inp.nutType)}</select></label>
        ${inp.tieType === 'custom' ? `<label>自訂容許拉力 (kN)<input type="number" data-field="tieCap" value="${inp.tieCap || ''}" /></label>` : ''}
        ${m.isWall ? '' : `<label>柱箍繫桿位置<select data-field="tieMode">${opt([['outside', '柱外（螺桿走柱外）'], ['inside', '柱內（穿柱＋PVC 套管）'], ['corner', 'L 型（角隅斜拉；限蜂巢鋼）']], inp.tieMode)}</select></label>`}
        ${m.corner && m.cornerTxt ? `<p class="hint">${m.cornerTxt}</p>` : ''}${m.isWall || inp.tieMode !== 'outside' ? `<label>繫桿最大水平間距 s₃ (mm)<input type="number" step="50" data-field="s3" value="${inp.s3}" /></label>` : ''}
        ${L.tieMode === 'inside' ? `<p class="hint">穿柱螺桿距柱角：X 向 ${L.tieX.map(Math.round).join('、')}；Y 向 ${L.tieY.map(Math.round).join('、')} mm（自動避開上頂樑）。</p>` : ''}
        ${m.tieOpt ? `<p class="hint">安全荷重 = ${m.tieOpt.plate ? `min(螺桿 ${m.tieOpt.rod.toLocaleString()}, 盤帽 ${m.tieOpt.plate.code} ${m.tieOpt.thread} Ø${m.tieOpt.dia} ${m.tieOpt.plate.safe.toLocaleString()})` : `螺桿 ${m.tieOpt.rod.toLocaleString()}`} = ${m.tieOpt.safeKgf.toLocaleString()} kgf${m.tieOpt.byNut ? '（受盤帽控制）' : ''}${m.tieOpt.swapped ? `；⚠ ${inp.nutType} 無此規格，改用 ${m.tieOpt.plate.code}` : ''}。盤帽與螺桿須同為珠牙或同為鋼筋牙。</p>` : ''}
        <p>拉力 T = ${fmt(m.res.tie.force, 2)} kN（${esc(m.res.tie.label || '最大負擔層')}），容許 ${fmt(m.tieCap, 1)} kN</p>${itemRow('tie')}
        ${m.rules.filter((r) => r.group === '繫桿').map((r) => `<div class="pstat">${esc(r.label)} ${TAG[r.status]}<br><small>${esc(r.detail)}</small></div>`).join('')}`;
    } else if (sel.k === 'brace') {
      const b = m.brace;
      title = m.isWall ? '牆模斜撐' : '柱角斜撐';
      h += `<label>斜撐型式<select data-field="braceType">${opt([['auto', '依高度自動'], ['none', '不設'], ['adj', '可調斜撐桿'], ['bb', '蜂巢鋼斜撐']], inp.braceType)}</select></label>`;
      if (b) {
        h += `<label>${b.wall ? '上端高度（接直立蜂巢鋼）' : '上端接主墊條層'}<select data-act-input="braceLevel">${b.cands.filter((c) => !b.wall || c.adj || c.bb || (b.top && c.z === b.z)).slice().reverse().map((c) => `<option value="${c.z}" ${b.top && c.z === b.z ? 'selected' : ''}>${b.wall ? '' : `第 ${c.i + 1} 層 `}z=${Math.round(c.z)}（${Math.round(c.z / L.H * 100)}%）L=${(c.len / 1000).toFixed(2)} m ${c.adj ? '可調' : ''}${c.bb ? (c.adj ? '／' : '') + '蜂巢鋼' : ''}${c.adj || c.bb ? '' : '超出範圍'}</option>`).join('')}</select></label>
          <div class="btns"><button type="button" data-act="braceAuto" ${b.manual ? '' : 'disabled'}>自動選層</button></div>
          <label>斜撐水平距 (mm，空白＝依夾角)<input type="number" step="100" min="0" data-field="braceD" value="${inp.braceD || ''}" placeholder="依夾角" /></label>
          <label>斜撐與地面夾角 (°)${inp.braceD ? '（指定水平距時不使用）' : ''}<input type="number" step="5" min="40" max="70" data-field="braceAng" value="${inp.braceAng}" ${inp.braceD ? 'disabled' : ''} /></label>
          <p class="hint">可在立面圖上左右拖曳斜撐底座設定水平距。</p>
          ${b.wall ? `${L.oneSide ? '<p class="hint">單面牆模：斜撐只設於模板側。</p>' : `<label>撐斜撐側<select data-field="braceSides">${opt([['1', '單側'], ['2', '雙側']], String(inp.braceSides))}</select></label>`}
            <label>每排斜撐支數<select data-field="braceRowN">${opt([['1', '1 支'], ['2', '2 支']], String(inp.braceRowN))}</select></label><p class="hint">${L.units ? '每單元 2 排（單元兩端蜂巢鋼）' : '取直立蜂巢鋼位置'}，距左端 ${b.x.map(Math.round).join('、')} mm；每排 ${b.perRow} 支，共 ${b.n * b.perRow} 支；每排最大負擔牆長 ${Math.round(b.check.bw)} mm（雙側保守不折減）。${b.lower ? `下支上端距底 ${Math.round(b.lower.z)}，${esc(b.lower.label)}。` : ''}可在立面圖上下拖曳斜撐上端調整高度。</p>`
            : `<label>撐斜撐面數<select data-field="braceFaces">${opt([['4', '四面（建議）'], ['2', '相鄰兩面（斜撐需可受拉）']], String(inp.braceFaces))}</select></label>
            <label>每面支數<select data-field="bracePer">${opt([['auto', '自動'], ['1', '1 支（面中央）'], ['2', '2 支（靠兩側，可抗扭轉）']], String(inp.bracePer))}</select></label><p class="hint">${b.faces === 4 ? '四面' : '相鄰兩面'}，每面 ${b.per} 支共 ${b.n} 支；每支受風寬 = (柱邊 + 2t) / ${b.per}。</p>`}
          ${b.top ? `<table class="ptable kv"><tr><td>型式</td><td>${esc(b.label)}</td></tr><tr><td>上端高度（自地面）</td><td>${Math.round(b.h)} mm</td></tr><tr><td>斜撐長</td><td>${(b.len / 1000).toFixed(2)} m</td></tr><tr><td>水平距</td><td>${Math.round(b.d)} mm${b.dFix ? '（指定）' : ''}</td></tr><tr><td>夾角</td><td>${b.ang}°</td></tr>
            ${b.type === 'bb' && b.adjLen ? `<tr><td>調整器伸長</td><td>各約 ${Math.round(b.adjLen)} mm（285～450）</td></tr>` : ''}
            ${b.check && b.cap ? `<tr><td>軸壓 P / Pa</td><td>${fmt(b.check.P, 2)} / ${fmt(b.check.Pa, 1)} kN <span class="pct ${A.statusOf(b.check.ratio, m.warn)}">${fmt(b.check.ratio * 100, 0)}%</span></td></tr>` : ''}</table>` : ''}
          ${m.rules.filter((r) => r.group === '斜撐').map((r) => `<div class="pstat">${esc(r.label)} ${TAG[r.status]}<br><small>${esc(r.detail)}</small></div>`).join('')}
          <label>指定設計軸力 P<sub>0</sub> (kN)<input type="number" step="1" min="0" data-field="braceP0" value="${inp.braceP0 || ''}" placeholder="空白＝依側向力" /></label>
          <label>側向設計力 q (kN/m，作用於模板頂)<input type="number" step="0.1" min="0" data-field="braceQ" value="${inp.braceQ != null ? inp.braceQ : 1.5}" /></label>
          <p class="hint">${b.wall ? '牆模主墊條為直立蜂巢鋼，免 90° 斜撐座，上端直接以六角插銷 ×1 接蜂巢鋼' : '上端 90° 蜂巢鋼斜撐座＋六角插銷 ×2'}，下端斜撐底座＋六角插銷 ×1（膨脹螺絲 by site）。斜撐僅供垂直度調整，不列入計算書。</p>`;
      }
    }
    $('pTitle').textContent = title;
    $('pBody').innerHTML = h;
    $('pClose').hidden = !sel;
    $('panel').classList.toggle('has-sel', !!sel);
  }

  $('pBody').addEventListener('click', (e) => {
    const tw = e.target.closest('[data-sel-w]');
    if (tw) { const [k, i] = tw.dataset.selW.split(':'); sel = { k, i: +i, p: 0 }; render(); return; }
    const tr = e.target.closest('[data-sel-pri]');
    if (tr) { sel = { k: 'pri', i: +tr.dataset.selPri }; render(); return; }
    const b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    snapshot();
    const v = b.dataset.v;
    ACT[b.dataset.act](v !== undefined && !isNaN(+v) ? +v : v);
    if (/Del$/.test(b.dataset.act)) editMsg('已刪除，可按「↶ 復原」或 Ctrl+Z 還原');
  });
  $('pBody').addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.field) { setField(el.dataset.field, el.value); return; }
    if (el.dataset.actInput) {
      snapshot();
      const p = el.dataset.p;
      if (p !== undefined) ACT[el.dataset.actInput](+p, el.value); else ACT[el.dataset.actInput](+el.value);
    }
  });
  $('pClose').addEventListener('click', () => { sel = null; render(); });
  document.body.addEventListener('click', (e) => { const b = e.target.closest('#manualBar [data-act=auto]'); if (b) ACT.auto(); });
  $('btnAuto').addEventListener('click', () => ACT.auto());
  $('btnUndo').addEventListener('click', undo); $('dUndo').addEventListener('click', undo);
  $('btnRedo').addEventListener('click', redoAct); $('dRedo').addEventListener('click', redoAct);
  // 鍵盤：Ctrl+Z 復原、Ctrl+Y／Ctrl+Shift+Z 重做；選取構件時 Delete 刪除（輸入欄位內不攔截）
  const DEL_ACT = { wsec: 'wDel', wpri: 'wDel', wtie: 'wDel', pri: 'priDel', secline: 'lineDel' };
  document.addEventListener('keydown', (e) => {
    const t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    if (typing || $('viewDesign').hidden) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redoAct(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel && DEL_ACT[sel.k] && ACT[DEL_ACT[sel.k]]) {
      e.preventDefault(); const before = JSON.stringify(ov); snapshot(); ACT[DEL_ACT[sel.k]]();
      if (JSON.stringify(ov) === before) hist.pop(); else editMsg('已刪除，可按「↶ 復原」或 Ctrl+Z 還原');
    }
  });
  $('faceSel').addEventListener('change', (e) => { face = e.target.value; render(); });
  $('summary').addEventListener('click', (e) => {
    const c = e.target.closest('[data-focus]'); if (!c) return;
    let k = c.dataset.focus;
    if (k === 'primarySplice') k = 'primary';
    if (k === 'primary' || k === 'tie') sel = { k: k === 'tie' ? 'tie' : 'pritype' };
    else if (k === 'plywood') sel = { k: 'ply' };
    else if (model.L.wall) sel = k === 'primary' || k === 'priCantilever' ? { k: 'wpri', i: 0 } : { k: 'wsec', i: 1, p: 0 };
    else sel = { k: 'secline', face, j: 1 };
    validateSel(); render();
  });

  // ------------------------------------------------------------ 圖面點選與拖曳
  function selFromHit(el) {
    const d = el.dataset;
    if (d.k === 'pri') return { k: 'pri', i: +d.i };
    if (d.k === 'sec') return { k: 'sec', face: d.face, j: +d.j, p: +d.p };
    if (d.k === 'secline') return { k: 'secline', face: d.face, j: +d.j };
    if (d.k === 'wsec') return { k: 'wsec', i: +d.i, p: +d.p };
    if (d.k === 'wpri' || d.k === 'wtie') return { k: d.k, i: +d.i };
    return { k: d.k };
  }
  let drag = null, raf = 0;
  function bindDrawing(svg, editable) {
    svg.addEventListener('pointerdown', (e) => {
      if (svg.closest('.zoombox').classList.contains('zactive')) return;
      const el = e.target.closest('.hit');
      if (!el) return;
      sel = selFromHit(el);
      if (sel.k === 'secline' && el.closest('#elev')) sel = { ...sel, k: 'sec' };
      const baseDrag = sel.k === 'bracebase', topDrag = sel.k === 'bracetop';
      if (baseDrag || topDrag) sel = { k: 'brace' };
            drag = null;
      if (editable && topDrag && model.brace && model.brace.top) {
        drag = { svg, id: e.pointerId, k: 1 / svg.getScreenCTM().a, cx: e.clientX, cy: e.clientY, mode: 'bz', moved: false, snap: JSON.stringify(ov), sel: { ...sel }, z0: model.brace.z };
        hist.push(drag.snap);
        try { svg.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        e.preventDefault();
      } else if (editable && baseDrag && model.brace && model.brace.top) {
        drag = { svg, id: e.pointerId, k: 1 / svg.getScreenCTM().a, cx: e.clientX, cy: e.clientY, mode: 'd', moved: false, snap: JSON.stringify(ov), sel: { ...sel }, d0: model.brace.d };
        try { svg.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        e.preventDefault();
      } else if (editable && (sel.k === 'wsec' || (sel.k === 'wpri' && !model.L.units) || sel.k === 'wtie')) {
        const [key, src] = W_[sel.k];
        drag = { svg, id: e.pointerId, k: 1 / svg.getScreenCTM().a, cx: e.clientX, cy: e.clientY, mode: null, moved: false, snap: JSON.stringify(ov), sel: { ...sel }, w0: model.L[src][sel.i], wkey: key, wsrc: src, s0: model.L.sec.starts[sel.p || 0] };
        try { svg.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        e.preventDefault();
      } else if (editable && (sel.k === 'pri' || sel.k === 'sec')) {
        drag = { svg, id: e.pointerId, k: 1 / svg.getScreenCTM().a, cx: e.clientX, cy: e.clientY, mode: null, moved: false, snap: JSON.stringify(ov), sel: { ...sel } };
        if (sel.k === 'pri') drag.z0 = model.L.priZ[sel.i];
        else { drag.s0 = model.L.sec.starts[sel.p]; drag.x00 = model.L.faces.find((f) => f.key === sel.face).secX[sel.j]; }
        try { svg.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        e.preventDefault();
      }
      render();
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag || drag.svg !== svg || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.cx, dy = e.clientY - drag.cy;
      if (!drag.mode) {
        if (Math.hypot(dx, dy) < 4) return;
        if (drag.sel.k === 'pri') drag.mode = 'z';
        else if (drag.sel.k === 'wpri') drag.mode = 'wx';
        else if (drag.sel.k === 'wtie') drag.mode = 'wz';
        else if (drag.sel.k === 'wsec') drag.mode = Math.abs(dx) > Math.abs(dy) ? (drag.sel.p > 0 && !model.L.units ? 'wstart' : null) : 'wz';
        else drag.mode = Math.abs(dx) > Math.abs(dy) ? 'x' : (drag.sel.p > 0 ? 'start' : null);
        if (!drag.mode) { drag = null; return; }
        hist.push(drag.snap);
      }
      // 以按下時之比例換算（圖面重繪時 viewBox 可能改變）
      const ddx = dx * drag.k, ddy = dy * drag.k;
      if (drag.mode === 'z') {
        const z = curPriZ(), i = drag.sel.i;
        const lo = i > 0 ? z[i - 1] + 10 : 0, hi = i < z.length - 1 ? z[i + 1] - 10 : H();
        z[i] = A.r10(Math.min(Math.max(drag.z0 - ddy, lo), hi));
      } else if (drag.mode === 'start') {
        const s = curSec();
        s.starts[drag.sel.p] = Math.round(Math.min(Math.max(drag.s0 - ddy, 0), H()) / 10) * 10;
      } else if (drag.mode === 'wx' || drag.mode === 'wz') {
        // 牆：直立蜂巢鋼左右、上頂樑列／螺桿上下（5 mm 取整，不越過相鄰構件）
        const a = curW(drag.wkey, drag.wsrc), i = drag.sel.i, lim = drag.mode === 'wx' ? model.L.B : model.L.H;
        const lo = i > 0 ? a[i - 1] + 10 : 0, hi = i < a.length - 1 ? a[i + 1] - 10 : lim;
        a[i] = Math.round(Math.min(Math.max(drag.w0 + (drag.mode === 'wx' ? ddx : -ddy), lo), hi) / 5) * 5;
        if (drag.sel.k === 'wtie') a[i] = snapTie(a[i]);
      } else if (drag.mode === 'wstart') {
        const sc = curSec();
        sc.starts[drag.sel.p] = Math.round(Math.min(Math.max(drag.s0 + ddx, 0), model.L.B) / 10) * 10;
      } else if (drag.mode === 'bz') {
        // 牆斜撐上端高度（100 mm 一級）
        // 牆斜撐上端：吸附最近之蜂巢鋼 Ø21 插銷孔
        const zt = drag.z0 - ddy, pins = (model.L.pinZ || []).filter((z) => z >= 300 && z <= H() - 150);
        ov.braceZ = pins.length ? pins.reduce((a, z) => (Math.abs(z - zt) < Math.abs(a - zt) ? z : a)) : Math.max(300, Math.min(H() - 150, Math.round(zt / 100) * 100));
      } else if (drag.mode === 'd') {
        // 斜撐底座水平拖曳：設定斜撐水平距（50 mm 取整）
        $('braceD').value = Math.max(100, Math.round((drag.d0 + ddx) / 50) * 50);
      } else if (drag.mode === 'x') {
        const a = [...curSecX(drag.sel.face)], f = model.L.faces.find((ff) => ff.key === drag.sel.face);
        const lo = drag.sel.j > 0 ? a[drag.sel.j - 1] + 10 : 25, hi = drag.sel.j < a.length - 1 ? a[drag.sel.j + 1] - 10 : f.width - 25;
        a[drag.sel.j] = Math.round(Math.min(Math.max(drag.x00 + ddx, lo), hi) / 5) * 5;
        setSecX(drag.sel.face, a);
      }
      drag.moved = true;
      sel = drag.sel;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); });
    });
    const end = (e) => {
      if (!drag || drag.svg !== svg || e.pointerId !== drag.id) return;
      drag = null;
      update();
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
  }
  bindDrawing($('elev'), true);
  bindDrawing($('plan'), false);

  // ------------------------------------------------------------ 輸入變更
  const dims = { column: { B: '1.3', D: '1.3', orient: 'vertical' }, wall: { B: '10.0', D: '0.3', orient: 'horizontal' } }; // 合板預設：柱直放、牆橫放
  let lastEl = elementType();
  document.querySelectorAll('input[name=element]').forEach((el) => el.addEventListener('change', () => {
    dims[lastEl] = { B: $('B').value, D: $('D').value, orient: $('plyOrient').value };
    lastEl = elementType();
    $('B').value = dims[lastEl].B; $('D').value = dims[lastEl].D; $('plyOrient').value = dims[lastEl].orient;
  }));
  // 文字／數字欄位輸入時延遲 400 ms 才重算重繪（避免每按一鍵全部重算卡頓）；下拉、勾選及 change 事件立即更新
  let inTimer = 0, dirty = false, fromPanel = false, lastSig = '';
  const flushInput = () => { if (inTimer) { clearTimeout(inTimer); inTimer = 0; } };
  document.getElementById('inputs').addEventListener('change', (e) => { if (e.target.id === 'autoCalc') return; flushInput(); onInput(e); });
  document.getElementById('inputs').addEventListener('input', (e) => {
    const ty = e.target.type;
    if (ty === 'number' || ty === 'text' || ty === 'date') {
      flushInput();
      if (!autoCalc) { update(true); markDirty(); return; } // 手動：只更新表單，按「輸入確定」才計算
      inTimer = setTimeout(() => { inTimer = 0; onInput(e); }, 400);
    }
  });
  // 手動計算模式（同行動版 50829b4）：預設手動，改輸入只更新表單；按「輸入確定（計算）」或欄位內按 Enter 才計算、出圖。
  // 點圖修改、修改面板仍即時計算（有未計算的輸入變更時先計算）；輸出 PDF／Excel／CAD、切換計算書、列印前亦先計算
  const AUTO_KEY = 'fw-autoCalc';
  let autoCalc = false;
  try { autoCalc = localStorage.getItem(AUTO_KEY) === '1'; } catch (e) { /* 無痕 */ }
  $('autoCalc').checked = autoCalc;
  function setDirty(v) { dirty = v; document.body.classList.toggle('calc-stale', v); $('calcMsg').hidden = !v; }
  const markDirty = () => setDirty(JSON.stringify(readInputs()) !== lastSig); // 與上次計算之輸入相同則不標示
  function calcNow() { flushInput(); setDirty(false); update(); }
  function ensureCalc() { if (dirty) calcNow(); }
  $('btnCalc').addEventListener('click', () => { const a = document.activeElement; if (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName) && $('inputs').contains(a)) a.blur(); calcNow(); });
  $('autoCalc').addEventListener('change', (e) => {
    autoCalc = e.target.checked;
    try { localStorage.setItem(AUTO_KEY, autoCalc ? '1' : '0'); } catch (er) { /* 無痕 */ }
    if (autoCalc) ensureCalc();
  });
  $('inputs').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !/^(number|text|date)$/.test(e.target.type || '')) return;
    e.preventDefault(); calcNow();
  });
  // 設計畫面其他地方（圖面、修改面板、復原／重做、頂列按鈕、分頁）操作前，先計算未計算之輸入變更
  document.addEventListener('pointerdown', (e) => { if (dirty && !e.target.closest('#inputs, .fmodal')) ensureCalc(); }, true);
  document.addEventListener('keydown', (e) => { if (dirty && (e.ctrlKey || e.metaKey) && /^[zyZY]$/.test(e.key)) ensureCalc(); }, true);
  window.addEventListener('beforeprint', ensureCalc);
  // 切換頁面、列印、匯出前先讓焦點欄位失焦（觸發 change），並完成未計算之變更
  const commitFocus = () => { const a = document.activeElement; if (a && a !== document.body && /INPUT|SELECT|TEXTAREA/.test(a.tagName)) a.blur(); ensureCalc(); };
  let lastSecHasLen = true;
  function onInput(e) {
    const el = e.target;
    if (el.id === 'secType') syncTube();
    const geo = el.hasAttribute('data-geo') || el.name === 'element';
    if (geo && Object.keys(ov).length) { ov = {}; hist = []; sel = null; }
    if (el.id === 'secType') {
      const has = !!M.SECONDARY_OPTIONS.find((o) => o.key === el.value).sucoot;
      if (has !== lastSecHasLen) delete ov.sec;
      lastSecHasLen = has;
    }
    if (autoCalc || fromPanel) { setDirty(false); update(); } else { update(true); markDirty(); }
  }

  // ------------------------------------------------------------ 計算書、列印、Excel
  // 計算書送審項目：固定必出不可取消；可勾選項目本案未用到者灰掉；勾選狀態記在 localStorage
  const BOOK_KEY = 'fwAdv.bookOpts';
  const loadBookSel = () => { try { return JSON.parse(localStorage.getItem(BOOK_KEY) || '{}') || {}; } catch (e) { return {}; } };
  const saveBookSel = (o) => { try { localStorage.setItem(BOOK_KEY, JSON.stringify(o)); } catch (e) { /* 無痕或停用儲存 */ } };
  function renderBookOpts() {
    const sel = loadBookSel(), opts = RP.bookOptions(model);
    $('bookOptBody').innerHTML = `<div class="bo-group"><b>固定必出</b>${RP.FIXED.map((t) => `<label class="bo fixed"><input type="checkbox" checked disabled /> ${esc(t)}</label>`).join('')}</div>
      ${[['', '可勾選章節'], ['att', '附件（附錄）']].map(([sc, tt]) => `<div class="bo-group"><b>${tt}</b>${opts.filter((o) => (o.sect || '') === sc).map((o) => `<label class="bo${o.avail ? '' : ' na'}"><input type="checkbox" data-bo="${o.key}" ${o.avail && (sel[o.key] != null ? sel[o.key] : o.def) ? 'checked' : ''} ${o.avail ? '' : 'disabled'} /> ${o.group ? `${esc(o.group)}－` : ''}${esc(o.label)}${o.avail ? '' : `<small>（${o.todo || '本案未使用'}）</small>`}</label>`).join('')}</div>`).join('')}`;
  }
  $('bookOptBody').addEventListener('change', (e) => {
    const k = e.target.dataset.bo; if (!k) return;
    const sel = loadBookSel(); sel[k] = e.target.checked; saveBookSel(sel);
    renderBook();
  });
  function renderBook() {
    const proj = readProject();
    proj.reportId = reportId();
    const b = A.bom(model, proj.qty);
    const book = $('book');
    renderBookOpts();
    book.innerHTML = '';
    RP.render(book, RP.build(model, proj, b, loadBookSel()), proj.reportId);
  }
  function showView(v) {
    commitFocus();
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.view === v));
    $('viewDesign').hidden = v !== 'design';
    $('viewBook').hidden = v !== 'book';
    if (v === 'book' && model && model.ok) renderBook();
  }
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));
  // 輸出 PDF：勾選計算書／配置圖／數量表，合併為一份預覽後列印
  const OUT_KEY = 'fwAdv.outSel';
  const loadOut = () => { try { return Object.assign({ book: true, dwg: false, bom: false }, JSON.parse(localStorage.getItem(OUT_KEY) || '{}')); } catch (e) { return { book: true, dwg: false, bom: false }; } };
  const saveOut = (o) => { try { localStorage.setItem(OUT_KEY, JSON.stringify(o)); } catch (e) { /* 無痕或停用儲存 */ } };
  function bomSheets() {
    const proj = readProject(), tmp = document.createElement('div');
    document.body.appendChild(tmp);
    RP.render(tmp, RP.bomPages(model, proj, A.bom(model, proj.qty), loadBookSel()), reportId(), { noCover: true });
    const out = Array.from(tmp.children); tmp.remove();
    out.forEach((n) => { n.dataset.out = 'bom'; });
    return out;
  }
  /** 依勾選組出輸出內容（節點陣列） */
  function outNodes() {
    const o = loadOut(), nodes = [];
    if (o.book) { renderBook(); Array.from($('book').children).forEach((s) => nodes.push(s.cloneNode(true))); }
    if (o.dwg) { const t = document.createElement('div'); t.innerHTML = dwgPagesHtml(); nodes.push(...Array.from(t.children)); }
    if (o.bom) nodes.push(...bomSheets());
    return nodes;
  }
  function printPdf() {
    commitFocus();
    if (!model || !model.ok) return;
    const box = $('dwgPrint'); box.innerHTML = '';
    outNodes().forEach((n) => box.appendChild(n));
    if (!box.children.length) return;
    box.hidden = false;
    document.body.classList.add('dwgprinting');
    setTimeout(() => window.print(), 50);
  }
  // 配置圖 PDF（與計算書分開）：平面、立面、斷面各一頁 A4，依圖面比例自動直／橫向，圖面內容置中放大至滿版
  function dwgPagesHtml() {
    const m = model, L = m.L, P = readProject(), rid = reportId();
    const wmText = `SUCOOT 實固股份有限公司${P.name ? ' · ' + P.name : ''}`;
    const el = m.isWall ? '牆模' : '柱模';
    const views = [{ t: `${el}平面配置圖`, o: E.plan(m, { hits: false }) }, { t: `${el}立面配置圖${m.isWall ? '' : `（${L.faces[0].label}）`}`, o: E.elevation(m, L.faces[0].key, { hits: false }) }];
    if (!m.isWall && Math.abs(L.faces[0].width - L.faces[1].width) >= 1) views.push({ t: `${el}立面配置圖（${L.faces[1].label}）`, o: E.elevation(m, L.faces[1].key, { hits: false }) });
    views.push({ t: m.isWall ? '牆模斷面圖（切於直立蜂巢鋼）' : '柱模斷面圖（切於 X 向面中央）', o: E.section(m) });
    const head = `${esc(P.name || '')}${P.item ? '　' + esc(P.item) : ''}`;
    const FR = window.FormworkFrame;
    if (FR && FR.ok) {
      // 公司圖框（A3 橫式等比縮至 A4 橫式）：圖面置於內框標題欄上方，標題欄自動填入
      const d = FR.F.draw, mg = 3, k = 297 / 420;
      const box = `left:${((d[0] + mg) * k).toFixed(2)}mm;top:${((297 - d[3] + mg) * k).toFixed(2)}mm;width:${((d[2] - d[0] - 2 * mg) * k).toFixed(2)}mm;height:${((d[3] - d[1] - 2 * mg) * k).toFixed(2)}mm`;
      return views.map((v, i) => {
        const vals = { 工程名稱: [P.name, P.sub].filter(Boolean).join(' '), 客戶: P.client, 圖名: `${P.item ? P.item + ' ' : ''}${v.t}`, 繪圖: P.calc, 校核: P.check,
          日期: FR.date(P.date), 單位: 'mm', 圖號: `${rid || ''}-${String(i + 1).padStart(2, '0')}`, 版次: P.rev, 比例: 'N/A' };
        return `<div class="dpage land tf"><svg class="tfsvg" viewBox="0 0 420 297" xmlns="http://www.w3.org/2000/svg">${FR.svg(vals)}</svg>
          <div class="tfdraw" style="${box}"><svg viewBox="${v.o.vb.join(' ')}" class="drawing" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${WM.wrap(v.o.svg, v.o.vb, wmText)}</svg></div></div>`;
      }).join('');
    }
    return views.map((v, i) => {
      const [, , w, h] = v.o.vb, land = w / h > 1.15;
      return `<div class="dpage ${land ? 'land' : 'port'}"><div class="dph"><span>${head}</span><span>${esc(v.t)}</span></div>
        <div class="dpb"><svg viewBox="${v.o.vb.join(' ')}" class="drawing" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${WM.wrap(v.o.svg, v.o.vb, wmText)}</svg></div>
        <div class="dpf">${rid ? `報告編號 ${esc(rid)}　` : ''}圖 ${i + 1} / ${views.length}</div></div>`;
    }).join('');
  }
  // PDF 預覽（同行動版：可縮放；輸出前先預覽）
  let pvZoom = 1;
  const pvSet = (z) => { pvZoom = Math.min(4, Math.max(0.2, z)); $('pvBody').style.zoom = pvZoom; $('pvPct').textContent = `${Math.round(pvZoom * 100)}%`; };
  const pvFit = () => { $('pvBody').style.zoom = 1; const w = Math.max(...Array.from($('pvBody').children).map((c) => c.offsetWidth), 1) + 32; pvSet(Math.min(1.5, $('pvScroll').clientWidth / w)); };
  function fillPreview() {
    const o = loadOut();
    ['book', 'dwg', 'bom'].forEach((k) => { $('pvOut_' + k).checked = !!o[k]; });
    $('pvBody').innerHTML = '';
    outNodes().forEach((n) => $('pvBody').appendChild(n));
    $('pvPrint').disabled = !$('pvBody').children.length;
    requestAnimationFrame(pvFit);
  }
  function openPreview(kind) {
    commitFocus();
    if (!model || !model.ok) return;
    if (kind) { const o = loadOut(); if (kind === 'dwg') { o.dwg = true; } saveOut(o); }
    $('pvModal').hidden = false; document.body.style.overflow = 'hidden';
    fillPreview();
  }
  const closePreview = () => { $('pvModal').hidden = true; document.body.style.overflow = ''; $('pvBody').innerHTML = ''; };
  $('pvSel').addEventListener('change', (e) => {
    const k = e.target.dataset.out; if (!k) return;
    const o = loadOut(); o[k] = e.target.checked; saveOut(o); fillPreview();
  });
  $('pvIn').addEventListener('click', () => pvSet(pvZoom * 1.25));
  $('pvOut').addEventListener('click', () => pvSet(pvZoom / 1.25));
  $('pvFit').addEventListener('click', pvFit);
  $('pvClose').addEventListener('click', closePreview);
  $('pvPrint').addEventListener('click', () => { closePreview(); printPdf(); });
  { // 雙指縮放、Ctrl＋滾輪
    const sc = $('pvScroll'); let d0 = 0, z0 = 1;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    sc.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { d0 = dist(e.touches); z0 = pvZoom; } }, { passive: true });
    sc.addEventListener('touchmove', (e) => { if (e.touches.length === 2 && d0) { e.preventDefault(); pvSet(z0 * dist(e.touches) / d0); } }, { passive: false });
    sc.addEventListener('touchend', () => { d0 = 0; });
    sc.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); pvSet(pvZoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
  }
  window.addEventListener('afterprint', () => {
    if (document.body.classList.contains('dwgprinting')) { document.body.classList.remove('dwgprinting'); $('dwgPrint').hidden = true; $('dwgPrint').innerHTML = ''; }
  });
  $('btnPdf').addEventListener('click', () => openPreview());
  $('btnPdf2').addEventListener('click', () => openPreview());
  // 匯出 Excel：與輸出 PDF 相同內容（依輸出 PDF 勾選之計算書／配置圖／數量表）
  async function exportXlsx(btn) {
    commitFocus();
    if (!model || !model.ok) return;
    const nodes = outNodes(); if (!nodes.length) return;
    const P = readProject(), o = loadOut();
    const tag = [o.book && '計算書', o.dwg && '配置圖', o.bom && '數量表'].filter(Boolean).join('_');
    const name = `${P.name || '模板設計'}${P.item ? '_' + P.item : ''}_${tag}.xlsx`.replace(/[\\/:*?"<>|]/g, '_');
    const t0 = btn ? btn.textContent : '';
    try {
      if (btn) btn.disabled = true;
      await XL.exportPages(nodes, name, (k, n) => { if (btn) btn.textContent = `Excel ${k}/${n}…`; });
    } catch (e) { alert('Excel 匯出失敗：' + e.message); } finally { if (btn) { btn.disabled = false; btn.textContent = t0; } }
  }
  $('btnXlsx').addEventListener('click', (e) => exportXlsx(e.currentTarget));
  $('pvXlsx').addEventListener('click', (e) => exportXlsx(e.currentTarget));

  // CAD（DXF）：立面、斷面並排，平面在下；單位 mm、1:1，依構件分圖層
  function dxfText() {
    [zElev, zPlan, zSect].forEach((z) => z.reset());
    const P = readProject(), m = model;
    const lines = [
      `${P.name || '模板設計'}${P.item ? '　' + P.item : ''}　${m.isWall ? '牆模' : '柱模'}配置圖（單位 mm，模型空間 1:1；公司圖框依比例放大）`,
      `報告編號 ${reportId()}${P.date ? '　日期 ' + P.date : ''}${P.designer ? '　' + P.designer : ''}`,
      '構件為實固股份有限公司產品 CAD 圖塊（INSERT，依長度分段）；緊結立面、扣件為示意繪製。',
    ];
    const FR = window.FormworkFrame;
    const frameVals = FR && FR.ok ? { 工程名稱: [P.name, P.sub].filter(Boolean).join(' '), 客戶: P.client, 圖名: `${P.item ? P.item + ' ' : ''}${m.isWall ? '牆模' : '柱模'}配置圖（立面、斷面、平面）`,
      繪圖: P.calc, 校核: P.check, 日期: FR.date(P.date), 單位: 'mm', 圖號: reportId(), 版次: P.rev } : null;
    return window.FormworkDxf.build([{ svg: $('elev') }, { svg: $('sect') }, { svg: $('plan'), below: true }], { lines, model: m, frameVals });
  }
  $('btnDxf').addEventListener('click', () => {
    commitFocus();
    if (!model || !model.ok) return;
    const P = readProject();
    const name = `${P.name || '模板設計'}${P.item ? '_' + P.item : ''}_配置圖.dxf`.replace(/[\\/:*?"<>|]/g, '_');
    const blob = new Blob([dxfText()], { type: 'application/dxf' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  });

  // 供測試使用
  window.__adv = { dxfText: () => dxfText(), outNodes: () => outNodes(), get model() { return model; }, get ov() { return ov; }, get sel() { return sel; }, update, ACT, setSel(s) { sel = s; render(); } };
  update();
})();
