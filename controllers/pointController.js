'use strict';

const path = require('path');
const fs = require('fs');
const { Op } = require('sequelize');
const { sequelize, Point, PointHistory, PointExpiry, PointExpiryUsage, CashbackEvent, RewardReceipt } = require('../models');
const E = require('../services/rewardEngine');
const PE = require('../services/pointExpiry');
const V = require('../utils/validate');

function pickColorFromName(name) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return `hsl(${hash % 360}, 70%, 55%)`;
}

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

/** Points of an expiring batch not yet used. */
const expiryRemaining = (x) => Math.max(0, round2(Number(x.amount) - Number(x.usedAmount || 0)));

function removeUpload(imageUrl) {
  if (imageUrl && imageUrl.startsWith('/uploads/')) {
    const file = path.resolve('./public', imageUrl.replace(/^\//, ''));
    fs.promises.unlink(file).catch(() => {});
  }
}

/** YYYY-MM in APP_TIMEZONE. */
function monthKey(d) {
  return E.formatDateOnly(d).slice(0, 7);
}

/**
 * Rebuilds every history row's delta / balanceAfter in timeline order
 * (occurredAt asc, id asc) and syncs Point.currentBalance.
 *
 * A 'set' row is an absolute statement ("balance was X at that time"): its
 * targetBalance is the anchor and its delta is derived from whatever came
 * before — so inserting, editing or deleting an earlier row never changes
 * the balance the user stated. (Previously the derived delta was frozen at
 * creation and the stated balance drifted.)
 */
async function recalcPoint(pointId, transaction) {
  const rows = await PointHistory.findAll({
    where: { pointId },
    order: [['occurredAt', 'ASC'], ['id', 'ASC']],
    transaction
  });
  let running = 0;
  for (const h of rows) {
    let delta = Number(h.delta);
    if (h.changeType === 'set') {
      const target = h.targetBalance != null ? Number(h.targetBalance) : Number(h.balanceAfter);
      delta = round2(target - running);
      running = round2(target);
      if (h.targetBalance == null || Number(h.targetBalance) !== running) h.targetBalance = running;
    } else {
      running = round2(running + delta);
    }
    if (Number(h.delta) !== delta) h.delta = delta;
    if (Number(h.balanceAfter) !== running) h.balanceAfter = running;
    if (h.changed()) await h.save({ transaction });
  }
  await Point.update({ currentBalance: running }, { where: { id: pointId }, transaction });
  return running;
}

async function ownedPoint(userId, id) {
  const point = await Point.findOne({ where: { id: V.idParam(id) || 0, userId } });
  if (!point) throw V.httpError(404, 'NOT_FOUND', '找不到此點數');
  return point;
}

function pointToPublic(p, extra = {}) {
  const o = typeof p.toJSON === 'function' ? p.toJSON() : p;
  const vpp = o.valuePerPoint != null ? Number(o.valuePerPoint) : null;
  return {
    ...o,
    currentBalance: Number(o.currentBalance),
    valuePerPoint: vpp,
    value: vpp != null ? round2(Number(o.currentBalance) * vpp) : null,
    expiryRule: o.expiryRule || null,
    expiryRuleText: PE.describeRule(o.expiryRule),
    fallbackColor: o.color || pickColorFromName(o.name || '?'),
    initials: (o.name || '?').trim().slice(0, 2).toUpperCase(),
    ...extra
  };
}

/**
 * IDs of opening-balance rows among `pointIds`: a point's first timeline row
 * when it is a 'set' (e.g. the 初始建立 row). Its delta is the balance the
 * point started with, not a change, so monthly stats leave it out.
 */
async function openingRowIds(pointIds) {
  const firsts = await Promise.all(pointIds.map((pointId) => PointHistory.findOne({
    where: { pointId },
    attributes: ['id', 'changeType'],
    order: [['occurredAt', 'ASC'], ['id', 'ASC']],
    raw: true
  })));
  return new Set(firsts.filter((f) => f && f.changeType === 'set').map((f) => f.id));
}

/** Month earned / spent across all of a user's points (APP_TIMEZONE months). */
async function monthFlows(userId, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const rows = await PointHistory.findAll({
    where: { occurredAt: { [Op.gte]: start, [Op.lt]: end } },
    include: [{ model: Point, as: 'point', attributes: ['id', 'valuePerPoint'], where: { userId } }],
    attributes: ['id', 'pointId', 'changeType', 'delta'],
    raw: true,
    nest: true
  });
  const byPoint = new Map();
  let earned = 0;
  let spent = 0;
  let adjusted = 0;
  const opening = await openingRowIds([...new Set(rows.filter((r) => r.changeType === 'set').map((r) => r.pointId))]);
  // earned / spent count only explicit earn / spend; 'set' rows are balance
  // corrections, reported separately as `adjusted` and included in `net`.
  for (const r of rows) {
    if (opening.has(r.id)) continue;
    const d = Number(r.delta);
    const b = byPoint.get(r.pointId) || { earned: 0, spent: 0, adjusted: 0 };
    if (r.changeType === 'earn') { b.earned += d; earned += d; }
    if (r.changeType === 'spend') { b.spent += -d; spent += -d; }
    if (r.changeType === 'set') { b.adjusted += d; adjusted += d; }
    byPoint.set(r.pointId, b);
  }
  return {
    earned: round2(earned),
    spent: round2(spent),
    adjusted: round2(adjusted),
    net: round2(earned - spent + adjusted),
    byPoint
  };
}

/**
 * Everything that will expire across `points`: the user's own reminders plus,
 * for points with an expiry rule, estimated batches (estimated: true,
 * expiryId: null). Sorted by date; used-up batches left out.
 */
async function upcomingExpiries(userId, points, now = new Date()) {
  const ruled = points.filter((p) => p.expiryRule);
  const [reminders, histories] = await Promise.all([
    PointExpiry.findAll({ where: { userId, status: 'active' }, order: [['expiryDate', 'ASC'], ['id', 'ASC']] }),
    ruled.length ? PointHistory.findAll({
      where: { pointId: { [Op.in]: ruled.map((p) => p.id) } },
      attributes: ['pointId', 'changeType', 'delta', 'occurredAt'],
      order: [['occurredAt', 'ASC'], ['id', 'ASC']],
      raw: true
    }) : []
  ]);
  const today = E.startOfDay(now);
  const out = [];
  for (const x of reminders) {
    const remaining = expiryRemaining(x);
    if (remaining <= 0) continue;
    out.push({
      estimated: false,
      expiryId: x.id,
      pointId: x.pointId,
      amount: Number(x.amount),
      usedAmount: Number(x.usedAmount),
      remaining,
      expiryDate: x.expiryDate,
      daysLeft: E.daysBetween(today, E.parseDateOnly(x.expiryDate)),
      note: x.note
    });
  }
  const manual = [...out];
  for (const p of ruled) {
    const batches = PE.estimateBatches(
      p.expiryRule,
      histories.filter((h) => h.pointId === p.id),
      manual.filter((m) => m.pointId === p.id),
      now
    );
    for (const b of batches) {
      out.push({
        ...b,
        estimated: true,
        expiryId: null,
        pointId: p.id,
        usedAmount: 0,
        remaining: b.amount,
        // Set when new activity would push the date back for the whole balance.
        extendBy: p.expiryRule.type === 'rolling' ? p.expiryRule.basis : null
      });
    }
  }
  return out.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
}

/**
 * What needs attention within 30 days. A point earned every day has an
 * estimated batch per day, so its estimates are merged into at most three
 * entries: already past, within 7 days, within 30 days. A merged entry is
 * dated by its first batch; `lastExpiryDate` is the last one.
 */
function expiringSoon(upcoming) {
  const out = [];
  const merged = new Map();
  for (const x of upcoming) {
    if (x.daysLeft > 30) continue;
    if (!x.estimated) { out.push(x); continue; }
    const key = `${x.pointId}:${x.daysLeft < 0 ? 'past' : (x.daysLeft <= 7 ? 'week' : 'month')}`;
    const m = merged.get(key);
    if (m) {
      m.amount = m.remaining = round2(m.amount + x.amount);
      m.lastExpiryDate = x.expiryDate;
    } else {
      const entry = { ...x, lastExpiryDate: x.expiryDate };
      merged.set(key, entry);
      out.push(entry);
    }
  }
  return out;
}

exports.monthFlows = monthFlows;
exports.expiringSoon = expiringSoon;
exports.upcomingExpiries = upcomingExpiries;
exports.pointToPublic = pointToPublic;

// GET /api/points
exports.list = V.ah(async (req, res) => {
  const points = await Point.findAll({ where: { userId: req.user.id }, order: [['createdAt', 'DESC']] });
  const [expiries, flows] = await Promise.all([upcomingExpiries(req.user.id, points), monthFlows(req.user.id)]);
  res.json(points.map((p) => {
    const next = expiries.find((x) => x.pointId === p.id);
    const f = flows.byPoint.get(p.id) || { earned: 0, spent: 0, adjusted: 0 };
    return pointToPublic(p, {
      monthEarned: round2(f.earned),
      monthSpent: round2(f.spent),
      monthNet: round2(f.earned - f.spent + f.adjusted),
      nextExpiry: next ? {
        id: next.expiryId,
        estimated: next.estimated,
        amount: next.amount,
        usedAmount: next.usedAmount,
        remaining: next.remaining,
        expiryDate: next.expiryDate,
        daysLeft: next.daysLeft
      } : null
    });
  }));
});

// GET /api/points/summary — the stats strip at the top of the points page
exports.summary = V.ah(async (req, res) => {
  const userId = req.user.id;
  const now = new Date();
  const today = E.startOfDay(now);
  const points = await Point.findAll({ where: { userId } });
  const [expiries, flows] = await Promise.all([upcomingExpiries(userId, points, now), monthFlows(userId, now)]);
  const byId = new Map(points.map((p) => [p.id, p]));

  const valued = points.filter((p) => p.valuePerPoint != null);
  const expiring = { within7: 0, within30: 0, overdue: 0, items: [] };
  for (const x of expiringSoon(expiries)) {
    const { remaining, daysLeft } = x;
    const point = byId.get(x.pointId);
    if (!point) continue;
    if (daysLeft < 0) expiring.overdue += remaining;
    else {
      expiring.within30 += remaining;
      if (daysLeft <= 7) expiring.within7 += remaining;
    }
    expiring.items.push({
      expiryId: x.expiryId,
      estimated: x.estimated,
      pointId: x.pointId,
      pointName: point.name,
      imageUrl: point.imageUrl,
      amount: x.amount,
      usedAmount: x.usedAmount,
      remaining,
      expiryDate: x.expiryDate,
      lastExpiryDate: x.lastExpiryDate || x.expiryDate,
      daysLeft,
      extendBy: x.extendBy || null
    });
  }
  expiring.within7 = round2(expiring.within7);
  expiring.within30 = round2(expiring.within30);
  expiring.overdue = round2(expiring.overdue);

  res.json({
    pointCount: points.length,
    totalBalance: round2(points.reduce((s, p) => s + Number(p.currentBalance), 0)),
    totalValue: valued.length ? round2(valued.reduce((s, p) => s + Number(p.currentBalance) * Number(p.valuePerPoint), 0)) : null,
    month: {
      key: E.formatDateOnly(today).slice(0, 7),
      earned: flows.earned,
      spent: flows.spent,
      adjusted: flows.adjusted,
      net: flows.net
    },
    expiring
  });
});

// GET /api/points/expiry-preview?rule=<JSON> — validates a rule and explains it
exports.previewExpiryRule = V.ah(async (req, res) => {
  const rule = PE.parseRule(req.query.rule);
  res.json({ rule, text: PE.describeRule(rule), ifEarnedToday: rule ? PE.expiryDateFor(rule, new Date()) : null });
});

const TREND_DAYS = { '30d': 30, '90d': 90, '1y': 365, all: null };

// GET /api/points/trend?range=30d|90d|1y|all&pointId=
// End-of-day balances: daily up to ~3 months, weekly up to ~2 years, then
// every 30 days. Starts at the first record when that is inside the range.
exports.trend = V.ah(async (req, res) => {
  const range = req.query.range || '90d';
  if (!Object.prototype.hasOwnProperty.call(TREND_DAYS, range)) throw V.httpError(400, 'INVALID_RANGE', 'range 必須是 30d / 90d / 1y / all');
  const points = req.query.pointId
    ? [await ownedPoint(req.user.id, req.query.pointId)]
    : await Point.findAll({ where: { userId: req.user.id } });
  const today = E.startOfDay(new Date());
  const rows = points.length ? await PointHistory.findAll({
    where: { pointId: { [Op.in]: points.map((p) => p.id) }, occurredAt: { [Op.lt]: E.addDays(today, 1) } },
    attributes: ['pointId', 'changeType', 'balanceAfter', 'occurredAt'],
    order: [['occurredAt', 'ASC'], ['id', 'ASC']],
    raw: true
  }) : [];
  if (!rows.length) return res.json({ range, stepDays: 1, from: null, to: null, change: 0, items: [] });

  const first = E.startOfDay(rows[0].occurredAt);
  const start = TREND_DAYS[range] == null ? first : E.addDays(today, -TREND_DAYS[range]);
  const from = start < first ? first : start;
  const total = E.daysBetween(from, today);
  const stepDays = total <= 92 ? 1 : (total <= 740 ? 7 : 30);
  const dates = [];
  for (let d = today; d > from; d = E.addDays(d, -stepDays)) dates.push(d);
  dates.push(from);
  dates.reverse();

  const vpp = new Map(points.filter((p) => p.valuePerPoint != null).map((p) => [p.id, Number(p.valuePerPoint)]));
  const balances = new Map();
  // Adding a point to the app isn't a gain: in the combined view a point that
  // starts with a stated balance counts at that level before its first record,
  // instead of making the total jump from zero.
  if (!req.query.pointId) {
    const seen = new Set();
    for (const r of rows) {
      if (seen.has(r.pointId)) continue;
      seen.add(r.pointId);
      if (r.changeType === 'set') balances.set(r.pointId, Number(r.balanceAfter));
    }
  }
  let i = 0;
  const items = dates.map((d) => {
    const end = E.addDays(d, 1);
    for (; i < rows.length && new Date(rows[i].occurredAt) < end; i++) balances.set(rows[i].pointId, Number(rows[i].balanceAfter));
    let balance = 0;
    let value = 0;
    for (const [id, b] of balances) {
      balance += b;
      value += b * (vpp.get(id) || 0);
    }
    return { date: E.formatDateOnly(d), balance: round2(balance), value: vpp.size ? round2(value) : null };
  });
  res.json({
    range,
    stepDays,
    from: items[0].date,
    to: items[items.length - 1].date,
    change: round2(items[items.length - 1].balance - items[0].balance),
    items
  });
});

// GET /api/points/:id
exports.get = V.ah(async (req, res) => {
  res.json(pointToPublic(await ownedPoint(req.user.id, req.params.id)));
});

// POST /api/points (multipart or JSON)
exports.create = V.ah(async (req, res) => {
  const b = req.body || {};
  const name = V.trimOrNull(b.name, 120);
  if (!name) throw V.httpError(400, 'NAME_REQUIRED', '請輸入點數名稱');
  const initial = V.numberOrNull(b.currentBalance, 'currentBalance', { min: 0, max: 1e12 }) || 0;
  const valuePerPoint = V.numberOrNull(b.valuePerPoint, 'valuePerPoint', { min: 0, max: 1e6 });
  const expiryRule = PE.parseRule(b.expiryRule);
  const imageUrl = req.file ? `/uploads/${req.file.filename}` : null;

  const point = await sequelize.transaction(async (t) => {
    const p = await Point.create({
      userId: req.user.id,
      name,
      issuer: V.trimOrNull(b.issuer, 120),
      imageUrl,
      color: pickColorFromName(name),
      valuePerPoint,
      expiryRule,
      note: V.trimOrNull(b.note, 5000),
      currentBalance: initial
    }, { transaction: t });
    if (initial !== 0) {
      await PointHistory.create({
        pointId: p.id,
        changeType: 'set',
        delta: initial,
        targetBalance: initial,
        balanceAfter: initial,
        occurredAt: new Date(),
        note: '初始建立'
      }, { transaction: t });
    }
    return p;
  });
  res.status(201).json(pointToPublic(point));
});

// PUT /api/points/:id  (metadata only — balance changes go through histories)
exports.update = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  const b = req.body || {};
  if (V.has(b, 'name')) {
    const name = V.trimOrNull(b.name, 120);
    if (!name) throw V.httpError(400, 'NAME_REQUIRED', '請輸入點數名稱');
    point.name = name;
  }
  if (V.has(b, 'issuer')) point.issuer = V.trimOrNull(b.issuer, 120);
  if (V.has(b, 'note')) point.note = V.trimOrNull(b.note, 5000);
  if (V.has(b, 'valuePerPoint')) point.valuePerPoint = V.numberOrNull(b.valuePerPoint, 'valuePerPoint', { min: 0, max: 1e6 });
  if (V.has(b, 'expiryRule')) point.expiryRule = PE.parseRule(b.expiryRule);
  if (req.file) {
    removeUpload(point.imageUrl);
    point.imageUrl = `/uploads/${req.file.filename}`;
  } else if (V.bool(b.removeImage)) {
    removeUpload(point.imageUrl);
    point.imageUrl = null;
  }
  await point.save();
  res.json(pointToPublic(point));
});

