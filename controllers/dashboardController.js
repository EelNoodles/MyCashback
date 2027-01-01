'use strict';

const { Op, fn, col } = require('sequelize');
const { CardTransaction, Point, RewardReceipt } = require('../models');
const svc = require('../services/cashbackCycleService');
const E = require('../services/rewardEngine');
const P = require('../services/perkService');
const { cardDuties } = require('../services/cardReview');
const V = require('../utils/validate');
const cashback = require('./cashbackController');
const points = require('./pointController');

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

async function spendBetween(userId, start, end) {
  const row = await CardTransaction.findOne({
    where: { userId, transactionAt: { [Op.gte]: start, [Op.lt]: end } },
    attributes: [[fn('COALESCE', fn('SUM', col('amount')), 0), 'total'], [fn('COUNT', col('id')), 'count']],
    raw: true
  });
  return { total: round2(row && row.total), count: Number((row && row.count) || 0) };
}

async function receivedBetween(userId, start, end) {
  const total = await RewardReceipt.sum('receivedAmount', {
    where: { userId, receivedDate: { [Op.gte]: E.formatDateOnly(start), [Op.lt]: E.formatDateOnly(end) } }
  });
  return round2(total);
}

function compactEvent(ev) {
  const u = ev.usage || {};
  return {
    id: ev.id,
    title: ev.title,
    rewardType: ev.rewardType,
    cashbackPercent: ev.cashbackPercent != null ? Number(ev.cashbackPercent) : null,
    cashbackFixed: ev.cashbackFixed != null ? Number(ev.cashbackFixed) : null,
    cards: (ev.cards || []).map((c) => ({ id: c.id, name: c.name, imageUrl: c.imageUrl, color: c.color })),
    paymentMethods: (ev.paymentMethods || []).map((p) => ({ id: p.id, name: p.name, imageUrl: p.imageUrl })),
    needsRegistration: E.needsRegistration(ev),
    timing: ev.timing,
    usage: ev.usage ? {
      usedAmount: u.usedAmount,
      estimatedReward: u.estimatedReward,
      cap: u.cap,
      capReached: u.capReached,
      capUsedPercent: u.capUsedPercent,
      remainingReward: u.remainingReward,
      remainingCapAmount: u.remainingCapAmount,
      thresholdMet: u.thresholdMet,
      remainingToThreshold: u.remainingToThreshold
    } : null
  };
}

