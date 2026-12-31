'use strict';

/** iCalendar (RFC 5545) feed of upcoming openings and use-by dates. */

const E = require('./rewardEngine');
const P = require('./perkService');

const text = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const utc = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, '');
const day = (s) => s.replace(/-/g, '');

/** Lines are limited to 75 octets; never split inside a UTF-8 character. */
function fold(line) {
  const out = [];
  let cur = '';
  let size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; size = 0; }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

function buildCalendar(perks, { now = new Date(), days = 90, pageUrl = '' } = {}) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MyCashback//Card perks//ZH-TW', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:卡片權益開搶', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'
  ];
  const stamp = utc(now);
  for (const g of P.openingGroups(perks.filter((p) => p.remind), E.startOfDay(now), E.addDays(now, days))) {
    const names = g.perks.map((p) => p.title);
    const detail = g.perks.map((p) => [
      `・${p.title}${p.quota ? `（${p.quota}）` : ''}`,
      p.cards.length ? `  ${p.cards.map((c) => c.name).join('、')}` : '',
      p.prep ? `  準備：${p.prep}` : '',
      p.bookUrl || p.sourceUrl ? `  ${p.bookUrl || p.sourceUrl}` : ''
    ].filter(Boolean).join('\n')).join('\n');
    lines.push(
      'BEGIN:VEVENT', `UID:open-${utc(g.openAt)}@mycashback`, `DTSTAMP:${stamp}`, `DTSTART:${utc(g.openAt)}`, 'DURATION:PT15M',
      `SUMMARY:${text(names.length === 1 ? `開搶：${names[0]}` : `開搶 ${names.length} 項：${names.join('、')}`)}`,
      `DESCRIPTION:${text(detail + (pageUrl ? `\n\n${pageUrl}` : ''))}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT10M', `DESCRIPTION:${text('權益開搶')}`, 'END:VALARM', 'END:VEVENT'
    );
  }
  for (const c of P.pendingClaims(perks, now).filter((x) => x.useBy)) {
    const next = E.formatDateOnly(E.addDays(E.parseDateOnly(c.useBy), 1));
    lines.push(
      'BEGIN:VEVENT', `UID:useby-${c.id}@mycashback`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day(c.useBy)}`, `DTEND;VALUE=DATE:${day(next)}`,
      `SUMMARY:${text(`最後使用日：${c.perk.title}`)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

module.exports = { buildCalendar };
