'use strict';

const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize, Card, CardPerk, PerkClaim, User } = require('../models');
const E = require('../services/rewardEngine');
const S = require('../services/perkSchedule');
const P = require('../services/perkService');
const { buildCalendar } = require('../services/perkCalendar');
const { tierLabel } = require('../services/cardTiers');
const V = require('../utils/validate');

const MAX_IMPORT = 200;
const CLAIM_STATUS = ['claimed', 'used', 'missed', 'skipped'];
const baseUrl = () => (process.env.BASE_URL || '').replace(/\/$/, '');
const absolute = (req, path) => `${req.protocol}://${req.get('host')}${baseUrl()}${path}`;

const oneOf = (v, list, field) => {
  if (v === undefined || v === null || v === '') return null;
  if (!list.includes(v)) throw V.httpError(400, `INVALID_${field.toUpperCase()}`, `${field} 必須是 ${list.join(' / ')}`);
  return v;
};

const TEXT = { detail: 5000, threshold: 300, quota: 120, prep: 500, note: 500 };

/** Validated column values for the fields present in `body`. */
function readFields(body) {
  const out = {};
  if (V.has(body, 'title')) {
    out.title = V.trimOrNull(body.title, 160);
    if (!out.title) throw V.httpError(400, 'TITLE_REQUIRED', '請輸入權益名稱');
  }
  for (const [k, max] of Object.entries(TEXT)) if (V.has(body, k)) out[k] = V.trimOrNull(body[k], max);
  if (V.has(body, 'category')) out.category = oneOf(body.category, Object.keys(P.CATEGORIES), 'category') || 'other';
  if (V.has(body, 'provider')) out.provider = oneOf(body.provider, ['network', 'bank'], 'provider') || 'network';
  if (V.has(body, 'useByRule')) out.useByRule = oneOf(body.useByRule, ['month_end'], 'useByRule');
  if (V.has(body, 'sourceKind')) out.sourceKind = oneOf(body.sourceKind, ['official', 'media'], 'sourceKind');
  if (V.has(body, 'openRule')) out.openRule = S.parseOpenRule(body.openRule);
  if (V.has(body, 'limits')) out.limits = S.parseLimits(body.limits);
  if (V.has(body, 'spendRule')) out.spendRule = S.parseSpendRule(body.spendRule);
  for (const k of ['startDate', 'endDate', 'verifiedAt']) if (V.has(body, k)) out[k] = V.dateOnlyOrNull(body[k], k);
  for (const k of ['bookUrl', 'sourceUrl']) if (V.has(body, k)) out[k] = V.urlOrNull(body[k], k);
  if (V.has(body, 'remind')) out.remind = V.bool(body.remind);
  if (V.has(body, 'valuePerUse')) out.valuePerUse = V.numberOrNull(body.valuePerUse, 'valuePerUse', { min: 0, max: 1e7 });
  if (V.has(body, 'remindMinutes')) out.remindMinutes = V.intOrNull(body.remindMinutes, 'remindMinutes', { min: 1, max: 10080 }) ?? 10;
  if (V.has(body, 'keywords')) out.keywords = E.parseMerchantKeywords(body.keywords).join('\n').slice(0, 2000) || null;
  return out;
}

function checkPeriod(p) {
  if (p.startDate && p.endDate && p.startDate > p.endDate) throw V.httpError(400, 'INVALID_PERIOD', '結束日不可早於開始日');
}

