'use strict';

/** Shared lists, key scopes, card review, reward insights, MCP and export. */

const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../support/harness');
const E = require('../../services/rewardEngine');
const { TOOLS } = require('../../controllers/mcpController');
const { CashbackEvent, RewardReceipt, CardTransaction } = H.models;

let srv;
let dbOk = false;
const c = {};
const pm = {};
const key = {};
const now = new Date();
const today = E.startOfDay(now);
const day = (n) => E.formatDateOnly(E.addDays(today, n));
/** Noon `n` days ago, or now when noon hasn't come yet today. */
const ago = (n) => { const d = E.addDays(today, -n); d.setHours(12); return (d > now ? now : d).toISOString(); };

const as = (k, headers = {}) => ({ user: null, headers: { 'X-API-Key': key[k], ...headers } });
const ext = (path, k = 'full', headers) => srv.get(`/api/external${path}`, as(k, headers));
const made = async (path, body) => { const r = await srv.post(path, body); assert.ok(r.status < 300, `${path}: ${r.text}`); return r.body; };
const spend = (card, amount, daysAgo, note = '', method = null) => made('/api/transactions', { cardId: card.id, paymentMethodId: method && method.id, amount, note, transactionAt: ago(daysAgo) });

test.before(async () => {
  dbOk = await H.dbAvailable();
  if (!dbOk) return;
  srv = await H.start();
  c.a = await made('/api/tags/cards', { name: '甲卡', issuer: '甲銀行', network: 'visa', tier: 'infinite', pan: '4000111122224444', aliases: '甲\nCard A', note: '主卡' });
  c.b = await made('/api/tags/cards', { name: '乙卡' });
  c.acct = await made('/api/tags/cards', { name: '存款帳戶', kind: 'bank' });
  pm.line = await made('/api/tags/payment-methods', { name: 'LINE Pay', aliases: 'LINEPAY' });
  pm.jko = await made('/api/tags/payment-methods', { name: '街口' });
  for (const scope of ['full', 'read', 'lists']) key[scope] = (await made('/api/transactions/api-keys', { name: scope, scope })).token;
});
test.after(async () => {
  if (srv) await srv.stop();
  await H.sequelize.close().catch(() => {});
});
const it = (name, fn) => test(name, async (t) => (dbOk ? fn(t) : t.skip('database not available')));

it('shared lists: everything a tool needs to copy, and no card number', async () => {
  const r = await ext('/lists', 'lists');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.cards.map((x) => x.name).sort(), ['甲卡', '乙卡', '存款帳戶'].sort());
  const a = r.body.cards.find((x) => x.id === c.a.id);
  assert.deepEqual([a.aliases, a.lastFour, a.tierLabel, a.active, a.kind], [['甲', 'Card A'], '4444', 'VISA 無限卡', true, 'credit']);
  assert.ok(!('pan' in a) && !r.text.includes('400011112222'));
  assert.deepEqual(r.body.paymentMethods.map((x) => x.name).sort(), ['LINE Pay', '街口'].sort());

  assert.deepEqual((await ext('/payment-methods', 'lists')).body, { version: r.body.version, paymentMethods: r.body.paymentMethods });
  assert.deepEqual((await ext('/cards?events=none', 'read')).body, { version: r.body.version, cards: r.body.cards });
  const names = (await ext('/lists?format=names', 'lists')).body;
  assert.deepEqual(names.cards, r.body.cards.map((x) => x.name));
  assert.deepEqual((await ext('/cards?format=names', 'lists')).body.cards, names.cards);

  const withEvents = (await ext('/cards', 'read')).body;
  assert.ok(withEvents.generatedAt && Array.isArray(withEvents.cards[0].events), 'the older default answer is unchanged');
  assert.ok(!('events' in (await ext('/cards', 'lists')).body.cards[0]), 'a lists-only key never sees campaigns');
});

