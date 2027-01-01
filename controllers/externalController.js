'use strict';

/**
 * Read-only API for the user's own tools (spreadsheets, iOS Shortcuts,
 * bookkeeping apps), authenticated with the same API key as /api/ingest.
 */

const crypto = require('crypto');
const { CardTransaction, Point } = require('../models');
const svc = require('../services/cashbackCycleService');
const E = require('../services/rewardEngine');
const V = require('../utils/validate');
const cashback = require('./cashbackController');
const txnCtrl = require('./transactionController');
const dashboard = require('./dashboardController');
const pointCtrl = require('./pointController');
const perkCtrl = require('./perkController');
const { masterLists } = require('../services/masterLists');
const insights = require('../services/spendInsights');
const { cardReview } = require('../services/cardReview');
const apiKeyAuth = require('../middleware/apiKeyAuth');

/** Absolute URL for an uploaded image so external tools can fetch it directly. */
function absoluteUrl(req, relPath) {
  if (!relPath) return null;
  const baseUrl = (process.env.BASE_URL || '').replace(/\/$/, '');
  return `${req.protocol}://${req.get('host')}${baseUrl}${relPath}`;
}

function eventToPublic(ev, req) {
  return {
    id: ev.id,
    title: ev.title,
    description: ev.description,
    note: ev.note,
    cashbackPercent: ev.cashbackPercent,
    cashbackFixed: ev.cashbackFixed,
    rewardType: ev.rewardType,
    maxReward: ev.maxReward,
    minimumSpend: ev.minimumSpend,
    minimumSpendScope: ev.minimumSpendScope || 'perTransaction',
    startDate: ev.startDate,
    endDate: ev.endDate,
    cycleType: ev.cycleType,
    cycleAnchorDay: ev.cycleAnchorDay,
    matchUnspecifiedPayment: ev.matchUnspecifiedPayment,
    requireMerchantMatch: ev.requireMerchantMatch,
    merchantKeywords: ev.requireMerchantMatch ? E.parseMerchantKeywords(ev.merchantKeywords) : [],
    excludeMerchantMatch: ev.excludeMerchantMatch,
    excludeMerchantKeywords: ev.excludeMerchantMatch ? E.parseMerchantKeywords(ev.excludeMerchantKeywords) : [],
    rewardRounding: ev.rewardRounding,
    rewardCalcMode: ev.rewardCalcMode,
    rewardPrecision: ev.rewardPrecision,
    requiresRegistration: !!ev.requiresRegistration,
    registeredAt: ev.registeredAt || null,
    needsRegistration: E.needsRegistration(ev),
    cards: (ev.cards || []).map((c) => ({ id: c.id, name: c.name, imageUrl: absoluteUrl(req, c.imageUrl) })),
    paymentMethods: (ev.paymentMethods || []).map((p) => ({ id: p.id, name: p.name })),
    sourceUrl: ev.sourceUrl,
    timing: ev.timing,
    usage: ev.usage
  };
}

const STATUSES = ['active', 'ongoing', 'upcoming', 'expired', 'all'];
const statusOf = (q) => (STATUSES.includes(q) ? q : 'active');

const listsFor = (req) => masterLists(req.user.id, {
  archived: V.bool(req.query.archived), usage: V.bool(req.query.usage), imageUrl: (p) => absoluteUrl(req, p)
});
const asNames = (req) => req.query.format === 'names';
const names = (list) => list.map((x) => x.name);

/**
 * Lists carry no timestamps, so an unchanged one keeps its ETag and a poll
 * with If-None-Match costs an empty 304. Express would do this by itself, but
 * not for fetch(): it adds `Cache-Control: no-cache` to such a request.
 */
