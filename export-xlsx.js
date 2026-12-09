/* Excel 匯出（純前端，SheetJS）：設計條件、檢核表、數量表、配置明細 */
(function (root) {
  'use strict';
  const C = root.FormworkCalc, A = root.FormworkAdv;
  const ST = { ok: 'OK', warn: '⚠ 警示', ng: 'NG' };
  const rd = (v, d = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : '');

  function sheet(rows, widths, merges) {
    const ws = root.XLSX.utils.aoa_to_sheet(rows);
    if (widths) ws['!cols'] = widths.map((w) => ({ wch: w }));
    if (merges) ws['!merges'] = merges;
    return ws;
  }

  function workbook(m, P, bom) {
    const X = root.XLSX, inp = m.inp, r = m.r, L = m.L, res = m.res;
    const wb = X.utils.book_new();
    wb.Props = { Title: '模板設計計算', Company: 'SUCOOT' };
    const el = m.isWall ? '牆模' : '柱模';

    // 1. 設計條件
    const cond = [
      ['系統模板結構計算 — 設計條件'], [],
      ['工程名稱', P.name], ['副標題', P.sub], ['業主', P.client], ['設計單位', P.designer], ['構件', `${el} ${P.item || ''}`.trim()],
      ['數量（座）', P.qty], ['日期', P.date], ['版次', P.rev], ['計算／校核／核准', [P.calc, P.check, P.approve].join(' / ')], ['報告編號', P.reportId || ''], [],
      ['結構尺寸 B (m)', inp.B], [m.isWall ? '牆厚 (m)' : '柱深 D (m)', inp.D], ['全高度 (m)', inp.htotal], ['預澆置高度 (m)', inp.prepour], ['淨澆置高度 h (m)', rd(m.h)], ['模板下搭預澆置段 (m)', rd(m.lap)], ['模板頂高出混凝土頂 (m)', rd(m.free)], ['模板高 (m)', rd(m.hForm)],
      ['澆置速率 R (m/h)', inp.rate], ['溫度 T (°C)', inp.temp], ['混凝土密度 (kg/m³)', inp.density], ['水泥／摻料', C.CHEMISTRY[inp.chemistry].label],
      ['Cw', rd(r.Cw, 3)], ['Cc', r.Cc], ['ACI 公式值 (kPa)', r.formula == null ? '採液壓' : rd(r.formula)], ['下限 30Cw (kPa)', rd(r.minP)], ['液壓 ρgh (kPa)', rd(r.hydro)],
      ['載重係數', m.factor], ['設計側壓力 Pmax (kPa)', rd(m.pd)], ['設計側壓力 (tf/m²)', rd(m.pd / 9.80665, 3)], ['hc (m)', rd(r.hc)], [],
      ['主墊條配置', m.pDist ? `依實際側壓分佈（上限 ${m.s2cap} mm）` : '全高 Pmax'],
      ['柱箍繫桿位置', m.isWall ? '牆（對拉）' : L.corner ? (L.tieMode === 'inside' ? 'L 型（角隅斜拉＋補穿柱螺桿）' : 'L 型（角隅斜拉，螺桿不穿柱）') : L.tieMode === 'inside' ? '柱內（穿柱＋PVC 套管）' : '柱外'],
      [m.isWall ? '牆模斜撐' : '柱角斜撐', m.brace && m.brace.top ? `${m.brace.label} × ${m.brace.n}${m.isWall ? '（單側）' : ''}，夾角 ${m.brace.ang}°，長 ${(m.brace.len / 1000).toFixed(2)} m，上端${m.isWall ? `距底 ${Math.round(m.brace.z)}` : `第 ${m.brace.level + 1} 層`}（模板高 ${Math.round(m.brace.z / L.H * 100)}%）` : '不設'],
      ['斜撐設計荷重', m.brace ? `螺桿最大拉力${inp.braceP0 ? `與指定 P0 ${inp.braceP0} kN 取大者` : ''}；鋼管／調整器 Fy 247 MPa、E 2.1×10⁶ kgf/cm²（固定）` : ''],
      ['合板', `${m.t} mm ${m.size.w}×${m.size.l} ${m.orient === 'vertical' ? '直放' : '橫放'}，${m.plyBasisTx} Fb ${m.allow.FbKgf}／Fv ${m.allow.FvKgf}／E ${m.allow.EKgf} kgf/cm²${m.plyBasis === 'code' ? `，等級 ${inp.plyGrade}` : ''}`],
      ['次墊條', m.secondary.name], ['主墊條', m.primary.name], ['繫桿', m.tieOpt ? m.tieOpt.label : `自訂 ${m.tieCap} kN`],
      ['次墊條間距 s1 (mm，實際最大)', rd(L.s1act, 0)], ['主墊條間距 s2 (mm，實際最大)', rd(L.s2act, 0)], ['繫桿間距 s3 (mm)', rd(L.s3act, 0)],
      [L.wall ? '直立蜂巢鋼支數（每面）／螺桿每支' : '主墊條層數', L.wall ? `${L.priX.length} / ${L.levels}` : L.levels], ['配置方式', m.manual ? `手動修改（${[...new Set(m.edits)].join('、')}）` : '自動配置'],
      ['警示門檻 (%)', Math.round(m.warn * 100)], ['整體判定', ST[m.overall]],
    ];
    X.utils.book_append_sheet(wb, sheet(cond, [30, 50], [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }]), '設計條件');

    // 2. 檢核表
    const chk = [['構件檢核（使用率 = 實際 ÷ 容許）'], [],
      ['構件', '斷面', '支承', '負擔／控制位置', '跨距 L (mm)', 'w (N/mm)', '彎曲 實際', '彎曲 容許', '單位', '彎曲使用率 (%)', '剪力 實際', '剪力 容許', '單位', '剪力使用率 (%)', 'δ (mm)', 'δa (mm)', '撓度使用率 (%)', '最大使用率 (%)', '判定']];
    m.memRows.forEach((mb) => chk.push([mb.label, mb.sec.name, mb.supportLabel, mb.tribLabel, rd(mb.L, 0), rd(mb.w, 3),
      rd(mb.bend.act, 3), rd(mb.bend.allow, 3), mb.bend.unit, rd(mb.rb * 100, 1), rd(mb.shear.act, 4), rd(mb.shear.allow, 4), mb.shear.unit, rd(mb.rv * 100, 1),
      mb.splice ? '' : rd(mb.delta, 3), mb.splice ? '' : rd(mb.deltaAllow, 2), mb.splice ? '' : rd(mb.rd * 100, 1), rd(mb.ratio * 100, 1), ST[A.statusOf(mb.ratio, m.warn)]]));
    const t = res.tie;
    chk.push([m.tieName || '繫桿', m.tieOpt ? m.tieOpt.label : '自訂', '', t.label || '', '', '', rd(t.force, 2), t.capacity ? rd(t.capacity, 2) : '', 'kN', t.capacity ? rd(t.ratio * 100, 1) : '',
      '', '', '', '', '', '', '', t.capacity ? rd(t.ratio * 100, 1) : '', t.capacity ? ST[A.statusOf(t.ratio, m.warn)] : '未檢核']);
    if (m.cornerChk) { const k = m.cornerChk; chk.push(['矩形連接器', '每面 4 組 5/8" A325', '', 'R = ½·p·h·b', '', '', rd(k.R, 2), rd(k.Rcap, 2), 'kN', rd(k.rC * 100, 1), '', '', '', '', '', '', '', rd(k.rC * 100, 1), ST[A.statusOf(k.rC, m.warn)]]); if (k.rT != null) chk.push(['主墊條 軸拉＋彎矩', m.primary.name, '', `Ta = 0.6FyA = ${rd(k.Ta, 1)} kN`, '', '', rd(k.rN, 3), rd(k.rb, 3), 'N/Ta、M/Ma', '', '', '', '', '', '', '', '', rd(k.rT * 100, 1), ST[A.statusOf(k.rT, m.warn)]]); }
    const bk = m.brace && m.brace.check && m.brace.cap ? m.brace : null;
    if (bk) chk.push(['斜撐軸壓（不列入計算書）', bk.label, `L = ${Math.round(bk.len)}、θ = ${bk.ang}°`, `P = ${bk.check.P0 ? 'max(Tmax, P0)' : 'Tmax'}；Tmax ${rd(bk.check.PT, 2)} kN`, rd(bk.len, 0), '',
      rd(bk.check.P, 2), rd(bk.check.Pa, 2), 'kN', rd(bk.check.ratio * 100, 1), '', '', '', '', '', '', '', rd(bk.check.ratio * 100, 1), ST[A.statusOf(bk.check.ratio, m.warn)]]);
    if (bk && bk.lower && bk.lower.cap) { const lo = bk.lower; chk.push(['斜撐軸壓（下支，不列入計算書）', lo.label, `L = ${Math.round(lo.len)}、θ = ${lo.ang}°`, `P = ${lo.check.P0 ? 'max(Tmax, P0)' : 'Tmax'}`, rd(lo.len, 0), '', rd(lo.check.P, 2), rd(lo.check.Pa, 2), 'kN', rd(lo.check.ratio * 100, 1), '', '', '', '', '', '', '', rd(lo.check.ratio * 100, 1), ST[A.statusOf(lo.check.ratio, m.warn)]]); }
    if (m.hybChk) { const k = m.hybChk; chk.push(['短邊主墊條（L 型）', m.primary.name, '簡支', k.label, rd(k.Ls, 0), rd(k.wS, 3), rd(k.sb.bend.act, 3), rd(k.sb.bend.allow, 3), k.sb.bend.unit, rd(k.sb.rb * 100, 1), rd(k.sb.shear.act, 4), rd(k.sb.shear.allow, 4), k.sb.shear.unit, rd(k.sb.rv * 100, 1), rd(k.sb.delta, 3), rd(k.sb.deltaAllow, 2), rd(k.sb.rd * 100, 1), rd(k.rS * 100, 1), ST[A.statusOf(k.rS, m.warn)]]);
      if (k.rT != null) chk.push(['角隅斜拉螺桿', 'T = √(RL²+RS²)', '', `RL ${rd(k.RL, 2)}、RS ${rd(k.RS, 2)} kN`, '', '', rd(k.T, 2), rd(k.cap, 2), 'kN', rd(k.rT * 100, 1), '', '', '', '', '', '', '', rd(k.rT * 100, 1), ST[A.statusOf(k.rT, m.warn)]]);
      chk.push(['矩形連接器', '每面 4 組 5/8" A325', '', 'R = max(RL, RS)', '', '', rd(k.R, 2), rd(k.Rcap, 2), 'kN', rd(k.rC * 100, 1), '', '', '', '', '', '', '', rd(k.rC * 100, 1), ST[A.statusOf(k.rC, m.warn)]]);
      if (k.rAx != null) chk.push(['主墊條 軸拉＋彎矩', m.primary.name, '', `Ta = ${rd(k.Ta, 1)} kN`, '', '', '', '', '', '', '', '', '', '', '', '', '', rd(k.rAx * 100, 1), ST[A.statusOf(k.rAx, m.warn)]]); }
    if (m.pinChk) { const k = m.pinChk; chk.push([`斜撐插銷（六角頭 Ø${k.dia} ${k.mat}）`, '各接點 1 支雙剪', '', `Va = ${rd(k.Va, 1)} kN（單剪）×2；腹板承壓 Rb ${rd(k.Rb, 1)} kN；${k.joints}`, '', '', rd(k.P, 2), rd(Math.min(k.Vd, k.Rb), 2), 'kN', rd(k.ratio * 100, 1), '', '', '', '', '', '', '', rd(k.ratio * 100, 1), ST[A.statusOf(k.ratio, m.warn)]]); }
    if (m.platBkChk) { const k = m.platBkChk; chk.push(['施工平台托架', `□${k.H}×${k.B}×${k.t}t 懸臂`, '懸臂', `q ${k.q} kPa × s ${rd(k.s, 0)} = w ${rd(k.w, 2)} kN/m；護欄 75 kgf × ${k.hr} mm = ${rd(k.Mr, 3)} kN·m；M = ${rd(k.M, 3)} kN·m`, k.Lc, rd(k.w, 3), rd(k.fb, 2), rd(k.Fb, 1), 'MPa', rd(k.rb * 100, 1), rd(k.fv, 2), rd(k.Fv, 1), 'MPa', rd(k.rv * 100, 1), rd(k.dl, 3), rd(k.da, 2), rd(k.rd * 100, 1), rd(k.ratio * 100, 1), ST[A.statusOf(k.ratio, m.warn)]]); }
    if (m.platChk) { const k = m.platChk; chk.push(['施工平台托架插銷', `每托架 ${k.n} 支，雙剪`, '', `F = √(V²+(M/a)²)，V ${rd(k.V, 2)}、H ${rd(k.Hp, 2)} kN；腹板承壓 ${rd(k.Rb, 1)} kN`, '', '', rd(k.F, 2), rd(k.Vd, 2), 'kN', rd(k.r1 * 100, 1), '', '', '', '', '', '', '', rd(k.ratio * 100, 1), ST[A.statusOf(k.ratio, m.warn)]]); }
    if (m.platRailChk) { const k = m.platRailChk; chk.push(['護欄桿柱', k.spec, '懸臂', `75 kgf × ${k.hr} mm，M = ${rd(k.M, 3)} kN·m`, k.hr, '', rd(k.fb, 2), rd(k.Fb, 1), 'MPa', rd(k.rb * 100, 1), rd(k.fv, 2), rd(k.Fv, 1), 'MPa', rd(k.rv * 100, 1), rd(k.dl, 2), '', '', rd(k.ratio * 100, 1), ST[A.statusOf(k.ratio, m.warn)]]); }
    if (m.platPlankChk) { const k = m.platPlankChk; chk.push(['踏板', `${k.w}×${k.t}t`, '簡支', `w = q × ${k.w} = ${rd(k.wp, 3)} kN/m`, rd(k.L, 0), rd(k.wp, 3), rd(k.fb, 2), rd(k.Fb, 1), 'MPa', rd(k.rb * 100, 1), '', '', '', '', rd(k.dl, 3), k.da, rd(k.rd * 100, 1), rd(k.ratio * 100, 1), ST[A.statusOf(k.ratio, m.warn)]]); }
    if (m.weld) { const w = m.weld; chk.push(['螺桿焊接（單面，不列入計算書）', w.capIn > 0 ? '容許拉力（輸入）' : `角焊 ${w.nW} 道 × ${w.Lw} mm，焊腳 ${w.a} mm`, '', `0.3Fu = ${w.fv} MPa，喉深 0.707a`, '', '', rd(w.T, 2), rd(w.Ra, 2), 'kN', rd(w.ratio * 100, 1), '', '', '', '', '', '', '', rd(w.ratio * 100, 1), ST[A.statusOf(w.ratio, m.warn)]]); }
    chk.push([], ['配置規則檢核'], ['類別', '項目', '說明', '判定']);
    m.rules.forEach((x) => chk.push([x.group, x.label, x.detail, ST[x.status]]));
    chk.push([], ['整體判定', ST[m.overall]]);
    X.utils.book_append_sheet(wb, sheet(chk, [22, 30, 18, 36, 11, 10, 10, 10, 7, 12, 10, 10, 7, 12, 9, 9, 12, 12, 9]), '檢核表');

    // 3. 數量表
    const q = [[`材料數量表（${el}${P.item ? ' ' + P.item : ''}，× ${bom.nQty} 座）`], [], ['項次', '材料名稱', '規格', '每座數量', '總數量', '單位', '備註']];
    bom.items.forEach((it, i) => q.push([i + 1, it.name, String(it.spec).replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, ''), it.qty, it.total, it.unit, it.note]));
    q.push([], ['註：數量為估算值，未計損耗、轉用及牆端模；角木補強 by site 不計數量。']);
    X.utils.book_append_sheet(wb, sheet(q, [6, 26, 22, 10, 10, 6, 70]), '數量表');

    // 4. 配置明細
    let lay;
    if (L.wall) {
      lay = [['牆模配置：上頂樑橫放、蜂巢鋼直立、螺桿沿蜂巢鋼上下排列'], [],
        ...(L.units ? [['系統模單元（每面）', ...L.unitList], ['單元總長 (mm)', L.Bf, L.unitGap > 0 ? `補板 ${Math.round(L.unitGap)}（by site）` : ''], ['緊結鋼管層（距底 mm）', ...L.pipeZ.map((z) => rd(z, 0))], []] : []),
        ['上頂樑列（距底 mm）', ...L.secZ.map((z) => rd(z, 0))], [],
        ['直立蜂巢鋼', '距牆端 x (mm)', '左側間距 (mm)', '負擔寬度 (mm)', '使用率 (%)', '判定']];
      m.priInfo.forEach((q) => lay.push([q.i + 1, rd(q.x, 0), rd(q.left, 0), rd(q.trib, 0), rd(q.ratio * 100, 1), ST[q.status]]));
      lay.push([], ['螺桿列', '距底 z (mm)', '下方間距 (mm)', '負擔高度 (mm)', '局部側壓 p (kPa)', '拉力 (kN)', '判定']);
      m.levelInfo.forEach((li) => lay.push([li.i + 1, rd(li.z, 0), rd(li.below, 0), rd(li.trib, 0), rd(li.p, 2), rd(li.tie, 2), ST[li.status]]));
    } else {
      lay = [['主墊條配置'], ['層', '距模板底 z (mm)', '下方間距 (mm)', '負擔寬度 (mm)', '局部側壓 p (kPa)', '主墊條使用率 (%)', '繫桿拉力 (kN)', '判定']];
      m.levelInfo.forEach((li) => lay.push([li.i + 1, rd(li.z, 0), rd(li.below, 0), rd(li.trib, 0), rd(li.p, 2), rd(li.chk.ratio * 100, 1), rd(li.tie, 2), ST[li.status]]));
      lay.push([], ['次墊條位置（距面板左緣 mm）']);
      L.faces.forEach((f) => lay.push([f.label, ...f.secX.map((x) => rd(x, 0))]));
    }
    lay.push([], [L.wall ? '上頂樑分段（由左至右）' : '上頂樑分段（由下而上）'], ['段', '長度 (mm)', L.wall ? '起點 x (mm)' : '起點 z (mm)', L.wall ? '終點 x (mm)' : '頂端 z (mm)']);
    L.sec.pieces.forEach((p, i) => lay.push([i + 1, p, rd(L.sec.starts[i], 0), rd(L.sec.starts[i] + p, 0)]));
    lay.push([], ['搭接段', '起 (mm)', '迄 (mm)', '長度 (mm)']);
    L.sec.laps.forEach((lp, i) => lay.push([i + 1, rd(lp.z0, 0), rd(lp.z1, 0), rd(lp.len, 0)]));
    if (L.tieMode === 'inside') lay.push([], ['穿柱螺桿 X 向（距柱角 mm）', ...L.tieX.map((x) => rd(x, 0))], ['穿柱螺桿 Y 向（距柱角 mm）', ...L.tieY.map((x) => rd(x, 0))]);
    lay.push([], ['主墊條長度', L.pri.pieces.join(' + ')], ['繫桿每層支數', L.tiesPerLevel], ['繫桿長度約 (mm)', Math.ceil(L.tieLen / 50) * 50]);
    X.utils.book_append_sheet(wb, sheet(lay, [16, 16, 14, 14, 16, 14, 10]), '配置明細');
    return wb;
  }

  function exportBook(m, P, bom) {
    const wb = workbook(m, P, bom);
    const name = `${P.name || '模板設計'}${P.item ? '_' + P.item : ''}_檢核及數量表.xlsx`.replace(/[\\/:*?"<>|]/g, '_');
    const data = root.XLSX.write(wb, { bookType: 'xlsx', type: 'array', compression: true });
    const blob = new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return name;
  }

  root.FormworkXlsx = { workbook, exportBook };
})(typeof self !== 'undefined' ? self : this);