it('shared lists: unchanged lists answer 304; the version moves with an edit', async () => {
  const first = await ext('/lists', 'lists');
  const etag = first.headers.get('etag');
  assert.ok(etag);
  const same = await ext('/lists', 'lists', { 'If-None-Match': etag });
  assert.deepEqual([same.status, same.text], [304, '']);
  await srv.put(`/api/tags/payment-methods/${pm.jko.id}`, { name: '街口支付' });
  const after = await ext('/lists', 'lists', { 'If-None-Match': etag });
  assert.equal(after.status, 200);
  assert.notEqual(after.body.version, first.body.version);
  assert.ok(after.body.paymentMethods.some((x) => x.id === pm.jko.id && x.name === '街口支付'), 'same id under the new name');
});

it('shared lists: readable from a web page on another site', async () => {
  const pre = await srv.call('OPTIONS', '/api/external/lists', { user: null, headers: { Origin: 'https://example.com', 'Access-Control-Request-Headers': 'x-api-key' } });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-headers'), /X-API-Key/);
  assert.equal((await ext('/lists', 'lists')).headers.get('access-control-allow-origin'), '*');
  const none = await srv.get('/api/external/lists', { user: null });
  assert.deepEqual([none.status, none.body.error], [401, 'UNAUTHORIZED']);
});

it('the app’s own list endpoints also take a key; the rest of the app does not', async () => {
  const cards = await srv.get('/api/tags/cards', as('lists'));
  assert.deepEqual([cards.status, cards.body.length], [200, 3]);
  assert.ok(!cards.text.includes('"pan"'));
  assert.equal((await srv.get('/api/tags/payment-methods', { user: null, headers: { Authorization: `Bearer ${key.read}` } })).body.length, 2);
  assert.equal((await srv.get('/api/tags/cards', { user: null, headers: { 'X-API-Key': 'mcb_nope' } })).body.error, 'INVALID_API_KEY');
  assert.equal((await srv.get('/api/tags/cards')).status, 200, 'the browser session still works');
  assert.equal((await srv.get('/api/tags/cards', { user: null })).status, 401);
  for (const path of [`/api/tags/cards/${c.a.id}/pan`, '/api/tags/cards/review', '/api/transactions/api-keys', '/api/export/backup.json']) {
    assert.equal((await srv.get(path, as('full'))).status, 401, path);
  }
  assert.equal((await srv.call('POST', '/api/tags/cards', { ...as('full'), body: { name: 'x' } })).status, 401);
});

it('key scopes: lists < read < full', async () => {
  const txn = { cardId: c.a.id, amount: 1, externalRef: 'scope-1' };
  const ingest = (k) => srv.call('POST', '/api/ingest/card-transactions', { ...as(k), body: txn });
  for (const path of ['/events', '/summary', '/transactions', '/points', '/perks', '/cheatsheet', '/card-review', '/recommend?amount=1']) {
    const r = await ext(path, 'lists');
    assert.deepEqual([r.status, r.body.error], [403, 'INSUFFICIENT_SCOPE'], path);
    assert.equal((await ext(path, 'read')).status, 200, path);
  }
  assert.equal((await ingest('lists')).status, 403);
  assert.equal((await ingest('read')).status, 403);
  assert.equal((await srv.call('POST', '/api/ingest/perks', { ...as('read'), body: { perks: [] } })).status, 403);
  assert.equal((await ingest('full')).status, 201);
  assert.equal((await srv.get('/api/ingest/card-transactions/scope-1', as('read'))).status, 200);
  assert.equal((await srv.get('/api/ingest/card-transactions/scope-1', as('lists'))).status, 403);
  assert.equal((await srv.call('DELETE', '/api/ingest/card-transactions/scope-1', as('full'))).status, 200);

  assert.equal((await srv.post('/api/transactions/api-keys', { name: 'x', scope: 'admin' })).body.error, 'INVALID_SCOPE');
  const k = await made('/api/transactions/api-keys', { name: '預設' });
  assert.equal(k.scope, 'full');
  assert.equal((await srv.put(`/api/transactions/api-keys/${k.id}`, { scope: 'lists' })).body.scope, 'lists');
  assert.equal((await srv.get('/api/external/summary', { user: null, headers: { 'X-API-Key': k.token } })).status, 403, 'takes effect at once');
});

