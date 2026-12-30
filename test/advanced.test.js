/* 進階版計算引擎：自動配置、手動修改後重新檢核、配置規則 */
const assert = require('assert');
const A = require('../engine.js');

// 預設（柱 1.3×1.3、全高 8.5 m）自動配置須全部 OK
const m = A.solve(A.DEFAULTS);
assert.ok(m.ok);
assert.strictEqual(m.overall, 'ok');
assert.ok(m.L.priZ[0] >= 300 && m.L.priZ[0] <= 400, '最底層主墊條距底 300～400');
assert.ok(m.rules.every((r) => r.status === 'ok'));
assert.strictEqual(m.manual, false);

// 刪除一層主墊條 → 使用率上升、標示手動
const z = m.L.priZ.filter((_, i) => i !== 1);
const m2 = A.solve(A.DEFAULTS, { priZ: z });
assert.ok(m2.manual);
assert.strictEqual(m2.L.levels, m.L.levels - 1);
assert.ok(m2.items.find((x) => x.key === 'secondary').ratio > m.items.find((x) => x.key === 'secondary').ratio);

// 上頂樑上段起點上移使搭接段內主墊條不足 2 排 → NG
const sec = { pieces: [...m.L.sec.pieces], starts: [...m.L.sec.starts] };
sec.starts[1] = sec.pieces[0] - 400;
const m3 = A.solve(A.DEFAULTS, { sec });
assert.strictEqual(m3.rules.find((r) => r.key === 'lap0').status, 'ng');
assert.strictEqual(m3.overall, 'ng');

// 對接（搭接長 0）→ NG
sec.starts[1] = sec.pieces[0];
assert.strictEqual(A.solve(A.DEFAULTS, { sec }).rules.find((r) => r.key === 'lap0').status, 'ng');

// 刪除夾板接縫上之次墊條 → NG
const xs = m.L.faces[0].secX.filter((x) => Math.abs(x - 1220) > 5);
const m4 = A.solve(A.DEFAULTS, { secX: { X: xs } });
assert.strictEqual(m4.rules.find((r) => r.key === 'joint-X').status, 'ng');

// 判定門檻：≤ 90% OK，90～100% 警示，> 100% NG
assert.strictEqual(A.statusOf(0.9, 0.9), 'ok');
assert.strictEqual(A.statusOf(0.95, 0.9), 'warn');
assert.strictEqual(A.statusOf(1.01, 0.9), 'ng');

// 數量表不含價格欄位
const b = A.bom(m, 2);
assert.ok(b.items.every((it) => !('price' in it)));
assert.strictEqual(b.items.find((it) => it.key === 'ply').total, b.items.find((it) => it.key === 'ply').qty * 2);

// 依實際側壓分佈：上段間距大於下段
{ const z = A.solve({ ...A.DEFAULTS, prelap: 0, freeboard: 0 }).L.priZ; assert.ok(z[z.length - 1] - z[z.length - 2] > z[1] - z[0]); } // 預設 prelap 0.05／freeboard 0.1（行動版 8f5d5f1）時上下兩段間距相近，改以原幾何檢查
assert.ok(m.cases.primary.label.length > 0);

// 柱內繫：螺桿避開上頂樑、數量表含 PVC 套管
const mi = A.solve({ ...A.DEFAULTS, tieMode: 'inside' });
assert.strictEqual(mi.L.tieMode, 'inside');
assert.ok(mi.rules.filter((r) => r.key.startsWith('tieclash')).every((r) => r.status === 'ok'));
assert.ok(A.bom(mi, 1).items.some((it) => it.key === 'pvc'));

// 柱角斜撐：設計力改取模板頂側向力（行動版 eb8d2df）後預設可調斜撐桿即 OK；指定蜂巢鋼斜撐時列入數量表
assert.strictEqual(m.brace.type, 'adj');
assert.ok(m.brace.check.ratio <= 1);
{ const mB = A.solve({ ...A.DEFAULTS, braceType: 'bb' }), bB = A.bom(mB, 1);
  assert.strictEqual(mB.brace.type, 'bb');
  assert.ok(mB.brace.reach && mB.brace.z >= 0.5 * mB.L.H);
  assert.ok(mB.brace.adjLen >= 285 && mB.brace.adjLen <= 450);
  const bolt = bB.items.find((it) => it.key === 'braceBolt');
  assert.strictEqual(bolt.qty, mB.brace.n * (2 + mB.brace.bbPieces.length - 1) * 4);
  assert.ok(bB.items.some((it) => it.key === 'braceAdj') && bB.items.some((it) => it.key === 'bracePin'));
  assert.ok(mB.items.find((x) => x.key === 'brace').book === false); }