// DELETE /api/points/:id
exports.remove = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  removeUpload(point.imageUrl);
  await sequelize.transaction(async (t) => {
    const entries = await PointHistory.findAll({ where: { pointId: point.id }, attributes: ['id'], raw: true, transaction: t });
    await RewardReceipt.update({ pointHistoryId: null }, { where: { userId: req.user.id, pointHistoryId: entries.map((h) => h.id) }, transaction: t });
    await CashbackEvent.update({ pointId: null }, { where: { userId: req.user.id, pointId: point.id }, transaction: t });
    await PointHistory.destroy({ where: { pointId: point.id }, transaction: t });
    await PointExpiryUsage.destroy({ where: { pointId: point.id }, transaction: t });
    await PointExpiry.destroy({ where: { pointId: point.id }, transaction: t });
    await point.destroy({ transaction: t });
  });
  res.json({ ok: true });
});

// ---------- Histories ----------

function historyToPublic(h) {
  const o = typeof h.toJSON === 'function' ? h.toJSON() : h;
  return {
    ...o,
    delta: Number(o.delta),
    balanceAfter: Number(o.balanceAfter),
    targetBalance: o.targetBalance != null ? Number(o.targetBalance) : null
  };
}

// GET /api/points/:id/histories
exports.listHistories = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  const histories = await PointHistory.findAll({
    where: { pointId: point.id },
    order: [['occurredAt', 'DESC'], ['id', 'DESC']]
  });
  const buckets = new Map();
  const first = histories[histories.length - 1];
  for (const h of histories) {
    if (h === first && h.changeType === 'set') continue; // opening balance, not a change
    const key = monthKey(h.occurredAt);
    if (!buckets.has(key)) buckets.set(key, { period: key, earned: 0, spent: 0, net: 0 });
    const b = buckets.get(key);
    const d = Number(h.delta);
    if (h.changeType === 'earn') b.earned += d;
    else if (h.changeType === 'spend') b.spent += -d;
    b.net = round2(b.net + d); // includes 'set' corrections
    b.earned = round2(b.earned);
    b.spent = round2(b.spent);
  }
  const stats = Array.from(buckets.values()).sort((a, b) => b.period.localeCompare(a.period));
  res.json({ point: pointToPublic(point), histories: histories.map(historyToPublic), stats });
});

