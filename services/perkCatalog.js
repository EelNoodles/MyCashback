'use strict';

/**
 * Ready-made 2027 perks, offered to cards whose level matches. Compiled
 * 2026-12-31 from the owner's own perk research plus a cross-check against
 * news coverage. `sourceKind: 'media'` marks what no issuer page confirmed.
 * Dates and quotas change yearly: add a new pack instead of editing an old one.
 */

const { formatDateOnly } = require('./rewardEngine');

const CHECKED = '2026-12-31';
const YEAR = { startDate: '2027-01-01', endDate: '2027-12-31' };
const JCB_URL = 'https://www.specialoffers.jcb/zh-tw/services/other/cardoffers27/';
const JCB_BOOK = 'https://vip.canlead.com.tw/jcb/premium/';
const VISA_NEWS = 'https://pokem.tw/visa-2027-benefits/';
const MC_NEWS = 'https://pokem.tw/mastercard-2027-benefits/';
const CTBC_URL = 'https://www.ctbcbank.com/twrbo/zh_tw/cc_index/cc_additional/cc_add_index/cc_add_airporttransfer.html';

const monthly = (time, extra = {}) => ({ days: [1], time, from: '2027-01-01', ...extra });
/** JCB dining drops: first round on 1/4, then the 1st, 11th and 21st. */
const jcbDrop = (time) => ({ days: [1, 11, 21], time, from: '2027-01-11', dates: [`2027-01-04T${time}`] });
const DROP = {
  useByRule: 'month_end',
  prep: '先在米嚕喜（JCB 台灣活動網站）註冊並綁定這張卡，沒綁不能登錄；結帳要刷實體卡'
};
const PHYSICAL = '結帳刷實體卡，多數優惠不接受 LINE Pay、Apple Pay 等行動支付';
const lim = (o) => ['day', 'month', 'year', 'total'].filter((p) => o[p]).map((per) => ({ count: o[per], per }));