// 可調斜撐桿撐不到目標高度 → 警示；手動接最上層 → 超出長度 NG
const G0 = { prelap: 0, freeboard: 0 }; // 原幾何（行動版 8f5d5f1 預設改 0.05／0.1）
const ma = A.solve({ ...A.DEFAULTS, ...G0, braceType: 'adj' });
assert.strictEqual(ma.rules.find((r) => r.key === 'braceHt').status, 'warn');
const mb = A.solve({ ...A.DEFAULTS, ...G0, braceType: 'adj' }, { braceZ: A.solve({ ...A.DEFAULTS, ...G0 }).L.priZ.slice(-1)[0] });
assert.strictEqual(mb.rules.find((r) => r.key === 'brace').status, 'ng');

// 指定斜撐水平距：長度 = hypot(h, d)、夾角 = atan2(h, d)；夾角 > 75° 警示
const md = A.solve({ ...A.DEFAULTS, braceD: 800 });
assert.ok(Math.abs(md.brace.len - Math.hypot(md.brace.h, 800)) < 1e-6 && md.brace.d === 800);
assert.ok(md.brace.ang > 75 && md.rules.some((r) => r.key === 'braceAng' && r.status === 'warn'));
{ const k = md.brace.check; // 設計荷重取模板頂側向力 q·b，對底座取力矩，P = H / cosθ（行動版 eb8d2df）
  assert.strictEqual(k.qH, 1.5); assert.ok(Math.abs(k.H - k.qH * k.bTrib / 1000 * k.hTop / md.brace.h) < 1e-9);
  assert.ok(Math.abs(k.P - k.H / Math.cos(md.brace.angRad)) < 1e-9);
  const mp = A.solve({ ...A.DEFAULTS, braceD: 800, braceP0: 5 }); assert.strictEqual(mp.brace.check.P, 5); } // 指定 P0 取代

// 報告編號格式
assert.ok(/^SC-\d{8}-[0-9A-Z]{7}$/.test(A.reportId({ inp: A.DEFAULTS })));

// 牆模
const w = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 });
assert.ok(w.ok && w.overall !== 'ng');

// 牆模：上頂樑橫放、蜂巢鋼直立；手動修改後重新檢核
const w0 = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 });
assert.ok(w0.L.wall && w0.items.filter((x) => x.key !== 'platRail').every((x) => x.status === 'ok') && w0.res.members.some((x) => x.key === 'priCantilever'));
assert.ok(w0.rules.filter((r) => r.group !== '斜撐' && r.group !== '牆模單元').every((r) => r.status === 'ok'));
// 牆高 ≥ 6 m 單側斜撐 → 警示；雙側 → 支數加倍、無警示
assert.strictEqual(w0.rules.find((r) => r.key === 'braceSides').status, 'warn');
const w2 = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3, braceSides: 2 });
assert.ok(w2.brace.n === 2 * w0.brace.n && !w2.rules.some((r) => r.key === 'braceSides'));
// 柱：預設四面、每面 2 支（面寬 1.3 m）；相鄰兩面 → 警示
assert.ok(m.brace.faces === 4 && m.brace.per === 2 && m.brace.n === 8);
assert.ok(A.solve({ ...A.DEFAULTS, braceFaces: 2 }).rules.some((r) => r.key === 'braceFaces' && r.status === 'warn'));
// 系統模單元：預設全用 2.44 m 單元且足長（6 m 牆 = 2.44 × 3）；手動組合依輸入；直立蜂巢鋼位置由單元決定
assert.deepStrictEqual(w0.L.unitList, [2440, 2440, 2440]);
// 施工平台：牆預設 1 層（每支蜂巢鋼 1 支），柱預設不設；柱 2 層 → 每層 4 面 × 2 支，配斜撐座
assert.ok(w0.plat && w0.plat.z.length === 1 && w0.plat.n === w0.L.priX.length);
assert.strictEqual(m.plat, null);
{ const c2 = A.solve({ ...A.DEFAULTS, platLv: '2' }); assert.strictEqual(c2.plat, null); assert.ok(!A.bom(c2, 1).items.some((x) => /^plat(?!e)/.test(String(x.key)))); } // 柱模不提供施工平台（行動版 36ba5d0）
assert.deepStrictEqual(A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3, unitList: '2.44+2.44+1.22' }).L.unitList, [2440, 2440, 1220]);
assert.ok(A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3, unitList: '2.44+2.5' }).rules.some((r) => r.key === 'unitbad'));
// 可調斜撐桿最長 4.5 m（Push Pull AB5）
assert.strictEqual(require('../core/materials.js').BRACES[require('../core/materials.js').BRACES.length - 1].max, 4500);
const w1 = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 }, { priX: w0.L.priX.filter((_, i) => i !== 3) });
assert.deepStrictEqual(w1.L.priX, w0.L.priX);
// SCC：蜂巢鋼 0.85 m，支數增加
assert.ok(A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3, unitType: 'scc' }).L.priX.length > w0.L.priX.length);
// 單元固定件列入數量表
{ const it = A.bom(w0, 1).items; ['chan', 'chanBolt', 'clamp', 'clampPin', 'pipe', 'pipeDiag', 'swivel'].forEach((k) => assert.ok(it.some((x) => x.key === k), k)); }
// 螺桿移到上頂樑列上 → 衝突 NG
const tz = [...w0.L.tieZ]; tz[2] = w0.L.secZ[8];
assert.strictEqual(A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 }, { tieZ: tz }).rules.find((r) => r.key === 'tieclash-W').status, 'ng');
// 刪除水平接縫之上頂樑列 → NG
const sz = w0.L.secZ.filter((z) => Math.abs(z - 2440) > 5);
assert.strictEqual(A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 }, { wSecZ: sz }).rules.find((r) => r.key === 'joint-W').status, 'ng');
// 螺桿移到緊結鋼管層附近 → 警示
const tz3 = [...w0.L.tieZ]; tz3[1] = w0.L.pipeZ[0] + 50;
assert.strictEqual(A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 }, { tieZ: tz3 }).rules.find((r) => r.key === 'pipeclash').status, 'warn');