function parseChange(body, { partial }) {
  const out = {};
  if (!partial || V.has(body, 'changeType')) {
    if (!['set', 'earn', 'spend'].includes(body.changeType)) {
      throw V.httpError(400, 'INVALID_CHANGE_TYPE', 'changeType 必須是 set / earn / spend');
    }
    out.changeType = body.changeType;
  }
  if (!partial || V.has(body, 'amount')) {
    const amt = V.numberOrNull(body.amount, 'amount', { min: 0, max: 1e12 });
    if (amt == null) throw V.httpError(400, 'INVALID_AMOUNT', '請輸入數量');
    out.amount = amt;
  }
  if (!partial || V.has(body, 'occurredAt')) out.occurredAt = V.dateTimeOrNull(body.occurredAt, 'occurredAt') || new Date();
  if (!partial || V.has(body, 'note')) out.note = V.trimOrNull(body.note, 500);
  return out;
}

function applyAmount(h, type, amount) {
  h.changeType = type;
  if (type === 'set') {
    h.targetBalance = amount;
    h.delta = 0; // derived in recalc
  } else {
    h.targetBalance = null;
    h.delta = type === 'earn' ? amount : -amount;
  }
}

// POST /api/points/:id/histories   body: { changeType, amount, occurredAt?, note? }
exports.addHistory = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  const c = parseChange(req.body || {}, { partial: false });
  let created;
  const balance = await sequelize.transaction(async (t) => {
    const h = PointHistory.build({ pointId: point.id, occurredAt: c.occurredAt, note: c.note, balanceAfter: 0 });
    applyAmount(h, c.changeType, c.amount);
    created = await h.save({ transaction: t });
    return recalcPoint(point.id, t);
  });
  const fresh = await PointHistory.findByPk(created.id);
  res.status(201).json({ ok: true, history: historyToPublic(fresh), currentBalance: balance });
});