const JCB_ETERNITY = [
  {
    ref: 'lounge', title: '台日韓機場貴賓室 / 餐廳免費 2 小時', category: 'lounge', quota: '300 次/月', openRule: monthly('00:00'), limits: lim({ year: 4 }),
    threshold: '無消費門檻；額滿後每次 900 元', prep: '備好實體卡、護照英文姓名、手機、預計使用日期；會做 NT$1 驗證但不請款', bookUrl: `${JCB_BOOK}viproom/`,
    detail: '桃園、松山、成田、羽田、關西、福岡、仁川、金海等指定機場。現場出示電子卡、登機證與護照。'
  },
  {
    ref: 'overseas-transfer', title: '日韓機場接送折 1,000 元', category: 'transfer', quota: '300 趟/月（以乘車日計）', openRule: { dates: ['2027-01-01T00:00'] }, limits: lim({ year: 2 }),
    threshold: '無消費門檻', bookUrl: JCB_BOOK, detail: '原優惠價 1,600 元起再折 1,000 元。1/6 起可用車，3 個工作天前預約。'
  },
  {
    ref: 'luggage', title: '日韓機場行李配送免費', category: 'travel', quota: '300 件/月（以使用日計）', openRule: { dates: ['2027-01-01T00:00'] }, limits: lim({ year: 8 }),
    threshold: '無消費門檻，每單至少 2 件', bookUrl: JCB_BOOK, detail: '每卡每年 8 件（次數以件計）。1/7 起可配送。'
  },
  {
    ref: 'home-transfer-round', title: '國內機場接送免費（來回）', category: 'transfer', quota: '250 組/月', openRule: monthly('00:00', { from: '2027-02-01' }), limits: lim({ year: 1 }),
    threshold: '單筆國際機票或國外團費 60,000 元以上', bookUrl: JCB_BOOK,
    detail: '1 到 3 月乘車已開放；之後每月 1 日開放往後第 3 個月。5 個工作天前預約，春節用車最晚 1/20。', note: '官網沒寫幾點開放，先以 00:00 提醒'
  },
  {
    ref: 'home-transfer-single', title: '國內機場接送免費（單程）', category: 'transfer', quota: '1,000 趟/月', openRule: monthly('00:00', { from: '2027-02-01' }), limits: lim({ year: 1 }),
    threshold: '單筆機票或團費 30,000 元以上，不能和來回共用同一筆', bookUrl: JCB_BOOK,
    detail: '1 到 3 月乘車已開放；之後每月 1 日開放往後第 3 個月。5 個工作天前預約，春節用車最晚 1/20。', note: '官網沒寫幾點開放，先以 00:00 提醒'
  },
  {
    ref: 'hsr', title: '高鐵商務艙折 500 元', category: 'travel', quota: '300 次/月', openRule: { dates: ['2027-01-01T00:00'] }, limits: lim({ year: 3 }),
    threshold: '單筆滿 1,000 元', keywords: '高鐵', detail: '可訂 28 日內班次，先開放電話預約，線上陸續開放。'
  },
  {
    ref: 'linego-airport', title: 'LINE GO 桃園機場到雙北 700 元起', category: 'transfer', quota: '800 趟/月', openRule: monthly('00:00'), limits: lim({ month: 1 }),
    threshold: '無消費門檻', prep: '在 LINE GO 綁實體卡，綁 LINE Pay 不算', keywords: 'LINE GO', detail: '原價 1,200 元。春節用車 1/22 截止且加 600 元。'
  },
  {
    ref: 'linego-taxi', title: 'LINE GO 計程車折 50 再送 50', category: 'travel', quota: '2,000 趟/月', openRule: monthly('00:00'), limits: lim({ month: 2 }),
    threshold: '無，每個月都要重新登記', prep: '在 LINE GO 綁實體卡，綁 LINE Pay 不算', keywords: 'LINE GO'
  },
  {
    ref: 'starlux', title: '星宇日韓來回機票折 1,000 元', category: 'travel', quota: '300 名/月', openRule: monthly('00:00'), limits: lim({ month: 1 }),
    threshold: '無最低消費', keywords: '星宇', detail: '1 月優惠適用 1/1 到 3/31 出發的行程。'
  },
  { ref: 'kkday', title: 'KKday 滿 2,500 折 250', category: 'travel', quota: '1,000 組/月', openRule: monthly('00:00'), limits: lim({ month: 1 }), threshold: '滿 2,500 元', keywords: 'KKday' },
  { ref: 'klook', title: 'Klook 滿 2,500 折 250', category: 'travel', quota: '1,000 組/月', openRule: monthly('00:00'), limits: lim({ month: 1 }), threshold: '滿 2,500 元', keywords: 'Klook' },
  {
    ref: 'tigerair', title: '台灣虎航日韓來回最高 9 折加免費選位', category: 'travel', quota: '800 組/月', openRule: monthly('10:00', { from: '2027-02-01', dates: ['2027-01-04T10:00'] }),
    limits: lim({ month: 1 }), threshold: '無', keywords: '虎航', note: '遇假日順延，請以官網當月公告為準'
  },
  {
    ref: 'liontravel', title: '雄獅日韓團費折 1,000 元', category: 'travel', quota: '300 名/月', openRule: monthly('10:00', { from: '2027-02-01', dates: ['2027-01-04T10:00'] }),
    limits: lim({ month: 1 }), threshold: '指定團體行程，本人要參團', keywords: '雄獅', note: '遇假日順延；1/4 為推算，請以官網當月公告為準'
  },
  {
    ref: 'wafu', title: '和風饗宴：平日午餐第二人半價', category: 'dining', quota: '200 組/週', openRule: { weekday: 1, time: '10:00', from: '2027-01-04' }, limits: lim({ month: 1, year: 3 }),
    threshold: '兩人同行，另加 10% 服務費', detail: '每週一開放下一週。沒到場 1 次，全年資格取消。'
  },
  {
    ref: 'premium-table', title: '極緻名席：高級日本料理', category: 'dining', quota: '全部餐廳合計 30 組/月',
    openRule: { dates: ['2027-01-05T11:00', '2027-01-07T11:00', '2027-01-12T11:00'] }, threshold: '線上預付兩人餐費',
    detail: '1/5 yuu 肉割烹（1/20 用餐，10,455 元）；1/7 綾割烹（1/22 用餐，13,552 元）；1/12 THE UKAI TAIPEI（鐵板燒 1/28 15,340 元、割烹 1/29 8,712 元）。1/29 公布 2 月餐廳。',
    note: '2 月以後的餐廳與時間要等每月公告，再加進「指定日期」'
  },
  { ref: 'starbucks', title: '星巴克大杯指定飲品半價', category: 'dining', quota: '4,000 次/檔', openRule: jcbDrop('10:30'), limits: lim({ month: 1, year: 3 }), threshold: '無', keywords: '星巴克\nStarbucks', ...DROP },
  { ref: 'dining-tw', title: '食在台系滿 500 折 50', category: 'dining', quota: '1,500 次/檔', openRule: jcbDrop('13:00'), limits: lim({ month: 1 }), threshold: '單筆滿 500 元', ...DROP },
  { ref: 'hands-lopia', title: 'HANDS、LOPIA 滿 1,000 折 100', category: 'shopping', quota: '2,000 次/檔', openRule: jcbDrop('13:00'), limits: lim({ month: 1 }), threshold: '單筆滿 1,000 元', keywords: 'HANDS\nLOPIA', ...DROP },
  { ref: 'dining-kr', title: '食在韓系滿 500 折 50', category: 'dining', quota: '1,500 次/檔', openRule: jcbDrop('14:00'), limits: lim({ month: 1 }), threshold: '單筆滿 500 元', ...DROP },
  { ref: 'dining-jp', title: '食在日系滿 500 折 50', category: 'dining', quota: '5,000 次/檔', openRule: jcbDrop('15:00'), limits: lim({ month: 1 }), threshold: '單筆滿 500 元', keywords: '壽司郎\n大戶屋', detail: '壽司郎、大戶屋等 10 個品牌。', ...DROP },
  {
    ref: 'familymart', title: '全家滿 200 送 50', category: 'shopping', quota: '2,000 次/檔', openRule: jcbDrop('15:00'), limits: lim({ month: 1 }),
    threshold: '全盈+PAY 綁 JCB，當月累積滿 200 元', keywords: '全家\nFamilyMart', detail: '次月底回饋。', ...DROP, prep: '先在米嚕喜註冊並綁卡；付款用全盈+PAY 綁這張 JCB'
  },
  { ref: 'hsr-free', title: '高鐵自由配', category: 'travel', endDate: '2027-06-30', detail: '3 個工作天前預約，連假 7 個工作天前。', keywords: '高鐵' },
  { ref: 'airport-parking', title: '桃園機場停車每天 160 元起', category: 'parking', detail: '前 3 天每天 160 元，第 4 天起每天 200 元，至少停 3 天，1/7 起可用。', keywords: '停車' },
  { ref: 'star-dining', title: '國內星級餐廳 95 折', category: 'dining', threshold: '需預約', detail: '共 8 家餐廳。' },
  { ref: 'stay', title: '日系與日韓頂級旅宿優惠', category: 'hotel', detail: '國內日系旅宿 10 家，日韓頂級旅宿 18 家。' }
].map((p) => ({ sourceUrl: JCB_URL, sourceKind: 'official', provider: 'network', prep: p.openRule ? PHYSICAL : null, ...p }));