function sendList(req, res, body) {
  const etag = `"${crypto.createHash('sha256').update(JSON.stringify(body)).digest('base64url').slice(0, 27)}"`;
  res.set('ETag', etag);
  const known = (req.get('if-none-match') || '').split(',').map((x) => x.trim().replace(/^W\//, ''));
  return known.includes(etag) ? res.status(304).end() : res.json(body);
}

// GET /api/external/lists?archived=&usage=&format=names
exports.lists = V.ah(async (req, res) => {
  const { version, cards, paymentMethods } = await listsFor(req);
  sendList(req, res, asNames(req)
    ? { version, cards: names(cards), paymentMethods: names(paymentMethods) }
    : { version, cards, paymentMethods });
});

// GET /api/external/payment-methods?archived=&usage=&format=names
exports.listPaymentMethods = V.ah(async (req, res) => {
  const { version, paymentMethods } = await listsFor(req);
  sendList(req, res, { version, paymentMethods: asNames(req) ? names(paymentMethods) : paymentMethods });
});

// GET /api/external/cards?events=none&status=active|ongoing|upcoming|expired|all&archived=&usage=&format=names
exports.listCardsSummary = V.ah(async (req, res) => {
  const { version, cards } = await listsFor(req);
  if (asNames(req)) return sendList(req, res, { version, cards: names(cards) });
  if (req.query.events === 'none' || !apiKeyAuth.allows(req.apiKey, 'read')) return sendList(req, res, { version, cards });
  const events = await cashback.findEvents(req.user.id, { status: statusOf(req.query.status) }).then((evs) => svc.withUsage(evs));
  res.json({
    generatedAt: new Date().toISOString(),
    version,
    cards: cards.map((card) => ({
      ...card,
      events: events
        .filter((ev) => (ev.cards || []).some((c) => c.id === card.id))
        .map((ev) => eventToPublic(ev, req))
    }))
  });
});

// GET /api/external/events?status=&cardId=&paymentMethodId=&q=
exports.listEvents = V.ah(async (req, res) => {
  const events = await cashback.findEvents(req.user.id, { ...req.query, status: statusOf(req.query.status) });
  const out = await svc.withUsage(events);
  res.json({ generatedAt: new Date().toISOString(), events: out.map((ev) => eventToPublic(ev, req)) });
});

// GET /api/external/recommend?amount=&merchant=&cardId=&paymentMethodId=&at=&limit=
exports.recommend = V.ah(async (req, res) => {
  const result = await cashback.recommendFor(req.user.id, req.query);
  result.options = result.options.map((o) => ({
    ...o,
    card: { ...o.card, imageUrl: absoluteUrl(req, o.card.imageUrl) },
    paymentMethod: o.paymentMethod ? { ...o.paymentMethod, imageUrl: absoluteUrl(req, o.paymentMethod.imageUrl) } : null
  }));
  result.perks = result.perks.map((p) => ({ ...p, cards: p.cards.map((c) => c.name) }));
  const best = result.options[0];
  result.best = best && best.totalReward > 0
    ? {
      text: `${best.card.name}${best.paymentMethod ? ' + ' + best.paymentMethod.name : ''}：約回饋 ${best.totalValue}（${best.effectiveRate}%）`,
      cardName: best.card.name,
      paymentMethodName: best.paymentMethod ? best.paymentMethod.name : null,
      totalReward: best.totalReward,
      totalValue: best.totalValue,
      effectiveRate: best.effectiveRate
    }
    : null;
  res.json(result);
});

// GET /api/external/summary
exports.summary = V.ah(async (req, res) => {
  res.json(await dashboard.buildSummary(req.user.id));
});

// GET /api/external/transactions?from=&to=&cardId=&paymentMethodId=&q=&page=&pageSize=
exports.listTransactions = V.ah(async (req, res) => {
  const where = txnCtrl.listWhere(req.user.id, req.query);
  const { page, pageSize, offset } = V.pagination(req.query, { defaultSize: 50, maxSize: 500 });
  const { rows, count } = await CardTransaction.findAndCountAll({
    where,
    include: txnCtrl.txnInclude(),
    order: [['transactionAt', 'DESC'], ['id', 'DESC']],
    limit: pageSize,
    offset,
    distinct: true
  });
  res.json({ items: await txnCtrl.attachMatchedEvents(req.user.id, rows.map(txnCtrl.toPublicTxn)), total: count, page, pageSize });
});

// GET /api/external/points
exports.listPoints = V.ah(async (req, res) => {
  const rows = await Point.findAll({ where: { userId: req.user.id }, order: [['name', 'ASC']] });
  const upcoming = (await pointCtrl.upcomingExpiries(req.user.id, rows)).filter((x) => x.daysLeft >= 0);
  res.json({
    generatedAt: new Date().toISOString(),
    points: rows.map((p) => {
      const o = pointCtrl.pointToPublic(p);
      return {
        id: o.id,
        name: o.name,
        issuer: o.issuer,
        currentBalance: o.currentBalance,
        valuePerPoint: o.valuePerPoint,
        value: o.value,
        imageUrl: absoluteUrl(req, o.imageUrl),
        expiryRuleText: o.expiryRuleText,
        expiries: upcoming.filter((x) => x.pointId === p.id && !x.estimated).map((x) => ({
          amount: x.amount, usedAmount: x.usedAmount, remaining: x.remaining, expiryDate: x.expiryDate, note: x.note
        })),
        estimatedExpiries: upcoming.filter((x) => x.pointId === p.id && x.estimated).map((x) => ({ amount: x.amount, expiryDate: x.expiryDate }))
      };
    })
  });
});

// GET /api/external/cheatsheet — the best way to pay at the shops used most
exports.cheatsheet = V.ah(async (req, res) => {
  const out = await insights.cheatsheet(req.user.id);
  const combo = (x) => x && { ...x, card: x.card.name, paymentMethod: x.paymentMethod ? x.paymentMethod.name : null };
  res.json({ ...out, merchants: out.merchants.map((m) => ({ ...m, usual: combo(m.usual), best: combo(m.best) })) });
});

// GET /api/external/card-review — spend, rewards, fees and bills per card
exports.cardReview = V.ah(async (req, res) => {
  const out = await cardReview(req.user.id);
  res.json({ ...out, cards: out.cards.map((c) => ({ ...c, card: { ...c.card, imageUrl: absoluteUrl(req, c.card.imageUrl) } })) });
});

// GET /api/external/perks
exports.listPerks = V.ah(async (req, res) => {
  const o = await perkCtrl.overview(req.user.id);
  const group = (g) => ({ openAt: g.openAt, perks: g.perks.map((p) => ({ id: p.id, title: p.title, quota: p.quota, prep: p.prep, cards: p.cards.map((c) => c.name), url: p.bookUrl || p.sourceUrl })) });
  res.json({
    generatedAt: o.generatedAt,
    openings: o.openings.map(group),
    awaitingResult: o.awaitingResult.map(group),
    pending: o.pending.map((c) => ({ claimId: c.id, perkId: c.perkId, title: c.perk.title, claimedAt: c.claimedAt, useBy: c.useBy, daysLeft: c.daysLeft, note: c.note })),
    perks: o.perks.map(perkCtrl.toExternal)
  });
});
