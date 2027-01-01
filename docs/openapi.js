'use strict';

/**
 * OpenAPI 3.0 description of every HTTP endpoint the server exposes.
 *
 * This is the single source of truth for the API docs: it's served at
 * GET /api/docs/openapi.json, rendered by the in-app「API 串接文件」page
 * (/developers), and exported to docs/API.md by `npm run docs:api`.
 * test/integration/apiDocs.test.js fails if any Express route is missing here.
 */

// ─────────────────────────────────────────────────────────────
// Shared schemas
// ─────────────────────────────────────────────────────────────

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const arr = (items) => ({ type: 'array', items });
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const num = (description, extra = {}) => ({ type: 'number', description, ...extra });
const int = (description, extra = {}) => ({ type: 'integer', description, ...extra });
const bool = (description, extra = {}) => ({ type: 'boolean', description, ...extra });
const date = (description) => ({ type: 'string', format: 'date', description, example: '2026-11-30' });
const dateTime = (description) => ({ type: 'string', format: 'date-time', description });
const nullable = (s) => ({ ...s, nullable: true });
const obj = (properties, required, description) => ({ type: 'object', description, properties, ...(required ? { required } : {}) });

const schemas = {
  Error: obj({
    error: str('錯誤代碼（大寫英文，程式判斷用）', { example: 'AMOUNT_INVALID' }),
    message: str('給人看的中文錯誤說明', { example: 'amount 必須是大於 0 的數字' })
  }, ['error'], '所有 4xx/5xx 錯誤的共同格式；部分錯誤會附帶額外欄位（例如 knownCards）'),

  Ok: obj({ ok: bool('固定為 true', { example: true }) }),

  CardRef: obj({
    id: int('卡片 ID'), name: str('卡片名稱'), imageUrl: nullable(str('卡面圖片相對路徑')), color: nullable(str('代表色')),
    network: nullable(str('發卡組織', { enum: ['visa', 'mastercard', 'jcb', 'amex', 'unionpay', 'other'] }))
  }),
  PaymentMethodRef: obj({ id: int('支付方式 ID'), name: str('名稱'), imageUrl: nullable(str('圖片相對路徑')) }),

  Card: obj({
    id: int('卡片 ID'),
    name: str('名稱（同一使用者不可重複）', { example: '玉山 Pi 卡' }),
    kind: str('類型', { enum: ['credit', 'debit', 'bank', 'other'] }),
    issuer: nullable(str('發卡銀行')),
    lastFour: nullable(str('卡號末四碼（由完整卡號自動擷取）')),
    hasPan: bool('是否已儲存加密的完整卡號'),
    network: nullable(str('發卡組織', { enum: ['visa', 'mastercard', 'jcb', 'amex', 'unionpay', 'other'] })),
    tier: nullable(str('卡片等級代碼，依發卡組織而定，例如 visa：infinite（無限卡）、jcb：eternity（極緻卡）、mastercard：world（世界卡）')),
    tierLabel: nullable(str('卡片等級名稱', { example: 'VISA 無限卡' })),
    imageUrl: nullable(str('卡面圖片路徑')),
    color: nullable(str('代表色')),
    aliases: nullable(str('別名（換行分隔）；外部回報的卡片名稱符合任一別名也能對應')),
    note: nullable(str('備註')),
    transactionCount: int('此卡的交易筆數（列表時提供）'),
    eventCount: int('綁定此卡的活動數（列表時提供）'),
    perkCount: int('綁定此卡的權益數（列表時提供）'),
    perkOfferCount: int('內建目錄中符合此卡等級、還沒加入的權益數（列表時提供）'),
    tierSuggestion: nullable(ref('TierSuggestion')),
    archivedAt: nullable(dateTime('停用時間；null=使用中。停用的卡不會出現在建議、選單與清單 API，紀錄都保留')),
    statementDay: nullable(int('每月結帳日（1-31；大於當月天數時取月底）')),
    dueDay: nullable(int('每月繳款日（1-31）')),
    annualFee: nullable(num('年費（元）；0=免年費、null=未填')),
    feeMonth: nullable(int('幾月收年費（1-12）；null 時以日曆年計算')),
    feeWaiveAmount: nullable(num('一年刷滿多少免年費')),
    feeWaiveCount: nullable(int('一年刷滿幾筆免年費（與金額擇一達成）')),
    feeWaiveNote: nullable(str('其他免年費條件'))
  }),

  MasterCard: obj({
    id: int('卡片 ID（固定不變，改名也一樣）'), name: str('名稱'), aliases: arr(str('別名')), kind: str('類型', { enum: ['credit', 'debit', 'bank', 'other'] }),
    issuer: nullable(str('發卡銀行')), network: nullable(str('發卡組織')), tier: nullable(str('等級代碼')), tierLabel: nullable(str('等級名稱')), lastFour: nullable(str('末四碼')),
    statementDay: nullable(int('結帳日')), dueDay: nullable(int('繳款日')), color: nullable(str('代表色')), imageUrl: nullable(str('卡面絕對網址')), note: nullable(str('備註')),
    active: bool('是否使用中（只有帶 archived=1 才會出現 false）'), updatedAt: dateTime('最後修改時間'),
    transactionCount: int('交易筆數（usage=1 時提供）'), lastUsedAt: nullable(dateTime('最近一次使用（usage=1 時提供）'))
  }, null, '給其他工具同步用的卡片資料，不含完整卡號'),
  MasterPaymentMethod: obj({
    id: int('支付方式 ID（固定不變）'), name: str('名稱'), aliases: arr(str('別名')), color: nullable(str('代表色')), imageUrl: nullable(str('圖片絕對網址')), note: nullable(str('備註')),
    active: bool('是否使用中'), updatedAt: dateTime('最後修改時間'),
    transactionCount: int('交易筆數（usage=1 時提供）'), lastUsedAt: nullable(dateTime('最近一次使用（usage=1 時提供）'))
  }),

  CardReview: obj({
    generatedAt: dateTime('產生時間'), from: date('統計起日'), to: date('統計迄日'),
    totals: obj({ spend: num('消費'), rewards: num('回饋'), perkValue: num('權益價值'), fees: num('要付的年費'), net: num('淨賺') }),
    cards: arr(obj({
      card: obj({ id: int('卡片 ID'), name: str('名稱'), issuer: nullable(str('發卡銀行')), color: nullable(str('代表色')), imageUrl: nullable(str('卡面')), network: nullable(str('發卡組織')), tierLabel: nullable(str('等級')), lastFour: nullable(str('末四碼')) }),
      spend: num('近 12 個月消費'), transactionCount: int('筆數'), lastUsedAt: nullable(dateTime('最近一次使用')),
      rewards: num('依活動計算的回饋（元；點數以每點價值換算）'), rewardRate: nullable(num('回饋率 %')),
      topEvents: arr(obj({ title: str('活動名稱'), value: num('回饋（元）') }, null, '貢獻最多的三個活動')),
      perkCount: int('權益數'), perkUses: int('使用次數'), perkValue: num('使用次數 × 每次約值'), perksWithoutValue: int('用過但沒填每次約值的權益數'),
      billing: nullable(obj({
        nextClose: nullable(date('下次結帳日')), daysToClose: nullable(int('幾天後結帳')), due: nullable(date('下次繳款日')), daysToDue: nullable(int('幾天後繳款')),
        closed: nullable(bool('要繳的那期是否已結帳')), amount: nullable(num('要繳的那期刷了多少（依交易紀錄）')), openAmount: nullable(num('未結帳的這期已刷多少'))
      })),
      fee: nullable(obj({
        fee: num('年費'), state: str('free=免年費、met=已達免年費條件、pending=還沒達到、manual=只有無法自動判斷的條件、charged=一定要付', { enum: ['free', 'met', 'pending', 'manual', 'charged'] }),
        payable: num('以目前狀況要付的年費'), periodStart: date('計算起日'), periodEnd: date('計算迄日'), chargeMonth: nullable(str('收取月份 YYYY-MM')), daysLeft: int('剩幾天'),
        needAmount: nullable(num('要刷滿')), needCount: nullable(int('要刷滿幾筆')), spent: num('期間已刷'), count: int('期間筆數'),
        remainingAmount: nullable(num('還差多少')), remainingCount: nullable(int('還差幾筆')), note: nullable(str('其他條件'))
      })),
      net: num('回饋＋權益價值−要付的年費'),
      advice: nullable(str('good=值得留、not_worth=年費高過拿到的、reach_waiver=120 天內要達到免年費門檻、unused=一年沒刷、fee_missing=沒填年費', { enum: ['good', 'not_worth', 'reach_waiver', 'unused', 'fee_missing'] }))
    }, null, '依淨賺由高到低'))
  }),

  TierSuggestion: obj({
    network: str('發卡組織'), tier: str('卡片等級代碼'), label: str('卡片等級名稱', { example: 'JCB 極緻卡' })
  }, null, '從卡片名稱或別名判斷出的等級'),

  PerkOpenRule: obj({
    days: arr(int('每月幾號（1-31）')), weekday: int('每週幾（1=週一 … 7=週日）；與 days 擇一'), time: str('幾點開放（HH:MM，台灣時間）', { example: '10:30' }),
    from: date('從這天起套用固定規則'), until: date('固定規則的最後一天'), dates: arr(str('另外指定的開放時間 YYYY-MM-DDTHH:MM', { example: '2027-01-04T10:30' }))
  }, null, '開放登錄的時間：每月固定日、每週固定一天、指定日期，後者可與前兩者並用'),
  PerkClaim: obj({
    id: int('紀錄 ID'), status: str('claimed=搶到還沒用、used=已使用（兩者會佔次數）、missed=沒搶到、skipped=這次不搶', { enum: ['claimed', 'used', 'missed', 'skipped'] }),
    openAt: nullable(dateTime('對應哪一次開放；手動記錄時為 null')), quantity: int('次數'), claimedAt: dateTime('取得時間，用來計算屬於哪個月 / 哪一年'),
    usedAt: nullable(dateTime('使用時間')), useBy: nullable(date('使用期限')), note: nullable(str('備註'))
  }),
  Perk: obj({
    id: int('權益 ID'), externalRef: nullable(str('外部識別碼；重複匯入時用來更新同一筆')), title: str('名稱'),
    category: str('分類', { enum: ['lounge', 'transfer', 'travel', 'hotel', 'dining', 'shopping', 'parking', 'insurance', 'other'] }), categoryLabel: str('分類名稱'),
    provider: str('network=發卡組織、bank=發卡銀行', { enum: ['network', 'bank'] }),
    cards: arr(obj({ id: int('卡片 ID'), name: str('卡片名稱'), tierLabel: nullable(str('卡片等級名稱')) })),
    detail: nullable(str('說明')), threshold: nullable(str('使用條件')), quota: nullable(str('名額')), prep: nullable(str('事前準備')),
    openRule: nullable(ref('PerkOpenRule')), openText: nullable(str('開放時間說明')), nextOpenAt: nullable(dateTime('下一次還搶得到的開放時間')),
    limits: nullable(arr(obj({ count: int('次數'), per: str('週期', { enum: ['day', 'month', 'year', 'total'] }) }))), limitText: nullable(str('次數說明')),
    usage: arr(obj({ per: str('週期'), count: int('上限'), used: int('已用'), remaining: int('剩餘') })), exhausted: bool('目前週期的次數是否已用完'),
    spendRule: nullable(arr(obj({ months: int('往前幾個月'), amount: num('累計金額') }))), spendText: nullable(str('消費門檻說明')),
    spend: nullable(obj({
      basis: str('statement=依卡片結帳日以帳單月份計算、calendar=依曆月估算', { enum: ['statement', 'calendar'] }),
      met: bool('本月是否可用'), nextMet: bool('下個月是否已達標'), nextRemaining: num('還要刷多少，下個月才可用'), nextClosed: bool('下個月要看的帳單是否都已結帳（true 時再刷也來不及）'),
      options: arr(obj({ months: int('往前幾個月'), amount: num('門檻'), spent: num('已累計'), met: bool('是否達成'), nextSpent: num('下個月看的累計'), nextRemaining: num('還差多少') }))
    }, null, '依交易紀錄估算；卡片有設結帳日時以帳單月份計算')),
    useByRule: nullable(str('month_end=搶到後當月底前要用完', { enum: ['month_end'] })),
    startDate: nullable(date('開始日')), endDate: nullable(date('結束日')), phase: str('狀態', { enum: ['upcoming', 'active', 'ended'] }),
    remind: bool('開搶前是否推播'), remindMinutes: int('提前幾分鐘推播'),
    bookUrl: nullable(str('登錄 / 預約網址')), sourceUrl: nullable(str('資料來源')), sourceKind: nullable(str('official=官網、media=媒體資料未經官網確認', { enum: ['official', 'media'] })),
    verifiedAt: nullable(date('內容查核日')), keywords: nullable(str('商家關鍵字（換行分隔）')), note: nullable(str('備註')),
    valuePerUse: nullable(num('每用一次約值多少元，用於卡片健檢')),
    claims: arr(ref('PerkClaim'))
  }),
  PerkOpening: obj({ openAt: dateTime('開放時間'), perks: arr(obj({ id: int('權益 ID'), title: str('名稱'), quota: nullable(str('名額')), prep: nullable(str('事前準備')) })) }, null, '同一時間開放的權益；已記錄結果或次數不足的不列入'),

  PaymentMethod: obj({
    id: int('支付方式 ID'),
    name: str('名稱（同一使用者不可重複）', { example: 'LINE Pay' }),
    imageUrl: nullable(str('圖片路徑')),
    color: nullable(str('代表色')),
    aliases: nullable(str('別名（換行分隔）')),
    note: nullable(str('備註')),
    archivedAt: nullable(dateTime('停用時間；null=使用中')),
    transactionCount: int('使用此支付方式的交易筆數（列表時提供）'),
    eventCount: int('綁定此支付方式的活動數（列表時提供）')
  }),

  Timing: obj({
    phase: str('活動階段', { enum: ['upcoming', 'active', 'ended'] }),
    daysUntilStart: int('距離開始還有幾天（upcoming 時）'),
    daysLeft: nullable(int('含今天在內剩幾天；1 代表今天是最後一天；無結束日為 null')),
    progress: nullable(num('活動期間已經過的百分比')),
    cycle: nullable(obj({
      start: date('本期第一天'),
      end: date('本期最後一天（含）'),
      resetDate: date('下次重置日（本期結束後的第一天）'),
      length: int('本期天數'),
      daysLeft: nullable(int('本期含今天剩幾天')),
      progress: num('本期已經過的百分比'),
      endsWithEvent: bool('本期是否因活動結束而提前截止')
    }, null, '有週期的活動才有；所有日期皆以伺服器時區（預設 Asia/Taipei）計算'))
  }, null, '伺服器計算的時間資訊，前端直接顯示即可'),

  Usage: obj({
    cycleStart: nullable(dateTime('計算區間起（含）')),
    cycleEnd: nullable(dateTime('計算區間迄（不含）')),
    rewardKind: nullable(str('回饋型式', { enum: ['percent', 'fixed'] })),
    usedAmount: num('區間內符合條件的消費總額'),
    txnCount: int('符合條件的交易筆數'),
    excludedCount: int('卡片/支付方式相符但被排除（排除商家、非限定商家、未達單筆門檻）的筆數'),
    qualifyingCount: nullable(int('固定回饋活動：符合條件的筆數')),
    estimatedReward: nullable(num('應得回饋（已套用門檻與上限）')),
    potentialReward: nullable(num('若已達累積門檻可得的回饋（未達門檻時用來提示）')),
    cap: nullable(num('回饋上限')),
    capReached: nullable(bool('是否已達上限')),
    capUsedPercent: nullable(num('上限已用百分比')),
    remainingReward: nullable(num('距離上限還可拿多少回饋')),
    remainingCapAmount: nullable(num('百分比活動：再刷多少即達上限（已考慮捨入方式與累積門檻）')),
    remainingCapTransactions: nullable(int('固定回饋活動：還可拿幾筆完整回饋')),
    minimumSpend: nullable(num('門檻金額')),
    minimumSpendScope: str('門檻計算方式', { enum: ['perTransaction', 'cycleTotal'] }),
    thresholdMet: bool('累積門檻是否已達成（perTransaction 時恆為 true）'),
    remainingToThreshold: num('距離累積門檻還差多少'),
    effectiveRate: nullable(num('實際回饋率 %（回饋 ÷ 消費）')),
    rewardRounding: str('捨入方式', { enum: ['round', 'floor'] }),
    rewardCalcMode: str('計算方式', { enum: ['aggregate', 'perTransaction'] }),
    rewardPrecision: int('捨入到小數點後幾位'),
    txnRewards: nullable(arr(obj({
      transactionId: int('交易 ID'), transactionAt: dateTime('交易時間'), amount: num('金額'), note: nullable(str('備註')), reward: num('此筆回饋')
    }))),
    transactions: arr(obj({ id: int('交易 ID'), transactionAt: dateTime('時間'), amount: num('金額'), note: nullable(str('備註')) }, null, '（僅回饋核對）計入的交易')),
    excludedTransactions: arr(obj({
      id: int('交易 ID'), transactionAt: dateTime('時間'), amount: num('金額'), note: nullable(str('備註')),
      reason: str('排除原因', { enum: ['excludedMerchant', 'merchantNotMatched', 'belowMinimum'] }), keyword: nullable(str('命中的排除關鍵字'))
    }, null, '（僅回饋核對）卡片相符但未計入的交易'))
  }, null, '依交易紀錄計算的週期使用量與應得回饋；活動未綁定卡片時為 null'),

  EventInput: obj({
    title: str('活動名稱（必填）', { example: '玉山 Pi 卡 LINE Pay 5%' }),
    description: nullable(str('活動原文 / 說明')),
    note: nullable(str('備註 / 注意事項')),
    startDate: nullable(date('開始日（含）')),
    endDate: nullable(date('結束日（含）')),
    cashbackPercent: nullable(num('回饋 %（0-100，可到小數點後三位）', { example: 5 })),
    cashbackFixed: nullable(num('固定回饋金額 / 點數（與 % 二擇一，% 優先）')),
    rewardType: str('回饋類型', { enum: ['cash', 'point', 'coupon', 'other'], example: 'cash' }),
    pointId: nullable(int('rewardType 為 point 時，發的是哪一種點數；刷哪張會用它的每點價值比較')),
    maxReward: nullable(num('每週期回饋上限', { example: 300 })),
    minimumSpend: nullable(num('門檻金額', { example: 200 })),
    minimumSpendScope: str('perTransaction=單筆滿額才算（預設）；cycleTotal=本期累積滿額後整期才有回饋', { enum: ['perTransaction', 'cycleTotal'] }),
    cycleType: str('重置週期', { enum: ['none', 'weekly', 'biweekly', 'monthly'], example: 'monthly' }),
    cycleAnchorDay: nullable(int('weekly/biweekly：1=週一~7=週日；monthly：1~31（大於當月天數時取月底）', { example: 1 })),
    cardIds: arr(int('綁定的卡片 ID')),
    paymentMethodIds: arr(int('綁定的支付方式 ID；空陣列=只算未使用電子支付的交易')),
    matchUnspecifiedPayment: bool('有指定支付方式時，未使用電子支付的交易也一併計入'),
    requireMerchantMatch: bool('商家限定：交易文字需包含 merchantKeywords 其一'),
    merchantKeywords: nullable(str('限定商家關鍵字（換行、逗號、頓號分隔；不分大小寫與空白）', { example: 'CAMA\n全家' })),
    excludeMerchantMatch: bool('排除商家：交易文字包含 excludeMerchantKeywords 其一就完全不計入（優先於其他條件）'),
    excludeMerchantKeywords: nullable(str('排除商家關鍵字')),
    rewardRounding: str('捨入方式', { enum: ['round', 'floor'] }),
    rewardCalcMode: str('aggregate=週期內加總後計算；perTransaction=逐筆計算後加總', { enum: ['aggregate', 'perTransaction'] }),
    rewardPrecision: int('捨入到小數點後幾位（0-6）', { example: 0 }),
    requiresRegistration: bool('活動需要登錄'),
    registeredAt: nullable(date('完成登錄的日期（null=尚未登錄）')),
    sourceUrl: nullable(str('活動網址（僅接受 http/https）'))
  }, ['title']),

  Event: {
    allOf: [ref('EventInput'), obj({
      id: int('活動 ID'),
      userId: int('擁有者'),
      cards: arr(ref('CardRef')),
      paymentMethods: arr(ref('PaymentMethodRef')),
      point: nullable(obj({ id: int('點數 ID'), name: str('點數名稱'), valuePerPoint: nullable(num('每點價值')) })),
      needsRegistration: bool('需要登錄但尚未登錄'),
      timing: ref('Timing'),
      usage: nullable(ref('Usage')),
      createdAt: dateTime('建立時間'),
      updatedAt: dateTime('更新時間')
    })]
  },

  Transaction: obj({
    id: int('交易 ID'),
    cardId: int('卡片 ID'),
    card: nullable(ref('CardRef')),
    paymentMethodId: nullable(int('支付方式 ID；null=未使用電子支付')),
    paymentMethod: nullable(ref('PaymentMethodRef')),
    amount: str('金額（DECIMAL 字串）', { example: '1280.00' }),
    transactionAt: dateTime('交易時間'),
    note: nullable(str('備註 / 商家名稱（商家限定與排除比對的主要依據）')),
    latitude: nullable(num('緯度')),
    longitude: nullable(num('經度')),
    externalRef: nullable(str('外部系統交易 ID')),
    source: str('來源', { enum: ['api', 'manual'] }),
    rawCardName: nullable(str('回報當下的卡片名稱原文')),
    rawPaymentMethodName: nullable(str('回報當下的支付方式名稱原文')),
    matchedEvents: arr(obj({
      id: int('活動 ID'), title: str('活動名稱'), cashbackPercent: nullable(str('%')), cashbackFixed: nullable(str('固定回饋')),
      rewardType: str('回饋類型'), maxReward: nullable(str('上限')),
      estimatedReward: nullable(num('此筆單獨計算的回饋（未套用上限，僅供參考）')),
      matchedKeyword: nullable(str('商家限定命中的關鍵字'))
    }, null, '這筆交易會計入的回饋活動')),
    createdAt: dateTime('建立時間'),
    updatedAt: dateTime('更新時間')
  }),

  TransactionReward: obj({
    hasReward: bool('這筆有沒有回饋（任一活動回饋大於 0）', { example: true }),
    amount: nullable(num('回饋合計（數量）。有回饋的活動都同一單位時才有值；單位混合時為 null，請改看 totals；沒有回饋為 0', { example: 64 })),
    unit: nullable(str('單位：cash=現金、point=點數、coupon=折價券、other=其他、mixed=混合；沒有回饋為 null', { enum: ['cash', 'point', 'coupon', 'other', 'mixed'] })),
    unitLabel: nullable(str('單位中文：現金 / 點數 / 折價券 / 其他；混合時如「現金＋點數」', { example: '現金' })),
    totals: arr(obj({
      unit: str('單位', { enum: ['cash', 'point', 'coupon', 'other'] }), unitLabel: str('單位中文'), amount: num('此單位的回饋合計')
    }, null, '依單位分開的合計（單位混合時用這個）')),
    eventCount: int('有回饋的活動數'),
    eventsText: str('有回饋的活動名稱，以「、」串接（回饋多的在前）；沒有回饋為空字串', { example: '玉山 Pi 卡 LINE Pay 5%' }),
    text: str('一行說明，可直接顯示或朗讀；含各活動金額、沒有回饋的原因與「尚未登錄 / 已達上限」提醒', { example: '這筆回饋 現金 64 元（玉山 Pi 卡 LINE Pay 5%）' }),
    events: arr(obj({
      eventId: int('活動 ID'),
      title: str('活動名稱'),
      rewardType: str('回饋類型', { enum: ['cash', 'point', 'coupon', 'other'] }),
      unitLabel: str('單位中文'),
      reward: num('這筆從此活動拿到的回饋'),
      status: str('earned=有回饋；capReached=本期上限在這筆之前已用完；belowThreshold=本期累積門檻還沒達到；zero=計入但回饋為 0（例如金額太小捨入後為 0）',
        { enum: ['earned', 'capReached', 'belowThreshold', 'zero'] }),
      cycleStart: nullable(date('這筆所在週期第一天（無週期=活動開始日）')),
      cycleEnd: nullable(date('這筆所在週期最後一天（含）')),
      cycleReward: nullable(num('這期目前累計應得回饋（含這筆與之前的交易）')),
      cap: nullable(num('每期上限')),
      capReached: nullable(bool('算上這筆後是否已達上限')),
      remainingReward: nullable(num('算上這筆後本期還可拿多少')),
      thresholdMet: bool('算上這筆後是否已達累積門檻'),
      remainingToThreshold: num('距累積門檻還差多少'),
      needsRegistration: bool('活動需登錄但尚未登錄（沒登錄銀行不會給）')
    }, null, '這筆計入的每個活動（含回饋為 0 的），回饋多的在前'))
  }, null, '這筆交易實際拿到的回饋：依交易所在週期的已刷金額、上限、門檻計算，多個活動自動加總。'
    + '同一期內依交易時間先後分配（上限先給較早的消費；累積門檻由跨過門檻的那筆拿到整期回饋），所以同一期每筆的 reward 加起來剛好等於該期應得回饋。'),

  IngestedTransaction: {
    allOf: [ref('Transaction'), obj({ reward: ref('TransactionReward') })],
    description: '交易內容，另附 reward（這筆拿到多少回饋）'
  },

  IngestTransaction: obj({
    cardId: int('卡片 ID（取自清單 API；有帶就優先使用，改名也不受影響）', { example: 1 }),
    cardName: str('卡片名稱；比對順序：完全相同 → 忽略大小寫/空白的名稱或別名', { example: '玉山 Pi 卡' }),
    cardLastFour: str('（選填）卡號末四碼；名稱對不到時改用末四碼比對', { example: '1234' }),
    paymentMethodId: nullable(int('（選填）支付方式 ID（取自清單 API；有帶就優先使用）', { example: 3 })),
    paymentMethodName: nullable(str('（選填）支付方式名稱或別名；沒用電子支付就省略或傳 null / ""', { example: 'LINE Pay' })),
    amount: num('金額，大於 0', { example: 1280 }),
    transactionAt: str('交易時間，ISO 8601 建議帶時區；省略=現在', { example: '2026-11-15T13:05:00+08:00' }),
    note: nullable(str('商家 / 備註（最多 255 字）', { example: '全聯 信義店' })),
    latitude: nullable(num('緯度 -90~90，需與 longitude 一起提供', { example: 25.033 })),
    longitude: nullable(num('經度 -180~180', { example: 121.5654 })),
    externalRef: nullable(str('記帳系統自己的交易 ID（最多 120 字）；重送同一筆不會重複建立，也可用來更新/刪除', { example: 'ledger-8831' }))
  }, ['amount'], 'cardId、cardName、cardLastFour 至少要有一個'),

  Point: obj({
    id: int('點數 ID'),
    name: str('名稱', { example: '全聯福利點' }),
    issuer: nullable(str('發行單位')),
    imageUrl: nullable(str('圖片路徑')),
    color: nullable(str('代表色')),
    currentBalance: num('目前餘額（由歷史紀錄重算）'),
    valuePerPoint: nullable(num('每點約值多少新台幣')),
    value: nullable(num('換算新台幣價值 = 餘額 × valuePerPoint')),
    expiryRule: nullable(ref('PointExpiryRule')),
    expiryRuleText: nullable(str('效期規則的中文說明')),
    note: nullable(str('備註')),
    monthEarned: num('本月獲得（列表時提供）'),
    monthSpent: num('本月使用（列表時提供）'),
    monthNet: num('本月淨增減 = 獲得 − 使用 ± 校正；建立點數時的初始餘額不算（列表時提供）'),
    nextExpiry: nullable(obj({
      id: nullable(int('提醒 ID；估算的為 null')), estimated: bool('true=依效期規則估算'),
      amount: num('到期數量（原始）'), usedAmount: num('已使用'), remaining: num('剩餘未使用'),
      expiryDate: date('到期日'), daysLeft: int('剩幾天')
    }, null, '最近一筆到期：啟用中的提醒或依規則估算（列表時提供）'))
  }),

  PointExpiryRule: obj({
    type: str('after=獲得後一段時間；monthly=獲得後第 N 個月的固定日；yearly=獲得後第 N 年的固定月日；rolling=最後一次異動後起算，全部一起到期', { enum: ['after', 'monthly', 'yearly', 'rolling'] }),
    value: int('期間長度（after / rolling）'), unit: str('期間單位（after / rolling）', { enum: ['day', 'month', 'year'] }),
    monthEnd: bool('true=延到該月月底（after）'),
    months: int('獲得後第幾個月，0=當月（monthly）'), years: int('獲得後第幾年，0=當年、1=隔年（yearly）'),
    month: int('月（yearly）'), day: int('日（monthly / yearly）；31 遇小月為月底'),
    basis: str('哪些異動會重新起算（rolling）', { enum: ['earn', 'any'] })
  }, ['type'], '效期規則，依 type 使用不同欄位'),

  PointHistory: obj({
    id: int('紀錄 ID'),
    pointId: int('點數 ID'),
    changeType: str('set=直接設定當下餘額；earn=獲得；spend=使用', { enum: ['set', 'earn', 'spend'] }),
    delta: num('變動量（set 會依前一筆自動推算）'),
    targetBalance: nullable(num('set 宣告的絕對餘額')),
    balanceAfter: num('此筆後的餘額'),
    occurredAt: dateTime('發生時間'),
    note: nullable(str('備註'))
  }),

  PointExpiry: obj({
    id: int('提醒 ID'), pointId: int('點數 ID'), amount: num('到期數量（原始）'), expiryDate: date('到期日'),
    usedAmount: num('已使用（各次使用加總）'), remaining: num('剩餘未使用 = amount − usedAmount'),
    status: str('active=提醒中；dismissed=已用完（自動）或手動解除', { enum: ['active', 'dismissed'] }),
    daysLeft: int('距到期天數（負數=已過期）'), note: nullable(str('備註')),
    usages: arr(ref('PointExpiryUsage'))
  }),

  PointExpiryUsage: obj({
    id: int('使用紀錄 ID'), expiryId: int('到期提醒 ID'), pointId: int('點數 ID'), amount: num('這次使用的點數'),
    usedAt: dateTime('使用時間'), historyId: nullable(int('連動扣除餘額時建立的點數紀錄 ID；null=未扣餘額')), note: nullable(str('備註'))
  }),

  Receipt: obj({
    id: int('入帳紀錄 ID'),
    eventId: int('活動 ID'),
    eventTitle: nullable(str('活動名稱')),
    periodStart: nullable(date('核對期間起日（含）')),
    periodEnd: nullable(date('核對期間迄日（含）')),
    expectedAmount: nullable(num('建立時系統計算的應得回饋')),
    receivedAmount: num('實際入帳'),
    difference: nullable(num('實際 − 應得；負數代表少給')),
    receivedDate: date('入帳日'),
    note: nullable(str('備註')),
    addedToPoint: bool('是否已同時加進活動設定的點數餘額')
  }),

  Recommendation: obj({
    amount: num('消費金額'),
    merchant: str('商家'),
    at: dateTime('以哪個時間點計算'),
    consideredEvents: int('納入評估的進行中活動數'),
    options: arr(obj({
      cardId: int('卡片 ID'),
      card: ref('CardRef'),
      paymentMethodId: nullable(int('支付方式 ID；null=直接刷卡')),
      paymentMethod: nullable(ref('PaymentMethodRef')),
      totalReward: num('這筆消費可多拿的回饋（各活動疊加、已扣除上限；點數以點計）'),
      totalValue: num('換算成新台幣的價值（點數 × 每點價值），排序依據'),
      effectiveRate: num('實際回饋率 %（totalValue ÷ 金額）'),
      contributions: arr(obj({
        eventId: int('活動 ID'), title: str('活動名稱'), rewardType: str('回饋類型'), reward: num('此活動貢獻的回饋'), value: num('換算新台幣'),
        point: nullable(obj({ id: int('點數 ID'), name: str('點數名稱') }, null, '活動設定的點數')),
        cashbackPercent: nullable(num('%')), cashbackFixed: nullable(num('固定回饋')),
        capBefore: nullable(bool('刷之前是否已滿額')), capReachedAfter: nullable(bool('刷之後是否滿額')),
        remainingRewardAfter: nullable(num('刷之後此活動本期還可拿')),
        thresholdMetAfter: bool('刷之後是否達累積門檻'), remainingToThresholdAfter: num('刷之後距累積門檻還差'),
        needsRegistration: bool('此活動需登錄但尚未登錄'), merchantKeyword: nullable(str('商家限定命中的關鍵字'))
      })),
      missed: arr(obj({
        eventId: int('活動 ID'), title: str('活動名稱'),
        reason: str('不適用原因', { enum: ['excludedMerchant', 'merchantNotMatched', 'belowMinimum'] }),
        keyword: nullable(str('命中的排除關鍵字')), minimumSpend: nullable(num('單筆門檻'))
      }, null, '卡片/支付相符但這筆不適用的活動'))
    }, null, '依 totalValue 由高到低排序')),
    split: nullable(obj({
      parts: arr(obj({ amount: num('這一筆的金額'), card: ref('CardRef'), paymentMethod: nullable(ref('PaymentMethodRef')), value: num('拿到的價值'), titles: arr(str('適用活動')), needsRegistration: bool('是否有活動還沒登錄') })),
      totalValue: num('拆單合計'), singleValue: num('單筆最佳'), gain: num('多拿多少')
    }, null, '拆成幾筆付更划算時（多拿 10 元以上）才有；部分活動不允許拆單')),
    perks: arr(obj({
      id: int('權益 ID'), title: str('名稱'), limitText: nullable(str('次數說明')), exhausted: bool('目前次數是否用完'), ready: int('已搶到、還沒用的數量'),
      openText: nullable(str('開放登錄時間；null=不用先登錄')), nextOpenAt: nullable(dateTime('下一次開放')), spendMet: nullable(bool('累計消費門檻是否達成；null=沒有門檻'))
    }, null, '商家符合關鍵字的卡片權益（外部 API 的 cards 為卡片名稱）'))
  }),

  DashboardSummary: obj({
    generatedAt: dateTime('產生時間'),
    today: date('伺服器時區的今天'),
    month: obj({ key: str('YYYY-MM'), spend: num('本月刷卡總額'), txnCount: int('本月交易筆數'), lastMonthSpend: num('上月刷卡總額') }),
    rewards: obj({
      estimatedThisCycle: num('進行中活動本期應得回饋合計（點數型回饋以 1 點計 1）'),
      estimatedPointsThisCycle: num('其中屬於點數型回饋的部分'),
      remainingThisCycle: num('進行中活動本期還可拿的回饋合計（有上限的活動）'),
      receivedThisMonth: num('本月已記錄入帳'),
      receivedThisYear: num('今年已記錄入帳')
    }),
    events: obj({ ongoing: int('進行中'), upcoming: int('即將開始'), capReached: int('已滿額'), needsRegistration: int('待登錄') }),
    points: obj({
      count: int('點數種類'), totalValue: num('可換算的點數總價值'), valuedCount: int('有設定換算的點數數'),
      monthEarned: num('本月獲得點數'), monthSpent: num('本月使用點數'),
      items: arr(obj({
        id: int('點數 ID'), name: str('名稱'), issuer: nullable(str('發行單位')), imageUrl: nullable(str('圖片')), color: nullable(str('代表色')),
        currentBalance: num('目前餘額'), valuePerPoint: nullable(num('每點價值')), value: nullable(num('換算新台幣')),
        monthEarned: num('本月獲得'), monthSpent: num('本月使用'),
        nextExpiry: nullable(obj({ estimated: bool('true=依效期規則估算'), amount: num('到期數量（原始）'), remaining: num('剩餘未使用'), expiryDate: date('到期日'), daysLeft: int('剩幾天') }, null, '30 天內最近一筆到期'))
      }, null, '各點數目前的量，依價值由高到低'))
    }),
    perks: obj({
      count: int('未結束的權益數'), pending: int('搶到還沒用的數量'), offerCount: int('目錄中可加入的權益數'), tierSuggestionCount: int('看得出等級但還沒設定的卡片數'),
      nextOpening: nullable(obj({ openAt: dateTime('開放時間'), count: int('同時開放幾項'), titles: arr(str('名稱')) }))
    }),
    attention: arr(obj({
      type: str('提醒類型', { enum: ['registration_needed', 'event_starting', 'event_ending', 'cycle_ending', 'threshold_pending', 'point_expiring', 'perk_opening', 'perk_unused', 'card_due', 'fee_waiver'] }),
      severity: str('嚴重度', { enum: ['high', 'medium', 'low'] }),
      eventId: int('相關活動'), pointId: int('相關點數'), title: str('標題'), daysLeft: int('剩餘天數'),
      remainingReward: nullable(num('還可拿的回饋')), remainingCapAmount: nullable(num('再刷多少滿額')),
      remainingToThreshold: num('距累積門檻還差'), amount: num('到期點數（原始）；card_due 為該期消費'), remaining: num('到期點數中尚未使用的'), remainingAmount: nullable(num('fee_waiver：還差多少金額')), expiryDate: date('到期日'),
      estimated: bool('point_expiring：true=依效期規則估算（沒有 expiryId；daysLeft 為負=可能已過期）'), lastExpiryDate: date('point_expiring：合併多批估算時最後一批的到期日'),
      extendBy: nullable(str('point_expiring：再有哪種異動就會整批延長', { enum: ['earn', 'any'] })),
      count: int('perk_opening：當天要搶幾項'), openAt: dateTime('perk_opening：當天最早的開放時間'), slots: arr(obj({ openAt: dateTime('開放時間'), titles: arr(str('權益名稱')) })),
      cardId: int('card_due / fee_waiver：卡片 ID'), dueDate: date('card_due：繳款日'), fee: num('fee_waiver：沒達到要付的年費'), remainingCount: nullable(int('fee_waiver：還差幾筆')),
      perkId: int('perk_unused：權益 ID'), claimId: int('perk_unused：紀錄 ID'), useBy: date('perk_unused：使用期限')
    }, null, '依嚴重度與剩餘天數排序，欄位依 type 而定')),
    ongoingEvents: arr(obj({}, null, '進行中活動精簡資料（id、title、cards、paymentMethods、timing、usage 摘要），依剩餘可拿回饋排序'))
  }),

  ApiKey: obj({
    id: int('金鑰 ID'), name: str('名稱'), keyMask: str('遮罩後的金鑰（頭尾片段）', { example: 'mcb_…x9Zk' }),
    scope: str('full=讀取與回報、read=只能讀取、lists=只能讀卡片與支付清單', { enum: ['full', 'read', 'lists'] }),
    isActive: bool('是否啟用'), lastUsedAt: nullable(dateTime('最後使用時間')), createdAt: dateTime('建立時間')
  }),

  AiKey: obj({ id: int('金鑰 ID'), name: str('名稱'), keyMask: str('遮罩後的金鑰'), isActive: bool('是否為使用中的金鑰'), createdAt: dateTime('建立時間') })
};

