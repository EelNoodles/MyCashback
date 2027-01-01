'use strict';

const cron = require('node-cron');
const { Op } = require('sequelize');
const { FcmToken, CardPerk } = require('../models');
const { getAdmin } = require('../config/firebase');
const logger = require('../config/logger');
const E = require('./rewardEngine');
const P = require('./perkService');

/**
 * Daily reminder push (21:00 in APP_TIMEZONE). For every user with a
 * registered device, builds the same attention list the dashboard shows and
 * sends the actionable items:
 *   - points expiring within 7 days (for rule-based estimates also 30 days ahead)
 *   - campaigns ending within 3 days that still have reward left to earn
 *   - cycles resetting tomorrow with reward left in this cycle
 *   - campaigns that require registration but aren't registered yet
 *   - card perks opening for registration tomorrow, and claimed ones about to lapse
 *   - card bills due in 3 days or tomorrow, and annual fees about to miss their waiver
 * Perk openings also get their own push a few minutes ahead (runPerkReminders).
 */

const hhmm = (d) => { const x = new Date(d); return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };
const fmt = (n) => Number(n || 0).toLocaleString('zh-TW', { maximumFractionDigits: 2 });

function lineFor(a) {
  switch (a.type) {
    case 'point_expiring':
      if (a.estimated) {
        // Estimates: an early heads-up at 30 days, then daily in the last week.
        // Past ones stay on the dashboard only (nothing left to save).
        if (a.daysLeft < 0 || (a.daysLeft > 7 && a.daysLeft !== 30)) return null;
        const extend = a.extendBy ? `，再${a.extendBy === 'any' ? '獲得或使用' : '獲得'}一次可延長` : '';
        return `⏰ ${a.title} 約 ${fmt(a.remaining)} 點${a.daysLeft === 0 ? '今天' : ` ${a.daysLeft} 天後`}可能到期${extend}`;
      }
      if (a.daysLeft > 7) return null;
      if (a.daysLeft < 0) return `⏰ ${a.title} ${fmt(a.remaining ?? a.amount)} 點已過期`;
      return `⏰ ${a.title} ${fmt(a.remaining ?? a.amount)} 點${a.daysLeft === 0 ? '今天' : ` ${a.daysLeft} 天後`}到期`;
    case 'event_ending':
      return a.daysLeft <= 3 ? `🏁 ${a.title} 剩 ${a.daysLeft} 天${a.remainingReward > 0 ? `，還可拿 ${fmt(a.remainingReward)}` : ''}` : null;
    case 'cycle_ending':
      return a.daysLeft <= 1 ? `🔄 ${a.title} 本期今天結束，還可拿 ${fmt(a.remainingReward)}` : null;
    case 'registration_needed':
      return `📝 ${a.title} 需要登錄，還沒登錄`;
    case 'perk_opening': {
      if (a.daysLeft !== 1) return null; // today's were announced yesterday and get a push of their own
      const more = a.count > 1 ? `等 ${a.count} 項權益` : '';
      return `🎯 明天 ${hhmm(a.openAt)}${a.slots.length > 1 ? ' 起' : ''}開搶：${a.title}${more}`;
    }
    case 'card_due':
      if (a.daysLeft !== 1 && a.daysLeft !== 3) return null;
      return `💳 ${a.title} ${a.daysLeft === 1 ? '明天' : '3 天後'}繳款截止${a.amount > 0 ? `，這期刷了 ${fmt(a.amount)} 元` : ''}`;
    case 'fee_waiver':
      if (![60, 30, 14, 7, 3, 1].includes(a.daysLeft)) return null;
      return `🧾 ${a.title} ${a.daysLeft} 天內再刷${a.remainingAmount != null ? ` ${fmt(a.remainingAmount)} 元` : ''}${a.remainingAmount != null && a.remainingCount != null ? '或' : ''}${a.remainingCount != null ? ` ${a.remainingCount} 筆` : ''}可免年費 ${fmt(a.fee)} 元`;
    case 'perk_unused':
      return a.daysLeft <= 3 ? `🎟️ ${a.title} ${a.daysLeft === 0 ? '今天' : `${a.daysLeft} 天內`}要用完` : null;
    default:
      return null;
  }
}

async function buildMessage(userId) {
  const { buildSummary } = require('../controllers/dashboardController');
  const summary = await buildSummary(userId);
  const lines = summary.attention.map(lineFor).filter(Boolean);
  if (!lines.length) return null;
  return {
    title: `MyCashback：${lines.length} 件事需要注意`,
    body: lines.slice(0, 5).join('\n') + (lines.length > 5 ? `\n…還有 ${lines.length - 5} 項` : ''),
    count: lines.length
  };
}

async function tokensByUser() {
  const byUser = new Map();
  for (const t of await FcmToken.findAll()) {
    if (!byUser.has(t.userId)) byUser.set(t.userId, []);
    byUser.get(t.userId).push(t.token);
  }
  return byUser;
}

