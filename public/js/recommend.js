(function () {
  'use strict';
  const A = window.App;
  const { esc, icon } = A;
  const F = A.fmt;

  const form = document.getElementById('recForm');
  const amountEl = document.getElementById('amount');
  const merchantEl = document.getElementById('merchant');
  const pmChips = document.getElementById('pmChips');
  const results = document.getElementById('results');

  const params = new URLSearchParams(location.search);
  const state = { pm: params.get('paymentMethodId') || '', last: null, seq: 0 };
  amountEl.value = params.get('amount') || '';
  merchantEl.value = params.get('merchant') || '';

  const REASON = {
    excludedMerchant: (m) => `排除商家${m.keyword ? `「${m.keyword}」` : ''}`,
    merchantNotMatched: () => '限定特定商家',
    belowMinimum: (m) => `未達單筆門檻 ${F.money(m.minimumSpend, { decimals: 0 })}`
  };

  function intro() {
    results.innerHTML = `<div class="card">${A.emptyState('bolt', '輸入金額看看哪張最划算', '會比較所有進行中的活動，扣掉這期已經拿到的回饋與上限')}</div>`;
  }

  function contributionLine(c) {
    const badges = [];
    if (c.needsRegistration) badges.push('<span class="badge badge-rose">需登錄</span>');
    if (c.capBefore) badges.push('<span class="badge badge-slate">已滿額</span>');
    else if (c.capReachedAfter) badges.push('<span class="badge badge-green">刷完滿額</span>');
    if (c.thresholdMetAfter === false) badges.push(`<span class="badge badge-amber">還差 ${F.money(c.remainingToThresholdAfter, { decimals: 0 })} 達門檻</span>`);
    if (c.merchantKeyword) badges.push(`<span class="badge badge-brand"><span class="truncate">${esc(c.merchantKeyword)}</span></span>`);
    return `<li class="flex items-start justify-between gap-3 py-1.5">
      <span class="min-w-0"><span class="text-[13px] font-medium">${esc(c.title)}</span>${badges.length ? `<span class="mt-1 flex flex-wrap gap-1">${badges.join('')}</span>` : ''}</span>
      <span class="shrink-0 text-[13px] font-semibold money ${c.reward > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'faint'}">${c.reward > 0 ? F.reward(c.reward, c.rewardType, { sign: true }) : '+0'}</span>
    </li>`;
  }

  /** Perks of the user's cards at this shop: worth a look before paying. */
  function perkBlock(perks) {
    if (!perks || !perks.length) return '';
    const per = { day: '今天', month: '本月', year: '今年', total: '總共' };
    return `<section class="card overflow-hidden"><h2 class="px-4 pt-3 text-sm font-bold">這家店的卡片權益</h2><div class="list">${perks.map((p) => {
      const left = p.usage.map((u) => (u.remaining ? `${per[u.per]}剩 ${u.remaining} 次` : `${per[u.per]}已用完`)).join('・');
      const next = p.nextOpenAt ? `${F.date(p.nextOpenAt, { weekday: true })} ${F.time(p.nextOpenAt)} 開放登錄` : '';
      const badge = p.ready ? '<span class="badge badge-green shrink-0">已搶到，可以用</span>'
        : (p.exhausted ? '<span class="badge badge-slate shrink-0">次數用完</span>'
          : (p.spendMet === false ? '<span class="badge badge-amber shrink-0">未達門檻</span>' : (p.openText ? '<span class="badge badge-amber shrink-0">要先登錄</span>' : '')));
      return `<a class="row row-tap" href="${A.url(`/perks?open=${p.id}`)}"><span class="min-w-0 flex-1"><span class="line-clamp-2 text-[15px] font-semibold leading-snug">${esc(p.title)}</span><span class="block truncate text-[13px] muted">${esc([p.cards.map((c) => c.name).join('、'), left, next].filter(Boolean).join('・'))}</span></span>${badge}</a>`;
    }).join('')}</div></section>`;
  }

  function totalText(o) {
    const types = new Set(o.contributions.filter((c) => c.reward > 0).map((c) => c.rewardType || 'cash'));
    if (!(o.totalReward > 0)) return 'NT$0';
    return types.size === 1 ? F.reward(o.totalReward, Array.from(types)[0], { sign: true }) : F.money(o.totalReward, { sign: true });
  }

  /** Shown when paying in parts beats the best single payment. */
  function splitBlock(s) {
    if (!s) return '';
    return `<section class="card card-pad">
      <div class="flex items-start justify-between gap-3"><h2 class="text-[15px] font-bold">拆成 ${s.parts.length} 筆更划算</h2><div class="shrink-0 font-bold money text-emerald-600 dark:text-emerald-400">多 ${F.money(s.gain)}</div></div>
      <div class="mt-1">${s.parts.map((p) => `<div class="flex items-center justify-between gap-3 py-2">
        <span class="min-w-0"><span class="block font-semibold money">${F.money(p.amount)}</span><span class="mt-1 flex flex-wrap items-center gap-1.5">${payWith(p)}${p.needsRegistration ? '<span class="badge badge-rose">需登錄</span>' : ''}</span></span>
        <span class="shrink-0 text-sm font-semibold money ${p.value > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'faint'}">${F.money(p.value, { sign: true })}</span></div>`).join('')}</div>
      <p class="mt-1 text-[12px] muted">店家願意分開結帳才適用；有些活動不允許拆單，先看活動條款。</p>
    </section>`;
  }
  const payWith = (x) => `${A.payTag(x.card)}${x.paymentMethod ? `<span class="faint">+</span>${A.payTag(x.paymentMethod)}` : '<span class="text-xs muted">直接刷卡</span>'}`;

  function optionCard(o, idx, amount) {
    const best = idx === 0 && o.totalReward > 0;
    const missed = o.missed.length
      ? `<details class="mt-2 text-[13px]"><summary class="cursor-pointer muted">${icon('info', 'i-sm')} ${o.missed.length} 個活動這筆不適用</summary>
          <ul class="mt-1 space-y-1 pl-5">${o.missed.map((m) => `<li class="muted">${esc(m.title)}：${esc((REASON[m.reason] || (() => m.reason))(m))}</li>`).join('')}</ul></details>`
      : '';
    return `<article class="card card-pad ${best ? 'ring-2 ring-brand-500/60' : ''}">
      <div class="flex items-start gap-3">
        <span class="grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${best ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}">${idx + 1}</span>
        <div class="min-w-0 flex-1">
          ${best ? '<div class="text-[11px] font-bold uppercase tracking-wider text-brand-600 dark:text-brand-400">最划算</div>' : ''}
          <div class="flex flex-wrap items-center gap-1.5">${A.payTag(o.card)}${o.paymentMethod ? `<span class="faint">+</span>${A.payTag(o.paymentMethod)}` : '<span class="text-xs muted">直接刷卡</span>'}</div>
        </div>
        <div class="shrink-0 text-right">
          <div class="text-xl font-extrabold money ${o.totalReward > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'faint'}">${esc(totalText(o))}</div>
          <div class="text-[12px] muted">${o.totalValue !== o.totalReward ? `約值 ${F.money(o.totalValue)}・` : ''}回饋率 ${F.num(o.effectiveRate)}%</div>
        </div>
      </div>
      ${o.contributions.length ? `<ul class="mt-2 border-t border-slate-100 pt-1 dark:border-slate-800">${o.contributions.map(contributionLine).join('')}</ul>` : ''}
      ${missed}
      <div class="mt-3 flex gap-2">
        <button type="button" class="btn btn-sm ${best ? 'btn-primary' : 'btn-secondary'} flex-1" data-record="${idx}">${icon('check', 'i-sm')}用這張，記下這筆 ${F.money(amount, { decimals: 0 })}</button>
      </div>
    </article>`;
  }

  async function run() {
    const amount = Number(amountEl.value);
    const qs = new URLSearchParams();
    if (amountEl.value) qs.set('amount', amountEl.value);
    if (merchantEl.value.trim()) qs.set('merchant', merchantEl.value.trim());
    if (state.pm) qs.set('paymentMethodId', state.pm);
    history.replaceState(history.state, '', `${location.pathname}${qs.toString() ? '?' + qs : ''}`);
    document.querySelectorAll('#amountChips .chip').forEach((c) => c.setAttribute('aria-pressed', String(Number(c.dataset.amt) === amount)));
    if (!(amount > 0)) { intro(); return; }

    const seq = ++state.seq;
    results.innerHTML = A.skeletonRows(3, 'h-32');
    try {
      const data = await A.get(`/cashback/recommend?${qs}`);
      if (seq !== state.seq) return;
      state.last = data;
      const perks = perkBlock(data.perks);
      if (!data.consideredEvents) {
        results.innerHTML = `${perks}<div class="card">${A.emptyState('gift', '目前沒有進行中的回饋活動', '先新增活動並綁定卡片，就能比較', `<a class="btn btn-primary btn-sm" href="${A.url('/cashback?new=1')}">${icon('plus', 'i-sm')}新增活動</a>`)}</div>`;
        return;
      }
      if (!data.options.length) {
        results.innerHTML = `${perks}<div class="card">${A.emptyState('card', '沒有符合條件的卡片組合', '試試「全部比較」或換個商家')}</div>`;
        return;
      }
      const head = data.options[0].totalReward > 0
        ? `<p class="px-1 text-[13px] muted">比較了 ${data.consideredEvents} 個進行中活動，依這筆可多拿的回饋排序</p>`
        : '<div class="error-box !border-amber-200 !bg-amber-50 !text-amber-800 dark:!bg-amber-500/10 dark:!text-amber-300">這筆在所有活動都拿不到額外回饋（可能已滿額或不符條件），以下列出原因。</div>';
      results.innerHTML = perks + splitBlock(data.split) + head + data.options.map((o, i) => optionCard(o, i, amount)).join('');
    } catch (err) {
      if (seq !== state.seq) return;
      results.innerHTML = `<div class="card">${A.errorState(err)}</div>`;
    }
  }
  const runSoon = A.debounce(run, 350);

  amountEl.addEventListener('input', runSoon);
  merchantEl.addEventListener('input', runSoon);
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); run(); } });
  document.getElementById('amountChips').addEventListener('click', (e) => {
    const c = e.target.closest('[data-amt]');
    if (!c) return;
    amountEl.value = c.dataset.amt;
    run();
  });
  pmChips.addEventListener('click', (e) => {
    const c = e.target.closest('[data-pm]');
    if (!c) return;
    state.pm = c.dataset.pm;
    A.setPressed(pmChips, '[data-pm]', state.pm, 'pm');
    run();
  });

  results.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-record]');
    if (!b || !state.last) return;
    const o = state.last.options[Number(b.dataset.record)];
    A.setLoading(b, true, '記錄中');
    try {
      await A.send('POST', '/transactions', {
        cardId: o.cardId,
        paymentMethodId: o.paymentMethodId,
        amount: Number(amountEl.value),
        note: merchantEl.value.trim() || null,
        transactionAt: new Date().toISOString()
      });
      A.toast(`已記錄 ${o.card.name}${o.paymentMethod ? ' + ' + o.paymentMethod.name : ''} ${F.money(Number(amountEl.value), { decimals: 0 })}`);
      amountEl.value = '';
      run();
    } catch (err) {
      A.setLoading(b, false);
      A.toast(err.message, { type: 'error' });
    }
  });

  // ─── Views ───
  const $ = (id) => document.getElementById(id);
  function setView(view) {
    state.view = view;
    A.setPressed($('views'), '[data-view]', view, 'view');
    document.querySelectorAll('[data-panel]').forEach((el) => { el.hidden = el.dataset.panel !== view; });
    if (view === 'shops' && !state.shops) loadShops();
    if (view === 'missed' && !state.missed) loadMissed();
  }
  $('views').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) setView(b.dataset.view); });

  function shopRow(m, i) {
    const now = m.best
      ? `<span class="mt-1.5 flex flex-wrap items-center gap-1.5">${payWith(m.best)}</span>
        ${m.alreadyBest ? '' : `<span class="mt-1 block text-[13px] muted">平常刷 ${esc([m.usual.card.name, m.usual.paymentMethod && m.usual.paymentMethod.name].filter(Boolean).join('＋'))}，只有 ${F.money(m.usual.value)}</span>`}`
      : '<span class="mt-1 block text-[13px] muted">目前沒有適用的回饋活動</span>';
    return `<button type="button" class="row row-tap w-full !items-start text-left" data-shop="${i}">
      <span class="min-w-0 flex-1"><span class="flex flex-wrap items-center gap-1.5"><span class="break-words text-[15px] font-semibold">${esc(m.merchant)}</span>${m.best && m.alreadyBest ? '<span class="badge badge-green">平常就刷對了</span>' : ''}${m.best && m.best.needsRegistration ? '<span class="badge badge-rose">需登錄</span>' : ''}</span>
        <span class="block text-[12px] muted">${m.count} 次・常刷 ${F.money(m.typicalAmount, { decimals: 0 })}</span>${now}</span>
      ${m.best ? `<span class="shrink-0 text-right"><span class="block font-bold money text-emerald-600 dark:text-emerald-400">${F.money(m.best.value, { sign: true })}</span><span class="block text-[12px] muted">${F.num(m.best.effectiveRate)}%</span></span>` : ''}
    </button>`;
  }
  async function loadShops() {
    const el = $('shops');
    el.innerHTML = A.skeletonRows(4, 'h-20');
    try {
      state.shops = (await A.get('/cashback/cheatsheet')).merchants;
      el.innerHTML = state.shops.length
        ? `<p class="px-1 text-[13px] muted">近半年刷過兩次以上的店，以你常刷的金額計算現在怎麼刷最划算。</p><div class="card overflow-hidden"><div class="list">${state.shops.map(shopRow).join('')}</div></div>`
        : `<div class="card">${A.emptyState('store', '還看不出常去哪些店', '交易的備註有寫商家，同一家刷過兩次就會出現在這裡')}</div>`;
    } catch (err) { el.innerHTML = `<div class="card">${A.errorState(err)}</div>`; }
  }
  $('shops').addEventListener('click', (e) => {
    const b = e.target.closest('[data-shop]');
    if (!b) return;
    const m = state.shops[Number(b.dataset.shop)];
    amountEl.value = m.typicalAmount;
    merchantEl.value = m.merchant;
    setView('now');
    window.scrollTo(0, 0);
    run();
  });

  const monthEl = $('missedMonth');
  monthEl.value = F.inputDate(new Date()).slice(0, 7);
  monthEl.max = monthEl.value;
  function missedRow(x) {
    return `<a class="row row-tap !items-start" href="${A.url(`/transactions?open=${x.transactionId}`)}">
      <span class="min-w-0 flex-1"><span class="block truncate text-[15px] font-semibold">${esc(x.note || '（無備註）')}</span>
        <span class="block text-[12px] muted">${F.date(x.transactionAt)}・${F.money(x.amount)}・用 ${esc([x.used.card.name, x.used.paymentMethod && x.used.paymentMethod.name].filter(Boolean).join('＋'))} 拿 ${F.money(x.used.value)}</span>
        <span class="mt-1.5 flex flex-wrap items-center gap-1.5"><span class="text-[13px] muted">改用</span>${payWith(x.better)}${x.better.needsRegistration ? '<span class="badge badge-rose">需登錄</span>' : ''}</span></span>
      <span class="shrink-0 text-right"><span class="block text-[12px] muted">少拿</span><span class="block font-bold money text-amber-600 dark:text-amber-400">${F.money(x.missed)}</span></span>
    </a>`;
  }
  async function loadMissed() {
    const el = $('missed');
    const seq = state.missedSeq = (state.missedSeq || 0) + 1;
    el.innerHTML = A.skeletonRows(3, 'h-24');
    try {
      const d = await A.get(`/cashback/missed?month=${encodeURIComponent(monthEl.value)}&switch=${state.switch || 'card'}`);
      if (seq !== state.missedSeq) return;
      state.missed = d;
      const stat = (label, n, cls = '') => `<div><div class="stat-label">${label}</div><div class="text-lg font-bold money ${cls}">${F.money(n, { decimals: 0 })}</div></div>`;
      el.innerHTML = !d.transactionCount
        ? `<div class="card">${A.emptyState('receipt', '這個月沒有交易')}</div>`
        : `<section class="card card-pad"><div class="grid grid-cols-3 gap-2">${stat('拿到', d.earned)}${stat('刷對可拿', d.possible)}${stat('少拿', d.missed, d.missed >= 1 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400')}</div></section>
          ${d.items.length ? `<div class="card overflow-hidden"><div class="list">${d.items.map(missedRow).join('')}</div></div>` : `<div class="card">${A.emptyState('check-circle', '每一筆都刷對了', `${d.transactionCount} 筆交易沒有更好的刷法`)}</div>`}
          <p class="px-1 text-[12px] muted">依時間順序重算，每個活動的上限只會用一次。${state.switch === 'any' ? '店家不一定收其他支付方式，僅供參考。' : ''}</p>`;
    } catch (err) { if (seq === state.missedSeq) el.innerHTML = `<div class="card">${A.errorState(err)}</div>`; }
  }
  monthEl.addEventListener('change', () => { if (monthEl.value) loadMissed(); });
  $('missedSwitch').addEventListener('click', (e) => {
    const b = e.target.closest('[data-switch]');
    if (!b) return;
    state.switch = b.dataset.switch;
    A.setPressed($('missedSwitch'), '[data-switch]', state.switch, 'switch');
    loadMissed();
  });

  async function loadAux() {
    try {
      const [{ pms }, events, txns] = await Promise.all([
        A.loadTags(),
        A.get('/cashback?status=ongoing'),
        A.get('/transactions?pageSize=60')
      ]);
      pmChips.insertAdjacentHTML('beforeend', `<button type="button" class="chip" data-pm="none">直接刷卡</button>`
        + pms.map((p) => `<button type="button" class="chip" data-pm="${p.id}">${p.imageUrl ? `<img class="chip-img" src="${esc(A.asset(p.imageUrl))}" alt="">` : ''}${esc(p.name)}</button>`).join(''));
      A.setPressed(pmChips, '[data-pm]', state.pm, 'pm');
      const names = new Set();
      events.forEach((ev) => String(ev.merchantKeywords || '').split('\n').forEach((k) => k.trim() && names.add(k.trim())));
      (txns.items || []).forEach((t) => t.note && names.add(String(t.note).split(/\s/)[0]));
      document.getElementById('merchantList').innerHTML = Array.from(names).slice(0, 80).map((n) => `<option value="${esc(n)}"></option>`).join('');
    } catch (_) { /* suggestions are optional */ }
  }

  loadAux();
  setView(['shops', 'missed'].includes(params.get('view')) ? params.get('view') : 'now');
  if (amountEl.value) run(); else intro();
  if (state.view === 'now' && !amountEl.value && window.matchMedia('(min-width: 768px)').matches) amountEl.focus();
})();
