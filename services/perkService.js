'use strict';

/**
 * Loads a user's card perks together with everything the UI, the reminders,
 * the calendar feed and the external API derive from them.
 */

const { Op } = require('sequelize');
const { Card, CardPerk, PerkClaim, CardTransaction } = require('../models');
const E = require('./rewardEngine');
const S = require('./perkSchedule');
const { packsFor } = require('./perkCatalog');
const { tierLabel, suggestTier } = require('./cardTiers');
const { spendMonth, closingDate } = require('./cardPlan');

const CATEGORIES = {
  lounge: '貴賓室', transfer: '機場接送', travel: '交通與旅遊', hotel: '住宿',
  dining: '餐飲', shopping: '購物', parking: '停車', insurance: '保險', other: '其他'
};
/** How long after an opening we still ask how it went. */
const RESULT_WINDOW_DAYS = 3;

const cardRef = (c) => ({
  id: c.id, name: c.name, issuer: c.issuer, color: c.color, imageUrl: c.imageUrl, network: c.network, tierLabel: tierLabel(c.network, c.tier)
});

const include = () => [
  { model: Card, as: 'cards', attributes: ['id', 'name', 'issuer', 'color', 'imageUrl', 'network', 'tier', 'statementDay', 'archivedAt'], through: { attributes: [] } },
  { model: PerkClaim, as: 'claims' }
];

/** cardId → Map('YYYY-MM' → spend, by statement month) for the cards whose perks need a spend total. */
async function monthlySpend(userId, perks, now) {
  const withRule = perks.filter((p) => p.spendRule);
  const cardIds = Array.from(new Set(withRule.flatMap((p) => p.cards.map((c) => c.id))));
  const out = new Map(cardIds.map((id) => [id, new Map()]));
  const statementDay = new Map(withRule.flatMap((p) => p.cards.map((c) => [c.id, c.statementDay])));
  if (!cardIds.length) return out;
  const months = Math.max(...withRule.flatMap((p) => p.spendRule.map((r) => r.months)));
  const rows = await CardTransaction.findAll({
    where: { userId, cardId: cardIds, transactionAt: { [Op.gte]: new Date(now.getFullYear(), now.getMonth() - months - 1, 1) } },
    attributes: ['cardId', 'amount', 'transactionAt'],
    raw: true
  });
  for (const t of rows) {
    const key = spendMonth(statementDay.get(t.cardId), new Date(t.transactionAt));
    const m = out.get(t.cardId);
    m.set(key, (m.get(key) || 0) + Number(t.amount));
  }
  return out;
}

function decorate(row, now, spend) {
  const p = typeof row.toJSON === 'function' ? row.toJSON() : row;
  const claims = (p.claims || []).slice().sort((a, b) => new Date(b.claimedAt) - new Date(a.claimedAt) || b.id - a.id);
  const today = E.formatDateOnly(now);
  let phase = 'active';
  if (p.startDate && p.startDate > today) phase = 'upcoming';
  if (p.endDate && p.endDate < today) phase = 'ended';
  const usage = S.limitStatus(p.limits, claims, now);
  const out = {
    ...p,
    userId: undefined,
    lastRemindedFor: undefined,
    cards: (p.cards || []).map(cardRef),
    claims,
    categoryLabel: CATEGORIES[p.category] || CATEGORIES.other,
    openText: S.describeOpenRule(p.openRule),
    limitText: S.describeLimits(p.limits),
    spendText: S.describeSpendRule(p.spendRule),
    phase,
    usage,
    exhausted: S.exhausted(usage),
    valuePerUse: p.valuePerUse == null ? null : Number(p.valuePerUse)
  };
  if (spend && p.spendRule) {
    const totals = new Map();
    for (const c of out.cards) for (const [k, v] of spend.get(c.id) || []) totals.set(k, (totals.get(k) || 0) + v);
    out.spend = S.spendStatus(p.spendRule, totals, now);
    const days = p.cards.map((c) => c.statementDay);
    out.spend.basis = days.length && days.every(Boolean) ? 'statement' : 'calendar';
    // Once this month's statement has closed, more spending no longer helps next month.
    out.spend.nextClosed = out.spend.basis === 'statement' && days.every((d) => closingDate(d, now).getMonth() !== now.getMonth());
  }
  const next = phase === 'ended' ? null : openingsOf(out, now, E.addDays(now, 400)).find((o) => o.open);
  out.nextOpenAt = next ? next.at.toISOString() : null;
  return out;
}

/**
 * A perk's openings in [from, to) with what is already known about each:
 * `result` when recorded, `open: false` when the uses left don't cover it.
 */