/** Sends one message to all of a user's devices and forgets dead tokens. */
async function push(admin, deviceTokens, { title, body, path, data = {} }) {
  const base = (process.env.BASE_URL || '').replace(/\/$/, '');
  const url = `${base}${path}`;
  const result = await admin.messaging().sendEachForMulticast({
    tokens: deviceTokens,
    notification: { title, body },
    data: { ...data, url },
    webpush: {
      notification: { icon: `${base}/static/icons/icon-192.png`, badge: `${base}/static/icons/icon-192.png` },
      fcmOptions: { link: url }
    }
  });
  const invalid = [];
  result.responses.forEach((r, i) => {
    const code = r.error && r.error.code;
    if (!r.success && (code === 'messaging/invalid-registration-token' || code === 'messaging/registration-token-not-registered')) {
      invalid.push(deviceTokens[i]);
    }
  });
  if (invalid.length) await FcmToken.destroy({ where: { token: { [Op.in]: invalid } } });
  return result.successCount;
}

async function runOnce() {
  const byUser = await tokensByUser();
  if (!byUser.size) return { users: 0, sent: 0 };
  const admin = getAdmin();
  if (!admin.apps || !admin.apps.length) {
    logger.warn('[Cron] Firebase not configured; skipping push');
    return { users: byUser.size, sent: 0 };
  }
  let sent = 0;
  for (const [userId, deviceTokens] of byUser) {
    try {
      const msg = await buildMessage(userId);
      if (!msg) continue;
      sent += await push(admin, deviceTokens, { title: msg.title, body: msg.body, path: '/', data: { type: 'daily_digest', count: String(msg.count) } });
    } catch (err) {
      logger.error(`[Cron] push failed for user ${userId}`, { err: err.message });
    }
  }
  logger.info(`[Cron] daily digest: ${sent} notifications sent to ${byUser.size} user(s)`);
  return { users: byUser.size, sent };
}

/** Perk openings whose own lead time has started and that weren't announced yet. */
async function duePerkReminders(userId, now) {
  const where = { remind: true, openRule: { [Op.ne]: null } };
  const rows = await CardPerk.findAll({ where: { userId, ...where }, attributes: ['id', 'remindMinutes', 'lastRemindedFor'], raw: true });
  if (!rows.length) return [];
  const perks = await P.loadPerks(userId, { now, where });
  const groups = new Map();
  for (const perk of perks) {
    const row = rows.find((r) => r.id === perk.id);
    const next = P.openingsOf(perk, now, new Date(now.getTime() + row.remindMinutes * 60000 + 1)).find((o) => o.open);
    if (!next || (row.lastRemindedFor && new Date(row.lastRemindedFor) >= next.at)) continue;
    const key = next.at.getTime();
    if (!groups.has(key)) groups.set(key, { openAt: next.at, perks: [] });
    groups.get(key).perks.push(perk);
  }
  return Array.from(groups.values()).sort((a, b) => a.openAt - b.openAt);
}

function perkReminderMessage({ openAt, perks }, now) {
  const minutes = Math.max(1, Math.round((openAt - now) / 60000));
  const days = E.daysBetween(E.startOfDay(now), E.startOfDay(openAt));
  const day = days === 0 ? '' : (days === 1 ? '明天 ' : `${openAt.getMonth() + 1}/${openAt.getDate()} `);
  const when = minutes < 60 ? `${minutes} 分鐘後` : `${day}${hhmm(openAt)} `;
  const prep = perks.length === 1 && perks[0].prep ? `\n準備：${perks[0].prep}` : '';
  return {
    title: `🎯 ${when}開搶${perks.length > 1 ? ` ${perks.length} 項` : ''}${minutes < 60 ? `（${hhmm(openAt)}）` : ''}`,
    body: perks.slice(0, 4).map((p) => `${p.title}${p.quota ? `（${p.quota}）` : ''}`).join('\n') + (perks.length > 4 ? `\n…還有 ${perks.length - 4} 項` : '') + prep
  };
}

/** Runs every minute; each opening is announced once per perk. */
async function runPerkReminders(now = new Date()) {
  const byUser = await tokensByUser();
  const admin = byUser.size ? getAdmin() : null;
  if (!admin || !admin.apps || !admin.apps.length) return { sent: 0 };
  let sent = 0;
  for (const [userId, deviceTokens] of byUser) {
    try {
      for (const group of await duePerkReminders(userId, now)) {
        sent += await push(admin, deviceTokens, { ...perkReminderMessage(group, now), path: '/perks', data: { type: 'perk_opening' } });
        await CardPerk.update({ lastRemindedFor: group.openAt }, { where: { id: group.perks.map((p) => p.id) } });
      }
    } catch (err) {
      logger.error(`[Cron] perk reminder failed for user ${userId}`, { err: err.message });
    }
  }
  if (sent) logger.info(`[Cron] perk reminders: ${sent} notifications sent`);
  return { sent };
}

function startNotificationCron() {
  cron.schedule('0 21 * * *', () => {
    runOnce().catch((err) => logger.error('[Cron] digest error', { err: err.message }));
  }, { timezone: process.env.TZ || 'Asia/Taipei' });
  cron.schedule('* * * * *', () => {
    runPerkReminders().catch((err) => logger.error('[Cron] perk reminder error', { err: err.message }));
  }, { timezone: process.env.TZ || 'Asia/Taipei' });
  logger.info(`[Cron] daily digest scheduled at 21:00 ${process.env.TZ || 'Asia/Taipei'}`);
}

module.exports = {
  lineFor, startNotificationCron, startExpiryNotificationCron: startNotificationCron, buildMessage, runOnce,
  duePerkReminders, perkReminderMessage, runPerkReminders
};