// ─────────────────────────────────────────────────────────────
// Examples
// ─────────────────────────────────────────────────────────────

const EX = {
  usage: {
    cycleStart: '2026-10-31T16:00:00.000Z', cycleEnd: '2026-11-30T16:00:00.000Z', rewardKind: 'percent',
    usedAmount: 5000, txnCount: 3, excludedCount: 1, qualifyingCount: null, estimatedReward: 250, potentialReward: 250,
    cap: 300, capReached: false, capUsedPercent: 83.33, remainingReward: 50, remainingCapAmount: 990,
    remainingCapTransactions: null, minimumSpend: 200, minimumSpendScope: 'perTransaction', thresholdMet: true,
    remainingToThreshold: 0, effectiveRate: 5, rewardRounding: 'round', rewardCalcMode: 'aggregate', rewardPrecision: 0, txnRewards: null
  },
  timing: {
    phase: 'active', daysUntilStart: 0, daysLeft: 46, progress: 49.5,
    cycle: { start: '2026-11-01', end: '2026-11-30', resetDate: '2026-12-01', length: 30, daysLeft: 16, progress: 46.7, endsWithEvent: false }
  }
};
EX.event = {
  id: 12, userId: 1, title: '玉山 Pi 卡 LINE Pay 5%', description: null, note: '需登錄，名額 10 萬名',
  startDate: '2026-10-01', endDate: '2026-12-31', cashbackPercent: '5.000', cashbackFixed: null, rewardType: 'cash',
  maxReward: '300.00', minimumSpend: '200.00', minimumSpendScope: 'perTransaction', cycleType: 'monthly', cycleAnchorDay: 1,
  matchUnspecifiedPayment: false, requireMerchantMatch: false, merchantKeywords: null, excludeMerchantMatch: true,
  excludeMerchantKeywords: '繳費\n儲值', rewardRounding: 'round', rewardCalcMode: 'aggregate', rewardPrecision: 0,
  requiresRegistration: true, registeredAt: '2026-10-02', sourceUrl: 'https://example.com/promo',
  cards: [{ id: 1, name: '玉山 Pi 卡', imageUrl: null, color: 'hsl(210,70%,55%)', network: 'jcb' }],
  paymentMethods: [{ id: 3, name: 'LINE Pay', imageUrl: null }],
  needsRegistration: false, timing: EX.timing, usage: EX.usage,
  createdAt: '2026-10-01T02:00:00.000Z', updatedAt: '2026-10-02T02:00:00.000Z'
};
EX.txn = {
  id: 501, cardId: 1, card: { id: 1, name: '玉山 Pi 卡', imageUrl: null, network: 'jcb', color: 'hsl(210,70%,55%)', lastFour: '1234' },
  paymentMethodId: 3, paymentMethod: { id: 3, name: 'LINE Pay', imageUrl: null },
  amount: '1280.00', transactionAt: '2026-11-15T05:05:00.000Z', note: '全聯 信義店', latitude: 25.033, longitude: 121.5654,
  externalRef: 'ledger-8831', source: 'api', rawCardName: '玉山 Pi 卡', rawPaymentMethodName: 'LINE Pay',
  matchedEvents: [{ id: 12, title: '玉山 Pi 卡 LINE Pay 5%', cashbackPercent: '5.000', cashbackFixed: null, rewardType: 'cash', maxReward: '300.00', estimatedReward: 64, matchedKeyword: null }],
  createdAt: '2026-11-15T05:05:01.000Z', updatedAt: '2026-11-15T05:05:01.000Z'
};
EX.reward = {
  hasReward: true, amount: 64, unit: 'cash', unitLabel: '現金',
  totals: [{ unit: 'cash', unitLabel: '現金', amount: 64 }],
  eventCount: 1, eventsText: '玉山 Pi 卡 LINE Pay 5%', text: '這筆回饋 現金 64 元（玉山 Pi 卡 LINE Pay 5%）',
  events: [{
    eventId: 12, title: '玉山 Pi 卡 LINE Pay 5%', rewardType: 'cash', unitLabel: '現金', reward: 64, status: 'earned',
    cycleStart: '2026-11-01', cycleEnd: '2026-11-30', cycleReward: 250, cap: 300, capReached: false, remainingReward: 50,
    thresholdMet: true, remainingToThreshold: 0, needsRegistration: false
  }]
};
EX.ingestedTxn = { ...EX.txn, reward: EX.reward };
EX.card = { id: 1, name: '玉山 Pi 卡', kind: 'credit', issuer: '玉山銀行', lastFour: '1234', hasPan: true, network: 'jcb', tier: 'precious', tierLabel: 'JCB 晶緻卡', imageUrl: null, color: 'hsl(210,70%,55%)', aliases: 'Pi卡\n玉山Pi拍錢包信用卡', note: null, transactionCount: 42, eventCount: 3, perkCount: 0, perkOfferCount: 0, tierSuggestion: null };
EX.pm = { id: 3, name: 'LINE Pay', imageUrl: null, color: 'hsl(140,70%,55%)', aliases: 'LINEPAY', note: null, transactionCount: 18, eventCount: 2 };
EX.point = { id: 4, name: '全聯福利點', issuer: '全聯', imageUrl: null, color: 'hsl(20,70%,55%)', currentBalance: 1350, valuePerPoint: 1, value: 1350, expiryRule: { type: 'yearly', years: 1, month: 12, day: 31 }, expiryRuleText: '獲得的隔年 12/31 到期', note: null, monthEarned: 120, monthSpent: 0, monthNet: 120, nextExpiry: { id: 9, estimated: false, amount: 215, usedAmount: 80, remaining: 135, expiryDate: '2026-12-31', daysLeft: 46 } };
EX.history = { id: 77, pointId: 4, changeType: 'earn', delta: 120, targetBalance: null, balanceAfter: 1350, occurredAt: '2026-11-15T05:00:00.000Z', note: '購物累積' };
EX.expiryUsage = { id: 31, expiryId: 9, pointId: 4, userId: 1, amount: 80, usedAt: '2026-11-15T05:00:00.000Z', historyId: 78, note: '全聯折抵' };
EX.expiry = { id: 9, pointId: 4, userId: 1, amount: 215, usedAmount: 80, remaining: 135, expiryDate: '2026-12-31', status: 'active', daysLeft: 46, note: null, usages: [EX.expiryUsage] };
EX.receipt = { id: 5, eventId: 12, eventTitle: '玉山 Pi 卡 LINE Pay 5%', periodStart: '2026-10-01', periodEnd: '2026-10-31', expectedAmount: 300, receivedAmount: 280, difference: -20, receivedDate: '2026-11-20', note: '帳單回饋' };
EX.masterCard = { id: 1, name: '玉山 Pi 卡', aliases: ['Pi卡'], color: 'hsl(210,70%,55%)', imageUrl: 'https://example.com/uploads/cards/pi.png', note: null, active: true, updatedAt: '2026-11-10T02:00:00.000Z', kind: 'credit', issuer: '玉山銀行', network: 'jcb', tier: 'precious', tierLabel: 'JCB 晶緻卡', lastFour: '1234', statementDay: 5, dueDay: 20 };
EX.masterPm = { id: 3, name: 'LINE Pay', aliases: ['LINEPAY'], color: 'hsl(140,70%,55%)', imageUrl: null, note: null, active: true, updatedAt: '2026-11-10T02:00:00.000Z' };
EX.lists = { version: '9f2c51aa07de4b13', cards: [EX.masterCard], paymentMethods: [EX.masterPm] };
EX.review = {
  generatedAt: '2026-11-15T05:00:00.000Z', from: '2025-11-16', to: '2026-11-15',
  totals: { spend: 120000, rewards: 3600, perkValue: 2000, fees: 0, net: 5600 },
  cards: [{
    card: { id: 1, name: '玉山 Pi 卡', issuer: '玉山銀行', color: 'hsl(210,70%,55%)', imageUrl: null, network: 'jcb', tierLabel: 'JCB 晶緻卡', lastFour: '1234' },
    spend: 120000, transactionCount: 88, lastUsedAt: '2026-11-15T05:05:00.000Z', rewards: 3600, rewardRate: 3, topEvents: [{ title: '玉山 Pi 卡 LINE Pay 5%', value: 3000 }],
    perkCount: 2, perkUses: 2, perkValue: 2000, perksWithoutValue: 0,
    billing: { nextClose: '2026-12-05', daysToClose: 20, due: '2026-11-20', daysToDue: 5, closed: true, amount: 9800, openAmount: 4200 },
    fee: { fee: 3000, state: 'met', payable: 0, periodStart: '2026-03-01', periodEnd: '2027-02-28', chargeMonth: '2027-03', daysLeft: 105, needAmount: 60000, needCount: 12, spent: 84000, count: 61, remainingAmount: 0, remainingCount: 0, note: null },
    net: 5600, advice: 'good'
  }]
};
const combo = (value) => ({ cardId: 1, card: { id: 1, name: '玉山 Pi 卡', imageUrl: null, color: null, network: 'jcb' }, paymentMethodId: 3, paymentMethod: { id: 3, name: 'LINE Pay', imageUrl: null, color: null }, value });
EX.cheatsheet = {
  generatedAt: '2026-11-15T05:00:00.000Z', days: 180,
  merchants: [{ merchant: '全聯', count: 14, totalAmount: 9800, typicalAmount: 680, usual: { ...combo(0), paymentMethodId: null, paymentMethod: null }, best: { ...combo(34), effectiveRate: 5, titles: ['玉山 Pi 卡 LINE Pay 5%'], needsRegistration: false }, alreadyBest: false }]
};
EX.missed = {
  month: '2026-10', from: '2026-10-01', to: '2026-10-31', transactionCount: 27, earned: 412, possible: 520, missed: 108,
  items: [{ transactionId: 498, transactionAt: '2026-10-12T04:10:00.000Z', amount: 680, note: '全聯 信義店', used: { ...combo(0), paymentMethodId: null, paymentMethod: null }, better: { ...combo(34), titles: ['玉山 Pi 卡 LINE Pay 5%'], needsRegistration: false }, missed: 34 }]
};
EX.recommend = {
  amount: 1000, merchant: '全聯', at: '2026-11-15T05:00:00.000Z', consideredEvents: 6,
  options: [{
    cardId: 2, card: { id: 2, name: '國泰 CUBE', imageUrl: null, color: null, network: 'visa' },
    paymentMethodId: 3, paymentMethod: { id: 3, name: 'LINE Pay', imageUrl: null },
    totalReward: 30, totalValue: 30, effectiveRate: 3,
    contributions: [{ eventId: 7, title: 'CUBE LINE Pay 3%', rewardType: 'point', reward: 30, cashbackPercent: 3, cashbackFixed: null, capBefore: null, capReachedAfter: null, remainingRewardAfter: null, thresholdMetAfter: true, remainingToThresholdAfter: 0, needsRegistration: false, merchantKeyword: null }],
    missed: []
  }, {
    cardId: 1, card: { id: 1, name: '玉山 Pi 卡', imageUrl: null, color: null, network: 'jcb' },
    paymentMethodId: null, paymentMethod: null, totalReward: 5, totalValue: 5, effectiveRate: 0.5,
    contributions: [{ eventId: 12, title: '玉山 5%', rewardType: 'cash', reward: 5, cashbackPercent: 5, cashbackFixed: null, capBefore: false, capReachedAfter: true, remainingRewardAfter: 0, thresholdMetAfter: true, remainingToThresholdAfter: 0, needsRegistration: false, merchantKeyword: null }],
    missed: [{ eventId: 15, title: '全聯不回饋活動', reason: 'excludedMerchant', keyword: '全聯', minimumSpend: null }]
  }],
  split: null, perks: []
};
EX.summary = {
  generatedAt: '2026-11-15T05:00:00.000Z', today: '2026-11-15',
  month: { key: '2026-11', spend: 18320, txnCount: 27, lastMonthSpend: 25110 },
  rewards: { estimatedThisCycle: 612, estimatedPointsThisCycle: 120, remainingThisCycle: 388, receivedThisMonth: 280, receivedThisYear: 4120 },
  events: { ongoing: 8, upcoming: 1, capReached: 2, needsRegistration: 1 },
  points: {
    count: 3, totalValue: 2150, valuedCount: 2, monthEarned: 160, monthSpent: 0,
    items: [{ id: 4, name: '全聯福利點', issuer: '全聯', imageUrl: null, color: 'hsl(20,70%,55%)', currentBalance: 1350, valuePerPoint: 1, value: 1350, monthEarned: 120, monthSpent: 0, nextExpiry: { amount: 215, remaining: 135, expiryDate: '2026-11-20', daysLeft: 5 } }]
  },
  perks: { count: 42, pending: 1, nextOpening: { openAt: '2026-12-01T02:30:00.000Z', count: 1, titles: ['星巴克大杯指定飲品半價'] }, offerCount: 0, tierSuggestionCount: 0 },
  attention: [
    { type: 'registration_needed', severity: 'high', eventId: 14, title: '台新 GoGo 雙11', daysLeft: 16, phase: 'active' },
    { type: 'event_ending', severity: 'high', eventId: 9, title: '永豐 DAWHO 加碼', daysLeft: 2, remainingReward: 120, remainingCapAmount: 2400 },
    { type: 'point_expiring', severity: 'high', pointId: 4, expiryId: 9, title: '全聯福利點', amount: 215, remaining: 135, expiryDate: '2026-11-20', daysLeft: 5 }
  ],
  ongoingEvents: []
};

