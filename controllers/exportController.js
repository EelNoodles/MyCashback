'use strict';

/** Take-your-data-with-you downloads. Secrets (full card numbers, keys, tokens) never leave. */

const models = require('../models');
const svc = require('../services/cashbackCycleService');
const E = require('../services/rewardEngine');
const { loadEvents } = require('../services/spendInsights');
const { listWhere, txnInclude } = require('./transactionController');
const V = require('../utils/validate');

const MAX_ROWS = 50000;

/** Quotes a cell; text a spreadsheet would run as a formula gets a leading '. */
function cell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return String(v);
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const pad = (n) => String(n).padStart(2, '0');
const stamp = (at) => { const d = new Date(at); return `${E.formatDateOnly(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const attach = (res, name, type) => res.type(type).set('Content-Disposition', `attachment; filename="${name}"`).set('Cache-Control', 'no-store');

// GET /api/export/transactions.csv — takes the same filters as GET /api/transactions
exports.transactionsCsv = V.ah(async (req, res) => {
  const rows = (await models.CardTransaction.findAll({
    where: listWhere(req.user.id, req.query), include: txnInclude(), order: [['transactionAt', 'DESC'], ['id', 'DESC']], limit: MAX_ROWS
  })).map((r) => r.toJSON());
  const ledger = await svc.rewardLedger(req.user.id, await loadEvents(req.user.id), rows);
  const lines = [['時間', '卡片', '末四碼', '支付方式', '金額', '商家 / 備註', '估計回饋（元）', '回饋活動', '來源', '外部編號']];
  for (const t of rows) {
    const earned = ledger.get(t.id);
    lines.push([
      stamp(t.transactionAt), t.card && t.card.name, t.card && t.card.lastFour, t.paymentMethod ? t.paymentMethod.name : '直接刷卡', Number(t.amount), t.note,
      Math.round(earned.reduce((n, x) => n + x.reward * E.unitValue(x.event), 0) * 100) / 100, earned.map((x) => x.event.title).join('、'),
      t.source === 'api' ? '外部回報' : '手動', t.externalRef
    ]);
  }
  // The BOM makes Excel read it as UTF-8.
  attach(res, `mycashback-transactions-${E.todayDateOnly()}.csv`, 'text/csv').send(`\ufeff${lines.map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`);
});

// GET /api/export/backup.json — everything the user entered
exports.backup = V.ah(async (req, res) => {
  const where = { userId: req.user.id };
  const all = (model, options = {}) => model.findAll({ where, order: [['id', 'ASC']], ...options }).then((rows) => rows.map((r) => r.toJSON()));
  const ids = (as, model) => ({ model, as, attributes: ['id'], through: { attributes: [] } });
  const [cards, paymentMethods, events, transactions, receipts, points, perks] = await Promise.all([
    all(models.Card, { attributes: { exclude: ['pan'] } }),
    all(models.PaymentMethod),
    all(models.CashbackEvent, { include: [ids('cards', models.Card), ids('paymentMethods', models.PaymentMethod)] }),
    all(models.CardTransaction),
    all(models.RewardReceipt),
    all(models.Point, {
      include: [{ model: models.PointHistory, as: 'histories' }, { model: models.PointExpiry, as: 'expiries', include: [{ model: models.PointExpiryUsage, as: 'usages' }] }]
    }),
    all(models.CardPerk, { include: [ids('cards', models.Card), { model: models.PerkClaim, as: 'claims' }] })
  ]);
  attach(res, `mycashback-backup-${E.todayDateOnly()}.json`, 'application/json')
    .send(JSON.stringify({ app: 'MyCashback', format: 1, exportedAt: new Date().toISOString(), cards, paymentMethods, events, transactions, receipts, points, perks }, null, 2));
});
