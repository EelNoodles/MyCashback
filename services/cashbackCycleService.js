'use strict';

/**
 * Database-facing side of the reward calculation: loads the transactions a
 * set of campaigns needs (one query for all of them, instead of one per
 * campaign) and hands them to the pure rewardEngine.
 */

const { Op } = require('sequelize');
const { CardTransaction } = require('../models');
const E = require('./rewardEngine');

const TXN_ATTRS = ['id', 'cardId', 'paymentMethodId', 'amount', 'transactionAt', 'note', 'rawCardName', 'rawPaymentMethodName'];

function toPlain(ev) {
  return ev && typeof ev.toJSON === 'function' ? ev.toJSON() : ev;
}

function eventCardIds(ev) {
  return (ev.cards || []).map((c) => Number(c.id)).filter(Number.isFinite);
}

/**
 * One query covering every (event, window) pair: the union of their cards
 * and the hull of their windows. Callers filter per event in memory.
 */
async function loadTransactionsFor(userId, pairs) {
  const cardIds = new Set();
  let minStart = null;
  let maxEnd = null;
  let openStart = false;
  let openEnd = false;
  for (const { ev, win } of pairs) {
    const ids = eventCardIds(ev);
    if (!ids.length || !win) continue;
    ids.forEach((id) => cardIds.add(id));
    if (!win.start) openStart = true;
    else if (!minStart || win.start < minStart) minStart = win.start;
    if (!win.end) openEnd = true;
    else if (!maxEnd || win.end > maxEnd) maxEnd = win.end;
  }
  if (!cardIds.size) return [];

  const where = { userId, cardId: { [Op.in]: Array.from(cardIds) } };
  const range = {};
  if (!openStart && minStart) range[Op.gte] = minStart;
  if (!openEnd && maxEnd) range[Op.lt] = maxEnd;
  if (Object.getOwnPropertySymbols(range).length) where.transactionAt = range;

  return CardTransaction.findAll({
    where,
    attributes: TXN_ATTRS,
    order: [['transactionAt', 'ASC'], ['id', 'ASC']],
    raw: true
  });
}

/**
 * Returns plain event objects with `timing` and `usage` attached.
 *   opts.now                 reference instant (default: now)
 *   opts.windowFor(ev)       custom window per event; return null to skip the
 *                            event (it's omitted from the result)
 *   opts.includeTransactions include matching / excluded transaction lists
 */
async function withUsage(events, opts = {}) {
  const list = (Array.isArray(events) ? events : [events]).map(toPlain).filter(Boolean);
  if (!list.length) return [];
  const now = opts.now || new Date();
  const pairs = [];
  for (const ev of list) {
    const win = opts.windowFor ? opts.windowFor(ev) : E.cycleWindowAt(ev, now);
    if (opts.windowFor && !win) continue;
    pairs.push({ ev, win });
  }
  const txns = await loadTransactionsFor(list[0].userId, pairs);
  return pairs.map(({ ev, win }) => ({
    ...ev,
    timing: E.eventTiming(ev, now),
    usage: win ? E.computeUsage(ev, txns, win, { includeTransactions: !!opts.includeTransactions }) : null
  }));
}

/** Current-cycle usage for a single event (legacy API). */
async function computeEventUsage(event, now = new Date()) {
  const [out] = await withUsage([event], { now });
  return out ? out.usage : null;
}

/** Usage over an explicit window, including the transaction list (legacy API). */
async function computeEventUsageInWindow(event, window) {
  const [out] = await withUsage([event], { windowFor: () => window, includeTransactions: true });
  return out ? out.usage : null;
}

/** Transactions needed to evaluate `events` at instant `at` (for recommendations). */
async function loadCurrentCycleTransactions(userId, events, at = new Date()) {
  const pairs = events.map(toPlain).map((ev) => ({ ev, win: E.cycleWindowAt(ev, at) }));
  return loadTransactionsFor(userId, pairs);
}

/**
 * The reward each of `txns` earns, one summary per transaction (same
 * order) — see rewardEngine.transactionReward / summarizeTransactionReward.
 * Every campaign the transaction counts towards is evaluated in the cycle
 * that contains the transaction; one query loads all cycles needed.
 *
 *   events : the user's campaigns as plain objects with cards /
 *            paymentMethods (ids are enough)
 *   txns   : saved transactions (public shape is fine)
 */
async function transactionRewards(userId, txns, events) {
  const list = (events || []).map(toPlain);
  const jobs = txns.map((txn) => list
    .filter((ev) => E.eventMatchesTransaction(ev, txn))
    .map((ev) => ({ ev, win: E.cycleWindowAt(ev, txn.transactionAt) })));
  const all = jobs.flat();
  const rows = all.length ? await loadTransactionsFor(userId, all) : [];
  const perCycle = new Map(); // a batch often has many purchases in the same cycle
  return txns.map((txn, i) => E.summarizeTransactionReward(jobs[i].map(({ ev, win }) => {
    const key = `${ev.id}:${win.start ? win.start.getTime() : ''}:${win.end ? win.end.getTime() : ''}`;
    if (!perCycle.has(key)) perCycle.set(key, rows.filter((t) => E.baseMatches(ev, t, win)));
    const cycleTxns = perCycle.get(key);
    // Prefer the stored row so the merchant text matches what the cycle's
    // usage figures use.
    const self = cycleTxns.find((t) => String(t.id) === String(txn.id)) || txn;
    return E.transactionReward(ev, cycleTxns, self, win);
  })));
}

/**
 * What each of `txns` earned from every campaign it counts towards:
 * Map(transaction id → [{ event, reward }]). Same figures as
 * transactionRewards, but built per cycle, so a year of purchases is fine.
 */
async function rewardLedger(userId, events, txns) {
  const cycles = new Map();
  for (const ev of events.map(toPlain)) {
    for (const t of txns) {
      if (!E.eventMatchesTransaction(ev, t)) continue;
      const win = E.cycleWindowAt(ev, t.transactionAt);
      const key = `${ev.id}:${win.start ? win.start.getTime() : ''}`;
      if (!cycles.has(key)) cycles.set(key, { ev, win });
    }
  }
  const pairs = Array.from(cycles.values());
  const rows = pairs.length ? await loadTransactionsFor(userId, pairs) : [];
  const out = new Map(txns.map((t) => [t.id, []]));
  for (const { ev, win } of pairs) {
    for (const [id, reward] of E.attributeCycle(ev, rows.filter((t) => E.baseMatches(ev, t, win)))) {
      if (reward > 0 && out.has(id)) out.get(id).push({ event: ev, reward });
    }
  }
  return out;
}

module.exports = {
  TXN_ATTRS,
  withUsage,
  transactionRewards,
  rewardLedger,
  loadTransactionsFor,
  loadCurrentCycleTransactions,
  computeEventUsage,
  computeEventUsageInWindow,
  // re-exported engine helpers (kept for existing imports)
  getNextResetDate: E.getNextResetDate,
  getCurrentCycleWindow: E.cycleWindowAt,
  getPreviousCycleWindow: E.previousCycleWindow,
  eventMatchesTransaction: E.eventMatchesTransaction,
  matchMerchantKeyword: E.matchMerchantKeyword,
  matchExcludeMerchantKeyword: E.matchExcludeMerchantKeyword,
  parseMerchantKeywords: E.parseMerchantKeywords
};