// ─────────────────────────────────────────────────────────────
// Operation builder
// ─────────────────────────────────────────────────────────────

EX.perk = {
  id: 7, externalRef: 'jcb-eternity-2027:starbucks@2', title: '星巴克大杯指定飲品半價', category: 'dining', categoryLabel: '餐飲', provider: 'network',
  cards: [{ id: 2, name: 'LINE Pay JCB 極緻卡', issuer: '中國信託', color: 'hsl(210, 70%, 55%)', imageUrl: null, network: 'jcb', tierLabel: 'JCB 極緻卡' }],
  detail: null, threshold: '無', quota: '4,000 次/檔', prep: '先註冊並綁定這張卡',
  openRule: { days: [1, 11, 21], time: '10:30', from: '2027-01-11', dates: ['2027-01-04T10:30'] }, openText: '每月 1、11、21 日 10:30 開放', nextOpenAt: '2027-02-01T02:30:00.000Z',
  limits: [{ count: 1, per: 'month' }, { count: 3, per: 'year' }], limitText: '每月 1 次、每年 3 次',
  usage: [{ per: 'month', count: 1, used: 1, remaining: 0 }, { per: 'year', count: 3, used: 1, remaining: 2 }], exhausted: true,
  spendRule: null, spendText: null, useByRule: 'month_end', startDate: '2027-01-01', endDate: '2027-12-31', phase: 'active', remind: true, remindMinutes: 10,
  bookUrl: null, sourceUrl: 'https://www.specialoffers.jcb/zh-tw/services/other/cardoffers27/', sourceKind: 'official', verifiedAt: '2026-12-31', keywords: '星巴克', note: null,
  claims: [{ id: 3, status: 'claimed', openAt: '2027-01-04T02:30:00.000Z', quantity: 1, claimedAt: '2027-01-04T02:30:00.000Z', usedAt: null, useBy: '2027-01-31', note: null }]
};
EX.perkOpening = { openAt: '2027-02-01T02:30:00.000Z', perks: [{ id: 7, title: '星巴克大杯指定飲品半價', quota: '4,000 次/檔', prep: '先註冊並綁定這張卡' }] };
EX.perkBody = {
  title: '機場貴賓室免費', cardIds: [1, 2], category: 'lounge', provider: 'bank', limits: [{ count: 4, per: 'year' }],
  spendRule: [{ months: 1, amount: 20000 }, { months: 3, amount: 100000 }], startDate: '2027-01-01', endDate: '2027-12-31'
};