/** Card ids from `cardIds` or, for machine callers, `cards` (names or aliases). */
async function readCardIds(userId, body) {
  const byId = V.has(body, 'cardIds');
  if (!byId && !V.has(body, 'cards')) return undefined;
  const mine = await Card.findAll({ where: { userId }, attributes: ['id', 'name', 'aliases'] });
  if (byId) {
    const ids = V.parseIdArray(body.cardIds);
    if (ids.some((id) => !mine.some((c) => c.id === id))) throw V.httpError(400, 'INVALID_CARD', '找不到指定的卡片');
    return ids;
  }
  const names = Array.isArray(body.cards) ? body.cards : [body.cards];
  return names.filter(Boolean).map((name) => {
    const key = E.normalizeForMatch(name);
    const hits = mine.filter((c) => [c.name, ...E.parseMerchantKeywords(c.aliases)].some((n) => E.normalizeForMatch(n) === key));
    if (hits.length !== 1) {
      throw V.httpError(422, 'CARD_NOT_FOUND', `找不到名稱為「${name}」的卡片，請用卡片名稱或別名`, { knownCards: mine.map((c) => c.name).sort() });
    }
    return hits[0].id;
  });
}

async function findPerk(userId, where) {
  const row = await CardPerk.findOne({ where: { ...where, userId } });
  if (!row) throw V.httpError(404, 'NOT_FOUND', '找不到此權益');
  return row;
}
const loadOne = async (userId, id) => (await P.loadPerks(userId, { withSpend: true, where: { id } }))[0];

async function createPerk(userId, body) {
  const fields = readFields(body);
  if (!fields.title) throw V.httpError(400, 'TITLE_REQUIRED', '請輸入權益名稱');
  checkPeriod(fields);
  const cardIds = (await readCardIds(userId, body)) || [];
  const externalRef = V.trimOrNull(body.externalRef, 120);
  return sequelize.transaction(async (transaction) => {
    const row = await CardPerk.create({ ...fields, userId, externalRef }, { transaction });
    await row.setCards(cardIds, { transaction });
    return row;
  });
}

async function updatePerk(userId, row, body) {
  const fields = readFields(body);
  checkPeriod({ startDate: row.startDate, endDate: row.endDate, ...fields });
  const cardIds = await readCardIds(userId, body);
  await sequelize.transaction(async (transaction) => {
    await row.update(fields, { transaction });
    if (cardIds) await row.setCards(cardIds, { transaction });
  });
}

// ─── Perks ───

/** Everything the perks page shows; also the external API's payload. */
async function overview(userId, now = new Date()) {
  const perks = await P.loadPerks(userId, { now, withSpend: true });
  const live = perks.filter((p) => p.phase !== 'ended');
  return {
    generatedAt: now.toISOString(),
    openings: P.openingGroups(live, now, E.addDays(E.startOfDay(now), 45)),
    awaitingResult: P.openingGroups(live, E.addDays(now, -P.RESULT_WINDOW_DAYS), now).reverse(),
    pending: P.pendingClaims(perks, now),
    perks
  };
}

exports.list = V.ah(async (req, res) => { res.json(await overview(req.user.id)); });

exports.get = V.ah(async (req, res) => {
  await findPerk(req.user.id, { id: V.idParam(req.params.id) });
  res.json(await loadOne(req.user.id, V.idParam(req.params.id)));
});

exports.create = V.ah(async (req, res) => {
  const row = await createPerk(req.user.id, req.body || {});
  res.status(201).json(await loadOne(req.user.id, row.id));
});

exports.update = V.ah(async (req, res) => {
  const row = await findPerk(req.user.id, { id: V.idParam(req.params.id) });
  await updatePerk(req.user.id, row, req.body || {});
  res.json(await loadOne(req.user.id, row.id));
});

exports.remove = V.ah(async (req, res) => {
  await (await findPerk(req.user.id, { id: V.idParam(req.params.id) })).destroy();
  res.json({ ok: true });
});

// ─── Catalogue ───

exports.catalog = V.ah(async (req, res) => { res.json(await P.offersFor(req.user.id)); });

