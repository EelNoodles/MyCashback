'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../support/harness');
const E = require('../../services/rewardEngine');
const { CardPerk, FcmToken } = H.models;

let srv;
let dbOk = false;
const c = {};
// The built-in catalogue covers 2027; its contents are checked by the unit tests.
const CATALOGUE_OPEN = new Date() < new Date(2028, 0, 1);
const p2 = (n) => String(n).padStart(2, '0');
const localStamp = (d) => `${E.formatDateOnly(d)}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
/** A whole minute `n` minutes from now. */
const minutesFromNow = (n) => { const d = new Date(Date.now() + n * 60000); d.setSeconds(0, 0); return d; };

test.before(async () => {
  dbOk = await H.dbAvailable();
  if (!dbOk) return;
  srv = await H.start();
  c.visa = (await srv.post('/api/tags/cards', { name: 'LINE Pay VISA 無限卡' })).body;
  c.jcb = (await srv.post('/api/tags/cards', { name: 'LINE Pay JCB 極緻卡', network: 'jcb', tier: 'eternity' })).body;
});
test.after(async () => {
  if (srv) await srv.stop();
  await H.sequelize.close().catch(() => {});
});
const it = (name, fn) => test(name, async (t) => (dbOk ? fn(t) : t.skip('database not available')));

it('card level: saved per network, suggested from the name, cleared with the network', async () => {
  assert.equal(c.visa.tier, null);
  assert.equal(c.jcb.tierLabel, 'JCB 極緻卡');
  let list = (await srv.get('/api/tags/cards')).body;
  const visa = list.find((x) => x.id === c.visa.id);
  assert.deepEqual(visa.tierSuggestion, { network: 'visa', tier: 'infinite', label: 'VISA 無限卡' });
  assert.equal(list.find((x) => x.id === c.jcb.id).tierSuggestion, null);

  let r = await srv.put(`/api/tags/cards/${c.visa.id}`, { network: 'visa', tier: 'eternity' });
  assert.equal(r.body.tier, null, 'a level of another network is not accepted');
  r = await srv.put(`/api/tags/cards/${c.visa.id}`, { network: 'visa', tier: 'infinite' });
  assert.equal(r.body.tierLabel, 'VISA 無限卡');
  r = await srv.put(`/api/tags/cards/${c.visa.id}`, { note: 'x' });
  assert.equal(r.body.tier, 'infinite', 'untouched when not sent');
  r = await srv.put(`/api/tags/cards/${c.visa.id}`, { network: 'mastercard' });
  assert.equal(r.body.tier, null);
  await srv.put(`/api/tags/cards/${c.visa.id}`, { network: 'visa', tier: 'infinite' });
  list = (await srv.get('/api/tags/cards')).body;
  if (CATALOGUE_OPEN) assert.ok(list.find((x) => x.id === c.visa.id).perkOfferCount > 0);
  r = await srv.get(`/api/tags/cards/tier-suggestion?name=${encodeURIComponent('渣打 世界卡')}`);
  assert.equal(r.body.suggestion.label, 'Mastercard 世界卡');
});

it('catalogue: offers match the cards; adding twice changes nothing', async (t) => {
  if (!CATALOGUE_OPEN) return t.skip('the 2027 catalogue has ended');
  const { packs, tierSuggestions } = (await srv.get('/api/perks/catalog')).body;
  assert.deepEqual(tierSuggestions, []);
  assert.deepEqual(packs.map((p) => p.key).sort(), ['ctbc-linepay-2027', `jcb-eternity-2027@${c.jcb.id}`, `visa-infinite-2027@${c.visa.id}`].sort());
  const refs = packs.flatMap((p) => p.items.map((i) => i.externalRef));
  assert.equal((await srv.post('/api/perks/catalog', { refs })).body.added, refs.length);
  assert.equal((await srv.post('/api/perks/catalog', { refs })).body.added, 0);
  assert.equal((await srv.post('/api/perks/catalog', { refs: [] })).body.error, 'REFS_REQUIRED');
  const { perks } = (await srv.get('/api/perks')).body;
  assert.equal(perks.length, refs.length);
  const shared = perks.find((p) => p.externalRef === 'ctbc-linepay-2027:lounge');
  assert.deepEqual(shared.cards.map((x) => x.id).sort(), [c.visa.id, c.jcb.id].sort());
  assert.equal((await srv.get('/api/perks', { user: 'u2' })).body.perks.length, 0, 'other users see nothing');
  assert.equal((await srv.get(`/api/perks/${shared.id}`, { user: 'u2' })).status, 404);
  await CardPerk.destroy({ where: {} });
});

it('an opening: listed, recorded once, and its use counted', async () => {
  const past = minutesFromNow(-30);
  const next = minutesFromNow(20);
  const body = {
    title: '星巴克半價', category: 'dining', cardIds: [c.jcb.id], openRule: { dates: [localStamp(past), localStamp(next)] },
    limits: [{ count: 2, per: 'total' }], useByRule: 'month_end', keywords: '星巴克'
  };
  let r = await srv.post('/api/perks', body);
  assert.equal(r.status, 201, r.text);
  const { id } = r.body;
  assert.equal(new Date(r.body.nextOpenAt).getTime(), next.getTime());

  let o = (await srv.get('/api/perks')).body;
  assert.deepEqual(o.openings.map((g) => g.openAt), [next.toISOString()]);
  assert.deepEqual(o.awaitingResult.map((g) => g.openAt), [past.toISOString()]);

  assert.equal((await srv.post(`/api/perks/${id}/claims`, { status: 'claimed', openAt: next.toISOString() })).body.error, 'NOT_OPEN_YET');
  assert.equal((await srv.post(`/api/perks/${id}/claims`, { status: 'claimed', openAt: minutesFromNow(-31).toISOString() })).body.error, 'INVALID_OPEN_AT');
  r = await srv.post(`/api/perks/${id}/claims`, { status: 'missed', openAt: past.toISOString() });
  assert.equal(r.body.usage[0].remaining, 2);
  r = await srv.post(`/api/perks/${id}/claims`, { status: 'claimed', openAt: past.toISOString() });
  assert.equal(r.body.claims.length, 1, 'the same opening keeps one result');
  assert.equal(r.body.usage[0].remaining, 1);
  const monthEnd = new Date(past.getFullYear(), past.getMonth() + 1, 0);
  assert.equal(r.body.claims[0].useBy, E.formatDateOnly(monthEnd), 'use-by filled from the rule');
  // Moved ahead so the rest holds in the first minutes of a month too.
  await srv.put(`/api/perks/${id}/claims/${r.body.claims[0].id}`, { useBy: E.formatDateOnly(new Date(Date.now() + 5 * 86400000)) });

  o = (await srv.get('/api/perks')).body;
  assert.equal(o.awaitingResult.length, 0);
  assert.equal(o.pending.length, 1);
  const rec = (await srv.get(`/api/cashback/recommend?amount=100&merchant=${encodeURIComponent('星巴克 信義')}`)).body;
  assert.equal(rec.perks[0].id, id);
  assert.equal(rec.perks[0].ready, 1);
  assert.deepEqual((await srv.get('/api/cashback/recommend?amount=100&merchant=7-11')).body.perks, []);

  r = await srv.put(`/api/perks/${id}/claims/${o.pending[0].id}`, { status: 'used' });
  assert.ok(r.body.claims[0].usedAt);
  // Skipping a future opening takes it off the list without using anything up.
  r = await srv.post(`/api/perks/${id}/claims`, { status: 'skipped', openAt: next.toISOString() });
  assert.equal(r.body.usage[0].remaining, 1);
  assert.equal(r.body.nextOpenAt, null);
  const skipped = r.body.claims.find((x) => x.status === 'skipped');
  r = await srv.del(`/api/perks/${id}/claims/${skipped.id}`);
  assert.equal(new Date(r.body.nextOpenAt).getTime(), next.getTime());
  // Once used up, later openings are no longer offered.
  r = await srv.post(`/api/perks/${id}/claims`, { status: 'used' });
  assert.equal(r.body.exhausted, true);
  assert.equal(r.body.nextOpenAt, null);
  assert.equal((await srv.del(`/api/perks/${id}`)).status, 200);
});

it('validation, partial updates and card ownership', async () => {
  assert.equal((await srv.post('/api/perks', {})).body.error, 'TITLE_REQUIRED');
  assert.equal((await srv.post('/api/perks', { title: 'x', cardIds: [99999] })).body.error, 'INVALID_CARD');
  assert.equal((await srv.post('/api/perks', { title: 'x', startDate: '2027-02-01', endDate: '2027-01-01' })).body.error, 'INVALID_PERIOD');
  assert.equal((await srv.post('/api/perks', { title: 'x', bookUrl: 'javascript:alert(1)' })).status, 400);
  assert.equal((await srv.post('/api/perks', { title: 'x', category: 'nope' })).body.error, 'INVALID_CATEGORY');
  const { id } = (await srv.post('/api/perks', { title: 'x', cardIds: [c.visa.id], limits: [{ count: 3, per: 'year' }] })).body;
  const r = await srv.put(`/api/perks/${id}`, { remindMinutes: 30 });
  assert.equal(r.body.remindMinutes, 30);
  assert.deepEqual(r.body.limits, [{ count: 3, per: 'year' }]);
  assert.equal(r.body.cards.length, 1);
  assert.equal((await srv.put(`/api/perks/${id}`, { title: 'y' }, { user: 'u2' })).status, 404);
  await srv.del(`/api/perks/${id}`);
});

it('spend threshold adds up the linked cards by month', async () => {
  const now = new Date();
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 15, 12).toISOString();
  for (const [cardId, amount, when] of [[c.visa.id, 12000, lastMonth], [c.jcb.id, 9000, lastMonth], [c.visa.id, 5000, now.toISOString()]]) {
    await srv.post('/api/transactions', { cardId, amount, transactionAt: when });
  }
  const r = await srv.post('/api/perks', { title: '貴賓室', cardIds: [c.visa.id, c.jcb.id], spendRule: [{ months: 1, amount: 20000 }] });
  assert.equal(r.body.spend.met, true);
  assert.equal(r.body.spend.options[0].spent, 21000);
  assert.equal(r.body.spend.nextRemaining, 15000);
  await srv.del(`/api/perks/${r.body.id}`);
});

it('API key: import by externalRef, report a result, read it back', async () => {
  const { token, key } = (await srv.post('/api/transactions/api-keys', { name: 'claude' })).body;
  const o = { user: null, headers: { Authorization: `Bearer ${token || key}` } };
  const past = minutesFromNow(-60);
  let r = await srv.post('/api/ingest/perks', { perks: [
    { externalRef: 'a', title: '極緻名席', cards: ['line pay jcb 極緻卡'], openRule: { dates: [localStamp(past)] }, limits: [{ count: 1, per: 'total' }] },
    { externalRef: 'b', title: 'x', cards: ['沒有這張'] },
    { title: 'no ref' }
  ] }, o);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([r.body.created, r.body.updated, r.body.errors], [1, 0, 2]);
  assert.equal(r.body.results[1].error, 'CARD_NOT_FOUND');
  assert.ok(r.body.results[1].knownCards.length);
  r = await srv.post('/api/ingest/perks', { perks: [{ externalRef: 'a', quota: '30 組/月' }] }, o);
  assert.equal(r.body.updated, 1);
  r = await srv.post('/api/ingest/perk-claims', { externalRef: 'a', status: 'claimed', openAt: past.toISOString() }, o);
  assert.equal(r.status, 201, r.text);
  r = (await srv.get('/api/external/perks', o)).body;
  assert.equal(r.perks[0].title, '極緻名席', 'fields that were not sent stay');
  assert.equal(r.perks[0].quota, '30 組/月');
  assert.deepEqual(r.perks[0].cards, ['LINE Pay JCB 極緻卡']);
  assert.equal(r.pending.length, 1);
  assert.equal((await srv.get('/api/external/perks', { user: null })).status, 401);
  const text = (await srv.get('/api/perks/brief')).body.text;
  assert.match(text, /\[a\] 極緻名席：總共剩 0\/1 次/);
  assert.match(text, /VISA 無限卡/);
});

it('calendar feed: private address, valid lines, replaceable', async () => {
  const at = minutesFromNow(180);
  await srv.post('/api/perks', { title: '貴賓室, 測試; 很長的名稱'.repeat(4), cardIds: [c.jcb.id], openRule: { dates: [localStamp(at)] } });
  assert.equal((await srv.get('/api/perks/calendar')).body.url, null);
  const { url } = (await srv.post('/api/perks/calendar', {})).body;
  const path = new URL(url).pathname;
  const r = await srv.get(path, { user: null, raw: true });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/calendar/);
  assert.ok(r.text.startsWith('BEGIN:VCALENDAR\r\n') && r.text.endsWith('END:VCALENDAR\r\n'));
  for (const line of r.text.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  const flat = r.text.replace(/\r\n /g, '');
  assert.ok(flat.includes(`DTSTART:${at.toISOString().replace(/[-:]|\.\d{3}/g, '')}`));
  assert.ok(flat.includes('貴賓室\\, 測試\\; 很長的名稱'));
  const again = (await srv.post('/api/perks/calendar', {})).body.url;
  assert.notEqual(again, url);
  assert.equal((await srv.get(path, { user: null })).status, 404, 'the old address stops working');
  await srv.del('/api/perks/calendar');
  assert.equal((await srv.get(new URL(again).pathname, { user: null })).status, 404);
  await CardPerk.destroy({ where: {} });
});

it('reminders go out once, ahead of the opening, and skip what is already settled', async () => {
  const cron = require('../../services/notificationCron');
  const admin = require('../../config/firebase').getAdmin();
  const user = await H.models.User.findOne({ where: { firebaseUid: 'u1' } });
  await FcmToken.create({ userId: user.id, token: 'device-1' });
  const openAt = minutesFromNow(60);
  const mk = async (title, extra = {}) => (await srv.post('/api/perks', { title, cardIds: [c.jcb.id], openRule: { dates: [localStamp(openAt)] }, ...extra })).body;
  await mk('貴賓室', { quota: '300 次/月' });
  await mk('星宇');
  await mk('提早', { remindMinutes: 30 });
  await mk('不提醒', { remind: false });
  const skipped = await mk('這次不搶');
  await srv.post(`/api/perks/${skipped.id}/claims`, { status: 'skipped', openAt: openAt.toISOString() });
  const due = async (minutesBefore) => (await cron.duePerkReminders(user.id, new Date(openAt.getTime() - minutesBefore * 60000))).flatMap((g) => g.perks.map((p) => p.title));
  assert.deepEqual(await due(31), []);
  assert.deepEqual(await due(30), ['提早']);
  assert.deepEqual(await due(10), ['貴賓室', '星宇', '提早']);

  // Same path as production, with only the network call replaced.
  const sent = [];
  const apps = Object.getOwnPropertyDescriptor(admin, 'apps');
  const messaging = Object.getOwnPropertyDescriptor(admin, 'messaging');
  Object.defineProperty(admin, 'apps', { value: [{}], configurable: true });
  Object.defineProperty(admin, 'messaging', { value: () => ({ sendEachForMulticast: async (m) => { sent.push(m); return { successCount: 1, responses: [{ success: true }] }; } }), configurable: true });
  try {
    const at = (min) => new Date(openAt.getTime() - min * 60000);
    await cron.runPerkReminders(at(30));
    await cron.runPerkReminders(at(29));
    await cron.runPerkReminders(at(10));
    await cron.runPerkReminders(at(9));
    await cron.runPerkReminders(new Date(openAt.getTime() + 60000));
  } finally {
    if (apps) Object.defineProperty(admin, 'apps', apps); else delete admin.apps;
    if (messaging) Object.defineProperty(admin, 'messaging', messaging); else delete admin.messaging;
  }
  assert.equal(sent.length, 2, 'one push per lead time');
  assert.match(sent[0].notification.body, /提早/);
  assert.match(sent[1].notification.title, /10 分鐘後開搶 2 項/);
  assert.match(sent[1].notification.body, /貴賓室（300 次\/月）/);
  assert.match(sent[1].data.url, /\/perks$/);
  await FcmToken.destroy({ where: {} });
});

it('dashboard and digest announce tomorrow once and warn about use-by dates', async () => {
  const { buildSummary } = require('../../controllers/dashboardController');
  const { lineFor } = require('../../services/notificationCron');
  await CardPerk.destroy({ where: {} });
  const user = await H.models.User.findOne({ where: { firebaseUid: 'u1' } });
  const noon = new Date(2027, 0, 3, 12);
  const mk = async (title, time, extra = {}) => (await srv.post('/api/perks', { title, cardIds: [c.jcb.id], openRule: { dates: [`2027-01-04T${time}`] }, ...extra })).body;
  await mk('虎航', '10:00');
  const star = await mk('星巴克', '10:30');
  await mk('今天的', '10:30', { openRule: { dates: ['2027-01-03T15:00'] } });
  await H.models.PerkClaim.create({ perkId: star.id, userId: user.id, status: 'claimed', claimedAt: new Date(2027, 0, 2), useBy: '2027-01-05' });
  const { attention, perks } = await buildSummary(user.id, noon);
  const mine = attention.filter((a) => a.type.startsWith('perk_'));
  assert.deepEqual(mine.map((a) => [a.type, a.daysLeft, a.count]), [['perk_opening', 0, 1], ['perk_opening', 1, 2], ['perk_unused', 2, undefined]]);
  assert.equal(perks.nextOpening.titles[0], '今天的');
  assert.equal(perks.pending, 1);
  assert.deepEqual(mine.map(lineFor), [null, '🎯 明天 10:00 起開搶：虎航等 2 項權益', '🎟️ 星巴克 2 天內要用完']);
});

it('deleting a card removes its own perks but keeps shared ones', async () => {
  await CardPerk.destroy({ where: {} });
  await srv.post('/api/perks', { title: '只有 JCB', cardIds: [c.jcb.id] });
  await srv.post('/api/perks', { title: '共用', cardIds: [c.jcb.id, c.visa.id] });
  await srv.del(`/api/tags/cards/${c.jcb.id}`);
  const { perks } = (await srv.get('/api/perks')).body;
  assert.deepEqual(perks.map((p) => [p.title, p.cards.length]), [['共用', 1]]);
});
