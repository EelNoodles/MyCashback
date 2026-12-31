'use strict';

process.env.TZ = 'Asia/Taipei';

const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../../services/perkSchedule');
const { suggestTier, tierLabel, normalizeTier, TIERS } = require('../../services/cardTiers');
const { PACKS, packsFor } = require('../../services/perkCatalog');

const at = (s) => new Date(s.length === 10 ? `${s}T00:00:00` : s);
const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const openings = (perk, from, to) => S.openingsBetween(perk, at(from), at(to)).map(local);

test('card levels are guessed from the name only when one network fits', () => {
  const label = (name, network) => { const r = suggestTier({ name, network }); return r && r.label; };
  assert.equal(label('LINE Pay VISA 無限卡'), 'VISA 無限卡');
  assert.equal(label('LINE Pay JCB 極緻卡'), 'JCB 極緻卡');
  assert.equal(label('JCB 極致卡'), 'JCB 極緻卡', 'the common misspelling works too');
  assert.equal(label('渣打 LINE Bank MasterCard 世界卡'), 'Mastercard 世界卡');
  assert.equal(label('世界之極'), 'Mastercard 世界之極卡');
  assert.equal(label('某銀行白金卡', 'jcb'), 'JCB 白金卡', '白金卡 is not mistaken for 金卡');
  assert.equal(label('某銀行白金卡'), null, 'several networks have a 白金卡');
  assert.equal(label('國泰 CUBE', 'visa'), null);
  assert.equal(normalizeTier('visa', 'eternity'), null);
  assert.equal(tierLabel('visa', 'infinite'), 'VISA 無限卡');
  for (const list of Object.values(TIERS)) assert.equal(new Set(list.map((t) => t.key)).size, list.length);
});

test('openings: monthly days, shifted dates, start and end limits', () => {
  const perk = { openRule: { days: [1, 11, 21], time: '10:30', from: '2027-01-11', dates: ['2027-01-04T10:30'] }, startDate: '2027-01-01', endDate: '2027-02-11' };
  assert.deepEqual(openings(perk, '2026-12-31', '2027-03-01'), [
    '2027-01-04 10:30', '2027-01-11 10:30', '2027-01-21 10:30', '2027-02-01 10:30', '2027-02-11 10:30'
  ]);
  // The window is half open: an opening counts at its own minute, not at the end.
  assert.deepEqual(openings(perk, '2027-01-11T10:30:00', '2027-01-21T10:30:00'), ['2027-01-11 10:30']);
  assert.deepEqual(openings({ openRule: { days: [31], time: '00:00' } }, '2027-02-01', '2027-04-01'), ['2027-03-31 00:00'], 'months without the day are skipped');
});

test('openings: weekly rule, until, and midnight on New Year', () => {
  assert.deepEqual(openings({ openRule: { weekday: 1, time: '10:00', from: '2027-01-04', until: '2027-01-18' } }, '2026-12-01', '2027-02-01'),
    ['2027-01-04 10:00', '2027-01-11 10:00', '2027-01-18 10:00']);
  assert.deepEqual(openings({ openRule: { weekday: 7, time: '09:00' } }, '2027-01-01', '2027-01-09'), ['2027-01-03 09:00']);
  assert.deepEqual(openings({ openRule: { days: [1], time: '00:00' }, startDate: '2027-01-01' }, '2026-12-31T23:50:00', '2027-01-01T00:01:00'), ['2027-01-01 00:00']);
  assert.deepEqual(openings({ openRule: null }, '2027-01-01', '2028-01-01'), []);
});

test('rules are validated and normalised', () => {
  assert.deepEqual(S.parseOpenRule({ days: ['21', 1, 1, 11], time: '10:30' }), { days: [1, 11, 21], time: '10:30' });
  assert.deepEqual(S.parseOpenRule('{"weekday":1}'), { weekday: 1, time: '00:00' });
  assert.deepEqual(S.parseOpenRule({ dates: '2027-01-05 11:00\n2027-01-04T10:00' }), { dates: ['2027-01-04T10:00', '2027-01-05T11:00'] });
  assert.equal(S.parseOpenRule(''), null);
  assert.equal(S.parseOpenRule({}), null);
  const code = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };
  assert.equal(code(() => S.parseOpenRule({ days: [32] })), 'INVALID_OPEN_RULE');
  assert.equal(code(() => S.parseOpenRule({ days: [1], time: '25:00' })), 'INVALID_OPEN_RULE');
  assert.equal(code(() => S.parseOpenRule({ dates: ['2027-02-30T10:00'] })), 'INVALID_OPEN_RULE');
  assert.equal(code(() => S.parseOpenRule('not json')), 'INVALID_OPEN_RULE');
  assert.equal(code(() => S.parseLimits([{ count: 0, per: 'year' }])), 'INVALID_LIMITS');
  assert.equal(code(() => S.parseLimits([{ count: 1, per: 'week' }])), 'INVALID_LIMITS');
  assert.equal(code(() => S.parseSpendRule([{ months: 0, amount: 5 }])), 'INVALID_SPEND_RULE');
  assert.deepEqual(S.parseLimits([{ count: '3', per: 'year' }, { count: '', per: 'month' }, { count: 1, per: 'day' }]), [{ count: 1, per: 'day' }, { count: 3, per: 'year' }]);
});