const VISA_INFINITE = [
  {
    ref: 'hotel', title: '國內精選飯店優惠價 7,700 元起', category: 'hotel', quota: '50 間/月', openRule: monthly('09:00'), limits: lim({ month: 1, year: 3 }),
    threshold: '無消費門檻', detail: '每月 1 日開放未來 3 個月，入住 7 天前預約。', sourceKind: 'official'
  },
  {
    ref: 'dining', title: '頂級饗宴：平日兩人同行一人免費', category: 'dining', quota: '50 組/月', limits: lim({ year: 3 }), threshold: '另付 10% 服務費；3 個工作天前預約',
    bookUrl: 'https://www.freeliving.com.tw/visa/vi/food_list.aspx', sourceKind: 'official', detail: '每戶每年 3 次。'
  },
  {
    ref: 'transfer', title: '國內機場接送 475 元起', category: 'transfer', quota: '1,500 趟/月', limits: lim({ year: 4 }), threshold: '先刷國際機票全額或國外團費八成以上',
    detail: '3 個工作天前預約。', sourceKind: 'official'
  },
  { ref: 'overseas-transfer', title: '海外機場接送 920 元起', category: 'transfer', detail: '日本、韓國、香港、澳門、泰國。', sourceKind: 'media' },
  { ref: 'michelin', title: '米其林與人氣餐廳兩人同行 6 折', category: 'dining', threshold: '滿 2,500 元，最高折 1,200 元，在 EZTABLE 的 Visa 專頁訂', keywords: 'EZTABLE', sourceKind: 'media' },
  { ref: 'ota', title: 'Agoda 93 折、Trip.com 機票 97 折 / 住宿 92 折', category: 'travel', keywords: 'Agoda\nTrip.com', sourceKind: 'media' },
  { ref: 'golf', title: '高爾夫球場與練習場優惠價', category: 'other', limits: lim({ year: 3 }), sourceKind: 'media' }
].map((p) => ({ sourceUrl: VISA_NEWS, provider: 'network', ...p }));

const MC_WORLD = [
  {
    ref: 'hotel', title: '精品旅宿優惠價 3,500 元起', category: 'hotel', quota: '每月限量（數字未公布）', openRule: monthly('10:00'), limits: lim({ month: 1 }),
    threshold: '無消費門檻', detail: '全台 12 家，平日價。先到活動網站取得序號，再致電飯店，入住 7 天前訂房。'
  },
  {
    ref: 'dining', title: '星級饗宴平日 65 折或 75 折', category: 'dining', quota: '每月限量（數字未公布）', limits: lim({ month: 1 }), threshold: '需先線上購買，假日不適用',
    note: '開賣時間還沒公布，確認後請補上開放時間'
  },
  {
    ref: 'transfer', title: '機場接送 528 元起', category: 'transfer', quota: '2,500 趟/月', limits: lim({ year: 4 }), threshold: '6 個月內單筆國外機票或團費滿 10,000 元',
    note: '價格來自預約商，還沒有用萬事達官網確認'
  },
  { ref: 'apac-dining', title: '亞太指定餐廳 85 到 90 折', category: 'dining', endDate: '2027-09-30', threshold: '24 小時前訂位，不限次數' }
].map((p) => ({ sourceUrl: MC_NEWS, sourceKind: 'media', provider: 'network', ...p }));

