'use strict';

/**
 * Card perks (卡片權益): when they open for registration, how often they may
 * be used, and whether past spending unlocks them. Pure functions; all dates
 * are in the server's time zone (Asia/Taipei).
 *
 * openRule   { days: [1, 11, 21], time: '10:30', from?, until? }   monthly
 *            { weekday: 1, time: '10:00', from?, until? }          weekly (1 = Monday … 7 = Sunday)
 *            plus optional `dates: ['2027-01-04T10:30']` for one-off or shifted openings
 * limits     [{ count: 1, per: 'day' | 'month' | 'year' | 'total' }]
 * spendRule  [{ months: 3, amount: 100000 }]  — any one of them unlocks the perk
 */

const E = require('./rewardEngine');
const V = require('../utils/validate');

const PER = { day: '每日', month: '每月', year: '每年', total: '共' };
const WEEK = ['', '一', '二', '三', '四', '五', '六', '日'];
const pad = (n) => String(n).padStart(2, '0');

const bad = (code, message) => { throw V.httpError(400, code, message); };

function fromJson(raw, code) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') return raw;
  try { return JSON.parse(raw); } catch (_) { return bad(code, `${code} 不是合法的 JSON`); }
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** '2027-01-04T10:30' in local time; null when it isn't a real date. */
function parseLocal(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(String(s).trim());
  if (!m || !TIME.test(`${m[4]}:${m[5]}`)) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return d.getMonth() === +m[2] - 1 ? d : null;
}
const localText = (d) => `${E.formatDateOnly(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

function parseOpenRule(raw) {
  const r = fromJson(raw, 'INVALID_OPEN_RULE');
  if (!r) return null;
  const out = {};
  const fail = (m) => bad('INVALID_OPEN_RULE', m);
  if (typeof r !== 'object' || Array.isArray(r)) fail('開放時間格式錯誤');
  if (r.days !== undefined && r.days !== null) {
    const days = Array.from(new Set((Array.isArray(r.days) ? r.days : [r.days]).map(Number))).sort((a, b) => a - b);
    if (!days.length || days.some((d) => !Number.isInteger(d) || d < 1 || d > 31)) fail('每月開放日需為 1 ~ 31');
    out.days = days;
  } else if (r.weekday !== undefined && r.weekday !== null) {
    out.weekday = Number(r.weekday);
    if (!Number.isInteger(out.weekday) || out.weekday < 1 || out.weekday > 7) fail('星期需為 1（一）~ 7（日）');
  }
  if (out.days || out.weekday) {
    out.time = r.time || '00:00';
    if (!TIME.test(out.time)) fail('開放時間需為 HH:MM');
    for (const k of ['from', 'until']) {
      const v = V.dateOnlyOrNull(r[k], k);
      if (v) out[k] = v;
    }
  }
  if (r.dates !== undefined && r.dates !== null) {
    const list = Array.isArray(r.dates) ? r.dates : String(r.dates).split(/[\n,]/);
    const dates = list.map((x) => String(x).trim()).filter(Boolean).map((x) => {
      const d = parseLocal(x);
      if (!d) fail(`指定日期「${x}」需為 YYYY-MM-DD HH:MM`);
      return localText(d);
    });
    if (dates.length > 60) fail('指定日期最多 60 個');
    if (dates.length) out.dates = Array.from(new Set(dates)).sort();
  }
  if (!out.days && !out.weekday && !out.dates) return null;
  return out;
}

function parseLimits(raw) {
  const list = fromJson(raw, 'INVALID_LIMITS');
  if (!list) return null;
  if (!Array.isArray(list)) bad('INVALID_LIMITS', '次數限制需為陣列');
  const out = [];
  for (const l of list) {
    if (!l || l.count === '' || l.count === null || l.count === undefined) continue;
    const count = Number(l.count);
    if (!PER[l.per] || !Number.isInteger(count) || count < 1 || count > 9999) bad('INVALID_LIMITS', '次數限制需為 1 以上的整數，週期為 day / month / year / total');
    if (out.some((x) => x.per === l.per)) bad('INVALID_LIMITS', '同一週期只能設定一個次數限制');
    out.push({ count, per: l.per });
  }
  const order = Object.keys(PER);
  return out.length ? out.sort((a, b) => order.indexOf(a.per) - order.indexOf(b.per)) : null;
}

function parseSpendRule(raw) {
  const list = fromJson(raw, 'INVALID_SPEND_RULE');
  if (!list) return null;
  if (!Array.isArray(list)) bad('INVALID_SPEND_RULE', '消費門檻需為陣列');
  const out = list.filter((r) => r && r.amount !== '' && r.amount !== null && r.amount !== undefined).map((r) => {
    const months = Number(r.months);
    const amount = Number(r.amount);
    if (!Number.isInteger(months) || months < 1 || months > 24 || !(amount > 0) || amount > 1e9) {
      bad('INVALID_SPEND_RULE', '消費門檻需為「前 1 ~ 24 個月累計多少元」');
    }
    return { months, amount };
  });
  return out.length ? out.sort((a, b) => a.months - b.months) : null;
}

function describeOpenRule(rule) {
  if (!rule) return null;
  if (rule.days) return `每月 ${rule.days.join('、')} 日 ${rule.time} 開放`;
  if (rule.weekday) return `每週${WEEK[rule.weekday]} ${rule.time} 開放`;
  const f = (s) => { const d = parseLocal(s); return `${d.getMonth() + 1}/${d.getDate()} ${s.slice(11)}`; };
  return rule.dates.length <= 3 ? `${rule.dates.map(f).join('、')} 開放` : `${f(rule.dates[0])} 起共 ${rule.dates.length} 個開放時間`;
}
const describeLimits = (limits) => (limits || []).map((l) => `${PER[l.per]} ${l.count} 次`).join('、') || null;
const describeSpendRule = (rule) => (rule ? `${rule.map((r) => `前 ${r.months} 個月累計 ${r.amount.toLocaleString('en-US')} 元`).join('，或')}` : null);

/** Every opening in [from, to), oldest first. A perk stops opening after its end date. */
function openingsBetween(perk, from, to) {
  const rule = perk.openRule;
  if (!rule) return [];
  const last = perk.endDate ? E.addDays(E.parseDateOnly(perk.endDate), 1) : null;
  const end = last && last < to ? last : to;
  const seen = new Set();
  const add = (d) => { if (d >= from && d < end) seen.add(d.getTime()); };
  for (const s of rule.dates || []) add(parseLocal(s));
  if (rule.days || rule.weekday) {
    const [h, m] = rule.time.split(':').map(Number);
    const since = E.parseDateOnly(rule.from || perk.startDate);
    const until = rule.until ? E.addDays(E.parseDateOnly(rule.until), 1) : null;
    const first = E.startOfDay(since && since > from ? since : from);
    for (let day = first; day < end && (!until || day < until); day = E.addDays(day, 1)) {
      if (rule.days ? !rule.days.includes(day.getDate()) : ((day.getDay() || 7) !== rule.weekday)) continue;
      add(new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m));
    }
  }
  return Array.from(seen).sort((a, b) => a - b).map((t) => new Date(t));
}

function periodOf(per, at) {
  const y = at.getFullYear();
  const m = at.getMonth();
  if (per === 'day') return [E.startOfDay(at), E.addDays(E.startOfDay(at), 1)];
  if (per === 'month') return [new Date(y, m, 1), new Date(y, m + 1, 1)];
  if (per === 'year') return [new Date(y, 0, 1), new Date(y + 1, 0, 1)];
  return [new Date(0), new Date(8.64e15)];
}

const countsAsUse = (c) => c.status === 'claimed' || c.status === 'used';

/** Uses left in each limit's current period, judged at `at`. */
function limitStatus(limits, claims, at) {
  return (limits || []).map(({ count, per }) => {
    const [s, e] = periodOf(per, at);
    const used = claims.filter((c) => countsAsUse(c) && new Date(c.claimedAt) >= s && new Date(c.claimedAt) < e)
      .reduce((n, c) => n + (c.quantity || 1), 0);
    return { per, count, used, remaining: Math.max(0, count - used) };
  });
}
const exhausted = (status) => status.some((l) => l.remaining <= 0);

/**
 * Whether past spending unlocks a perk. Issuers go by statements, so
 * `monthTotals` maps the 'YYYY-MM' a statement closes in to its spend (see
 * cardPlan.spendMonth). Still an estimate: banks count by posting date.
 *   met       usable this month (looks at full months before this one)
 *   next…     what this month's spending so far does for next month
 */
function spendStatus(rule, monthTotals, now) {
  if (!rule) return null;
  const sum = (months, offset) => {
    let total = 0;
    for (let i = 0; i < months; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - offset - i, 1);
      total += monthTotals.get(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`) || 0;
    }
    return Math.round(total * 100) / 100;
  };
  const options = rule.map(({ months, amount }) => {
    const spent = sum(months, 1);
    const nextSpent = sum(months, 0);
    return { months, amount, spent, met: spent >= amount, nextSpent, nextRemaining: Math.max(0, Math.round((amount - nextSpent) * 100) / 100) };
  });
  const closest = options.reduce((a, b) => (b.nextRemaining < a.nextRemaining ? b : a));
  return { met: options.some((o) => o.met), nextMet: closest.nextRemaining === 0, nextRemaining: closest.nextRemaining, options };
}

/** Default use-by date of something claimed at `at` ('month_end' perks lapse with the month). */
function useByFor(perk, at) {
  if (perk.useByRule !== 'month_end') return null;
  const d = E.formatDateOnly(new Date(at.getFullYear(), at.getMonth() + 1, 0));
  return perk.endDate && perk.endDate < d ? perk.endDate : d;
}

module.exports = {
  parseOpenRule, parseLimits, parseSpendRule, describeOpenRule, describeLimits, describeSpendRule,
  openingsBetween, limitStatus, exhausted, spendStatus, useByFor
};