const AUTH = {
  session: [{ sessionCookie: [] }],
  apiKey: [{ bearerAuth: [] }, { apiKeyHeader: [] }],
  none: []
};

const COMMON_ERRORS = {
  session: [[401, 'UNAUTHORIZED', '未登入或 Session 過期（請重新登入）']],
  apiKey: [
    [401, 'UNAUTHORIZED', '沒有帶 API 金鑰'],
    [401, 'INVALID_API_KEY', '金鑰錯誤或已停用'],
    [403, 'INSUFFICIENT_SCOPE', '這把金鑰的權限不包含此操作'],
    [429, 'RATE_LIMITED', '超過每分鐘請求上限（預設 300 次，見 Retry-After）']
  ],
  none: []
};

function pathParam(name, description) {
  return { name, in: 'path', required: true, description, schema: { type: name === 'externalRef' ? 'string' : 'integer' } };
}

function q(name, description, schema = { type: 'string' }, extra = {}) {
  return { name, in: 'query', required: false, description, schema, ...extra };
}

/**
 * op({ tag, summary, description, auth, params, query, body, bodyExample,
 *      multipart, response, example, status, errors })
 */
function op(o) {
  const auth = o.auth || 'session';
  const errors = (o.errors || []).concat(COMMON_ERRORS[auth]);
  const responses = {
    [String(o.status || 200)]: {
      description: o.responseDescription || '成功',
      content: { 'application/json': { schema: o.response || ref('Ok'), example: o.example !== undefined ? o.example : { ok: true } } }
    }
  };
  for (const [status, code, desc] of errors) {
    const key = String(status);
    if (!responses[key]) {
      responses[key] = { description: '', content: { 'application/json': { schema: ref('Error'), examples: {} } } };
    }
    responses[key].description = responses[key].description ? `${responses[key].description}；${code}` : code;
    responses[key].content['application/json'].examples[code] = { summary: desc, value: { error: code, message: desc } };
  }
  const out = {
    tags: [o.tag],
    summary: o.summary,
    description: o.description,
    security: AUTH[auth],
    'x-auth': auth,
    parameters: [...(o.params || []), ...(o.query || [])],
    responses
  };
  if (o.body) {
    const media = o.multipart ? 'multipart/form-data' : 'application/json';
    out.requestBody = {
      required: o.bodyRequired !== false,
      content: { [media]: { schema: o.body, ...(o.bodyExample !== undefined ? { example: o.bodyExample } : {}) } }
    };
    if (o.multipart) out.requestBody.content['application/json'] = { schema: o.body, example: o.bodyExample };
  }
  return out;
}

const statusQuery = q('status', 'active=未結束（含即將開始，預設）、ongoing=進行中、upcoming=即將開始、expired=已結束、all=全部',
  { type: 'string', enum: ['active', 'ongoing', 'upcoming', 'expired', 'all'], default: 'active' });
const pagingQuery = [
  q('page', '頁碼（從 1 開始）', { type: 'integer', default: 1 }),
  q('pageSize', '每頁筆數', { type: 'integer', default: 20, maximum: 200 })
];
const txnFilterQuery = [
  q('q', '關鍵字（比對備註、卡片名稱、支付方式名稱）'),
  q('cardId', '卡片 ID', { type: 'integer' }),
  q('paymentMethodId', '支付方式 ID；none=未使用電子支付'),
  q('from', '交易時間起（ISO 8601，含）', { type: 'string', format: 'date-time' }),
  q('to', '交易時間迄（ISO 8601，含）', { type: 'string', format: 'date-time' }),
  q('minAmount', '金額下限', { type: 'number' }),
  q('maxAmount', '金額上限', { type: 'number' }),
  q('source', '來源', { type: 'string', enum: ['api', 'manual'] })
];
const recommendQuery = [
  q('amount', '消費金額（必填）', { type: 'number' }, { required: true }),
  q('merchant', '商家名稱，用來比對商家限定 / 排除商家（例如「全聯」「CAMA」）'),
  q('cardId', '只考慮這張卡', { type: 'integer' }),
  q('paymentMethodId', '只考慮這個支付方式；none=直接刷卡'),
  q('at', '以這個時間點計算（ISO 8601，預設現在）', { type: 'string', format: 'date-time' }),
  q('limit', '最多回傳幾個組合（1-50，預設 10）', { type: 'integer', default: 10 })
];
const flag = (name, description) => q(name, description, { type: 'string', enum: ['1'] });
const listQuery = [
  flag('archived', '1=也列出停用的（active 為 false）'),
  flag('usage', '1=附交易筆數與最近使用時間，並依使用次數排序'),
  q('format', 'names=只回名稱陣列，方便捷徑做選單', { type: 'string', enum: ['names'] })
];
const comboSchema = (extra = {}) => obj({
  cardId: int('卡片 ID'), card: ref('CardRef'), paymentMethodId: nullable(int('支付方式 ID；null=直接刷卡')), paymentMethod: nullable(ref('PaymentMethodRef')), value: num('回饋價值（元）'), ...extra
});
const bestExtra = { titles: arr(str('適用活動')), needsRegistration: bool('是否有活動還沒登錄') };
const cheatsheetSchema = obj({
  generatedAt: dateTime('產生時間'), days: int('往回看幾天'),
  merchants: arr(obj({
    merchant: str('商家'), count: int('消費次數'), totalAmount: num('累計金額'), typicalAmount: num('常刷金額（中位數）'),
    usual: comboSchema(), best: nullable(comboSchema({ effectiveRate: num('回饋率 %'), ...bestExtra })), alreadyBest: bool('平常的刷法是否已是最佳')
  }, null, '依次數由多到少，最多 15 家'))
});
const eventFilterQuery = [
  statusQuery,
  q('q', '關鍵字（標題、說明、備註、商家關鍵字、卡片 / 支付方式名稱，不分大小寫與空白）'),
  q('cardId', '只列綁定此卡的活動', { type: 'integer' }),
  q('paymentMethodId', '只列綁定此支付方式的活動；none=適用直接刷卡的活動')
];

const cardFormBody = obj({
  name: str('名稱（必填）'), kind: str('類型', { enum: ['credit', 'debit', 'bank', 'other'] }), issuer: str('發卡銀行'),
  pan: str('完整卡號 13-19 碼（AES-256-GCM 加密儲存；更新時留空=不變）'), removePan: bool('true=刪除已儲存的完整卡號'),
  network: str('發卡組織', { enum: ['visa', 'mastercard', 'jcb', 'amex', 'unionpay', 'other'] }),
  tier: str('卡片等級代碼（不屬於該發卡組織時會清空）', { example: 'infinite' }),
  aliases: str('別名（換行分隔）'), note: str('備註'), image: str('卡面圖片檔（multipart，最大 4MB）', { format: 'binary' }),
  removeImage: bool('true=移除圖片'), archived: bool('true=停用、false=恢復使用（只用於修改）'),
  statementDay: int('結帳日 1-31'), dueDay: int('繳款日 1-31'), annualFee: num('年費'), feeMonth: int('幾月收年費 1-12'),
  feeWaiveAmount: num('刷滿多少免年費'), feeWaiveCount: int('刷滿幾筆免年費'), feeWaiveNote: str('其他免年費條件')
});
const pmFormBody = obj({
  name: str('名稱（必填）'), aliases: str('別名（換行分隔）'), note: str('備註'),
  image: str('圖片檔（multipart，最大 4MB）', { format: 'binary' }), removeImage: bool('true=移除圖片'), archived: bool('true=停用、false=恢復使用（只用於修改）')
});
const pointFormBody = obj({
  name: str('名稱（必填）'), issuer: str('發行單位'), currentBalance: num('建立時的初始餘額（僅新增時）'),
  valuePerPoint: num('每點約值多少新台幣'), expiryRule: str('效期規則 PointExpiryRule（multipart 時傳 JSON 字串；空字串=不估算）', { example: '{"type":"after","value":180,"unit":"day"}' }), note: str('備註'), image: str('圖片（multipart）', { format: 'binary' }), removeImage: bool('true=移除圖片')
});
const historyBody = obj({
  changeType: str('set / earn / spend', { enum: ['set', 'earn', 'spend'] }), amount: num('數量（set 時為當下餘額）'),
  occurredAt: str('發生時間 ISO 8601（預設現在）', { format: 'date-time' }), note: str('備註')
}, ['changeType', 'amount']);
const receiptBody = obj({
  periodStart: nullable(date('核對期間起日')), periodEnd: nullable(date('核對期間迄日（含）')),
  receivedAmount: num('實際入帳金額（必填）'), receivedDate: date('入帳日（預設今天）'),
  expectedAmount: nullable(num('應得回饋；省略時系統依期間自動計算並存為快照')), note: nullable(str('備註')),
  addToPoint: bool('true=同時加進活動設定的點數（新增一筆 earn 紀錄）、false=取消；省略時維持原狀，改金額會一起更新')
}, ['receivedAmount']);

const perkFields = {
  title: str('名稱（新增時必填）'), category: schemas.Perk.properties.category, provider: schemas.Perk.properties.provider,
  detail: str('說明'), threshold: str('使用條件'), quota: str('名額'), prep: str('事前準備'), openRule: nullable(ref('PerkOpenRule')),
  limits: schemas.Perk.properties.limits, spendRule: schemas.Perk.properties.spendRule, useByRule: schemas.Perk.properties.useByRule,
  startDate: nullable(date('開始日')), endDate: nullable(date('結束日')), remind: bool('開搶前是否推播'), remindMinutes: int('提前幾分鐘（1-10080）'),
  bookUrl: str('登錄 / 預約網址'), sourceUrl: str('資料來源'), sourceKind: schemas.Perk.properties.sourceKind, verifiedAt: nullable(date('內容查核日')),
  keywords: str('商家關鍵字（換行或逗號分隔）'), note: str('備註'), valuePerUse: nullable(num('每用一次約值多少元'))
};
const perkBody = obj({ ...perkFields, cardIds: arr(int('卡片 ID')) });
const perkImportBody = obj({
  perks: arr(obj({ externalRef: str('識別碼（必填）；相同者更新，只需帶有變動的欄位'), ...perkFields, cards: arr(str('卡片名稱或別名')) }, ['externalRef']))
}, ['perks']);
const claimFields = {
  status: schemas.PerkClaim.properties.status, openAt: str('對應哪一次開放（ISO 8601）；同一次開放再送一次會改寫結果', { format: 'date-time' }),
  claimedAt: str('取得時間（預設開放時間，否則現在）', { format: 'date-time' }), quantity: int('次數（預設 1）'),
  useBy: nullable(date('使用期限；省略時依 useByRule 計算')), note: nullable(str('備註'))
};
const perkErrors = [
  [400, 'TITLE_REQUIRED', '缺少名稱'], [400, 'INVALID_OPEN_RULE', '開放時間格式錯誤'], [400, 'INVALID_LIMITS', '次數限制錯誤'],
  [400, 'INVALID_SPEND_RULE', '消費門檻錯誤'], [400, 'INVALID_PERIOD', '結束日早於開始日']
];
const perkImport = {
  body: perkImportBody,
  bodyExample: { perks: [{ externalRef: 'jcb-2027:feb-dining', title: '極緻名席：2 月餐廳', category: 'dining', cards: ['LINE Pay JCB 極緻卡'], openRule: { dates: ['2027-02-03T11:00'] }, quota: '30 組/月', sourceKind: 'official', verifiedAt: '2027-01-29' }] },
  response: obj({ created: int('新增數'), updated: int('更新數'), errors: int('失敗數'), results: arr(obj({ index: int('第幾項（從 0 開始）'), status: str('created / updated / error'), id: int('權益 ID'), externalRef: str('識別碼'), title: str('名稱'), error: str('錯誤代碼'), message: str('錯誤說明') })) }),
  example: { created: 1, updated: 0, errors: 0, results: [{ index: 0, status: 'created', id: 31, externalRef: 'jcb-2027:feb-dining', title: '極緻名席：2 月餐廳' }] },
  errors: [[400, 'PERKS_REQUIRED', 'body 格式錯誤'], [413, 'BATCH_TOO_LARGE', '單次最多 200 項']]
};

// ─────────────────────────────────────────────────────────────
// Paths
// ─────────────────────────────────────────────────────────────

