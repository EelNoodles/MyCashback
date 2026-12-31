(function () {
  'use strict';
  const A = window.App;
  const { esc, icon } = A;
  const F = A.fmt;
  const $ = (id) => document.getElementById(id);

  const state = { points: [], current: null, histories: [], expiries: [], estimates: { items: [] }, hType: 'earn' };

  // Signed amount: +12 / −30 / ±0, and the matching text colour.
  const signed = (n) => (n > 0 ? '+' + F.num(n) : n < 0 ? '−' + F.num(-n) : '±0');
  const toneOf = (n) => (n > 0 ? 'text-emerald-600 dark:text-emerald-400' : n < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-300');
  const estDaysLabel = (d) => (d < 0 ? '可能已過期' : d === 0 ? '今天可能到期' : `約 ${d} 天後到期`);
  const daysLabel = (d) => (d < 0 ? '已過期' : d === 0 ? '今天到期' : `${d} 天後到期`);

  function pointRow(p) {
    const exp = p.nextExpiry;
    const expBadge = exp
      ? (exp.estimated
        ? `<span class="badge ${exp.daysLeft > 30 ? 'badge-slate' : (exp.daysLeft >= 0 && exp.daysLeft <= 7 ? 'badge-rose' : 'badge-amber')}">約 ${F.num(exp.remaining)} 點 ${exp.daysLeft > 30 ? `${F.date(exp.expiryDate)} 到期` : estDaysLabel(exp.daysLeft)}</span>`
        : `<span class="badge ${exp.daysLeft <= 7 ? 'badge-rose' : 'badge-amber'}">${F.num(exp.remaining ?? exp.amount)} 點 ${daysLabel(exp.daysLeft)}</span>`)
      : '';
    const month = p.monthNet
      ? `<span class="text-[12px] muted">本月 <span class="money ${toneOf(p.monthNet)}">${signed(p.monthNet)}</span></span>`
      : '';
    return `<button type="button" class="row row-tap w-full text-left" data-point="${p.id}">
      ${A.avatar(p.name, p.imageUrl)}
      <span class="min-w-0 flex-1">
        <span class="block truncate text-[15px] font-semibold">${esc(p.name)}</span>
        <span class="mt-0.5 flex flex-wrap items-center gap-1.5">${p.issuer ? `<span class="text-[12px] muted">${esc(p.issuer)}</span>` : ''}${month}${expBadge}</span>
      </span>
      <span class="shrink-0 text-right">
        <span class="block text-[17px] font-bold money">${F.num(p.currentBalance)}</span>
        ${p.value != null ? `<span class="block text-[12px] muted money">≈ ${F.money(p.value, { decimals: 0 })}</span>` : ''}
      </span>
    </button>`;
  }

  function renderSummary(s) {
    $('sumBalance').textContent = F.num(s.totalBalance);
    $('sumValue').textContent = s.totalValue != null ? `約值 ${F.money(s.totalValue, { decimals: 0 })}` : '';
    const net = $('sumNet');
    net.textContent = signed(s.month.net);
    net.className = `stat-value money ${toneOf(s.month.net)}`;
    $('sumEarned').textContent = '+' + F.num(s.month.earned);
    $('sumSpent').textContent = '−' + F.num(s.month.spent);
    const adj = $('sumAdjusted');
    adj.textContent = signed(s.month.adjusted);
    adj.className = `mt-0.5 font-bold money ${toneOf(s.month.adjusted)}`;
    const ex = s.expiring;
    $('sumExp7').textContent = `${F.num(ex.within7)} 點`;
    $('sumExp7').classList.toggle('text-rose-600', ex.within7 > 0);
    $('sumExp30').textContent = `${F.num(ex.within30)} 點`;
    $('sumExp30').classList.toggle('text-amber-600', ex.within30 > 0);

    $('expiringSection').hidden = !ex.items.length;
    $('expiringMeta').textContent = ex.overdue > 0 ? `${F.num(ex.overdue)} 點已過期待處理` : '30 天內，依到期日排序';
    $('expiringList').innerHTML = ex.items.map((x) => `<div class="row">
      <button type="button" class="flex min-w-0 flex-1 items-center gap-3 text-left" data-point="${x.pointId}">
        ${A.avatar(x.pointName || '?', x.imageUrl)}
        <span class="min-w-0 flex-1">
          <span class="block truncate text-[15px] font-semibold">${esc(x.pointName || '點數')}</span>
          <span class="block text-[12px] muted">${x.estimated ? '估算 ' : ''}${F.date(x.expiryDate, { year: true })}${x.lastExpiryDate !== x.expiryDate ? ` 起，到 ${F.date(x.lastExpiryDate)}` : ''}${x.extendBy && x.daysLeft >= 0 ? `・再${x.extendBy === 'any' ? '獲得或使用' : '獲得'}一次可延長` : ''}${x.usedAmount > 0 ? `・原 ${F.num(x.amount)}，已用 ${F.num(x.usedAmount)}` : ''}</span>
        </span>
        <span class="shrink-0 text-right">
          <span class="block text-[17px] font-bold money">${F.num(x.remaining)}</span>
          <span class="badge ${x.daysLeft <= 7 && !(x.estimated && x.daysLeft < 0) ? 'badge-rose' : 'badge-amber'}">${x.estimated ? estDaysLabel(x.daysLeft) : daysLabel(x.daysLeft)}</span>
        </span>
      </button>
      ${x.estimated
    ? `<button type="button" class="btn btn-xs btn-tonal shrink-0" data-quick-change="${x.daysLeft < 0 ? 'set' : 'spend'}" data-quick-point="${x.pointId}">${x.daysLeft < 0 ? '校正' : '使用'}</button>`
    : `<button type="button" class="btn btn-xs btn-tonal shrink-0" data-quick-use="${x.expiryId}" data-quick-point="${x.pointId}">使用</button>`}
    </div>`).join('');
  }

  async function loadPoints() {
    try {
      const [points, summary] = await Promise.all([A.get('/points'), A.get('/points/summary')]);
      state.points = points;
      renderSummary(summary);
      renderTrend();
      $('pointCount').textContent = state.points.length ? `${state.points.length} 種` : '';
      $('pointList').innerHTML = state.points.length
        ? `<div class="card overflow-hidden"><div class="list">${state.points.map(pointRow).join('')}</div></div>`
        : `<div class="card">${A.emptyState('star', '還沒有點數', '記下各家點數與到期日，到期前會提醒你', `<button class="btn btn-primary btn-sm" data-new-point>${icon('plus', 'i-sm')}新增點數</button>`)}</div>`;
    } catch (err) {
      $('pointList').innerHTML = `<div class="card">${A.errorState(err)}</div>`;
    }
  }

  // ─── Detail ───
  const TYPE_LABEL = { earn: '獲得', spend: '使用', set: '校正餘額' };
  // Every row shows its change from the previous entry — including 校正
  // rows, whose delta the server derives from the balance before them.
  function historyRow(h) {
    const d = Number(h.delta);
    const isSet = h.changeType === 'set';
    const target = h.targetBalance != null ? h.targetBalance : h.balanceAfter;
    return `<button type="button" class="row row-tap w-full text-left" data-history="${h.id}">
      <span class="min-w-0 flex-1"><span class="block truncate text-sm font-semibold">${esc(h.note || TYPE_LABEL[h.changeType])}</span><span class="block text-[12px] muted">${F.datetime(h.occurredAt)}・餘額 ${F.num(h.balanceAfter)}</span></span>
      <span class="shrink-0 text-right">
        <span class="block text-[15px] font-bold money ${toneOf(d)}">${signed(d)}</span>
        ${isSet ? `<span class="block text-[11px] muted money">校正為 ${F.num(target)}</span>` : ''}
      </span>
    </button>`;
  }
  function usageRow(u) {
    return `<li class="flex items-center gap-2 text-[12px]">
      <span class="muted">${F.datetime(u.usedAt)}</span>
      <span class="font-semibold money text-rose-600 dark:text-rose-400">使用 ${F.num(u.amount)}</span>
      <span class="min-w-0 flex-1 truncate muted">${esc(u.note || '')}${u.historyId ? '' : '（未扣餘額）'}</span>
      <button type="button" class="icon-btn !h-7 !w-7" data-del-usage="${u.id}" aria-label="刪除這筆使用"><svg class="i i-sm"><use href="#i-trash"/></svg></button>
    </li>`;
  }
  function expiryRow(x) {
    const dismissed = x.status === 'dismissed';
    const usedUp = x.remaining <= 0;
    const tone = dismissed ? (usedUp ? 'badge-green' : 'badge-slate') : (x.daysLeft <= 7 ? 'badge-rose' : 'badge-amber');
    const label = dismissed ? (usedUp ? '已用完' : '已解除') : daysLabel(x.daysLeft);
    const usages = x.usages || [];
    const pct = x.amount > 0 ? Math.min(100, Math.round((x.usedAmount / x.amount) * 100)) : 0;
    return `<div class="px-4 py-3 ${dismissed ? 'opacity-60' : ''}">
      <div class="flex items-center gap-2">
        <button type="button" class="min-w-0 flex-1 text-left" data-expiry="${x.id}">
          <span class="block text-sm font-semibold">${x.usedAmount > 0 ? `剩 ${F.num(x.remaining)} 點` : `${F.num(x.amount)} 點`}・${F.date(x.expiryDate, { year: true })} 到期</span>
          <span class="block text-[12px] muted">${x.usedAmount > 0 ? `原 ${F.num(x.amount)} 點，已用 ${F.num(x.usedAmount)}` : '尚未使用'}${x.note ? '・' + esc(x.note) : ''}</span>
        </button>
        <span class="badge ${tone}">${label}</span>
      </div>
      ${x.usedAmount > 0 ? `<div class="progress progress-thin mt-2 ${usedUp ? 'is-full' : ''}"><span style="width:${pct}%"></span></div>` : ''}
      ${usages.length ? `<ul class="mt-2 space-y-1">${usages.map(usageRow).join('')}</ul>` : ''}
      <div class="mt-2 flex flex-wrap gap-2">
        ${!usedUp && !dismissed ? `<button type="button" class="btn btn-xs btn-tonal" data-use-expiry="${x.id}">記錄使用</button>` : ''}
        ${usedUp ? '' : `<button type="button" class="btn btn-xs btn-secondary" data-toggle-expiry="${x.id}">${dismissed ? '恢復提醒' : '解除提醒'}</button>`}
      </div>
    </div>`;
  }

  function estimateRow(x) {
    const from = F.date(x.earnedFrom, { year: true });
    const earned = x.earnedFrom === x.earnedTo ? from : `${from}～${F.date(x.earnedTo)}`;
    const tone = x.daysLeft < 0 ? 'badge-amber' : (x.daysLeft <= 7 ? 'badge-rose' : (x.daysLeft <= 30 ? 'badge-amber' : 'badge-slate'));
    return `<div class="px-4 py-3">
      <div class="flex items-center gap-2">
        <span class="min-w-0 flex-1">
          <span class="block text-sm font-semibold">約 ${F.num(x.amount)} 點・${F.date(x.expiryDate, { year: true })} 到期</span>
          <span class="block text-[12px] muted">估算・${x.extendBy ? '最後異動' : '獲得日'} ${earned}${x.approximate ? '（含校正餘額，實際日期可能更早）' : ''}</span>
        </span>
        <span class="badge ${tone}">${estDaysLabel(x.daysLeft)}</span>
      </div>
      <div class="mt-2">${x.daysLeft < 0
    ? '<button type="button" class="btn btn-xs btn-tonal" data-est-fix>核對並校正餘額</button>'
    : `<button type="button" class="btn btn-xs btn-secondary" data-est-confirm="${x.expiryDate}">改成確定的到期提醒</button>`}</div>
    </div>`;
  }
  const EST_SHOWN = 4;
  function renderExpiries(all) {
    const est = state.estimates.items;
    const shown = all ? est : est.slice(0, EST_SHOWN);
    const rows = state.expiries.map(expiryRow).concat(shown.map(estimateRow));
    if (shown.length < est.length) rows.push(`<button type="button" class="row row-tap w-full justify-center text-sm font-medium text-brand-600 dark:text-brand-400" data-est-all>顯示其餘 ${est.length - shown.length} 批估算</button>`);
    $('pdRule').textContent = state.estimates.text ? `效期規則：${state.estimates.text}` : '還沒設定效期規則，設定後可自動估算到期日';
    $('pdExpiries').innerHTML = rows.length ? `<div class="list">${rows.join('')}</div>` : '<div class="px-4 py-4 text-center text-sm muted">沒有即將到期的點數</div>';
  }

  // ─── Trend charts ───
  const RANGES = [['30d', '30 天'], ['90d', '90 天'], ['1y', '1 年'], ['all', '全部']];
  /** Wires a range switch to a chart box. `source()` → { pointId, value, name }. */
  function trendPanel(seg, box, source) {
    let range = A.store.get('trendRange', '90d');
    let latest = 0;
    seg.innerHTML = RANGES.map(([v, label]) => `<button type="button" data-range="${v}">${label}</button>`).join('');
    async function draw() {
      const { pointId, value, name } = source();
      const token = ++latest;
      A.setPressed(seg, '[data-range]', range, 'range');
      box.style.opacity = '0.5';
      try {
        const t = await A.get(`/points/trend?range=${range}${pointId ? `&pointId=${pointId}` : ''}`);
        if (token !== latest) return; // a newer request has taken over
        window.TrendChart.render(box, t.items.map((x) => ({ date: x.date, value: value ? x.value : x.balance })), {
          label: name,
          format: value ? (n) => F.money(n, { decimals: 0 }) : (n) => `${F.num(n)} 點`
        });
      } catch (err) {
        if (token === latest) box.innerHTML = A.errorState(err);
      } finally {
        if (token === latest) box.style.opacity = '';
      }
    }
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-range]');
      if (!b) return;
      range = b.dataset.range;
      A.store.set('trendRange', range);
      draw();
    });
    return draw;
  }
  const trendSel = $('trendPoint');
  const drawTrend = trendPanel($('trendRange'), $('trendChart'), () => {
    const v = trendSel.value;
    $('trendNote').hidden = /^\d+$/.test(v);
    return {
      pointId: /^\d+$/.test(v) ? v : null,
      value: v === 'value',
      name: `${trendSel.options[trendSel.selectedIndex].textContent}趨勢`
    };
  });
  const drawPointTrend = trendPanel($('pdTrendRange'), $('pdTrend'), () => ({ pointId: state.current.id, name: `${state.current.name}趨勢` }));
  trendSel.addEventListener('change', drawTrend);
  function renderTrend() {
    $('trendSection').hidden = !state.points.length;
    if (!state.points.length) return;
    const keep = trendSel.value;
    const valued = state.points.some((p) => p.valuePerPoint != null);
    trendSel.innerHTML = `<option value="all">全部點數合計</option>${valued ? '<option value="value">全部約值（新台幣）</option>' : ''}${state.points.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}`;
    if (keep && [...trendSel.options].some((o) => o.value === keep)) trendSel.value = keep;
    drawTrend();
  }

  async function openPoint(id, keepOpen) {
    state.current = state.points.find((p) => p.id === Number(id));
    if (!state.current) return;
    $('pdTitle').textContent = state.current.name;
    if (!keepOpen) {
      $('pdTimeline').innerHTML = A.skeletonRows(3, 'h-12');
      $('pdExpiries').innerHTML = '';
      A.sheet.open('pointSheet');
    }
    try {
      drawPointTrend();
      const [h, ex, est] = await Promise.all([A.get(`/points/${id}/histories`), A.get(`/points/${id}/expiries`), A.get(`/points/${id}/expiry-estimates`)]);
      state.histories = h.histories;
      state.expiries = ex;
      state.estimates = est;
      const p = h.point;
      $('pdBalance').textContent = F.num(p.currentBalance);
      $('pdValue').textContent = p.value != null ? `約值 ${F.money(p.value, { decimals: 0 })}（每點 ${F.num(p.valuePerPoint, 4)} 元）` : (p.issuer || '');
      const m = (h.stats || [])[0];
      $('pdMonth').textContent = m ? `${m.period} 淨 ${signed(m.net)}（+${F.num(m.earned)} / −${F.num(m.spent)}）` : '';
      $('pdTimeline').innerHTML = h.histories.length ? `<div class="list">${h.histories.map(historyRow).join('')}</div>` : A.emptyState('clock', '還沒有紀錄');
      renderExpiries();
    } catch (err) {
      $('pdTimeline').innerHTML = A.errorState(err);
    }
  }

  async function refreshAll() {
    const id = state.current && state.current.id;
    await loadPoints();
    if (id && !$('pointSheet').hidden) openPoint(id, true);
  }

  // ─── History form ───
  const hForm = $('historyForm');
  function setHType(t) {
    state.hType = t;
    A.setPressed($('hTypeSeg'), '[data-type]', t, 'type');
    $('hAmountLabel').textContent = t === 'set' ? '當下的實際餘額' : (t === 'earn' ? '獲得多少點' : '使用多少點');
    $('hHint').textContent = t === 'set' ? '以這個時間點的實際餘額為準；之後補登更早的紀錄也不會改變它' : '';
  }
  $('hTypeSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-type]'); if (b) setHType(b.dataset.type); });
  function openHistory(h, type) {
    hForm.reset();
    A.showError($('hError'), '');
    hForm.hid.value = h ? h.id : '';
    $('hTitle').textContent = h ? '編輯紀錄' : `${state.current.name}`;
    $('hDelete').hidden = !h;
    setHType(h ? h.changeType : type);
    hForm.amount.value = h ? (h.changeType === 'set' ? (h.targetBalance != null ? h.targetBalance : h.balanceAfter) : Math.abs(h.delta)) : '';
    hForm.occurredAt.value = F.inputDateTime(h ? h.occurredAt : new Date());
    hForm.occurredAt.dataset.initial = hForm.occurredAt.value;
    hForm.note.value = h ? h.note || '' : '';
    A.sheet.open('historySheet');
    setTimeout(() => hForm.amount.focus(), 150);
  }
  document.querySelectorAll('[data-change]').forEach((b) => b.addEventListener('click', () => openHistory(null, b.dataset.change)));
  $('pdTimeline').addEventListener('click', (e) => {
    const r = e.target.closest('[data-history]');
    if (r) openHistory(state.histories.find((h) => h.id === Number(r.dataset.history)));
  });
  hForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (hForm.amount.value === '') { A.showError($('hError'), '請輸入數量'); return; }
    const body = {
      changeType: state.hType,
      amount: hForm.amount.value,
      // Untouched "now" default → send the precise current time (the input drops
      // seconds, which could otherwise order this before a just-created entry).
      occurredAt: !hForm.occurredAt.value || (!hForm.hid.value && hForm.occurredAt.value === hForm.occurredAt.dataset.initial)
        ? new Date().toISOString()
        : (hForm.occurredAt.value === hForm.occurredAt.dataset.initial ? undefined : new Date(hForm.occurredAt.value).toISOString()),
      note: hForm.note.value || null
    };
    const btn = hForm.closest('.sheet').querySelector('[type=submit]');
    A.setLoading(btn, true);
    try {
      const hid = hForm.hid.value;
      const r = hid
        ? await A.send('PUT', `/points/${state.current.id}/histories/${hid}`, body)
        : await A.send('POST', `/points/${state.current.id}/histories`, body);
      A.sheet.close('historySheet');
      A.toast(`餘額 ${F.num(r.currentBalance)}`);
      refreshAll();
    } catch (err) { A.showError($('hError'), err.message); } finally { A.setLoading(btn, false); }
  });
  $('hDelete').addEventListener('click', async () => {
    if (!(await A.confirm('刪除這筆紀錄？餘額會重新計算。', { okText: '刪除', danger: true }))) return;
    try {
      await A.send('DELETE', `/points/${state.current.id}/histories/${hForm.hid.value}`);
      A.sheet.close('historySheet');
      refreshAll();
    } catch (err) { A.showError($('hError'), err.message); }
  });

  // ─── Expiries ───
  const eForm = $('expiryForm');
  function openExpiry(x) {
    eForm.reset();
    A.showError($('eError'), '');
    eForm.eid.value = x ? x.id : '';
    $('eDelete').hidden = !x;
    if (x) { eForm.amount.value = x.amount; eForm.expiryDate.value = x.expiryDate; eForm.note.value = x.note || ''; }
    A.sheet.open('expirySheet');
  }
  $('addExpiryBtn').addEventListener('click', () => openExpiry(null));
  $('pdExpiries').addEventListener('click', (e) => {
    const confirm = e.target.closest('[data-est-confirm]');
    if (confirm) {
      const x = state.estimates.items.find((y) => y.expiryDate === confirm.dataset.estConfirm);
      openExpiry(null);
      eForm.amount.value = x.amount;
      eForm.expiryDate.value = x.expiryDate;
    } else if (e.target.closest('[data-est-fix]')) openHistory(null, 'set');
    else if (e.target.closest('[data-est-all]')) renderExpiries(true);
  });
  $('pdExpiries').addEventListener('click', async (e) => {
    const t = e.target.closest('[data-toggle-expiry]');
    const ed = e.target.closest('[data-expiry]');
    const use = e.target.closest('[data-use-expiry]');
    const del = e.target.closest('[data-del-usage]');
    if (use) {
      openUsage(state.expiries.find((y) => y.id === Number(use.dataset.useExpiry)));
    } else if (del) {
      const x = state.expiries.find((y) => (y.usages || []).some((u) => u.id === Number(del.dataset.delUsage)));
      const u = x && x.usages.find((v) => v.id === Number(del.dataset.delUsage));
      if (!u) return;
      const msg = u.historyId ? '刪除這筆使用紀錄？時間軸上對應的「使用」也會一併刪除，餘額會加回來。' : '刪除這筆使用紀錄？';
      if (!(await A.confirm(msg, { okText: '刪除', danger: true }))) return;
      try {
        await A.send('DELETE', `/points/${state.current.id}/expiries/${x.id}/usages/${u.id}`);
        A.toast('已刪除使用紀錄');
        refreshAll();
      } catch (err) { A.toast(err.message, { type: 'error' }); }
    } else if (t) {
      const x = state.expiries.find((y) => y.id === Number(t.dataset.toggleExpiry));
      try {
        await A.send('PUT', `/points/${state.current.id}/expiries/${x.id}`, { status: x.status === 'dismissed' ? 'active' : 'dismissed' });
        refreshAll();
      } catch (err) { A.toast(err.message, { type: 'error' }); }
    } else if (ed) openExpiry(state.expiries.find((y) => y.id === Number(ed.dataset.expiry)));
  });
  eForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!eForm.amount.value || !eForm.expiryDate.value) { A.showError($('eError'), '請輸入數量與到期日'); return; }
    const body = { amount: eForm.amount.value, expiryDate: eForm.expiryDate.value, note: eForm.note.value || null };
    try {
      const eid = eForm.eid.value;
      if (eid) await A.send('PUT', `/points/${state.current.id}/expiries/${eid}`, body);
      else await A.send('POST', `/points/${state.current.id}/expiries`, body);
      A.sheet.close('expirySheet');
      A.toast('已儲存到期提醒');
      refreshAll();
    } catch (err) { A.showError($('eError'), err.message); }
  });
  $('eDelete').addEventListener('click', async () => {
    if (!(await A.confirm('刪除這個到期提醒？', { okText: '刪除', danger: true }))) return;
    try {
      await A.send('DELETE', `/points/${state.current.id}/expiries/${eForm.eid.value}`);
      A.sheet.close('expirySheet');
      refreshAll();
    } catch (err) { A.showError($('eError'), err.message); }
  });

  // ─── Expiry usage (partial use) ───
  const uForm = $('usageForm');
  let usageExpiry = null;
  function updateUsageHint() {
    if (!usageExpiry) return;
    const v = Number(uForm.amount.value);
    const left = usageExpiry.remaining - (Number.isFinite(v) ? v : 0);
    $('uHint').textContent = uForm.amount.value === '' ? '' : (left < 0 ? `超過剩餘的 ${F.num(usageExpiry.remaining)} 點` : `使用後這批還剩 ${F.num(Math.round(left * 100) / 100)} 點`);
  }
  function openUsage(x) {
    if (!x) return;
    usageExpiry = x;
    uForm.reset();
    A.showError($('uError'), '');
    uForm.eid.value = x.id;
    $('uTitle').textContent = `使用 ${state.current.name}`;
    $('uInfo').innerHTML = `<div class="font-semibold">${F.date(x.expiryDate, { year: true })} 到期・${daysLabel(x.daysLeft)}</div>
      <div class="muted">原 ${F.num(x.amount)} 點，已用 ${F.num(x.usedAmount)}，<span class="font-semibold text-slate-800 dark:text-slate-100">剩 ${F.num(x.remaining)} 點</span></div>`;
    uForm.amount.value = x.remaining;
    uForm.amount.max = x.remaining;
    uForm.usedAt.value = F.inputDateTime(new Date());
    uForm.usedAt.dataset.initial = uForm.usedAt.value;
    updateUsageHint();
    A.sheet.open('usageSheet');
    setTimeout(() => { uForm.amount.focus(); uForm.amount.select(); }, 150);
  }
  uForm.amount.addEventListener('input', updateUsageHint);
  uForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const amount = Number(uForm.amount.value);
    if (!uForm.amount.value || !(amount > 0)) { A.showError($('uError'), '請輸入使用數量'); return; }
    if (amount > usageExpiry.remaining) { A.showError($('uError'), `這批只剩 ${F.num(usageExpiry.remaining)} 點`); return; }
    const body = {
      amount: uForm.amount.value,
      // Untouched default → precise "now" (the input drops seconds).
      usedAt: uForm.usedAt.value && uForm.usedAt.value !== uForm.usedAt.dataset.initial ? new Date(uForm.usedAt.value).toISOString() : new Date().toISOString(),
      note: uForm.note.value || null,
      deductBalance: uForm.deductBalance.checked
    };
    const btn = uForm.closest('.sheet').querySelector('[type=submit]');
    A.setLoading(btn, true);
    try {
      const r = await A.send('POST', `/points/${state.current.id}/expiries/${uForm.eid.value}/usages`, body);
      A.sheet.close('usageSheet');
      A.toast(r.expiry.remaining > 0 ? `已記錄使用 ${F.num(amount)} 點，這批還剩 ${F.num(r.expiry.remaining)} 點` : `已記錄使用 ${F.num(amount)} 點，這批已用完`);
      refreshAll();
    } catch (err) { A.showError($('uError'), err.message); } finally { A.setLoading(btn, false); }
  });

  // ─── Point form ───
  const pForm = $('pointForm');

  // Expiry rule fields ⇄ rule object
  const PRESETS = JSON.parse($('expiryPresets').textContent);
  const days = (n) => Array.from({ length: n }, (_, i) => `<option value="${i + 1}">${i + 1} 日</option>`).join('');
  $('ruleMonthDay').innerHTML = days(30) + '<option value="31">月底</option>';
  $('ruleDay').innerHTML = days(31);
  $('ruleMonth').innerHTML = Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1} 月</option>`).join('');
  $('rulePreset').innerHTML = '<option value="">選擇點數…</option>' + PRESETS.map((x) => `<option value="${x.id}">${esc(x.label)}：${esc(x.text)}</option>`).join('');
  let ruleNote = '';

  function ensureOption(sel, value, label) {
    if (![...sel.options].some((o) => o.value === String(value))) sel.add(new Option(label, value));
    sel.value = value;
  }
  function setRule(r) {
    const type = r ? r.type : 'none';
    $('ruleType').value = type;
    $('ruleValue').value = r && r.value ? r.value : 180;
    $('ruleUnit').value = (r && r.unit) || 'day';
    $('ruleMonthEnd').checked = !!(r && r.monthEnd);
    $('ruleBasis').value = (r && r.basis) || 'earn';
    ensureOption($('ruleMonths'), type === 'monthly' ? r.months : 1, `第 ${r && r.months} 個月`);
    $('ruleMonthDay').value = type === 'monthly' ? r.day : 31;
    ensureOption($('ruleYears'), type === 'yearly' ? r.years : 1, `第 ${r && r.years} 年`);
    $('ruleMonth').value = type === 'yearly' ? r.month : 12;
    $('ruleDay').value = type === 'yearly' ? r.day : 31;
    refreshRule();
  }
  function getRule() {
    const n = (id) => Number($(id).value);
    switch ($('ruleType').value) {
      case 'after': return { type: 'after', value: n('ruleValue'), unit: $('ruleUnit').value, monthEnd: $('ruleMonthEnd').checked };
      case 'monthly': return { type: 'monthly', months: n('ruleMonths'), day: n('ruleMonthDay') };
      case 'yearly': return { type: 'yearly', years: n('ruleYears'), month: n('ruleMonth'), day: n('ruleDay') };
      case 'rolling': return { type: 'rolling', value: n('ruleValue'), unit: $('ruleUnit').value, basis: $('ruleBasis').value };
      default: return null;
    }
  }
  let previewToken = 0;
  const loadPreview = A.debounce(async (token) => {
    const rule = getRule();
    if (!rule) return;
    let text;
    try {
      const r = await A.get(`/points/expiry-preview?rule=${encodeURIComponent(JSON.stringify(rule))}`);
      text = `${r.text}。今天獲得的點數，預計 ${F.date(r.ifEarnedToday, { year: true })} 到期。${ruleNote}`;
    } catch (err) { text = err.message; }
    if (token !== previewToken) return;
    $('rulePreview').textContent = text;
    $('rulePreview').hidden = false;
  }, 200);
  function suggestPreset() {
    const name = pForm.name.value.trim();
    const hit = name && $('ruleType').value === 'none' ? PRESETS.find((x) => new RegExp(x.match, 'i').test(name)) : null;
    $('ruleSuggest').hidden = !hit;
    if (hit) {
      $('ruleSuggest').dataset.preset = hit.id;
      $('ruleSuggest').textContent = `套用 ${hit.label} 的規則：${hit.text}`;
    }
  }
  function refreshRule() {
    const type = $('ruleType').value;
    document.querySelectorAll('#ruleSection [data-rule]').forEach((el) => { el.hidden = !el.dataset.rule.split(' ').includes(type); });
    if (type === 'none') $('rulePreview').hidden = true;
    suggestPreset();
    loadPreview(++previewToken);
  }
  function applyPreset(id) {
    const x = PRESETS.find((y) => y.id === id);
    if (!x) return;
    ruleNote = `${x.note ? x.note + '。' : ''}${x.official ? '依發行單位公告' : '依媒體整理'}（2026/12 查詢），限時贈點可能更早到期，請以官方 App 為準。`;
    setRule(x.rule);
    $('rulePreset').value = id;
  }
  $('rulePreset').addEventListener('change', () => applyPreset($('rulePreset').value));
  $('ruleSuggest').addEventListener('click', () => applyPreset($('ruleSuggest').dataset.preset));
  pForm.name.addEventListener('input', suggestPreset);
  $('ruleSection').addEventListener('input', (e) => {
    if (e.target === $('rulePreset')) return;
    $('rulePreset').value = ''; // edited by hand → no longer the preset
    ruleNote = '';
    refreshRule();
  });
  $('pdRuleBtn').addEventListener('click', () => {
    openPointForm(state.current);
    $('ruleSection').scrollIntoView({ block: 'start' });
  });

  function openPointForm(p) {
    pForm.reset();
    A.showError($('pfError'), '');
    pForm.id.value = p ? p.id : '';
    $('pfTitle').textContent = p ? '編輯點數' : '新增點數';
    $('pfDelete').hidden = !p;
    $('pfBalanceField').hidden = !!p;
    if (p) {
      pForm.name.value = p.name;
      pForm.issuer.value = p.issuer || '';
      pForm.valuePerPoint.value = p.valuePerPoint != null ? p.valuePerPoint : '';
      pForm.note.value = p.note || '';
    }
    ruleNote = '';
    $('rulePreset').value = '';
    setRule(p ? p.expiryRule : null);
    A.sheet.open('pointFormSheet');
  }
  $('newPointBtn').addEventListener('click', () => openPointForm(null));
  document.addEventListener('click', (e) => { if (e.target.closest('[data-new-point]')) openPointForm(null); });
  $('pdEdit').addEventListener('click', () => openPointForm(state.current));
  pForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pForm.name.value.trim()) { A.showError($('pfError'), '請輸入名稱'); return; }
    const fd = new FormData(pForm);
    const id = fd.get('id');
    fd.delete('id');
    if (!(fd.get('image') && fd.get('image').size > 0)) fd.delete('image');
    if (id) fd.delete('currentBalance');
    const rule = getRule();
    fd.set('expiryRule', rule ? JSON.stringify(rule) : '');
    const btn = pForm.closest('.sheet').querySelector('[type=submit]');
    A.setLoading(btn, true);
    try {
      await A.jsonFetch(A.api(id ? `/points/${id}` : '/points'), { method: id ? 'PUT' : 'POST', body: fd });
      A.sheet.close('pointFormSheet');
      A.toast(id ? '已更新' : '已新增點數');
      refreshAll();
    } catch (err) { A.showError($('pfError'), err.message); } finally { A.setLoading(btn, false); }
  });
  $('pfDelete').addEventListener('click', async () => {
    if (!(await A.confirm('刪除此點數與所有紀錄、到期提醒？', { okText: '刪除', danger: true }))) return;
    try {
      await A.send('DELETE', `/points/${pForm.id.value}`);
      A.sheet.close('pointFormSheet');
      A.sheet.close('pointSheet');
      state.current = null;
      loadPoints();
    } catch (err) { A.showError($('pfError'), err.message); }
  });

  $('pointList').addEventListener('click', (e) => {
    const r = e.target.closest('[data-point]');
    if (r) openPoint(r.dataset.point);
  });
  $('expiringList').addEventListener('click', async (e) => {
    const q = e.target.closest('[data-quick-use]');
    const change = e.target.closest('[data-quick-change]');
    const r = e.target.closest('[data-point]');
    if (q) {
      await openPoint(q.dataset.quickPoint);
      openUsage(state.expiries.find((y) => y.id === Number(q.dataset.quickUse)));
    } else if (change) {
      await openPoint(change.dataset.quickPoint);
      openHistory(null, change.dataset.quickChange);
    } else if (r) openPoint(r.dataset.point);
  });

  loadPoints().then(() => {
    // Deep link from the dashboard: /points?open=<id>
    const params = new URLSearchParams(location.search);
    const openId = params.get('open');
    if (openId && state.points.some((p) => p.id === Number(openId))) openPoint(openId);
    if (openId) {
      params.delete('open');
      history.replaceState(history.state, '', location.pathname + (params.toString() ? '?' + params : ''));
    }
  });
})();