/** Adds the chosen catalogue items; ones the user already has are left untouched. */
exports.addFromCatalog = V.ah(async (req, res) => {
  const refs = new Set(Array.isArray(req.body && req.body.refs) ? req.body.refs.map(String) : []);
  if (!refs.size) throw V.httpError(400, 'REFS_REQUIRED', '請選擇要加入的權益');
  const { packs } = await P.offersFor(req.user.id);
  let added = 0;
  await sequelize.transaction(async (transaction) => {
    for (const pack of packs) {
      for (const item of pack.items.filter((i) => refs.has(i.externalRef) && !i.added)) {
        const row = await CardPerk.create({ ...item, userId: req.user.id }, { transaction });
        await row.setCards(pack.cards.map((c) => c.id), { transaction });
        added += 1;
      }
    }
  });
  res.status(201).json({ added });
});

// ─── Results and uses ───

/** One opening has one result, so recording it again changes that result. */
async function recordClaim(userId, perkId, body, now = new Date()) {
  const perk = (await P.loadPerks(userId, { now, where: { id: perkId } }))[0];
  if (!perk) throw V.httpError(404, 'NOT_FOUND', '找不到此權益');
  const status = oneOf(body.status, CLAIM_STATUS, 'status') || 'claimed';
  const openAt = V.dateTimeOrNull(body.openAt, 'openAt');
  if (openAt) {
    if (!S.openingsBetween(perk, openAt, new Date(openAt.getTime() + 1)).length) throw V.httpError(400, 'INVALID_OPEN_AT', '這項權益在這個時間沒有開放');
    if (openAt > now && status !== 'skipped') throw V.httpError(400, 'NOT_OPEN_YET', '還沒開放，開放後才能記錄結果');
  }
  const claimedAt = V.dateTimeOrNull(body.claimedAt, 'claimedAt') || openAt || now;
  const fields = {
    status,
    openAt,
    claimedAt,
    quantity: V.intOrNull(body.quantity, 'quantity', { min: 1, max: 999 }) || 1,
    usedAt: status === 'used' ? V.dateTimeOrNull(body.usedAt, 'usedAt') || claimedAt : null,
    useBy: V.has(body, 'useBy') ? V.dateOnlyOrNull(body.useBy, 'useBy') : S.useByFor(perk, claimedAt),
    note: V.trimOrNull(body.note, 300)
  };
  const existing = openAt && perk.claims.find((c) => c.openAt && new Date(c.openAt).getTime() === openAt.getTime());
  if (existing) return PerkClaim.findByPk(existing.id).then((row) => row.update(fields));
  return PerkClaim.create({ ...fields, perkId, userId });
}

exports.addClaim = V.ah(async (req, res) => {
  const id = V.idParam(req.params.id);
  await recordClaim(req.user.id, id, req.body || {});
  res.status(201).json(await loadOne(req.user.id, id));
});

async function findClaim(req) {
  const row = await PerkClaim.findOne({ where: { id: V.idParam(req.params.cid), perkId: V.idParam(req.params.id), userId: req.user.id } });
  if (!row) throw V.httpError(404, 'CLAIM_NOT_FOUND', '找不到此紀錄');
  return row;
}

exports.updateClaim = V.ah(async (req, res) => {
  const row = await findClaim(req);
  const b = req.body || {};
  if (V.has(b, 'status')) {
    row.status = oneOf(b.status, CLAIM_STATUS, 'status') || row.status;
    row.usedAt = row.status === 'used' ? row.usedAt || new Date() : null;
  }
  if (V.has(b, 'usedAt') && row.status === 'used') row.usedAt = V.dateTimeOrNull(b.usedAt, 'usedAt') || row.usedAt;
  if (V.has(b, 'claimedAt')) row.claimedAt = V.dateTimeOrNull(b.claimedAt, 'claimedAt') || row.claimedAt;
  if (V.has(b, 'quantity')) row.quantity = V.intOrNull(b.quantity, 'quantity', { min: 1, max: 999 }) || 1;
  if (V.has(b, 'useBy')) row.useBy = V.dateOnlyOrNull(b.useBy, 'useBy');
  if (V.has(b, 'note')) row.note = V.trimOrNull(b.note, 300);
  await row.save();
  res.json(await loadOne(req.user.id, row.perkId));
});

