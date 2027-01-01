'use strict';

/**
 * Remote MCP server, so Claude can read and update this app as a custom
 * connector: Streamable HTTP without sessions, one JSON answer per request.
 * Authenticated by the same API keys as /api/external; a key's scope decides
 * which tools exist for it.
 *
 * Tools run the app's own HTTP handlers, so validation and results are the
 * same as on the web.
 */

const { allows } = require('../middleware/apiKeyAuth');
const { CATEGORIES } = require('../services/perkService');
const V = require('../utils/validate');
const E = require('../services/rewardEngine');
const logger = require('../config/logger');
const external = require('./externalController');
const txns = require('./transactionController');
const perks = require('./perkController');
const points = require('./pointController');
const { Point } = require('../models');
const pkg = require('../package.json');

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const INSTRUCTIONS = 'MyCashback 是使用者管理信用卡回饋、卡片權益與點數的工具，也是卡片與支付方式清單的唯一來源。'
  + '回答刷哪張、還剩多少回饋或權益次數時，請用這裡的資料，不要用記憶推測。金額單位為新台幣，時間為台灣時間（UTC+8）。'
  + '寫入前先用 list_cards_and_payments 或 list_perks 取得正確的名稱或 externalRef；只在使用者要求時寫入。';

const s = (description, extra = {}) => ({ type: 'string', description, ...extra });
const n = (description, extra = {}) => ({ type: 'number', description, ...extra });
const b = (description) => ({ type: 'boolean', description });
const input = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const ISO = '台灣時間請加 +08:00，例如 2027-01-15T12:30:00+08:00';

/** Runs an Express handler for this caller and returns its JSON. */
function call(handler, req, { query = {}, body = {}, params = {} } = {}) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      set() { return this; },
      status(code) { this.statusCode = code; return this; },
      json(data) { if (this.statusCode >= 400) reject(V.httpError(this.statusCode, data.error, data.message, data)); else resolve(data); }
    };
    handler(Object.assign(Object.create(req), { query, body, params }), res, reject);
  });
}

const perkItem = {
  type: 'object',
  required: ['externalRef'],
  properties: {
    externalRef: s('這項權益的固定識別碼；相同者更新，只需帶有變動的欄位'),
    title: s('名稱（新增時必填）'),
    category: s('分類', { enum: Object.keys(CATEGORIES) }),
    provider: s('network=發卡組織、bank=發卡銀行', { enum: ['network', 'bank'] }),
    cards: { type: 'array', items: { type: 'string' }, description: '卡片名稱或別名' },
    detail: s('說明'), threshold: s('使用條件'), quota: s('名額，例如 300 次/月'), prep: s('開搶前要準備的事'), note: s('備註'),
    openRule: { type: 'object', description: '開放登錄時間：{ days:[1,11,21], time:"10:30", from, until } 或 { weekday:1-7, time }，也可加 dates:["2027-01-04T10:30"]' },
    limits: { type: 'array', items: { type: 'object' }, description: '次數上限：[{ count, per: "day"|"month"|"year"|"total" }]' },
    spendRule: { type: 'array', items: { type: 'object' }, description: '消費門檻（擇一達成）：[{ months, amount }]' },
    startDate: s('開始日 YYYY-MM-DD'), endDate: s('結束日 YYYY-MM-DD'),
    bookUrl: s('登錄或預約網址'), sourceUrl: s('資料來源網址'),
    sourceKind: s('official=官方頁面、media=媒體或部落格', { enum: ['official', 'media'] }), verifiedAt: s('查核日 YYYY-MM-DD'),
    valuePerUse: n('每用一次約值多少元')
  }
};

