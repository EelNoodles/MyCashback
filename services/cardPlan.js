'use strict';

/**
 * Pure date and money rules of owning a card: statement periods, payment due
 * dates and annual-fee waivers.
 */

const E = require('./rewardEngine');

/** Day `day` of month `m` (0-based, may overflow), or the month's last day when it is shorter. */
const dayOf = (y, m, day) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));

/** First monthly `day` on or after `from`. */
function nextDay(day, from) {
  const d = E.startOfDay(from);
  const here = dayOf(d.getFullYear(), d.getMonth(), day);
  return here >= d ? here : dayOf(d.getFullYear(), d.getMonth() + 1, day);
}

/** Closing date of the statement a purchase on `at` lands in (the closing day itself included). */
const closingDate = (statementDay, at) => nextDay(statementDay, at);
const previousClosing = (statementDay, closing) => dayOf(closing.getFullYear(), closing.getMonth() - 1, statementDay);

/**
 * 'YYYY-MM' a purchase counts towards when an issuer says「前 1 個月帳單」:
 * the month its statement closes in, or the calendar month when the closing
 * day isn't known.
 */
function spendMonth(statementDay, at) {
  return E.formatDateOnly(statementDay ? closingDate(statementDay, at) : at).slice(0, 7);
}

/**
 * The bill to look at today. `due` is the coming payment deadline and
 * `period` the purchases it covers; before the statement has closed, `closed`
 * is false. Without a closing day only the deadline is known.
 * Returns null when neither day is set.
 */
function billing(card, now) {
  const { statementDay, dueDay } = card;
  const today = E.startOfDay(now);
  if (!statementDay && !dueDay) return null;
  const nextClose = statementDay ? closingDate(statementDay, now) : null;
  const out = {
    nextClose: nextClose && E.formatDateOnly(nextClose),
    daysToClose: nextClose && E.daysBetween(today, nextClose),
    due: null, daysToDue: null, closed: null, period: null,
    openPeriod: nextClose && { start: E.addDays(previousClosing(statementDay, nextClose), 1), end: E.addDays(nextClose, 1) }
  };
  if (!dueDay) return out;
  let due = nextDay(dueDay, today);
  if (statementDay) {
    const lastClose = previousClosing(statementDay, nextClose);
    due = nextDay(dueDay, E.addDays(lastClose, 1));
    out.closed = due >= today;
    const close = out.closed ? lastClose : nextClose;
    if (!out.closed) due = nextDay(dueDay, E.addDays(nextClose, 1));
    out.period = { start: E.addDays(previousClosing(statementDay, close), 1), end: E.addDays(close, 1) };
  }
  return { ...out, due: E.formatDateOnly(due), daysToDue: E.daysBetween(today, due) };
}

/**
 * The 12 months whose spending decides the next annual fee: up to the month
 * the fee is charged, or the calendar year when that month isn't known.
 */
function feeYear(card, now) {
  const m = (card.feeMonth || 1) - 1;
  const y = now.getFullYear() + (now.getMonth() >= m ? 0 : -1);
  return { start: new Date(y, m, 1), end: new Date(y + 1, m, 1) };
}

/**
 * Annual-fee status given what was spent in feeYear().
 *   state  'free'    no annual fee
 *          'met'     a spend or count condition is reached
 *          'manual'  only a condition this app can't check (feeWaiveNote)
 *          'pending' a condition exists and isn't reached yet
 *          'charged' no way around the fee
 * Returns null when the card has no fee information.
 */
function feeStatus(card, { spent, count }, now) {
  if (card.annualFee == null) return null;
  const fee = Number(card.annualFee);
  const { start, end } = feeYear(card, now);
  const needAmount = card.feeWaiveAmount != null ? Number(card.feeWaiveAmount) : null;
  const needCount = card.feeWaiveCount || null;
  const met = (needAmount != null && spent >= needAmount) || (needCount != null && count >= needCount);
  let state = 'charged';
  if (!(fee > 0)) state = 'free';
  else if (met) state = 'met';
  else if (needAmount != null || needCount != null) state = 'pending';
  else if (card.feeWaiveNote) state = 'manual';
  return {
    fee, state,
    payable: state === 'pending' || state === 'charged' ? fee : 0,
    periodStart: E.formatDateOnly(start),
    periodEnd: E.formatDateOnly(E.addDays(end, -1)),
    chargeMonth: card.feeMonth ? E.formatDateOnly(end).slice(0, 7) : null,
    daysLeft: E.daysBetween(E.startOfDay(now), E.addDays(end, -1)),
    needAmount, needCount, spent, count,
    remainingAmount: needAmount != null ? Math.max(0, Math.round((needAmount - spent) * 100) / 100) : null,
    remainingCount: needCount != null ? Math.max(0, needCount - count) : null,
    note: card.feeWaiveNote || null
  };
}

module.exports = { closingDate, spendMonth, billing, feeYear, feeStatus };