it('ingest by id survives renames; unknown ids are refused', async () => {
  await srv.put(`/api/tags/cards/${c.b.id}`, { name: '乙卡（新名）' });
  const post = (body) => srv.call('POST', '/api/ingest/card-transactions', { ...as('full'), body });
  const r = await post({ cardId: c.b.id, paymentMethodId: pm.line.id, amount: 10, externalRef: 'id-1' });
  assert.equal(r.status, 201);
  assert.deepEqual([r.body.cardId, r.body.paymentMethodId, r.body.rawPaymentMethodName], [c.b.id, pm.line.id, 'LINE Pay']);
  assert.deepEqual([(await post({ cardId: 999999, amount: 10 })).status, (await post({ cardId: 999999, amount: 10 })).body.error], [422, 'CARD_NOT_FOUND']);
  assert.equal((await post({ cardId: c.b.id, paymentMethodId: 999999, amount: 10 })).body.error, 'PAYMENT_METHOD_NOT_FOUND');
  const u = await srv.call('PUT', '/api/ingest/card-transactions/id-1', { ...as('full'), body: { cardId: c.a.id, paymentMethodId: null } });
  assert.deepEqual([u.body.cardId, u.body.paymentMethodId], [c.a.id, null]);
  await srv.call('DELETE', '/api/ingest/card-transactions/id-1', as('full'));
  await srv.put(`/api/tags/cards/${c.b.id}`, { name: '乙卡' });
});

it('retiring a card: gone from lists, advice and perks, but its records stay', async () => {
  const old = await made('/api/tags/cards', { name: '舊卡', annualFee: 2000 });
  const ev = await made('/api/cashback', { title: '舊卡 20%', cashbackPercent: 20, cycleType: 'none', startDate: day(-10), endDate: day(2), cardIds: [old.id] });
  await made('/api/perks', { title: '舊卡貴賓室', cardIds: [old.id] });
  const t = await spend(old, 500, 1, '舊卡消費');
  const best = async () => (await srv.get('/api/cashback/recommend?amount=100')).body.options.some((o) => o.cardId === old.id);
  const ending = async () => (await srv.get('/api/dashboard/summary')).body.attention.some((x) => x.eventId === ev.id);
  const perk = async () => (await srv.get('/api/perks')).body.perks.some((p) => p.title === '舊卡貴賓室');
  const listed = async (q = '') => (await ext(`/lists${q}`)).body.cards.find((x) => x.id === old.id);
  assert.deepEqual([await best(), await ending(), await perk(), !!(await listed())], [true, true, true, true]);

  let r = await srv.put(`/api/tags/cards/${old.id}`, { archived: true });
  assert.ok(r.body.archivedAt);
  assert.deepEqual([await best(), await ending(), await perk(), !!(await listed())], [false, false, false, false]);
  assert.equal((await listed('?archived=1')).active, false);
  assert.equal((await srv.get('/api/tags/cards')).body.find((x) => x.id === old.id).transactionCount, 1, 'still managed in the app');
  assert.equal((await srv.get(`/api/transactions/${t.id}`)).status, 200);
  assert.ok(!(await srv.get('/api/tags/cards/review')).body.cards.some((x) => x.card.id === old.id));

  r = await srv.put(`/api/tags/cards/${old.id}`, { archived: false });
  assert.equal(r.body.archivedAt, null);
  assert.deepEqual([await best(), await perk()], [true, true]);
  await srv.del(`/api/tags/cards/${old.id}`);
  await srv.del(`/api/cashback/${ev.id}`);

  await srv.put(`/api/tags/payment-methods/${pm.jko.id}`, { archived: true });
  assert.ok(!(await ext('/payment-methods')).body.paymentMethods.some((x) => x.id === pm.jko.id));
  await srv.put(`/api/tags/payment-methods/${pm.jko.id}`, { archived: 'false' });
  assert.ok((await ext('/payment-methods')).body.paymentMethods.some((x) => x.id === pm.jko.id));
});