const TOOLS = [
  {
    name: 'list_cards_and_payments', title: '卡片與支付方式清單', scope: 'lists',
    description: '列出使用中的卡片（含等級、末四碼、結帳日、別名）與支付方式。不含完整卡號。',
    inputSchema: input({ archived: b('也列出已停用的') }),
    run: (req, a) => call(external.lists, req, { query: { archived: a.archived ? '1' : '', usage: allows(req.apiKey, 'read') ? '1' : '' } })
  },
  {
    name: 'recommend_card', title: '這筆刷哪張', scope: 'read',
    description: '依目前活動、已用額度、門檻與商家限制，算出一筆消費用哪張卡、哪種支付回饋最多；金額大時也會建議拆成幾筆。',
    inputSchema: input({ amount: n('消費金額（元）'), merchant: s('商家名稱，會影響限定或排除商家的活動'), paymentMethod: s('限定支付方式名稱；直接刷卡填 none'), at: s(`消費時間，預設現在。${ISO}`) }, ['amount']),
    run: async (req, a) => {
      const query = { amount: a.amount, merchant: a.merchant, at: a.at, limit: 5 };
      if (a.paymentMethod === 'none') query.paymentMethodId = 'none';
      else if (a.paymentMethod) query.paymentMethodId = (await txns.resolvePaymentMethod(req.user.id, { paymentMethodName: a.paymentMethod })).id;
      return call(external.recommend, req, { query });
    }
  },
  {
    name: 'best_cards_for_usual_shops', title: '常去店家刷哪張', scope: 'read',
    description: '從近 180 天的交易找出常去的店，列出每家現在最划算的刷法，以及平常刷的那張差多少。',
    inputSchema: input(), run: (req) => call(external.cheatsheet, req)
  },
  {
    name: 'get_overview', title: '總覽與待辦', scope: 'read',
    description: '本月消費、本期可拿與已拿回饋、點數，以及需要注意的事（快到期、未登錄、繳款日、免年費還差多少、權益開搶）。',
    inputSchema: input(), run: (req) => call(external.summary, req)
  },
  {
    name: 'list_perks', title: '卡片權益', scope: 'read',
    description: '卡片權益的開放時間、剩餘次數、消費門檻達成狀況，以及已搶到還沒用的項目。',
    inputSchema: input(), run: (req) => call(external.listPerks, req)
  },
  {
    name: 'list_campaigns', title: '回饋活動', scope: 'read',
    description: '回饋活動的比例、上限、門檻、綁定的卡與支付，以及本期已用多少、還能刷多少。',
    inputSchema: input({ status: s('預設 active（未結束，含即將開始）', { enum: ['active', 'ongoing', 'upcoming', 'expired', 'all'] }), q: s('關鍵字') }),
    run: (req, a) => call(external.listEvents, req, { query: a })
  },
  {
    name: 'list_transactions', title: '交易紀錄', scope: 'read', description: '查詢刷卡交易，新的在前。',
    inputSchema: input({ from: s(`起（含）。${ISO}`), to: s(`迄（含）。${ISO}`), q: s('關鍵字：商家、卡片、支付方式'), page: n('頁碼，從 1 開始'), pageSize: n('每頁筆數，最多 100') }),
    run: (req, a) => call(external.listTransactions, req, { query: { ...a, pageSize: Math.min(100, a.pageSize || 30) } })
  },
  {
    name: 'review_cards', title: '卡片健檢', scope: 'read',
    description: '近 12 個月每張卡的消費、回饋、權益價值、年費與淨賺，免年費還差多少，以及帳單與繳款日。用來判斷一張卡值不值得留。',
    inputSchema: input(), run: (req) => call(external.cardReview, req)
  },
  {
    name: 'list_points', title: '點數', scope: 'read', description: '各種點數的餘額、每點價值與到期日。',
    inputSchema: input(), run: (req) => call(external.listPoints, req)
  },
  {
    name: 'add_transaction', title: '記一筆交易', scope: 'full',
    description: '新增一筆刷卡交易，回傳這筆拿到多少回饋。帶 externalRef 時，重送同一筆不會重複建立。',
    inputSchema: input({ card: s('卡片名稱或別名'), paymentMethod: s('支付方式名稱；直接刷卡就省略'), amount: n('金額（元）'), at: s(`消費時間，預設現在。${ISO}`), merchant: s('商家或備註'), externalRef: s('這筆的唯一識別碼') }, ['card', 'amount']),
    run: (req, a) => call(txns.ingest, req, { body: { cardName: a.card, paymentMethodName: a.paymentMethod, amount: a.amount, transactionAt: a.at, note: a.merchant, externalRef: a.externalRef } })
  },
  {
    name: 'save_perks', title: '新增或更新權益', scope: 'full', idempotent: true,
    description: '依 externalRef 新增或更新卡片權益。查到官方頁面的請把 sourceKind 填 official 並附 sourceUrl。',
    inputSchema: input({ perks: { type: 'array', items: perkItem, minItems: 1, maxItems: 200 } }, ['perks']),
    run: (req, a) => call(perks.importPerks, req, { body: a })
  },
  {
    name: 'record_perk_result', title: '回報權益結果', scope: 'full',
    description: '記錄某項權益搶到、已使用、沒搶到或這次不搶。claimed 與 used 會佔用次數。',
    inputSchema: input({
      externalRef: s('權益的 externalRef'), status: s('結果', { enum: ['claimed', 'used', 'missed', 'skipped'] }),
      openAt: s(`對應哪一次開放時間。${ISO}`), useBy: s('使用期限 YYYY-MM-DD'), quantity: n('次數，預設 1'), note: s('備註')
    }, ['externalRef', 'status']),
    run: (req, a) => call(perks.ingestClaim, req, { body: a })
  },
  {
    name: 'update_points', title: '更新點數', scope: 'full',
    description: '記錄點數變動：earn=獲得、spend=使用、set=把餘額改成這個數字。',
    inputSchema: input({ point: s('點數名稱'), change: s('變動方式', { enum: ['earn', 'spend', 'set'] }), amount: n('點數'), at: s(`發生時間，預設現在。${ISO}`), note: s('備註') }, ['point', 'change', 'amount']),
    run: async (req, a) => {
      const mine = await Point.findAll({ where: { userId: req.user.id }, attributes: ['id', 'name'] });
      const hits = mine.filter((p) => E.normalizeForMatch(p.name) === E.normalizeForMatch(a.point));
      if (hits.length !== 1) throw V.httpError(422, 'POINT_NOT_FOUND', `找不到名稱為「${a.point}」的點數`, { knownPoints: mine.map((p) => p.name) });
      return call(points.addHistory, req, { params: { id: hits[0].id }, body: { changeType: a.change, amount: a.amount, occurredAt: a.at, note: a.note } });
    }
  }
];