// 牆模斜撐：單側依間距配置、免 90° 斜撐座、插銷 2 支／支
const wb = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 });
assert.ok(wb.brace && wb.brace.wall && wb.brace.nSide === wb.brace.x.length);
// 牆斜撐位置只取直立蜂巢鋼位置，兩端必取，間距 ≤ braceSp
assert.ok(wb.brace.x.every((x) => wb.L.priX.includes(x)) && wb.brace.x[0] === wb.L.priX[0] && wb.brace.x[wb.brace.x.length - 1] === wb.L.priX[wb.L.priX.length - 1]);
assert.deepStrictEqual(A.pickBraceX([0, 1000, 2000, 3000, 4000], 2400), [0, 2000, 4000]);
const wbom = A.bom(wb, 1).items;
assert.ok(!wbom.some((it) => it.key === 'braceSeat'));
assert.strictEqual(wbom.find((it) => it.key === 'bracePin').qty, wb.brace.n * 2);
assert.ok(wb.L.pinZ.includes(wb.brace.z) && wb.brace.z >= 0.5 * wb.L.H - 1); // 斜撐座插銷對蜂巢鋼小孔（直立蜂巢鋼自模板底起，行動版 8f5d5f1）

// 牆螺桿避開加勁板／封板；斜撐上端位於插銷孔
assert.strictEqual(w0.rules.find((r) => r.key === 'tieobst').status, 'ok');
const tz2 = [...w0.L.tieZ]; tz2[1] = w0.L.priObst.find((o) => o.z > 600 && o.z < 3000).z;
assert.strictEqual(A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 }, { tieZ: tz2 }).rules.find((r) => r.key === 'tieobst').status, 'ng');
assert.ok(wb.brace.z && w0.L.pinZ.includes(wb.brace.z));

// 盤帽 = 螺桿 × 2（柱、牆）
[m, w0].forEach((mm) => { const it = A.bom(mm, 1).items; assert.strictEqual(it.find((x) => x.key === 'platenut').qty, it.find((x) => x.key === 'tie').qty * 2); });

// 繫桿容許拉力 = min(螺桿, 盤帽)；Ø26 珠牙無對應盤帽（另洽）
const M = require('../core/materials.js');
M.TIE_RODS.forEach((t) => assert.strictEqual(t.safeKgf, t.plate ? Math.min(t.rod, t.plate.safe) : t.rod));
// 螺桿僅 BS-84 珠牙 Ø17、Ø21 及 TR-81 鋼筋牙 Ø17（Ø26 僅用於單面牆模三角背架）
assert.deepStrictEqual(M.TIE_RODS.map((t) => t.key), ['BS17', 'BS21', 'TR17']);
// WN-94 無 Ø21 → 改用 WN-92P 並警示
const n94 = A.solve({ ...A.DEFAULTS, tieType: 'BS21', nutType: 'WN-94' });
assert.ok(n94.tieOpt.swapped && n94.rules.some((r) => r.key === 'nutswap' && r.status === 'warn'));
assert.strictEqual(A.solve({ ...A.DEFAULTS, nutType: 'WN-94' }).tieOpt.plate.code, 'WN-94');

// 牆模 PVC 套管 = 螺桿數，長 = 牆厚
{ const it = A.bom(w0, 1).items; const pvc = it.find((x) => x.key === 'pvc'); assert.ok(pvc && pvc.qty === 'by site' && pvc.note.includes(`${it.find((x) => x.key === 'tie').qty} 支`) && /300/.test(pvc.spec)); }

