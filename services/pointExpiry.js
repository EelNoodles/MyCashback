'use strict';

/**
 * Point expiry rules — works out when a point balance will *probably* expire.
 *
 * A rule describes how an issuer dates its points:
 *   { type: 'after',   value, unit: 'day'|'month'|'year', monthEnd }
 *       N days / months / years after the points were earned, optionally
 *       extended to the end of that month
 *   { type: 'monthly', months, day }
 *       day D of the Nth month after earning (day 31 = month end)
 *   { type: 'yearly',  years, month, day }
 *       a fixed date N years after the year of earning (1 = next year)
 *   { type: 'rolling', value, unit, basis: 'earn'|'any' }
 *       the whole balance expires N after the last activity; any new
 *       activity extends all of it
 *
 * Everything here is pure and computed on the fly from the point's history,
 * so correcting a history row corrects the estimate. Results are estimates:
 * issuers date limited-time bonuses differently, which is what the manual
 * reminders (PointExpiry) are for — those always win over an estimate.
 */

const E = require('./rewardEngine');
const V = require('../utils/validate');

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const UNIT_LABEL = { day: '天', month: '個月', year: '年' };
const UNIT_MAX = { day: 3650, month: 120, year: 10 };

// ---------- Rules ----------

function bad(message) {
  return V.httpError(400, 'INVALID_EXPIRY_RULE', message);
}

function int(v, min, max, label) {
  const n = Number(v);
  if (v === '' || v == null || !Number.isInteger(n) || n < min || n > max) throw bad(`效期規則的${label}需為 ${min} ~ ${max} 的整數`);
  return n;
}

/** Object / JSON string → a clean rule, or null for "no rule". Throws a 400. */
function parseRule(input) {
  let r = input;
  if (typeof r === 'string') {
    if (!r.trim()) return null;
    try { r = JSON.parse(r); } catch (_) { throw bad('效期規則格式錯誤'); }
  }
  if (r == null) return null;
  if (typeof r !== 'object' || Array.isArray(r)) throw bad('效期規則格式錯誤');
  if (r.type === 'none') return null;
  const span = () => {
    if (!UNIT_LABEL[r.unit]) throw bad('效期規則的單位需為 day / month / year');
    return { value: int(r.value, 1, UNIT_MAX[r.unit], '期間'), unit: r.unit };
  };
  switch (r.type) {
    case 'after':
      return { type: 'after', ...span(), monthEnd: V.bool(r.monthEnd) };
    case 'monthly':
      return { type: 'monthly', months: int(r.months, 0, 120, '月數'), day: int(r.day, 1, 31, '日期') };
    case 'yearly': {
      const month = int(r.month, 1, 12, '月份');
      const day = int(r.day, 1, 31, '日期');
      if (day > new Date(2024, month, 0).getDate()) throw bad(`${month} 月沒有 ${day} 日`);
      return { type: 'yearly', years: int(r.years, 0, 10, '年數'), month, day };
    }
    case 'rolling':
      return { type: 'rolling', ...span(), basis: r.basis === 'any' ? 'any' : 'earn' };
    default:
      throw bad('效期規則的類型需為 after / monthly / yearly / rolling');
  }
}

/** One-line zh-TW description. */
function describeRule(rule) {
  if (!rule) return null;
  switch (rule.type) {
    case 'after':
      return `獲得後 ${rule.value} ${UNIT_LABEL[rule.unit]}${rule.monthEnd ? '的當月月底' : ''}到期`;
    case 'monthly': {
      const day = rule.day >= 31 ? '月底' : ` ${rule.day} 日`;
      if (rule.months === 0) return `每月${day}到期`;
      return rule.months === 1 ? `獲得的次月${day}到期` : `獲得後第 ${rule.months} 個月${day}到期`;
    }
    case 'yearly': {
      const when = rule.years === 0 ? '每年' : (rule.years === 1 ? '獲得的隔年' : `獲得後第 ${rule.years} 年的`);
      return `${when} ${rule.month}/${rule.day} 到期`;
    }
    default:
      return `最後一次${rule.basis === 'any' ? '獲得或使用' : '獲得'}後 ${rule.value} ${UNIT_LABEL[rule.unit]}，全部一起到期`;
  }
}

