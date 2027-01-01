'use strict';

/**
 * What each card costs and brings in: the 健檢 tab, the payment and
 * annual-fee reminders, and the external API all read this.
 */

const { Op } = require('sequelize');
const { Card, CardPerk, PerkClaim, CardTransaction } = require('../models');
const E = require('./rewardEngine');
const svc = require('./cashbackCycleService');
const plan = require('./cardPlan');
const { loadEvents } = require('./spendInsights');
const { tierLabel } = require('./cardTiers');

const round2 = (n) => Math.round(n * 100) / 100;
const within = (t, { start, end }) => { const at = new Date(t.transactionAt); return at >= start && at < end; };
const total = (list) => round2(list.reduce((s, t) => s + Number(t.amount), 0));

const cardRef = (c) => ({
  id: c.id, name: c.name, issuer: c.issuer, color: c.color, imageUrl: c.imageUrl, network: c.network, tierLabel: tierLabel(c.network, c.tier), lastFour: c.lastFour
});

function billingOf(card, txns, now) {
  const b = plan.billing(card, now);
  if (!b) return null;
  const { period, openPeriod, ...rest } = b;
  return {
    ...rest,
    amount: period ? total(txns.filter((t) => within(t, period))) : null,
    openAmount: openPeriod ? total(txns.filter((t) => within(t, openPeriod))) : null
  };
}

/** Bills and annual fees only; cheap enough for every dashboard load. */
async function cardDuties(userId, now = new Date()) {
  const cards = await Card.findAll({
    where: { userId, archivedAt: null, [Op.or]: [{ statementDay: { [Op.ne]: null } }, { dueDay: { [Op.ne]: null } }, { annualFee: { [Op.gt]: 0 } }] }, raw: true
  });
  if (!cards.length) return [];
  const txns = await CardTransaction.findAll({
    where: { userId, cardId: cards.map((c) => c.id), transactionAt: { [Op.gte]: new Date(now.getFullYear() - 1, now.getMonth() - 1, 1) } },
    attributes: ['cardId', 'amount', 'transactionAt'], raw: true
  });
  return cards.map((c) => {
    const mine = txns.filter((t) => t.cardId === c.id);
    const inYear = mine.filter((t) => within(t, plan.feeYear(c, now)));
    return { card: cardRef(c), billing: billingOf(c, mine, now), fee: plan.feeStatus(c, { spent: total(inYear), count: inYear.length }, now) };
  });
}

/**
 * The last 12 months per card in use:
 *   rewards   what the campaigns calculate, in NT$ (points at their value)
 *   perkValue perks claimed or used × their value per use
 *   net       rewards + perkValue − the next annual fee as things stand
 */
async function cardReview(userId, now = new Date()) {
  const from = E.addDays(E.startOfDay(now), -364);
  const [cards, duties, events, perks, txns] = await Promise.all([
    Card.findAll({ where: { userId, archivedAt: null, kind: ['credit', 'debit'] }, order: [['name', 'ASC']], raw: true }),
    cardDuties(userId, now),
    loadEvents(userId),
    CardPerk.findAll({
      where: { userId },
      include: [{ model: Card, as: 'cards', attributes: ['id'], through: { attributes: [] } }, { model: PerkClaim, as: 'claims' }]
    }),
    CardTransaction.findAll({ where: { userId, transactionAt: { [Op.gte]: from, [Op.lt]: E.addDays(E.startOfDay(now), 1) } }, attributes: svc.TXN_ATTRS, raw: true })
  ]);
  const ledger = await svc.rewardLedger(userId, events, txns);
  const claimsOf = (p) => p.claims.filter((c) => (c.status === 'claimed' || c.status === 'used') && new Date(c.claimedAt) >= from);

  const items = cards.map((c) => {
    const mine = txns.filter((t) => t.cardId === c.id);
    const byEvent = new Map();
    for (const t of mine) {
      for (const { event, reward } of ledger.get(t.id)) byEvent.set(event.id, { title: event.title, value: (byEvent.get(event.id) || { value: 0 }).value + reward * E.unitValue(event) });
    }
    const rewards = round2(Array.from(byEvent.values()).reduce((s, x) => s + x.value, 0));
    const ownPerks = perks.filter((p) => p.cards.some((x) => x.id === c.id));
    let perkValue = 0;
    let perkUses = 0;
    let unvalued = 0;
    for (const p of ownPerks) {
      const uses = claimsOf(p).reduce((n, x) => n + (x.quantity || 1), 0);
      perkUses += uses;
      // A perk shared by several cards is worth its value once, split evenly.
      if (p.valuePerUse != null) perkValue += (uses * Number(p.valuePerUse)) / p.cards.length;
      else if (uses) unvalued += 1;
    }
    const duty = duties.find((d) => d.card.id === c.id) || { billing: null };
    const inYear = mine.filter((t) => within(t, plan.feeYear(c, now)));
    const fee = duty.fee || plan.feeStatus(c, { spent: total(inYear), count: inYear.length }, now);
    const spend = total(mine);
    return {
      card: cardRef(c),
      spend,
      transactionCount: mine.length,
      lastUsedAt: mine.length ? new Date(Math.max(...mine.map((t) => new Date(t.transactionAt)))).toISOString() : null,
      rewards,
      rewardRate: spend > 0 ? round2((rewards / spend) * 100) : null,
      topEvents: Array.from(byEvent.values()).map((x) => ({ title: x.title, value: round2(x.value) })).sort((a, b) => b.value - a.value).slice(0, 3),
      perkCount: ownPerks.length, perkUses, perkValue: round2(perkValue), perksWithoutValue: unvalued,
      billing: duty.billing,
      fee,
      net: round2(rewards + perkValue - (fee ? fee.payable : 0)),
      advice: adviceFor({ spend, fee, worth: rewards + perkValue, count: mine.length })
    };
  });
  const sum = (f) => round2(items.reduce((s, x) => s + f(x), 0));
  return {
    generatedAt: now.toISOString(),
    from: E.formatDateOnly(from),
    to: E.formatDateOnly(now),
    totals: { spend: sum((x) => x.spend), rewards: sum((x) => x.rewards), perkValue: sum((x) => x.perkValue), fees: sum((x) => (x.fee ? x.fee.payable : 0)), net: sum((x) => x.net) },
    cards: items.sort((a, b) => b.net - a.net || b.spend - a.spend)
  };
}

/** One of: fee_missing, unused, reach_waiver, not_worth, good, null. */
function adviceFor({ spend, fee, worth, count }) {
  if (!count) return 'unused';
  if (!fee) return 'fee_missing';
  if (fee.state === 'pending' && fee.daysLeft <= 120) return 'reach_waiver';
  if (fee.payable > worth) return 'not_worth';
  return spend > 0 ? 'good' : null;
}

module.exports = { cardReview, cardDuties };
