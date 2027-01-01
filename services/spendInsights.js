'use strict';

/**
 * Looks back at recorded purchases to answer two questions: which card to
 * use at the shops I go to most, and how much reward went missing because
 * another card would have paid more.
 */

const { Op } = require('sequelize');
const { CashbackEvent, Card, PaymentMethod, Point, CardTransaction } = require('../models');
const svc = require('./cashbackCycleService');
const E = require('./rewardEngine');

const round2 = (n) => Math.round(n * 100) / 100;
const DAY = 86400000;
const LOOKBACK_DAYS = 180;
const MAX_MERCHANTS = 15;

/** Every campaign of the user, with what recommend() and the ledger need. */
async function loadEvents(userId) {
  const rows = await CashbackEvent.findAll({
    where: { userId },
    include: [
      { model: Card, as: 'cards', attributes: ['id', 'name', 'imageUrl', 'color', 'network', 'archivedAt'], through: { attributes: [] } },
      { model: PaymentMethod, as: 'paymentMethods', attributes: ['id', 'name', 'imageUrl', 'color', 'archivedAt'], through: { attributes: [] } },
      { model: Point, as: 'point', attributes: ['id', 'name', 'valuePerPoint'] }
    ]
  });
  return rows.map((r) => r.toJSON());
}

const txnsBetween = (userId, from, to) => CardTransaction.findAll({
  where: { userId, transactionAt: { [Op.gte]: from, [Op.lt]: to } },
  attributes: svc.TXN_ATTRS,
  include: [
    { model: Card, as: 'card', attributes: ['id', 'name', 'imageUrl', 'color', 'network'] },
    { model: PaymentMethod, as: 'paymentMethod', attributes: ['id', 'name', 'imageUrl', 'color'] }
  ],
  order: [['transactionAt', 'ASC'], ['id', 'ASC']]
}).then((rows) => rows.map((r) => r.toJSON()));

const median = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];
const comboKey = (x) => `${x.cardId}:${x.paymentMethodId || ''}`;
const comboOf = (x) => ({ cardId: x.cardId, card: x.card, paymentMethodId: x.paymentMethodId || null, paymentMethod: x.paymentMethod || null });

/** The shop a note is about: a merchant keyword it contains, else its first word. */
function merchantOf(note, keywords) {
  const text = E.normalizeForMatch(note);
  const hit = keywords.find((k) => text.includes(k.key));
  const name = hit ? hit.name : String(note).trim().split(/\s/)[0];
  return { key: hit ? hit.key : E.normalizeForMatch(name), name };
}

async function cheatsheet(userId, now = new Date()) {
  const [events, txns] = await Promise.all([loadEvents(userId), txnsBetween(userId, new Date(now.getTime() - LOOKBACK_DAYS * DAY), new Date(now.getTime() + 1))]);
  const keywords = Array.from(new Set(events.flatMap((ev) => E.parseMerchantKeywords(ev.merchantKeywords))))
    .map((name) => ({ name, key: E.normalizeForMatch(name) })).filter((k) => k.key).sort((a, b) => b.key.length - a.key.length);
  const shops = new Map();
  for (const t of txns) {
    if (!t.note) continue;
    const m = merchantOf(t.note, keywords);
    if (!shops.has(m.key)) shops.set(m.key, { name: m.name, txns: [] });
    shops.get(m.key).txns.push(t);
  }
  const current = await svc.loadCurrentCycleTransactions(userId, events.filter((ev) => E.eventTiming(ev, now).phase === 'active'), now);
  const merchants = Array.from(shops.values()).filter((s) => s.txns.length > 1)
    .sort((a, b) => b.txns.length - a.txns.length).slice(0, MAX_MERCHANTS)
    .map(({ name, txns: list }) => {
      const typicalAmount = median(list.map((t) => Number(t.amount)));
      const last = list[list.length - 1];
      const counts = new Map();
      list.forEach((t) => counts.set(comboKey(t), (counts.get(comboKey(t)) || 0) + 1));
      const usual = list.slice().reverse().reduce((a, b) => (counts.get(comboKey(b)) > counts.get(comboKey(a)) ? b : a));
      const { options } = E.recommend({ events, txns: current, amount: typicalAmount, merchant: last.note, at: now, limit: 200 });
      const earning = options.filter((o) => o.totalValue > 0);
      const mine = options.find((o) => comboKey(o) === comboKey(usual));
      const best = earning[0] || null;
      return {
        merchant: name,
        count: list.length,
        totalAmount: round2(list.reduce((s, t) => s + Number(t.amount), 0)),
        typicalAmount,
        usual: { ...comboOf(usual), value: mine ? mine.totalValue : 0 },
        best: best ? {
          ...comboOf(best), value: best.totalValue, effectiveRate: best.effectiveRate, titles: best.contributions.filter((c) => c.reward > 0).map((c) => c.title),
          needsRegistration: best.contributions.some((c) => c.reward > 0 && c.needsRegistration)
        } : null,
        alreadyBest: !best || !!(mine && mine.totalValue >= best.totalValue)
      };
    });
  return { generatedAt: now.toISOString(), days: LOOKBACK_DAYS, merchants };
}

