'use strict';

/**
 * rewardEngine — the pure (no database, no I/O) calculation core for
 * cashback campaigns. Everything that decides "does this transaction count",
 * "which cycle are we in" and "how much reward is that" lives here so the
 * server, the external API and the tests all share one implementation.
 *
 * Conventions
 *  - Dates use the process's local time zone, which config/timezone.js pins
 *    to APP_TIMEZONE (default Asia/Taipei). A DATEONLY value "2026-03-01"
 *    means local midnight of that day.
 *  - Cycle / event windows are half-open: [start, end).
 *  - Money is computed exactly with BigInt: amounts in cents, percentages in
 *    thousandths of a percent (the DB stores DECIMAL(6,3)), rewards in
 *    micro-units (1e-6) internally. Floating point never touches rounding,
 *    so 1005 × 0.1% = 1.005 rounds to 1.01 at two decimals (float math gave 1.00).
 */

const DAY_MS = 86400000;
const MICRO_PER_CENT = 10000n; // 1 cent = 10_000 micro-units
const PCT_DEN = 10000000n; // cents(100) × percent(100) × milli(1000)

// ─────────────────────────────────────────────────────────────
// Date helpers (local time)
// ─────────────────────────────────────────────────────────────

function startOfDay(d) {
  const x = d instanceof Date ? d : new Date(d);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate());
}

function addDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Calendar days from a to b (b - a), ignoring time-of-day and DST. */
function daysBetween(a, b) {
  return Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS);
}