function buildPaths() {
  const P = {};
  const add = (path, method, operation) => {
    P[path] = P[path] || {};
    P[path][method] = operation;
  };

  // ── System ──
  add('/healthz', 'get', op({
    tag: '系統', auth: 'none', summary: '健康檢查', description: '確認服務存活（監控用）。',
    response: obj({ ok: bool('true'), ts: int('伺服器時間 epoch ms') }), example: { ok: true, ts: 1763182800000 }
  }));
  add('/manifest.webmanifest', 'get', op({
    tag: '系統', auth: 'none', summary: 'PWA Manifest', description: '安裝為 App 用的 Web App Manifest，start_url / scope 會依 BASE_URL 自動調整。',
    response: obj({}, null, 'Web App Manifest'), example: { name: 'MyCashback 回饋管家', short_name: 'MyCashback', start_url: '/' }
  }));
  add('/firebase-messaging-sw.js', 'get', op({
    tag: '系統', auth: 'none', summary: 'Service Worker', description: '離線快取與 FCM 推播的 Service Worker（JavaScript）。`/sw.js` 為同一檔案的別名。',
    response: str('JavaScript 原始碼'), example: '/* service worker */'
  }));
  add('/sw.js', 'get', op({
    tag: '系統', auth: 'none', summary: 'Service Worker（別名）', description: '同 `/firebase-messaging-sw.js`。',
    response: str('JavaScript 原始碼'), example: '/* service worker */'
  }));
  add('/api/docs/openapi.json', 'get', op({
    tag: '系統', auth: 'none', summary: '取得 OpenAPI 規格', description: '本文件的機器可讀版本（OpenAPI 3.0），可匯入 Postman / Insomnia / Swagger Editor 產生程式碼。',
    response: obj({}, null, 'OpenAPI 3.0 文件'), example: { openapi: '3.0.3', info: { title: 'MyCashback API' } }
  }));

  // ── Auth ──
  add('/auth/sessionLogin', 'post', op({
    tag: '登入', auth: 'none', summary: '以 Firebase ID Token 換取 Session Cookie',
    description: '前端用 Firebase Web SDK 登入後，把 5 分鐘內取得的 ID Token 傳來，伺服器回寫 HttpOnly `session` Cookie（預設 5 天）。之後所有 Session 類 API 都靠這個 Cookie 認證。',
    body: obj({ idToken: str('Firebase ID Token') }, ['idToken']), bodyExample: { idToken: 'eyJhbGciOiJSUzI1NiIs...' },
    example: { ok: true },
    errors: [[400, 'MISSING_ID_TOKEN', '沒有帶 idToken'], [401, 'INVALID_ID_TOKEN', 'Token 無效'], [401, 'RECENT_LOGIN_REQUIRED', 'Token 超過 5 分鐘，請重新登入'], [500, 'FIREBASE_NOT_CONFIGURED', '伺服器未設定 Firebase']]
  }));
  add('/auth/logout', 'post', op({
    tag: '登入', auth: 'none', summary: '登出', description: '清除 Session Cookie 並撤銷 Firebase refresh token。'
  }));
  add('/auth/me', 'get', op({
    tag: '登入', summary: '目前登入者', description: '回傳目前 Session 對應的本地使用者。',
    response: obj({ id: int('使用者 ID'), email: nullable(str('Email')), displayName: nullable(str('顯示名稱')) }),
    example: { id: 1, email: 'me@example.com', displayName: 'me@example.com' }
  }));

  // ── Ingest (API key) ──
  const ingestErrors = [
    [400, 'CARD_NAME_REQUIRED', '沒有 cardName 也沒有 cardLastFour'],
    [400, 'AMOUNT_INVALID', 'amount 不是大於 0 的數字'],
    [400, 'TRANSACTION_AT_INVALID', 'transactionAt 無法解析'],
    [400, 'LOCATION_INCOMPLETE', '只給了 latitude 或 longitude 其中一個'],
    [400, 'LOCATION_INVALID', '經緯度超出範圍'],
    [422, 'CARD_NOT_FOUND', '對不到卡片（回應附 knownCards 清單）'],
    [422, 'PAYMENT_METHOD_NOT_FOUND', '對不到支付方式（回應附 knownPaymentMethods 清單）']
  ];
  add('/api/ingest/card-transactions', 'post', op({
    tag: '外部串接：回報交易', auth: 'apiKey', status: 201,
    summary: '回報一筆刷卡交易',
    description: '記帳系統每發生一筆交易就呼叫一次，系統會自動累計各回饋活動當期消費。\n\n'
      + '- **卡片對應**：cardName 完全相同 → 忽略大小寫/空白後比對名稱與「別名」 → cardLastFour 末四碼。\n'
      + '- **冪等**：帶 externalRef 時，重送同一筆會回 **200** 與原紀錄，不會重複建立；網路逾時可放心重試。\n'
      + '- **回應**會附上 matchedEvents（這筆會計入哪些活動）與 **reward**（這筆實際拿到多少回饋，已套用本期上限與門檻、多個活動自動加總）：'
      + '`reward.hasReward` 有沒有回饋、`reward.amount` 數量、`reward.unit` / `reward.unitLabel` 單位（現金 / 點數）、'
      + '`reward.eventsText` 回饋活動、`reward.text` 一行說明（例如「這筆回饋 現金 64 元（玉山 Pi 卡 LINE Pay 5%）」）。'
      + '同時有現金與點數時 amount 為 null、unit 為 mixed，請看 `reward.totals`。',
    body: ref('IngestTransaction'),
    bodyExample: { cardName: '玉山 Pi 卡', paymentMethodName: 'LINE Pay', amount: 1280, transactionAt: '2026-11-15T13:05:00+08:00', note: '全聯 信義店', latitude: 25.033, longitude: 121.5654, externalRef: 'ledger-8831' },
    response: ref('IngestedTransaction'), example: EX.ingestedTxn, responseDescription: '201 新增成功；200 代表 externalRef 已存在（回傳原紀錄）',
    errors: ingestErrors
  }));
  add('/api/ingest/card-transactions/batch', 'post', op({
    tag: '外部串接：回報交易', auth: 'apiKey',
    summary: '批次回報交易（最多 200 筆）',
    description: '一次回報多筆（例如補登歷史資料）。每筆獨立處理，單筆失敗不影響其他筆；用 results[].status 判斷每筆結果。'
      + '成功（created / duplicate）的每筆附 reward，格式同單筆回報；全部寫入後才計算，所以結果與 transactions 的排列順序無關，只看交易時間。',
    body: obj({ transactions: arr(ref('IngestTransaction')) }, ['transactions']),
    bodyExample: { transactions: [{ cardName: '玉山 Pi 卡', amount: 1280, transactionAt: '2026-11-15T13:05:00+08:00', note: '全聯', externalRef: 'ledger-8831' }, { cardName: '不存在的卡', amount: 50, externalRef: 'ledger-8832' }] },
    response: obj({
      created: int('新增筆數'), duplicates: int('externalRef 已存在而略過的筆數'), errors: int('失敗筆數'),
      results: arr(obj({ index: int('對應 transactions 陣列索引'), status: str('created / duplicate / error'), id: int('交易 ID'), externalRef: nullable(str('externalRef')), reward: ref('TransactionReward'), error: str('錯誤代碼'), message: str('錯誤說明') }))
    }),
    example: { created: 1, duplicates: 0, errors: 1, results: [{ index: 0, status: 'created', id: 501, externalRef: 'ledger-8831', reward: EX.reward }, { index: 1, status: 'error', error: 'CARD_NOT_FOUND', message: '找不到名稱為「不存在的卡」的卡片…', knownCards: ['玉山 Pi 卡'] }] },
    errors: [[400, 'TRANSACTIONS_REQUIRED', 'body 不是 { transactions: [...] }'], [413, 'BATCH_TOO_LARGE', '超過 200 筆']]
  }));
  const refParam = pathParam('externalRef', '回報時帶的 externalRef（URL encode）');
  add('/api/ingest/card-transactions/{externalRef}', 'get', op({
    tag: '外部串接：回報交易', auth: 'apiKey', summary: '依 externalRef 查詢交易', description: '確認某筆是否已回報成功；附 reward（這筆目前拿到多少回饋，格式同回報 API）。',
    params: [refParam], response: ref('IngestedTransaction'), example: EX.ingestedTxn, errors: [[404, 'NOT_FOUND', '查無此 externalRef']]
  }));
  add('/api/ingest/card-transactions/{externalRef}', 'put', op({
    tag: '外部串接：回報交易', auth: 'apiKey', summary: '依 externalRef 更新交易',
    description: '部分更新：只會修改 body 有帶的欄位（例如記帳系統修正了金額或商家）。欄位定義同回報 API；回應的 reward 依修改後的內容重算。',
    params: [refParam], body: ref('IngestTransaction'), bodyExample: { amount: 1180, note: '全聯 信義店（修正）' },
    response: ref('IngestedTransaction'), example: EX.ingestedTxn, errors: [[404, 'NOT_FOUND', '查無此 externalRef']].concat(ingestErrors.slice(1))
  }));
  add('/api/ingest/card-transactions/{externalRef}', 'delete', op({
    tag: '外部串接：回報交易', auth: 'apiKey', summary: '依 externalRef 刪除交易',
    description: '交易被取消或全額退款時呼叫，該筆將不再計入任何活動。',
    params: [refParam], response: obj({ ok: bool('true'), id: int('被刪除的交易 ID'), externalRef: str('externalRef') }),
    example: { ok: true, id: 501, externalRef: 'ledger-8831' }, errors: [[404, 'NOT_FOUND', '查無此 externalRef']]
  }));

  // ── External read (API key) ──
  add('/api/ingest/perks', 'post', op({
    tag: '外部串接：回報權益', auth: 'apiKey', summary: '新增 / 更新卡片權益', description: '依 externalRef 判斷新增或更新，更新時沒帶的欄位保持不變。每一項各自成敗，結果在 `results`。', ...perkImport
  }));
  add('/api/ingest/perk-claims', 'post', op({
    tag: '外部串接：回報權益', auth: 'apiKey', status: 201, summary: '回報搶到 / 已使用', description: '以權益的 externalRef 指定對象。',
    body: obj({ externalRef: str('權益的識別碼（必填）'), ...claimFields }, ['externalRef']), bodyExample: { externalRef: 'jcb-eternity-2027:starbucks@2', status: 'claimed', openAt: '2027-01-04T10:30:00+08:00' },
    response: ref('Perk'), example: EX.perk,
    errors: [[400, 'EXTERNAL_REF_REQUIRED', '缺少 externalRef'], [400, 'INVALID_OPEN_AT', '這個時間沒有開放'], [400, 'NOT_OPEN_YET', '還沒開放'], [404, 'NOT_FOUND', '找不到此權益']]
  }));
  add('/api/external/perks', 'get', op({
    tag: '外部串接：查詢', auth: 'apiKey', summary: '卡片權益現況', description: '接下來 45 天的開放時間、3 天內開放但還沒記錄結果的、搶到還沒用的，以及每項權益的剩餘次數與門檻進度。',
    response: obj({ generatedAt: dateTime('產生時間'), openings: arr(ref('PerkOpening')), awaitingResult: arr(ref('PerkOpening')), pending: arr(obj({ claimId: int('紀錄 ID'), perkId: int('權益 ID'), title: str('名稱'), useBy: nullable(date('使用期限')), daysLeft: nullable(int('剩幾天')) })), perks: arr(ref('Perk')) }),
    example: { generatedAt: '2027-01-05T00:00:00.000Z', openings: [EX.perkOpening], awaitingResult: [], pending: [{ claimId: 3, perkId: 7, title: '星巴克大杯指定飲品半價', claimedAt: '2027-01-04T02:30:00.000Z', useBy: '2027-01-31', daysLeft: 26, note: null }], perks: [EX.perk] }
  }));
  add('/api/external/recommend', 'get', op({
    tag: '外部串接：查詢', auth: 'apiKey', summary: '刷哪張最划算',
    description: '輸入金額（與商家），依每個進行中活動「本期已刷金額、上限、門檻、商家限定/排除」計算這筆消費能多拿多少回饋，回傳排序後的卡片 × 支付方式組合。\n\n'
      + '額外提供 `best.text` 一行文字，方便 iOS 捷徑 / Android Tasker 直接朗讀或顯示。',
    query: recommendQuery,
    response: { allOf: [ref('Recommendation'), obj({ best: nullable(obj({ text: str('一行建議'), cardName: str('卡片'), paymentMethodName: nullable(str('支付方式')), totalReward: num('回饋'), effectiveRate: num('%') })) })] },
    example: { ...EX.recommend, best: { text: '國泰 CUBE + LINE Pay：約回饋 30（3%）', cardName: '國泰 CUBE', paymentMethodName: 'LINE Pay', totalReward: 30, effectiveRate: 3 } },
    errors: [[400, 'AMOUNT_REQUIRED', '沒有帶 amount'], [400, 'INVALID_AMOUNT', 'amount 不合法']]
  }));
  add('/api/external/summary', 'get', op({
    tag: '外部串接：查詢', auth: 'apiKey', summary: '總覽（同 App 首頁）',
    description: '本月刷卡、本期應得 / 還可拿回饋、待辦提醒（待登錄、即將結束、點數到期…）。',
    response: ref('DashboardSummary'), example: EX.summary
  }));
  const LISTS = '外部串接：共用清單';
  const syncNote = '清單沒變時 `version` 與 `ETag` 都不變：下次帶 `If-None-Match: <ETag>` 會回 **304**（沒有內容），適合定時同步。';
  add('/api/external/lists', 'get', op({
    tag: LISTS, auth: 'apiKey', summary: '卡片與支付方式清單（一次取得）',
    description: `MyCashback 是唯一要維護的清單，其他工具讀這個端點同步即可。任何權限的金鑰都能用。\n\n- 請以 \`id\` 當對應鍵：改名不影響，回報交易時也可以直接帶 \`cardId\` / \`paymentMethodId\`。\n- 停用的卡片與支付方式預設不列出。\n- ${syncNote}`,
    query: listQuery, response: obj({ version: str('清單版本，內容有變才會變'), cards: arr(ref('MasterCard')), paymentMethods: arr(ref('MasterPaymentMethod')) }), example: EX.lists
  }));
  add('/api/external/payment-methods', 'get', op({
    tag: LISTS, auth: 'apiKey', summary: '支付方式清單', description: `任何權限的金鑰都能用。${syncNote}`,
    query: listQuery, response: obj({ version: str('清單版本'), paymentMethods: arr(ref('MasterPaymentMethod')) }), example: { version: EX.lists.version, paymentMethods: [EX.masterPm] }
  }));
  add('/api/external/cards', 'get', op({
    tag: LISTS, auth: 'apiKey', summary: '卡片清單（可附回饋活動）',
    description: `預設每張卡附上綁定的活動、完整條件與本期使用量。只要清單就帶 \`events=none\`；「只有清單」權限的金鑰一律不含活動。${syncNote}（附活動時含產生時間，每次都不同。）`,
    query: [q('events', 'none=不附活動', { type: 'string', enum: ['none'] }), { ...statusQuery, description: `附哪些活動：${statusQuery.description}` }, ...listQuery],
    response: obj({ generatedAt: dateTime('產生時間（附活動時）'), version: str('清單版本'), cards: arr({ allOf: [ref('MasterCard'), obj({ events: arr(ref('Event')) })] }) }),
    example: { generatedAt: '2026-11-15T05:00:00.000Z', version: EX.lists.version, cards: [{ ...EX.masterCard, events: [EX.event] }] }
  }));
  add('/api/external/cheatsheet', 'get', op({
    tag: '外部串接：查詢', auth: 'apiKey', summary: '常去的店刷哪張', description: '從近 180 天的交易找出刷過兩次以上的店，以常刷金額計算現在的最佳刷法。card / paymentMethod 為名稱。',
    response: cheatsheetSchema, example: { ...EX.cheatsheet, merchants: EX.cheatsheet.merchants.map((m) => ({ ...m, usual: { ...m.usual, card: '玉山 Pi 卡' }, best: { ...m.best, card: '玉山 Pi 卡', paymentMethod: 'LINE Pay' } })) }
  }));
  add('/api/external/card-review', 'get', op({
    tag: '外部串接：查詢', auth: 'apiKey', summary: '卡片健檢', description: '近 12 個月每張卡的消費、回饋、權益價值、年費進度、帳單與淨賺。', response: ref('CardReview'), example: EX.review
  }));
  add('/mcp', 'post', op({
    tag: '外部串接：Claude', auth: 'apiKey', summary: 'MCP 端點（Claude 自訂連接器）',
    description: '讓 Claude 直接查詢與更新這裡的資料。採 MCP Streamable HTTP，無 session，每個請求回一份 JSON。\n\n'
      + '**設定**：Claude「自訂 → 連接器」新增自訂連接器，網址填 `https://你的網域/mcp`，在 Request headers 加上 `X-API-Key`，值為 API 金鑰。金鑰不能放在網址。\n\n'
      + '**金鑰權限決定有哪些工具**：`lists` 只有 list_cards_and_payments；`read` 再加 recommend_card、best_cards_for_usual_shops、get_overview、list_perks、list_campaigns、list_transactions、review_cards、list_points；`full` 再加 add_transaction、save_perks、record_perk_result、update_points。',
    body: obj({ jsonrpc: str('固定 2.0'), id: int('請求編號；通知不帶'), method: str('initialize、ping、tools/list、tools/call'), params: obj({}, null, '依 method 而定') }, ['jsonrpc', 'method'], 'JSON-RPC 2.0 訊息'),
    bodyExample: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'recommend_card', arguments: { amount: 1000, merchant: '全聯' } } },
    response: obj({ jsonrpc: str('2.0'), id: int('請求編號'), result: obj({}, null, '結果') }), responseDescription: '200 JSON-RPC 回應；通知回 202、沒有內容',
    example: { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{"amount":1000,"options":[…]}' }], isError: false } }
  }));
  add('/api/external/events', 'get', op({
    tag: '外部串接：查詢', auth: 'apiKey', summary: '回饋活動列表（含本期使用量）',
    description: '與 App 回饋頁相同的篩選條件。merchantKeywords / excludeMerchantKeywords 在此以字串陣列回傳。',
    query: eventFilterQuery,
    response: obj({ generatedAt: dateTime('產生時間'), events: arr(ref('Event')) }),
    example: { generatedAt: '2026-11-15T05:00:00.000Z', events: [{ ...EX.event, merchantKeywords: [], excludeMerchantKeywords: ['繳費', '儲值'] }] }
  }));
  add('/api/external/transactions', 'get', op({
    tag: '外部串接：查詢', auth: 'apiKey', summary: '交易紀錄', description: '分頁列出交易（預設每頁 50，最多 500）。',
    query: [...txnFilterQuery, q('page', '頁碼', { type: 'integer', default: 1 }), q('pageSize', '每頁筆數（最多 500）', { type: 'integer', default: 50 })],
    response: obj({ items: arr(ref('Transaction')), total: int('總筆數'), page: int('頁碼'), pageSize: int('每頁筆數') }),
    example: { items: [EX.txn], total: 1, page: 1, pageSize: 50 }
  }));
  add('/api/external/points', 'get', op({
    tag: '外部串接：查詢', auth: 'apiKey', summary: '點數餘額與到期', description: '各點數餘額、換算價值、尚未到期的到期提醒，以及依效期規則估算的到期批次。',
    response: obj({ generatedAt: dateTime('產生時間'), points: arr(obj({ id: int('ID'), name: str('名稱'), issuer: nullable(str('發行')), currentBalance: num('餘額'), valuePerPoint: nullable(num('每點價值')), value: nullable(num('價值')), imageUrl: nullable(str('絕對網址')), expiryRuleText: nullable(str('效期規則說明')), estimatedExpiries: arr(obj({ amount: num('數量'), expiryDate: date('估算到期日') })), expiries: arr(obj({ amount: num('數量（原始）'), usedAmount: num('已使用'), remaining: num('剩餘未使用'), expiryDate: date('到期日'), note: nullable(str('備註')) })) })) }),
    example: { generatedAt: '2026-11-15T05:00:00.000Z', points: [{ id: 4, name: '全聯福利點', issuer: '全聯', currentBalance: 1350, valuePerPoint: 1, value: 1350, imageUrl: null, expiryRuleText: '獲得的隔年 12/31 到期', estimatedExpiries: [{ amount: 1215, expiryDate: '2027-12-31' }], expiries: [{ amount: 215, usedAmount: 80, remaining: 135, expiryDate: '2026-12-31', note: null }] }] }
  }));

  // ── Dashboard ──
  add('/api/dashboard/summary', 'get', op({
    tag: '首頁', summary: '首頁總覽', description: 'App 首頁一次取得所有統計與提醒（取代逐一抓取各點數歷史）。',
    response: ref('DashboardSummary'), example: EX.summary
  }));

  // ── Cashback ──
  const evIdParam = pathParam('id', '活動 ID');
  const evNotFound = [404, 'NOT_FOUND', '找不到此回饋活動'];
  const evValidation = [
    [400, 'TITLE_REQUIRED', '沒有活動名稱'], [400, 'DATE_RANGE_INVALID', '結束日早於開始日'],
    [400, 'INVALID_CASHBACK_PERCENT', '回饋 % 不在 0-100'], [400, 'INVALID_START_DATE', '日期格式錯誤'],
    [400, 'INVALID_CYCLE_ANCHOR_DAY', '重置日超出範圍'], [400, 'INVALID_SOURCE_URL', '網址不是 http/https']
  ];
  add('/api/cashback', 'get', op({
    tag: '回饋活動', summary: '列出回饋活動',
    description: '每筆附 timing（剩餘天數、本期區間）與 usage（本期已刷、應得回饋、距上限）。預設依結束日排序（沒有結束日的排最後）。',
    query: eventFilterQuery, response: arr(ref('Event')), example: [EX.event]
  }));
  add('/api/cashback', 'post', op({
    tag: '回饋活動', status: 201, summary: '新增回饋活動', description: '只有 title 必填，其餘欄位見 EventInput。',
    body: ref('EventInput'),
    bodyExample: { title: '玉山 Pi 卡 LINE Pay 5%', startDate: '2026-10-01', endDate: '2026-12-31', cashbackPercent: 5, maxReward: 300, minimumSpend: 200, cycleType: 'monthly', cycleAnchorDay: 1, cardIds: [1], paymentMethodIds: [3], requiresRegistration: true, excludeMerchantMatch: true, excludeMerchantKeywords: '繳費\n儲值' },
    response: ref('Event'), example: EX.event, errors: evValidation
  }));
  add('/api/cashback/{id}', 'get', op({ tag: '回饋活動', summary: '取得單一活動', params: [evIdParam], response: ref('Event'), example: EX.event, errors: [evNotFound] }));
  add('/api/cashback/{id}', 'put', op({
    tag: '回饋活動', summary: '更新活動（部分更新）', description: '只更新 body 有帶的欄位；cardIds / paymentMethodIds 有帶時整組取代。',
    params: [evIdParam], body: ref('EventInput'), bodyExample: { maxReward: 500, endDate: '2027-01-31' },
    response: ref('Event'), example: EX.event, errors: [evNotFound, ...evValidation]
  }));
  add('/api/cashback/{id}', 'delete', op({ tag: '回饋活動', summary: '刪除活動', description: '同時刪除此活動的入帳紀錄；交易紀錄不受影響。', params: [evIdParam], errors: [evNotFound] }));
  add('/api/cashback/{id}/duplicate', 'post', op({
    tag: '回饋活動', status: 201, summary: '複製活動', description: '常用於銀行換季重新公告的活動：複製所有條件與綁定，可順便指定新的名稱與期間；登錄狀態會清空。',
    params: [evIdParam], bodyRequired: false,
    body: obj({ title: str('新名稱（預設「原名稱（複製）」）'), startDate: nullable(date('新開始日')), endDate: nullable(date('新結束日')) }),
    bodyExample: { startDate: '2027-01-01', endDate: '2027-03-31' }, response: ref('Event'), example: EX.event, errors: [evNotFound]
  }));
  add('/api/cashback/{id}/registration', 'put', op({
    tag: '回饋活動', summary: '標記已登錄 / 取消登錄', description: '會自動把活動設為「需要登錄」。',
    params: [evIdParam], body: obj({ registered: bool('true=已登錄'), date: nullable(date('登錄日（預設今天）')) }, ['registered']),
    bodyExample: { registered: true }, response: ref('Event'), example: EX.event, errors: [evNotFound]
  }));
  add('/api/cashback/recommend', 'get', op({
    tag: '回饋活動', summary: '刷哪張最划算', description: '同外部 API `/api/external/recommend`（不含 best 欄位），供 App「刷哪張」頁使用。',
    query: recommendQuery, response: ref('Recommendation'), example: EX.recommend,
    errors: [[400, 'AMOUNT_REQUIRED', '沒有帶 amount']]
  }));
  add('/api/cashback/cheatsheet', 'get', op({
    tag: '回饋活動', summary: '常去的店刷哪張', description: '同外部 API `/api/external/cheatsheet`，但 card / paymentMethod 為物件。', response: cheatsheetSchema, example: EX.cheatsheet
  }));
  add('/api/cashback/missed', 'get', op({
    tag: '回饋核對', summary: '漏拿檢討', description: '把整個月的交易依時間順序重算，每筆改用當下最佳的刷法，與實際拿到的回饋比較；活動上限不會重複計算。',
    query: [q('month', '月份 YYYY-MM（預設本月）'), q('switch', 'card=只換卡片、支付方式不變（預設）；any=支付方式也可以換', { type: 'string', enum: ['card', 'any'], default: 'card' })],
    response: obj({
      month: str('月份'), from: date('起日'), to: date('迄日'), transactionCount: int('交易筆數'), earned: num('實際回饋（元）'), possible: num('每筆都用當下最佳刷法可拿'), missed: num('少拿'),
      items: arr(obj({ transactionId: int('交易 ID'), transactionAt: dateTime('時間'), amount: num('金額'), note: nullable(str('備註')), used: comboSchema(), better: comboSchema(bestExtra), missed: num('少拿多少') }, null, '少拿最多的在前，最多 50 筆'))
    }), example: EX.missed, errors: [[400, 'INVALID_MONTH', '月份格式錯誤']]
  }));
  add('/api/cashback/rewards-audit', 'get', op({
    tag: '回饋核對', summary: '回饋核對（應得 vs 實際入帳）',
    description: '依交易紀錄計算每個活動在指定區間「應得」的回饋，附上計入 / 排除的交易明細，以及與該區間重疊的入帳紀錄，用來核對銀行有沒有少給。\n\n'
      + '- range=cycle（預設）：各活動本期\n- range=prevCycle：各活動上一個已結束的週期（無週期或尚未滿一期的活動會略過）\n- range=range：自訂 from / to（to 不含）',
    query: [...eventFilterQuery, q('range', '計算區間', { type: 'string', enum: ['cycle', 'prevCycle', 'range'], default: 'cycle' }),
      q('from', 'range=range 時的起點 ISO 8601（含）', { type: 'string', format: 'date-time' }), q('to', 'range=range 時的終點 ISO 8601（不含）', { type: 'string', format: 'date-time' })],
    response: obj({
      range: str('cycle / prevCycle / range'), from: nullable(dateTime('自訂起')), to: nullable(dateTime('自訂迄')),
      totals: obj({ expected: num('應得合計'), received: num('已記錄入帳合計'), spend: num('消費合計') }),
      events: arr({ allOf: [ref('Event'), obj({ period: obj({ start: nullable(date('起')), end: nullable(date('迄（含）')) }), receipts: arr(ref('Receipt')), reconciliation: obj({ expected: nullable(num('應得')), received: nullable(num('實際（無紀錄為 null）')), difference: nullable(num('差額')) }) })] })
    }),
    example: { range: 'prevCycle', from: null, to: null, totals: { expected: 300, received: 280, spend: 6400 }, events: [{ ...EX.event, period: { start: '2026-10-01', end: '2026-10-31' }, receipts: [EX.receipt], reconciliation: { expected: 300, received: 280, difference: -20 } }] },
    errors: [[400, 'RANGE_INVALID', 'from 不早於 to']]
  }));
  add('/api/cashback/receipts', 'get', op({
    tag: '回饋核對', summary: '列出入帳紀錄', description: '所有活動的實際入帳紀錄，依入帳日新到舊。',
    query: [q('eventId', '只看某個活動', { type: 'integer' }), q('from', '入帳日起 YYYY-MM-DD', { type: 'string', format: 'date' }), q('to', '入帳日迄 YYYY-MM-DD（含）', { type: 'string', format: 'date' })],
    response: obj({ items: arr(ref('Receipt')), totals: obj({ received: num('實際合計'), expected: num('應得合計') }) }),
    example: { items: [EX.receipt], totals: { received: 280, expected: 300 } }
  }));
  add('/api/cashback/{id}/receipts', 'post', op({
    tag: '回饋核對', status: 201, summary: '記錄實際入帳', description: '沒帶 expectedAmount 時，系統依 periodStart~periodEnd 計算應得回饋並存成快照，之後交易變動不會改到這筆紀錄。',
    params: [evIdParam], body: receiptBody, bodyExample: { periodStart: '2026-10-01', periodEnd: '2026-10-31', receivedAmount: 280, receivedDate: '2026-11-20', note: '帳單回饋' },
    response: ref('Receipt'), example: EX.receipt, errors: [evNotFound, [400, 'RECEIVED_AMOUNT_REQUIRED', '沒有實際入帳金額'], [400, 'DATE_RANGE_INVALID', '迄日早於起日'], [400, 'POINT_NOT_LINKED', 'addToPoint 但活動沒有設定點數']]
  }));
  const ridParam = pathParam('rid', '入帳紀錄 ID');
  add('/api/cashback/{id}/receipts/{rid}', 'put', op({
    tag: '回饋核對', summary: '修改入帳紀錄（部分更新）', description: '修改期間且沒帶 expectedAmount 時會重新計算應得回饋。',
    params: [evIdParam, ridParam], body: receiptBody, bodyExample: { receivedAmount: 300 }, response: ref('Receipt'), example: EX.receipt,
    errors: [evNotFound, [404, 'RECEIPT_NOT_FOUND', '找不到此入帳紀錄']]
  }));
  add('/api/cashback/{id}/receipts/{rid}', 'delete', op({
    tag: '回饋核對', summary: '刪除入帳紀錄', params: [evIdParam, ridParam], errors: [evNotFound, [404, 'RECEIPT_NOT_FOUND', '找不到此入帳紀錄']]
  }));

  // ── Transactions ──
  const txnIdParam = pathParam('id', '交易 ID');
  add('/api/transactions', 'get', op({
    tag: '交易紀錄', summary: '列出交易（分頁）', description: '每筆附 matchedEvents；summary 為整個篩選結果（非僅本頁）的筆數與金額合計。',
    query: [...txnFilterQuery, ...pagingQuery],
    response: obj({ items: arr(ref('Transaction')), total: int('總筆數'), page: int('頁碼'), pageSize: int('每頁'), summary: obj({ count: int('筆數'), totalAmount: num('金額合計') }) }),
    example: { items: [EX.txn], total: 1, page: 1, pageSize: 20, summary: { count: 1, totalAmount: 1280 } },
    errors: [[400, 'INVALID_FROM', 'from 無法解析']]
  }));
  const txnBody = obj({
    cardId: int('卡片 ID（新增必填）'), paymentMethodId: nullable(int('支付方式 ID；null=未使用電子支付')), amount: num('金額 > 0（新增必填）'),
    transactionAt: str('交易時間 ISO 8601（預設現在）', { format: 'date-time' }), note: nullable(str('備註 / 商家')),
    latitude: nullable(num('緯度')), longitude: nullable(num('經度'))
  });
  add('/api/transactions', 'post', op({
    tag: '交易紀錄', status: 201, summary: '手動新增交易', body: txnBody,
    bodyExample: { cardId: 1, paymentMethodId: 3, amount: 1280, transactionAt: '2026-11-15T13:05:00+08:00', note: '全聯' },
    response: ref('Transaction'), example: { ...EX.txn, source: 'manual', externalRef: null },
    errors: [[400, 'CARD_ID_REQUIRED', '沒有選卡片'], [400, 'CARD_NOT_FOUND', '卡片不存在'], [400, 'PAYMENT_METHOD_NOT_FOUND', '支付方式不存在'], [400, 'AMOUNT_INVALID', '金額不合法'], [400, 'LOCATION_INCOMPLETE', '經緯度只給一個']]
  }));
  add('/api/transactions/stats', 'get', op({
    tag: '交易紀錄', summary: '消費統計', description: '依卡片、支付方式、日期分組的金額與筆數（篩選條件同列表）。',
    query: txnFilterQuery,
    response: obj({ totalAmount: num('合計'), count: int('筆數'), byCard: arr(obj({ cardId: int('卡片'), name: str('名稱'), total: num('金額'), count: int('筆數') })), byPaymentMethod: arr(obj({ paymentMethodId: nullable(int('支付方式；null=直接刷卡')), name: nullable(str('名稱')), total: num('金額'), count: int('筆數') })), byDay: arr(obj({ date: date('日期'), total: num('金額'), count: int('筆數') })) }),
    example: { totalAmount: 18320, count: 27, byCard: [{ cardId: 1, name: '玉山 Pi 卡', total: 12000, count: 15 }], byPaymentMethod: [{ paymentMethodId: null, name: null, total: 9000, count: 10 }], byDay: [{ date: '2026-11-15', total: 1280, count: 1 }] }
  }));
  add('/api/transactions/locations', 'get', op({
    tag: '交易紀錄', summary: '有經緯度的交易（地圖用）', description: '不分頁（最多 5000 筆），篩選條件同列表。',
    query: txnFilterQuery, response: arr(ref('Transaction')), example: [EX.txn]
  }));
  add('/api/transactions/{id}', 'get', op({ tag: '交易紀錄', summary: '取得單筆交易', params: [txnIdParam], response: ref('Transaction'), example: EX.txn, errors: [[404, 'NOT_FOUND', '找不到此筆交易']] }));
  add('/api/transactions/{id}', 'put', op({
    tag: '交易紀錄', summary: '修改交易（部分更新）', params: [txnIdParam], body: txnBody, bodyExample: { amount: 1180, note: '全聯（退一項）' },
    response: ref('Transaction'), example: EX.txn, errors: [[404, 'NOT_FOUND', '找不到此筆交易'], [400, 'AMOUNT_INVALID', '金額不合法']]
  }));
  add('/api/transactions/{id}', 'delete', op({ tag: '交易紀錄', summary: '刪除交易', params: [txnIdParam], errors: [[404, 'NOT_FOUND', '找不到此筆交易']] }));

  // ── API keys ──
  const keyIdParam = pathParam('keyId', 'API 金鑰 ID');
  add('/api/transactions/api-keys', 'get', op({ tag: 'API 金鑰', summary: '列出 API 金鑰', description: '只回傳遮罩後的金鑰。', response: arr(ref('ApiKey')), example: [{ id: 1, name: '記帳 App', keyMask: 'mcb_…x9Zk', scope: 'full', isActive: true, lastUsedAt: '2026-11-15T05:05:01.000Z', createdAt: '2026-10-01T00:00:00.000Z' }] }));
  add('/api/transactions/api-keys', 'post', op({
    tag: 'API 金鑰', status: 201, summary: '建立 API 金鑰', description: '**明碼 token 只會在這次回應出現一次**，之後只存 SHA-256 雜湊，無法再查看。外部串接（/api/ingest/*、/api/external/*、/mcp）都用這把金鑰；`scope` 省略時為 full。',
    body: obj({ name: str('名稱（最多 120 字）'), scope: schemas.ApiKey.properties.scope }, ['name']), bodyExample: { name: '記帳 App', scope: 'full' },
    response: { allOf: [ref('ApiKey'), obj({ token: str('完整金鑰，請立即保存') })] },
    example: { id: 2, name: '記帳 App', keyMask: 'mcb_…x9Zk', scope: 'full', isActive: true, lastUsedAt: null, createdAt: '2026-11-15T05:00:00.000Z', token: 'mcb_8c1Vw0…完整 43 字元…x9Zk' },
    errors: [[400, 'NAME_REQUIRED', '沒有名稱'], [400, 'NAME_TOO_LONG', '名稱過長'], [400, 'INVALID_SCOPE', 'scope 不是 full / read / lists']]
  }));
  add('/api/transactions/api-keys/{keyId}', 'put', op({
    tag: 'API 金鑰', summary: '改名 / 改權限 / 啟用 / 停用金鑰', params: [keyIdParam], body: obj({ name: str('新名稱'), scope: schemas.ApiKey.properties.scope, isActive: bool('啟用狀態') }),
    bodyExample: { isActive: false }, response: ref('ApiKey'), example: { id: 2, name: '記帳 App', keyMask: 'mcb_…x9Zk', scope: 'full', isActive: false, lastUsedAt: null, createdAt: '2026-11-15T05:00:00.000Z' },
    errors: [[404, 'NOT_FOUND', '找不到此金鑰'], [400, 'INVALID_SCOPE', 'scope 不是 full / read / lists']]
  }));
  add('/api/transactions/api-keys/{keyId}', 'delete', op({ tag: 'API 金鑰', summary: '刪除金鑰', description: '使用此金鑰的呼叫會立即失效。', params: [keyIdParam], errors: [[404, 'NOT_FOUND', '找不到此金鑰']] }));

  // ── Points ──
  const ptIdParam = pathParam('id', '點數 ID');
  const ptNotFound = [404, 'NOT_FOUND', '找不到此點數'];
  add('/api/points', 'get', op({ tag: '點數', summary: '列出點數', description: '含換算價值、本月獲得/使用與最近到期提醒。', response: arr(ref('Point')), example: [EX.point] }));
  add('/api/points', 'post', op({
    tag: '點數', status: 201, summary: '新增點數', description: '可用 multipart/form-data 一併上傳圖片；初始餘額會建立一筆「直接設定」紀錄。',
    body: pointFormBody, multipart: true, bodyExample: { name: '全聯福利點', issuer: '全聯', currentBalance: 1230, valuePerPoint: 1 },
    response: ref('Point'), example: EX.point, errors: [[400, 'NAME_REQUIRED', '沒有名稱'], [413, 'LIMIT_FILE_SIZE', '圖片超過 4MB']]
  }));
  add('/api/points/summary', 'get', op({
    tag: '點數', summary: '點數總覽統計', description: '全部點數合計、本月增減（獲得 / 使用 / 校正）與 30 天內需盡快使用的到期點數（已扣除分次使用的部分）。有設定效期規則的點數會加上估算的到期批次，同一種點數依「已過 / 7 天內 / 30 天內」合併。',
    response: obj({
      pointCount: int('點數種類'), totalBalance: num('全部點數餘額合計'), totalValue: nullable(num('可換算的總價值（新台幣）；都沒設定換算時為 null')),
      month: obj({ key: str('YYYY-MM'), earned: num('本月獲得'), spent: num('本月使用'), adjusted: num('本月校正調整（可正可負；初始餘額不算）'), net: num('本月淨增減') }),
      expiring: obj({
        within7: num('7 天內到期且未使用的點數'), within30: num('30 天內到期且未使用的點數'), overdue: num('已過期但提醒仍啟用的點數'),
        items: arr(obj({
          expiryId: nullable(int('提醒 ID；估算的為 null')), estimated: bool('true=依效期規則估算'), pointId: int('點數 ID'), pointName: str('點數名稱'), imageUrl: nullable(str('圖片')),
          amount: num('到期數量（原始）'), usedAmount: num('已使用'), remaining: num('剩餘'), expiryDate: date('到期日'), daysLeft: int('剩幾天（負數=已過期）'),
          lastExpiryDate: date('合併多批估算時最後一批的到期日'), extendBy: nullable(str('再有哪種異動就會整批延長', { enum: ['earn', 'any'] }))
        }, null, '依到期日排序'))
      })
    }),
    example: {
      pointCount: 3, totalBalance: 5230, totalValue: 2150,
      month: { key: '2026-11', earned: 160, spent: 80, adjusted: -12, net: 68 },
      expiring: { within7: 135, within30: 335, overdue: 0, items: [{ expiryId: 9, estimated: false, pointId: 4, pointName: '全聯福利點', imageUrl: null, amount: 215, usedAmount: 80, remaining: 135, expiryDate: '2026-11-20', lastExpiryDate: '2026-11-20', daysLeft: 5, extendBy: null }] }
    }
  }));
  add('/api/points/trend', 'get', op({
    tag: '點數', summary: '點數水位趨勢', description: '每日結束時的餘額。約 3 個月內為每日、2 年內為每週、更長為每 30 天一點；從第一筆紀錄開始。全部合計時，點數在第一筆紀錄之前以其初始餘額計（加入點數不算增加）。',
    query: [q('range', '期間', { type: 'string', enum: ['30d', '90d', '1y', 'all'], default: '90d' }), q('pointId', '只看某一種點數；不填=全部合計', { type: 'integer' })],
    response: obj({
      range: str('期間'), stepDays: int('每點間隔天數'), from: nullable(date('起日')), to: nullable(date('迄日')), change: num('期間增減'),
      items: arr(obj({ date: date('日期'), balance: num('當天結束時的餘額'), value: nullable(num('以目前每點約值換算的新台幣；都沒設定時為 null')) }))
    }),
    example: { range: '30d', stepDays: 1, from: '2026-11-14', to: '2026-11-15', change: 120, items: [{ date: '2026-11-14', balance: 1230, value: 1230 }, { date: '2026-11-15', balance: 1350, value: 1350 }] },
    errors: [[400, 'INVALID_RANGE', 'range 錯誤'], ptNotFound]
  }));
  add('/api/points/expiry-preview', 'get', op({
    tag: '點數', summary: '試算效期規則', description: '檢查規則並回傳中文說明，以及今天獲得的點數會在哪天到期。',
    query: [q('rule', 'PointExpiryRule 的 JSON 字串', { type: 'string' })],
    response: obj({ rule: nullable(ref('PointExpiryRule')), text: nullable(str('中文說明')), ifEarnedToday: nullable(date('今天獲得的點數的到期日')) }),
    example: { rule: { type: 'after', value: 180, unit: 'day', monthEnd: false }, text: '獲得後 180 天到期', ifEarnedToday: '2027-05-14' },
    errors: [[400, 'INVALID_EXPIRY_RULE', '規則錯誤']]
  }));
  add('/api/points/{id}', 'get', op({ tag: '點數', summary: '取得單一點數', params: [ptIdParam], response: ref('Point'), example: EX.point, errors: [ptNotFound] }));
  add('/api/points/{id}', 'put', op({
    tag: '點數', summary: '修改點數資料', description: '只改名稱/單位/價值/圖片；餘額請透過歷史紀錄調整。', params: [ptIdParam],
    body: pointFormBody, multipart: true, bodyExample: { valuePerPoint: 0.5 }, response: ref('Point'), example: EX.point, errors: [ptNotFound]
  }));
  add('/api/points/{id}', 'delete', op({ tag: '點數', summary: '刪除點數', description: '連同所有歷史紀錄與到期提醒。', params: [ptIdParam], errors: [ptNotFound] }));
  add('/api/points/{id}/histories', 'get', op({
    tag: '點數', summary: '時間軸與月統計', params: [ptIdParam],
    response: obj({ point: ref('Point'), histories: arr(ref('PointHistory')), stats: arr(obj({ period: str('YYYY-MM'), earned: num('獲得（earn）'), spent: num('使用（spend）'), net: num('淨變動（含 set 校正，不含初始餘額）') })) }),
    example: { point: EX.point, histories: [EX.history], stats: [{ period: '2026-11', earned: 120, spent: 0, net: 120 }] }, errors: [ptNotFound]
  }));
  add('/api/points/{id}/histories', 'post', op({
    tag: '點數', status: 201, summary: '新增點數紀錄', description: 'set=宣告當下餘額（之後插入更早的紀錄也不會改變這個值）；earn/spend=增減。新增後整條時間軸自動重算。',
    params: [ptIdParam], body: historyBody, bodyExample: { changeType: 'earn', amount: 120, occurredAt: '2026-11-15T13:00:00+08:00', note: '購物累積' },
    response: obj({ ok: bool('true'), history: ref('PointHistory'), currentBalance: num('重算後餘額') }), example: { ok: true, history: EX.history, currentBalance: 1350 },
    errors: [ptNotFound, [400, 'INVALID_CHANGE_TYPE', 'changeType 錯誤'], [400, 'INVALID_AMOUNT', '數量錯誤']]
  }));
  const hidParam = pathParam('hid', '紀錄 ID');
  add('/api/points/{id}/histories/{hid}', 'put', op({
    tag: '點數', summary: '修改點數紀錄（部分更新）', params: [ptIdParam, hidParam], body: historyBody, bodyExample: { amount: 150 },
    response: obj({ ok: bool('true'), history: ref('PointHistory'), currentBalance: num('重算後餘額') }), example: { ok: true, history: EX.history, currentBalance: 1380 },
    errors: [ptNotFound, [404, 'HISTORY_NOT_FOUND', '找不到此紀錄']]
  }));
  add('/api/points/{id}/histories/{hid}', 'delete', op({
    tag: '點數', summary: '刪除點數紀錄', params: [ptIdParam, hidParam], response: obj({ ok: bool('true'), currentBalance: num('重算後餘額') }),
    example: { ok: true, currentBalance: 1230 }, errors: [ptNotFound, [404, 'HISTORY_NOT_FOUND', '找不到此紀錄']]
  }));
  const expiryBody = obj({ amount: num('到期數量'), expiryDate: date('到期日'), status: str('active / dismissed（僅修改時）', { enum: ['active', 'dismissed'] }), note: nullable(str('備註')) });
  add('/api/points/{id}/expiry-estimates', 'get', op({
    tag: '點數', summary: '依效期規則估算到期批次', description: '由時間軸推算：使用時先扣最快到期的；已設定到期提醒的數量不重複計算。沒有設定規則時 items 為空。',
    params: [ptIdParam],
    response: obj({
      rule: nullable(ref('PointExpiryRule')), text: nullable(str('規則說明')),
      items: arr(obj({
        expiryDate: date('估算到期日'), amount: num('數量'), daysLeft: int('剩幾天（負數=可能已過期）'),
        earnedFrom: date('最早獲得日'), earnedTo: date('最晚獲得日'), approximate: bool('true=含校正餘額，實際獲得日不明'),
        extendBy: nullable(str('再有哪種異動就會整批延長', { enum: ['earn', 'any'] }))
      }))
    }),
    example: { rule: { type: 'yearly', years: 1, month: 12, day: 31 }, text: '獲得的隔年 12/31 到期', items: [{ expiryDate: '2027-12-31', amount: 1215, daysLeft: 411, earnedFrom: '2026-02-01', earnedTo: '2026-11-15', approximate: true, extendBy: null }] },
    errors: [ptNotFound]
  }));
  add('/api/points/{id}/expiries', 'get', op({ tag: '點數', summary: '列出到期提醒', description: '含已使用 / 剩餘數量與每次使用的歷程（usages）。', params: [ptIdParam], response: arr(ref('PointExpiry')), example: [EX.expiry], errors: [ptNotFound] }));
  add('/api/points/{id}/expiries', 'post', op({
    tag: '點數', status: 201, summary: '新增到期提醒', description: '每天 21:00 推播會提醒 7 天內到期的點數（依規則估算的另在 30 天前提醒一次）。', params: [ptIdParam],
    body: expiryBody, bodyExample: { amount: 215, expiryDate: '2026-12-31' }, response: ref('PointExpiry'), example: EX.expiry,
    errors: [ptNotFound, [400, 'AMOUNT_AND_DATE_REQUIRED', '缺少數量或日期']]
  }));
  const eidParam = pathParam('eid', '到期提醒 ID');
  add('/api/points/{id}/expiries/{eid}', 'put', op({
    tag: '點數', summary: '修改到期提醒 / 標記已使用', params: [ptIdParam, eidParam], body: expiryBody, bodyExample: { status: 'dismissed' },
    response: ref('PointExpiry'), example: { ...EX.expiry, status: 'dismissed' },
    errors: [ptNotFound, [404, 'EXPIRY_NOT_FOUND', '找不到此提醒'], [400, 'INVALID_STATUS', 'status 錯誤'], [400, 'AMOUNT_BELOW_USED', '到期數量少於已使用的數量']]
  }));
  add('/api/points/{id}/expiries/{eid}', 'delete', op({
    tag: '點數', summary: '刪除到期提醒', description: '一併刪除使用歷程；已建立的「使用」點數紀錄會保留在時間軸。',
    params: [ptIdParam, eidParam], errors: [ptNotFound, [404, 'EXPIRY_NOT_FOUND', '找不到此提醒']]
  }));
  add('/api/points/{id}/expiries/{eid}/usages', 'post', op({
    tag: '點數', status: 201, summary: '記錄使用到期點數（可分次）',
    description: '例如 128 點到期，先用 80 → 剩 48。deductBalance（預設 true）會同時在時間軸新增一筆 spend 紀錄並重算餘額；用完時提醒自動解除。',
    params: [ptIdParam, eidParam],
    body: obj({ amount: num('這次使用的點數（不可超過剩餘）'), usedAt: dateTime('使用時間，預設現在'), note: nullable(str('備註')), deductBalance: bool('是否同時從餘額扣除，預設 true') }, ['amount']),
    bodyExample: { amount: 80, note: '全聯折抵' },
    response: obj({ ok: bool('true'), usage: ref('PointExpiryUsage'), expiry: ref('PointExpiry'), currentBalance: num('點數目前餘額') }),
    example: { ok: true, usage: EX.expiryUsage, expiry: EX.expiry, currentBalance: 1270 },
    errors: [ptNotFound, [404, 'EXPIRY_NOT_FOUND', '找不到此提醒'], [400, 'INVALID_AMOUNT', '數量錯誤'], [400, 'USAGE_EXCEEDS_REMAINING', '超過這批剩餘的點數']]
  }));
  add('/api/points/{id}/expiries/{eid}/usages/{uid}', 'delete', op({
    tag: '點數', summary: '刪除一筆使用紀錄', description: '連動建立的 spend 紀錄也會刪除（餘額加回）；提醒若因此還有剩餘會恢復啟用。',
    params: [ptIdParam, eidParam, pathParam('uid', '使用紀錄 ID')],
    response: obj({ ok: bool('true'), expiry: ref('PointExpiry'), currentBalance: num('點數目前餘額') }),
    example: { ok: true, expiry: { ...EX.expiry, usedAmount: 0, remaining: 215, usages: [] }, currentBalance: 1350 },
    errors: [ptNotFound, [404, 'EXPIRY_NOT_FOUND', '找不到此提醒'], [404, 'USAGE_NOT_FOUND', '找不到此使用紀錄']]
  }));
  add('/api/expiries/alerts', 'get', op({
    tag: '點數', summary: '所有啟用中的到期提醒', description: '跨點數列出，含所屬點數資訊與剩餘天數。',
    response: arr({ allOf: [ref('PointExpiry'), obj({ point: obj({ id: int('ID'), name: str('名稱'), issuer: nullable(str('發行')), imageUrl: nullable(str('圖片')), color: nullable(str('顏色')), currentBalance: str('餘額') }) })] }),
    example: [{ ...EX.expiry, point: { id: 4, name: '全聯福利點', issuer: '全聯', imageUrl: null, color: null, currentBalance: '1350.00' } }]
  }));

  // ── Cards & payment methods ──
  const cardIdParam = pathParam('id', '卡片 ID');
  add('/api/tags/cards', 'get', op({ tag: '卡片與支付方式', summary: '列出卡片', description: '不含完整卡號（需另呼叫 /pan），包含停用的。**也可用 API 金鑰呼叫**（任何權限）；給外部工具建議改用 `/api/external/lists`，欄位較精簡、支援 304。', response: arr(ref('Card')), example: [EX.card] }));
  add('/api/tags/cards', 'post', op({
    tag: '卡片與支付方式', status: 201, summary: '新增卡片', description: '可用 multipart/form-data 上傳卡面。', body: cardFormBody, multipart: true,
    bodyExample: { name: '玉山 Pi 卡', kind: 'credit', issuer: '玉山銀行', network: 'jcb', pan: '3560 1234 5678 1234', aliases: 'Pi卡' },
    response: ref('Card'), example: EX.card, errors: [[400, 'NAME_REQUIRED', '沒有名稱'], [400, 'INVALID_PAN', '卡號長度錯誤'], [409, 'DUPLICATE_NAME', '名稱重複']]
  }));
  add('/api/tags/cards/{id}', 'put', op({
    tag: '卡片與支付方式', summary: '修改卡片', params: [cardIdParam], body: cardFormBody, multipart: true, bodyExample: { aliases: 'Pi卡\n玉山Pi拍錢包信用卡' },
    response: ref('Card'), example: EX.card, errors: [[404, 'NOT_FOUND', '找不到此卡片'], [400, 'INVALID_PAN', '卡號長度錯誤'], [409, 'DUPLICATE_NAME', '名稱重複']]
  }));
  add('/api/tags/cards/{id}', 'delete', op({
    tag: '卡片與支付方式', summary: '刪除卡片', description: '⚠️ 會一併刪除此卡的所有交易紀錄，並從活動綁定中移除。', params: [cardIdParam], errors: [[404, 'NOT_FOUND', '找不到此卡片']]
  }));
  add('/api/tags/cards/{id}/pan', 'get', op({
    tag: '卡片與支付方式', summary: '取得完整卡號（解密）', description: '供「複製卡號」使用，不會出現在一般列表。', params: [cardIdParam],
    response: obj({ pan: str('完整卡號數字') }), example: { pan: '3560123456781234' },
    errors: [[404, 'NOT_FOUND', '找不到此卡片'], [404, 'NO_PAN_STORED', '尚未儲存完整卡號']]
  }));
  const pmIdParam = pathParam('id', '支付方式 ID');
  add('/api/tags/payment-methods', 'get', op({ tag: '卡片與支付方式', summary: '列出支付方式', description: '包含停用的。**也可用 API 金鑰呼叫**（任何權限）。', response: arr(ref('PaymentMethod')), example: [EX.pm] }));
  add('/api/tags/payment-methods', 'post', op({
    tag: '卡片與支付方式', status: 201, summary: '新增支付方式', body: pmFormBody, multipart: true, bodyExample: { name: 'LINE Pay', aliases: 'LINEPAY' },
    response: ref('PaymentMethod'), example: EX.pm, errors: [[400, 'NAME_REQUIRED', '沒有名稱'], [409, 'DUPLICATE_NAME', '名稱重複']]
  }));
  add('/api/tags/payment-methods/{id}', 'put', op({
    tag: '卡片與支付方式', summary: '修改支付方式', params: [pmIdParam], body: pmFormBody, multipart: true, bodyExample: { name: 'LINE Pay Money' },
    response: ref('PaymentMethod'), example: EX.pm, errors: [[404, 'NOT_FOUND', '找不到此支付方式'], [409, 'DUPLICATE_NAME', '名稱重複']]
  }));
  add('/api/tags/payment-methods/{id}', 'delete', op({
    tag: '卡片與支付方式', summary: '刪除支付方式', description: '使用此支付方式的交易會改為「未使用電子支付」。', params: [pmIdParam], errors: [[404, 'NOT_FOUND', '找不到此支付方式']]
  }));

  // ── AI ──
  const aiErrors = [[503, 'GEMINI_NOT_CONFIGURED', '尚未設定 Gemini 金鑰'], [502, 'AI_PARSE_FAILED', 'AI 回傳非 JSON']];
  add('/api/tags/cards/review', 'get', op({
    tag: '卡片與支付方式', summary: '卡片健檢', description: '近 12 個月每張使用中的信用卡 / 簽帳卡：消費、回饋、權益價值、年費進度、帳單與淨賺。', response: ref('CardReview'), example: EX.review
  }));
  add('/api/tags/cards/tier-suggestion', 'get', op({
    tag: '卡片與支付方式', summary: '從名稱判斷卡片等級', description: '例如「LINE Pay VISA 無限卡」→ VISA 無限卡。判斷不出來時為 null。',
    query: [q('name', '卡片名稱'), q('aliases', '別名'), q('network', '已選的發卡組織；帶入時只在該組織內判斷')],
    response: obj({ suggestion: nullable(ref('TierSuggestion')) }), example: { suggestion: { network: 'visa', tier: 'infinite', label: 'VISA 無限卡' } }
  }));

  // ── Card perks ──
  const perkId = pathParam('id', '權益 ID');
  const claimId = pathParam('cid', '紀錄 ID');
  const perkNotFound = [404, 'NOT_FOUND', '找不到此權益'];
  add('/api/perks', 'get', op({
    tag: '卡片權益', summary: '列出權益與開搶時間',
    response: obj({ generatedAt: dateTime('產生時間'), openings: arr(ref('PerkOpening')), awaitingResult: arr(ref('PerkOpening')), pending: arr(ref('PerkClaim')), perks: arr(ref('Perk')) }),
    example: { generatedAt: '2027-01-05T00:00:00.000Z', openings: [EX.perkOpening], awaitingResult: [], pending: [{ ...EX.perk.claims[0], perkId: 7, daysLeft: 26, perk: EX.perkOpening.perks[0] }], perks: [EX.perk] }
  }));
  add('/api/perks', 'post', op({
    tag: '卡片權益', status: 201, summary: '新增權益', body: perkBody, bodyExample: EX.perkBody, response: ref('Perk'), example: EX.perk, errors: [...perkErrors, [400, 'INVALID_CARD', '找不到指定的卡片']]
  }));
  add('/api/perks/catalog', 'get', op({
    tag: '卡片權益', summary: '內建權益目錄', description: '只列出符合使用者卡片等級的權益；`tierSuggestions` 是名稱看得出等級、但還沒設定的卡片。',
    response: obj({ packs: arr(obj({ key: str('代碼'), title: str('名稱'), shared: bool('多張卡是否共用次數'), cards: arr(obj({ id: int('卡片 ID'), name: str('名稱') })), items: arr(obj({ externalRef: str('識別碼'), title: str('名稱'), added: bool('是否已加入') })) })), tierSuggestions: arr(obj({ card: obj({ id: int('卡片 ID'), name: str('名稱') }), network: str('發卡組織'), tier: str('等級代碼'), label: str('等級名稱') })) }),
    example: { packs: [{ key: 'jcb-eternity-2027@2', title: 'JCB 極緻卡 2027 權益', shared: false, cards: [{ id: 2, name: 'LINE Pay JCB 極緻卡' }], items: [{ externalRef: 'jcb-eternity-2027:starbucks@2', title: '星巴克大杯指定飲品半價', openText: '每月 1、11、21 日 10:30 開放', added: false }] }], tierSuggestions: [] }
  }));
  add('/api/perks/catalog', 'post', op({
    tag: '卡片權益', status: 201, summary: '從目錄加入權益', description: '已加入過的不會重複新增，也不會覆蓋你改過的內容。',
    body: obj({ refs: arr(str('目錄項目的 externalRef')) }, ['refs']), bodyExample: { refs: ['jcb-eternity-2027:starbucks@2'] },
    response: obj({ added: int('新增數') }), example: { added: 1 }, errors: [[400, 'REFS_REQUIRED', '沒有選擇任何權益']]
  }));
  add('/api/perks/import', 'post', op({ tag: '卡片權益', summary: '匯入權益（貼上 JSON）', description: '規則與 `/api/ingest/perks` 相同。', ...perkImport }));
  add('/api/perks/brief', 'get', op({
    tag: '卡片權益', summary: '現況文字摘要', description: '可直接貼給 AI 助理的現況說明，附上匯入格式。', response: obj({ text: str('摘要') }), example: { text: '我的卡片權益現況（MyCashback，2027-01-05（二）08:00）\n…' }
  }));
  const calUrl = { url: 'https://example.com/api/calendar/perks/3f2a….ics' };
  add('/api/perks/calendar', 'get', op({ tag: '卡片權益', summary: '取得行事曆訂閱網址', response: obj({ url: nullable(str('訂閱網址；尚未啟用時為 null')) }), example: calUrl }));
  add('/api/perks/calendar', 'post', op({
    tag: '卡片權益', status: 201, summary: '啟用或更換行事曆網址', description: '每次呼叫都會產生新網址，舊網址立即失效。', body: obj({}), bodyExample: {}, response: obj({ url: str('訂閱網址') }), example: calUrl
  }));
  add('/api/perks/calendar', 'delete', op({ tag: '卡片權益', summary: '停用行事曆訂閱' }));
  add('/api/calendar/perks/{token}.ics', 'get', op({
    tag: '卡片權益', auth: 'none', summary: '行事曆訂閱內容（iCalendar）', description: '給 Google 日曆、iPhone 行事曆訂閱。網址中的隨機代碼就是憑證，請勿公開。內容為往後 90 天的開搶時間與使用期限。',
    params: [{ name: 'token', in: 'path', required: true, description: '訂閱代碼', schema: { type: 'string' } }], response: str('text/calendar'), example: 'BEGIN:VCALENDAR…',
    errors: [[404, 'NOT_FOUND', '網址無效或已停用']]
  }));
  add('/api/perks/{id}', 'get', op({ tag: '卡片權益', summary: '取得單一權益', params: [perkId], response: ref('Perk'), example: EX.perk, errors: [perkNotFound] }));
  add('/api/perks/{id}', 'put', op({
    tag: '卡片權益', summary: '修改權益', description: '只更新有帶的欄位。', params: [perkId], body: perkBody, bodyExample: { remind: true, remindMinutes: 30 }, response: ref('Perk'), example: EX.perk, errors: [perkNotFound, ...perkErrors]
  }));
  add('/api/perks/{id}', 'delete', op({ tag: '卡片權益', summary: '刪除權益', description: '同時刪除使用紀錄。', params: [perkId], errors: [perkNotFound] }));
  add('/api/perks/{id}/claims', 'post', op({
    tag: '卡片權益', status: 201, summary: '記錄搶到 / 使用', params: [perkId], body: obj(claimFields), bodyExample: { status: 'claimed', openAt: '2027-01-04T10:30:00+08:00' },
    response: ref('Perk'), example: EX.perk, errors: [perkNotFound, [400, 'INVALID_OPEN_AT', '這個時間沒有開放'], [400, 'NOT_OPEN_YET', '還沒開放，只能先標記 skipped']]
  }));
  add('/api/perks/{id}/claims/{cid}', 'put', op({
    tag: '卡片權益', summary: '修改紀錄', params: [perkId, claimId], body: obj({ status: claimFields.status, claimedAt: claimFields.claimedAt, quantity: claimFields.quantity, useBy: claimFields.useBy, note: claimFields.note, usedAt: nullable(dateTime('使用時間')) }), bodyExample: { status: 'used' },
    response: ref('Perk'), example: EX.perk, errors: [[404, 'CLAIM_NOT_FOUND', '找不到此紀錄']]
  }));
  add('/api/perks/{id}/claims/{cid}', 'delete', op({ tag: '卡片權益', summary: '刪除紀錄', params: [perkId, claimId], response: ref('Perk'), example: EX.perk, errors: [[404, 'CLAIM_NOT_FOUND', '找不到此紀錄']] }));

  add('/api/ai/models', 'get', op({
    tag: 'AI', summary: '可用的 Gemini 模型', description: '依目前金鑰向 Google 查詢（快取 1 小時）；失敗時回傳保底清單並標記 fallback。',
    response: obj({ models: arr(obj({ name: str('模型 ID'), displayName: str('顯示名稱'), description: str('說明') })), default: str('預設模型'), fallback: bool('是否為保底清單'), cached: bool('是否命中快取') }),
    example: { models: [{ name: 'gemini-3.5-flash', displayName: 'Gemini 3.5 Flash', description: '新世代均衡' }], default: 'gemini-3.5-flash' }
  }));
  add('/api/ai/parse-event', 'post', op({
    tag: 'AI', summary: 'AI 解析活動原文', description: '貼上銀行活動說明，回傳可直接帶入新增表單的欄位（cardNames / paymentMethodNames 為文字，前端再比對成 ID）。',
    body: obj({ text: str('活動原文（最多 8000 字）'), model: str('（選填）模型 ID') }, ['text']),
    bodyExample: { text: '玉山 Pi 卡 10/1-12/31 綁定 LINE Pay 單筆滿 200 享 5% 回饋，每月上限 300 元，需登錄' },
    response: obj({}, null, 'EventInput 欄位 + cardNames[] + paymentMethodNames[]'),
    example: { title: '玉山 Pi 卡 LINE Pay 5%', startDate: '2026-10-01', endDate: '2026-12-31', cashbackPercent: 5, maxReward: 300, minimumSpend: 200, cycleType: 'monthly', cycleAnchorDay: 1, cardNames: ['玉山 Pi 卡'], paymentMethodNames: ['LINE Pay'], requiresRegistration: true },
    errors: [[400, 'TEXT_REQUIRED', '沒有文字'], [413, 'TEXT_TOO_LONG', '超過 8000 字'], ...aiErrors]
  }));
  add('/api/ai/parse-merchants', 'post', op({
    tag: 'AI', summary: 'AI 整理商家關鍵字', description: '把商家清單或活動說明整理成精簡關鍵字陣列（商家限定 / 排除商家使用）。',
    body: obj({ text: str('文字（最多 4000 字）'), model: str('（選填）模型 ID') }, ['text']), bodyExample: { text: '適用：全家便利商店（信義店）、7-ELEVEN、萊爾富' },
    response: obj({ keywords: arr(str('關鍵字')) }), example: { keywords: ['全家', '7-ELEVEN', '萊爾富'] },
    errors: [[400, 'TEXT_REQUIRED', '沒有文字'], [413, 'TEXT_TOO_LONG', '超過 4000 字'], ...aiErrors]
  }));
  add('/api/ai/search-rewards', 'post', op({
    tag: 'AI', summary: 'AI 回饋搜尋', description: '用自然語言問「哪張卡最適合 OO」，AI 依已記錄的進行中活動推薦（結果快取 30 分鐘）。精確金額試算請改用「刷哪張」API。',
    body: obj({ query: str('查詢（最多 100 字）'), web: bool('允許聯網補充（較慢）'), model: str('（選填）模型 ID') }, ['query']), bodyExample: { query: '外送', web: false },
    response: obj({ summary: str('摘要'), noData: bool('沒有相關方案'), recommendations: arr(obj({ title: str('方案'), rewardText: str('回饋'), reason: str('原因'), eventIds: arr(int('活動 ID')), cautions: arr(str('注意事項')), checkUrl: nullable(str('確認網址')) })), refs: arr(obj({ id: int('活動 ID'), title: str('名稱'), sourceUrl: nullable(str('網址')) })), cached: bool('命中快取') }),
    example: { summary: '外送推薦 CUBE 卡', noData: false, recommendations: [{ title: 'CUBE + LINE Pay', rewardText: '3%', reason: '…', eventIds: [7], cautions: ['每月上限 500'], checkUrl: null }], refs: [{ id: 7, title: 'CUBE LINE Pay 3%', sourceUrl: null }], cached: false },
    errors: [[400, 'QUERY_REQUIRED', '沒有查詢'], [413, 'QUERY_TOO_LONG', '超過 100 字'], [503, 'GEMINI_NOT_CONFIGURED', '尚未設定 Gemini 金鑰'], [502, 'AI_SEARCH_FAILED', 'AI 回傳非 JSON']]
  }));
  const aiKeyId = pathParam('id', 'AI 金鑰 ID');
  add('/api/ai/keys', 'get', op({ tag: 'AI', summary: '列出 Gemini 金鑰', response: arr(ref('AiKey')), example: [{ id: 1, name: '個人 Gemini', keyMask: 'AIza…k9Qw', isActive: true, createdAt: '2026-10-01T00:00:00.000Z' }] }));
  add('/api/ai/keys', 'post', op({
    tag: 'AI', status: 201, summary: '新增 Gemini 金鑰', description: '以 AES-256-GCM 加密儲存。第一把或 makeActive=true 時設為使用中。',
    body: obj({ name: str('名稱'), key: str('Gemini API Key'), makeActive: bool('設為使用中') }, ['name', 'key']), bodyExample: { name: '個人 Gemini', key: 'AIza...', makeActive: true },
    response: ref('AiKey'), example: { id: 1, name: '個人 Gemini', keyMask: 'AIza…k9Qw', isActive: true, createdAt: '2026-11-15T00:00:00.000Z' },
    errors: [[400, 'NAME_REQUIRED', '沒有名稱'], [400, 'KEY_REQUIRED', '沒有金鑰']]
  }));
  add('/api/ai/keys/{id}', 'put', op({
    tag: 'AI', summary: '改名 / 設為使用中', params: [aiKeyId], body: obj({ name: str('新名稱'), isActive: bool('true=設為使用中') }), bodyExample: { isActive: true },
    response: ref('AiKey'), example: { id: 1, name: '個人 Gemini', keyMask: 'AIza…k9Qw', isActive: true, createdAt: '2026-11-15T00:00:00.000Z' }, errors: [[404, 'NOT_FOUND', '找不到此金鑰']]
  }));
  add('/api/ai/keys/{id}', 'delete', op({ tag: 'AI', summary: '刪除 Gemini 金鑰', description: '刪掉使用中的金鑰時，自動改用下一把。', params: [aiKeyId], errors: [[404, 'NOT_FOUND', '找不到此金鑰']] }));

  // ── Export ──
  add('/api/export/transactions.csv', 'get', op({
    tag: '匯出', summary: '匯出交易 CSV', description: '篩選條件同交易列表，最多 50,000 筆；UTF-8（含 BOM），附每筆估計回饋與適用活動。',
    query: txnFilterQuery, response: str('CSV 內容'), responseDescription: '`text/csv` 檔案下載', example: '時間,卡片,末四碼,支付方式,金額,…\n2026-11-15 13:05,玉山 Pi 卡,1234,LINE Pay,1280,…'
  }));
  add('/api/export/backup.json', 'get', op({
    tag: '匯出', summary: '匯出完整備份', description: '卡片、支付方式、活動、交易、入帳、點數與權益。不含完整卡號、API 金鑰與 Gemini 金鑰。',
    response: obj({ app: str('MyCashback'), format: int('格式版本'), exportedAt: dateTime('匯出時間'), cards: arr(obj({})), paymentMethods: arr(obj({})), events: arr(obj({})), transactions: arr(obj({})), receipts: arr(obj({})), points: arr(obj({})), perks: arr(obj({})) }),
    responseDescription: 'JSON 檔案下載', example: { app: 'MyCashback', format: 1, exportedAt: '2026-11-15T05:00:00.000Z', cards: [], paymentMethods: [], events: [], transactions: [], receipts: [], points: [], perks: [] }
  }));

  // ── Push ──
  add('/api/fcm/token', 'post', op({
    tag: '推播', summary: '註冊裝置推播 Token', description: '前端取得 FCM token 後呼叫；同一 token 重送會更新擁有者與裝置資訊。',
    body: obj({ token: str('FCM registration token'), deviceInfo: str('裝置描述') }, ['token']), bodyExample: { token: 'fcm-token…', deviceInfo: 'iPhone Safari' },
    response: obj({ ok: bool('true'), created: bool('是否為新 token') }), example: { ok: true, created: true }, errors: [[400, 'TOKEN_REQUIRED', '沒有 token']]
  }));
  add('/api/fcm/token', 'delete', op({
    tag: '推播', summary: '移除裝置推播 Token', body: obj({ token: str('FCM registration token') }, ['token']), bodyExample: { token: 'fcm-token…' }, errors: [[400, 'TOKEN_REQUIRED', '沒有 token']]
  }));

  return P;
}