it('points campaign: ranked by value; receipts keep the point balance in step', async () => {
  const miles = await made('/api/points', { name: '哩程', currentBalance: 100, valuePerPoint: 0.3 });
  const body = { title: '哩程 5%', cashbackPercent: 5, rewardType: 'point', pointId: miles.id, cycleType: 'none', startDate: day(-400), cardIds: [c.a.id] };
  const ev = await made('/api/cashback', body);
  assert.equal(ev.pointId, miles.id);
  assert.equal(ev.point.name, '哩程');
  const cash = await made('/api/cashback', { title: '現金 2%', cashbackPercent: 2, cycleType: 'none', startDate: day(-400), cardIds: [c.b.id] });
  const rec = (await ext('/recommend?amount=1000', 'read')).body;
  assert.deepEqual(rec.options.map((o) => [o.cardId, o.totalReward, o.totalValue]), [[c.b.id, 20, 20], [c.a.id, 50, 15]]);
  assert.equal(rec.best.totalValue, 20);

  assert.equal((await srv.post('/api/cashback', { ...body, pointId: 999999 })).body.error, 'POINT_NOT_FOUND');
  assert.equal((await srv.post(`/api/cashback/${cash.id}/receipts`, { receivedAmount: 5, addToPoint: true })).body.error, 'POINT_NOT_LINKED');

  const balance = async () => (await srv.get(`/api/points/${miles.id}`)).body.currentBalance;
  const receipts = `/api/cashback/${ev.id}/receipts`;
  let r = await srv.post(receipts, { receivedAmount: 50, addToPoint: true });
  assert.deepEqual([r.status, r.body.addedToPoint, await balance()], [201, true, 150]);
  const id = r.body.id;
  r = await srv.put(`${receipts}/${id}`, { receivedAmount: 70 });
  assert.deepEqual([r.body.addedToPoint, await balance()], [true, 170], 'a correction carries over');
  await srv.put(`${receipts}/${id}`, { addToPoint: false });
  assert.equal(await balance(), 100);
  await srv.put(`${receipts}/${id}`, { addToPoint: true });
  assert.equal(await balance(), 170);

  // Deleting the entry on the points page unlinks the receipt instead of breaking it.
  const entry = (await RewardReceipt.findByPk(id)).pointHistoryId;
  await srv.del(`/api/points/${miles.id}/histories/${entry}`);
  assert.equal((await RewardReceipt.findByPk(id)).pointHistoryId, null);
  assert.equal((await srv.put(`${receipts}/${id}`, { note: 'x' })).body.addedToPoint, false);
  await srv.put(`${receipts}/${id}`, { addToPoint: true });
  await srv.del(`${receipts}/${id}`);
  assert.equal(await balance(), 100, 'deleting the receipt takes the points back');

  // Another kind of reward has no point; deleting the point unlinks the campaign.
  assert.equal((await srv.put(`/api/cashback/${ev.id}`, { rewardType: 'cash' })).body.pointId, null);
  await srv.put(`/api/cashback/${ev.id}`, { rewardType: 'point', pointId: miles.id });
  await srv.del(`/api/points/${miles.id}`);
  assert.equal((await CashbackEvent.findByPk(ev.id)).pointId, null);
  await srv.del(`/api/cashback/${ev.id}`);
  await srv.del(`/api/cashback/${cash.id}`);
});