// 牆斜撐：每單元 2 排（單元兩端蜂巢鋼）；指定每排 2 支 → 下支、上下水平力相同
assert.deepStrictEqual(w0.brace.x, w0.L.units.flatMap((u) => [u.bbX[0], u.bbX[u.bbX.length - 1]]));
const wr2 = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3, braceRowN: '2' });
assert.ok(wr2.brace.lower && wr2.brace.perRow === 2 && wr2.brace.lower.check.P > wr2.brace.check.P) // 兩支各以全部側向力檢核，下支力臂短、軸力較大（行動版 eb8d2df）;
assert.strictEqual(A.bom(wr2, 1).items.find((x) => x.key === 'braceBase').qty, 2 * A.bom(w0, 1).items.find((x) => x.key === 'braceBase').qty);
// 槽鋼自動取 ≤ 單元寬之制式長；底端槽鋼加倍；斜拉每相鄰兩層 1 支
assert.ok(w0.L.units.every((u) => u.segs[0].chan <= u.w));
assert.strictEqual(A.bom(A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3, chanBottom: true }), 1).items.filter((x) => x.key === 'chan').reduce((a, x) => a + x.qty, 0), 2 * A.bom(w0, 1).items.filter((x) => x.key === 'chan').reduce((a, x) => a + x.qty, 0));
assert.strictEqual(w0.L.diagPairs, w0.L.pipeZ.length - 1);

console.log('advanced engine tests passed');
// 模板下搭預澆置段／模板頂高出（行動版 097f7e5）
{ const m2 = A.solve({ ...A.DEFAULTS, htotal: 4.55, prepour: 0.2, prelap: 0.15, freeboard: 0.2 });
  assert.ok(Math.abs(m2.h - 4.15) < 1e-9 && m2.L.H === 4500 && Math.abs(m2.hForm - 4.5) < 1e-9);
  assert.strictEqual(m2.pz(4500), 0); assert.ok(m2.pz(4300) === 0 && m2.pz(4200) > 0);
  assert.ok(!A.autoDesign({ ...A.DEFAULTS, prepour: 0.1, prelap: 0.2 }).ok); }
console.log('prelap/freeboard tests passed');
// 平台立桿每支托架 1 支（行動版 ea276e4）
{ const w = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3, unitType: 'scc' }); const it = A.bom(w, 1).items, q = (k) => (it.find((x) => x.key === k) || {}).qty;
  const per = w.L.units.reduce((a, u) => a + Math.max(2, u.n), 0) * w.plat.z.length; assert.strictEqual(q('platPost'), per); assert.strictEqual(q('platSwivel'), per * 2); }
console.log('platform post tests passed');
// 單面牆模（行動版 45f27a0）＋焊接檢核（進階版專屬，不列入計算書）
{ const W = { ...A.DEFAULTS, element: 'wall', B: 4.88, D: 0.3 };
  const d2 = A.solve(W), o1 = A.solve({ ...W, wallType: 1, tieLenIn: 900, braceSides: 2, platSides: 2 });
  assert.ok(o1.L.oneSide && o1.L.tieLen === 900 && o1.L.quantities.ties === d2.L.quantities.ties);
  assert.strictEqual(o1.brace.sides, 1); assert.strictEqual(o1.plat.sides, 1);
  const b = A.bom(o1, 1).items, q = (k) => (b.find((x) => x.key === k) || {}).qty;
  assert.strictEqual(q('platenut'), q('tie')); assert.ok(b.some((x) => x.key === 'weld') && !b.some((x) => x.key === 'pvc'));
  const wi = o1.items.find((x) => x.key === 'weld'); assert.ok(wi && wi.book === false);
  assert.ok(Math.abs(o1.weld.Ra - 147 * 0.707 * 6 * 100 * 2 / 1000) < 1e-9 && Math.abs(o1.weld.T - o1.res.tie.force) < 1e-9);
  assert.strictEqual(A.solve({ ...W, wallType: 1, weldCap: 50 }).weld.Ra, 50);
  const e1 = A.solve({ ...W, wallType: 1, tieLenIn: 500 }).rules.find((r) => r.key === 'tieEmb'); assert.strictEqual(e1.status, 'warn');
  const e2 = A.solve({ ...W, wallType: 1, tieLenIn: 2000 }).rules.find((r) => r.key === 'tieEmb'); assert.ok(e2.status === 'warn' && /太長/.test(e2.detail));
  assert.ok(!d2.weld && !d2.rules.some((r) => r.key === 'tieEmb')); }
console.log('one-side wall tests passed');
{ const W = { ...A.DEFAULTS, element: 'wall', B: 4.88, D: 0.3 }, d2 = A.solve(W), o1 = A.solve({ ...W, wallType: 1 });
  Object.entries(d2.L.quantities.primary).forEach(([l, n]) => assert.strictEqual(o1.L.quantities.primary[l] * 2, n));
  Object.entries(d2.L.quantities.secondary).forEach(([l, n]) => assert.strictEqual(o1.L.quantities.secondary[l] * 2, n));
  assert.strictEqual(o1.L.splices * 2, d2.L.splices); }
console.log('one-side quantity tests passed');
// 單面牆模螺桿長度自動（空白時依牆厚）
{ const W = { ...A.DEFAULTS, element: 'wall', B: 4.88, wallType: 1 };
  const a = A.solve({ ...W, D: 0.3 }), b = A.solve({ ...W, D: 2.0 });
  assert.strictEqual(a.L.tieLen, 700); assert.strictEqual(a.rules.find((r) => r.key === 'tieEmb').status, 'ok');
  assert.strictEqual(b.L.tieLen, 2400); assert.strictEqual(b.rules.find((r) => r.key === 'tieEmb').status, 'ok');
  assert.strictEqual(A.solve({ ...W, D: 0.15 }).L.tieLen, 650); }