/** Date with the day clamped to the month's length (Jan 31 + 1 month → Feb 28). */
function clampedDate(year, month, day) {
  return new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));
}

function addSpan(d, value, unit) {
  if (unit === 'day') return E.addDays(d, value);
  return clampedDate(d.getFullYear(), d.getMonth() + (unit === 'year' ? value * 12 : value), d.getDate());
}

/** When points earned (or, for 'rolling', last touched) at `date` expire: 'YYYY-MM-DD'. */
function expiryDateFor(rule, date) {
  const d = E.startOfDay(date);
  let out;
  if (rule.type === 'monthly') {
    out = clampedDate(d.getFullYear(), d.getMonth() + rule.months, rule.day);
    if (out < d) out = clampedDate(d.getFullYear(), d.getMonth() + rule.months + 1, rule.day);
  } else if (rule.type === 'yearly') {
    out = clampedDate(d.getFullYear() + rule.years, rule.month - 1, rule.day);
    if (out < d) out = clampedDate(d.getFullYear() + rule.years + 1, rule.month - 1, rule.day);
  } else {
    out = addSpan(d, rule.value, rule.unit);
    if (rule.monthEnd) out = new Date(out.getFullYear(), out.getMonth() + 1, 0);
  }
  return E.formatDateOnly(out);
}

// ---------- Estimates ----------

/** Takes `amount` out of `lots` in the given order; returns what didn't fit. */
function take(lots, amount) {
  let left = amount;
  for (const lot of lots) {
    if (left <= 0) break;
    const n = Math.min(lot.amount, left);
    lot.amount = round2(lot.amount - n);
    left = round2(left - n);
  }
  return left;
}

/**
 * Splits a history into the lots still held, each with its expiry date.
 * Spending uses the soonest-expiring points first (how issuers deduct).
 * A downward correction takes lots that had already lapsed by then first:
 * that is usually exactly what the user is correcting for.
 */
function remainingLots(rule, rows) {
  const lots = [];
  let debt = 0;
  for (const h of rows) {
    const delta = Number(h.delta);
    const on = E.formatDateOnly(h.occurredAt);
    if (delta > 0) {
      const amount = round2(delta - debt);
      debt = Math.max(0, round2(debt - delta));
      if (amount > 0) lots.push({ expiryDate: expiryDateFor(rule, h.occurredAt), earnedOn: on, amount, approximate: h.changeType === 'set' });
    } else if (delta < 0) {
      const byDate = lots.filter((l) => l.amount > 0).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
      const order = h.changeType === 'set'
        ? byDate
        : [...byDate.filter((l) => l.expiryDate >= on), ...byDate.filter((l) => l.expiryDate < on)];
      debt = round2(debt + take(order, -delta));
    }
  }
  return lots.filter((l) => l.amount > 0);
}

/**
 * Estimated expiring batches of one point.
 * @param {object} rule
 * @param {Array} rows    PointHistory rows in timeline order (occurredAt, id)
 * @param {Array} manual  active reminders [{ remaining, expiryDate }]; their
 *                        points are already dated, so they are left out here
 * @returns {Array<{expiryDate, amount, daysLeft, earnedFrom, earnedTo, approximate}>}
 *          by date. `approximate`: includes points from a balance the user
 *          typed in, whose real earning date is unknown.
 */
function estimateBatches(rule, rows, manual = [], now = new Date()) {
  if (!rule || !rows.length) return [];
  let lots;
  if (rule.type === 'rolling') {
    const balance = round2(rows.reduce((s, h) => s + Number(h.delta), 0));
    const touched = rows.filter((h) => (rule.basis === 'any' ? Number(h.delta) !== 0 : Number(h.delta) > 0));
    const last = touched[touched.length - 1];
    if (!last || balance <= 0) return [];
    lots = [{ expiryDate: expiryDateFor(rule, last.occurredAt), earnedOn: E.formatDateOnly(last.occurredAt), amount: balance, approximate: last.changeType === 'set' }];
  } else {
    lots = remainingLots(rule, rows);
  }
  const time = (s) => E.parseDateOnly(s).getTime();
  for (const m of manual) {
    const at = time(m.expiryDate);
    take(lots.filter((l) => l.amount > 0).sort((a, b) => Math.abs(time(a.expiryDate) - at) - Math.abs(time(b.expiryDate) - at)), m.remaining);
  }

  const today = E.startOfDay(now);
  const batches = new Map();
  for (const l of lots) {
    if (l.amount <= 0) continue;
    const b = batches.get(l.expiryDate);
    if (!b) {
      batches.set(l.expiryDate, {
        expiryDate: l.expiryDate,
        amount: l.amount,
        daysLeft: E.daysBetween(today, E.parseDateOnly(l.expiryDate)),
        earnedFrom: l.earnedOn,
        earnedTo: l.earnedOn,
        approximate: l.approximate
      });
    } else {
      b.amount = round2(b.amount + l.amount);
      if (l.earnedOn < b.earnedFrom) b.earnedFrom = l.earnedOn;
      if (l.earnedOn > b.earnedTo) b.earnedTo = l.earnedOn;
      b.approximate = b.approximate || l.approximate;
    }
  }
  return [...batches.values()].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
}

