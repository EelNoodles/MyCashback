'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
require('../../config/timezone');
const P = require('../../services/cardPlan');
const E = require('../../services/rewardEngine');

const at = (s) => new Date(`${s}T12:00:00`);
const range = (p) => p && [E.formatDateOnly(p.start), E.formatDateOnly(E.addDays(p.end, -1))];

test('a purchase counts towards the month its statement closes in', () => {
  assert.equal(P.spendMonth(5, at('2026-11-05')), '2026-11', 'the closing day belongs to the statement');
  assert.equal(P.spendMonth(5, at('2026-11-06')), '2026-12');
  assert.equal(P.spendMonth(20, at('2026-12-21')), '2027-01', 'over the year end');
  assert.equal(P.spendMonth(null, at('2026-11-06')), '2026-11', 'calendar month when the closing day is unknown');
  assert.equal(P.spendMonth(31, at('2027-02-28')), '2027-02', 'day 31 is the last day of a short month');
  assert.equal(P.spendMonth(31, at('2027-03-01')), '2027-03');
});

test('billing: the coming deadline, before and after the statement closes', () => {
  const card = { statementDay: 5, dueDay: 20 };
  let b = P.billing(card, at('2026-11-10'));
  assert.deepEqual([b.due, b.daysToDue, b.closed, b.nextClose], ['2026-11-20', 10, true, '2026-12-05']);
  assert.deepEqual(range(b.period), ['2026-10-06', '2026-11-05']);
  assert.deepEqual(range(b.openPeriod), ['2026-11-06', '2026-12-05']);
  b = P.billing(card, at('2026-11-20'));
  assert.equal(b.daysToDue, 0, 'still due today');
  b = P.billing(card, at('2026-11-21'));
  assert.deepEqual([b.due, b.closed], ['2026-12-20', false], 'paid: on to the open statement');
  assert.deepEqual(range(b.period), ['2026-11-06', '2026-12-05']);

  // Due early the next month.
  b = P.billing({ statementDay: 25, dueDay: 10 }, at('2026-11-02'));
  assert.deepEqual([b.due, b.closed], ['2026-11-10', true]);
  assert.deepEqual(range(b.period), ['2026-09-26', '2026-10-25']);

  assert.equal(P.billing({ statementDay: null, dueDay: null }, at('2026-11-02')), null);
  assert.equal(P.billing({ statementDay: null, dueDay: 15 }, at('2026-11-20')).due, '2026-12-15');
  assert.equal(P.billing({ statementDay: null, dueDay: 31 }, at('2027-02-10')).due, '2027-02-28');
  assert.equal(P.billing({ statementDay: 8, dueDay: null }, at('2026-11-08')).daysToClose, 0);
});

test('annual fee: year and state', () => {
  const now = at('2026-11-15');
  const year = (feeMonth, d = now) => range(P.feeYear({ feeMonth }, d));
  assert.deepEqual(year(3), ['2026-03-01', '2027-02-28']);
  assert.deepEqual(year(12), ['2025-12-01', '2026-11-30']);
  assert.deepEqual(year(null), ['2026-01-01', '2026-12-31']);

  const status = (card, spent, count) => P.feeStatus({ annualFee: '3000.00', feeMonth: 3, ...card }, { spent, count }, now);
  assert.equal(P.feeStatus({ annualFee: null }, { spent: 0, count: 0 }, now), null);
  assert.equal(status({ annualFee: '0.00' }, 0, 0).state, 'free');
  assert.deepEqual([status({}, 9e6, 99).state, status({}, 9e6, 99).payable], ['charged', 3000]);
  assert.deepEqual([status({ feeWaiveNote: '電子帳單' }, 0, 0).state, status({ feeWaiveNote: '電子帳單' }, 0, 0).payable], ['manual', 0]);
  const pending = status({ feeWaiveAmount: '60000.00', feeWaiveCount: 12 }, 59999.5, 11);
  assert.deepEqual([pending.state, pending.payable, pending.remainingAmount, pending.remainingCount], ['pending', 3000, 0.5, 1]);
  assert.equal(pending.chargeMonth, '2027-03');
  assert.equal(status({ feeWaiveAmount: '60000.00', feeWaiveCount: 12 }, 100, 12).state, 'met', 'either condition is enough');
  assert.equal(status({ feeWaiveAmount: '60000.00' }, 60000, 1).payable, 0);
});