const TAGS = [
  { name: '外部串接：共用清單', description: '卡片與支付方式只在 MyCashback 維護，其他工具用 API 金鑰讀取。' },
  { name: '外部串接：回報交易', description: '給記帳系統 / 自動化工具寫入交易，使用 API 金鑰認證。' },
  { name: '外部串接：回報權益', description: '給 AI 助理 / 自動化工具更新卡片權益與搶到的結果，使用 API 金鑰認證。' },
  { name: '外部串接：查詢', description: '給捷徑、試算表、自建工具讀取資料，使用 API 金鑰認證。' },
  { name: '外部串接：Claude', description: '讓 Claude 以自訂連接器（MCP）連進來，使用 API 金鑰認證。' },
  { name: '首頁', description: 'App 首頁總覽（Session）。' },
  { name: '回饋活動', description: '活動的新增、修改、複製、登錄與刷卡建議（Session）。' },
  { name: '回饋核對', description: '應得回饋 vs 實際入帳（Session）。' },
  { name: '交易紀錄', description: '交易的查詢、手動新增與統計（Session）。' },
  { name: 'API 金鑰', description: '管理外部串接用的 API 金鑰（Session）。' },
  { name: '點數', description: '點數餘額時間軸與到期提醒（Session）。' },
  { name: '卡片與支付方式', description: '活動與交易綁定的卡片 / 支付方式（Session）。' },
  { name: '卡片權益', description: '卡片等級帶出的權益：開搶時間、剩餘次數、使用期限（Session）。' },
  { name: 'AI', description: 'Gemini 解析與搜尋（Session）。' },
  { name: '匯出', description: '下載自己的資料（Session）。' },
  { name: '推播', description: 'FCM 裝置註冊（Session）。' },
  { name: '登入', description: 'Firebase 登入與 Session。' },
  { name: '系統', description: '健康檢查、PWA 與文件。' }
];