console.log('auto tie length tests passed');
// 平台扶手／踏板制式長度串接（行動版 5806489）
{ const M = require('../core/materials.js');
  assert.deepStrictEqual(M.stdCombo(7320, [2400, 3000]), { 2400: 2, 3000: 1 });
  const w = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 }), it = A.bom(w, 1).items;
  const q = (k) => (it.find((x) => x.key === k) || {}).qty;
  assert.ok(q('platRail-2400') === 6 && q('platPlank-2420') === 9 && !q('platRail-3000')); // 系統模：每單元（2.44）每側 L2400 ×2、2420 ×3
  const w2 = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3, unitList: '3.05+3.05' }), it2 = A.bom(w2, 1).items;
  assert.ok((it2.find((x) => x.key === 'platRail-3000') || {}).qty === 4); }
console.log('platform std length tests passed');
// 單元續接螺桿（行動版 1e590f2）
{ const w = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 }), it = A.bom(w, 1).items;
  const rods = it.find((x) => x.key === 'jointRod').qty; assert.ok(/長度不拘/.test(it.find((x) => x.key === 'jointRod').spec));
  assert.ok(w.L.joints.length === 2 && w.L.linkZ.length === Math.max(2, Math.round(w.L.H / 2000)));
  assert.strictEqual(rods, 2 * w.L.linkZ.length * 2); assert.strictEqual(it.find((x) => x.key === 'jointNut').qty, rods * 2);
  assert.ok(w.L.linkZ.every((z) => w.L.tieZ.every((t) => Math.abs(t - z) >= 100) && (z - (w.L.priZ0 ?? 50) - 75) % 150 === 0)); // 大孔：距端 75 起每 150
  const o = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3, wallType: 1 });
  assert.strictEqual(A.bom(o, 1).items.find((x) => x.key === 'jointRod').qty, rods / 2);
  assert.strictEqual(w.rules.find((r) => r.key === 'jointRod').status, 'ok'); }
console.log('joint rod tests passed');
// L 型柱模（行動版 a6a8aa0）
// 預設 1.3×1.3 自 83b0e55 起改選雙向補穿柱，故以 0.6×0.6（只用角隅）測
{ const c = A.solve({ ...A.DEFAULTS, tieMode: 'corner', B: 0.6, D: 0.6 }), it = A.bom(c, 1).items, q = (k) => (it.find((x) => x.key === k) || {}).qty;
  assert.ok(c.L.corner && c.L.tieMode === 'outside' && c.cornerOnly && Math.abs(c.tieShare - Math.SQRT1_2) < 1e-12);
  const nl = c.L.levels; assert.ok(q('rectConn') === 2 * nl && q('rectConnBolt') === 16 * nl && q('diagSeat') === 4 * nl && q('cornerRod') === 2 * nl && q('cornerNut') === 4 * nl && !q('tie') && q('beamClip') === c.L.quantities.beamClips && q('beamClip') >= c.L.secLines * nl * 2);
  assert.ok(c.items.some((x) => x.key === 'rectConn') && c.items.some((x) => x.key === 'priAxial'));
  const priTot = Object.values(c.L.quantities.primary).reduce((a, b) => a + b, 0); assert.ok(priTot >= 4 * nl);
  // 層距不足時補穿柱螺桿
  const f = A.solve({ ...A.DEFAULTS, tieMode: 'corner', B: 2.0, D: 2.0, tieType: A.DEFAULTS.tieType, priType: '2C75' });
  if (f.L.tieMode === 'inside') assert.ok(/穿柱螺桿/.test(f.cornerTxt) && !f.cornerOnly && A.bom(f, 1).items.some((x) => x.key === 'pvc')); }
// L 型 Top Beam Clip：搭接段兩支上頂樑各計（行動版 2266de9；柱 1.5×1.3、H 6.1 → 384 組）
{ const c = A.solve({ ...A.DEFAULTS, tieMode: 'corner', B: 1.5, D: 1.3, htotal: 6.1 });
  assert.strictEqual(A.bom(c, 1).items.find((x) => x.key === 'beamClip').qty, c.L.quantities.beamClips); }
// L 型：只用角隅 vs 角隅＋長邊面單向補穿柱螺桿（行動版 4b2f197）
// 自 83b0e55 起另有雙向補穿柱候選；以 2.0×1.2、H4（單向較少層）測單向分支
{ const h = A.solve({ ...A.DEFAULTS, tieMode: 'corner', B: 2.0, D: 1.2, htotal: 4.0 });
  assert.ok(h.L.tieDir === 'X' && h.L.tieMode === 'inside' && h.hybChk && h.L.shortSpan > 0 && /角隅＋X 向/.test(h.cornerTxt));
  assert.ok(['shortPri', 'cornerRodT', 'rectConn', 'priAxial'].every((k) => h.items.some((x) => x.key === k)));
  assert.ok(Math.abs(h.hybChk.T - Math.hypot(h.hybChk.RL, h.hybChk.RS)) < 1e-9 && h.hybChk.R === Math.max(h.hybChk.RL, h.hybChk.RS));
  const it = A.bom(h, 1).items; assert.ok(it.find((x) => x.key === 'pvc').spec === `長 1200 mm` && it.some((x) => x.key === 'cornerChan'));
  assert.ok(h.L.corner.chanLen % 500 === 0 && h.L.corner.chanLen >= h.L.priZ[h.L.priZ.length - 1] - h.L.priZ[0] + 200); }