exports.removeClaim = V.ah(async (req, res) => {
  const row = await findClaim(req);
  await row.destroy();
  res.json(await loadOne(req.user.id, row.perkId));
});

// ─── Sync with other tools ───

/** Creates or updates perks by externalRef; bad entries are reported, not fatal. */
async function importPerks(userId, body) {
  const list = Array.isArray(body) ? body : body && body.perks;
  if (!Array.isArray(list) || !list.length) throw V.httpError(400, 'PERKS_REQUIRED', '內容需為 { "perks": [ ... ] }');
  if (list.length > MAX_IMPORT) throw V.httpError(413, 'BATCH_TOO_LARGE', `單次最多 ${MAX_IMPORT} 項`);
  const results = [];
  for (let index = 0; index < list.length; index++) {
    const b = list[index];
    try {
      if (!b || typeof b !== 'object' || Array.isArray(b)) throw V.httpError(400, 'INVALID_PERK', '每一項都需為物件');
      const externalRef = V.trimOrNull(b.externalRef, 120);
      if (!externalRef) throw V.httpError(400, 'EXTERNAL_REF_REQUIRED', '每一項都需有 externalRef，之後才能更新同一筆');
      const row = await CardPerk.findOne({ where: { userId, externalRef } });
      if (row) await updatePerk(userId, row, b);
      const saved = row || await createPerk(userId, b);
      results.push({ index, status: row ? 'updated' : 'created', id: saved.id, externalRef, title: saved.title });
    } catch (err) {
      if (!err.expose) throw err;
      results.push({ index, status: 'error', error: err.code, message: err.message, ...(err.extra || {}) });
    }
  }
  const count = (s) => results.filter((r) => r.status === s).length;
  return { created: count('created'), updated: count('updated'), errors: count('error'), results };
}

exports.importPerks = V.ah(async (req, res) => { res.json(await importPerks(req.user.id, req.body)); });

/** Reports a result by externalRef, so a helper that has no ids can do it. */
exports.ingestClaim = V.ah(async (req, res) => {
  const b = req.body || {};
  const externalRef = V.trimOrNull(b.externalRef, 120);
  if (!externalRef) throw V.httpError(400, 'EXTERNAL_REF_REQUIRED', '請提供權益的 externalRef');
  const perk = await findPerk(req.user.id, { externalRef });
  await recordClaim(req.user.id, perk.id, b);
  res.status(201).json(toExternal(await loadOne(req.user.id, perk.id)));
});

function toExternal(p) {
  return {
    id: p.id, externalRef: p.externalRef, title: p.title, category: p.category, provider: p.provider, cards: p.cards.map((c) => c.name),
    detail: p.detail, threshold: p.threshold, quota: p.quota, prep: p.prep, openRule: p.openRule, openText: p.openText, nextOpenAt: p.nextOpenAt,
    limits: p.limits, usage: p.usage, exhausted: p.exhausted, spendRule: p.spendRule, spend: p.spend || null,
    startDate: p.startDate, endDate: p.endDate, phase: p.phase, remind: p.remind, remindMinutes: p.remindMinutes,
    bookUrl: p.bookUrl, sourceUrl: p.sourceUrl, sourceKind: p.sourceKind, verifiedAt: p.verifiedAt, note: p.note, valuePerUse: p.valuePerUse,
    claims: p.claims.map((c) => ({ id: c.id, status: c.status, openAt: c.openAt, claimedAt: c.claimedAt, usedAt: c.usedAt, useBy: c.useBy, quantity: c.quantity, note: c.note }))
  };
}
exports.toExternal = toExternal;