function buildSpec({ baseUrl = '' } = {}) {
  return {
    openapi: '3.0.3',
    info: {
      title: 'MyCashback API',
      version: '2.0.0',
      description: [
        '信用卡回饋、交易紀錄與點數管理 API。所有日期計算以伺服器時區（APP_TIMEZONE，預設 Asia/Taipei）為準。',
        '',
        '## 認證',
        '- **API 金鑰**（外部串接）：在 App「設定 → API 金鑰」建立，呼叫時帶 `Authorization: Bearer <token>`（或 `X-API-Key: <token>`）。可用於 `/api/external/*`、`/api/ingest/*`、`/mcp`，以及 `GET /api/tags/cards`、`GET /api/tags/payment-methods`。每把金鑰每分鐘最多 300 次請求。',
        '- **金鑰權限**：`full` 讀取與回報；`read` 只能讀取；`lists` 只能讀卡片與支付清單。權限不足回 403 `INSUFFICIENT_SCOPE`。',
        '- **Session Cookie**（App 內部）：登入後瀏覽器自動帶 `session` Cookie。其餘 `/api/*` 都屬此類，外部程式請改用上面的 API 金鑰端點。',
        '',
        '## 錯誤格式',
        '所有錯誤皆為 `{ "error": "代碼", "message": "說明" }`，請以 `error` 代碼判斷。',
        '',
        '## 金額',
        '回饋以精確十進位計算（不會有浮點誤差），依活動設定的捨入方式與小數位數處理。'
      ].join('\n')
    },
    servers: [{ url: baseUrl || '/', description: '目前伺服器' }],
    tags: TAGS,
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', description: 'App「設定 → API 金鑰」建立的金鑰（mcb_ 開頭）' },
        apiKeyHeader: { type: 'apiKey', in: 'header', name: 'X-API-Key', description: '同一把 API 金鑰，放在 X-API-Key header' },
        sessionCookie: { type: 'apiKey', in: 'cookie', name: 'session', description: '登入後的 Session Cookie（僅瀏覽器）' }
      },
      schemas
    },
    paths: buildPaths()
  };
}

module.exports = { buildSpec };
