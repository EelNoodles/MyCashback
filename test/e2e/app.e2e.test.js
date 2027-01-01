'use strict';

/**
 * End-to-end UI tests on a phone viewport (Playwright + Chromium) against
 * the seeded dev server. Run with `npm run test:e2e` (needs the test DB and
 * a Playwright install; skipped otherwise).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawn } = require('child_process');

let playwright = null;
try { playwright = require('playwright'); } catch (_) {
  try { playwright = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright')); } catch (__) { /* not installed */ }
}

const PORT = 3150 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
let server;
let browser;
let ready = false;

test.before(async () => {
  if (!playwright) return;
  server = spawn(process.execPath, [path.join(__dirname, '../support/devServer.js'), String(PORT)], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, TEST_DB_NAME: process.env.E2E_DB_NAME || 'mycashback_e2e' }
  });
  ready = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 30000);
    server.stdout.on('data', (d) => { if (String(d).includes('ready')) { clearTimeout(t); resolve(true); } });
    server.on('exit', () => resolve(false));
  });
  if (ready) browser = await playwright.chromium.launch();
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) server.kill('SIGTERM');
});

async function phone(t, { dark = false, desktop = false, width = 390 } = {}) {
  if (!playwright || !ready) { t.skip('playwright or test database not available'); return null; }
  const ctx = await browser.newContext({
    viewport: desktop ? { width: 1280, height: 860 } : { width, height: 844 },
    isMobile: !desktop, hasTouch: !desktop, colorScheme: dark ? 'dark' : 'light',
    locale: 'zh-TW', timezoneId: 'Asia/Taipei'
  });
  await ctx.addCookies([{ name: 'testuser', value: 'demo', url: BASE }]);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|gstatic|firebase/i.test(m.text())) page.errors.push(m.text()); });
  return page;
}

const PAGES = ['/', '/recommend?amount=1000&merchant=全聯', '/cashback', '/cashback?tab=audit', '/perks', '/transactions', '/points', '/settings', '/tags', '/tags?tab=pm', '/tags?tab=review', '/recommend?view=shops', '/recommend?view=missed', '/developers', '/transactions/map'];

/**
 * Elements sticking out past the layout width. Measured by rect so neither a
 * mobile browser's zoom-out (which grows innerWidth to fit) nor the .page
 * overflow clip can hide a real overflow. Intentional horizontal scrollers
 * (chip rows, tables, code blocks) are skipped.
 */
function offenders(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('.tabbar, .sheet-root, .chips, .overflow-x-auto, .codeblock, .toast-wrap')) continue;
      if (getComputedStyle(el).position === 'fixed') continue;
      const r = el.getBoundingClientRect();
      if (r.width && r.right > vw + 1) out.push(`<${el.tagName.toLowerCase()} class="${String(el.className.baseVal ?? el.className).slice(0, 60)}"> right=${Math.round(r.right)} > ${vw}`);
    }
    return out.slice(0, 5);
  });
}

test('every page renders without JS errors or anything wider than the screen (360/390px light+dark, desktop)', async (t) => {
  for (const mode of [{ width: 360 }, { width: 390, dark: true }, { desktop: true }]) {
    const page = await phone(t, mode);
    if (!page) return;
    for (const p of PAGES) {
      await page.goto(BASE + p, { waitUntil: 'networkidle' });
      assert.deepEqual(await offenders(page), [], `${p} overflows (${JSON.stringify(mode)})`);
      assert.ok(await page.locator('h1').first().isVisible(), `${p} has a visible title`);
    }
    assert.deepEqual(page.errors, [], `console errors: ${page.errors.join('\n')}`);
    await page.context().close();
  }
});

test('dashboard shows live numbers and resolves an attention item', async (t) => {
  const page = await phone(t);
  if (!page) return;
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await assert.doesNotReject(page.waitForFunction(() => /NT\$\d/.test(document.getElementById('heroReward').textContent)));
  const before = await page.locator('#attentionList .row').count();
  assert.ok(before >= 3);
  await page.locator('#attentionList [data-exp]').first().click();
  await page.locator('.toast').waitFor();
  assert.match(await page.locator('.toast').textContent(), /已使用/);
  await page.waitForFunction((n) => document.querySelectorAll('#attentionList .row').length === n - 1, before);
  await page.context().close();
});