it('card review: rewards + perks − fee, waiver progress, bills', async () => {
  const thisMonth = now.getMonth() + 1;
  const dom = now.getDate();
  // Fee year began this month; the statement closed 15 days ago and is due in 2.
  let r = await srv.put(`/api/tags/cards/${c.a.id}`, { statementDay: E.addDays(today, -15).getDate(), dueDay: E.addDays(today, 2).getDate(), annualFee: '3000', feeMonth: thisMonth, feeWaiveAmount: 1000, feeWaiveCount: '' });
  assert.deepEqual([r.body.annualFee, r.body.feeWaiveAmount, r.body.feeWaiveCount, r.body.feeMonth], [3000, 1000, null, thisMonth]);
  for (const bad of [{ statementDay: 32 }, { feeMonth: 0 }, { annualFee: -1 }]) assert.equal((await srv.put(`/api/tags/cards/${c.a.id}`, bad)).status, 400, JSON.stringify(bad));

  const ev = await made('/api/cashback', { title: '甲 10%', cashbackPercent: 10, cycleType: 'none', startDate: day(-400), cardIds: [c.a.id] });
  const perk = await made('/api/perks', { title: '接送', cardIds: [c.a.id, c.b.id], valuePerUse: 800 });
  assert.equal(perk.valuePerUse, 800);
  await made(`/api/perks/${perk.id}/claims`, { status: 'used' });
  const old = await spend(c.a, 500, dom + 20, '上個年費年度');
  const recent = await spend(c.a, 400, 0, '本年度');

  const review = (await srv.get('/api/tags/cards/review')).body;
  assert.deepEqual(review.cards.map((x) => x.card.name).sort(), ['甲卡', '乙卡'].sort(), 'bank accounts are left out');
  const a = review.cards.find((x) => x.card.id === c.a.id);
  assert.deepEqual([a.spend, a.transactionCount, a.rewards, a.rewardRate, a.perkValue], [900, 2, 90, 10, 400]);
  assert.deepEqual([a.fee.state, a.fee.spent, a.fee.remainingAmount, a.net], ['pending', 400, 600, 90 + 400 - 3000]);
  assert.deepEqual(a.topEvents, [{ title: '甲 10%', value: 90 }]);
  assert.equal(a.advice, 'not_worth');
  assert.equal(a.billing.daysToDue, 2);
  const b = review.cards.find((x) => x.card.id === c.b.id);
  assert.deepEqual([b.fee, b.advice, b.perkValue], [null, 'unused', 400]);
  assert.equal(review.totals.net, Math.round((a.net + b.net) * 100) / 100);
  assert.equal((await ext('/card-review', 'read')).body.cards.length, 2);

  // Reaching the waiver clears the fee.
  const more = await spend(c.a, 600, 0);
  const a2 = (await srv.get('/api/tags/cards/review')).body.cards.find((x) => x.card.id === c.a.id);
  assert.deepEqual([a2.fee.state, a2.fee.payable, a2.net, a2.advice], ['met', 0, 150 + 400, 'good']);

  // Home page: bill due soon; fee year about to end without the waiver.
  await srv.put(`/api/tags/cards/${c.a.id}`, { feeMonth: E.addDays(today, 45).getMonth() + 1, feeWaiveAmount: 5000 });
  const billed = await spend(c.a, 10, 20);
  const att = (await srv.get('/api/dashboard/summary')).body.attention;
  const due = att.find((x) => x.type === 'card_due');
  assert.deepEqual([due.cardId, due.daysLeft, due.dueDate], [c.a.id, 2, day(2)]);
  assert.ok(due.amount >= 10, 'only bills with something on them are worth a reminder');
  const fee = att.find((x) => x.type === 'fee_waiver');
  assert.ok(fee && fee.cardId === c.a.id && fee.daysLeft <= 60 && fee.remainingAmount > 0);

  for (const t of [old, recent, more, billed]) await srv.del(`/api/transactions/${t.id}`);
  await srv.del(`/api/cashback/${ev.id}`);
  await srv.del(`/api/perks/${perk.id}`);
  await srv.put(`/api/tags/cards/${c.a.id}`, { statementDay: null, dueDay: null, annualFee: null, feeMonth: null, feeWaiveAmount: null });
});