/** 'YYYY-MM-DD' (or Date) → local-midnight Date, or null. */
function parseDateOnly(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : startOfDay(v);
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(v).trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Local Date → 'YYYY-MM-DD'. */
function formatDateOnly(d) {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(x.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

function todayDateOnly(now = new Date()) {
  return formatDateOnly(now);
}

function toDate(v) {
  if (v instanceof Date) return v;
  return new Date(v);
}

function isoWeekday(d) {
  return d.getDay() || 7; // Mon=1 … Sun=7
}

/** The anchor day-of-month in (year, month), clamped to that month's last day. */
function monthAnchorDate(year, month, anchorDay) {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(Math.max(1, anchorDay), lastDay));
}

// ─────────────────────────────────────────────────────────────
// Event period & cycles
// ─────────────────────────────────────────────────────────────

const CYCLE_TYPES = ['none', 'weekly', 'biweekly', 'monthly'];

function cycleTypeOf(event) {
  return CYCLE_TYPES.includes(event.cycleType) ? event.cycleType : 'none';
}

function anchorOf(event) {
  const type = cycleTypeOf(event);
  const n = parseInt(event.cycleAnchorDay, 10);
  if (type === 'monthly') return Number.isFinite(n) && n >= 1 ? Math.min(n, 31) : 1;
  if (type === 'weekly' || type === 'biweekly') {
    if (!Number.isFinite(n) || n < 1) return 1;
    return ((n - 1) % 7) + 1;
  }
  return null;
}

/** { start, end } of the whole campaign; end is exclusive (day after endDate). */
function eventBounds(event) {
  const start = parseDateOnly(event.startDate);
  const endDay = parseDateOnly(event.endDate);
  return { start, end: endDay ? addDays(endDay, 1) : null, endDay };
}

/**
 * The un-clamped cycle containing `date`:
 *  - monthly  : from the anchor day of the month (31 → last day of short months)
 *  - weekly   : 7-day blocks starting on the anchor weekday
 *  - biweekly : 14-day blocks starting on the anchor weekday, aligned to the
 *               campaign start (first anchor weekday on/before startDate) so
 *               the two-week rhythm is stable; without a start date the
 *               blocks align to 2024-01-01.
 * Returns null for cycleType 'none'.
 */
function rawCycleContaining(event, date) {
  const type = cycleTypeOf(event);
  const day = startOfDay(date);
  const anchor = anchorOf(event);

  if (type === 'monthly') {
    let start = monthAnchorDate(day.getFullYear(), day.getMonth(), anchor);
    if (start > day) start = monthAnchorDate(day.getFullYear(), day.getMonth() - 1, anchor);
    const end = monthAnchorDate(start.getFullYear(), start.getMonth() + 1, anchor);
    return { start, end };
  }
  if (type === 'weekly') {
    const start = addDays(day, -((isoWeekday(day) - anchor + 7) % 7));
    return { start, end: addDays(start, 7) };
  }
  if (type === 'biweekly') {
    const base = parseDateOnly(event.startDate) || new Date(2024, 0, 1);
    const ref = addDays(base, -((isoWeekday(base) - anchor + 7) % 7));
    const idx = Math.floor(daysBetween(ref, day) / 14);
    const start = addDays(ref, idx * 14);
    return { start, end: addDays(start, 14) };
  }
  return null;
}

function clampToEvent(event, win) {
  const { start: evStart, end: evEnd } = eventBounds(event);
  let start = win.start;
  let end = win.end;
  if (evStart && (!start || start < evStart)) start = evStart;
  if (evEnd && (!end || end > evEnd)) end = evEnd;
  return { start, end };
}

/**
 * The [start, end) window of the cycle that contains `date`, clamped to the
 * campaign period. Before the campaign starts this is its first cycle; after
 * it ends, its last cycle. cycleType 'none' → the whole campaign period.
 */
function cycleWindowAt(event, date = new Date()) {
  const { start: evStart, end: evEnd } = eventBounds(event);
  if (cycleTypeOf(event) === 'none') return { start: evStart, end: evEnd };
  let ref = toDate(date);
  if (evStart && ref < evStart) ref = evStart;
  if (evEnd && ref >= evEnd) ref = addDays(evEnd, -1);
  return clampToEvent(event, rawCycleContaining(event, ref));
}

/**
 * The most recent cycle that has fully closed before `now` (for checking a
 * reward that should already have been credited). For an ended campaign
 * that's its final cycle. Null when there is none: non-cyclic campaigns,
 * campaigns that haven't started, or that haven't completed a cycle yet.
 */
function previousCycleWindow(event, now = new Date()) {
  if (cycleTypeOf(event) === 'none') return null;
  const { start: evStart, end: evEnd } = eventBounds(event);
  const today = startOfDay(now);
  if (evStart && today < evStart) return null;
  let raw;
  if (evEnd && today >= evEnd) {
    raw = rawCycleContaining(event, addDays(evEnd, -1));
  } else {
    const cur = rawCycleContaining(event, today);
    raw = rawCycleContaining(event, addDays(cur.start, -1));
  }
  const win = clampToEvent(event, raw);
  if (evStart && win.end <= evStart) return null;
  if (win.start && win.end && win.end <= win.start) return null;
  return win;
}

/** Legacy helper kept for callers that only need the next reset instant. */
function getNextResetDate(now, cycleType, anchorDay) {
  const raw = rawCycleContaining({ cycleType, cycleAnchorDay: anchorDay }, now);
  return raw ? raw.end : null;
}

/**
 * Everything the UI needs to show "how much time is left", computed once on
 * the server so every page agrees:
 *   phase          'upcoming' | 'active' | 'ended'
 *   daysLeft       days remaining including today (1 = today is the last day)
 *   daysUntilStart days until an upcoming campaign starts
 *   progress       % of the campaign period elapsed
 *   cycle          { start, end (inclusive last day), resetDate, length,
 *                    daysLeft, progress, endsWithEvent }
 */
function eventTiming(event, now = new Date()) {
  const today = startOfDay(now);
  const { start, end, endDay } = eventBounds(event);
  let phase = 'active';
  if (start && today < start) phase = 'upcoming';
  else if (end && today >= end) phase = 'ended';

  const timing = {
    phase,
    daysUntilStart: phase === 'upcoming' ? daysBetween(today, start) : 0,
    daysLeft: endDay ? Math.max(0, daysBetween(today, endDay) + 1) : null,
    progress: null,
    cycle: null
  };
  if (start && end) {
    const total = daysBetween(start, end);
    const elapsed = Math.min(total, Math.max(0, daysBetween(start, today)));
    timing.progress = total > 0 ? Math.round((elapsed / total) * 1000) / 10 : 0;
  }

  if (cycleTypeOf(event) !== 'none') {
    const w = cycleWindowAt(event, now);
    const raw = rawCycleContaining(event, w.start);
    const length = daysBetween(w.start, w.end);
    const elapsed = Math.min(length, Math.max(0, daysBetween(w.start, today)));
    timing.cycle = {
      start: formatDateOnly(w.start),
      end: formatDateOnly(addDays(w.end, -1)),
      resetDate: formatDateOnly(w.end),
      length,
      daysLeft: phase === 'active' ? Math.max(0, daysBetween(today, w.end)) : null,
      progress: length > 0 ? Math.round((elapsed / length) * 1000) / 10 : 0,
      endsWithEvent: !!(end && raw && raw.end > end)
    };
  }
  return timing;
}

function windowContains(win, at) {
  const t = toDate(at);
  if (win.start && t < win.start) return false;
  if (win.end && t >= win.end) return false;
  return true;
}

// ─────────────────────────────────────────────────────────────
// Exact money arithmetic
// ─────────────────────────────────────────────────────────────

/** Parses a decimal (string from MySQL DECIMAL, or number) into BigInt units of 10^-scale, rounding half up. */
function toScaled(v, scale) {
  if (v == null || v === '') return 0n;
  if (typeof v === 'bigint') return v;
  let s = typeof v === 'number' ? (Number.isFinite(v) ? v.toFixed(scale + 2) : '0') : String(v).trim();
  const m = /^([+-])?(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m) {
    const n = Number(s);
    if (!Number.isFinite(n)) return 0n;
    s = n.toFixed(scale + 2);
    return toScaled(s, scale);
  }
  const frac = (m[3] || '').padEnd(scale + 1, '0');
  let out = BigInt(m[2] || '0') * 10n ** BigInt(scale) + BigInt(frac.slice(0, scale) || '0');
  if (Number(frac[scale]) >= 5) out += 1n;
  return m[1] === '-' ? -out : out;
}

const toCents = (v) => toScaled(v, 2);
const toPctMilli = (v) => toScaled(v, 3);
const microToNumber = (m) => Number(m) / 1e6;
const centsToNumber = (c) => Number(c) / 100;

function precisionOf(event) {
  const p = parseInt(event.rewardPrecision, 10);
  return Number.isFinite(p) ? Math.min(6, Math.max(0, p)) : 0;
}

/**
 * Reward (micro-units) for `amountCents` at `pctMilli`, rounded or floored
 * at `precision` decimal places — exact integer arithmetic.
 */
function percentRewardMicro(amountCents, pctMilli, precision, rounding) {
  if (amountCents <= 0n || pctMilli <= 0n) return 0n;
  const scale = 10n ** BigInt(precision);
  const num = amountCents * pctMilli * scale;
  let q = num / PCT_DEN;
  if (rounding !== 'floor' && (num % PCT_DEN) * 2n >= PCT_DEN) q += 1n;
  return q * 10n ** BigInt(6 - precision);
}

/** Smallest spend (cents) whose percent reward reaches `targetMicro`. */
function spendForRewardCents(targetMicro, pctMilli, precision, rounding) {
  if (targetMicro <= 0n) return 0n;
  if (pctMilli <= 0n) return null;
  const unit = 10n ** BigInt(6 - precision);
  const units = (targetMicro + unit - 1n) / unit; // reward in precision units, rounded up
  const k = pctMilli * 10n ** BigInt(precision);
  let t = rounding === 'floor'
    ? (units * PCT_DEN + k - 1n) / k
    : ((2n * units - 1n) * PCT_DEN + 2n * k - 1n) / (2n * k);
  if (t < 0n) t = 0n;
  // Guard against off-by-one from the closed forms.
  while (t > 0n && percentRewardMicro(t - 1n, pctMilli, precision, rounding) >= targetMicro) t -= 1n;
  while (percentRewardMicro(t, pctMilli, precision, rounding) < targetMicro) t += 1n;
  return t;
}

// ─────────────────────────────────────────────────────────────
// Matching rules
// ─────────────────────────────────────────────────────────────

function normalizeForMatch(s) {
  return String(s || '').toUpperCase().replace(/[\s　]+/g, '');
}

function parseMerchantKeywords(raw) {
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean);
  return String(raw || '').split(/[\n,，、;；]/).map((s) => s.trim()).filter(Boolean);
}

/** Text a merchant keyword is searched in: note + card / payment-method names. */
function transactionHaystack(txn) {
  const parts = [
    txn.note,
    txn.merchant,
    txn.rawCardName,
    txn.rawPaymentMethodName,
    txn.card && txn.card.name,
    txn.paymentMethod && txn.paymentMethod.name
  ].filter(Boolean);
  return normalizeForMatch(parts.join(' '));
}

function firstKeywordInTransaction(rawKeywords, txn) {
  const keywords = parseMerchantKeywords(rawKeywords);
  if (!keywords.length) return null;
  const haystack = transactionHaystack(txn);
  for (const kw of keywords) {
    const norm = normalizeForMatch(kw);
    if (norm && haystack.includes(norm)) return kw;
  }
  return null;
}

/** { matched, keyword } for「商家限定」; always matched when the rule is off. */
function matchMerchantKeyword(event, txn) {
  if (!event.requireMerchantMatch) return { matched: true, keyword: null };
  const keyword = firstKeywordInTransaction(event.merchantKeywords, txn);
  return { matched: !!keyword, keyword };
}

/** { matched, keyword } for「排除商家」; matched:true means the txn IS excluded. */
function matchExcludeMerchantKeyword(event, txn) {
  if (!event.excludeMerchantMatch) return { matched: false, keyword: null };
  const keyword = firstKeywordInTransaction(event.excludeMerchantKeywords, txn);
  return { matched: !!keyword, keyword };
}

function idList(arr) {
  return (arr || []).map((x) => (x && typeof x === 'object' ? Number(x.id) : Number(x))).filter(Number.isFinite);
}

function paymentMatches(event, paymentMethodId) {
  const pmIds = idList(event.paymentMethods);
  const pm = paymentMethodId == null || paymentMethodId === '' ? null : Number(paymentMethodId);
  if (pmIds.length === 0) return pm == null;
  if (pm == null) return !!event.matchUnspecifiedPayment;
  return pmIds.includes(pm);
}

function cardMatches(event, cardId) {
  return idList(event.cards).includes(Number(cardId));
}

function minSpendScopeOf(event) {
  return event.minimumSpendScope === 'cycleTotal' ? 'cycleTotal' : 'perTransaction';
}

/**
 * Why a single (card/payment-matched) transaction does or doesn't count:
 *   null                → counts
 *   'excludedMerchant'  → hit the「排除商家」list (checked first, beats everything)
 *   'merchantNotMatched'→「商家限定」is on and no keyword matched
 *   'belowMinimum'      → under the per-transaction minimum spend
 */
function disqualifyReason(event, txn) {
  const ex = matchExcludeMerchantKeyword(event, txn);
  if (ex.matched) return { reason: 'excludedMerchant', keyword: ex.keyword };
  const inc = matchMerchantKeyword(event, txn);
  if (!inc.matched) return { reason: 'merchantNotMatched', keyword: null };
  if (minSpendScopeOf(event) === 'perTransaction') {
    const min = toCents(event.minimumSpend);
    if (min > 0n && toCents(txn.amount) < min) return { reason: 'belowMinimum', keyword: null };
  }
  return null;
}

/** Card + payment method + inside the window. */
function baseMatches(event, txn, win) {
  return cardMatches(event, txn.cardId)
    && paymentMatches(event, txn.paymentMethodId)
    && (!win || windowContains(win, txn.transactionAt));
}

/**
 * Whether `txn` counts towards `event` at all (any cycle of the campaign) —
 * used to label a transaction with the campaigns it belongs to.
 */
function eventMatchesTransaction(event, txn) {
  const bounds = eventBounds(event);
  if (!baseMatches(event, txn, bounds)) return false;
  return disqualifyReason(event, txn) === null;
}

// ─────────────────────────────────────────────────────────────
// Reward evaluation for one cycle
// ─────────────────────────────────────────────────────────────

function rewardRules(event) {
  return {
    pctMilli: toPctMilli(event.cashbackPercent),
    fixedMicro: toCents(event.cashbackFixed) * MICRO_PER_CENT,
    capMicro: event.maxReward != null && event.maxReward !== '' ? toCents(event.maxReward) * MICRO_PER_CENT : null,
    minCents: toCents(event.minimumSpend),
    scope: minSpendScopeOf(event),
    precision: precisionOf(event),
    rounding: event.rewardRounding === 'floor' ? 'floor' : 'round',
    calcMode: event.rewardCalcMode === 'perTransaction' ? 'perTransaction' : 'aggregate'
  };
}

/**
 * Evaluates one cycle. `txns` must already be restricted to this event's
 * cards / payment rule / window (see baseMatches); merchant rules and the
 * minimum spend are applied here.
 *
 * Fixed rewards: with a cycle-total minimum ("當月累積滿 3000 送 100") the
 * fixed amount is earned once per cycle; otherwise once per qualifying txn.
 * Percent rewards with a cycle-total minimum earn nothing until the cycle's
 * qualifying spend reaches it, then apply to the whole cycle.
 */
function evaluateCycle(event, txns, win = null, opts = {}) {
  const r = rewardRules(event);
  const included = [];
  const excluded = [];
  for (const t of txns) {
    const why = disqualifyReason(event, t);
    if (why) excluded.push({ txn: t, ...why });
    else included.push(t);
  }
  included.sort((a, b) => toDate(a.transactionAt) - toDate(b.transactionAt));

  const usedCents = included.reduce((s, t) => s + toCents(t.amount), 0n);
  const thresholdApplies = r.scope === 'cycleTotal' && r.minCents > 0n;
  const thresholdMet = thresholdApplies ? usedCents >= r.minCents : true;

  let kind = null;
  let rawMicro = null;
  let txnRewards = null;
  if (r.pctMilli > 0n) {
    kind = 'percent';
    if (r.calcMode === 'perTransaction') {
      txnRewards = included.map((t) => ({
        transactionId: t.id,
        transactionAt: t.transactionAt,
        amount: Number(t.amount),
        note: t.note || null,
        rewardMicro: percentRewardMicro(toCents(t.amount), r.pctMilli, r.precision, r.rounding)
      }));
      rawMicro = txnRewards.reduce((s, x) => s + x.rewardMicro, 0n);
    } else {
      rawMicro = percentRewardMicro(usedCents, r.pctMilli, r.precision, r.rounding);
    }
  } else if (r.fixedMicro > 0n) {
    kind = 'fixed';
    rawMicro = thresholdApplies
      ? (thresholdMet ? r.fixedMicro : 0n)
      : BigInt(included.length) * r.fixedMicro;
  }

  const potentialMicro = rawMicro; // before the threshold gate & cap
  if (rawMicro != null && !thresholdMet) rawMicro = 0n;

  let estimatedMicro = rawMicro;
  let capReached = null;
  let remainingRewardMicro = null;
  let remainingCapAmount = null;
  let remainingCapTransactions = null;
  if (rawMicro != null && r.capMicro != null) {
    capReached = rawMicro >= r.capMicro;
    estimatedMicro = rawMicro > r.capMicro ? r.capMicro : rawMicro;
    remainingRewardMicro = r.capMicro - estimatedMicro;
    if (kind === 'percent') {
      let need;
      if (r.calcMode === 'aggregate') {
        const target = spendForRewardCents(r.capMicro, r.pctMilli, r.precision, r.rounding);
        need = target == null ? null : target - usedCents;
      } else {
        need = spendForRewardCents(remainingRewardMicro, r.pctMilli, r.precision, r.rounding);
      }
      if (need != null) {
        if (thresholdApplies && !thresholdMet) {
          const toThreshold = r.minCents - usedCents;
          if (toThreshold > need) need = toThreshold;
        }
        remainingCapAmount = centsToNumber(need > 0n ? need : 0n);
      }
    } else if (kind === 'fixed' && !thresholdApplies) {
      remainingCapTransactions = Number(remainingRewardMicro / r.fixedMicro);
    }
  }

  const result = {
    cycleStart: win ? win.start : null,
    cycleEnd: win ? win.end : null,
    rewardKind: kind,
    usedAmount: centsToNumber(usedCents),
    txnCount: included.length,
    excludedCount: excluded.length,
    qualifyingCount: kind === 'fixed' ? included.length : null,
    estimatedReward: estimatedMicro == null ? null : microToNumber(estimatedMicro),
    potentialReward: potentialMicro == null ? null : microToNumber(
      r.capMicro != null && potentialMicro > r.capMicro ? r.capMicro : potentialMicro
    ),
    cap: r.capMicro == null ? null : microToNumber(r.capMicro),
    capReached,
    capUsedPercent: r.capMicro && r.capMicro > 0n && estimatedMicro != null
      ? Math.min(100, Math.round(Number((estimatedMicro * 10000n) / r.capMicro)) / 100)
      : null,
    remainingReward: remainingRewardMicro == null ? null : microToNumber(remainingRewardMicro),
    remainingCapAmount,
    remainingCapTransactions,
    minimumSpend: r.minCents > 0n ? centsToNumber(r.minCents) : null,
    minimumSpendScope: r.scope,
    thresholdMet,
    remainingToThreshold: thresholdApplies && !thresholdMet ? centsToNumber(r.minCents - usedCents) : 0,
    effectiveRate: usedCents > 0n && estimatedMicro != null
      ? Math.round((microToNumber(estimatedMicro) / centsToNumber(usedCents)) * 10000) / 100
      : null,
    rewardRounding: r.rounding,
    rewardCalcMode: r.calcMode,
    rewardPrecision: r.precision,
    txnRewards: txnRewards
      ? txnRewards.map(({ rewardMicro, ...rest }) => ({ ...rest, reward: microToNumber(rewardMicro) }))
      : null
  };
  if (opts.includeTransactions) {
    result.transactions = included.map((t) => ({
      id: t.id,
      transactionAt: t.transactionAt,
      amount: Number(t.amount),
      note: t.note || null
    }));
    result.excludedTransactions = excluded.map((x) => ({
      id: x.txn.id,
      transactionAt: x.txn.transactionAt,
      amount: Number(x.txn.amount),
      note: x.txn.note || null,
      reason: x.reason,
      keyword: x.keyword || null
    }));
  }
  return result;
}

/** Filters `allTxns` to this event's window and evaluates it. */
function computeUsage(event, allTxns, win, opts = {}) {
  if (!idList(event.cards).length) return null;
  const txns = allTxns.filter((t) => baseMatches(event, t, win));
  return evaluateCycle(event, txns, win, opts);
}

// ─────────────────────────────────────────────────────────────
// 這筆拿多少 — the reward one recorded transaction earns
// ─────────────────────────────────────────────────────────────

function needsRegistration(event) {
  return !!event.requiresRegistration && !event.registeredAt;
}

const REWARD_TYPES = ['cash', 'point', 'coupon', 'other'];
const REWARD_UNIT_LABELS = { cash: '現金', point: '點數', coupon: '折價券', other: '其他' };

function rewardTypeOf(event) {
  return REWARD_TYPES.includes(event.rewardType) ? event.rewardType : 'cash';
}

/** Strict "a happened before b" for transactions: by time, then by id. */
function txnBefore(a, b) {
  const ta = toDate(a.transactionAt).getTime();
  const tb = toDate(b.transactionAt).getTime();
  if (ta !== tb) return ta < tb;
  const ia = Number(a.id);
  const ib = Number(b.id);
  return Number.isFinite(ia) && Number.isFinite(ib) && ia < ib;
}

/**
 * The reward `txn` earns from `event` in its cycle `win`, attributed in
 * time order: the cycle's reward up to and including this transaction minus
 * the reward just before it. Across a cycle these add up exactly to the
 * cycle's total, so the cap goes to the earliest purchases, and with a
 * cycle-total minimum the purchase that crosses it gets the whole cycle's
 * reward (earlier ones get 0). Back-filled purchases are placed by their
 * own transactionAt, not by when they were reported.
 *
 *   cycleTxns : transactions already restricted to this event's cards /
 *               payment rule / window (see baseMatches); `txn` itself may
 *               or may not be among them.
 *
 * status: 'earned' | 'capReached' (cap used up before this purchase) |
 *         'belowThreshold' (cycle-total minimum not met yet) | 'zero'
 *         (counts, but adds nothing — e.g. rounds to 0, or disqualified).
 */
function transactionReward(event, cycleTxns, txn, win = null) {
  const sameTxn = (t) => t === txn || (txn.id != null && t.id != null && String(t.id) === String(txn.id));
  const prior = (cycleTxns || []).filter((t) => !sameTxn(t) && txnBefore(t, txn));
  const before = evaluateCycle(event, prior, win);
  const after = evaluateCycle(event, prior.concat([txn]), win);
  const micro = toScaled(after.estimatedReward || 0, 6) - toScaled(before.estimatedReward || 0, 6);
  const reward = microToNumber(micro > 0n ? micro : 0n);

  let status = 'earned';
  if (!(reward > 0)) {
    if (before.capReached) status = 'capReached';
    else if (!after.thresholdMet) status = 'belowThreshold';
    else status = 'zero';
  }
  const type = rewardTypeOf(event);
  return {
    eventId: event.id,
    title: event.title,
    rewardType: type,
    unitLabel: REWARD_UNIT_LABELS[type],
    reward,
    status,
    cycleStart: win && win.start ? formatDateOnly(win.start) : null,
    cycleEnd: win && win.end ? formatDateOnly(addDays(win.end, -1)) : null,
    cycleReward: after.estimatedReward,
    cap: after.cap,
    capReached: after.capReached,
    remainingReward: after.remainingReward,
    thresholdMet: after.thresholdMet,
    remainingToThreshold: after.remainingToThreshold,
    needsRegistration: needsRegistration(event)
  };
}

/**
 * transactionReward for every purchase of a cycle at once, in one pass.
 * `cycleTxns` must already be restricted to the event's cycle (baseMatches).
 * Returns Map(transaction id → reward).
 */
function attributeCycle(event, cycleTxns) {
  const r = rewardRules(event);
  const gated = r.scope === 'cycleTotal' && r.minCents > 0n;
  const out = new Map();
  let used = 0n;
  let raw = 0n;
  let soFar = 0n;
  for (const t of cycleTxns.slice().sort((a, b) => (txnBefore(a, b) ? -1 : 1))) {
    if (disqualifyReason(event, t)) { out.set(t.id, 0); continue; }
    const cents = toCents(t.amount);
    used += cents;
    if (r.pctMilli > 0n) {
      raw = r.calcMode === 'perTransaction'
        ? raw + percentRewardMicro(cents, r.pctMilli, r.precision, r.rounding)
        : percentRewardMicro(used, r.pctMilli, r.precision, r.rounding);
    } else if (r.fixedMicro > 0n) raw = gated ? r.fixedMicro : raw + r.fixedMicro;
    let total = gated && used < r.minCents ? 0n : raw;
    if (r.capMicro != null && total > r.capMicro) total = r.capMicro;
    out.set(t.id, microToNumber(total > soFar ? total - soFar : 0n));
    soFar = total;
  }
  return out;
}

/** What one unit of a campaign's reward is worth in NT$: the linked point's value, else 1. */
function unitValue(event) {
  const v = event.point ? event.point.valuePerPoint : null;
  return v == null ? 1 : Number(v);
}
const round2 = (n) => Math.round(n * 100) / 100;

function formatRewardNumber(n) {
  return Number(n).toLocaleString('zh-TW', { maximumFractionDigits: 6 });
}

/** "64 元" / "30 點" / "50 元折價券" / "10" — used in the one-line text. */
function formatRewardAmount(n, type) {
  const v = formatRewardNumber(n);
  if (type === 'cash') return `${v} 元`;
  if (type === 'point') return `${v} 點`;
  if (type === 'coupon') return `${v} 元折價券`;
  return v;
}

/**
 * Adds up the per-campaign results of transactionReward into the answer an
 * external caller wants in one glance:
 *   hasReward  whether this purchase earns anything
 *   amount     the total, when every earning campaign pays in the same unit
 *              (null when units are mixed — use totals[])
 *   unit       'cash' | 'point' | 'coupon' | 'other' | 'mixed' | null
 *   unitLabel  現金 / 點數 / 折價券 / 其他 / 「現金＋點數」…
 *   totals     [{ unit, unitLabel, amount }] one per unit
 *   eventsText titles of the campaigns that pay, joined with「、」
 *   text       a ready-to-show sentence
 *   events     every campaign the purchase counts towards (including 0)
 */
function summarizeTransactionReward(items) {
  const events = (items || []).slice().sort((a, b) => b.reward - a.reward);
  const earned = events.filter((x) => x.reward > 0);

  const sums = new Map();
  for (const x of earned) sums.set(x.rewardType, (sums.get(x.rewardType) || 0n) + toScaled(x.reward, 6));
  const totals = REWARD_TYPES.filter((u) => sums.has(u)).map((u) => ({
    unit: u, unitLabel: REWARD_UNIT_LABELS[u], amount: microToNumber(sums.get(u))
  }));

  let amount = 0;
  let unit = null;
  let unitLabel = null;
  if (totals.length === 1) {
    ({ amount, unit, unitLabel } = totals[0]);
  } else if (totals.length > 1) {
    amount = null;
    unit = 'mixed';
    unitLabel = totals.map((t) => t.unitLabel).join('＋');
  }

  const notes = [];
  for (const x of events) {
    if (x.needsRegistration) notes.push(`${x.title} 尚未登錄`);
    if (x.reward > 0 && x.capReached) notes.push(`${x.title} 本期已達上限`);
  }
  let text;
  if (earned.length) {
    const total = totals.map((t) => `${t.unitLabel} ${formatRewardAmount(t.amount, t.unit)}`).join('＋');
    const detail = earned.map((x) => (earned.length > 1 ? `${x.title} ${formatRewardAmount(x.reward, x.rewardType)}` : x.title)).join('、');
    text = `這筆回饋 ${total}（${detail}）`;
  } else if (events.length) {
    const why = events.map((x) => {
      if (x.status === 'capReached') return `${x.title} 本期已達上限`;
      if (x.status === 'belowThreshold') return `${x.title} 本期累積還差 ${formatRewardNumber(x.remainingToThreshold)} 元才有回饋`;
      return `${x.title} 回饋計算後為 0`;
    });
    text = `這筆沒有回饋（${why.join('；')}）`;
  } else {
    text = '這筆沒有符合的回饋活動';
  }
  if (notes.length) text += `；注意：${notes.join('、')}`;

  return {
    hasReward: earned.length > 0,
    amount,
    unit,
    unitLabel,
    totals,
    eventCount: earned.length,
    eventsText: earned.map((x) => x.title).join('、'),
    text,
    events
  };
}

// ─────────────────────────────────────────────────────────────
// 刷哪張 — best card / payment method for a purchase
// ─────────────────────────────────────────────────────────────

/**
 * Ranks every card × payment-method combination that some active campaign
 * applies to, by the *additional* reward a purchase of `amount` at
 * `merchant` would earn right now — taking each campaign's current-cycle
 * spend, cap, minimum spend and merchant rules into account. Campaigns that
 * apply to the same combination stack. Ranking goes by NT$ value, so points
 * count for what they are worth (unitValue).
 *
 *   events : campaigns with { cards:[{id,name}], paymentMethods:[{id,name}], point }
 *   txns   : the user's transactions covering the campaigns' current cycles
 * Cards and payment methods with `archivedAt` still count towards shared
 * caps but are never suggested.
 */
function recommend({ events, txns, amount, merchant = '', at = new Date(), cardId = null, paymentMethodId, limit = 10 }) {
  const amountCents = toCents(amount);
  const when = toDate(at);
  const active = events.filter((ev) => eventTiming(ev, when).phase === 'active' && idList(ev.cards).length);

  const cardById = new Map();
  const pmById = new Map();
  const combos = new Map();
  for (const ev of active) {
    for (const c of ev.cards || []) cardById.set(Number(c.id), c);
    for (const p of ev.paymentMethods || []) pmById.set(Number(p.id), p);
    const pmOptions = idList(ev.paymentMethods);
    const options = pmOptions.length ? pmOptions.slice() : [null];
    if (pmOptions.length && ev.matchUnspecifiedPayment) options.push(null);
    for (const cid of idList(ev.cards)) {
      if (cardId != null && Number(cardId) !== cid) continue;
      if (cardById.get(cid).archivedAt) continue;
      for (const pid of options) {
        if (pid != null && pmById.get(pid).archivedAt) continue;
        if (paymentMethodId !== undefined) {
          const want = paymentMethodId === null || paymentMethodId === 'none' || paymentMethodId === '' ? null : Number(paymentMethodId);
          if (want !== pid) continue;
        }
        const key = `${cid}:${pid == null ? '-' : pid}`;
        if (!combos.has(key)) combos.set(key, { cardId: cid, paymentMethodId: pid });
      }
    }
  }

  const windows = new Map(active.map((ev) => [ev.id, cycleWindowAt(ev, when)]));
  const cycleTxns = new Map(active.map((ev) => [ev.id, txns.filter((t) => baseMatches(ev, t, windows.get(ev.id)))]));
  const befores = new Map(active.map((ev) => [ev.id, evaluateCycle(ev, cycleTxns.get(ev.id), windows.get(ev.id))]));

  const options = [];
  for (const combo of combos.values()) {
    const sim = {
      id: 'simulated',
      cardId: combo.cardId,
      paymentMethodId: combo.paymentMethodId,
      amount: centsToNumber(amountCents),
      transactionAt: when,
      note: merchant || '',
      card: cardById.get(combo.cardId),
      paymentMethod: combo.paymentMethodId != null ? pmById.get(combo.paymentMethodId) : null
    };
    const contributions = [];
    const missed = [];
    let totalMicro = 0n;
    let totalValue = 0;
    for (const ev of active) {
      if (!baseMatches(ev, sim, windows.get(ev.id))) continue;
      const why = disqualifyReason(ev, sim);
      if (why) {
        missed.push({ eventId: ev.id, title: ev.title, reason: why.reason, keyword: why.keyword || null, minimumSpend: ev.minimumSpend != null ? Number(ev.minimumSpend) : null });
        continue;
      }
      const before = befores.get(ev.id);
      const after = evaluateCycle(ev, cycleTxns.get(ev.id).concat([sim]), windows.get(ev.id));
      const marginalMicro = toScaled(after.estimatedReward || 0, 6) - toScaled(before.estimatedReward || 0, 6);
      totalMicro += marginalMicro;
      const value = round2(microToNumber(marginalMicro) * unitValue(ev));
      totalValue += value;
      contributions.push({
        eventId: ev.id,
        title: ev.title,
        rewardType: ev.rewardType || 'cash',
        reward: microToNumber(marginalMicro),
        value,
        point: ev.point ? { id: ev.point.id, name: ev.point.name } : null,
        cashbackPercent: ev.cashbackPercent != null ? Number(ev.cashbackPercent) : null,
        cashbackFixed: ev.cashbackFixed != null ? Number(ev.cashbackFixed) : null,
        capBefore: before.capReached,
        capReachedAfter: after.capReached,
        remainingRewardAfter: after.remainingReward,
        thresholdMetAfter: after.thresholdMet,
        remainingToThresholdAfter: after.remainingToThreshold,
        needsRegistration: needsRegistration(ev),
        merchantKeyword: ev.requireMerchantMatch ? matchMerchantKeyword(ev, sim).keyword : null
      });
    }
    if (!contributions.length && !missed.length) continue;
    const card = cardById.get(combo.cardId) || { id: combo.cardId };
    const pm = combo.paymentMethodId != null ? (pmById.get(combo.paymentMethodId) || { id: combo.paymentMethodId }) : null;
    const total = microToNumber(totalMicro);
    options.push({
      cardId: combo.cardId,
      card: { id: card.id, name: card.name, imageUrl: card.imageUrl || null, color: card.color || null, network: card.network || null },
      paymentMethodId: combo.paymentMethodId,
      paymentMethod: pm ? { id: pm.id, name: pm.name, imageUrl: pm.imageUrl || null } : null,
      totalReward: total,
      totalValue: round2(totalValue),
      effectiveRate: amountCents > 0n ? round2((totalValue / centsToNumber(amountCents)) * 100) : 0,
      contributions: contributions.sort((a, b) => b.value - a.value),
      missed
    });
  }

  options.sort((a, b) => (b.totalValue - a.totalValue)
    || (b.contributions.length - a.contributions.length)
    || String(a.card.name || '').localeCompare(String(b.card.name || '')));

  return {
    amount: centsToNumber(amountCents),
    merchant: merchant || '',
    at: when.toISOString(),
    consideredEvents: active.length,
    options: options.slice(0, Math.max(1, limit))
  };
}

const MAX_PARTS = 3;

/**
 * How to pay one amount in several parts when that earns clearly more than
 * the best single payment — typically filling up a high-rate campaign's cap
 * and putting the rest on another card. Takes recommend()'s input; returns
 * null when splitting isn't worth it.
 *
 * Greedy: each step takes the best-rate payment among the amounts that just
 * fill some campaign's cap (at least its minimum purchase), and the whole
 * remainder.
 */
function splitPlan(input, { minGain = 10 } = {}) {
  const when = toDate(input.at || new Date());
  const active = input.events.filter((ev) => eventTiming(ev, when).phase === 'active' && idList(ev.cards).length);
  const whole = recommend({ ...input, limit: 1 }).options[0];
  const single = whole ? whole.totalValue : 0;
  const paid = [];
  const parts = [];
  let left = Number(input.amount);
  while (left > 0) {
    const txns = input.txns.concat(paid);
    const sizes = new Set([left]);
    if (parts.length < MAX_PARTS - 1) {
      for (const ev of active) {
        const u = computeUsage(ev, txns, cycleWindowAt(ev, when));
        if (!u || !(u.remainingCapAmount > 0)) continue;
        const perPurchase = u.minimumSpendScope === 'perTransaction' ? u.minimumSpend || 0 : 0;
        const fill = Math.ceil(Math.max(u.remainingCapAmount, perPurchase));
        if (fill < left) sizes.add(fill);
      }
    }
    let best = null;
    for (const size of sizes) {
      const option = recommend({ ...input, txns, amount: size, limit: 1 }).options[0];
      const rate = option ? option.totalValue / size : 0;
      if (!best || rate > best.rate + 1e-9 || (Math.abs(rate - best.rate) <= 1e-9 && size > best.size)) best = { size, option, rate };
    }
    if (!(best.rate > 0)) best = { size: left, option: best.option };
    if (!best.option) return null;
    const { option } = best;
    const last = parts[parts.length - 1];
    if (last && last.cardId === option.cardId && last.paymentMethodId === option.paymentMethodId) {
      last.amount = round2(last.amount + best.size);
      last.value = round2(last.value + option.totalValue);
    } else {
      parts.push({
        amount: best.size, cardId: option.cardId, card: option.card, paymentMethodId: option.paymentMethodId, paymentMethod: option.paymentMethod,
        value: option.totalValue, titles: option.contributions.filter((c) => c.reward > 0).map((c) => c.title),
        needsRegistration: option.contributions.some((c) => c.reward > 0 && c.needsRegistration)
      });
    }
    paid.push({
      id: `part-${paid.length}`, cardId: option.cardId, paymentMethodId: option.paymentMethodId, amount: best.size, transactionAt: when, note: input.merchant || '', card: option.card, paymentMethod: option.paymentMethod
    });
    left = round2(left - best.size);
  }
  const totalValue = round2(parts.reduce((s, p) => s + p.value, 0));
  const gain = round2(totalValue - single);
  return parts.length > 1 && gain >= minGain ? { parts, totalValue, singleValue: single, gain } : null;
}

module.exports = {
  // dates
  startOfDay,
  addDays,
  daysBetween,
  parseDateOnly,
  formatDateOnly,
  todayDateOnly,
  monthAnchorDate,
  // cycles
  eventBounds,
  rawCycleContaining,
  cycleWindowAt,
  previousCycleWindow,
  getNextResetDate,
  eventTiming,
  windowContains,
  // money
  toCents,
  toPctMilli,
  percentRewardMicro,
  spendForRewardCents,
  // matching
  normalizeForMatch,
  parseMerchantKeywords,
  matchMerchantKeyword,
  matchExcludeMerchantKeyword,
  paymentMatches,
  cardMatches,
  disqualifyReason,
  baseMatches,
  eventMatchesTransaction,
  needsRegistration,
  // evaluation
  evaluateCycle,
  computeUsage,
  transactionReward,
  attributeCycle,
  unitValue,
  txnBefore,
  summarizeTransactionReward,
  REWARD_UNIT_LABELS,
  recommend,
  splitPlan
};