// PUT /api/points/:id/histories/:hid
exports.updateHistory = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  const h = await PointHistory.findOne({ where: { id: V.idParam(req.params.hid) || 0, pointId: point.id } });
  if (!h) throw V.httpError(404, 'HISTORY_NOT_FOUND', '找不到此筆紀錄');
  const c = parseChange(req.body || {}, { partial: true });
  const type = c.changeType || h.changeType;
  let amount = c.amount;
  if (amount == null) {
    amount = h.changeType === 'set'
      ? Number(h.targetBalance != null ? h.targetBalance : h.balanceAfter)
      : Math.abs(Number(h.delta));
  }
  const balance = await sequelize.transaction(async (t) => {
    applyAmount(h, type, amount);
    if (c.occurredAt) h.occurredAt = c.occurredAt;
    if (V.has(c, 'note')) h.note = c.note;
    await h.save({ transaction: t });
    await syncUsagesFromHistory(h, t);
    return recalcPoint(point.id, t);
  });
  const fresh = await PointHistory.findByPk(h.id);
  res.json({ ok: true, history: historyToPublic(fresh), currentBalance: balance });
});

// DELETE /api/points/:id/histories/:hid
exports.deleteHistory = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  const h = await PointHistory.findOne({ where: { id: V.idParam(req.params.hid) || 0, pointId: point.id } });
  if (!h) throw V.httpError(404, 'HISTORY_NOT_FOUND', '找不到此筆紀錄');
  const balance = await sequelize.transaction(async (t) => {
    await removeUsagesOfHistory(h.id, t);
    await RewardReceipt.update({ pointHistoryId: null }, { where: { userId: req.user.id, pointHistoryId: h.id }, transaction: t });
    await h.destroy({ transaction: t });
    return recalcPoint(point.id, t);
  });
  res.json({ ok: true, currentBalance: balance });
});

