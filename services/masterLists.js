'use strict';

/**
 * The user's cards and payment methods as other tools copy them: this app is
 * where the lists are kept, everything else reads them from here.
 */

const crypto = require('crypto');
const { fn, col, Op } = require('sequelize');
const { Card, PaymentMethod, CardTransaction } = require('../models');
const E = require('./rewardEngine');
const { tierLabel } = require('./cardTiers');

const common = (row, imageUrl) => ({
  id: row.id,
  name: row.name,
  aliases: E.parseMerchantKeywords(row.aliases),
  color: row.color,
  imageUrl: imageUrl(row.imageUrl),
  note: row.note,
  active: !row.archivedAt,
  updatedAt: row.updatedAt
});

const cardItem = (c, imageUrl) => ({
  ...common(c, imageUrl),
  kind: c.kind,
  issuer: c.issuer,
  network: c.network,
  tier: c.tier,
  tierLabel: tierLabel(c.network, c.tier),
  lastFour: c.lastFour,
  statementDay: c.statementDay,
  dueDay: c.dueDay
});

/** id → { transactionCount, lastUsedAt } */
async function usageBy(userId, key) {
  const rows = await CardTransaction.findAll({
    where: { userId, [key]: { [Op.ne]: null } },
    attributes: [key, [fn('COUNT', col('id')), 'n'], [fn('MAX', col('transactionAt')), 'last']],
    group: [key],
    raw: true
  });
  return new Map(rows.map((r) => [r[key], { transactionCount: Number(r.n), lastUsedAt: new Date(r.last).toISOString() }]));
}

/**
 * @param {boolean} archived  also the ones no longer in use (active: false)
 * @param {boolean} usage     add transactionCount / lastUsedAt, most used first
 * @returns {{version: string, cards: object[], paymentMethods: object[]}}
 *   `version` changes exactly when something in the lists themselves does.
 */
async function masterLists(userId, { archived = false, usage = false, imageUrl = (p) => p } = {}) {
  const where = { userId, ...(archived ? {} : { archivedAt: null }) };
  const [cardRows, pmRows] = await Promise.all([
    Card.findAll({ where, order: [['kind', 'ASC'], ['name', 'ASC']] }),
    PaymentMethod.findAll({ where, order: [['name', 'ASC']] })
  ]);
  const plain = (list) => JSON.parse(JSON.stringify(list));
  let cards = plain(cardRows.map((c) => cardItem(c, imageUrl)));
  let paymentMethods = plain(pmRows.map((p) => common(p, imageUrl)));
  const version = crypto.createHash('sha256').update(JSON.stringify([cards, paymentMethods])).digest('hex').slice(0, 16);
  if (usage) {
    const [byCard, byPm] = await Promise.all([usageBy(userId, 'cardId'), usageBy(userId, 'paymentMethodId')]);
    const add = (list, map) => list.map((x) => ({ ...x, ...(map.get(x.id) || { transactionCount: 0, lastUsedAt: null }) }))
      .sort((a, b) => b.transactionCount - a.transactionCount);
    cards = add(cards, byCard);
    paymentMethods = add(paymentMethods, byPm);
  }
  return { version, cards, paymentMethods };
}

module.exports = { masterLists };