function openingsOf(perk, from, to) {
  return S.openingsBetween(perk, from, to).map((at) => {
    const claim = perk.claims.find((c) => c.openAt && new Date(c.openAt).getTime() === at.getTime());
    return { at, result: claim ? claim.status : null, open: !claim && !S.exhausted(S.limitStatus(perk.limits, perk.claims, at)) };
  });
}

const compact = (p) => ({
  id: p.id, title: p.title, quota: p.quota, threshold: p.threshold, prep: p.prep, category: p.category, cards: p.cards,
  bookUrl: p.bookUrl, sourceUrl: p.sourceUrl, sourceKind: p.sourceKind, remind: p.remind
});

/** Openings still worth going for in [from, to), grouped by the moment they open. */
function openingGroups(perks, from, to) {
  const groups = new Map();
  for (const p of perks) {
    for (const o of openingsOf(p, from, to)) {
      if (!o.open) continue;
      const key = o.at.toISOString();
      if (!groups.has(key)) groups.set(key, { openAt: key, perks: [] });
      groups.get(key).perks.push(compact(p));
    }
  }
  return Array.from(groups.values()).sort((a, b) => a.openAt.localeCompare(b.openAt));
}

/** Claimed but not used yet, soonest deadline first; lapsed ones are left out. */
function pendingClaims(perks, now) {
  const today = E.startOfDay(now);
  return perks.flatMap((p) => p.claims.filter((c) => c.status === 'claimed').map((c) => ({
    ...c, perk: compact(p), daysLeft: c.useBy ? E.daysBetween(today, E.parseDateOnly(c.useBy)) : null
  }))).filter((c) => c.daysLeft === null || c.daysLeft >= 0)
    .sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));
}

async function loadPerks(userId, { now = new Date(), withSpend = false, where = {} } = {}) {
  const rows = (await CardPerk.findAll({ where: { userId, ...where }, include: include(), order: [['id', 'ASC']] }))
    // Perks go quiet with the last of their cards, unless asked for by id.
    .filter((p) => where.id || !p.cards.length || p.cards.some((c) => !c.archivedAt));
  const spend = withSpend ? await monthlySpend(userId, rows, now) : null;
  return rows.map((r) => decorate(r, now, spend));
}

/** Catalogue packs that fit the user's cards, each item marked when already added. */
async function offersFor(userId) {
  const [cards, have] = await Promise.all([
    Card.findAll({ where: { userId, archivedAt: null }, order: [['name', 'ASC']] }),
    CardPerk.findAll({ where: { userId, externalRef: { [Op.ne]: null } }, attributes: ['externalRef'], raw: true })
  ]);
  const added = new Set(have.map((r) => r.externalRef));
  return {
    packs: packsFor(cards).map((pack) => ({
      ...pack,
      cards: pack.cards.map(cardRef),
      items: pack.items.map((i) => ({
        ...i,
        categoryLabel: CATEGORIES[i.category],
        openText: S.describeOpenRule(i.openRule),
        limitText: S.describeLimits(i.limits),
        spendText: S.describeSpendRule(i.spendRule),
        added: added.has(i.externalRef)
      }))
    })),
    // Cards whose name already says the level, e.g.「LINE Pay VISA 無限卡」.
    tierSuggestions: cards.filter((c) => !c.tier).map((c) => ({ card: cardRef(c), ...suggestTier(c) })).filter((x) => x.tier)
  };
}

/** Active perks whose keywords match a merchant, for the 刷哪張 page. */
async function perksForMerchant(userId, merchant, now = new Date()) {
  const text = E.normalizeForMatch(merchant);
  if (!text) return [];
  const perks = await loadPerks(userId, { now, withSpend: true, where: { keywords: { [Op.ne]: null } } });
  return perks
    .filter((p) => p.phase === 'active' && E.parseMerchantKeywords(p.keywords).some((k) => text.includes(E.normalizeForMatch(k))))
    .map((p) => ({
      ...compact(p), openText: p.openText, limitText: p.limitText, usage: p.usage, exhausted: p.exhausted, nextOpenAt: p.nextOpenAt,
      spendMet: p.spend ? p.spend.met : null,
      ready: pendingClaims([p], now).length
    }))
    .sort((a, b) => (b.ready - a.ready) || (a.exhausted - b.exhausted));
}

module.exports = {
  CATEGORIES, RESULT_WINDOW_DAYS, loadPerks, decorate, openingsOf, openingGroups, pendingClaims, offersFor, perksForMerchant
};