// 斜撐指定設計軸力 P0、六角頭插銷、施工平台插銷（行動版 4b2f197）
{ const M2 = require('../core/materials.js');
  assert.ok(Math.abs(M2.HEX_PIN.Va - 107.5) < 0.1 && Math.abs(M2.HEX_PIN.Rb - 73.4) < 0.1); // 10B33 10.9 級；蜂巢鋼腹板承壓
  const b0 = A.solve(A.DEFAULTS), b1 = A.solve({ ...A.DEFAULTS, braceP0: 62 });
  assert.ok(b1.brace.check.P === Math.max(b1.res.tie.force, 62) && b1.pinChk.P >= 62 && b1.pinChk.ratio > b0.pinChk.ratio);
  assert.ok(Math.abs(b1.pinChk.ratio - Math.max(b1.pinChk.P / (2 * M2.HEX_PIN.Va), b1.pinChk.P / M2.HEX_PIN.Rb)) < 1e-9 && b1.items.some((x) => x.key === 'bracePin' && x.book !== false)); // 雙剪
  const w = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 });
  assert.ok(w.platChk && w.platChk.q === 2.45 && w.platChk.ratio === Math.max(w.platChk.r1, w.platChk.r2) && w.items.some((x) => x.key === 'platPinChk'));
  assert.ok(w.platRailChk && Math.abs(w.platRailChk.ratio - 0.918) < 0.01 && w.platPlankChk && w.platPlankChk.ratio > 0); } // 護欄桿柱約 92%（公司計算書 1388/1512）
console.log('L-type hybrid / pin tests passed');
console.log('L-type column tests passed');
// Top Beam Clip（上頂樑夾具）：柱模、牆模每交點 2 組
{ const c = A.solve(A.DEFAULTS), w = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 });
  assert.strictEqual(A.bom(c, 1).items.find((x) => x.key === 'beamClip').qty, 336); // 搭接段兩支上頂樑各計（行動版 41ee83a：預設柱 240→336）
  assert.strictEqual(A.bom(w, 1).items.find((x) => x.key === 'beamClip').qty, w.L.quantities.beamClips); assert.ok(w.L.quantities.beamClips >= w.L.secZ.length * w.L.priX.length * 2 * 2);
  const o = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3, wallType: 1 });
  assert.strictEqual(A.bom(o, 1).items.find((x) => x.key === 'beamClip').qty, o.L.quantities.beamClips); assert.ok(o.L.quantities.beamClips >= o.L.secZ.length * o.L.priX.length * 2); }
console.log('beam clip tests passed');
// 斜撐優先：平台避開斜撐，斜撐上端不因平台降低；層距上限可輸入（行動版 36ba5d0）
{ const w2 = A.solve({ ...A.DEFAULTS, element: 'wall', B: 7.32, D: 0.3, platLv: '3' }), w0 = A.solve({ ...A.DEFAULTS, element: 'wall', B: 7.32, D: 0.3 });
  assert.ok(w2.brace.z === w0.brace.z && !w2.brace.lowered && w2.plat.z.length >= 1);
  const w3 = A.solve({ ...A.DEFAULTS, element: 'wall', B: 7.32, D: 0.3, platLv: '3', platGapMax: 3000 });
  assert.ok(w3.plat.z.length >= w2.plat.z.length); }
console.log('brace-first platform tests passed');