// ---------- Expiries ----------

function usageToPublic(u) {
  const o = typeof u.toJSON === 'function' ? u.toJSON() : u;
  return { ...o, amount: Number(o.amount) };
}

function expiryToPublic(x, today = E.startOfDay(new Date())) {
  const o = typeof x.toJSON === 'function' ? x.toJSON() : x;
  const out = {
    ...o,
    amount: Number(o.amount),
    usedAmount: Number(o.usedAmount || 0),
    remaining: expiryRemaining(o),
    daysLeft: E.daysBetween(today, E.parseDateOnly(o.expiryDate))
  };
  if (Array.isArray(o.usages)) out.usages = o.usages.map(usageToPublic);
  return out;
}

const usagesInclude = () => ({ model: PointExpiryUsage, as: 'usages', separate: true, order: [['usedAt', 'ASC'], ['id', 'ASC']] });

async function ownedExpiry(point, eid, opts = {}) {
  const row = await PointExpiry.findOne({ where: { id: V.idParam(eid) || 0, pointId: point.id }, ...opts });
  if (!row) throw V.httpError(404, 'EXPIRY_NOT_FOUND', '找不到此到期提醒');
  return row;
}

/**
 * Re-sums an expiry's usages into usedAmount. A batch that is used up is
 * dismissed automatically; one that gets usage back (a use deleted or
 * reduced) becomes active again.
 */