const CTBC_GENERAL = [{ months: 1, amount: 20000 }, { months: 3, amount: 100000 }, { months: 12, amount: 600000 }];
const CTBC_TOP = [
  { ref: 'lounge', title: '機場貴賓室免費', category: 'lounge', limits: lim({ year: 4 }), spendRule: CTBC_GENERAL, detail: '環亞、東方宇逸每次 3 小時，高雄南苑 2 小時。直接刷卡入場，不用登錄。' },
  { ref: 'transfer', title: '機場接送免費（單程）', category: 'transfer', limits: lim({ year: 2 }), spendRule: [{ months: 12, amount: 600000 }], detail: '3 個工作天前預約，連假 7 個工作天前，最早 90 天前。春節用車 1/22 截止。' },
  { ref: 'airport-parking', title: '機場停車免費', category: 'parking', limits: lim({ year: 24 }), spendRule: CTBC_GENERAL, keywords: '停車', detail: '每次最長 30 天，桃園、高雄各 2 座指定停車場，先預約。' },
  { ref: 'city-parking', title: '市區停車免費 2 小時', category: 'parking', limits: lim({ day: 1, month: 10 }), spendRule: CTBC_GENERAL, keywords: '停車', detail: '要用實體卡。' },
  { ref: 'roadside', title: '道路救援', category: 'other', limits: lim({ year: 3 }), spendRule: [{ months: 1, amount: 3000 }, { months: 3, amount: 9000 }], detail: '每次拖吊 100 公里內，要先登錄車號。' },
  { ref: 'insurance', title: '旅平險 5,000 萬與旅遊不便險', category: 'insurance', threshold: '用卡付清全部交通票款', detail: '班機延誤、行李延誤各 1 萬元，行李遺失 3 萬元，文件重置 5,000 元，行程縮短 3 萬元。' }
].map((p) => ({ sourceUrl: CTBC_URL, sourceKind: 'official', provider: 'bank', note: '次數按戶計算，兩張頂級卡共用', ...p }));

const PACKS = [
  { key: 'jcb-eternity-2027', title: 'JCB 極緻卡 2027 權益', match: (c) => c.network === 'jcb' && c.tier === 'eternity', items: JCB_ETERNITY },
  { key: 'visa-infinite-2027', title: 'Visa 無限卡 2027 權益', match: (c) => c.network === 'visa' && c.tier === 'infinite', items: VISA_INFINITE },
  { key: 'mc-world-2027', title: 'Mastercard 世界卡 2027 權益', match: (c) => c.network === 'mastercard' && c.tier === 'world', items: MC_WORLD },
  {
    key: 'ctbc-linepay-2027', title: '中信 LINE Pay 頂級卡 2027 權益', shared: true,
    // The LINE Pay co-brand is only issued by 中國信託, so the name is enough.
    match: (c) => ['infinite', 'eternity'].includes(c.tier) && /line\s*pay/i.test(`${c.name} ${c.aliases || ''}`), items: CTBC_TOP
  }
].map((p) => ({
  ...p,
  items: p.items.map((item) => ({ ...YEAR, verifiedAt: CHECKED, ...item }))
}));

/**
 * Catalogue entries for a user's cards. Network perks are counted per card, so
 * each card gets its own copy; a `shared` pack is one entry linked to every
 * matching card because the bank counts uses per household.
 */
function packsFor(cards, now = new Date()) {
  const today = formatDateOnly(now);
  return PACKS.flatMap((pack) => {
    const items = pack.items.filter((i) => !i.endDate || i.endDate >= today);
    const mine = items.length ? cards.filter(pack.match) : [];
    const groups = pack.shared ? (mine.length ? [mine] : []) : mine.map((c) => [c]);
    return groups.map((group) => ({
      key: pack.shared ? pack.key : `${pack.key}@${group[0].id}`,
      title: pack.title,
      shared: !!pack.shared,
      cards: group,
      items: items.map(({ ref, ...item }) => ({ ...item, externalRef: `${pack.key}:${ref}${pack.shared ? '' : `@${group[0].id}`}` }))
    }));
  });
}

module.exports = { PACKS, packsFor };