// 牆模上頂樑依側壓分段配置（行動版 22cea4e）：下密上疏、列數少於等距配置
{
  const W = { ...A.DEFAULTS, element: 'wall', B: 2.44, D: 0.3, htotal: 5.9, freeboard: 0.05, hydro: true };
  const g = A.solve(W), u = A.solve({ ...W, s1grade: false });
  assert.ok(g.L.s1graded && !u.L.s1graded);
  assert.ok(g.L.secZ.length < u.L.secZ.length, '分段配置列數須少於等距');
  const Z = g.L.secZ, gaps = Z.slice(1).map((z, i) => z - Z[i]);
  assert.ok(gaps[gaps.length - 2] >= gaps[1], '下密上疏');
  assert.ok(g.cases.plywood && g.cases.secondary.s1 > 0);
  assert.ok(/^列距依側壓分段 \d+～\d+，下密上疏$/.test(A.s1Tx(g.L)));
  const dw = A.solve({ ...A.DEFAULTS, element: 'wall' }), du = A.solve({ ...A.DEFAULTS, element: 'wall', s1grade: false });
  assert.strictEqual(dw.L.secZ.length, 19); assert.strictEqual(du.L.secZ.length, 19);
  // 分段列距上限 s1cap（行動版 43f0c73，預設 350）：上限越小列數越多，且各列距不超過上限
  assert.strictEqual(g.L.secZ.length, 29);
  // 最上列上頂樑距模板頂 140、最下列距底 25（行動版 d366318，依公司圖）
  for (const mm of [g, u, dw, du]) { const ZZ = mm.L.secZ; assert.strictEqual(Math.round(ZZ[0]), 25); assert.strictEqual(Math.round(mm.L.H - ZZ[ZZ.length - 1]), 140); }
  // 列距尾數取 5 或 0（行動版 0f74445）
  assert.ok(gaps.every((d) => Math.abs(d / 5 - Math.round(d / 5)) < 1e-6), '列距須為 5 mm 整數倍');
  const c3 = A.solve({ ...W, s1cap: 200 });
  assert.ok(c3.L.secZ.length > g.L.secZ.length);
  assert.ok(c3.L.secZ.slice(1).every((z, i) => z - c3.L.secZ[i] <= 200 + 1e-6));
  console.log('graded top beam tests passed');
}

// 牆模跨片續接螺桿＋盤帽（行動版 39e05ea）：接縫數 ×（單面 1／雙面 2）× 每縫層數
{
  const q = (mm, k) => (A.bom(mm, 1).items.find((x) => x.key === k) || {}).qty;
  const w6 = A.solve({ ...A.DEFAULTS, element: 'wall', B: 7.32, D: 0.3 });
  const n = w6.L.units.length; assert.ok(n === 3);
  assert.strictEqual(q(w6, 'seamRod'), (n - 1) * 2 * 3); assert.strictEqual(q(w6, 'seamNut'), (n - 1) * 2 * 3 * 2);
  const w1 = A.solve({ ...A.DEFAULTS, element: 'wall', B: 7.32, D: 0.3, wallType: 1, seamLv: 4, seamLen: 900 });
  assert.strictEqual(q(w1, 'seamRod'), (n - 1) * 4);
  assert.ok(/長 900 mm/.test(A.bom(w1, 1).items.find((x) => x.key === 'seamRod').spec));
  assert.strictEqual(q(A.solve({ ...A.DEFAULTS, element: 'wall', B: 2.44, D: 0.3 }), 'seamRod'), undefined);
  assert.strictEqual(q(A.solve(A.DEFAULTS), 'seamRod'), undefined);
  console.log('wall seam splice rod tests passed');
}

// 牆模直立蜂巢鋼底端搭設（行動版 1357728）：楔木（預設）／下調整座／落地
{
  const W = { ...A.DEFAULTS, element: 'wall', B: 2.44, D: 0.3, prepour: 0.3, prelap: 0.05, htotal: 6.215, freeboard: 0.215, hydro: true };
  const it = (mm) => A.bom(mm, 1).items, q = (mm, k) => (it(mm).find((x) => x.key === k) || {}).qty;
  const sumBB = (mm) => it(mm).filter((x) => x.key === 'pri').reduce((s, x) => s + (+String(x.spec).slice(2)) * x.qty, 0);
  const wd = A.solve(W), jk = A.solve({ ...W, bbFoot: 'jack' }), gd = A.solve({ ...W, bbFoot: 'ground' });
  assert.strictEqual(wd.L.bbFoot, 'wedge'); assert.strictEqual(wd.L.footGap, 250);
  assert.strictEqual(q(wd, 'bbWedge'), 'by site'); assert.strictEqual(q(wd, 'bbJack'), undefined);
  assert.strictEqual(q(jk, 'bbJack'), jk.L.priX.length * 2); assert.strictEqual(q(jk, 'bbWedge'), undefined);
  assert.strictEqual(q(gd, 'bbJack'), undefined); assert.strictEqual(q(gd, 'bbWedge'), undefined);
  assert.strictEqual(Math.round(gd.L.priZ0), -250); assert.ok(Math.abs(wd.L.priZ0) < 1e-9);
  assert.ok(sumBB(gd) > sumBB(wd), '落地時蜂巢鋼須延伸至地面');
  assert.ok(gd.L.pri.total >= gd.L.H + 250);
  const one = A.solve({ ...W, wallType: 1, bbFoot: 'jack' }); assert.strictEqual(q(one, 'bbJack'), one.L.priX.length);
  assert.strictEqual(q(A.solve({ ...W, prepour: 0, prelap: 0 }), 'bbWedge'), undefined); // 無墊高則不列
  console.log('wall BB foot tests passed');
}