it('usual shops and what another card would have paid', async () => {
  const a = await made('/api/cashback', { title: '甲 全聯 10%', cashbackPercent: 10, maxReward: 100, rewardRounding: 'floor', cycleType: 'none', startDate: day(-60), cardIds: [c.a.id], requireMerchantMatch: true, merchantKeywords: '全聯', requiresRegistration: true });
  const b = await made('/api/cashback', { title: '乙 1%', cashbackPercent: 1, cycleType: 'none', startDate: day(-60), cardIds: [c.b.id] });
  const line = await made('/api/cashback', { title: '乙 LINE Pay 20%', cashbackPercent: 20, maxReward: 50, cycleType: 'none', startDate: day(-60), cardIds: [c.b.id], paymentMethodIds: [pm.line.id] });
  const txns = [await spend(c.b, 800, 0, '全聯 信義店'), await spend(c.b, 800, 0, '全聯福利中心'), await spend(c.b, 300, 0, '路邊攤')];

  const sheet = (await srv.get('/api/cashback/cheatsheet')).body;
  assert.equal(sheet.merchants.length, 1, 'shops visited once are left out');
  const shop = sheet.merchants[0];
  assert.deepEqual([shop.merchant, shop.count, shop.typicalAmount, shop.usual.card.name, shop.usual.value], ['全聯', 2, 800, '乙卡', 8]);
  assert.deepEqual([shop.best.card.name, shop.best.value, shop.best.needsRegistration, shop.alreadyBest], ['甲卡', 80, true, false]);
  assert.deepEqual([(await ext('/cheatsheet')).body.merchants[0].best.card], ['甲卡']);

  const month = E.formatDateOnly(now).slice(0, 7);
  const m = (await srv.get(`/api/cashback/missed?month=${month}`)).body;
  // 甲's 100 cap covers 1000 of the 1600: 80 + 20, never 80 twice.
  assert.deepEqual([m.transactionCount, m.earned, m.possible, m.missed], [3, 19, 103, 84]);
  assert.deepEqual(m.items.map((x) => [x.better.card.name, x.used.value, x.better.value, x.missed]), [['甲卡', 8, 80, 72], ['甲卡', 8, 20, 12]]);
  const any = (await srv.get(`/api/cashback/missed?month=${month}&switch=any`)).body;
  assert.ok(any.missed > m.missed && any.items.some((x) => x.better.paymentMethod && x.better.paymentMethod.name === 'LINE Pay'));
  assert.equal((await srv.get('/api/cashback/missed?month=2026-13')).body.error, 'INVALID_MONTH');

  const split = (await srv.get(`/api/cashback/recommend?amount=5000&merchant=${encodeURIComponent('全聯')}`)).body.split;
  assert.deepEqual(split.parts[0].titles.length > 0 && split.parts.reduce((n, p) => n + p.amount, 0), 5000);
  assert.ok(split.gain >= 10 && split.totalValue > split.singleValue);

  for (const t of txns) await srv.del(`/api/transactions/${t.id}`);
  for (const e of [a, b, line]) await srv.del(`/api/cashback/${e.id}`);
});

it('a year of purchases is reviewed without trouble', async () => {
  const evs = [];
  for (let i = 0; i < 12; i++) evs.push(await made('/api/cashback', { title: `活動 ${i}`, cashbackPercent: 1 + (i % 5), maxReward: 200, cycleType: 'monthly', cycleAnchorDay: 1, startDate: day(-400), cardIds: [i % 2 ? c.a.id : c.b.id], paymentMethodIds: i % 3 ? [] : [pm.line.id], matchUnspecifiedPayment: true }));
  const { userId } = await CardTransaction.findOne() || { userId: evs[0].userId };
  await CardTransaction.bulkCreate(Array.from({ length: 900 }, (_, i) => ({ userId, cardId: i % 2 ? c.a.id : c.b.id, paymentMethodId: i % 4 ? null : pm.line.id, amount: 50 + (i * 37) % 1500, note: `店家${i % 20} 分店`, transactionAt: ago(i % 360), source: 'manual' })));
  for (const path of ['/api/tags/cards/review', '/api/cashback/cheatsheet', `/api/cashback/missed?month=${day(-31).slice(0, 7)}&switch=any`, '/api/export/transactions.csv']) {
    const started = Date.now();
    const r = await srv.get(path);
    assert.equal(r.status, 200, path);
    const took = Date.now() - started;
    if (process.env.TIMINGS) console.log(path, took);
    assert.ok(took < 5000, `${path} took ${took} ms`);
  }
  await CardTransaction.destroy({ where: { userId } });
  for (const e of evs) await srv.del(`/api/cashback/${e.id}`);
});

