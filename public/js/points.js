(function () {
  'use strict';
  const A = window.App;
  const { esc, icon } = A;
  const F = A.fmt;
  const $ = (id) => document.getElementById(id);

  const state = { points: [], current: null, histories: [], expiries: [], hType: 'earn' };

  // Signed amount: +12 / −30 / ±0, and the matching text colour.
  const signed = (n) => (n > 0 ? '+' + F.num(n) : n < 0 ? '−' + F.num(-n) : '±0');
  const toneOf = (n) => (n > 0 ? 'text-emerald-600 dark:text-emerald-400' : n < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-300');
  const daysLabel = (d) => (d < 0 ? '已過期' : d === 0 ? '今天到期' : `${d} 天後到期`);

  function pointRow(p) {
    const exp = p.nextExpiry;
    const expBadge = exp
      ? `<span class="badge ${exp.daysLeft <= 7 ? 'badge-rose' : 'badge-amber'}">${F.num(exp.remaining ?? exp.amount)} 點 ${daysLabel(exp.daysLeft)}</span>`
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
    $('expiringMeta').textContent = ex.overdue > 0 ? `${F.num(ex.overdue)} 點已過期未處理` : '30 天內，依到期日排序';
    $('expiringList').innerHTML = ex.items.map((x) => `<div class="row">
      <button type="button" class="flex min-w-0 flex-1 items-center gap-3 text-left" data-point="${x.pointId}">
        ${A.avatar(x.pointName || '?', x.imageUrl)}
        <span class="min-w-0 flex-1">
          <span class="block truncate text-[15px] font-semibold">${esc(x.pointName || '點數')}</span>
          <span class="block text-[12px] muted">${F.date(x.expiryDate, { year: true })}${x.usedAmount > 0 ? `・原 ${F.num(x.amount)}，已用 ${F.num(x.usedAmount)}` : ''}</span>
        </span>
        <span class="shrink-0 text-right">
          <span class="block text-[17px] font-bold money">${F.num(x.remaining)}</span>
          <span class="badge ${x.daysLeft <= 7 ? 'badge-rose' : 'badge-amber'}">${daysLabel(x.daysLeft)}</span>
        </span>
      </button>
      <button type="button" class="btn btn-xs btn-tonal shrink-0" data-quick-use="${x.expiryId}" data-quick-point="${x.pointId}">使用</button>
    </div>`).join('');
  }

  async function loadPoints() {
    try {
      const [points, summary] = await Promise.all([A.get('/points'), A.get('/points/summary')]);
      state.points = points;
      renderSummary(summary);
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
      const [h, ex] = await Promise.all([A.get(`/points/${id}/histories`), A.get(`/points/${id}/expiries`)]);
      state.histories = h.histories;
      state.expiries = ex;
      const p = h.point;
      $('pdBalance').textContent = F.num(p.currentBalance);
      $('pdValue').textContent = p.value != null ? `約值 ${F.money(p.value, { decimals: 0 })}（每點 ${F.num(p.valuePerPoint, 4)} 元）` : (p.issuer || '');
      const m = (h.stats || [])[0];
      $('pdMonth').textContent = m ? `${m.period} 淨 ${signed(m.net)}（+${F.num(m.earned)} / −${F.num(m.spent)}）` : '';
      $('pdTimeline').innerHTML = h.histories.length ? `<div class="list">${h.histories.map(historyRow).join('')}</div>` : A.emptyState('clock', '還沒有紀錄');
      $('pdExpiries').innerHTML = ex.length ? `<div class="list">${ex.map(expiryRow).join('')}</div>` : '<div class="px-4 py-4 text-center text-sm muted">沒有設定到期提醒</div>';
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
    const r = e.target.closest('[data-point]');
    if (q) {
      await openPoint(q.dataset.quickPoint);
      openUsage(state.expiries.find((y) => y.id === Number(q.dataset.quickUse)));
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