test('刷哪張: ranks options and records the purchase in one tap', async (t) => {
  const page = await phone(t);
  if (!page) return;
  await page.goto(BASE + '/recommend', { waitUntil: 'networkidle' });
  await page.fill('#amount', '800');
  await page.fill('#merchant', '屈臣氏');
  await page.locator('#results article').first().waitFor();
  const first = await page.locator('#results article').first().textContent();
  assert.match(first, /最划算/);
  await page.locator('#results [data-record="0"]').click();
  await page.locator('.toast').waitFor();
  assert.match(await page.locator('.toast').textContent(), /已記錄/);
  await page.goto(BASE + '/transactions', { waitUntil: 'networkidle' });
  assert.match(await page.locator('#txnList').textContent(), /屈臣氏/);
  await page.context().close();
});

test('campaign: create via form, open detail, mark registered, back button closes the sheet', async (t) => {
  const page = await phone(t);
  if (!page) return;
  await page.goto(BASE + '/cashback', { waitUntil: 'networkidle' });
  await page.click('#newEventBtn');
  await page.locator('#eventSheet').waitFor({ state: 'visible' });
  await page.fill('#eventForm [name=title]', 'E2E 測試活動 6%');
  await page.fill('#eventForm [name=cashbackPercent]', '6');
  await page.fill('#eventForm [name=maxReward]', '120');
  await page.locator('#cardPick [data-pick="card"]').first().click();
  await page.locator('#eventForm label:has(#reqReg)').click();
  await page.click('#saveEventBtn');
  await page.locator('#eventSheet').waitFor({ state: 'hidden' });
  const card = page.locator('[data-open-event]', { hasText: 'E2E 測試活動 6%' });
  await card.waitFor();
  assert.match(await card.textContent(), /需要登錄/);
  await card.locator('[data-reg]').click();
  await page.waitForFunction(() => !Array.from(document.querySelectorAll('[data-open-event]')).find((x) => x.textContent.includes('E2E 測試活動 6%')).textContent.includes('需要登錄'));
  await card.click();
  await page.locator('#detailSheet').waitFor({ state: 'visible' });
  assert.match(await page.locator('#detailSheet').textContent(), /已登錄/);
  await page.goBack();
  await page.locator('#detailSheet').waitFor({ state: 'hidden' });
  assert.equal(new URL(page.url()).pathname, '/cashback');
  await page.context().close();
});

test('transactions: add from the FAB, then edit and delete it', async (t) => {
  const page = await phone(t);
  if (!page) return;
  await page.goto(BASE + '/transactions', { waitUntil: 'networkidle' });
  await page.click('#fab');
  await page.locator('#txnSheet').waitFor({ state: 'visible' });
  await page.fill('#txnForm [name=amount]', '432');
  await page.fill('#txnForm [name=note]', 'E2E 便當店');
  await page.click('#saveTxnBtn');
  await page.locator('#txnSheet').waitFor({ state: 'hidden' });
  const row = page.locator('[data-txn]', { hasText: 'E2E 便當店' });
  await row.waitFor();
  assert.match(await row.textContent(), /NT\$432/);
  await row.click();
  await page.fill('#txnForm [name=amount]', '500');
  await page.click('#saveTxnBtn');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('[data-txn]')).some((r) => r.textContent.includes('E2E 便當店') && r.textContent.includes('NT$500')));
  await page.locator('[data-txn]', { hasText: 'E2E 便當店' }).click();
  await page.click('#deleteTxnBtn');
  await page.click('#confirmSheet [data-act="ok"]');
  await page.waitForFunction(() => !document.body.textContent.includes('E2E 便當店'));
  await page.context().close();
});

test('points: record earned points and see the balance update', async (t) => {
  const page = await phone(t);
  if (!page) return;
  await page.goto(BASE + '/points', { waitUntil: 'networkidle' });
  await page.locator('[data-point]', { hasText: 'LINE Points' }).click();
  await page.locator('#pdBalance').filter({ hasText: /\d/ }).waitFor();
  const before = Number((await page.locator('#pdBalance').textContent()).replace(/,/g, ''));
  await page.click('[data-change="earn"]');
  await page.fill('#historyForm [name=amount]', '40');
  await page.click('#historySheet [type=submit]');
  await page.waitForFunction((b) => Number(document.getElementById('pdBalance').textContent.replace(/,/g, '')) === b + 40, before);
  await page.context().close();
});