const DAY = ['日', '一', '二', '三', '四', '五', '六'];
const stamp = (iso) => {
  const d = new Date(iso);
  return `${E.formatDateOnly(d)}（${DAY[d.getDay()]}）${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Plain-text snapshot to paste into a Claude chat, plus how to hand updates back. */
exports.brief = V.ah(async (req, res) => {
  const o = await overview(req.user.id);
  const live = o.perks.filter((p) => p.phase !== 'ended');
  const cards = await Card.findAll({ where: { userId: req.user.id, archivedAt: null, tier: { [Op.ne]: null } }, order: [['name', 'ASC']] });
  const left = (p) => p.usage.map((u) => ({ day: '今天', month: '本月', year: '今年', total: '總共' }[u.per] + `剩 ${u.remaining}/${u.count} 次`)).join('、');
  const lines = [
    `我的卡片權益現況（MyCashback，${stamp(o.generatedAt)}）`, '',
    '【卡片】', ...cards.map((c) => `- ${c.name}：${tierLabel(c.network, c.tier)}`), '',
    '【接下來的開放時間】',
    ...(o.openings.length ? o.openings.slice(0, 20).map((g) => `- ${stamp(g.openAt)}：${g.perks.map((p) => p.title).join('、')}`) : ['- 沒有']), '',
    '【已搶到、還沒用】', ...(o.pending.length ? o.pending.map((c) => `- ${c.perk.title}${c.useBy ? `，${c.useBy} 前用完` : ''}`) : ['- 沒有']), '',
    '【全部權益】', ...live.map((p) => `- [${p.externalRef || p.id}] ${p.title}${p.usage.length ? `：${left(p)}` : ''}${p.spend ? `，消費門檻${p.spend.met ? '已達成' : `未達成${p.spend.nextClosed ? '' : `（本月再刷 ${p.spend.nextRemaining.toLocaleString('en-US')} 元，下月可用）`}`}` : ''}`), '',
    '權益有新增或異動時，請整理成下面的 JSON 給我，我會貼回 MyCashback（同一個 externalRef 會更新同一筆，只需要寫有變動的欄位）：',
    JSON.stringify({
      perks: [{
        externalRef: 'jcb-eternity-2027:example', title: '權益名稱', category: Object.keys(P.CATEGORIES).join(' | '), cards: [cards.length ? cards[0].name : '卡片名稱'],
        openRule: { days: [1], time: '00:00', from: '2027-02-01', dates: ['2027-01-04T10:00'] }, limits: [{ count: 1, per: 'day | month | year | total' }],
        threshold: '使用條件', quota: '300 次/月', prep: '開搶前要準備的事', startDate: '2027-01-01', endDate: '2027-12-31',
        bookUrl: 'https://…', sourceUrl: 'https://…', sourceKind: 'official | media', verifiedAt: '2026-12-31'
      }]
    }, null, 2)
  ];
  res.json({ text: lines.join('\n') });
});

// ─── Calendar feed ───

const feedUrl = (req, token) => (token ? absolute(req, `/api/calendar/perks/${token}.ics`) : null);
exports.getCalendar = V.ah(async (req, res) => {
  const u = await User.findByPk(req.user.id);
  res.json({ url: feedUrl(req, u.calendarToken) });
});
/** Turns the feed on, or replaces its address so the old one stops working. */
exports.resetCalendar = V.ah(async (req, res) => {
  const calendarToken = crypto.randomBytes(24).toString('hex');
  await User.update({ calendarToken }, { where: { id: req.user.id } });
  res.status(201).json({ url: feedUrl(req, calendarToken) });
});
exports.removeCalendar = V.ah(async (req, res) => {
  await User.update({ calendarToken: null }, { where: { id: req.user.id } });
  res.json({ ok: true });
});
exports.calendarFeed = V.ah(async (req, res) => {
  const token = String(req.params.token || '');
  const user = /^[0-9a-f]{48}$/.test(token) ? await User.findOne({ where: { calendarToken: token } }) : null;
  if (!user) throw V.httpError(404, 'NOT_FOUND', '行事曆網址無效或已停用');
  const perks = (await P.loadPerks(user.id)).filter((p) => p.phase !== 'ended');
  res.set('Cache-Control', 'private, max-age=0, no-cache');
  res.type('text/calendar; charset=utf-8').send(buildCalendar(perks, { pageUrl: absolute(req, '/perks') }));
});

exports.overview = overview;
