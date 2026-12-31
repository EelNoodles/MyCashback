'use strict';

process.env.TZ = 'Asia/Taipei';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../../services/pointExpiry');
const { lineFor } = require('../../services/notificationCron');

const at = (s) => new Date(`${s}T12:00:00+08:00`);
const row = (changeType, delta, on) => ({ changeType, delta, occurredAt: at(on) });
const exp = (rule, on) => P.expiryDateFor(P.parseRule(rule), at(on));
const slim = (batches) => batches.map((b) => [b.expiryDate, b.amount]);

test('expiry dates per rule type', () => {
  assert.equal(exp({ type: 'after', value: 180, unit: 'day' }, '2026-01-01'), '2026-06-30');
  assert.equal(exp({ type: 'after', value: 1, unit: 'month' }, '2026-01-31'), '2026-02-28');
  assert.equal(exp({ type: 'after', value: 1, unit: 'year' }, '2024-02-29'), '2025-02-28');
  // The bank's own example: posted 2025/1/27, 3 years by month → 2028/1/31.
  assert.equal(exp({ type: 'after', value: 3, unit: 'year', monthEnd: true }, '2025-01-27'), '2028-01-31');
  assert.equal(exp({ type: 'yearly', years: 1, month: 12, day: 31 }, '2026-01-01'), '2027-12-31');
  assert.equal(exp({ type: 'yearly', years: 0, month: 6, day: 30 }, '2026-07-01'), '2027-06-30', 'already past this year');
  assert.equal(exp({ type: 'yearly', years: 1, month: 2, day: 29 }, '2026-07-01'), '2027-02-28');
  assert.equal(exp({ type: 'monthly', months: 1, day: 15 }, '2026-12-20'), '2027-01-15');
  assert.equal(exp({ type: 'monthly', months: 0, day: 15 }, '2026-11-10'), '2026-11-15');
  assert.equal(exp({ type: 'monthly', months: 0, day: 15 }, '2026-11-16'), '2026-12-15');
  assert.equal(exp({ type: 'monthly', months: 2, day: 31 }, '2026-12-05'), '2027-02-28');
});

test('rule parsing rejects nonsense and accepts "no rule"', () => {
  for (const none of [null, undefined, '', '{"type":"none"}']) assert.equal(P.parseRule(none), null);
  for (const r of ['{', '[]', '5', { type: 'x' }, { type: 'after', value: 0, unit: 'day' }, { type: 'after', value: 1.5, unit: 'day' },
    { type: 'after', value: 5, unit: 'week' }, { type: 'monthly', months: 1, day: 32 }, { type: 'yearly', years: 1, month: 2, day: 30 }]) {
    assert.throws(() => P.parseRule(r), (e) => e.status === 400 && e.code === 'INVALID_EXPIRY_RULE', JSON.stringify(r));
  }
  for (const p of P.PRESETS) {
    assert.ok(P.parseRule(p.rule) && p.text, p.id);
    assert.equal(P.PRESETS.find((x) => new RegExp(x.match, 'i').test(p.label)).id, p.id, `${p.label} suggests itself`);
  }
});

test('spending uses the soonest-expiring points; a downward correction removes lapsed ones first', () => {
  const rule = P.parseRule({ type: 'after', value: 30, unit: 'day' });
  const now = at('2026-03-20');
  const rows = [row('earn', 100, '2026-01-01'), row('earn', 50, '2026-02-25'), row('earn', 70, '2026-03-10')];
  assert.deepEqual(slim(P.estimateBatches(rule, rows, [], now)), [['2026-01-31', 100], ['2026-03-27', 50], ['2026-04-09', 70]]);
  // On 3/12 the January points had lapsed, so a purchase came out of the live ones.
  assert.deepEqual(slim(P.estimateBatches(rule, [...rows, row('spend', -60, '2026-03-12')], [], now)), [['2026-01-31', 100], ['2026-04-09', 60]]);
  assert.deepEqual(slim(P.estimateBatches(rule, [...rows, row('set', -100, '2026-03-12')], [], now)), [['2026-03-27', 50], ['2026-04-09', 70]]);
  // Overspending is made up by the next points earned.
  assert.deepEqual(slim(P.estimateBatches(rule, [row('earn', 10, '2026-03-01'), row('spend', -30, '2026-03-02'), row('earn', 50, '2026-03-03')], [], now)), [['2026-04-02', 30]]);
});

test('same-day batches merge, typed-in balances are marked approximate, manual reminders are not counted twice', () => {
  const rule = P.parseRule({ type: 'yearly', years: 1, month: 12, day: 31 });
  const rows = [row('set', 500, '2025-06-01'), row('earn', 20, '2025-08-01'), row('earn', 30, '2026-02-01')];
  const now = at('2026-12-25');
  const [a, b] = P.estimateBatches(rule, rows, [], now);
  assert.deepEqual([a.expiryDate, a.amount, a.daysLeft, a.earnedFrom, a.earnedTo, a.approximate], ['2026-12-31', 520, 6, '2025-06-01', '2025-08-01', true]);
  assert.deepEqual([b.expiryDate, b.amount, b.approximate], ['2027-12-31', 30, false]);
  const manual = [{ expiryDate: '2026-12-30', remaining: 215 }];
  assert.deepEqual(slim(P.estimateBatches(rule, rows, manual, now)), [['2026-12-31', 305], ['2027-12-31', 30]]);
});

test('rolling: the whole balance moves with the last activity', () => {
  const rows = [row('earn', 100, '2026-01-01'), row('earn', 50, '2026-03-01'), row('spend', -30, '2026-04-01')];
  const now = at('2026-04-02');
  assert.deepEqual(slim(P.estimateBatches(P.parseRule({ type: 'rolling', value: 180, unit: 'day', basis: 'earn' }), rows, [], now)), [['2026-08-28', 120]]);
  assert.deepEqual(slim(P.estimateBatches(P.parseRule({ type: 'rolling', value: 18, unit: 'month', basis: 'any' }), rows, [], now)), [['2027-10-01', 120]]);
  assert.deepEqual(P.estimateBatches(P.parseRule({ type: 'rolling', value: 1, unit: 'day' }), [row('earn', 5, '2026-01-01'), row('spend', -5, '2026-01-02')], [], now), []);
});

test('push text: estimates warn 30 days ahead and in the last week, never after the date', () => {
  const a = (daysLeft, extra = {}) => lineFor({ type: 'point_expiring', estimated: true, title: 'LINE', remaining: 860, daysLeft, ...extra });
  assert.match(a(30), /約 860 點 30 天後可能到期/);
  assert.equal(a(20), null);
  assert.match(a(5, { extendBy: 'earn' }), /再獲得一次可延長/);
  assert.match(a(0), /今天可能到期/);
  assert.equal(a(-1), null);
  const m = (daysLeft) => lineFor({ type: 'point_expiring', title: 'P', amount: 10, daysLeft });
  assert.match(m(0), /今天到期/);
  assert.match(m(-2), /已過期/);
  assert.equal(m(8), null);
});