it('perk thresholds follow the statement month once the closing day is known', async () => {
  const p = await made('/api/perks', { title: '門檻權益', cardIds: [c.a.id], spendRule: [{ months: 1, amount: 1000 }] });
  const closeTomorrow = E.addDays(today, 1);
  const get = async () => (await srv.get('/api/perks')).body.perks.find((x) => x.id === p.id).spend;
  const t = await spend(c.a, 1000, 0);
  assert.equal((await get()).basis, 'calendar');
  await srv.put(`/api/tags/cards/${c.a.id}`, { statementDay: closeTomorrow.getDate() });
  const s = await get();
  assert.equal(s.basis, 'statement');
  // The bill closing tomorrow decides the month after the one it closes in.
  if (closeTomorrow.getMonth() === today.getMonth()) assert.deepEqual([s.nextMet, s.nextClosed], [true, false]);
  await srv.del(`/api/transactions/${t.id}`);
  await srv.del(`/api/perks/${p.id}`);
  await srv.put(`/api/tags/cards/${c.a.id}`, { statementDay: null });
});

// ─── MCP ───
const rpc = (method, params, k = 'full', headers = {}) => srv.call('POST', '/mcp', { ...as(k, { Accept: 'application/json, text/event-stream', ...headers }), body: { jsonrpc: '2.0', id: 1, method, params } });
const tool = async (name, args = {}, k = 'full') => {
  const { body } = await rpc('tools/call', { name, arguments: args }, k);
  assert.ok(body.result, `${name}: ${JSON.stringify(body)}`);
  return { isError: body.result.isError, data: JSON.parse(body.result.content[0].text) };
};