test('points: summary, and using part of an expiring batch from 需盡快使用', async (t) => {
  const page = await phone(t);
  if (!page) return;
  // Own data: earlier tests resolve the seeded reminders.
  const api = async (url, data) => (await page.request.post(BASE + url, { data })).json();
  const p = await api('/api/points', { name: 'E2E 分次點數', currentBalance: 300 });
  const exp = new Date(Date.now() + 3 * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
  await api(`/api/points/${p.id}/expiries`, { amount: 128, expiryDate: exp });

  await page.goto(BASE + '/points', { waitUntil: 'networkidle' });
  await page.locator('#sumBalance').filter({ hasText: /\d/ }).waitFor();
  const exp7 = () => page.locator('#sumExp7').textContent().then((x) => Number(x.replace(/[^\d.]/g, '')));
  const before = await exp7();
  assert.ok(before >= 128);
  const row = page.locator('#expiringList .row', { hasText: 'E2E 分次點數' });
  await row.locator('[data-quick-use]').click();
  await page.locator('#usageSheet').waitFor({ state: 'visible' });
  assert.equal(await page.inputValue('#usageForm [name=amount]'), '128', 'defaults to what is left');
  await page.fill('#usageForm [name=amount]', '80');
  assert.match(await page.locator('#uHint').textContent(), /還剩 48 點/);
  await page.click('#usageSheet [type=submit]');
  await page.locator('#pdExpiries', { hasText: '剩 48 點' }).waitFor();
  assert.match(await page.locator('#pdExpiries').textContent(), /原 128 點，已用 80/);
  await page.locator('#pdTimeline', { hasText: '使用到期點數' }).waitFor();
  assert.equal(await page.locator('#pdBalance').textContent(), '220');
  await page.click('#pointSheet .sheet-header [data-close]');
  await page.waitForFunction((n) => Number(document.getElementById('sumExp7').textContent.replace(/[^\d.]/g, '')) === n - 80, before);
  assert.deepEqual(page.errors, []);
  await page.request.delete(`${BASE}/api/points/${p.id}`);
  await page.context().close();
});

test('points: preset expiry rule, estimated batches and the trend chart', async (t) => {
  const page = await phone(t);
  if (!page) return;
  await page.goto(BASE + '/points', { waitUntil: 'networkidle' });
  await page.click('#newPointBtn');
  await page.fill('#pointForm [name=name]', 'OPENPOINT');
  await page.click('#ruleSuggest');
  assert.equal(await page.inputValue('#ruleType'), 'yearly');
  await page.locator('#rulePreview', { hasText: '/12/31 到期' }).waitFor();
  await page.selectOption('#ruleType', 'after');
  await page.fill('#ruleValue', '30');
  await page.locator('#rulePreview', { hasText: '獲得後 30 天到期' }).waitFor();
  await page.click('#pointFormSheet [type=submit]');
  const row = page.locator('#pointList [data-point]', { hasText: 'OPENPOINT' });
  await row.waitFor();
  const id = await row.getAttribute('data-point');
  for (const [amount, daysAgo] of [[300, 26], [120, 2]]) {
    await page.request.post(`${BASE}/api/points/${id}/histories`, { data: { changeType: 'earn', amount, occurredAt: new Date(Date.now() - daysAgo * 86400000).toISOString() } });
  }
  await page.goto(BASE + '/points', { waitUntil: 'networkidle' });
  const soon = page.locator('#expiringList .row', { hasText: 'OPENPOINT' });
  assert.match(await soon.first().textContent(), /估算.*300.*約 4 天後到期/s);

  await page.selectOption('#trendPoint', id);
  await page.locator('#trendChart svg [data-line]').waitFor();
  await page.waitForFunction(() => document.querySelector('#trendChart').textContent.includes('420 點'));
  await page.locator('#trendChart svg').hover();
  await page.waitForFunction(() => /300 點/.test(document.querySelector('#trendChart').firstChild.textContent));

  await row.click();
  await page.locator('#pdExpiries', { hasText: '約 300 點' }).waitFor();
  await page.locator('#pdTrend svg').waitFor();
  await page.locator('#pdExpiries [data-est-confirm]').first().click();
  assert.equal(await page.inputValue('#expiryForm [name=amount]'), '300');
  await page.click('#expirySheet [type=submit]');
  await page.locator('#pdExpiries [data-use-expiry]').waitFor();
  assert.equal(await page.locator('#pdExpiries', { hasText: '約 300 點' }).count(), 0, 'confirmed batch is no longer estimated');
  assert.deepEqual(page.errors, []);
  await page.request.delete(`${BASE}/api/points/${id}`);
  await page.context().close();
});

test('cards are one tap away from every main page, and back returns there', async (t) => {
  const page = await phone(t);
  if (!page) return;
  for (const p of ['/', '/cashback', '/recommend', '/transactions', '/points']) {
    await page.goto(BASE + p, { waitUntil: 'networkidle' });
    await page.click('.appbar a[href$="/tags"]');
    await page.waitForURL('**/tags');
    await page.click('#backBtn');
    await page.waitForURL(BASE + p);
  }
  await page.context().close();
});

test('cards: tiles stay intact, copy the full number, search and edit', async (t) => {
  const page = await phone(t);
  if (!page) return;
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await page.goto(BASE + '/tags', { waitUntil: 'networkidle' });
  const tile = page.locator('#cardList article', { hasText: '玉山 Pi 卡' });
  // A card with a stored number keeps its name and both actions inside its own tile.
  assert.match(await tile.textContent(), /JCB・玉山銀行・•••• 3333/);
  assert.equal(await page.locator('button button').count(), 0);
  const box = await tile.boundingBox();
  for (const sel of ['.line-clamp-2', '[data-copy-pan]', 'text=編輯']) {
    const b = await tile.locator(sel).first().boundingBox();
    assert.ok(b.x >= box.x && b.y >= box.y && b.x + b.width <= box.x + box.width && b.y + b.height <= box.y + box.height, `${sel} inside its tile`);
  }
  await tile.locator('[data-copy-pan]').click();
  await page.locator('.toast', { hasText: '已複製卡號' }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '3560111122223333');
  assert.equal(await page.locator('#cardSheet').isVisible(), false, 'copying does not open the editor');

  await page.fill('#qInput', '3333');
  assert.equal(await page.locator('#cardList article').count(), 1);
  await tile.locator('text=編輯').click();
  assert.match(await page.locator('#savedPanText').textContent(), /3333/);
  await page.fill('#cardForm [name=note]', 'E2E 備註');
  await page.click('#cardSheet [type=submit]');
  await page.locator('.toast', { hasText: '已更新卡片' }).waitFor();
  assert.equal(await tile.locator('[data-copy-pan]').count(), 1, 'an empty number field keeps the stored one');

  // Clipboard refused → the number is shown so it can still be copied by hand.
  await page.evaluate(() => {
    navigator.clipboard.write = () => Promise.reject(new Error('denied'));
  });
  await tile.locator('[data-copy-pan]').click();
  await page.locator('#confirmSheet', { hasText: '3560111122223333' }).waitFor();
  await page.click('#confirmSheet [data-act="ok"]');

  await page.click('#tabs [data-tab="pm"]');
  await page.locator('[data-pm]', { hasText: 'LINE Pay' }).click();
  assert.equal(await page.inputValue('#pmForm [name=name]'), 'LINE Pay');
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('settings: create an API key and use it to report a transaction', async (t) => {
  const page = await phone(t);
  if (!page) return;
  await page.goto(BASE + '/settings', { waitUntil: 'networkidle' });
  await page.fill('#apiKeyForm [name=name]', 'E2E 記帳');
  await page.click('#apiKeyForm button');
  await page.locator('#newToken').waitFor({ state: 'visible' });
  const token = (await page.locator('#newTokenValue').textContent()).trim();
  assert.match(token, /^mcb_/);
  const res = await fetch(BASE + '/api/ingest/card-transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ cardName: 'Pi卡', amount: 77, note: 'E2E API 回報', externalRef: 'e2e-1' })
  });
  assert.equal(res.status, 201);
  await page.goto(BASE + '/transactions', { waitUntil: 'networkidle' });
  assert.match(await page.locator('#txnList').textContent(), /E2E API 回報/);
  await page.context().close();
});

test('theme: the choice in 設定 overrides the device setting and persists across pages', async (t) => {
  const page = await phone(t, { dark: true }); // device prefers dark
  if (!page) return;
  await page.goto(BASE + '/settings', { waitUntil: 'networkidle' });
  const isDark = () => page.evaluate(() => document.documentElement.classList.contains('dark'));
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.equal(await isDark(), true, 'follows the device by default');
  await page.click('#themeSeg [data-theme="light"]');
  assert.equal(await isDark(), false);
  assert.equal(await page.getAttribute('#themeSeg [data-theme="light"]', 'aria-pressed'), 'true');
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  assert.equal(await isDark(), false, 'light choice survives navigation on a dark device');
  assert.equal(await bg(), 'rgb(248, 250, 252)');
  await page.goto(BASE + '/settings', { waitUntil: 'networkidle' });
  await page.click('#themeSeg [data-theme="dark"]');
  await page.emulateMedia({ colorScheme: 'light' }); // device switches to light…
  await page.goto(BASE + '/points', { waitUntil: 'networkidle' });
  assert.equal(await isDark(), true, '…but the explicit dark choice wins');
  assert.equal(await bg(), 'rgb(2, 6, 23)');
  await page.goto(BASE + '/settings', { waitUntil: 'networkidle' });
  await page.click('#themeSeg [data-theme="system"]');
  assert.equal(await isDark(), false, 'back to following the (now light) device');
  await page.context().close();
});

test('dashboard lists every point with its balance and opens it on tap', async (t) => {
  const page = await phone(t, { width: 360 });
  if (!page) return;
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  const rows = page.locator('#pointsList a.row');
  await rows.first().waitFor();
  assert.equal(await rows.count(), 3);
  const text = await page.locator('#pointsList').textContent();
  for (const name of ['全聯福利點', 'LINE Points', '亞洲萬里通']) assert.ok(text.includes(name), name);
  assert.match(text, /12,500/);
  assert.match(await page.locator('#ptValue').textContent(), /NT\$/);
  await page.locator('#pointsList a.row', { hasText: '亞洲萬里通' }).click();
  await page.locator('#pointSheet').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#pdTitle').textContent(), '亞洲萬里通');
  await page.locator('#pdBalance').filter({ hasText: '12,500' }).waitFor();
  await page.context().close();
});

test('card level from the name leads to its perks, which can be added and managed', async (t) => {
  const page = await phone(t, { width: 360 });
  if (!page) return;
  const catalogueOpen = new Date() < new Date(2028, 0, 1);
  await page.goto(BASE + '/tags', { waitUntil: 'networkidle' });
  const tile = page.locator('#cardList article', { hasText: 'LINE Pay JCB 極緻卡' });
  await tile.locator('[data-apply-tier]', { hasText: 'JCB 極緻卡' }).click();
  await page.locator('.toast', { hasText: '已設為 JCB 極緻卡' }).waitFor();
  if (catalogueOpen) {
    await page.locator('#confirmSheet [data-act="ok"]').click();
    await page.waitForURL(/\/perks\?add=1/);
    await page.locator('#catalogSheet').waitFor({ state: 'visible' });
    await page.click('#catalogAdd');
    await page.locator('.toast', { hasText: '已加入' }).waitFor();
    await page.locator('#perkList', { hasText: '星巴克' }).waitFor();
    assert.deepEqual(await offenders(page), [], 'a full list fits a narrow phone');
  }

  // The editor offers the levels of the chosen network and guesses from the name.
  await page.goto(BASE + '/tags', { waitUntil: 'networkidle' });
  assert.match(await tile.textContent(), /JCB 極緻卡・中國信託/);
  await page.locator('#cardList article', { hasText: 'LINE Pay VISA 無限卡' }).locator('text=編輯').click();
  assert.equal(await page.locator('#tierField').isVisible(), false);
  await page.locator('#tierGuess', { hasText: 'VISA 無限卡' }).click();
  assert.equal(await page.inputValue('#cardForm [name=network]'), 'visa');
  assert.equal(await page.inputValue('#cardForm [name=tier]'), 'infinite');
  await page.selectOption('#cardForm [name=network]', 'jcb');
  assert.equal(await page.inputValue('#cardForm [name=tier]'), '', 'a level belongs to its network');
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('a perk of my own: opening result, use, and a hint on 刷哪張', async (t) => {
  const page = await phone(t);
  if (!page) return;
  const open = new Date(Date.now() - 5 * 60000);
  const p2 = (n) => String(n).padStart(2, '0');
  const stamp = await page.evaluate((ms) => { // written in Taipei time, like the form
    const d = new Date(ms); const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }, open.getTime());
  assert.match(stamp, new RegExp(`:${p2(open.getMinutes())}$`));
  await page.goto(BASE + '/perks', { waitUntil: 'networkidle' });
  await page.click('#addBtn');
  await page.fill('#perkForm [name=title]', 'E2E 咖啡半價');
  await page.locator('#fCards button', { hasText: 'LINE Pay VISA 無限卡' }).click();
  await page.selectOption('#perkForm [name=openType]', 'dates');
  assert.equal(await page.locator('#perkForm [name=days]').isVisible(), false);
  await page.fill('#perkForm [name=dates]', stamp);
  await page.fill('#perkForm [name=limit_total]', '2');
  await page.fill('#perkForm [name=keywords]', 'E2E咖啡');
  await page.click('#formSheet [type=submit]');
  const awaiting = page.locator('#awaitingList > div', { hasText: 'E2E 咖啡半價' }); // catalogue perks may be waiting too
  await awaiting.locator('[data-result="claimed"]').click();
  await page.locator('#pendingList', { hasText: 'E2E 咖啡半價' }).waitFor();
  assert.equal(await awaiting.count(), 0);

  await page.goto(BASE + `/recommend?amount=100&merchant=${encodeURIComponent('E2E咖啡')}`, { waitUntil: 'networkidle' });
  const hint = page.locator('a.row', { hasText: 'E2E 咖啡半價' });
  assert.match(await hint.textContent(), /總共剩 1 次.*已搶到，可以用/);
  await hint.click();
  await page.locator('#detailSheet').waitFor({ state: 'visible' });
  await page.locator('#detailSheet [data-use]').click();
  await page.locator('#detailSheet .badge', { hasText: '已使用' }).waitFor();
  await page.click('#detailSheet [data-log]');
  await page.click('#logSheet [type=submit]');
  await page.locator('.toast', { hasText: '已記錄' }).first().waitFor();
  await page.locator('#detailSheet', { hasText: /0\s*\/\s*2 次/ }).waitFor();
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('perks: calendar address and pasting an update', async (t) => {
  const page = await phone(t);
  if (!page) return;
  await page.goto(BASE + '/perks', { waitUntil: 'networkidle' });
  await page.click('#syncBtn');
  await page.click('#calOn');
  const url = page.locator('#syncSheet', { hasText: /\/api\/calendar\/perks\/[0-9a-f]+\.ics/ });
  await url.waitFor();
  const paste = page.locator('#syncSheet textarea');
  await paste.fill('這是更新：\n```json\n{ "perks": [{ "externalRef": "e2e:paste", "title": "E2E 貼上的權益", "limits": [{ "count": 4, "per": "year" }] }] }\n```');
  await page.locator('#syncSheet button', { hasText: '匯入' }).click();
  await page.locator('#perkList', { hasText: 'E2E 貼上的權益' }).waitFor({ state: 'attached' });
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('cards: fill in a fee, read the review, retire a card and bring it back', async (t) => {
  const page = await phone(t);
  if (!page) return;
  await page.goto(BASE + '/tags', { waitUntil: 'networkidle' });
  const tile = page.locator('#cardList article', { hasText: '台新 @GoGo' });
  await tile.locator('button', { hasText: '編輯' }).click();
  await page.fill('#cardForm [name=annualFee]', '1200');
  await page.fill('#cardForm [name=feeWaiveCount]', '2');
  await page.click('#cardSheet [type=submit]');
  await page.locator('.toast', { hasText: '已更新卡片' }).waitFor();
  await page.click('#tabs [data-tab=review]');
  const review = page.locator('#reviewList article', { hasText: '台新 @GoGo' });
  await review.waitFor();
  assert.match(await review.textContent(), /年費 NT\$1,200/);
  assert.match(await page.locator('#reviewList').textContent(), /近 12 個月淨賺/);
  await review.click();
  await page.locator('#cardSheet').waitFor({ state: 'visible' });
  assert.equal(await page.inputValue('#cardForm [name=annualFee]'), '1200');
  await page.selectOption('#cardForm [name=kind]', 'bank');
  assert.equal(await page.locator('#planSection').isVisible(), false, 'a bank account has no bill or fee');

  await page.click('#cArchive');
  await page.locator('.toast', { hasText: '已停用' }).waitFor();
  await page.click('#tabs [data-tab=card]');
  const retired = page.locator('#cardList details', { hasText: '台新 @GoGo' });
  await retired.locator('summary').click();
  await page.goto(BASE + '/transactions?new=1', { waitUntil: 'networkidle' });
  assert.equal(await page.locator('#cardPick button', { hasText: '台新 @GoGo' }).count(), 0, 'no longer offered for a new purchase');
  assert.equal(await page.locator('#cardPick button', { hasText: '國泰 CUBE' }).count(), 1);
  assert.equal(await page.locator('#fCard option', { hasText: '台新 @GoGo' }).count(), 1, 'its purchases can still be filtered');

  await page.goto(BASE + '/tags', { waitUntil: 'networkidle' });
  await retired.locator('summary').click();
  await retired.locator('article', { hasText: '台新 @GoGo' }).locator('button', { hasText: '編輯' }).click();
  await page.click('#cArchive');
  await page.locator('.toast', { hasText: '已恢復使用' }).waitFor();
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('刷哪張: paying in parts, usual shops, and what was missed', async (t) => {
  const page = await phone(t);
  if (!page) return;
  await page.goto(BASE + '/recommend?amount=12000', { waitUntil: 'networkidle' });
  const split = page.locator('#results section', { hasText: '筆更划算' });
  assert.match(await split.textContent(), /拆成 [23] 筆更划算.*多 NT\$\d/s);

  await page.click('#views [data-view=shops]');
  const shop = page.locator('#shops [data-shop]', { hasText: '全聯' });
  assert.match(await shop.textContent(), /平常刷 國泰 CUBE/);
  await shop.click();
  await page.locator('#results').locator('text=最划算').first().waitFor();
  assert.match(await page.inputValue('#merchant'), /全聯/);
  assert.ok(Number(await page.inputValue('#amount')) > 0);

  await page.click('#views [data-view=missed]');
  await page.locator('#missed', { hasText: /少拿|沒有交易/ }).waitFor();
  await page.click('#missedSwitch [data-switch=any]');
  await page.locator('#missed', { hasText: /店家不一定收|沒有交易/ }).waitFor();
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('points campaign: pick the point, and a receipt adds to its balance', async (t) => {
  const page = await phone(t);
  if (!page) return;
  const balance = async () => (await (await page.request.get(BASE + '/api/points')).json()).find((p) => p.name === 'LINE Points').currentBalance;
  const before = await balance();
  const ev = (await (await page.request.get(BASE + '/api/cashback?status=all')).json()).find((e) => e.title === 'CUBE 玩數位 3%');
  await page.goto(BASE + `/cashback?open=${ev.id}`, { waitUntil: 'networkidle' });
  await page.locator('.sheet-root:not([hidden])', { hasText: 'LINE Points' }).waitFor();
  await page.locator('.sheet-root:not([hidden]) button', { hasText: '入帳' }).first().click();
  await page.locator('#addToPointWrap').waitFor({ state: 'visible' });
  await page.fill('#receiptForm [name=receivedAmount]', '30');
  await page.check('#receiptForm [name=addToPoint]');
  await page.locator('#receiptForm').evaluate((f) => f.requestSubmit());
  await page.locator('.toast').first().waitFor();
  assert.equal(await balance(), before + 30);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('settings: a lists-only key reads the shared lists and nothing else', async (t) => {
  const page = await phone(t);
  if (!page) return;
  await page.goto(BASE + '/settings', { waitUntil: 'networkidle' });
  assert.equal(await page.textContent('#listsUrl'), `${BASE}/api/external/lists`);
  assert.equal(await page.textContent('#mcpUrl'), `${BASE}/mcp`);
  await page.fill('#apiKeyForm [name=name]', '清單工具');
  await page.selectOption('#apiKeyForm [name=scope]', 'lists');
  await page.click('#apiKeyForm [type=submit]');
  await page.waitForFunction(() => /^mcb_/.test(document.getElementById('newTokenValue').textContent));
  const headers = { 'X-API-Key': await page.textContent('#newTokenValue') };
  const url = await page.textContent('#listsUrl');
  const lists = await (await fetch(url, { headers })).json();
  assert.ok(lists.cards.length > 3 && !lists.cards.some((c) => c.name === '悠遊聯名卡（舊）'));
  assert.equal((await fetch(`${BASE}/api/external/summary`, { headers })).status, 403);
  const row = page.locator('#apiKeys select');
  await row.last().selectOption('read');
  await page.locator('.toast', { hasText: '唯讀' }).waitFor();
  assert.equal((await fetch(`${BASE}/api/external/summary`, { headers })).status, 200);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});