// ---------- Presets ----------

/**
 * Common Taiwanese programmes, looked up 2026-12. `official`: from the
 * issuer's own page; the others from press round-ups or finance blogs.
 * `match` suggests a preset from the point's name.
 */
const PRESETS = [
  // help.line.me/linepoints
  { id: 'line', label: 'LINE POINTS', match: 'line ?point', official: true, rule: { type: 'rolling', value: 180, unit: 'day', basis: 'earn' }, note: '期限內再獲得點數，全部重新起算 180 天' },
  // storm.mg/article/11192855
  { id: 'openpoint', label: 'OPENPOINT（7-ELEVEN）', match: 'open ?point', official: false, rule: { type: 'yearly', years: 1, month: 12, day: 31 } },
  // storm.mg/article/11192855
  { id: 'happygo', label: 'HAPPY GO', match: 'happy ?go', official: false, rule: { type: 'yearly', years: 1, month: 12, day: 31 } },
  // storm.mg/article/11192855
  { id: 'fami', label: '全家 Fa 點', match: 'fa ?點|全家', official: false, rule: { type: 'yearly', years: 1, month: 3, day: 31 } },
  // jkos.com/instructions/coin.html
  { id: 'jko', label: '街口幣', match: '街口', official: true, rule: { type: 'yearly', years: 1, month: 5, day: 31 } },
  // fubon.com momo card page
  { id: 'momo', label: 'momo 幣', match: 'momo|mo ?幣', official: true, rule: { type: 'after', value: 1, unit: 'year', monthEnd: false }, note: '活動贈送的可能更短' },
  // cathaybk.com.tw 2025 小樹點(信用卡)權益公告
  { id: 'cathay', label: '國泰世華 小樹點（信用卡）', match: '小樹點', official: true, rule: { type: 'after', value: 3, unit: 'year', monthEnd: true } },
  // bnext.com.tw / finance blogs
  { id: 'esun', label: '玉山 e point', match: 'e ?point|玉山', official: false, rule: { type: 'after', value: 365, unit: 'day', monthEnd: false } },
  // bank.sinopac.com 紅利享樂回饋計畫
  { id: 'sinopac', label: '永豐 紅利點數', match: '永豐|豐點', official: true, rule: { type: 'yearly', years: 2, month: 12, day: 31 }, note: '遇假日提前到前一個營業日' },
  // taishinbank.com.tw 紅利點數
  { id: 'taishin', label: '台新 信用卡點數', match: '台新', official: true, rule: { type: 'after', value: 2, unit: 'year', monthEnd: false }, note: '實際在生日次月的月底清除滿兩年的點數，可能比估算晚' },
  // roo.cash/blog/linepoints-jko-pi-comparison
  { id: 'pi', label: 'P 幣（Pi 拍錢包）', match: 'p ?幣|pi ?拍', official: false, rule: { type: 'after', value: 180, unit: 'day', monthEnd: false } },
  // cathaypacific.com membership
  { id: 'asiamiles', label: '亞洲萬里通', match: '亞洲萬里通|asia ?miles', official: true, rule: { type: 'rolling', value: 18, unit: 'month', basis: 'any' }, note: '18 個月內賺取或兌換一次就會延長' }
].map((p) => ({ ...p, text: describeRule(p.rule) }));

module.exports = { parseRule, describeRule, expiryDateFor, estimateBatches, PRESETS };