// 螺桿拉力依實際支點反力（行動版 aad3a4d）：2.4×2.4 柱、H2.7、穿柱螺桿 → 3 層；牆螺桿取連續梁支點反力
{
  const D = require('../core/design.js');
  const an = D.beamAnalyze([150, 1200, 2250], () => 1, 0, 2400); // 兩跨連續＋兩端外伸，中支點反力 > 平均分配
  assert.ok(Math.abs(Math.abs(an.R.reduce((a, b) => a + b, 0)) - 2400) < 1); // 反力合計＝總載重（中支點 1280，平均分配僅 800）
  assert.ok(Math.max(...an.R.map(Math.abs)) > 2400 / 3 * 1.2);
  const c = A.solve({ ...A.DEFAULTS, B: 2.4, D: 2.4, htotal: 2.7, tieMode: 'inside' });
  assert.strictEqual(c.L.levels, 3); assert.ok(c.coefPri && c.coefPri.beam);
  assert.ok(c.items.find((x) => x.key === 'tie').ratio <= 1);
  const w = A.solve({ ...A.DEFAULTS, element: 'wall' });
  const lv = w.levelInfo || [];
  assert.ok(Math.abs(Math.max(...lv.map((x) => x.tie)) - w.res.tie.force) < 0.05 || !lv.length);
  console.log('tie reaction tests passed');
}

// L 型＋雙向補穿柱螺桿（行動版 83b0e55）：1.3×1.3 預設 → 角隅＋雙向（每面 1 支），角隅斜拉螺桿取兩向端部反力合力
{
  const c = A.solve({ ...A.DEFAULTS, tieMode: 'corner' });
  assert.strictEqual(c.L.tieDir, 'XY'); assert.ok(c.bothChk && c.L.cornerRw && c.L.cornerRw.T > c.L.cornerRw.R);
  assert.strictEqual(c.L.tieX.length, 1); assert.strictEqual(c.L.tieY.length, 1);
  assert.ok(/雙向補穿柱螺桿/.test(c.cornerTxt) && c.items.some((x) => x.key === 'cornerRodT') && c.overall !== 'ng');
  assert.ok(/\d+／\d+ mm/.test(A.bom(c, 1).items.find((x) => x.key === 'pvc').spec));
  console.log('L-type two-way tie tests passed');
}

// 穿柱／穿牆螺桿做法（行動版 807a6fb）：PVC 套管／不用套管／埋入段＋兩端可回收
{
  const it = (o) => A.bom(A.solve({ ...A.DEFAULTS, ...o }), 1).items, has = (a, k) => a.some((x) => x.key === k || x.key.startsWith(k + '-'));
  const w = { element: 'wall', D: 0.3 };
  const p = it({ ...w, tieSleeve: 'pvc' }), n = it({ ...w, tieSleeve: 'none' }), c = it({ ...w, tieSleeve: 'coupler' });
  assert.ok(has(p, 'pvc') && has(p, 'tie') && /抽出回收/.test(p.find((x) => x.key === 'tie').note));
  assert.ok(!has(n, 'pvc') && has(n, 'tieCut') && /埋入不回收/.test(n.find((x) => x.key === 'tie').note));
  const ties = p.find((x) => x.key === 'tie').qty;
  assert.ok(!has(c, 'pvc') && !c.some((x) => x.key === 'tie'));
  assert.strictEqual(c.find((x) => x.key === 'tieEmb-200').qty, ties); // 牆厚 300 − 2×40 → 200
  assert.strictEqual(c.find((x) => x.key === 'tieCoupler').qty, 2 * ties);
  assert.strictEqual(c.filter((x) => x.key.startsWith('tieOut-')).reduce((a, x) => a + x.qty, 0), 2 * ties);
  // 柱外繫、單面牆不適用（維持原項目）
  assert.ok(it({ tieSleeve: 'coupler' }).some((x) => x.key === 'tie'));
  assert.ok(it({ ...w, wallType: 1, tieSleeve: 'coupler' }).some((x) => x.key === 'tie'));
  console.log('tie sleeve method tests passed');
}

// L 型螺桿配置手動指定、蓮霧頭（行動版 0316fa7）
{
  const L0 = { ...A.DEFAULTS, tieMode: 'corner', B: 2.4, D: 2.4, htotal: 3.0 };
  const au = A.solve(L0), bo = A.solve({ ...L0, cornerPlan: 'both' }), co = A.solve({ ...L0, cornerPlan: 'corner' });
  assert.strictEqual(au.L.tieDir, 'XY'); assert.strictEqual(au.L.tiesPerLevel, 2);
  assert.strictEqual(bo.L.tiesPerLevel, 4); assert.ok(/手動指定/.test(bo.cornerTxt) && /自動會選/.test(bo.cornerTxt));
  assert.ok(!co.L.tieDir && co.L.tieMode === 'outside' && /手動指定：只用角隅/.test(co.cornerTxt));
  const it = A.bom(A.solve({ ...A.DEFAULTS, element: 'wall', tieSleeve: 'coupler' }), 1).items;
  assert.strictEqual(it.find((x) => x.key === 'tieCone').qty, it.find((x) => x.key === 'tieCoupler').qty);
  console.log('L-type manual plan / cone tests passed');
}