test('uses left follow each period; misses and skips cost nothing', () => {
  const limits = [{ count: 1, per: 'month' }, { count: 3, per: 'year' }];
  const claims = [
    { status: 'used', claimedAt: at('2027-01-04'), quantity: 1 },
    { status: 'missed', claimedAt: at('2027-02-01'), quantity: 1 },
    { status: 'skipped', claimedAt: at('2027-02-11'), quantity: 1 },
    { status: 'claimed', claimedAt: at('2026-12-31'), quantity: 1 }
  ];
  const left = (d) => S.limitStatus(limits, claims, at(d)).map((l) => l.remaining);
  assert.deepEqual(left('2027-01-20'), [0, 2]);
  assert.deepEqual(left('2027-02-20'), [1, 2]);
  assert.deepEqual(left('2028-01-01'), [1, 3]);
  assert.equal(S.exhausted(S.limitStatus(limits, claims, at('2027-01-20'))), true);
  assert.equal(S.exhausted(S.limitStatus(null, claims, at('2027-01-20'))), false, 'no limit is never used up');
  assert.deepEqual(S.limitStatus([{ count: 8, per: 'year' }], [{ status: 'used', claimedAt: at('2027-01-04'), quantity: 2 }], at('2027-05-01'))[0].remaining, 6);
});

test('spend thresholds look at full past months, and at this month for the next', () => {
  const rule = [{ months: 1, amount: 20000 }, { months: 3, amount: 100000 }];
  const totals = new Map([['2026-10', 10000], ['2026-11', 15000], ['2026-12', 18000], ['2027-01', 12500]]);
  const s = S.spendStatus(rule, totals, at('2027-01-15'));
  assert.equal(s.met, false);
  assert.deepEqual(s.options.map((o) => o.spent), [18000, 43000]);
  assert.equal(s.nextRemaining, 7500);
  assert.equal(s.nextMet, false);
  totals.set('2027-01', 20000);
  assert.equal(S.spendStatus(rule, totals, at('2027-01-15')).nextMet, true);
  assert.equal(S.spendStatus(rule, totals, at('2027-02-01')).met, true);
});

test('use-by date is the end of the month, capped by the perk itself', () => {
  assert.equal(S.useByFor({ useByRule: 'month_end' }, at('2027-02-11')), '2027-02-28');
  assert.equal(S.useByFor({ useByRule: 'month_end', endDate: '2027-02-20' }, at('2027-02-11')), '2027-02-20');
  assert.equal(S.useByFor({}, at('2027-02-11')), null);
});

test('catalogue: valid rules, unique refs, and the right packs per card', () => {
  for (const pack of PACKS) {
    assert.equal(new Set(pack.items.map((i) => i.ref)).size, pack.items.length, pack.key);
    for (const i of pack.items) {
      if (i.openRule) assert.deepEqual(S.parseOpenRule(i.openRule), i.openRule, `${pack.key}:${i.ref}`);
      S.parseLimits(i.limits);
      S.parseSpendRule(i.spendRule);
      assert.match(i.sourceUrl, /^https:\/\//);
      assert.ok(['official', 'media'].includes(i.sourceKind), i.ref);
      assert.ok(i.title.length <= 160 && (i.threshold || '').length <= 300 && (i.quota || '').length <= 120 && (i.prep || '').length <= 500 && (i.note || '').length <= 500, i.ref);
    }
  }
  const visa = { id: 1, name: 'LINE Pay VISA 無限卡', network: 'visa', tier: 'infinite' };
  const jcb = { id: 2, name: 'LINE Pay JCB 極緻卡', network: 'jcb', tier: 'eternity' };
  const other = { id: 3, name: '另一張極緻卡', network: 'jcb', tier: 'eternity' };
  const plain = { id: 4, name: '玉山 Pi 卡', network: 'jcb', tier: 'precious' };
  const jan = at('2027-01-01');
  const packs = packsFor([visa, jcb, other, plain], jan);
  assert.deepEqual(packs.map((p) => p.key), ['jcb-eternity-2027@2', 'jcb-eternity-2027@3', 'visa-infinite-2027@1', 'ctbc-linepay-2027']);
  assert.deepEqual(packs[3].cards.map((c) => c.id), [1, 2], 'the bank counts both LINE Pay cards together');
  assert.notEqual(packs[0].items[0].externalRef, packs[1].items[0].externalRef);
  assert.deepEqual(packsFor([plain], jan), []);
  const refs = (d) => packsFor([jcb], at(d)).flatMap((p) => p.items.map((i) => i.externalRef.replace(/@.*/, '')));
  assert.ok(refs('2027-06-30').includes('jcb-eternity-2027:hsr-free'));
  assert.ok(!refs('2027-07-01').includes('jcb-eternity-2027:hsr-free'), 'ended perks are no longer offered');
  assert.deepEqual(refs('2028-01-01'), []);
});