/**
 * Replays the purchases of [from, to) in time order, each paid the best way
 * available at that moment given the replayed ones before it (so a cap is
 * never counted twice), and compares with what was really earned.
 *
 * Unless `anyPayment`, only the card may change: whether a shop takes
 * another payment method is unknown.
 */
async function missedRewards(userId, { from, to, anyPayment = false }) {
  const [events, txns] = await Promise.all([loadEvents(userId), txnsBetween(userId, from, to)]);
  const relevant = events.filter((ev) => (ev.cards || []).length && (!ev.startDate || E.parseDateOnly(ev.startDate) < to) && (!ev.endDate || E.addDays(E.parseDateOnly(ev.endDate), 1) > from));
  const ledger = await svc.rewardLedger(userId, relevant, txns);
  const before = relevant.length ? await svc.loadTransactionsFor(userId, relevant.map((ev) => ({ ev, win: { start: E.cycleWindowAt(ev, from).start, end: from } }))) : [];
  const replayed = before.slice();
  const items = [];
  let earned = 0;
  let possible = 0;
  for (const t of txns) {
    const actual = round2(ledger.get(t.id).reduce((s, x) => s + x.reward * E.unitValue(x.event), 0));
    const amount = Number(t.amount);
    const best = amount > 0 ? E.recommend({
      events: relevant, txns: replayed, amount, merchant: t.note || '', at: t.transactionAt, limit: 1, ...(anyPayment ? {} : { paymentMethodId: t.paymentMethodId })
    }).options[0] : null;
    const better = best && best.totalValue > actual && comboKey(best) !== comboKey(t) ? best : null;
    earned += actual;
    possible += better ? better.totalValue : actual;
    replayed.push(better ? { ...t, cardId: better.cardId, card: better.card, paymentMethodId: better.paymentMethodId, paymentMethod: better.paymentMethod } : t);
    if (better && better.totalValue - actual >= 1) {
      items.push({
        transactionId: t.id, transactionAt: t.transactionAt, amount, note: t.note, used: { ...comboOf(t), value: actual },
        better: {
          ...comboOf(better), value: better.totalValue, titles: better.contributions.filter((c) => c.reward > 0).map((c) => c.title),
          needsRegistration: better.contributions.some((c) => c.reward > 0 && c.needsRegistration)
        },
        missed: round2(better.totalValue - actual)
      });
    }
  }
  return {
    from: E.formatDateOnly(from),
    to: E.formatDateOnly(E.addDays(to, -1)),
    transactionCount: txns.length,
    earned: round2(earned),
    possible: round2(possible),
    missed: round2(possible - earned),
    items: items.sort((a, b) => b.missed - a.missed).slice(0, 50)
  };
}

module.exports = { loadEvents, cheatsheet, missedRewards };