/** Builds the dashboard payload; shared with the external API. */
async function buildSummary(userId, now = new Date()) {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const yearStart = new Date(now.getFullYear(), 0, 1);
  const today = E.startOfDay(now);

  const [events, monthSpend, lastMonthSpend, receivedMonth, receivedYear, [pointRows, expiries], flows, perks, offers, duties] = await Promise.all([
    cashback.findEvents(userId, { status: 'active' })
      // Nothing left to do for a campaign whose cards were all retired.
      .then((evs) => svc.withUsage(evs.filter((ev) => !ev.cards.length || ev.cards.some((c) => !c.archivedAt)), { now })),
    spendBetween(userId, monthStart, nextMonth),
    spendBetween(userId, lastMonthStart, monthStart),
    receivedBetween(userId, monthStart, nextMonth),
    receivedBetween(userId, yearStart, new Date(now.getFullYear() + 1, 0, 1)),
    Point.findAll({ where: { userId } }).then(async (rows) => (
      [rows, points.expiringSoon(await points.upcomingExpiries(userId, rows, now))]
    )),
    points.monthFlows(userId, now),
    P.loadPerks(userId, { now }).then((list) => list.filter((p) => p.phase !== 'ended')),
    P.offersFor(userId),
    cardDuties(userId, now)
  ]);

  const ongoing = events.filter((e) => e.timing.phase === 'active');
  const upcoming = events.filter((e) => e.timing.phase === 'upcoming');

  const attention = [];
  for (const ev of events) {
    const u = ev.usage || {};
    const t = ev.timing;
    if (E.needsRegistration(ev)) {
      attention.push({ type: 'registration_needed', severity: 'high', eventId: ev.id, title: ev.title, daysLeft: t.daysLeft, phase: t.phase });
    }
    if (t.phase === 'upcoming' && t.daysUntilStart <= 3) {
      attention.push({ type: 'event_starting', severity: 'low', eventId: ev.id, title: ev.title, daysUntilStart: t.daysUntilStart });
    }
    if (t.phase !== 'active') continue;
    const unclaimed = u.capReached === false && u.remainingReward > 0;
    if (t.daysLeft != null && t.daysLeft <= 7 && (unclaimed || u.cap == null)) {
      attention.push({
        type: 'event_ending', severity: t.daysLeft <= 3 ? 'high' : 'medium', eventId: ev.id, title: ev.title,
        daysLeft: t.daysLeft, remainingReward: u.remainingReward ?? null, remainingCapAmount: u.remainingCapAmount ?? null
      });
    } else if (t.cycle && t.cycle.daysLeft != null && t.cycle.daysLeft <= 3 && unclaimed && !t.cycle.endsWithEvent) {
      attention.push({
        type: 'cycle_ending', severity: 'medium', eventId: ev.id, title: ev.title,
        daysLeft: t.cycle.daysLeft, resetDate: t.cycle.resetDate, remainingReward: u.remainingReward, remainingCapAmount: u.remainingCapAmount
      });
    }
    if (u.thresholdMet === false && u.usedAmount > 0) {
      attention.push({
        type: 'threshold_pending', severity: 'medium', eventId: ev.id, title: ev.title,
        remainingToThreshold: u.remainingToThreshold, minimumSpend: u.minimumSpend
      });
    }
  }
  for (const x of expiries) {
    const { daysLeft } = x;
    const point = pointRows.find((p) => p.id === x.pointId);
    // An estimate that has passed only means "check your balance".
    const severity = x.estimated && daysLeft < 0 ? 'medium' : (daysLeft <= 7 ? 'high' : 'low');
    attention.push({
      type: 'point_expiring', severity, pointId: x.pointId, expiryId: x.expiryId, estimated: x.estimated, extendBy: x.extendBy || null,
      title: point ? point.name : '點數', amount: x.amount, remaining: x.remaining, expiryDate: x.expiryDate, lastExpiryDate: x.lastExpiryDate || x.expiryDate, daysLeft
    });
  }
  // Today's and tomorrow's openings, one row per day however many times it has.
  const openings = P.openingGroups(perks, now, E.addDays(today, 45));
  for (let daysLeft = 0; daysLeft < 2; daysLeft++) {
    const slots = openings.filter((g) => E.daysBetween(today, E.startOfDay(new Date(g.openAt))) === daysLeft)
      .map((g) => ({ openAt: g.openAt, titles: g.perks.filter((p) => p.remind).map((p) => p.title) })).filter((s) => s.titles.length);
    if (!slots.length) continue;
    attention.push({
      type: 'perk_opening', severity: 'high', title: slots[0].titles[0], daysLeft, openAt: slots[0].openAt,
      count: slots.reduce((n, s) => n + s.titles.length, 0), slots
    });
  }
  const pendingPerks = P.pendingClaims(perks, now);
  for (const c of pendingPerks.filter((x) => x.daysLeft !== null && x.daysLeft <= 7)) {
    attention.push({ type: 'perk_unused', severity: c.daysLeft <= 3 ? 'high' : 'medium', perkId: c.perkId, claimId: c.id, title: c.perk.title, useBy: c.useBy, daysLeft: c.daysLeft });
  }
  for (const { card, billing, fee } of duties) {
    if (billing && billing.daysToDue != null && billing.daysToDue <= 7 && billing.closed !== false && billing.amount !== 0) {
      attention.push({ type: 'card_due', severity: billing.daysToDue <= 3 ? 'high' : 'medium', cardId: card.id, title: card.name, daysLeft: billing.daysToDue, dueDate: billing.due, amount: billing.amount });
    }
    if (fee && fee.state === 'pending' && fee.daysLeft <= 60) {
      attention.push({
        type: 'fee_waiver', severity: fee.daysLeft <= 14 ? 'high' : 'medium', cardId: card.id, title: card.name, daysLeft: fee.daysLeft,
        fee: fee.fee, remainingAmount: fee.remainingAmount, remainingCount: fee.remainingCount
      });
    }
  }
  const sevRank = { high: 0, medium: 1, low: 2 };
  attention.sort((a, b) => (sevRank[a.severity] - sevRank[b.severity]) || ((a.daysLeft ?? 99) - (b.daysLeft ?? 99)));

  const sum = (arr, f) => round2(arr.reduce((s, x) => s + (f(x) || 0), 0));
  const pointItems = pointRows
    .map((p) => {
      const vpp = p.valuePerPoint != null ? Number(p.valuePerPoint) : null;
      const balance = Number(p.currentBalance);
      const f = flows.byPoint.get(p.id) || { earned: 0, spent: 0 };
      const next = expiries.find((x) => x.pointId === p.id);
      return {
        id: p.id,
        name: p.name,
        issuer: p.issuer,
        imageUrl: p.imageUrl,
        color: p.color,
        currentBalance: balance,
        valuePerPoint: vpp,
        value: vpp != null ? round2(balance * vpp) : null,
        monthEarned: round2(f.earned),
        monthSpent: round2(f.spent),
        nextExpiry: next ? { estimated: next.estimated, amount: next.amount, remaining: next.remaining, expiryDate: next.expiryDate, daysLeft: next.daysLeft } : null
      };
    })
    .sort((a, b) => ((b.value ?? -1) - (a.value ?? -1)) || (b.currentBalance - a.currentBalance));
  const totalValue = sum(pointRows.filter((p) => p.valuePerPoint != null), (p) => Number(p.currentBalance) * Number(p.valuePerPoint));

  return {
    generatedAt: now.toISOString(),
    today: E.formatDateOnly(today),
    month: {
      key: E.formatDateOnly(monthStart).slice(0, 7),
      spend: monthSpend.total,
      txnCount: monthSpend.count,
      lastMonthSpend: lastMonthSpend.total
    },
    rewards: {
      estimatedThisCycle: sum(ongoing, (e) => e.usage && e.usage.estimatedReward),
      estimatedPointsThisCycle: sum(ongoing.filter((e) => e.rewardType === 'point'), (e) => e.usage && e.usage.estimatedReward),
      remainingThisCycle: sum(ongoing, (e) => e.usage && e.usage.remainingReward),
      receivedThisMonth: receivedMonth,
      receivedThisYear: receivedYear
    },
    events: {
      ongoing: ongoing.length,
      upcoming: upcoming.length,
      capReached: ongoing.filter((e) => e.usage && e.usage.capReached).length,
      needsRegistration: events.filter((e) => E.needsRegistration(e)).length
    },
    points: {
      count: pointRows.length,
      totalValue,
      valuedCount: pointRows.filter((p) => p.valuePerPoint != null).length,
      monthEarned: flows.earned,
      monthSpent: flows.spent,
      items: pointItems
    },
    perks: {
      count: perks.length,
      pending: pendingPerks.length,
      nextOpening: openings.length ? { openAt: openings[0].openAt, count: openings[0].perks.length, titles: openings[0].perks.map((p) => p.title) } : null,
      // What could be set up from the cards the user already has.
      offerCount: offers.packs.reduce((n, p) => n + p.items.filter((i) => !i.added).length, 0),
      tierSuggestionCount: offers.tierSuggestions.length
    },
    attention: attention.slice(0, 30),
    ongoingEvents: ongoing
      .map(compactEvent)
      .sort((a, b) => ((b.usage && b.usage.remainingReward) || 0) - ((a.usage && a.usage.remainingReward) || 0))
  };
}

// GET /api/dashboard/summary
exports.summary = V.ah(async (req, res) => {
  res.json(await buildSummary(req.user.id));
});

exports.buildSummary = buildSummary;
