(function () {
  'use strict';
  const A = window.App;
  const { esc, icon } = A;
  const $ = (id) => document.getElementById(id);

  const KIND = { credit: '信用卡', debit: '金融卡', bank: '銀行帳戶', other: '其他' };
  const NET = { visa: 'VISA', mastercard: 'Mastercard', jcb: 'JCB', amex: 'AMEX', unionpay: '銀聯', other: '' };
  const TIERS = JSON.parse($('cardTiers').textContent);
  const params = new URLSearchParams(location.search);
  const state = { cards: [], pms: [], tab: params.get('tab') === 'pm' ? 'pm' : 'card', q: '' };
  const aliasText = (x) => (x.aliases ? x.aliases.split('\n').join('、') : '');
  const usage = (x) => `${x.eventCount} 個活動・${x.transactionCount} 筆交易`;

  /** 「VISA 無限卡」, or just the network when no level is set. */
  const netText = (network, tier) => {
    const t = (TIERS[network] || []).find((x) => x.key === tier);
    return [NET[network], t && t.label].filter(Boolean).join(' ');
  };

  /** Card face colour: same hue as the name's avatar, dark enough for white text. */
  function faceStyle(name) {
    const h = A.hashHue(name || '');
    return `background:linear-gradient(135deg, hsl(${h},48%,36%), hsl(${(h + 40) % 360},55%,20%))`;
  }

  /** Full-size card face, used as the live preview in the form. */
  function cardVisual(c) {
    return `<div class="credit-card" style="${faceStyle(c.name)}">
      ${c.imageSrc ? `<img class="credit-card__bg" src="${esc(c.imageSrc)}" alt="">` : ''}
      <div class="credit-card__content">
        <div class="flex items-start justify-between text-[11px] font-medium opacity-90"><div><div class="opacity-70">${esc(KIND[c.kind] || '')}</div><div>${esc(c.issuer || '')}</div></div><div class="credit-card__chip"></div></div>
        <div class="credit-card__number">•••• ${esc(c.lastFour || '••••')}</div>
        <div class="flex items-end justify-between"><div class="credit-card__name">${esc(c.name || '卡片名稱')}</div><div class="shrink-0 text-[11px] font-bold tracking-wide">${esc(netText(c.network, c.tier))}</div></div>
      </div>
    </div>`;
  }

  /** The card's perks, or the next step towards having some. */
  function perkLine(c) {
    const row = (href, text, extra = '') => `<a href="${A.url(href)}" class="flex items-center gap-2 border-t border-slate-100 px-3 py-2.5 text-[13px] font-medium text-brand-600 dark:border-slate-800 dark:text-brand-400">${icon('ticket', 'i-sm')}<span class="min-w-0 flex-1 truncate">${text}</span>${extra}${icon('chevron-right', 'i-sm')}</a>`;
    if (c.tierSuggestion) {
      return `<button type="button" class="flex w-full items-center gap-2 border-t border-slate-100 px-3 py-2.5 text-left text-[13px] font-medium text-brand-600 dark:border-slate-800 dark:text-brand-400" data-apply-tier="${c.id}">${icon('sparkles', 'i-sm')}<span class="min-w-0 flex-1">看起來是 ${esc(c.tierSuggestion.label)}</span><span class="shrink-0">套用</span></button>`;
    }
    if (c.perkCount) return row(`/perks?cardId=${c.id}`, `${c.perkCount} 項權益`);
    return c.perkOfferCount ? row('/perks?add=1', `有 ${c.perkOfferCount} 項權益可以加入`) : '';
  }

  // Actions sit next to the tappable header, never inside it: a <button>
  // nested in a <button> is split apart by the HTML parser.
  function cardTile(c) {
    const meta = [netText(c.network, c.tier), c.issuer, c.lastFour ? `•••• ${c.lastFour}` : ''].filter(Boolean).map(esc).join('・');
    const canStorePan = c.kind === 'credit' || c.kind === 'debit';
    const pan = c.hasPan
      ? `<button type="button" class="btn btn-tonal btn-sm" data-copy-pan="${c.id}">${icon('copy', 'i-sm')}複製卡號</button>`
      : (canStorePan ? `<button type="button" class="btn btn-ghost btn-sm" data-add-pan="${c.id}">${icon('plus', 'i-sm')}存卡號</button>` : '');
    return `<article class="card flex flex-col overflow-hidden">
      <button type="button" class="row-tap flex w-full flex-1 items-center gap-3 p-3 text-left" data-card="${c.id}">
        <span class="card-thumb" style="${faceStyle(c.name)}">${c.imageUrl ? `<img src="${esc(A.asset(c.imageUrl))}" alt="" loading="lazy">` : esc(NET[c.network] || '')}</span>
        <span class="min-w-0 flex-1">
          <span class="line-clamp-2 break-words text-[15px] font-semibold leading-snug">${esc(c.name)}</span>
          ${meta ? `<span class="mt-0.5 block truncate text-[13px] muted">${meta}</span>` : ''}
          ${c.aliases ? `<span class="block truncate text-[12px] faint">別名：${esc(aliasText(c))}</span>` : ''}
        </span>
      </button>
      ${perkLine(c)}
      <div class="flex items-center gap-2 border-t border-slate-100 py-2 pl-3 pr-2 dark:border-slate-800">
        <span class="min-w-0 flex-1 truncate text-[12px] muted">${usage(c)}</span>
        ${pan}
        <button type="button" class="btn btn-secondary btn-sm" data-card="${c.id}">${icon('pencil', 'i-sm')}編輯</button>
      </div>
    </article>`;
  }

  function pmRow(p) {
    return `<button type="button" class="row row-tap w-full text-left" data-pm="${p.id}">${A.avatar(p.name, p.imageUrl)}
      <span class="min-w-0 flex-1"><span class="line-clamp-2 break-words font-semibold">${esc(p.name)}</span><span class="block text-[12px] muted">${usage(p)}</span>${p.aliases ? `<span class="block truncate text-[12px] faint">別名：${esc(aliasText(p))}</span>` : ''}</span>
      <span class="flex shrink-0 items-center gap-1 text-sm font-medium text-brand-600 dark:text-brand-400">${icon('pencil', 'i-sm')}編輯</span></button>`;
  }

  function matches(x) {
    const q = state.q.toLowerCase();
    return !q || [x.name, x.issuer, x.aliases, x.lastFour, x.note].some((v) => v && String(v).toLowerCase().includes(q));
  }

  function render() {
    const isCard = state.tab === 'card';
    const all = isCard ? state.cards : state.pms;
    A.setPressed($('tabs'), '[data-tab]', state.tab, 'tab');
    $('cardCount').textContent = state.cards.length ? ` ${state.cards.length}` : '';
    $('pmCount').textContent = state.pms.length ? ` ${state.pms.length}` : '';
    $('addLabel').textContent = isCard ? '新增卡片' : '新增支付';
    $('cardList').hidden = !isCard;
    $('pmList').hidden = isCard;
    $('searchWrap').hidden = all.length < 5 && !state.q;

    const list = all.filter(matches);
    const none = `<div class="card">${A.emptyState('search', '找不到符合的項目', '換個關鍵字試試')}</div>`;
    if (isCard) {
      if (!all.length) $('cardList').innerHTML = `<div class="card mt-4">${A.emptyState('card', '還沒有卡片', '新增卡片後才能綁定活動與記錄交易', `<button class="btn btn-primary btn-sm" data-new-card>${icon('plus', 'i-sm')}新增卡片</button>`)}</div>`;
      else if (!list.length) $('cardList').innerHTML = `<div class="mt-4">${none}</div>`;
      else {
        $('cardList').innerHTML = Object.keys(KIND).map((kind) => {
          const group = list.filter((c) => c.kind === kind);
          return group.length ? `<h2 class="section-title !mt-4"><span>${KIND[kind]}</span><span class="text-xs font-normal">${group.length}</span></h2>
            <div class="grid grid-cols-1 gap-3 md:grid-cols-2">${group.map(cardTile).join('')}</div>` : '';
        }).join('');
      }
    } else if (!all.length) {
      $('pmList').innerHTML = `<div class="card">${A.emptyState('wallet', '還沒有支付方式', 'LINE Pay、街口、全支付…', `<button class="btn btn-primary btn-sm" data-new-pm>${icon('plus', 'i-sm')}新增支付方式</button>`)}</div>`;
    } else {
      $('pmList').innerHTML = list.length ? `<div class="card overflow-hidden"><div class="list">${list.map(pmRow).join('')}</div></div>` : none;
    }
  }

  async function load() {
    try {
      const { cards, pms } = await A.loadTags(true);
      state.cards = cards;
      state.pms = pms;
      render();
    } catch (err) {
      $(state.tab === 'card' ? 'cardList' : 'pmList').innerHTML = `<div class="card mt-4">${A.errorState(err)}</div>`;
    }
  }

  // ─── Card form ───
  const cForm = $('cardForm');
  let pickedImage = null; // object URL of a newly chosen file
  function preview() {
    const saved = cForm.dataset.img && !cForm.removeImage.checked ? A.asset(cForm.dataset.img) : null;
    $('cardPreview').innerHTML = cardVisual({
      name: cForm.name.value, kind: cForm.kind.value, issuer: cForm.issuer.value, network: cForm.network.value, tier: cForm.tier.value,
      lastFour: cForm.pan.value.replace(/\D/g, '').slice(-4) || cForm.dataset.last4 || '', imageSrc: pickedImage || saved
    });
  }
  function setPickedImage(file) {
    if (pickedImage) URL.revokeObjectURL(pickedImage);
    pickedImage = file ? URL.createObjectURL(file) : null;
  }
  /** Offers the levels of the chosen network; other networks have none. */
  function fillTiers(selected = '') {
    const list = TIERS[cForm.network.value] || [];
    cForm.tier.innerHTML = '<option value="">未指定</option>' + list.map((t) => `<option value="${t.key}">${esc(t.label)}</option>`).join('');
    cForm.tier.value = list.some((t) => t.key === selected) ? selected : '';
    $('tierField').hidden = !list.length;
  }
  const guessTier = A.debounce(async () => {
    const btn = $('tierGuess');
    btn.hidden = true;
    if (cForm.tier.value || !cForm.name.value.trim()) return;
    const q = new URLSearchParams({ name: cForm.name.value, aliases: cForm.aliases.value, network: cForm.network.value });
    try {
      const { suggestion: s } = await A.get(`/tags/cards/tier-suggestion?${q}`);
      if (!s || cForm.tier.value) return;
      btn.innerHTML = `${icon('sparkles', 'i-sm')}套用 ${esc(s.label)}`;
      btn.hidden = false;
      btn.onclick = () => {
        cForm.network.value = s.network;
        fillTiers(s.tier);
        btn.hidden = true;
        preview();
      };
    } catch (_) { /* only a shortcut */ }
  }, 300);
  cForm.network.addEventListener('input', () => fillTiers(cForm.tier.value));
  ['name', 'aliases', 'network', 'tier'].forEach((n) => cForm[n].addEventListener('input', guessTier));
  ['name', 'kind', 'issuer', 'network', 'tier', 'pan', 'removeImage'].forEach((n) => cForm[n].addEventListener('input', preview));
  cForm.image.addEventListener('change', () => { setPickedImage(cForm.image.files[0]); preview(); });
  function openCard(c, focusPan) {
    cForm.reset();
    setPickedImage(null);
    A.showError($('cError'), '');
    const hasPan = !!(c && c.hasPan);
    cForm.id.value = c ? c.id : '';
    cForm.dataset.last4 = c ? c.lastFour || '' : '';
    cForm.dataset.img = c ? c.imageUrl || '' : '';
    $('cTitle').textContent = c ? '編輯卡片' : '新增卡片';
    $('cDelete').hidden = !c;
    $('savedPan').hidden = !hasPan;
    $('savedPanText').textContent = hasPan ? `•••• ${c.lastFour || ''}` : '';
    $('panLabel').textContent = hasPan ? '更換卡號（留空＝不變更）' : '卡號';
    $('removePanWrap').hidden = !hasPan;
    $('removeImgWrap').hidden = !(c && c.imageUrl);
    if (c) ['name', 'kind', 'issuer', 'network', 'aliases', 'note'].forEach((n) => { cForm[n].value = c[n] || (n === 'kind' ? 'credit' : ''); });
    fillTiers(c ? c.tier || '' : '');
    $('tierGuess').hidden = true;
    guessTier();
    preview();
    A.sheet.open('cardSheet');
    if (focusPan) {
      cForm.pan.focus({ preventScroll: true });
      cForm.pan.scrollIntoView({ block: 'center' });
    }
  }
  $('savedPanCopy').addEventListener('click', () => copyPan(cForm.id.value));
  cForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!cForm.name.value.trim()) { A.showError($('cError'), '請輸入名稱'); return; }
    const fd = new FormData(cForm);
    const id = fd.get('id');
    fd.delete('id');
    if (!(fd.get('image') && fd.get('image').size > 0)) fd.delete('image');
    const btn = cForm.closest('.sheet').querySelector('[type=submit]');
    A.setLoading(btn, true);
    try {
      const before = state.cards.find((x) => x.id === Number(id));
      const saved = await A.jsonFetch(A.api(id ? `/tags/cards/${id}` : '/tags/cards'), { method: id ? 'PUT' : 'POST', body: fd });
      A.sheet.close('cardSheet');
      A.toast(id ? '已更新卡片' : '已新增卡片');
      await load();
      if (saved.tier && !(before && before.tier === saved.tier)) offerPerks(saved.id);
    } catch (err) { A.showError($('cError'), err.message); } finally { A.setLoading(btn, false); }
  });
  /** A newly set level may come with ready-made perks. */
  async function offerPerks(cardId) {
    const c = state.cards.find((x) => x.id === cardId);
    if (!c || !c.perkOfferCount) return;
    if (await A.confirm(`${c.tierLabel}有 ${c.perkOfferCount} 項權益可以加入，要現在挑選嗎？`, { title: '帶出卡片權益', okText: '去挑選' })) location.href = A.url('/perks?add=1');
  }
  async function applyTier(btn, c) {
    A.setLoading(btn, true);
    try {
      await A.send('PUT', `/tags/cards/${c.id}`, { network: c.tierSuggestion.network, tier: c.tierSuggestion.tier });
      A.toast(`已設為 ${c.tierSuggestion.label}`);
      await load();
      offerPerks(c.id);
    } catch (err) { A.setLoading(btn, false); A.toast(err.message, { type: 'error' }); }
  }
  $('cDelete').addEventListener('click', async () => {
    const c = state.cards.find((x) => x.id === Number(cForm.id.value));
    const perks = c && c.perkCount ? '只屬於這張卡的權益也會刪除。' : '';
    const msg = c && c.transactionCount
      ? `這張卡有 ${c.transactionCount} 筆交易紀錄，刪除卡片會一併刪除這些交易，並從 ${c.eventCount} 個活動中移除。${perks}確定刪除？`
      : `${perks}確定刪除這張卡片？`;
    if (!(await A.confirm(msg, { title: '刪除卡片', okText: '刪除', danger: true }))) return;
    try {
      await A.send('DELETE', `/tags/cards/${cForm.id.value}`);
      A.sheet.close('cardSheet');
      load();
    } catch (err) { A.showError($('cError'), err.message); }
  });

  // ─── Payment form ───
  const pForm = $('pmForm');
  function openPm(p) {
    pForm.reset();
    A.showError($('pError'), '');
    pForm.id.value = p ? p.id : '';
    $('pTitle').textContent = p ? '編輯支付方式' : '新增支付方式';
    $('pDelete').hidden = !p;
    $('pRemoveImgWrap').hidden = !(p && p.imageUrl);
    if (p) ['name', 'aliases', 'note'].forEach((n) => { pForm[n].value = p[n] || ''; });
    A.sheet.open('pmSheet');
  }
  pForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pForm.name.value.trim()) { A.showError($('pError'), '請輸入名稱'); return; }
    const fd = new FormData(pForm);
    const id = fd.get('id');
    fd.delete('id');
    if (!(fd.get('image') && fd.get('image').size > 0)) fd.delete('image');
    const btn = pForm.closest('.sheet').querySelector('[type=submit]');
    A.setLoading(btn, true);
    try {
      await A.jsonFetch(A.api(id ? `/tags/payment-methods/${id}` : '/tags/payment-methods'), { method: id ? 'PUT' : 'POST', body: fd });
      A.sheet.close('pmSheet');
      A.toast(id ? '已更新' : '已新增支付方式');
      load();
    } catch (err) { A.showError($('pError'), err.message); } finally { A.setLoading(btn, false); }
  });
  $('pDelete').addEventListener('click', async () => {
    const p = state.pms.find((x) => x.id === Number(pForm.id.value));
    const msg = p && p.transactionCount
      ? `有 ${p.transactionCount} 筆交易使用這個支付方式，刪除後它們會變成「直接刷卡」，可能影響活動計算。確定刪除？`
      : '確定刪除這個支付方式？';
    if (!(await A.confirm(msg, { title: '刪除支付方式', okText: '刪除', danger: true }))) return;
    try {
      await A.send('DELETE', `/tags/payment-methods/${pForm.id.value}`);
      A.sheet.close('pmSheet');
      load();
    } catch (err) { A.showError($('pError'), err.message); }
  });

  // ─── Copy card number ───
  // The number is fetched on demand. Safari only allows clipboard writes
  // started directly by the tap, so hand it a pending ClipboardItem instead
  // of awaiting the request first.
  async function copyPan(id) {
    const request = A.get(`/tags/cards/${id}/pan`).then((r) => r.pan);
    let written;
    try {
      written = window.ClipboardItem && navigator.clipboard.write
        ? navigator.clipboard.write([new ClipboardItem({ 'text/plain': request.then((p) => new Blob([p], { type: 'text/plain' })) })])
        : request.then((p) => navigator.clipboard.writeText(p));
    } catch (err) { written = Promise.reject(err); }
    const copied = written.then(() => true, () => false);
    try {
      const pan = await request;
      if (await copied) A.toast(`已複製卡號（末四碼 ${pan.slice(-4)}）`);
      else A.confirm(pan, { title: '無法自動複製，請長按卡號複製', okText: '完成' });
    } catch (err) {
      A.toast(err.status === 404 ? '此卡尚未儲存完整卡號' : '複製失敗：' + err.message, { type: 'error' });
    }
  }

  // ─── Clicks ───
  document.addEventListener('click', (e) => {
    const find = (list, id) => list.find((x) => x.id === Number(id));
    const copy = e.target.closest('[data-copy-pan]');
    if (copy) { copyPan(copy.dataset.copyPan); return; }
    const add = e.target.closest('[data-add-pan]');
    if (add) { openCard(find(state.cards, add.dataset.addPan), true); return; }
    const tier = e.target.closest('[data-apply-tier]');
    if (tier) { applyTier(tier, find(state.cards, tier.dataset.applyTier)); return; }
    const c = e.target.closest('[data-card]');
    if (c) { openCard(find(state.cards, c.dataset.card)); return; }
    const p = e.target.closest('[data-pm]');
    if (p) { openPm(find(state.pms, p.dataset.pm)); return; }
    if (e.target.closest('[data-new-card]')) openCard(null);
    if (e.target.closest('[data-new-pm]')) openPm(null);
  });
  // Back to whichever page linked here; the href (home) covers direct visits.
  $('backBtn').addEventListener('click', (e) => {
    if (!document.referrer || new URL(document.referrer).origin !== location.origin || history.length < 2) return;
    e.preventDefault();
    history.back();
  });
  $('addBtn').addEventListener('click', () => (state.tab === 'card' ? openCard(null) : openPm(null)));
  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    state.tab = b.dataset.tab;
    state.q = '';
    $('qInput').value = '';
    render();
  });
  $('qInput').addEventListener('input', () => { state.q = $('qInput').value.trim(); render(); });

  A.setPressed($('tabs'), '[data-tab]', state.tab, 'tab');
  load();
})();
