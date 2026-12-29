/**
 * 進階版介面分頁（同行動版 406471d～dbc58ed 之精神，配合進階版三欄版面）：
 * - 輸入區：每個 <details data-tab> 一個分頁鍵，另有「全部」；群組被程式隱藏（hidden）時其分頁鍵自動隱藏
 * - 結果區：配置圖／平面圖／立面圖／斷面圖／設計檢核／材料數量表／全部（data-rt 標記所屬分頁）
 *   非作用中的圖面移到畫面外（不 display:none），CAD／PDF／Excel 匯出仍可讀取圖形尺寸
 * 只改畫面，不影響計算、列印及匯出。
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const store = {
    get: (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  };

  // ------------------------------------------------------------ 輸入分頁
  const IN_LABEL = { proj: '工程', struct: '結構', pour: '澆置', ply: '合板', member: '墊條與繫桿', unit: '牆模單元', brace: '斜撐', plat: '施工平台', chk: '檢核設定' };
  const inBar = $('inTabs'), inputs = $('inputs');
  const groups = [...inputs.querySelectorAll('details[data-tab]')];
  const IN_KEY = 'fwAdv.inTab';
  let inCur = store.get(IN_KEY, 'struct');
  const inBtn = (k, t) => `<button type="button" class="itab" data-k="${k}" role="tab">${t}</button>`;
  inBar.innerHTML = groups.map((g) => inBtn(g.dataset.tab, IN_LABEL[g.dataset.tab] || g.querySelector('summary').textContent)).join('') + inBtn('all', '全部');
  const legendOf = (g) => (g.dataset.tab === 'brace' ? (g.querySelector('summary').textContent.trim() || '斜撐').replace(/^柱角|^牆模/, '') : null);
  function applyIn() {
    const vis = (g) => !g.hidden;
    if (inCur !== 'all' && !groups.some((g) => g.dataset.tab === inCur && vis(g))) inCur = 'struct';
    groups.forEach((g) => {
      const on = inCur === 'all' || g.dataset.tab === inCur;
      g.classList.toggle('tab-off', !on);
      if (on && inCur !== 'all') g.open = true;
    });
    inBar.querySelectorAll('.itab').forEach((b) => {
      const g = groups.find((x) => x.dataset.tab === b.dataset.k);
      b.hidden = !!g && !vis(g);
      b.classList.toggle('on', b.dataset.k === inCur);
      const lg = g && legendOf(g); if (lg) b.textContent = lg;
    });
    document.body.classList.toggle('in-all', inCur === 'all');
  }
  inBar.addEventListener('click', (e) => {
    const b = e.target.closest('.itab'); if (!b) return;
    inCur = b.dataset.k; store.set(IN_KEY, inCur); applyIn();
    inputs.scrollTop = 0;
  });
  const mo = new MutationObserver(applyIn);
  groups.forEach((g) => mo.observe(g, { attributes: true, attributeFilter: ['hidden'] }));
  const bl = $('braceLegend'); if (bl) mo.observe(bl, { childList: true, characterData: true, subtree: true });
  applyIn();

  // ------------------------------------------------------------ 結果分頁
  const RT = [['dwg', '配置圖'], ['plan', '平面圖'], ['elev', '立面圖'], ['sect', '斷面圖'], ['chk', '設計檢核'], ['bom', '材料數量表'], ['all', '全部']];
  const rBar = $('resTabs'), panes = [...document.querySelectorAll('#viewDesign .center [data-rt]')];
  const RT_KEY = 'fwAdv.resTab';
  let rCur = store.get(RT_KEY, 'dwg');
  if (!RT.some(([k]) => k === rCur)) rCur = 'dwg';
  rBar.innerHTML = RT.map(([k, t]) => `<button type="button" class="rtab" data-k="${k}" role="tab">${t}${k === 'chk' ? ' <span class="rbadge" id="rtBadge"></span>' : ''}</button>`).join('');
  function applyRes() {
    panes.forEach((p) => p.classList.toggle('rt-off', rCur !== 'all' && !p.dataset.rt.split(/\s+/).includes(rCur)));
    rBar.querySelectorAll('.rtab').forEach((b) => b.classList.toggle('on', b.dataset.k === rCur));
    document.body.classList.toggle('rt-single', ['plan', 'elev', 'sect'].includes(rCur));
    window.dispatchEvent(new Event('resize'));
  }
  rBar.addEventListener('click', (e) => {
    const b = e.target.closest('.rtab'); if (!b) return;
    rCur = b.dataset.k; store.set(RT_KEY, rCur); applyRes();
  });
  // 設計檢核分頁鍵同步顯示 OK／⚠／NG
  const badge = $('badge'), rb = $('rtBadge');
  const syncBadge = () => { const c = ['ng', 'warn', 'ok'].find((x) => badge.classList.contains(x)); rb.className = 'rbadge ' + (c || ''); rb.textContent = c ? { ok: 'OK', warn: '⚠', ng: 'NG' }[c] : ''; };
  if (badge && rb) { new MutationObserver(syncBadge).observe(badge, { attributes: true, childList: true, characterData: true, subtree: true }); syncBadge(); }
  applyRes();

  window.__advTabs = { setIn: (k) => { inCur = k; applyIn(); }, setRes: (k) => { rCur = k; applyRes(); } };
})();

// ------------------------------------------------------------ 計算依據視窗（同行動版 406471d）
(function () {
  'use strict';
  const fm = document.getElementById('formula'), btn = document.getElementById('btnFormula');
  if (!fm || !btn) return;
  const open = (v) => {
    if (v) {
      const r = window.__adv && window.__adv.model && window.__adv.model.r;
      fm.querySelectorAll('.ftable tr[data-f]').forEach((tr) => tr.classList.toggle('active', !!r && tr.dataset.f === r.formulaKey));
      document.getElementById('fmUsed').textContent = r && r.formulaLabel ? `本案採用：${r.formulaLabel}` : '';
    }
    fm.classList.toggle('open', v); document.body.classList.toggle('fm-open', v);
  };
  btn.addEventListener('click', () => open(true));
  document.getElementById('fmClose').addEventListener('click', () => open(false));
  fm.addEventListener('click', (e) => { if (e.target === fm) open(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && fm.classList.contains('open')) open(false); });
})();
