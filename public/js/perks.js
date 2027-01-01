(function () {
  'use strict';
  const A = window.App;
  const { esc, icon } = A;
  const F = A.fmt;
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);

  const CAT_ICON = {
    lounge: 'star', transfer: 'map', travel: 'pin', hotel: 'home', dining: 'store', shopping: 'wallet', parking: 'pin', insurance: 'check-circle', other: 'sparkles'
  };
  const PER = { day: '今天', month: '本月', year: '今年', total: '總共' };
  const STATUS = { claimed: ['搶到了', 'badge-green'], used: ['已使用', 'badge-slate'], missed: ['沒搶到', 'badge-amber'], skipped: ['不搶', 'badge-slate'] };
  const state = { data: null, offers: { packs: [], tierSuggestions: [] }, cards: [], cardId: params.get('cardId') || '', cat: '', openGroup: null, editing: null };

  const perkById = (id) => state.data.perks.find((p) => p.id === Number(id));
  const cardTags = (p) => p.cards.map((c) => A.payTag(c)).join('');
  const link = (p) => A.safeUrl(p.bookUrl) || A.safeUrl(p.sourceUrl);

  function untilText(iso) {
    const min = Math.ceil((new Date(iso) - Date.now()) / 60000);
    if (min <= 0) return '開放中';
    if (min < 60) return `${min} 分鐘後`;
    if (min < 1440) return `${Math.floor(min / 60)} 小時${min % 60 ? ` ${min % 60} 分` : ''}後`;
    return `${Math.ceil(min / 1440)} 天後`;
  }
  const whenText = (iso) => `${F.date(iso, { weekday: true })} ${F.time(iso)}`;
  const leftText = (p) => p.usage.map((u) => (u.remaining ? `${PER[u.per]}剩 ${u.remaining}/${u.count} 次` : `${PER[u.per]}已用完`)).join('・');

  // ─── Sections ───
  function renderSetup() {
    const { packs, tierSuggestions } = state.offers;
    const fresh = packs.filter((p) => p.items.length && p.items.every((i) => !i.added));
    const blocks = [];
    if (tierSuggestions.length) {
      blocks.push(`<div class="card card-pad">
        <div class="font-semibold">認出 ${tierSuggestions.length} 張卡的等級</div>
        <p class="mt-0.5 text-[13px] muted">設好等級，才能帶出這張卡的權益。</p>
        <ul class="mt-3 space-y-2">${tierSuggestions.map((s) => `<li class="flex items-center justify-between gap-3 text-sm"><span class="min-w-0 truncate">${esc(s.card.name)}</span><span class="badge badge-brand shrink-0">${esc(s.label)}</span></li>`).join('')}</ul>
        <div class="mt-3 flex gap-2"><a class="btn btn-secondary btn-sm flex-1" href="${A.url('/tags')}">自己設定</a><button type="button" class="btn btn-primary btn-sm flex-[2]" id="applyTiers">套用等級</button></div>
      </div>`);
    } else if (fresh.length) {
      const n = fresh.reduce((s, p) => s + p.items.length, 0);
      blocks.push(`<div class="card card-pad">
        <div class="font-semibold">你的卡有 ${n} 項權益可以加入</div>
        <p class="mt-0.5 text-[13px] muted">${fresh.map((p) => esc(p.title)).join('、')}</p>
        <button type="button" class="btn btn-primary btn-sm btn-block mt-3" data-catalog>挑選權益</button>
      </div>`);
    } else if (!state.data.perks.length) {
      blocks.push(`<div class="card">${A.emptyState('ticket', '還沒有卡片權益', '到卡片管理設定等級（例如 VISA 無限卡），就能帶出內建的權益；也可以自己新增。', `<div class="flex gap-2"><a class="btn btn-secondary btn-sm" href="${A.url('/tags')}">設定卡片等級</a><button type="button" class="btn btn-primary btn-sm" data-new>自己新增</button></div>`)}</div>`);
    }
    $('setup').innerHTML = blocks.join('');
    $('setup').hidden = !blocks.length;
  }

  function openingRow(p, openAt, showCards) {
    const url = link(p);
    return `<div class="flex items-start gap-3 py-3 pl-4 pr-3">
      <button type="button" class="min-w-0 flex-1 text-left" data-perk="${p.id}">
        <span class="block text-[15px] font-semibold leading-snug">${esc(p.title)}</span>
        <span class="mt-0.5 block text-[13px] muted">${esc([p.quota, p.threshold].filter(Boolean).join('・'))}</span>
        ${showCards ? `<span class="mt-1.5 flex flex-wrap gap-1.5">${cardTags(p)}</span>` : ''}
      </button>
      <div class="flex shrink-0 flex-col gap-1">
        ${url ? `<a class="btn btn-tonal btn-xs" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${p.bookUrl ? '去登錄' : '活動頁'}</a>` : ''}
        <button type="button" class="btn btn-ghost btn-xs" data-result="skipped" data-id="${p.id}" data-at="${esc(openAt)}">不搶</button>
      </div>
    </div>`;
  }

  function renderOpenings() {
    const groups = state.data.openings;
    $('openingSection').hidden = !groups.length;
    if (!groups.some((g) => g.openAt === state.openGroup)) state.openGroup = groups.length ? groups[0].openAt : null;
    const shown = state.allOpenings ? groups : groups.slice(0, 4);
    $('openingList').innerHTML = shown.map((g) => {
      const preps = Array.from(new Set(g.perks.map((p) => p.prep).filter(Boolean)));
      const sameCards = new Set(g.perks.map((p) => p.cards.map((c) => c.id).join())).size === 1;
      return `<details class="card overflow-hidden" data-group="${esc(g.openAt)}" ${g.openAt === state.openGroup ? 'open' : ''}>
        <summary class="row row-tap list-none">
          <span class="min-w-0 flex-1"><span class="block text-[17px] font-bold money">${esc(whenText(g.openAt))}</span><span class="block truncate text-[13px] muted">${esc(g.perks.map((p) => p.title).join('、'))}</span></span>
          <span class="shrink-0 text-right"><span class="block text-sm font-semibold text-brand-600 dark:text-brand-400" data-until="${esc(g.openAt)}">${esc(untilText(g.openAt))}</span><span class="block text-[12px] muted">${g.perks.length} 項</span></span>
        </summary>
        <div class="border-t border-slate-100 dark:border-slate-800">
          ${preps.length ? `<div class="bg-amber-50 px-4 py-2.5 text-[13px] leading-relaxed text-amber-800 dark:bg-amber-500/10 dark:text-amber-200"><b>先準備</b>${preps.map((x) => `<div>${esc(x)}</div>`).join('')}</div>` : ''}
          ${sameCards ? `<div class="flex flex-wrap gap-1.5 px-4 pt-3">${cardTags(g.perks[0])}</div>` : ''}
          <div class="list">${g.perks.map((p) => openingRow(p, g.openAt, !sameCards)).join('')}</div>
        </div>
      </details>`;
    }).join('') + (groups.length > shown.length ? `<button type="button" class="btn btn-secondary btn-sm btn-block" id="allOpenings">看後面 ${groups.length - shown.length} 個時間</button>` : '');
  }

  function renderAwaiting() {
    const groups = state.data.awaitingResult;
    $('awaitingSection').hidden = !groups.length;
    $('awaitingList').innerHTML = groups.map((g) => g.perks.map((p) => `<div class="px-4 py-3">
      <button type="button" class="block w-full text-left" data-perk="${p.id}"><span class="block text-[15px] font-semibold leading-snug">${esc(p.title)}</span><span class="block text-[13px] muted">${esc(whenText(g.openAt))} 開放</span></button>
      <div class="mt-2 flex flex-wrap gap-2">
        <button type="button" class="btn btn-tonal btn-xs" data-result="claimed" data-id="${p.id}" data-at="${esc(g.openAt)}">${icon('check', 'i-sm')}搶到了</button>
        <button type="button" class="btn btn-secondary btn-xs" data-result="missed" data-id="${p.id}" data-at="${esc(g.openAt)}">沒搶到</button>
        ${link(p) ? `<a class="btn btn-ghost btn-xs" href="${esc(link(p))}" target="_blank" rel="noopener noreferrer">${icon('external', 'i-sm')}去看看</a>` : ''}
      </div>
    </div>`).join('')).join('');
  }

  function renderPending() {
    const list = state.data.pending;
    $('pendingSection').hidden = !list.length;
    $('pendingList').innerHTML = list.map((c) => {
      const due = c.daysLeft === null ? '沒有設定期限' : `${F.date(c.useBy)} 前用完${c.daysLeft === 0 ? '，今天最後一天' : `，剩 ${c.daysLeft} 天`}`;
      return `<div class="row">
        <button type="button" class="min-w-0 flex-1 text-left" data-perk="${c.perkId}"><span class="line-clamp-2 text-[15px] font-semibold leading-snug">${esc(c.perk.title)}</span><span class="block text-[13px] ${c.daysLeft !== null && c.daysLeft <= 3 ? 'font-semibold text-rose-600 dark:text-rose-400' : 'muted'}">${esc(due)}${c.note ? `・${esc(c.note)}` : ''}</span></button>
        <button type="button" class="btn btn-tonal btn-xs" data-use="${c.id}" data-id="${c.perkId}">已使用</button>
      </div>`;
    }).join('');
  }

  function renderSpend() {
    const groups = new Map();
    for (const p of state.data.perks.filter((x) => x.spend && x.phase !== 'ended')) {
      const key = JSON.stringify([p.spendRule, p.cards.map((c) => c.id)]);
      if (!groups.has(key)) groups.set(key, { ...p.spend, cards: p.cards, titles: [] });
      groups.get(key).titles.push(p.title);
    }
    $('spendSection').hidden = !groups.size;
    $('spendList').innerHTML = Array.from(groups.values()).map((g) => {
      const best = g.options.reduce((a, b) => (b.nextRemaining < a.nextRemaining ? b : a));
      const next = g.nextMet
        ? '下個月也已達標'
        : (g.nextClosed ? '這個月的帳單已結帳，下個月還用不到' : `${g.basis === 'statement' ? '這期帳單' : '本月'}再刷 ${F.money(g.nextRemaining, { decimals: 0 })}，下個月就能用`);
      return `<div class="card card-pad">
        <div class="flex items-start justify-between gap-3"><div class="min-w-0 text-[15px] font-semibold leading-snug">${esc(g.titles.join('、'))}</div><span class="badge ${g.met ? 'badge-green' : 'badge-amber'} shrink-0">${g.met ? '本月可用' : '本月未達標'}</span></div>
        <div class="mt-2 flex flex-wrap gap-1.5">${cardTags(g)}</div>
        <div class="mt-3">${A.progressBar((best.nextSpent / best.amount) * 100)}</div>
        <div class="mt-1.5 text-[13px] font-medium">${esc(next)}</div>
        <div class="text-[12px] muted">${g.basis === 'statement' ? '依帳單月份累計' : '依日曆月累計；在卡片設定填結帳日會更準'}</div>
        <details class="mt-1 text-[13px]"><summary class="cursor-pointer muted">看每一條門檻</summary>
          <ul class="mt-1 space-y-1">${g.options.map((o) => `<li class="flex justify-between gap-3"><span class="muted">前 ${o.months} 個月累計 ${F.num(o.amount)} 元</span><span class="money ${o.met ? 'font-semibold text-emerald-600 dark:text-emerald-400' : ''}">${F.num(o.spent, 0)}${o.met ? ' ✓' : ''}</span></li>`).join('')}</ul></details>
      </div>`;
    }).join('');
  }

  function perkRow(p) {
    let badge = '';
    if (p.phase === 'ended') badge = '<span class="badge badge-slate">已結束</span>';
    else if (p.exhausted) badge = '<span class="badge badge-slate">次數用完</span>';
    else if (p.phase === 'upcoming' && !p.nextOpenAt) badge = `<span class="badge badge-brand">${esc(F.date(p.startDate))} 起</span>`;
    else if (p.spend && !p.spend.met) badge = '<span class="badge badge-amber">未達門檻</span>';
    const sub = [p.nextOpenAt ? `下次開放 ${whenText(p.nextOpenAt)}` : '', leftText(p) || (p.openRule ? '' : p.threshold || p.categoryLabel)].filter(Boolean).join('・');
    return `<button type="button" class="row row-tap w-full text-left ${p.phase === 'ended' ? 'opacity-60' : ''}" data-perk="${p.id}">
      <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">${icon(CAT_ICON[p.category] || 'sparkles')}</span>
      <span class="min-w-0 flex-1"><span class="line-clamp-2 text-[15px] font-semibold leading-snug">${esc(p.title)}</span><span class="block truncate text-[13px] muted">${esc(sub)}</span></span>
      ${badge ? `<span class="shrink-0">${badge}</span>` : `<span class="faint">${icon('chevron-right', 'i-sm')}</span>`}
    </button>`;
  }

  function renderAll() {
    const { perks } = state.data;
    $('allSection').hidden = !perks.length;
    const cards = new Map();
    perks.forEach((p) => p.cards.forEach((c) => cards.set(String(c.id), c)));
    if (state.cardId && !cards.has(state.cardId)) state.cardId = '';
    const byCard = perks.filter((p) => !state.cardId || p.cards.some((c) => String(c.id) === state.cardId));
    const cats = new Map(byCard.map((p) => [p.category, p.categoryLabel]));
    if (state.cat && !cats.has(state.cat)) state.cat = '';
    const chip = (attr, value, label, cur) => `<button type="button" class="chip" data-${attr}="${esc(value)}" aria-pressed="${cur === value}">${esc(label)}</button>`;
    $('cardChips').innerHTML = chip('fcard', '', '全部卡片', state.cardId) + Array.from(cards.values()).map((c) => chip('fcard', String(c.id), c.tierLabel || c.name, state.cardId)).join('');
    $('cardChips').hidden = cards.size < 2;
    $('catChips').innerHTML = chip('fcat', '', '全部', state.cat) + Array.from(cats).map(([k, v]) => chip('fcat', k, v, state.cat)).join('');
    const list = byCard.filter((p) => !state.cat || p.category === state.cat);
    const rank = (p) => (p.phase === 'ended' ? 2 : (p.exhausted ? 1 : 0));
    $('perkList').innerHTML = list.sort((a, b) => rank(a) - rank(b) || a.id - b.id).map(perkRow).join('');
  }

  function render() {
    $('loading').hidden = true;
    renderSetup();
    renderAwaiting();
    renderOpenings();
    renderPending();
    renderSpend();
    renderAll();
  }

  async function load() {
    try {
      const [data, offers, tags] = await Promise.all([A.get('/perks'), A.get('/perks/catalog'), A.loadTags()]);
      state.data = data;
      state.offers = offers;
      state.cards = tags.allCards;
      render();
    } catch (err) {
      $('loading').hidden = false;
      $('loading').innerHTML = `<div class="card">${A.errorState(err, 'retryBtn')}</div>`;
      $('retryBtn').onclick = load;
      throw err;
    }
  }

  // Keep the countdowns honest; an opening that arrives moves to 有搶到嗎.
  setInterval(() => {
    if (!state.data) return;
    if (state.data.openings.length && new Date(state.data.openings[0].openAt) <= new Date()) { load().catch(() => {}); return; }
    document.querySelectorAll('[data-until]').forEach((el) => { el.textContent = untilText(el.dataset.until); });
  }, 20000);

  // ─── Detail ───
  function detailHtml(p) {
    const kv = (k, v) => (v ? `<div class="kv"><dt>${k}</dt><dd class="whitespace-pre-line break-words">${v}</dd></div>` : '');
    const src = A.safeUrl(p.sourceUrl);
    const period = p.startDate || p.endDate ? `${p.startDate ? F.date(p.startDate, { year: true }) : ''} ～ ${p.endDate ? F.date(p.endDate, { year: true }) : ''}` : '';
    const actions = (A.safeUrl(p.bookUrl) ? `<a class="btn btn-tonal btn-sm flex-1" href="${esc(p.bookUrl)}" target="_blank" rel="noopener noreferrer">${icon('external', 'i-sm')}去登錄 / 預約</a>` : '')
      + (p.phase === 'upcoming' ? '' : `<button type="button" class="btn btn-primary btn-sm flex-1" data-log="${p.id}">${icon('check', 'i-sm')}記錄使用</button>`);
    const history = p.claims.map((c) => {
      const [label, cls] = STATUS[c.status];
      return `<div class="flex items-center gap-2 py-2.5 text-sm">
        <span class="badge ${cls} shrink-0">${label}</span>
        <span class="min-w-0 flex-1"><span class="block">${esc(F.date(c.usedAt || c.claimedAt, { year: true }))}${c.quantity > 1 ? ` × ${c.quantity}` : ''}</span>${c.note || (c.useBy && c.status === 'claimed') ? `<span class="block truncate text-[12px] muted">${esc([c.useBy && c.status === 'claimed' ? `${F.date(c.useBy)} 前用完` : '', c.note].filter(Boolean).join('・'))}</span>` : ''}</span>
        ${c.status === 'claimed' ? `<button type="button" class="btn btn-tonal btn-xs" data-use="${c.id}" data-id="${p.id}">已使用</button>` : ''}
        <button type="button" class="icon-btn !h-8 !w-8" data-del-claim="${c.id}" data-id="${p.id}" aria-label="刪除這筆紀錄">${icon('trash', 'i-sm')}</button>
      </div>`;
    }).join('');
    return `
      <div class="flex flex-wrap items-center gap-1.5"><span class="badge badge-slate">${esc(p.categoryLabel)}</span>${p.sourceKind === 'media' ? '<span class="badge badge-amber">媒體資料，未經官網確認</span>' : ''}${cardTags(p)}</div>
      ${p.usage.length ? `<div class="mt-4 grid gap-3 ${p.usage.length > 1 ? 'grid-cols-2' : ''}">${p.usage.map((u) => `<div><div class="flex items-baseline justify-between"><span class="stat-label">${PER[u.per]}還剩</span><span class="text-sm"><b class="text-lg">${u.remaining}</b> / ${u.count} 次</span></div><div class="progress mt-1"><span style="width:${((u.remaining / u.count) * 100).toFixed(1)}%"></span></div></div>`).join('')}</div>` : ''}
      ${p.nextOpenAt ? `<div class="mt-4 rounded-xl bg-brand-50 px-3.5 py-3 text-sm dark:bg-brand-500/10"><div class="font-semibold text-brand-700 dark:text-brand-300">下次開放 ${esc(whenText(p.nextOpenAt))}</div><div class="muted">${esc(untilText(p.nextOpenAt))}</div></div>` : ''}
      ${actions ? `<div class="mt-4 flex gap-2">${actions}</div>` : ''}
      ${p.openRule ? `<div class="mt-4 flex items-center gap-3 rounded-xl border border-slate-200 py-2 pl-3.5 pr-2 dark:border-slate-700">
        <label class="flex flex-1 items-center gap-3 text-sm font-medium"><input type="checkbox" class="sr-only" id="dRemind" ${p.remind ? 'checked' : ''}><span class="switch"></span>開搶前推播</label>
        <select id="dMinutes" class="select !min-h-[40px] !w-36" aria-label="提前多久">${[5, 10, 30, 60, 1440].concat([5, 10, 30, 60, 1440].includes(p.remindMinutes) ? [] : [p.remindMinutes]).map((m) => `<option value="${m}" ${m === p.remindMinutes ? 'selected' : ''}>${m === 1440 ? '1 天前' : (m === 60 ? '1 小時前' : `${m} 分鐘前`)}</option>`).join('')}</select>
      </div>` : ''}
      <dl class="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
        ${kv('使用條件', esc(p.threshold))}${kv('消費門檻', esc(p.spendText))}${kv('開放時間', esc(p.openText))}${kv('次數', esc(p.limitText))}${kv('名額', esc(p.quota))}
        ${kv('事前準備', esc(p.prep))}${kv('說明', esc(p.detail))}${kv('期間', esc(period))}${kv('備註', esc(p.note))}
        ${src || p.verifiedAt ? kv('資料來源', `${src ? `<a class="text-brand-600 underline dark:text-brand-400" href="${esc(src)}" target="_blank" rel="noopener noreferrer">${esc(new URL(src).hostname)}</a>` : ''}${p.verifiedAt ? `<div class="text-[12px] font-normal muted">${esc(F.date(p.verifiedAt, { year: true }))} 查核</div>` : ''}`) : ''}
      </dl>
      ${history ? `<h3 class="section-title !mt-4">紀錄</h3><div class="list">${history}</div>` : ''}`;
  }

  function openDetail(p) {
    if (!p) return;
    const el = A.sheet.create({
      id: 'detailSheet', title: p.title, body: detailHtml(p),
      footer: `<button type="button" class="btn btn-danger !px-3" data-del="${p.id}" aria-label="刪除">${icon('trash')}</button><button type="button" class="btn btn-secondary flex-1" data-edit="${p.id}">${icon('pencil', 'i-sm')}編輯</button>`
    });
    const saveRemind = async () => {
      try {
        replacePerk(await A.send('PUT', `/perks/${p.id}`, { remind: $('dRemind').checked, remindMinutes: Number($('dMinutes').value) }));
        A.toast($('dRemind').checked ? '已設定提醒' : '已關閉提醒');
      } catch (err) { A.toast(err.message, { type: 'error' }); }
    };
    if ($('dRemind')) { $('dRemind').onchange = saveRemind; $('dMinutes').onchange = saveRemind; }
    A.sheet.open(el);
  }
  const replacePerk = (p) => { state.data.perks = state.data.perks.map((x) => (x.id === p.id ? p : x)); };
  /** After a change: refresh the lists, and the detail sheet when it is open. */
  async function refresh(perkId) {
    await load();
    const el = $('detailSheet');
    if (el && !el.hidden && perkId) openDetail(perkById(perkId));
  }

  // ─── Record a use ───
  function openLog(p) {
    const today = F.inputDate(new Date());
    const el = A.sheet.create({
      id: 'logSheet', title: '記錄使用', body: `<form id="logForm" class="space-y-3">
        <p class="text-sm muted">${esc(p.title)}</p>
        ${p.exhausted ? '<div class="error-box !border-amber-200 !bg-amber-50 !text-amber-800 dark:!bg-amber-500/10 dark:!text-amber-300">依設定，這期的次數已經用完。</div>' : ''}
        <div class="seg" id="logStatus"><button type="button" data-status="used" aria-pressed="true">已經用了</button><button type="button" data-status="claimed" aria-pressed="false">搶到了，還沒用</button></div>
        <div class="grid grid-cols-2 gap-2">
          <label class="field"><span class="label">日期</span><input type="date" name="date" class="input" value="${today}" required></label>
          <label class="field"><span class="label">次數</span><input type="number" name="quantity" class="input" min="1" value="1" inputmode="numeric" required></label>
        </div>
        <label class="field" id="useByField" hidden><span class="label">使用期限</span><input type="date" name="useBy" class="input"></label>
        <label class="field"><span class="label">備註</span><input name="note" class="input" maxlength="300" placeholder="例如：1/20 飛東京"></label>
        <div class="error-box" id="logError" hidden></div>
      </form>`,
      footer: '<button type="button" class="btn btn-secondary flex-1" data-close>取消</button><button type="submit" form="logForm" class="btn btn-primary flex-[2]">儲存</button>'
    });
    let status = 'used';
    $('logStatus').onclick = (e) => {
      const b = e.target.closest('[data-status]');
      if (!b) return;
      status = b.dataset.status;
      A.setPressed($('logStatus'), '[data-status]', status, 'status');
      $('useByField').hidden = status !== 'claimed';
    };
    $('logForm').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const btn = el.querySelector('[type=submit]');
      A.setLoading(btn, true);
      try {
        const body = { status, claimedAt: new Date(`${f.date.value}T12:00`).toISOString(), quantity: f.quantity.value, note: f.note.value };
        if (status === 'claimed' && f.useBy.value) body.useBy = f.useBy.value;
        await A.send('POST', `/perks/${p.id}/claims`, body);
        A.sheet.close('logSheet');
        A.toast('已記錄');
        refresh(p.id).catch(() => {});
      } catch (err) { A.showError($('logError'), err.message); } finally { A.setLoading(btn, false); }
    };
    A.sheet.open(el);
  }

  // ─── Catalogue ───
  function openCatalog() {
    const packs = state.offers.packs.filter((p) => p.items.some((i) => !i.added));
    if (!packs.length) {
      A.toast(state.offers.packs.length ? '目錄裡的權益都加入了' : '內建目錄目前沒有符合你卡片等級的權益');
      return;
    }
    const item = (i) => `<label class="flex cursor-pointer items-start gap-3 px-4 py-3 ${i.added ? 'opacity-50' : ''}">
      <input type="checkbox" class="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" value="${esc(i.externalRef)}" ${i.added ? 'disabled' : 'checked'}>
      <span class="min-w-0"><span class="block text-[15px] font-medium leading-snug">${esc(i.title)}</span><span class="block text-[13px] muted">${esc([i.openText, i.limitText].filter(Boolean).join('・') || i.threshold || i.categoryLabel)}</span>${i.added ? '<span class="badge badge-slate mt-1">已加入</span>' : ''}${i.sourceKind === 'media' ? '<span class="badge badge-amber mt-1">媒體資料，未經官網確認</span>' : ''}</span>
    </label>`;
    const el = A.sheet.create({
      id: 'catalogSheet', size: 'sheet-lg', title: '從目錄加入', body: `
        <p class="text-[13px] muted">內容查核於 ${esc(F.date(packs[0].items[0].verifiedAt, { year: true }))}。加入後都可以自己修改；實際規則以官網當下公告為準。</p>
        ${packs.map((p, n) => `<section class="mt-4" data-pack="${n}">
          <div class="flex items-center justify-between gap-2 px-1"><div class="min-w-0"><div class="font-semibold">${esc(p.title)}</div><div class="truncate text-[13px] muted">${esc(p.cards.map((c) => c.name).join('、'))}${p.shared && p.cards.length > 1 ? '（共用次數）' : ''}</div></div><button type="button" class="btn btn-ghost btn-xs shrink-0" data-toggle-pack="${n}">全不選</button></div>
          <div class="card mt-2 overflow-hidden"><div class="list">${p.items.map(item).join('')}</div></div></section>`).join('')}`,
      footer: '<button type="button" class="btn btn-secondary flex-1" data-close>取消</button><button type="button" class="btn btn-primary flex-[2]" id="catalogAdd"></button>'
    });
    const picked = () => Array.from(el.querySelectorAll('input:checked:not(:disabled)')).map((x) => x.value);
    const count = () => { const n = picked().length; $('catalogAdd').textContent = n ? `加入 ${n} 項` : '請先勾選'; $('catalogAdd').disabled = !n; };
    el.onchange = count;
    el.onclick = (e) => {
      const b = e.target.closest('[data-toggle-pack]');
      if (!b) return;
      const boxes = Array.from(el.querySelectorAll(`[data-pack="${b.dataset.togglePack}"] input:not(:disabled)`));
      const on = !boxes.some((x) => x.checked);
      boxes.forEach((x) => { x.checked = on; });
      b.textContent = on ? '全不選' : '全選';
      count();
    };
    count();
    $('catalogAdd').onclick = async () => {
      A.setLoading($('catalogAdd'), true, '加入中');
      try {
        const r = await A.send('POST', '/perks/catalog', { refs: picked() });
        A.sheet.close('catalogSheet');
        A.toast(`已加入 ${r.added} 項權益`);
        load().catch(() => {});
      } catch (err) { A.setLoading($('catalogAdd'), false); A.toast(err.message, { type: 'error' }); }
    };
    A.sheet.open(el);
  }

  async function applyTiers(btn) {
    A.setLoading(btn, true, '套用中');
    try {
      for (const s of state.offers.tierSuggestions) await A.send('PUT', `/tags/cards/${s.card.id}`, { network: s.network, tier: s.tier });
      await load();
      openCatalog();
    } catch (err) { A.setLoading(btn, false); A.toast(err.message, { type: 'error' }); }
  }

  // ─── Form ───
  const form = $('perkForm');
  function syncOpenType() {
    const type = form.openType.value;
    form.querySelectorAll('[data-when]').forEach((el) => { el.hidden = !el.dataset.when.split(' ').includes(type); });
    $('datesLabel').textContent = type === 'dates' ? '開放時間（每行一個）' : '另外指定的時間（選填，例如順延的那一次）';
  }
  function addSpendRow(r = {}) {
    const row = document.createElement('div');
    row.className = 'flex items-center gap-2 text-sm';
    row.innerHTML = `前<input class="input !w-16 !px-2 text-center" type="number" inputmode="numeric" min="1" max="24" data-months value="${esc(r.months || '')}" aria-label="幾個月">個月滿<input class="input min-w-0 flex-1" type="number" inputmode="numeric" min="1" data-amount value="${esc(r.amount || '')}" aria-label="累計金額">元<button type="button" class="icon-btn !h-9 !w-9" data-remove aria-label="移除這條">${icon('x', 'i-sm')}</button>`;
    row.querySelector('[data-remove]').onclick = () => row.remove();
    $('spendRows').appendChild(row);
  }
  form.openType.addEventListener('change', syncOpenType);
  $('addSpend').addEventListener('click', () => addSpendRow());
  $('fCards').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]');
    if (b) b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
  });

  function openForm(p) {
    form.reset();
    state.editing = p ? p.id : null;
    A.showError($('fError'), '');
    $('fTitle').textContent = p ? '編輯權益' : '新增權益';
    const chosen = new Set(p ? p.cards.map((c) => c.id) : (state.cardId ? [Number(state.cardId)] : []));
    $('fCards').innerHTML = state.cards.filter((c) => chosen.has(c.id) || (!c.archivedAt && (c.kind === 'credit' || c.kind === 'debit')))
      .map((c) => `<button type="button" class="chip max-w-full" data-pick="${c.id}" aria-pressed="${chosen.has(c.id)}"><span class="truncate">${esc(c.name)}</span></button>`).join('') || '<span class="text-sm muted">還沒有卡片</span>';
    $('spendRows').innerHTML = '';
    const r = (p && p.openRule) || {};
    form.openType.value = r.days ? 'monthly' : (r.weekday ? 'weekly' : (r.dates ? 'dates' : 'none'));
    if (p) {
      ['title', 'category', 'provider', 'startDate', 'endDate', 'threshold', 'quota', 'prep', 'detail', 'bookUrl', 'sourceUrl', 'keywords', 'note'].forEach((k) => { form[k].value = p[k] || ''; });
      form.valuePerUse.value = p.valuePerUse ?? '';
      form.days.value = (r.days || []).join(', ');
      form.weekday.value = r.weekday || 1;
      form.time.value = r.time || '00:00';
      form.from.value = r.from || '';
      form.dates.value = (r.dates || []).map((d) => d.replace('T', ' ')).join('\n');
      form.remind.checked = p.remind;
      form.useByRule.checked = p.useByRule === 'month_end';
      (p.limits || []).forEach((l) => { form[`limit_${l.per}`].value = l.count; });
      (p.spendRule || []).forEach(addSpendRow);
    }
    const minutes = p ? p.remindMinutes : 10;
    if (!Array.from(form.remindMinutes.options).some((o) => o.value === String(minutes))) form.remindMinutes.add(new Option(`${minutes} 分鐘前`, minutes));
    form.remindMinutes.value = minutes;
    syncOpenType();
    A.sheet.open('formSheet');
  }

  function formBody() {
    const type = form.openType.value;
    let openRule = null;
    if (type !== 'none') {
      openRule = {};
      if (type === 'monthly') openRule.days = form.days.value.split(/[^\d]+/).filter(Boolean).map(Number);
      if (type === 'weekly') openRule.weekday = Number(form.weekday.value);
      if (type !== 'dates') {
        openRule.time = form.time.value;
        if (form.from.value) openRule.from = form.from.value;
        const prev = state.editing && perkById(state.editing).openRule;
        if (prev && prev.until) openRule.until = prev.until;
      }
      const dates = form.dates.value.split('\n').map((s) => s.trim()).filter(Boolean);
      if (dates.length) openRule.dates = dates;
      if (type === 'monthly' && !openRule.days.length) throw new Error('請填每月幾號開放');
      if (type === 'dates' && !dates.length) throw new Error('請填至少一個開放時間');
    }
    const body = {
      openRule,
      limits: ['day', 'month', 'year', 'total'].filter((k) => form[`limit_${k}`].value).map((per) => ({ count: Number(form[`limit_${per}`].value), per })),
      spendRule: Array.from($('spendRows').children).map((row) => ({ months: Number(row.querySelector('[data-months]').value), amount: row.querySelector('[data-amount]').value })).filter((r) => r.amount),
      cardIds: Array.from($('fCards').querySelectorAll('[aria-pressed="true"]')).map((b) => Number(b.dataset.pick)),
      remind: form.remind.checked,
      remindMinutes: Number(form.remindMinutes.value),
      useByRule: type !== 'none' && form.useByRule.checked ? 'month_end' : null
    };
    ['title', 'category', 'provider', 'startDate', 'endDate', 'threshold', 'quota', 'prep', 'detail', 'bookUrl', 'sourceUrl', 'keywords', 'note', 'valuePerUse'].forEach((k) => { body[k] = form[k].value; });
    return body;
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.closest('.sheet').querySelector('[type=submit]');
    const id = state.editing;
    try {
      const body = formBody();
      A.setLoading(btn, true);
      await A.send(id ? 'PUT' : 'POST', id ? `/perks/${id}` : '/perks', body);
      A.sheet.close('formSheet');
      A.toast(id ? '已更新權益' : '已新增權益');
      refresh(id).catch(() => {});
    } catch (err) { A.showError($('fError'), err.message); } finally { A.setLoading(btn, false); }
  });

  // ─── Calendar and sync ───
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); A.toast(done); } catch (_) { A.confirm(text, { title: '無法自動複製，請長按文字複製', okText: '完成' }); }
  }
  /** The JSON in a pasted reply, whether bare, in a code block or amid prose. */
  function findJson(text) {
    const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
    const cut = (open, close) => text.slice(text.indexOf(open), text.lastIndexOf(close) + 1);
    for (const s of [text, fence && fence[1], cut('{', '}'), cut('[', ']')]) {
      try { const v = JSON.parse(s); if (v && typeof v === 'object') return v; } catch (_) { /* try the next shape */ }
    }
    return null;
  }
  function calendarHtml(url) {
    if (!url) return `<p class="text-sm muted">把所有開搶時間和使用期限放進 Google 日曆或 iPhone 行事曆，權益有變動會自動更新。</p><button type="button" class="btn btn-primary btn-sm mt-3" id="calOn">產生訂閱網址</button>`;
    const webcal = url.replace(/^https?/, 'webcal');
    return `<div class="break-all rounded-xl bg-slate-50 px-3 py-2.5 font-mono text-[12px] dark:bg-slate-800/60">${esc(url)}</div>
      <div class="mt-3 flex flex-wrap gap-2"><button type="button" class="btn btn-tonal btn-sm" id="calCopy">${icon('copy', 'i-sm')}複製</button><a class="btn btn-secondary btn-sm" target="_blank" rel="noopener noreferrer" href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}">Google 日曆</a><a class="btn btn-secondary btn-sm" href="${esc(webcal)}">iPhone 行事曆</a></div>
      <p class="mt-2 text-[12px] muted">知道這個網址的人都看得到權益名稱和時間，請不要公開。Google 日曆可能要幾小時才會更新，準時提醒請靠推播。</p>
      <div class="mt-1 flex gap-1"><button type="button" class="btn btn-ghost btn-xs" id="calReset">換新網址</button><button type="button" class="btn btn-ghost btn-xs" id="calOff">停用</button></div>`;
  }
  async function openSync() {
    const el = A.sheet.create({
      id: 'syncSheet', title: '行事曆與同步', body: `
        <section class="form-section"><h3 class="form-section-title">行事曆訂閱</h3><div id="calBox"><div class="skeleton h-16"></div></div></section>
        <section class="form-section mt-3"><h3 class="form-section-title">和 Claude 的權益頻道同步</h3>
          <p class="text-sm muted">把現況貼給 Claude，請它查新的登錄時間；它回的 JSON 再貼回來，就會新增或更新權益。</p>
          <button type="button" class="btn btn-tonal btn-sm mt-3" id="briefCopy">${icon('copy', 'i-sm')}複製現況給 Claude</button>
          <label class="field mt-4"><span class="label">貼上 Claude 的回覆</span><textarea id="importText" rows="4" class="textarea font-mono text-[13px]" placeholder='{ "perks": [ … ] }'></textarea></label>
          <div class="error-box mt-2" id="importError" hidden></div>
          <button type="button" class="btn btn-secondary btn-sm mt-2" id="importBtn">匯入</button>
        </section>
        <section class="form-section mt-3"><h3 class="form-section-title">用 API 自動同步</h3>
          <p class="text-sm muted">在設定頁建立 API 金鑰後，其他工具可以直接讀寫權益，不用手動複製。</p>
          <div class="mt-3 flex gap-2"><a class="btn btn-secondary btn-sm" href="${A.url('/settings')}">API 金鑰</a><a class="btn btn-secondary btn-sm" href="${A.url('/developers')}">串接文件</a></div>
        </section>`
    });
    A.sheet.open(el);
    const showCal = (url) => {
      $('calBox').innerHTML = calendarHtml(url);
      const on = async () => { try { showCal((await A.send('POST', '/perks/calendar', {})).url); A.toast('已產生訂閱網址'); } catch (err) { A.toast(err.message, { type: 'error' }); } };
      if (!url) { $('calOn').onclick = on; return; }
      $('calCopy').onclick = () => copy(url, '已複製訂閱網址');
      $('calReset').onclick = async () => { if (await A.confirm('舊網址會立刻失效，已訂閱的行事曆要重新加入。', { title: '換新網址', okText: '換新' })) on(); };
      $('calOff').onclick = async () => {
        if (!(await A.confirm('已訂閱的行事曆會停止更新。', { title: '停用行事曆訂閱', okText: '停用', danger: true }))) return;
        try { await A.send('DELETE', '/perks/calendar'); showCal(null); } catch (err) { A.toast(err.message, { type: 'error' }); }
      };
    };
    $('briefCopy').onclick = async () => { try { copy((await A.get('/perks/brief')).text, '已複製，貼到 Claude 頻道即可'); } catch (err) { A.toast(err.message, { type: 'error' }); } };
    $('importBtn').onclick = async () => {
      const data = findJson($('importText').value);
      if (!data) { A.showError($('importError'), '找不到 JSON，請把 Claude 回覆的整段內容貼上'); return; }
      A.setLoading($('importBtn'), true);
      try {
        const r = await A.send('POST', '/perks/import', data);
        const bad = r.results.filter((x) => x.status === 'error');
        A.showError($('importError'), bad.map((x) => `第 ${x.index + 1} 項：${x.message}`).join('；'));
        if (!bad.length) $('importText').value = '';
        A.toast(`新增 ${r.created} 項、更新 ${r.updated} 項${bad.length ? `，${bad.length} 項失敗` : ''}`);
        load().catch(() => {});
      } catch (err) { A.showError($('importError'), err.message); } finally { A.setLoading($('importBtn'), false); }
    };
    try { showCal((await A.get('/perks/calendar')).url); } catch (err) { $('calBox').textContent = err.message; }
  }

  // ─── Clicks ───
  async function act(btn, fn, done, perkId) {
    A.setLoading(btn, true);
    try { await fn(); A.toast(done); await refresh(perkId); } catch (err) { A.setLoading(btn, false); A.toast(err.message, { type: 'error' }); }
  }
  document.addEventListener('click', async (e) => {
    const t = (sel) => e.target.closest(sel);
    let b;
    if ((b = t('[data-result]'))) {
      const { id, at, result } = b.dataset;
      act(b, () => A.send('POST', `/perks/${id}/claims`, { status: result, openAt: at }), { claimed: '太好了，已記下', missed: '已記下，下次再搶', skipped: '這次不提醒了' }[result]);
    } else if ((b = t('[data-use]'))) {
      act(b, () => A.send('PUT', `/perks/${b.dataset.id}/claims/${b.dataset.use}`, { status: 'used' }), '已標記為使用', b.dataset.id);
    } else if ((b = t('[data-del-claim]'))) {
      if (await A.confirm('刪除後次數會加回來。', { title: '刪除這筆紀錄', okText: '刪除', danger: true })) act(b, () => A.send('DELETE', `/perks/${b.dataset.id}/claims/${b.dataset.delClaim}`), '已刪除', b.dataset.id);
    } else if ((b = t('[data-log]'))) openLog(perkById(b.dataset.log));
    else if ((b = t('[data-edit]'))) {
      const p = perkById(b.dataset.edit);
      A.sheet.close('detailSheet');
      setTimeout(() => openForm(p), 60);
    }
    else if ((b = t('[data-del]'))) {
      if (!(await A.confirm('使用紀錄也會一起刪除。', { title: '刪除這項權益', okText: '刪除', danger: true }))) return;
      try { await A.send('DELETE', `/perks/${b.dataset.del}`); A.sheet.close('detailSheet'); A.toast('已刪除'); load().catch(() => {}); } catch (err) { A.toast(err.message, { type: 'error' }); }
    } else if ((b = t('[data-perk]'))) openDetail(perkById(b.dataset.perk));
    else if ((b = t('[data-fcard]'))) { state.cardId = b.dataset.fcard; renderAll(); } else if ((b = t('[data-fcat]'))) { state.cat = b.dataset.fcat; renderAll(); } else if (t('[data-catalog]') || t('#moreBtn')) openCatalog();
    else if (t('[data-new]') || t('#addBtn')) openForm(null);
    else if ((b = t('#applyTiers'))) applyTiers(b);
    else if (t('#allOpenings')) { state.allOpenings = true; renderOpenings(); } else if (t('#syncBtn')) openSync();
  });
  $('openingList').addEventListener('toggle', (e) => { if (e.target.open && e.target.dataset.group) state.openGroup = e.target.dataset.group; }, true);

  load().then(() => {
    if (params.get('open')) openDetail(perkById(params.get('open')));
    else if (params.get('add')) openCatalog();
  }).catch(() => {});
})();