async function refreshExpiryUsage(expiryId, transaction) {
  const expiry = await PointExpiry.findByPk(expiryId, { transaction });
  if (!expiry) return null;
  const before = Number(expiry.usedAmount);
  const used = round2(await PointExpiryUsage.sum('amount', { where: { expiryId }, transaction }) || 0);
  expiry.usedAmount = used;
  if (expiryRemaining(expiry) <= 0) expiry.status = 'dismissed';
  else if (used < before && expiry.status === 'dismissed') expiry.status = 'active';
  if (expiry.changed()) await expiry.save({ transaction });
  return expiry;
}

/** Throws unless `amount` fits in what the expiry has left (ignoring `excludeUsage`). */
function assertFitsRemaining(expiry, amount, excludeUsage = 0) {
  const left = round2(expiryRemaining(expiry) + Number(excludeUsage || 0));
  if (amount > left + 0.001) {
    throw V.httpError(400, 'USAGE_EXCEEDS_REMAINING', `這批到期點數只剩 ${left} 點可使用`, { remaining: left });
  }
}

/** A spend history linked to an expiry usage was edited: keep the usage in step. */
async function syncUsagesFromHistory(h, transaction) {
  const usages = await PointExpiryUsage.findAll({ where: { historyId: h.id }, transaction });
  for (const u of usages) {
    if (h.changeType !== 'spend') {
      // No longer a spend → it no longer uses the expiring batch.
      await u.destroy({ transaction });
    } else {
      const amount = Math.abs(Number(h.delta));
      const expiry = await PointExpiry.findByPk(u.expiryId, { transaction, lock: transaction.LOCK.UPDATE });
      if (expiry) assertFitsRemaining(expiry, amount, u.amount);
      u.amount = amount;
      u.usedAt = h.occurredAt;
      if (u.changed()) await u.save({ transaction });
    }
    await refreshExpiryUsage(u.expiryId, transaction);
  }
}

