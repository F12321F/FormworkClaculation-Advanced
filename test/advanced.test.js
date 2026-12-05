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
const z = m.L.priZ.filter((_, i) => i !== 6);
const m2 = A.solve(A.DEFAULTS, { priZ: z });
assert.ok(m2.manual);
assert.strictEqual(m2.L.levels, m.L.levels - 1);
assert.ok(m2.items.find((x) => x.key === 'secondary').ratio > m.items.find((x) => x.key === 'secondary').ratio);

// 上頂樑上段起點上移使搭接段內主墊條不足 2 排 → NG
const sec = { pieces: [...m.L.sec.pieces], starts: [...m.L.sec.starts] };
sec.starts[1] = 4400;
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

// 牆模
const w = A.solve({ ...A.DEFAULTS, element: 'wall', B: 6, D: 0.3 });
assert.ok(w.ok && w.overall !== 'ng');

console.log('advanced engine tests passed');