it('MCP: handshake, protocol errors, tools per scope', async () => {
  let r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.deepEqual([r.status, r.body.result.protocolVersion, r.body.result.capabilities], [200, '2025-06-18', { tools: {} }]);
  assert.match(r.headers.get('content-type'), /application\/json/);
  r = await rpc('initialize', { protocolVersion: '1999-01-01' });
  assert.equal(r.body.result.protocolVersion, '2025-11-25', 'answers an unknown version with the newest one it speaks');
  r = await srv.call('POST', '/mcp', { ...as('read'), body: { jsonrpc: '2.0', method: 'notifications/initialized' } });
  assert.deepEqual([r.status, r.text], [202, '']);
  assert.deepEqual((await rpc('ping')).body.result, {});
  assert.equal((await rpc('nope')).body.error.code, -32601);
  assert.equal((await srv.call('POST', '/mcp', { ...as('read'), body: [] })).body.error.code, -32600);
  assert.equal((await rpc('ping', {}, 'full', { 'MCP-Protocol-Version': '1999-01-01' })).status, 400);
  assert.equal((await rpc('ping', {}, 'full', { 'MCP-Protocol-Version': '2025-06-18' })).status, 200);
  assert.equal((await srv.call('GET', '/mcp', as('full'))).status, 405);
  assert.equal((await srv.call('POST', '/mcp', { user: null, body: { jsonrpc: '2.0', id: 1, method: 'ping' } })).status, 401);
  assert.equal((await srv.call('POST', '/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'ping' } })).status, 401, 'a browser session is not enough');

  const list = async (k) => (await rpc('tools/list', {}, k)).body.result.tools;
  assert.deepEqual((await list('lists')).map((t) => t.name), ['list_cards_and_payments']);
  assert.ok((await list('read')).every((t) => t.annotations.readOnlyHint));
  const all = await list('full');
  assert.equal(all.length, TOOLS.length);
  for (const t of all) {
    assert.ok(t.description && t.title && t.inputSchema.type === 'object', t.name);
    assert.ok(/^[a-z_]{1,64}$/.test(t.name), t.name);
    for (const k of t.inputSchema.required) assert.ok(t.inputSchema.properties[k], `${t.name}.${k}`);
  }
  assert.equal((await rpc('tools/call', { name: 'add_transaction', arguments: {} }, 'read')).body.error.code, -32602, 'a tool outside the scope does not exist');
});

it('MCP: every reading tool answers; the writing ones change the data', async () => {
  const ev = await made('/api/cashback', { title: '甲 LINE Pay 6%', cashbackPercent: 6, cycleType: 'none', startDate: day(-5), cardIds: [c.a.id], paymentMethodIds: [pm.line.id] });
  const lists = await tool('list_cards_and_payments', {}, 'lists');
  assert.ok(lists.data.cards.some((x) => x.name === '甲卡' && x.lastFour === '4444'));
  for (const [name, args] of [['recommend_card', { amount: 1000, merchant: '全聯' }], ['best_cards_for_usual_shops'], ['get_overview'], ['list_perks'], ['list_campaigns', { status: 'all' }], ['list_transactions', { pageSize: 5 }], ['review_cards'], ['list_points']]) {
    assert.equal((await tool(name, args, 'read')).isError, false, name);
  }
  assert.equal((await tool('recommend_card', { amount: 1000 }, 'read')).data.best.cardName, '甲卡');
  assert.equal((await tool('recommend_card', { amount: 1000, paymentMethod: 'linepay' }, 'read')).data.options[0].paymentMethod.name, 'LINE Pay');
  assert.ok(!(await tool('recommend_card', { amount: 1000, paymentMethod: 'none' }, 'read')).data.best);
  const unknown = await tool('recommend_card', { amount: 1000, paymentMethod: '不存在' }, 'read');
  assert.deepEqual([unknown.isError, unknown.data.error], [true, 'PAYMENT_METHOD_NOT_FOUND']);
  assert.ok(unknown.data.knownPaymentMethods.includes('LINE Pay'), 'says what it does know');
  assert.equal((await tool('recommend_card', {})).data.error, 'MISSING_ARGUMENT');

  const t = await tool('add_transaction', { card: 'card a', paymentMethod: 'LINE Pay', amount: 500, merchant: '全聯', externalRef: 'mcp-1' });
  assert.deepEqual([t.isError, t.data.reward.amount], [false, 30]);
  await tool('add_transaction', { card: 'card a', paymentMethod: 'LINE Pay', amount: 500, externalRef: 'mcp-1' });
  assert.equal(await CardTransaction.count({ where: { externalRef: 'mcp-1' } }), 1);

  const saved = await tool('save_perks', { perks: [{ externalRef: 'mcp:p', title: '測試權益', category: 'dining', cards: ['甲卡'], limits: [{ count: 2, per: 'year' }], valuePerUse: 200 }] });
  assert.equal(saved.data.created, 1);
  const claim = await tool('record_perk_result', { externalRef: 'mcp:p', status: 'used' });
  assert.equal(claim.data.usage[0].remaining, 1);

  const pt = await made('/api/points', { name: 'P 點', currentBalance: 10 });
  await tool('update_points', { point: 'p點', change: 'earn', amount: 5 });
  assert.equal((await srv.get(`/api/points/${pt.id}`)).body.currentBalance, 15);
  assert.deepEqual((await tool('update_points', { point: '沒有', change: 'earn', amount: 5 })).data.knownPoints, ['P 點']);
  await srv.del(`/api/cashback/${ev.id}`);
});

it('export: spreadsheet-safe CSV and a backup without secrets', async () => {
  await spend(c.a, 1234.5, 0, '=HYPERLINK("http://x")');
  await spend(c.b, 99, 0, '逗號, "引號"');
  const r = await srv.call('GET', '/api/export/transactions.csv', { raw: true });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/csv/);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="mycashback-transactions-\d{4}-\d\d-\d\d\.csv"/);
  const bytes = Buffer.from(await (await fetch(`${srv.base}/api/export/transactions.csv`, { headers: { 'x-test-user': 'u1' } })).arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'Excel needs the BOM');
  assert.match(r.text, /,1234\.5,"'=HYPERLINK\(""http:\/\/x""\)",/);
  assert.match(r.text, /"逗號, ""引號"""/);
  const filtered = await srv.call('GET', `/api/export/transactions.csv?cardId=${c.b.id}`, { raw: true });
  assert.equal(filtered.text.trim().split('\r\n').length, 2);

  const b = await srv.get('/api/export/backup.json');
  assert.equal(b.body.format, 1);
  assert.ok(b.body.cards.length >= 3 && b.body.transactions.length >= 2 && b.body.perks.some((p) => p.claims.length));
  assert.ok(!/"pan"|keyHash|calendarToken|mcb_/.test(b.text));
  assert.equal((await srv.get('/api/export/backup.json', { user: 'someone-else' })).body.cards.length, 0);
});