async function removeUsagesOfHistory(historyId, transaction) {
  const usages = await PointExpiryUsage.findAll({ where: { historyId }, transaction });
  for (const u of usages) {
    await u.destroy({ transaction });
    await refreshExpiryUsage(u.expiryId, transaction);
  }
}

exports.listExpiries = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  const rows = await PointExpiry.findAll({ where: { pointId: point.id }, include: [usagesInclude()], order: [['expiryDate', 'ASC']] });
  res.json(rows.map((r) => expiryToPublic(r)));
});

// GET /api/points/:id/expiry-estimates — batches the point's rule predicts
exports.listEstimates = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  const all = await upcomingExpiries(req.user.id, [point]);
  res.json({
    rule: point.expiryRule,
    text: PE.describeRule(point.expiryRule),
    items: all.filter((x) => x.estimated).map(({ expiryDate, amount, daysLeft, earnedFrom, earnedTo, approximate, extendBy }) => (
      { expiryDate, amount, daysLeft, earnedFrom, earnedTo, approximate, extendBy }
    ))
  });
});

exports.addExpiry = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  const b = req.body || {};
  const amount = V.numberOrNull(b.amount, 'amount', { min: 0.01, max: 1e12 });
  const expiryDate = V.dateOnlyOrNull(b.expiryDate, 'expiryDate');
  if (amount == null || !expiryDate) throw V.httpError(400, 'AMOUNT_AND_DATE_REQUIRED', '請輸入到期數量與日期');
  const row = await PointExpiry.create({
    pointId: point.id,
    userId: req.user.id,
    amount,
    expiryDate,
    note: V.trimOrNull(b.note, 500)
  });
  res.status(201).json(expiryToPublic(row));
});

exports.updateExpiry = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  const row = await ownedExpiry(point, req.params.eid);
  const b = req.body || {};
  if (V.has(b, 'amount')) {
    const amount = V.numberOrNull(b.amount, 'amount', { min: 0.01, max: 1e12 });
    if (amount == null) throw V.httpError(400, 'INVALID_AMOUNT', '請輸入到期數量');
    if (amount < Number(row.usedAmount)) {
      throw V.httpError(400, 'AMOUNT_BELOW_USED', `已使用 ${Number(row.usedAmount)} 點，到期數量不能少於已使用的數量`);
    }
    row.amount = amount;
  }
  if (V.has(b, 'expiryDate')) {
    const d = V.dateOnlyOrNull(b.expiryDate, 'expiryDate');
    if (!d) throw V.httpError(400, 'INVALID_EXPIRY_DATE', '請輸入到期日期');
    row.expiryDate = d;
  }
  if (V.has(b, 'status')) {
    if (!['active', 'dismissed'].includes(b.status)) throw V.httpError(400, 'INVALID_STATUS', 'status 必須是 active 或 dismissed');
    row.status = b.status;
  }
  if (V.has(b, 'note')) row.note = V.trimOrNull(b.note, 500);
  await row.save();
  const fresh = await PointExpiry.findByPk(row.id, { include: [usagesInclude()] });
  res.json(expiryToPublic(fresh));
});