const describe = ({ name, title, description, inputSchema, scope, idempotent }) => ({
  name, title, description, inputSchema,
  annotations: { title, readOnlyHint: scope !== 'full', destructiveHint: false, idempotentHint: scope !== 'full' || !!idempotent, openWorldHint: false }
});

/** JSON without the empty fields, which only cost the model context. */
const compact = (data) => JSON.stringify(data, (k, v) => (v === null || v === '' || (Array.isArray(v) && !v.length) ? undefined : v));

async function callTool(req, { name, arguments: args = {} }) {
  const tool = TOOLS.find((t) => t.name === name && allows(req.apiKey, t.scope));
  if (!tool) return null;
  try {
    const missing = tool.inputSchema.required.filter((k) => args[k] === undefined || args[k] === null || args[k] === '');
    if (missing.length) throw V.httpError(400, 'MISSING_ARGUMENT', `缺少參數：${missing.join('、')}`);
    return { content: [{ type: 'text', text: compact(await tool.run(req, args)) }], isError: false };
  } catch (err) {
    if (!err.expose) logger.error('MCP tool failed', { tool: name, err: err.stack || err.message });
    const body = err.expose ? { error: err.code, message: err.message, ...(err.extra || {}) } : { error: 'INTERNAL_ERROR', message: '伺服器發生錯誤，請稍後再試' };
    return { content: [{ type: 'text', text: compact(body) }], isError: true };
  }
}

const isRequest = (m) => m && typeof m === 'object' && !Array.isArray(m) && m.jsonrpc === '2.0' && typeof m.method === 'string';

/** Answer to one JSON-RPC message, or null for a notification. */
async function answer(req, m) {
  const fail = (code, message) => ({ jsonrpc: '2.0', id: (m && m.id) ?? null, error: { code, message } });
  if (!isRequest(m)) return fail(-32600, 'Invalid Request');
  if (m.id === undefined) return null;
  const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
  const params = m.params || {};
  switch (m.method) {
    case 'initialize':
      return ok({
        protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'mycashback', title: 'MyCashback 回饋管家', version: pkg.version },
        instructions: INSTRUCTIONS
      });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS.filter((t) => allows(req.apiKey, t.scope)).map(describe) });
    case 'tools/call': {
      const result = await callTool(req, params);
      return result ? ok(result) : fail(-32602, `Unknown tool: ${params.name}`);
    }
    default: return fail(-32601, `Method not found: ${m.method}`);
  }
}

// POST /mcp
exports.handle = V.ah(async (req, res) => {
  const version = req.get('mcp-protocol-version');
  if (version && !VERSIONS.includes(version)) {
    return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: `Unsupported protocol version: ${version}. Supported: ${VERSIONS.join(', ')}` } });
  }
  const out = await answer(req, req.body);
  return out ? res.json(out) : res.status(202).end();
});

// GET / DELETE /mcp: there is no event stream and no session to end.
exports.notAllowed = (req, res) => {
  res.set('Allow', 'POST').status(405).json({ error: 'METHOD_NOT_ALLOWED', message: '這是給 Claude 連接器使用的 MCP 端點，只接受 POST' });
};

exports.TOOLS = TOOLS;