// Deleting a reminder drops its usage log; spend records it created stay in
// the timeline (the points were really used).
exports.deleteExpiry = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  const row = await ownedExpiry(point, req.params.eid);
  await sequelize.transaction(async (t) => {
    await PointExpiryUsage.destroy({ where: { expiryId: row.id }, transaction: t });
    await row.destroy({ transaction: t });
  });
  res.json({ ok: true });
});

// POST /api/points/:id/expiries/:eid/usages
//   body: { amount, usedAt?, note?, deductBalance? = true }
// Records using part (or all) of an expiring batch. With deductBalance the
// same amount is also recorded as a 'spend' in the point's timeline.
exports.addExpiryUsage = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  const { id: expiryId } = await ownedExpiry(point, req.params.eid);
  const b = req.body || {};
  const amount = V.numberOrNull(b.amount, 'amount', { min: 0.01, max: 1e12 });
  if (amount == null) throw V.httpError(400, 'INVALID_AMOUNT', '請輸入使用數量');
  const usedAt = V.dateTimeOrNull(b.usedAt, 'usedAt') || new Date();
  const note = V.trimOrNull(b.note, 500);
  const deduct = !V.has(b, 'deductBalance') || V.bool(b.deductBalance);

  let usageId;
  const balance = await sequelize.transaction(async (t) => {
    // Lock the batch so two quick submits can't both use the same remainder.
    const expiry = await PointExpiry.findByPk(expiryId, { transaction: t, lock: t.LOCK.UPDATE });
    assertFitsRemaining(expiry, amount);
    let historyId = null;
    if (deduct) {
      const h = await PointHistory.create({
        pointId: point.id,
        changeType: 'spend',
        delta: -amount,
        balanceAfter: 0,
        occurredAt: usedAt,
        note: note || `使用到期點數（${expiry.expiryDate} 到期）`
      }, { transaction: t });
      historyId = h.id;
    }
    const u = await PointExpiryUsage.create({
      expiryId: expiry.id, pointId: point.id, userId: req.user.id, amount, usedAt, historyId, note
    }, { transaction: t });
    usageId = u.id;
    await refreshExpiryUsage(expiry.id, t);
    return deduct ? recalcPoint(point.id, t) : Number(point.currentBalance);
  });

  const [usage, expiry] = await Promise.all([
    PointExpiryUsage.findByPk(usageId),
    PointExpiry.findByPk(expiryId, { include: [usagesInclude()] })
  ]);
  res.status(201).json({ ok: true, usage: usageToPublic(usage), expiry: expiryToPublic(expiry), currentBalance: balance });
});

// DELETE /api/points/:id/expiries/:eid/usages/:uid
// Also removes the 'spend' record it created, so the balance comes back.
exports.deleteExpiryUsage = V.ah(async (req, res) => {
  const point = await ownedPoint(req.user.id, req.params.id);
  const expiry = await ownedExpiry(point, req.params.eid);
  const usage = await PointExpiryUsage.findOne({ where: { id: V.idParam(req.params.uid) || 0, expiryId: expiry.id } });
  if (!usage) throw V.httpError(404, 'USAGE_NOT_FOUND', '找不到此筆使用紀錄');
  const balance = await sequelize.transaction(async (t) => {
    await usage.destroy({ transaction: t });
    if (usage.historyId) {
      await PointHistory.destroy({ where: { id: usage.historyId, pointId: point.id }, transaction: t });
    }
    await refreshExpiryUsage(expiry.id, t);
    return usage.historyId ? recalcPoint(point.id, t) : Number(point.currentBalance);
  });
  const fresh = await PointExpiry.findByPk(expiry.id, { include: [usagesInclude()] });
  res.json({ ok: true, expiry: expiryToPublic(fresh), currentBalance: balance });
});

// GET /api/expiries/alerts — every active expiry reminder across points
exports.listAlerts = V.ah(async (req, res) => {
  const rows = await PointExpiry.findAll({
    where: { userId: req.user.id, status: 'active' },
    include: [{ model: Point, as: 'point', attributes: ['id', 'name', 'issuer', 'imageUrl', 'color', 'currentBalance'] }],
    order: [['expiryDate', 'ASC']]
  });
  const today = E.startOfDay(new Date());
  res.json(rows.map((r) => expiryToPublic(r, today)));
});

exports.recalcPoint = recalcPoint;
exports.expiryRemaining = expiryRemaining;
